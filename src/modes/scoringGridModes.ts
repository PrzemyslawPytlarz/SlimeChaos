import * as THREE from 'three';
import { COLOR_DROP_COLORS } from '../arena/BaseArena';
import { PlayerRuntimeView, RoundContext } from '../core/RoundContext';
import { PlayerId, StandingsEntry } from '../core/types';
import { BaseGameMode, ModeMetadata } from './BaseGameMode';

// 15. Crumble Chaos [Action: GROUND POUND] (7x7 tile grid)
export class CrumbleChaosMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'crumble_chaos',
    name: 'Crumble Chaos',
    description: 'Destructible 7×7 tile floor cracks and drops behind you! Ground Pound shatters a nearby ring.',
    rulesSummary: 'Keep moving across solid tiles! Action Ground Pound cracks surrounding tiles.',
    actionSpec: { label: 'GROUND POUND', cooldown: 2.5, description: 'Shatter nearby ring of floor tiles' },
    showStandings: false,
    gridType: 'crumble7',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new CrumbleChaosMode(),
  };

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext): void {
    if (ctx.elapsed < 1.1) return;
    for (const p of ctx.getAlivePlayers()) {
      if (!p.isGrounded) continue;
      const pos = p.getPosition();
      const tile = ctx.arena.getTileAt(pos.x, pos.z);
      if (tile && tile.state === 'solid') {
        ctx.arena.crumbleTile(tile.index);
      }
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    const pos = player.getPosition();
    ctx.entities.spawnShockwave(pos.x, 0.12, pos.z, 3.6, 0xff7f50);
    ctx.audio.playStomp();
    ctx.addCameraTrauma(0.45);
    player.triggerSquash(0.35);

    // Crack a ring of nearby tiles (preserving the player's own tile briefly for fair play!)
    const ownTile = ctx.arena.getTileAt(pos.x, pos.z);
    for (const tile of ctx.arena.getGridTiles()) {
      if (tile.state !== 'solid') continue;
      if (ownTile && tile.index === ownTile.index) continue;
      const d = Math.hypot(tile.x - pos.x, tile.z - pos.z);
      if (d <= 3.3) {
        ctx.arena.crumbleTile(tile.index);
      }
    }
    // Slight radial nudge to nearby rivals (no friendly-fire)
    for (const other of ctx.getAlivePlayers()) {
      if (other.id === player.id || ctx.areTeammates(player.id, other.id)) continue;
      const op = other.getPosition();
      const dx = op.x - pos.x;
      const dz = op.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 3.6 && d > 0.01) {
        other.addKnockback((dx / d) * 6.5, 3.5, (dz / d) * 6.5);
      }
    }
    return true;
  }
}

// 16. Color Drop [Move+Jump] (6x6 tile grid + Giant 3D Color Billboard)
export class ColorDropMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'color_drop',
    name: 'Color Drop',
    description: 'Read the Giant 3D Color Billboard and sprint onto a matching tile before the rest vanish!',
    rulesSummary: 'Only the billboard color stays solid when the timer hits zero.',
    actionSpec: null,
    showStandings: false,
    gridType: 'colorDrop6',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new ColorDropMode(),
  };

  private phase: 'announce' | 'dropped' = 'announce';
  private timer = 4.5;
  private wave = 0;
  private safeColorIndex = 0;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.wave = 0;
    this.pickNextColor(ctx);
  }

  private pickNextColor(ctx: RoundContext): void {
    this.wave++;
    this.phase = 'announce';
    this.timer = Math.max(2.4, 4.5 - (this.wave - 1) * 0.25);
    this.safeColorIndex = Math.floor(Math.random() * COLOR_DROP_COLORS.length);
    const chosen = COLOR_DROP_COLORS[this.safeColorIndex];
    ctx.modeData.safeColorIndex = this.safeColorIndex;
    ctx.arena.restoreAllColorTiles();
    ctx.arena.setColorDropSafeColor(this.safeColorIndex, chosen.hex, chosen.name);
    ctx.audio.playWarning();
    ctx.setModeStatus(`${chosen.name} (${this.timer.toFixed(1)}s)`);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.timer -= dt;
    const chosen = COLOR_DROP_COLORS[this.safeColorIndex];
    if (this.phase === 'announce') {
      ctx.setModeStatus(`${chosen.name} (${Math.max(0, this.timer).toFixed(1)}s)`);
      if (this.timer <= 0) {
        this.phase = 'dropped';
        this.timer = 2.4;
        ctx.arena.dropNonMatchingColorTiles(this.safeColorIndex);
        ctx.audio.playStomp();
        ctx.addCameraTrauma(0.38);
        ctx.setModeStatus(`${chosen.name} ONLY!`);
      }
    } else if (this.timer <= 0) {
      this.pickNextColor(ctx);
    }
  }
}

