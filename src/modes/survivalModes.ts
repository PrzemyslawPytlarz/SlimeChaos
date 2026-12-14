import * as THREE from 'three';
import { PlayerRuntimeView, RoundContext } from '../core/RoundContext';
import { PlayerId } from '../core/types';
import { PlayerInputFrame } from '../player/InputProvider';
import { BaseGameMode, ModeEndCheck, ModeMetadata } from './BaseGameMode';

// 9. Laser Commander [Action: FIRE (Pilot) / BLINK (Runners)]
const LC_AUTO_FIRE_SECONDS = 3.4;
const LC_EARLY_FIRE_LOCK = 0.55;
const LC_CHARGE_DURATION = 0.45;
const LC_FIRE_DURATION = 0.38;
const LC_BLAST_RADIUS = 1.32;

export class LaserCommanderMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'laser_commander',
    name: 'Laser Commander',
    description:
      'Players take turns aiming the overhead Death Laser! It charges and fires automatically, then swaps pilot while runners dodge with Blink.',
    rulesSummary:
      'Aim with inertia until the bar fills (or press Action to fire early). After each shot the turret swaps to the next player; runners can Blink!',
    actionSpec: {
      label: 'FIRE / BLINK',
      cooldown: 3.2,
      description: 'Pilot fires laser early / Runners blink out of the blast zone',
    },
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    supportsTeamVariant: false,
    accentColor: '#2B3A67',
    create: () => new LaserCommanderMode(),
  };

  private pilotId: PlayerId = 0;
  private beamX = 0;
  private beamZ = 0;
  private beamVx = 0;
  private beamVz = 0;
  private beamState: 'aim' | 'charge' | 'fire' = 'aim';
  private aimTimer = LC_AUTO_FIRE_SECONDS;
  private turnElapsed = 0;
  private stateTimer = 0;
  private chargeTickAccum = 0;
  private blinkGrace = new Map<PlayerId, number>();
  private savedGroundPos = new Map<PlayerId, { x: number; y: number; z: number }>();

  private turretGroup: THREE.Group | null = null;
  private beamMesh: THREE.Mesh | null = null;
  private impactRing: THREE.Mesh | null = null;
  private chargeDisc: THREE.Mesh | null = null;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    const chosen = ctx.players[Math.floor(Math.random() * ctx.players.length)];
    this.pilotId = chosen.id;
    this.beamX = 0;
    this.beamZ = 0;
    this.beamVx = 0;
    this.beamVz = 0;
    this.beamState = 'aim';
    this.aimTimer = LC_AUTO_FIRE_SECONDS;
    this.turnElapsed = 0;
    this.stateTimer = 0;
    this.chargeTickAccum = 0;
    this.blinkGrace.clear();
    this.savedGroundPos.clear();

    for (const p of ctx.players) {
      const sp = p.getPosition();
      this.savedGroundPos.set(p.id, { x: sp.x, y: sp.y, z: sp.z });
      if (p.id === this.pilotId) {
        p.role = 'pilot';
        p.movementLocked = true; // Protected from all displacement/kill Chaos Cards!
        p.setPosition(0, 6.4, -7.8);
        p.setVelocity(0, 0, 0);
        p.setOverheadTag('PILOT');
      } else {
        p.role = 'runner';
        p.movementLocked = false;
        p.setOverheadTag('RUNNER');
      }
    }

    // Build overhead turret perch + targeting reticle + filling charge disc + vertical laser beam
    this.turretGroup = new THREE.Group();
    const perch = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.0, 0.5, 16),
      new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.4 })
    );
    perch.position.set(0, 5.5, -7.8);
    this.turretGroup.add(perch);

    this.beamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.48, 12, 16),
      new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.18 })
    );
    this.beamMesh.position.set(0, 6, 0);
    this.turretGroup.add(this.beamMesh);

    const ringGeo = new THREE.RingGeometry(LC_BLAST_RADIUS - 0.16, LC_BLAST_RADIUS + 0.04, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.impactRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffbe0b, side: THREE.DoubleSide })
    );
    this.impactRing.position.set(0, 0.09, 0);
    this.turretGroup.add(this.impactRing);

    const discGeo = new THREE.CircleGeometry(LC_BLAST_RADIUS - 0.14, 32);
    discGeo.rotateX(-Math.PI / 2);
    this.chargeDisc = new THREE.Mesh(
      discGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd43b,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
      })
    );
    this.chargeDisc.position.set(0, 0.075, 0);
    this.turretGroup.add(this.chargeDisc);

    ctx.scene.add(this.turretGroup);
    ctx.setModeStatus(`PILOT: ${chosen.name}`);
    this.syncModeDataAndVisuals(ctx);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number, inputs: Map<PlayerId, PlayerInputFrame>): void {
    // Tick blink/drop invulnerability grace timers
    for (const [pid, t] of [...this.blinkGrace.entries()]) {
      if (t - dt <= 0) this.blinkGrace.delete(pid);
      else this.blinkGrace.set(pid, t - dt);
    }

    // If current pilot somehow died, immediately hand turret to another alive player
    const curPilot = ctx.getPlayer(this.pilotId);
    if (!curPilot || !curPilot.alive) {
      this.rotatePilot(ctx);
    }

    // 1. Steer reticle with smooth physical inertia (slower while charging/firing!)
    const pilotInput = inputs.get(this.pilotId);
    let inX = pilotInput?.moveX ?? 0;
    let inZ = pilotInput?.moveZ ?? 0;
    const inMag = Math.hypot(inX, inZ);
    if (inMag > 1) {
      inX /= inMag;
      inZ /= inMag;
    }

    const maxSpeed =
      this.beamState === 'aim' ? 4.1 : this.beamState === 'charge' ? 1.15 : 0.45;
    const accel = this.beamState === 'aim' ? 9.5 : 5.0;
    const drag = this.beamState === 'aim' ? 5.4 : this.beamState === 'charge' ? 7.2 : 9.5;

    if (inMag > 0.08) {
      this.beamVx += inX * accel * dt;
      this.beamVz += inZ * accel * dt;
    } else {
      const spd = Math.hypot(this.beamVx, this.beamVz);
      if (spd > 0.001) {
        const drop = Math.min(spd, drag * dt);
        this.beamVx -= (this.beamVx / spd) * drop;
        this.beamVz -= (this.beamVz / spd) * drop;
      }
    }
    const curSpd = Math.hypot(this.beamVx, this.beamVz);
    if (curSpd > maxSpeed) {
      this.beamVx = (this.beamVx / curSpd) * maxSpeed;
      this.beamVz = (this.beamVz / curSpd) * maxSpeed;
    }

    this.beamX += this.beamVx * dt;
    this.beamZ += this.beamVz * dt;
    const maxR = ctx.arena.halfExtent + 0.35;
    if (Math.abs(this.beamX) > maxR) {
      this.beamX = Math.sign(this.beamX) * maxR;
      this.beamVx *= -0.25;
    }
    if (Math.abs(this.beamZ) > maxR) {
      this.beamZ = Math.sign(this.beamZ) * maxR;
      this.beamVz *= -0.25;
    }

    // 2. State machine: aim (auto-fire bar) -> charge (0.45s warning) -> fire (0.38s blast) -> swap pilot!
    if (this.beamState === 'aim') {
      this.turnElapsed += dt;
      this.aimTimer = Math.max(0, this.aimTimer - dt);
      if (this.aimTimer <= 0) {
        this.beginCharge(ctx);
      }
    } else if (this.beamState === 'charge') {
      this.stateTimer -= dt;
      this.chargeTickAccum += dt;
      if (this.chargeTickAccum >= 0.14) {
        this.chargeTickAccum = 0;
        ctx.audio.playTick(true);
      }
      if (this.stateTimer <= 0) {
        this.beamState = 'fire';
        this.stateTimer = LC_FIRE_DURATION;
        ctx.audio.playLaser();
        ctx.addCameraTrauma(0.35);
        ctx.entities.spawnShockwave(this.beamX, 0.12, this.beamZ, LC_BLAST_RADIUS * 1.55, 0xff2e63);
      }
    } else if (this.beamState === 'fire') {
      this.stateTimer -= dt;
      // Lethal Death Laser check (only during active blast!)
      for (const p of ctx.getAlivePlayers()) {
        if (p.id === this.pilotId) continue;
        if (this.blinkGrace.has(p.id)) continue;
        const pos = p.getPosition();
        const dist = Math.hypot(pos.x - this.beamX, pos.z - this.beamZ);
        if (dist <= LC_BLAST_RADIUS + 0.25) {
          ctx.eliminatePlayer(p.id, this.pilotId, 'Death Laser');
        }
      }
      if (this.stateTimer <= 0) {
        this.rotatePilot(ctx);
      }
    }

    this.syncModeDataAndVisuals(ctx);
  }

  private beginCharge(ctx: RoundContext): void {
    if (this.beamState !== 'aim') return;
    this.beamState = 'charge';
    this.stateTimer = LC_CHARGE_DURATION;
    this.chargeTickAccum = 0;
    ctx.audio.playTick(true);
  }

  private rotatePilot(ctx: RoundContext): void {
    const alive = [...ctx.getAlivePlayers()].sort((a, b) => a.id - b.id);
    this.beamState = 'aim';
    this.aimTimer = LC_AUTO_FIRE_SECONDS;
    this.turnElapsed = 0;
    this.stateTimer = 0;
    this.beamVx = 0;
    this.beamVz = 0;

    if (alive.length <= 1) {
      return;
    }

    // Demote outgoing pilot safely back onto the arena floor
    const prevPilot = ctx.getPlayer(this.pilotId);
    const nextPilot = alive.find((p) => p.id > this.pilotId) ?? alive[0];
    if (nextPilot.id === this.pilotId) return;

    if (prevPilot && prevPilot.alive) {
      prevPilot.movementLocked = false;
      prevPilot.role = 'runner';
      prevPilot.setOverheadTag('RUNNER');
      prevPilot.actionCooldown = 0;
      const drop = this.pickSafeDropPosition(ctx, prevPilot.id);
      prevPilot.setPosition(drop.x, drop.y, drop.z);
      prevPilot.setVelocity(0, 0, 0);
      this.blinkGrace.set(prevPilot.id, 0.65);
      ctx.entities.spawnShockwave(drop.x, Math.max(0.12, drop.y - 0.35), drop.z, 1.3, 0x00f5d4);
    }

    // Promote next alive player onto the overhead turret perch
    const np = nextPilot.getPosition();
    if (ctx.arena.isOverSolidFloor(np.x, np.z)) {
      this.savedGroundPos.set(nextPilot.id, { x: np.x, y: np.y, z: np.z });
    }
    this.pilotId = nextPilot.id;
    nextPilot.role = 'pilot';
    nextPilot.movementLocked = true;
    nextPilot.setPosition(0, 6.4, -7.8);
    nextPilot.setVelocity(0, 0, 0);
    nextPilot.setOverheadTag('PILOT');
    nextPilot.actionCooldown = 0;
    ctx.setModeStatus(`PILOT: ${nextPilot.name}`);
  }

  private pickSafeDropPosition(ctx: RoundContext, playerId: PlayerId): { x: number; y: number; z: number } {
    const saved = this.savedGroundPos.get(playerId);
    if (saved) {
      const gy = ctx.arena.getSafeGroundHeightAt(saved.x, saved.z);
      const farFromBeam = Math.hypot(saved.x - this.beamX, saved.z - this.beamZ) >= 2.2;
      if (gy > -20 && farFromBeam) {
        return { x: saved.x, y: Math.max(saved.y, gy + 0.68), z: saved.z };
      }
    }
    let best = { x: 0, y: 1.4, z: 0 };
    let bestDist = -1;
    for (const sp of ctx.arena.spawnPoints) {
      const gy = ctx.arena.getSafeGroundHeightAt(sp.x, sp.z);
      if (gy <= -20) continue;
      const d = Math.hypot(sp.x - this.beamX, sp.z - this.beamZ);
      if (d > bestDist) {
        bestDist = d;
        best = { x: sp.x, y: Math.max(sp.y, gy + 0.68), z: sp.z };
      }
    }
    return best;
  }

  private syncModeDataAndVisuals(ctx: RoundContext): void {
    const aimRatio = Math.max(0, Math.min(1, 1 - this.aimTimer / LC_AUTO_FIRE_SECONDS));
    const chargeRatio = Math.max(0, Math.min(1, 1 - this.stateTimer / LC_CHARGE_DURATION));
    const progress =
      this.beamState === 'aim' ? aimRatio : this.beamState === 'charge' ? 1 : 1;

    ctx.modeData.beamX = this.beamX;
    ctx.modeData.beamZ = this.beamZ;
    ctx.modeData.beamState = this.beamState;
    ctx.modeData.beamProgress = this.beamState === 'aim' ? aimRatio : chargeRatio;
    ctx.modeData.beamOvercharged = this.beamState === 'fire';

    // Visible auto-fire countdown bar in HUD (synced automatically to remote clients!)
    ctx.hud.modeProgress = {
      ratio: progress,
      color:
        this.beamState === 'fire'
          ? '#FF2E63'
          : this.beamState === 'charge'
            ? '#FF5400'
            : aimRatio > 0.72
              ? '#FF8C1A'
              : '#FFD43B',
      urgent: this.beamState !== 'aim' || aimRatio > 0.78,
    };

    if (this.beamMesh && this.impactRing && this.chargeDisc) {
      const beamMat = this.beamMesh.material as THREE.MeshBasicMaterial;
      const ringMat = this.impactRing.material as THREE.MeshBasicMaterial;
      const discMat = this.chargeDisc.material as THREE.MeshBasicMaterial;

      this.beamMesh.position.set(this.beamX, 5.8, this.beamZ);
      this.impactRing.position.set(this.beamX, 0.09, this.beamZ);
      this.chargeDisc.position.set(this.beamX, 0.075, this.beamZ);

      if (this.beamState === 'aim') {
        this.beamMesh.scale.set(0.16, 1, 0.16);
        beamMat.color.setHex(0xffd43b);
        beamMat.opacity = 0.18 + aimRatio * 0.14;
        ringMat.color.setHex(aimRatio > 0.75 ? 0xff8c1a : 0xffbe0b);
        this.impactRing.scale.setScalar(1);
        discMat.color.setHex(aimRatio > 0.75 ? 0xff8c1a : 0xffd43b);
        discMat.opacity = 0.22 + aimRatio * 0.24;
        this.chargeDisc.scale.setScalar(0.1 + aimRatio * 0.84);
      } else if (this.beamState === 'charge') {
        const pulse = 0.5 + 0.5 * Math.sin(ctx.elapsed * 42);
        this.beamMesh.scale.set(0.32 + chargeRatio * 0.28, 1, 0.32 + chargeRatio * 0.28);
        beamMat.color.setHex(pulse > 0.5 ? 0xff5400 : 0xffd43b);
        beamMat.opacity = 0.45 + chargeRatio * 0.3;
        ringMat.color.setHex(pulse > 0.5 ? 0xff2e63 : 0xffd43b);
        this.impactRing.scale.setScalar(1 + pulse * 0.05);
        discMat.color.setHex(0xff5400);
        discMat.opacity = 0.52 + pulse * 0.24;
        this.chargeDisc.scale.setScalar(0.94 + chargeRatio * 0.06);
      } else {
        const blastScale = LC_BLAST_RADIUS / 0.48;
        this.beamMesh.scale.set(blastScale, 1, blastScale);
        beamMat.color.setHex(0xff2e63);
        beamMat.opacity = 0.92;
        ringMat.color.setHex(0xff2e63);
        this.impactRing.scale.setScalar(1.06);
        discMat.color.setHex(0xff2e63);
        discMat.opacity = 0.82;
        this.chargeDisc.scale.setScalar(1.0);
      }
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    if (player.id === this.pilotId) {
      // Pilot can trigger the 0.45s lock-on charge early once turn grace passes
      if (this.beamState !== 'aim' || this.turnElapsed < LC_EARLY_FIRE_LOCK) {
        return false;
      }
      this.beginCharge(ctx);
      return true;
    }

    // Runner defensive Blink (pure instant teleport, zero dash velocity, safe against void!)
    const pos = player.getPosition();
    const yaw = player.getFacingYaw();
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    let targetX = pos.x;
    let targetZ = pos.z;
    for (const dist of [2.6, 2.0, 1.4, 0.8]) {
      const cx = pos.x + dx * dist;
      const cz = pos.z + dz * dist;
      if (ctx.arena.isOverSolidFloor(cx, cz)) {
        targetX = cx;
        targetZ = cz;
        break;
      }
    }
    const groundY = ctx.arena.getSafeGroundHeightAt(targetX, targetZ);
    const targetY = Math.max(pos.y + 0.1, groundY > -20 ? groundY + 0.62 : pos.y + 0.1);
    ctx.entities.spawnShockwave(pos.x, pos.y, pos.z, 1.15, 0x00f5d4);
    player.setPosition(targetX, targetY, targetZ);
    ctx.entities.spawnShockwave(targetX, targetY, targetZ, 1.35, 0xff2e93);
    this.blinkGrace.set(player.id, 0.28);
    ctx.audio.playBlink();
    return true;
  }

  public checkRoundEnd(ctx: RoundContext): ModeEndCheck {
    const alive = ctx.getAlivePlayers();
    if (ctx.players.length > 1 && alive.length <= 1) {
      return {
        ended: true,
        reason: alive.length === 1 ? `${alive[0].name} survived the Death Laser!` : 'Everyone was zapped!',
        explicitWinnerIds: alive.length === 1 ? [alive[0].id] : [],
      };
    }
    if (ctx.timeRemaining <= 0) {
      return {
        ended: true,
        reason: 'Survivors outlasted the Death Laser!',
        explicitWinnerIds: alive.map((p) => p.id),
      };
    }
    return { ended: false, reason: '' };
  }

  public dispose(ctx: RoundContext): void {
    ctx.hud.modeProgress = null;
    if (this.turretGroup) {
      ctx.scene.remove(this.turretGroup);
      this.turretGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.turretGroup = null;
      this.beamMesh = null;
      this.impactRing = null;
      this.chargeDisc = null;
    }
  }
}

