import { PlayerRuntimeView, RoundContext } from '../core/RoundContext';
import { createEmptyInputFrame, PlayerInputFrame } from './InputProvider';

/**
 * Context-aware AI bot brain covering all 20 modes, arena edge safety,
 * hazard avoidance, and active Chaos Cards.
 */
export class BotBrain {
  private wanderAngle: number;
  private wanderTimer = 0;
  private jumpCooldown = 0;
  private emergencyJumpsUsed = 0;
  private fakeoutJumpTimer: number;
  private actionDelay = 0;

  constructor(seed: number) {
    this.wanderAngle = seed * 1.7 + 0.5;
    this.fakeoutJumpTimer = 1.6 + (seed % 4) * 0.75 + Math.random() * 1.8;
  }

  public computeInput(
    self: PlayerRuntimeView,
    ctx: RoundContext,
    modeId: string,
    dt: number
  ): PlayerInputFrame {
    const out = createEmptyInputFrame();
    if (!self.alive) return out;

    this.wanderTimer -= dt;
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.fakeoutJumpTimer -= dt;
    this.actionDelay = Math.max(0, this.actionDelay - dt);
    if (self.isGrounded) {
      this.emergencyJumpsUsed = 0;
    }

    const pos = self.getPosition();
    const aliveOthers = ctx
      .getAlivePlayers()
      .filter((p) => p.id !== self.id && !ctx.areTeammates(self.id, p.id));

    // Special case: Laser Commander turret pilot aims with slight lead & fires early when locked on
    if (modeId === 'laser_commander' && self.role === 'pilot') {
      const target = this.findNearestPlayer(pos.x, pos.z, aliveOthers);
      if (target) {
        const tp = target.getPosition();
        const tv = target.getVelocity();
        const beamX = (ctx.modeData.beamX as number) ?? 0;
        const beamZ = (ctx.modeData.beamZ as number) ?? 0;
        const beamState = (ctx.modeData.beamState as string) ?? 'aim';
        const leadX = tp.x + tv.x * 0.28;
        const leadZ = tp.z + tv.z * 0.28;
        const dx = leadX - beamX;
        const dz = leadZ - beamZ;
        const d = Math.hypot(dx, dz);
        if (d > 0.2) {
          out.moveX = dx / d;
          out.moveZ = dz / d;
        }
        if (beamState === 'aim' && d < 1.35 && this.actionDelay <= 0) {
          out.actionPressed = true;
          this.actionDelay = 0.55;
        }
      }
      return out;
    }

    // Special case: Red Light, Green Light — freeze on red/yellow!
    if (modeId === 'red_light_green_light') {
      const lightState = ctx.modeData.lightState as string | undefined;
      if (lightState === 'red' || lightState === 'yellow') {
        return out; // Freeze completely!
      }
    }

    let desiredX = 0;
    let desiredZ = 0;
    let wantJump = false;
    let wantAction = false;

    const nearestEnemy = this.findNearestPlayer(pos.x, pos.z, aliveOthers);
    const enemyDist = nearestEnemy
      ? Math.hypot(nearestEnemy.getPosition().x - pos.x, nearestEnemy.getPosition().z - pos.z)
      : 999;

    let quickDoubleJump = false;

    // 1. Mode-specific goal vector
    if (modeId === 'color_drop') {
      const safeColor = ctx.modeData.safeColorIndex as number | undefined;
      if (safeColor !== undefined) {
        const tiles = ctx.arena.getGridTiles().filter((t) => t.colorIndex === safeColor && t.state !== 'fallen');
        const best = this.findNearestPoint(pos.x, pos.z, tiles);
        if (best) {
          desiredX = best.x - pos.x;
          desiredZ = best.z - pos.z;
        }
      }
    } else if (modeId === 'crumble_chaos') {
      const solidTiles = ctx.arena.getGridTiles().filter((t) => t.state === 'solid');
      const best = this.findNearestPoint(pos.x, pos.z, solidTiles);
      if (best) {
        desiredX = best.x - pos.x;
        desiredZ = best.z - pos.z;
      }
      if (nearestEnemy && enemyDist < 2.8 && self.actionCooldown <= 0 && this.actionDelay <= 0) {
        wantAction = true;
      }
    } else if (modeId === 'floor_is_lava') {
      const lavaWarning = Boolean(ctx.modeData.lavaWarning || ctx.modeData.lavaActive);
      if (lavaWarning && ctx.arena.elevatedPoints.length > 0) {
        const high = this.findNearestPoint(pos.x, pos.z, ctx.arena.elevatedPoints);
        if (high) {
          desiredX = high.x - pos.x;
          desiredZ = high.z - pos.z;
          const d = Math.hypot(desiredX, desiredZ);
          if (d < 2.6 && pos.y < high.y + 0.5) {
            wantJump = true;
          }
        }
      } else if (nearestEnemy) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
      }
      // Shove nearby rivals off ledges/crates into the lava!
      if (nearestEnemy && enemyDist < 2.4 && self.actionCooldown <= 0 && this.actionDelay <= 0) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
        wantAction = true;
      }
    } else if (modeId === 'king_of_the_ring') {
      const ringRadius = (ctx.modeData.ringRadius as number) ?? 7;
      const distCenter = Math.hypot(pos.x, pos.z);
      if (distCenter > ringRadius * 0.72) {
        desiredX = -pos.x;
        desiredZ = -pos.z;
      } else if (nearestEnemy) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
        if (enemyDist < 2.8 && self.actionCooldown <= 0) wantAction = true;
      }
    } else if (modeId === 'hill_king') {
      const hx = (ctx.modeData.hillX as number) ?? 0;
      const hz = (ctx.modeData.hillZ as number) ?? 0;
      desiredX = hx - pos.x;
      desiredZ = hz - pos.z;
      if (enemyDist < 2.6 && self.actionCooldown <= 0) wantAction = true;
    } else if (modeId === 'paint_war') {
      const unowned = ctx.arena.getGridTiles().filter((t) => t.ownerId !== self.id);
      const best = this.findNearestPoint(pos.x, pos.z, unowned);
      if (best) {
        desiredX = best.x - pos.x;
        desiredZ = best.z - pos.z;
      }
      if (self.actionCooldown <= 0 && this.actionDelay <= 0) {
        wantAction = true;
      }
    } else if (modeId === 'gold_rush') {
      const coins = ctx.entities.getPickupSnapshots().filter((p) => p.type === 'coin');
      const coin = this.findNearestPoint(pos.x, pos.z, coins);
      if (coin) {
        desiredX = coin.x - pos.x;
        desiredZ = coin.z - pos.z;
      } else if (nearestEnemy) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
      }
    } else if (modeId === 'crown_hoarder') {
      const holderId = ctx.modeData.crownHolderId as number | null | undefined;
      if (holderId === self.id) {
        // Evade nearest enemy while staying centered
        if (nearestEnemy) {
          desiredX = pos.x - nearestEnemy.getPosition().x - pos.x * 0.25;
          desiredZ = pos.z - nearestEnemy.getPosition().z - pos.z * 0.25;
        }
      } else if (holderId !== null && holderId !== undefined) {
        const holder = ctx.getPlayer(holderId);
        if (holder && holder.alive) {
          desiredX = holder.getPosition().x - pos.x;
          desiredZ = holder.getPosition().z - pos.z;
        }
      } else {
        const crowns = ctx.entities.getPickupSnapshots().filter((p) => p.type === 'crown');
        const c = this.findNearestPoint(pos.x, pos.z, crowns);
        if (c) {
          desiredX = c.x - pos.x;
          desiredZ = c.z - pos.z;
        }
      }
    } else if (modeId === 'hot_potato') {
      const holderId = ctx.modeData.bombHolderId as number | null | undefined;
      if (holderId === self.id && nearestEnemy) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
      } else if (holderId !== null && holderId !== undefined) {
        const holder = ctx.getPlayer(holderId);
        if (holder && holder.alive) {
          desiredX = pos.x - holder.getPosition().x;
          desiredZ = pos.z - holder.getPosition().z;
        }
      }
    } else if (modeId === 'zombie_tag') {
      if (self.role === 'zombie') {
        const humans = aliveOthers.filter((p) => p.role !== 'zombie');
        const target = this.findNearestPlayer(pos.x, pos.z, humans);
        if (target) {
          desiredX = target.getPosition().x - pos.x;
          desiredZ = target.getPosition().z - pos.z;
        }
      } else {
        const zombies = aliveOthers.filter((p) => p.role === 'zombie');
        const threat = this.findNearestPlayer(pos.x, pos.z, zombies);
        if (threat) {
          desiredX = pos.x - threat.getPosition().x;
          desiredZ = pos.z - threat.getPosition().z;
        }
      }
    } else if (modeId === 'dodgeball') {
      if (self.holdingItem === 'dodgeball' && nearestEnemy) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
        if (enemyDist < 8.5 && this.actionDelay <= 0) {
          wantAction = true;
        }
      } else {
        const balls = ctx.entities.getPickupSnapshots().filter((p) => p.type === 'dodgeball');
        const ball = this.findNearestPoint(pos.x, pos.z, balls);
        if (ball) {
          desiredX = ball.x - pos.x;
          desiredZ = ball.z - pos.z;
        }
      }
    } else if (modeId === 'one_shot') {
      if (nearestEnemy) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
        if (enemyDist < 10 && self.actionCooldown <= 0 && this.actionDelay <= 0) {
          wantAction = true;
        }
      }
    } else if (modeId === 'boss_raid') {
      if (self.role === 'boss') {
        if (nearestEnemy) {
          desiredX = nearestEnemy.getPosition().x - pos.x;
          desiredZ = nearestEnemy.getPosition().z - pos.z;
          if (enemyDist < 3.4 && self.actionCooldown <= 0) wantAction = true;
        }
      } else {
        const boss = aliveOthers.find((p) => p.role === 'boss');
        if (boss) {
          const bp = boss.getPosition();
          const dx = bp.x - pos.x;
          const dz = bp.z - pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 4.5) {
            desiredX = -dx;
            desiredZ = -dz;
          } else {
            desiredX = dx;
            desiredZ = dz;
          }
          if (d < 11 && self.actionCooldown <= 0 && this.actionDelay <= 0) {
            wantAction = true;
          }
        }
      }
    } else if (modeId === 'laser_commander') {
      const bx = (ctx.modeData.beamX as number) ?? 0;
      const bz = (ctx.modeData.beamZ as number) ?? 0;
      const beamState = (ctx.modeData.beamState as string) ?? 'aim';
      const dx = pos.x - bx;
      const dz = pos.z - bz;
      const d = Math.hypot(dx, dz);
      if (d < 4.2) {
        desiredX = d > 0.05 ? dx : Math.cos(this.wanderAngle);
        desiredZ = d > 0.05 ? dz : Math.sin(this.wanderAngle);
        // Blink away when reticle locks on or fires while we're inside the blast zone!
        if (
          (beamState === 'charge' || beamState === 'fire') &&
          d < 2.0 &&
          self.actionCooldown <= 0
        ) {
          wantAction = true;
        }
      } else {
        if (this.wanderTimer <= 0) {
          this.wanderAngle = Math.random() * Math.PI * 2;
          this.wanderTimer = 1.1;
        }
        desiredX = Math.cos(this.wanderAngle) - pos.x * 0.14;
        desiredZ = Math.sin(this.wanderAngle) - pos.z * 0.14;
      }
    } else if (modeId === 'laser_disco') {
      const beamAngle = (ctx.modeData.discoAngle as number) ?? 0;
      const omega = Math.max(0.45, (ctx.modeData.discoSpeed as number) ?? 0.65);
      // Exact inverse of Three.js rotation.y = +beamAngle (world -> disco local frame)
      const c = Math.cos(beamAngle);
      const s = Math.sin(beamAngle);
      const lx = pos.x * c - pos.z * s;
      const lz = pos.x * s + pos.z * c;
      const r = Math.hypot(pos.x, pos.z);

      // In disco-local frame, bot angle phi INCREASES at +omega; beams lie at multiples of PI/2
      const phi = Math.atan2(lz, lx);
      const quarter = Math.PI / 2;
      const mod = ((phi % quarter) + quarter) % quarter;
      const angleToNextBeam = quarter - mod;
      const vel = self.getVelocity();
      // Account for bot's own tangential motion relative to the sweeping laser!
      const botTangentialOmega = (pos.x * vel.z - pos.z * vel.x) / Math.max(2.0, r * r);
      const closingOmega = Math.max(0.35, omega + botTangentialOmega);
      const timeToBeam = angleToNextBeam / closingOmega;

      // Stay in a comfortable mid-ring (3.2..5.0m) away from the central hub where beams sweep too fast
      const safeR = Math.min(ctx.arena.halfExtent - 2.1, 4.4);
      if (r < 2.8) {
        const outAngle = r > 0.1 ? Math.atan2(pos.z, pos.x) : this.wanderAngle;
        desiredX = Math.cos(outAngle);
        desiredZ = Math.sin(outAngle);
      } else if (r > safeR + 0.9) {
        desiredX = -pos.x;
        desiredZ = -pos.z;
      } else {
        // Circle steadily against the laser sweep (-z, +x) so jumps cross each laser cleanly
        const tangentX = -pos.z / Math.max(0.5, r);
        const tangentZ = pos.x / Math.max(0.5, r);
        desiredX = tangentX * 0.78 + (-pos.x / Math.max(0.5, r)) * 0.22;
        desiredZ = tangentZ * 0.78 + (-pos.z / Math.max(0.5, r)) * 0.22;
      }

      if (ctx.elapsed > 0.95) {
        const feetY = pos.y - 0.45 * self.scaleMultiplier;
        const needsClearance = feetY <= 3.0;
        // 1) Start Jump #1 ~0.62s before beam arrival so Double Jump peaks right as the laser passes underneath
        if (self.isGrounded && timeToBeam < 0.62) {
          wantJump = true;
          quickDoubleJump = true;
        }
        // 2) Execute mid-air Double Jump ~0.24s into jump to soar cleanly above the y=2.85 top laser tier
        if (
          !self.isGrounded &&
          needsClearance &&
          timeToBeam < 0.44 &&
          vel.y < 5.2 &&
          self.getMaxAirJumps() > 0
        ) {
          wantJump = true;
          quickDoubleJump = true;
        }
        // 3) Emergency Blink through the laser wall if still below clearance right before impact!
        if (needsClearance && timeToBeam < 0.2 && self.actionCooldown <= 0) {
          wantAction = true;
        }
      }
    } else if (modeId === 'meteor_shower') {
      const hazards = ctx.entities.getHazardSnapshots();
      let threatened = false;
      for (const h of hazards) {
        const d = Math.hypot(pos.x - h.x, pos.z - h.z);
        if (d < h.radius + 1.4) {
          desiredX += (pos.x - h.x) * 3;
          desiredZ += (pos.z - h.z) * 3;
          if (d < h.radius * 0.8 && self.actionCooldown <= 0) threatened = true;
        }
      }
      if (threatened) wantAction = true;
    } else {
      // Sumo Knockout, Vampire Arena, Falling Blocks, Laser Commander runner
      if (nearestEnemy && (modeId === 'sumo_knockout' || modeId === 'vampire_arena')) {
        desiredX = nearestEnemy.getPosition().x - pos.x;
        desiredZ = nearestEnemy.getPosition().z - pos.z;
      } else {
        if (this.wanderTimer <= 0) {
          this.wanderAngle = Math.random() * Math.PI * 2;
          this.wanderTimer = 1.1 + Math.random() * 1.1;
        }
        desiredX = Math.cos(this.wanderAngle);
        desiredZ = Math.sin(this.wanderAngle);
      }
    }

    // 2. Universal hazard avoidance (mines, anvils, lightning, meteors, blackhole)
    for (const h of ctx.entities.getHazardSnapshots()) {
      const dx = pos.x - h.x;
      const dz = pos.z - h.z;
      const d = Math.hypot(dx, dz);
      const safeDist = h.radius + 1.5;
      if (d < safeDist && d > 0.01) {
        const weight = ((safeDist - d) / safeDist) * 4.5;
        desiredX += (dx / d) * weight;
        desiredZ += (dz / d) * weight;
      }
    }

    // 3. Arena edge avoidance — steer smoothly back toward center near edges
    const margin = Math.max(2.0, ctx.arena.halfExtent - 2.1);
    if (Math.abs(pos.x) > margin) {
      desiredX += -Math.sign(pos.x) * 5.0;
    }
    if (Math.abs(pos.z) > margin) {
      desiredZ += -Math.sign(pos.z) * 5.0;
    }

    // Check if next step is over void
    const dLen = Math.hypot(desiredX, desiredZ);
    if (dLen > 0.05) {
      const nx = desiredX / dLen;
      const nz = desiredZ / dLen;
      const lookX = pos.x + nx * 1.35;
      const lookZ = pos.z + nz * 1.35;
      if (!ctx.arena.isOverSolidFloor(lookX, lookZ)) {
        // Steer inward or jump across gap
        desiredX = -pos.x;
        desiredZ = -pos.z;
        if (self.isGrounded && this.jumpCooldown <= 0 && modeId !== 'color_drop') {
          wantJump = true;
        }
      }
    }

    // Emergency off-stage Double Jump recovery: steer inward and spend only the same fair
    // mid-air recovery jump allowance that human players have (never infinite mid-air jumping!)
    let emergencyRecover = false;
    const maxEmergencyAttempts = Math.min(8, Math.max(0, self.getMaxAirJumps()));
    if (!self.isGrounded && !ctx.arena.isOverSolidFloor(pos.x, pos.z) && pos.y < 0.35) {
      desiredX = -pos.x * 8.0;
      desiredZ = -pos.z * 8.0;
      if (
        self.getVelocity().y < -0.5 &&
        this.jumpCooldown <= 0 &&
        this.emergencyJumpsUsed < maxEmergencyAttempts
      ) {
        wantJump = true;
        emergencyRecover = true;
      }
    }

    // Keep moving for Move or Die card
    if (ctx.hasCard('move_or_die') && Math.hypot(desiredX, desiredZ) < 0.25) {
      this.wanderAngle += dt * 2.1;
      desiredX = Math.cos(this.wanderAngle);
      desiredZ = Math.sin(this.wanderAngle);
    }

    // Normalize output movement
    const finalLen = Math.hypot(desiredX, desiredZ);
    if (finalLen > 0.1) {
      out.moveX = desiredX / finalLen;
      out.moveZ = desiredZ / finalLen;
    }

    // Occasional random fakeout jump to juke & bait opponents (safe from cliffs & Red Light)
    if (this.fakeoutJumpTimer <= 0) {
      this.fakeoutJumpTimer = 1.9 + Math.random() * 3.1;
      const safeFromEdge =
        Math.abs(pos.x) < ctx.arena.halfExtent - 1.8 &&
        Math.abs(pos.z) < ctx.arena.halfExtent - 1.8 &&
        ctx.arena.isOverSolidFloor(pos.x, pos.z);
      const nearAction = enemyDist < 6.5 || Math.random() < 0.45;
      if (
        self.isGrounded &&
        safeFromEdge &&
        nearAction &&
        modeId !== 'color_drop' &&
        modeId !== 'laser_disco'
      ) {
        wantJump = true;
      }
    }

    // Compensate slightly if controls are inverted? No, let bots be hilariously challenged too,
    // just mildly adaptive!
    if (wantJump && this.jumpCooldown <= 0) {
      out.jumpPressed = true;
      out.jumpHeld = true;
      if (emergencyRecover) {
        this.emergencyJumpsUsed++;
        this.jumpCooldown = 0.35;
      } else if (quickDoubleJump) {
        this.jumpCooldown = 0.22;
      } else {
        this.jumpCooldown = 0.45;
      }
    }

    if (wantAction && this.actionDelay <= 0) {
      out.actionPressed = true;
      out.actionHeld = true;
      this.actionDelay = 0.55;
    }

    // Occasionally use Dash Mines if active and an enemy is nearby
    if (ctx.hasCard('dash_mines') && enemyDist < 3.2 && self.mineCooldown <= 0 && this.actionDelay <= 0) {
      out.actionPressed = true;
      this.actionDelay = 0.8;
    }

    return out;
  }

  private findNearestPlayer(
    x: number,
    z: number,
    players: PlayerRuntimeView[]
  ): PlayerRuntimeView | null {
    let best: PlayerRuntimeView | null = null;
    let bestD = Infinity;
    for (const p of players) {
      if (!p.alive) continue;
      const pos = p.getPosition();
      const d = Math.hypot(pos.x - x, pos.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private findNearestPoint<T extends { x: number; z: number }>(
    x: number,
    z: number,
    points: T[]
  ): T | null {
    let best: T | null = null;
    let bestD = Infinity;
    for (const pt of points) {
      const d = Math.hypot(pt.x - x, pt.z - z);
      if (d < bestD) {
        bestD = d;
        best = pt;
      }
    }
    return best;
  }
}