// 17. Crown Hoarder [Move+Jump] (Live Standings, Respawn)
export class CrownHoarderMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'crown_hoarder',
    name: 'Crown Hoarder',
    description: 'Hold the golden crown to rack up points! Running directly into the holder steals it.',
    rulesSummary: 'Wear the crown to earn 10 pts/sec. Bump the holder to snatch it onto your own head!',
    actionSpec: null,
    showStandings: true,
    gridType: 'none',
    allowRespawn: true,
    accentColor: '#2B3A67',
    create: () => new CrownHoarderMode(),
  };

  private holderId: PlayerId | null = null;
  private stealCooldown = 0;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.holderId = null;
    this.stealCooldown = 0;
    ctx.modeData.crownHolderId = null;
    for (const p of ctx.players) {
      p.score = 0;
      p.setHatType('none');
    }
    ctx.entities.spawnCrownPickup(0, 1.2, 0);
    ctx.setModeStatus('GRAB CROWN');
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.stealCooldown = Math.max(0, this.stealCooldown - dt);

    if (this.holderId !== null) {
      const holder = ctx.getPlayer(this.holderId);
      if (!holder || !holder.alive) {
        this.holderId = null;
        ctx.modeData.crownHolderId = null;
        ctx.entities.spawnCrownPickup(0, 1.4, 0);
        ctx.setModeStatus('CROWN DROPPED');
      } else {
        holder.score += dt * 10;
        holder.setOverheadTag(`CROWN ${Math.floor(holder.score)}`);
      }
    } else {
      // Check if anyone picks up the dropped crown
      for (const p of ctx.getAlivePlayers()) {
        const pos = p.getPosition();
        if (ctx.entities.consumeNearestPickup('crown', pos.x, pos.y, pos.z, 1.25)) {
          this.giveCrown(ctx, p);
          break;
        }
      }
      if (this.holderId === null && ctx.entities.countPickups('crown') === 0) {
        ctx.entities.spawnCrownPickup(0, 1.4, 0);
      }
    }
  }

  private giveCrown(ctx: RoundContext, p: PlayerRuntimeView): void {
    for (const other of ctx.players) {
      other.setHatType('none');
      other.setOverheadTag(null);
    }
    this.holderId = p.id;
    ctx.modeData.crownHolderId = p.id;
    p.setHatType('crown');
    this.stealCooldown = 0.85;
    ctx.audio.playCoin();
    ctx.setModeStatus(`CROWN: ${p.name}`);
  }

  public onPlayerCollision(ctx: RoundContext, a: PlayerRuntimeView, b: PlayerRuntimeView): void {
    if (this.stealCooldown > 0 || this.holderId === null) return;
    if (a.id === this.holderId && b.alive) {
      this.giveCrown(ctx, b);
    } else if (b.id === this.holderId && a.alive) {
      this.giveCrown(ctx, a);
    }
  }

  public onPlayerEliminated(ctx: RoundContext, victim: PlayerRuntimeView): void {
    if (this.holderId === victim.id) {
      victim.setHatType('none');
      victim.setOverheadTag(null);
      this.holderId = null;
      ctx.modeData.crownHolderId = null;
      ctx.entities.spawnCrownPickup(0, 1.4, 0);
      ctx.setModeStatus('CROWN DROPPED');
    }
  }

  public getStandings(ctx: RoundContext): StandingsEntry[] {
    if (ctx.isTeamRound) {
      return this.buildTeamStandings(ctx, (sum) => `${Math.floor(sum)} pts`, 50);
    }
    const target = Math.max(50, ...ctx.players.map((p) => p.score));
    return [...ctx.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        playerId: p.id,
        name: p.id === this.holderId ? `[CROWN] ${p.name}` : p.name,
        color: p.colorCss,
        score: p.score,
        maxScore: target,
        displayValue: `${Math.floor(p.score)} pts`,
        alive: p.alive,
      }));
  }

  public checkRoundEnd(ctx: RoundContext) {
    if (ctx.timeRemaining <= 0) {
      return { ended: true, reason: 'Time is up!' };
    }
    return { ended: false, reason: '' };
  }
}