// 10. Laser Disco [Action: BLINK]
const DISCO_BEAM_HEIGHTS = [0.55, 1.32, 2.08, 2.85] as const;
const DISCO_TOP_BEAM_Y = 2.85;

export class LaserDiscoMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'laser_disco',
    name: 'Laser Disco',
    description:
      'Double-jump or leap from high ground over tall spinning 3D laser walls — or Blink right through them!',
    rulesSummary:
      'Tall multi-tier laser beams sweep even elevated hills! Double-jump, jump off high ground, or Blink (Action) through.',
    actionSpec: { label: 'BLINK', cooldown: 2.0, description: 'Short-range teleport blink through lasers' },
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new LaserDiscoMode(),
  };

  private discoGroup: THREE.Group | null = null;
  private angle = 0;
  private blinkGrace: Map<PlayerId, number> = new Map();

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.angle = 0;
    this.blinkGrace.clear();
    ctx.modeData.discoAngle = 0;
    ctx.modeData.discoSpeed = 0.65;

    this.discoGroup = new THREE.Group();
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.78, 3.25, 16),
      new THREE.MeshStandardMaterial({ color: 0x22263a, emissive: 0xff2e93, emissiveIntensity: 0.42 })
    );
    hub.position.y = 1.62;
    this.discoGroup.add(hub);

    // 4 stacked perpendicular laser tiers (y = 0.55 .. 2.85) + translucent neon energy curtain
    // so standing on hills is NEVER safe — players must double-jump, jump off hills, or Blink!
    const beamLen = ctx.arena.halfExtent * 2.26;
    const beamMatPrimary = new THREE.MeshBasicMaterial({ color: 0xff1e7a });
    const beamMatAccent = new THREE.MeshBasicMaterial({ color: 0xff5cf4 });
    const curtainMat = new THREE.MeshBasicMaterial({
      color: 0xff1e7a,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const curtainH = DISCO_TOP_BEAM_Y - DISCO_BEAM_HEIGHTS[0];
    const curtainMidY = (DISCO_TOP_BEAM_Y + DISCO_BEAM_HEIGHTS[0]) * 0.5;
    const c1 = new THREE.Mesh(new THREE.PlaneGeometry(beamLen, curtainH), curtainMat);
    c1.position.y = curtainMidY;
    const c2 = new THREE.Mesh(new THREE.PlaneGeometry(beamLen, curtainH), curtainMat);
    c2.rotation.y = Math.PI / 2;
    c2.position.y = curtainMidY;
    this.discoGroup.add(c1, c2);

    DISCO_BEAM_HEIGHTS.forEach((by, idx) => {
      const mat = idx % 2 === 0 ? beamMatPrimary : beamMatAccent;
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, beamLen, 10), mat);
      b1.rotation.z = Math.PI / 2;
      b1.position.y = by;
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, beamLen, 10), mat);
      b2.rotation.x = Math.PI / 2;
      b2.position.y = by;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.08, 8, 18), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = by;
      this.discoGroup!.add(b1, b2, ring);
    });

    ctx.scene.add(this.discoGroup);
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    const angularSpeed = 0.65 + Math.min(1.85, ctx.elapsed * 0.048);
    this.angle += angularSpeed * dt;
    ctx.modeData.discoAngle = this.angle;
    ctx.modeData.discoSpeed = angularSpeed;
    if (this.discoGroup) {
      this.discoGroup.rotation.y = this.angle;
    }

    for (const [pid, t] of [...this.blinkGrace.entries()]) {
      if (t - dt <= 0) this.blinkGrace.delete(pid);
      else this.blinkGrace.set(pid, t - dt);
    }

    if (ctx.elapsed < 1.5) return;

    // Exact inverse of Three.js rotation.y = +angle (world -> disco local frame)
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    for (const p of ctx.getAlivePlayers()) {
      if (this.blinkGrace.has(p.id)) continue;
      const pos = p.getPosition();
      // Must clear the top beam (y = 2.85) with feet -> requires Double Jump, jumping off high ground, or Blink!
      const feetY = pos.y - 0.45 * p.scaleMultiplier;
      const headY = pos.y + 0.45 * p.scaleMultiplier;
      if (feetY > DISCO_TOP_BEAM_Y || headY < 0.25) continue;
      const lx = pos.x * c - pos.z * s;
      const lz = pos.x * s + pos.z * c;
      const beamHalf = ctx.arena.halfExtent * 1.13;
      const hitBeam1 = Math.abs(lz) < 0.42 && Math.abs(lx) < beamHalf;
      const hitBeam2 = Math.abs(lx) < 0.42 && Math.abs(lz) < beamHalf;
      if (hitBeam1 || hitBeam2) {
        ctx.eliminatePlayer(p.id, null, 'Disco Laser');
      }
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    // Pure teleport Blink (instant position warp, zero dash velocity, safe against void!)
    const pos = player.getPosition();
    const yaw = player.getFacingYaw();
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    let nx = pos.x;
    let nz = pos.z;
    for (const dist of [2.6, 2.0, 1.4, 0.8]) {
      const cx = pos.x + dx * dist;
      const cz = pos.z + dz * dist;
      if (ctx.arena.isOverSolidFloor(cx, cz)) {
        nx = cx;
        nz = cz;
        break;
      }
    }
    const groundY = ctx.arena.getSafeGroundHeightAt(nx, nz);
    const ny = Math.max(pos.y + 0.12, groundY > -20 ? groundY + 0.62 : pos.y + 0.12);
    ctx.entities.spawnShockwave(pos.x, pos.y, pos.z, 1.2, 0x00f5d4);
    player.setPosition(nx, ny, nz);
    ctx.entities.spawnShockwave(nx, ny, nz, 1.4, 0xff2e93);
    this.blinkGrace.set(player.id, 0.28);
    ctx.audio.playBlink();
    return true;
  }

  public dispose(ctx: RoundContext): void {
    if (this.discoGroup) {
      ctx.scene.remove(this.discoGroup);
      this.discoGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.discoGroup = null;
    }
  }
}