// 18. Gold Rush [Move+Jump] (Live Standings, Respawn)
export class GoldRushMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'gold_rush',
    name: 'Gold Rush',
    description: 'Collect spinning golden coins! Bump rivals to spill coins right out of their stash.',
    rulesSummary: 'Most coins when time runs out wins! Falling off spills coins too.',
    actionSpec: null,
    showStandings: true,
    gridType: 'none',
    allowRespawn: true,
    accentColor: '#2B3A67',
    create: () => new GoldRushMode(),
  };

  private spawnTimer = 0;
  private spillCooldown: Map<string, number> = new Map();

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.spawnTimer = 0;
    this.spillCooldown.clear();
    for (const p of ctx.players) p.score = 0;
    for (let i = 0; i < 8; i++) this.spawnRandomCoin(ctx);
    ctx.setModeStatus(null);
  }

  private spawnRandomCoin(ctx: RoundContext): void {
    const spread = ctx.arena.halfExtent - 1.5;
    for (let tries = 0; tries < 8; tries++) {
      const x = (Math.random() - 0.5) * 2 * spread;
      const z = (Math.random() - 0.5) * 2 * spread;
      const gy = ctx.arena.getSafeGroundHeightAt(x, z);
      if (gy > -20) {
        ctx.entities.spawnCoin(x, gy + 0.75, z);
        return;
      }
    }
    ctx.entities.spawnCoin(0, 1.5, 0);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    for (const [k, cd] of this.spillCooldown) {
      if (cd - dt <= 0) this.spillCooldown.delete(k);
      else this.spillCooldown.set(k, cd - dt);
    }

    this.spawnTimer += dt;
    if (this.spawnTimer >= 0.9 && ctx.entities.countPickups('coin') < 12) {
      this.spawnTimer = 0;
      this.spawnRandomCoin(ctx);
    }

    for (const p of ctx.getAlivePlayers()) {
      const pos = p.getPosition();
      while (ctx.entities.consumeNearestPickup('coin', pos.x, pos.y, pos.z, 1.15)) {
        p.score += 1;
        ctx.audio.playCoin();
      }
      p.setOverheadTag(`${Math.floor(p.score)} COINS`);
    }
  }

  public onPlayerCollision(ctx: RoundContext, a: PlayerRuntimeView, b: PlayerRuntimeView): void {
    const key = a.id < b.id ? `${a.id}_${b.id}` : `${b.id}_${a.id}`;
    if (this.spillCooldown.has(key)) return;
    const spA = a.getSpeedHorizontal();
    const spB = b.getSpeedHorizontal();
    if (Math.max(spA, spB) < 1.2) return;

    const victim = spA >= spB ? b : a;
    if (victim.score <= 0) return;

    const spill = Math.min(3, Math.floor(victim.score));
    victim.score -= spill;
    const pos = victim.getPosition();
    for (let i = 0; i < spill; i++) {
      const ang = (i / spill) * Math.PI * 2 + Math.random();
      ctx.entities.spawnCoin(
        pos.x + Math.cos(ang) * 1.1,
        pos.y + 0.7,
        pos.z + Math.sin(ang) * 1.1,
        Math.cos(ang) * 3.5,
        4.2,
        Math.sin(ang) * 3.5
      );
    }
    this.spillCooldown.set(key, 0.8);
    ctx.audio.playBump();
  }

  public onPlayerEliminated(ctx: RoundContext, victim: PlayerRuntimeView): void {
    // Spill 2 coins on void fall penalty
    const lost = Math.min(2, Math.floor(victim.score));
    victim.score -= lost;
    for (let i = 0; i < lost; i++) this.spawnRandomCoin(ctx);
  }

  public getStandings(ctx: RoundContext): StandingsEntry[] {
    if (ctx.isTeamRound) {
      return this.buildTeamStandings(ctx, (sum) => `${Math.floor(sum)} coins`, 10);
    }
    const maxScore = Math.max(10, ...ctx.players.map((p) => p.score));
    return [...ctx.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.colorCss,
        score: p.score,
        maxScore,
        displayValue: `${Math.floor(p.score)} coins`,
        alive: p.alive,
      }));
  }

  public checkRoundEnd(ctx: RoundContext) {
    if (ctx.timeRemaining <= 0) return { ended: true, reason: 'Gold Rush complete!' };
    return { ended: false, reason: '' };
  }
}