// 11. Meteor Shower [Action: SHIELD]
export class MeteorShowerMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'meteor_shower',
    name: 'Meteor Shower',
    description: 'Dodge flaming meteors marked by warning rings! Action triggers a temporary Shield Bubble.',
    rulesSummary: 'Watch glowing floor rings for incoming meteors. Press Action for a 1.3s Shield!',
    actionSpec: { label: 'SHIELD', cooldown: 3.0, description: 'Activate brief protective Shield Bubble' },
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new MeteorShowerMode(),
  };

  private spawnTimer = 0.6;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.spawnTimer = 0.6;
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const interval = Math.max(0.32, 1.15 - ctx.elapsed * 0.022);
      this.spawnTimer = interval;
      const spread = ctx.arena.halfExtent - 0.8;
      // Aim 50% near a random alive player, 50% random spot
      const alive = ctx.getAlivePlayers();
      let tx = (Math.random() - 0.5) * 2 * spread;
      let tz = (Math.random() - 0.5) * 2 * spread;
      if (alive.length > 0 && Math.random() < 0.55) {
        const target = alive[Math.floor(Math.random() * alive.length)].getPosition();
        tx = target.x + (Math.random() - 0.5) * 2.4;
        tz = target.z + (Math.random() - 0.5) * 2.4;
      }
      ctx.entities.spawnMeteor(tx, tz, 1.35);
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    player.shieldTimer = 1.35;
    ctx.audio.playShield();
    player.triggerSquash(-0.2);
    return true;
  }
}