// 19. Hill King [Action: STOMP] (Live Standings, Respawn)
export class HillKingMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'hill_king',
    name: 'Hill King',
    description: 'Hold the relocating glowing capture zone to score! Use Stomp to blast rivals out.',
    rulesSummary: 'Stand inside the glowing hill for points. Zone relocates every 8s. Action: Stomp!',
    actionSpec: { label: 'STOMP', cooldown: 2.2, description: 'Blast rivals out of the capture hill' },
    showStandings: true,
    gridType: 'none',
    allowRespawn: true,
    accentColor: '#2B3A67',
    create: () => new HillKingMode(),
  };

  private hillX = 0;
  private hillZ = 0;
  private hillRadius = 2.65;
  private relocateTimer = 11.0;
  private hillMesh: THREE.Group | null = null;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    for (const p of ctx.players) p.score = 0;

    this.hillMesh = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(this.hillRadius - 0.25, this.hillRadius, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x00f5d4, side: THREE.DoubleSide })
    );
    const fillGeo = new THREE.CircleGeometry(this.hillRadius - 0.25, 36);
    fillGeo.rotateX(-Math.PI / 2);
    const fill = new THREE.Mesh(
      fillGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      })
    );
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(this.hillRadius, this.hillRadius, 2.2, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
      })
    );
    beacon.position.y = 1.1;
    this.hillMesh.add(ring, fill, beacon);
    ctx.scene.add(this.hillMesh);

    this.relocateHill(ctx, true);
    ctx.setModeStatus('HOLD HILL');
  }

  private relocateHill(ctx: RoundContext, centerFirst = false): void {
    this.relocateTimer = 11.0;
    if (centerFirst) {
      this.hillX = 0;
      this.hillZ = 0;
    } else {
      const candidates = [
        { x: 0, z: 0 },
        { x: -4.2, z: -3.5 },
        { x: 4.2, z: -3.5 },
        { x: -4.2, z: 3.5 },
        { x: 4.2, z: 3.5 },
        { x: 0, z: -4.6 },
        { x: 0, z: 4.6 },
      ].filter((c) => ctx.arena.isOverSolidFloor(c.x, c.z));
      const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? { x: 0, z: 0 };
      this.hillX = pick.x;
      this.hillZ = pick.z;
    }
    ctx.modeData.hillX = this.hillX;
    ctx.modeData.hillZ = this.hillZ;
    const gy = Math.max(0, ctx.arena.getSafeGroundHeightAt(this.hillX, this.hillZ));
    if (this.hillMesh) {
      this.hillMesh.position.set(this.hillX, gy + 0.07, this.hillZ);
    }
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.relocateTimer -= dt;
    if (this.relocateTimer <= 0) {
      this.relocateHill(ctx, false);
      ctx.audio.playCardReveal();
      ctx.setModeStatus('HILL MOVED');
    }

    for (const p of ctx.getAlivePlayers()) {
      const pos = p.getPosition();
      const d = Math.hypot(pos.x - this.hillX, pos.z - this.hillZ);
      if (d <= this.hillRadius) {
        p.score += dt * 10;
      }
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    const pos = player.getPosition();
    ctx.entities.spawnShockwave(pos.x, pos.y - 0.25, pos.z, 3.8, player.colorHex);
    ctx.audio.playStomp();
    ctx.addCameraTrauma(0.35);
    player.triggerSquash(0.32);

    for (const other of ctx.getAlivePlayers()) {
      if (other.id === player.id || ctx.areTeammates(player.id, other.id)) continue;
      const op = other.getPosition();
      const dx = op.x - pos.x;
      const dz = op.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 4.0 && d > 0.01) {
        other.addKnockback((dx / d) * 10.5, 4.5, (dz / d) * 10.5);
      }
    }
    return true;
  }

  public getStandings(ctx: RoundContext): StandingsEntry[] {
    if (ctx.isTeamRound) {
      return this.buildTeamStandings(ctx, (sum) => `${Math.floor(sum)} pts`, 50);
    }
    const maxScore = Math.max(50, ...ctx.players.map((p) => p.score));
    return [...ctx.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.colorCss,
        score: p.score,
        maxScore,
        displayValue: `${Math.floor(p.score)} pts`,
        alive: p.alive,
      }));
  }

  public checkRoundEnd(ctx: RoundContext) {
    if (ctx.timeRemaining <= 0) return { ended: true, reason: 'Hill King complete!' };
    return { ended: false, reason: '' };
  }

  public dispose(ctx: RoundContext): void {
    if (this.hillMesh) {
      ctx.scene.remove(this.hillMesh);
      this.hillMesh.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.hillMesh = null;
    }
  }
}