// 12. Floor is Lava [Action: SHOVE]
export class FloorIsLavaMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'floor_is_lava',
    name: 'Floor is Lava',
    description: 'Climb elevated ledges and crates before the floor turns to lava — press Action to shove rivals off!',
    rulesSummary: 'Get off the ground (y > 0.35m) whenever LAVA! erupts. Press Action to shove rivals into the lava!',
    actionSpec: { label: 'SHOVE', cooldown: 1.8, description: 'Shove nearby rivals off ledges into the lava' },
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new FloorIsLavaMode(),
  };

  private phase: 'safe' | 'warning' | 'lava' = 'safe';
  private phaseTimer = 3.2;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.phase = 'safe';
    this.phaseTimer = 3.2;
    ctx.arena.setLavaHeight(-1.2, false);
    ctx.modeData.lavaWarning = false;
    ctx.modeData.lavaActive = false;
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.phaseTimer -= dt;
    if (this.phase === 'safe') {
      ctx.arena.setLavaHeight(-1.2, false);
      ctx.modeData.lavaWarning = false;
      ctx.modeData.lavaActive = false;
      if (this.phaseTimer <= 0) {
        this.phase = 'warning';
        this.phaseTimer = 2.4;
        ctx.audio.playWarning();
        ctx.setModeStatus('LAVA SOON!');
      }
    } else if (this.phase === 'warning') {
      const progress = 1 - Math.max(0, this.phaseTimer / 2.4);
      ctx.arena.setLavaHeight(-0.6 + progress * 0.72, true);
      ctx.modeData.lavaWarning = true;
      ctx.modeData.lavaActive = false;
      if (this.phaseTimer <= 0) {
        this.phase = 'lava';
        this.phaseTimer = 3.3;
        ctx.audio.playExplosion();
        ctx.addCameraTrauma(0.4);
        ctx.setModeStatus('LAVA!');
      }
    } else {
      ctx.arena.setLavaHeight(0.24, true);
      ctx.modeData.lavaWarning = false;
      ctx.modeData.lavaActive = true;
      for (const p of ctx.getAlivePlayers()) {
        const pos = p.getPosition();
        // Foot level below 0.32m touches the molten base floor (matched to 0.50m slime bottom)
        const footY = pos.y - 0.5 * p.scaleMultiplier;
        if (footY < 0.32) {
          ctx.eliminatePlayer(p.id, null, 'Molten Lava');
        }
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'safe';
        this.phaseTimer = 3.0;
        ctx.arena.setLavaHeight(-1.2, false);
        ctx.setModeStatus('SAFE');
      }
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    const pos = player.getPosition();
    const yaw = player.getFacingYaw();
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);

    // Directional shove blast in front of the player (zero self-dash, pure knockback on rivals!)
    ctx.entities.spawnShockwave(pos.x + fwdX * 0.75, pos.y, pos.z + fwdZ * 0.75, 2.35, 0xff9f1c);
    player.triggerSquash(0.24);

    let hitAnyone = false;
    for (const other of ctx.getAlivePlayers()) {
      if (other.id === player.id || other.movementLocked || ctx.areTeammates(player.id, other.id)) continue;
      const op = other.getPosition();
      if (Math.abs(op.y - pos.y) > 1.65) continue;
      const dx = op.x - pos.x;
      const dz = op.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= 2.9) continue;

      const awayX = d > 0.01 ? dx / d : fwdX;
      const awayZ = d > 0.01 ? dz / d : fwdZ;
      const dot = awayX * fwdX + awayZ * fwdZ;
      if (d < 1.25 || dot > 0.15) {
        let dirX = fwdX * 0.6 + awayX * 0.4;
        let dirZ = fwdZ * 0.6 + awayZ * 0.4;
        const dirLen = Math.hypot(dirX, dirZ) || 1;
        dirX /= dirLen;
        dirZ /= dirLen;
        const strength = (1 - d / 2.9) * 5.5 + 7.5;
        other.addKnockback(dirX * strength, 3.8, dirZ * strength);
        hitAnyone = true;
      }
    }

    if (hitAnyone) {
      ctx.audio.playStomp();
      ctx.addCameraTrauma(0.26);
    } else {
      ctx.audio.playBump();
    }
    return true;
  }

  public dispose(ctx: RoundContext): void {
    ctx.arena.setLavaHeight(-2, false);
  }
}

// 13. Red Light, Green Light [Move+Jump]
export class RedLightGreenLightMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'red_light_green_light',
    name: 'Red Light, Green Light',
    description: 'Giant 3D Eye switches Green → Yellow → Red. Moving on Red shatters you instantly!',
    rulesSummary: 'Freeze completely on RED! Try nudging rivals right as Yellow turns to Red.',
    actionSpec: null,
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new RedLightGreenLightMode(),
  };

  private state: 'green' | 'yellow' | 'red' = 'green';
  private stateTimer = 3.2;
  private redGrace = 0;
  private eyeGroup: THREE.Group | null = null;
  private irisMat: THREE.MeshStandardMaterial | null = null;
  private ringMat: THREE.MeshBasicMaterial | null = null;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.state = 'green';
    this.stateTimer = 3.2;
    this.redGrace = 0;
    ctx.modeData.lightState = 'green';

    // Build Giant 3D Floating Eye at north edge
    this.eyeGroup = new THREE.Group();
    this.eyeGroup.position.set(0, 4.4, -8.8);
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(1.65, 22, 18),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 })
    );
    this.irisMat = new THREE.MeshStandardMaterial({
      color: 0x2ed573,
      emissive: 0x2ed573,
      emissiveIntensity: 0.65,
    });
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.85, 16, 14), this.irisMat);
    iris.position.set(0, 0, 1.15);
    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0x111524 })
    );
    pupil.position.set(0, 0, 1.72);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x2ed573 });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.16, 10, 32), this.ringMat);
    this.eyeGroup.add(sclera, iris, pupil, halo);
    ctx.scene.add(this.eyeGroup);

    ctx.setModeStatus('GREEN');
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.stateTimer -= dt;
    if (this.eyeGroup) {
      this.eyeGroup.position.y = 4.4 + Math.sin(ctx.elapsed * 2.6) * 0.22;
    }

    if (this.state === 'green' && this.stateTimer <= 0) {
      this.state = 'yellow';
      this.stateTimer = 1.05;
      ctx.modeData.lightState = 'yellow';
      this.setEyeColor(0xffc312);
      ctx.audio.playWarning();
      ctx.setModeStatus('YELLOW');
    } else if (this.state === 'yellow' && this.stateTimer <= 0) {
      this.state = 'red';
      this.stateTimer = 2.1 + Math.random() * 1.1;
      this.redGrace = 0.28;
      ctx.modeData.lightState = 'red';
      this.setEyeColor(0xff2e55);
      ctx.audio.playTick(true);
      ctx.setModeStatus('RED! FREEZE');
    } else if (this.state === 'red') {
      this.redGrace = Math.max(0, this.redGrace - dt);
      if (this.redGrace <= 0) {
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          const vel = p.getVelocity();
          const speed = Math.hypot(vel.x, vel.z);
          if (speed > 0.65) {
            ctx.eliminatePlayer(p.id, null, 'Moved on Red Light');
          }
        }
      }
      if (this.stateTimer <= 0) {
        this.state = 'green';
        this.stateTimer = 2.4 + Math.random() * 1.6;
        ctx.modeData.lightState = 'green';
        this.setEyeColor(0x2ed573);
        ctx.audio.playUiClick();
        ctx.setModeStatus('GREEN');
      }
    }
  }

  private setEyeColor(hex: number): void {
    if (this.irisMat) {
      this.irisMat.color.setHex(hex);
      this.irisMat.emissive.setHex(hex);
    }
    if (this.ringMat) {
      this.ringMat.color.setHex(hex);
    }
  }

  public dispose(ctx: RoundContext): void {
    if (this.eyeGroup) {
      ctx.scene.remove(this.eyeGroup);
      this.eyeGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.eyeGroup = null;
    }
  }
}