// 20. Paint War [Action: SPLASH] (8x8 tile grid, Live Standings, Respawn)
export class PaintWarMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'paint_war',
    name: 'Paint War',
    description: '8×8 floor grid paints in your color as you walk! Action unleashes a 3×3 Paint Splash.',
    rulesSummary: 'Claim the most tiles on the 8×8 grid before the buzzer! Action paints a 3×3 burst.',
    actionSpec: { label: 'SPLASH', cooldown: 2.6, description: 'Paint a 3×3 burst of tiles around you' },
    showStandings: true,
    gridType: 'paint8',
    allowRespawn: true,
    accentColor: '#2B3A67',
    create: () => new PaintWarMode(),
  };

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    for (const p of ctx.players) p.score = 0;
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext): void {
    for (const p of ctx.getAlivePlayers()) {
      if (!p.isGrounded) continue;
      const pos = p.getPosition();
      const tile = ctx.arena.getTileAt(pos.x, pos.z);
      if (tile && tile.ownerId !== p.id) {
        const paintHex =
          ctx.isTeamRound && p.teamId !== null ? ctx.getTeamColorHex(p.teamId) : p.colorHex;
        ctx.arena.paintTile(tile.index, p.id, paintHex);
      }
    }
    this.recomputeCounts(ctx);
  }

  private recomputeCounts(ctx: RoundContext): void {
    const counts = new Map<PlayerId, number>();
    for (const p of ctx.players) counts.set(p.id, 0);
    for (const tile of ctx.arena.getGridTiles()) {
      if (tile.ownerId !== null) {
        counts.set(tile.ownerId, (counts.get(tile.ownerId) ?? 0) + 1);
      }
    }
    for (const p of ctx.players) {
      p.score = counts.get(p.id) ?? 0;
    }
  }

  public onPlayerAction(ctx: RoundContext, player: PlayerRuntimeView): boolean {
    const pos = player.getPosition();
    const center = ctx.arena.getTileAt(pos.x, pos.z);
    if (!center) return false;

    const paintHex =
      ctx.isTeamRound && player.teamId !== null ? ctx.getTeamColorHex(player.teamId) : player.colorHex;
    for (const tile of ctx.arena.getGridTiles()) {
      if (Math.abs(tile.row - center.row) <= 1 && Math.abs(tile.col - center.col) <= 1) {
        ctx.arena.paintTile(tile.index, player.id, paintHex);
      }
    }
    ctx.entities.spawnShockwave(pos.x, 0.14, pos.z, 3.2, paintHex);
    ctx.audio.playSplash();
    player.triggerSquash(0.28);
    this.recomputeCounts(ctx);
    return true;
  }

  public getStandings(ctx: RoundContext): StandingsEntry[] {
    const totalTiles = Math.max(1, ctx.arena.getGridTiles().length);
    if (ctx.isTeamRound) {
      return this.buildTeamStandings(ctx, (sum) => `${Math.round(sum)}/${totalTiles}`, totalTiles);
    }
    return [...ctx.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.colorCss,
        score: p.score,
        maxScore: totalTiles,
        displayValue: `${Math.round(p.score)}/${totalTiles}`,
        alive: p.alive,
      }));
  }

  public checkRoundEnd(ctx: RoundContext) {
    if (ctx.timeRemaining <= 0) return { ended: true, reason: 'Paint War complete!' };
    return { ended: false, reason: '' };
  }
}