// 14. Falling Blocks [Move+Jump]
const BLOCK_COLORS = [0x00f5d4, 0xffbe0b, 0x9b5de5, 0xff4757, 0x2ed573, 0x1e90ff];

export class FallingBlocksMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'falling_blocks',
    name: 'Falling Blocks',
    description: 'Giant colorful arcade blocks slam from the sky and stay as climbable obstacles!',
    rulesSummary: 'Dodge the falling block shadows so you aren’t crushed, then climb them!',
    actionSpec: null,
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new FallingBlocksMode(),
  };

  private spawnTimer = 0.8;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.spawnTimer = 0.8;
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = Math.max(0.75, 1.75 - ctx.elapsed * 0.025);
      const spread = ctx.arena.halfExtent - 2.0;
      const x = Math.round(((Math.random() - 0.5) * 2 * spread) / 1.5) * 1.5;
      const z = Math.round(((Math.random() - 0.5) * 2 * spread) / 1.5) * 1.5;
      const shapes: Array<[number, number, number]> = [
        [2.2, 1.35, 2.2],
        [3.2, 1.25, 1.6],
        [1.6, 1.25, 3.2],
        [2.0, 1.8, 2.0],
      ];
      const [w, h, d] = shapes[Math.floor(Math.random() * shapes.length)];
      const col = BLOCK_COLORS[Math.floor(Math.random() * BLOCK_COLORS.length)];
      ctx.entities.spawnFallingBlock(x, z, w, h, d, col);
    }
  }
}
