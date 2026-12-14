import { PlayerRuntimeView, RoundContext } from '../core/RoundContext';
import { PlayerId, StandingsEntry } from '../core/types';
import { PlayerInputFrame } from '../player/InputProvider';
import { BaseGameMode, ModeEndCheck, ModeMetadata } from './BaseGameMode';

// 1. Sumo Knockout [Move+Jump]
export class SumoKnockoutMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'sumo_knockout',
    name: 'Sumo Knockout',
    description: 'High-impact contact bumping! Slam rivals straight off the arena edge.',
    rulesSummary: 'Collide head-on for massive Sumo knockback. Last player on the arena wins!',
    actionSpec: null,
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    isSumoMode: true,
    accentColor: '#2B3A67',
    create: () => new SumoKnockoutMode(),
  };

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(_ctx: RoundContext, _dt: number, _inputs: Map<PlayerId, PlayerInputFrame>): void {
    // Sumo knockback physics are driven cleanly by RoundController when meta.isSumoMode === true
  }
}

// 2. Hot Potato [Move+Jump]
export class HotPotatoMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'hot_potato',
    name: 'Hot Potato',
    description: 'A ticking bomb sits on one player’s head — pass it on contact before BOOM!',
    rulesSummary: 'Bump another player to transfer the ticking bomb before the fuse hits zero.',
    actionSpec: null,
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new HotPotatoMode(),
  };

  private holderId: PlayerId | null = null;
  private fuseTimer = 9.5;
  private passCooldown = 0;
  private tickAccum = 0;

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.passCooldown = 0;
    this.assignNewHolder(ctx);
  }

  private assignNewHolder(ctx: RoundContext): void {
    const alive = ctx.getAlivePlayers();
    for (const p of ctx.players) {
      p.setHatType('none');
      p.setOverheadTag(null);
    }
    if (alive.length <= 1) {
      this.holderId = null;
      ctx.modeData.bombHolderId = null;
      return;
    }
    const chosen = alive[Math.floor(Math.random() * alive.length)];
    this.holderId = chosen.id;
    this.fuseTimer = 9.5;
    this.tickAccum = 0;
    chosen.setHatType('bomb');
    ctx.modeData.bombHolderId = chosen.id;
    ctx.setModeStatus(`BOMB: ${chosen.name}`);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    this.passCooldown = Math.max(0, this.passCooldown - dt);
    if (this.holderId === null) {
      this.assignNewHolder(ctx);
      return;
    }
    const holder = ctx.getPlayer(this.holderId);
    if (!holder || !holder.alive) {
      this.assignNewHolder(ctx);
      return;
    }

    this.fuseTimer -= dt;
    holder.setOverheadTag(`BOMB ${Math.max(0, this.fuseTimer).toFixed(1)}s`);

    const tickInterval = this.fuseTimer < 2.5 ? 0.18 : this.fuseTimer < 5.0 ? 0.36 : 0.62;
    this.tickAccum += dt;
    if (this.tickAccum >= tickInterval) {
      this.tickAccum = 0;
      ctx.audio.playTick(this.fuseTimer < 2.5);
    }

    if (this.fuseTimer <= 0) {
      const pos = holder.getPosition();
      ctx.entities.spawnShockwave(pos.x, pos.y, pos.z, 3.6, 0xff5400);
      ctx.audio.playExplosion();
      ctx.addCameraTrauma(0.7);
      ctx.eliminatePlayer(holder.id, null, 'Hot Potato Detonation');
      this.holderId = null;
      this.assignNewHolder(ctx);
    }
  }

  public onPlayerCollision(ctx: RoundContext, a: PlayerRuntimeView, b: PlayerRuntimeView): void {
    if (this.passCooldown > 0 || this.holderId === null) return;
    if (a.id === this.holderId && b.alive) {
      this.transferBomb(ctx, a, b);
    } else if (b.id === this.holderId && a.alive) {
      this.transferBomb(ctx, b, a);
    }
  }

  private transferBomb(ctx: RoundContext, from: PlayerRuntimeView, to: PlayerRuntimeView): void {
    from.setHatType('none');
    from.setOverheadTag(null);
    to.setHatType('bomb');
    this.holderId = to.id;
    this.passCooldown = 0.65;
    this.fuseTimer = Math.min(12.0, this.fuseTimer + 3.0);
    ctx.modeData.bombHolderId = to.id;
    ctx.setModeStatus(`BOMB: ${to.name}`);
    ctx.audio.playTick(true);
  }
}

// 3. Zombie Tag [Move+Jump]
export class ZombieTagMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'zombie_tag',
    name: 'Zombie Tag',
    description: 'Infected green zombies turn survivors on contact! Outrun the horde.',
    rulesSummary: 'Last surviving human wins. If everyone gets turned, top zombie wins!',
    actionSpec: null,
    showStandings: false,
    gridType: 'none',
    allowRespawn: false,
    supportsTeamVariant: false,
    accentColor: '#2B3A67',
    create: () => new ZombieTagMode(),
  };

  private infectionCount: Map<PlayerId, number> = new Map();

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.infectionCount.clear();
    const alive = ctx.getAlivePlayers();
    const patientZero = alive[Math.floor(Math.random() * alive.length)];
    for (const p of ctx.players) {
      p.role = 'human';
      p.score = 0;
      this.infectionCount.set(p.id, 0);
    }
    if (patientZero) {
      this.infect(ctx, patientZero, null);
      ctx.setModeStatus(`ZOMBIE: ${patientZero.name}`);
    }
  }

  private infect(ctx: RoundContext, target: PlayerRuntimeView, infector: PlayerRuntimeView | null): void {
    target.role = 'zombie';
    target.setBodyTint(0x45e635);
    target.setHatType('zombie');
    target.setOverheadTag('ZOMBIE');
    target.triggerSquash(0.32);
    if (infector) {
      const nextCount = (this.infectionCount.get(infector.id) ?? 0) + 1;
      this.infectionCount.set(infector.id, nextCount);
      infector.score = nextCount;
      ctx.audio.playSumoHit();
      ctx.setModeStatus(`INFECTED: ${target.name}`);
    }
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    for (const p of ctx.getAlivePlayers()) {
      if (p.role === 'human') {
        p.score += dt * 10;
      }
    }
  }

  public onPlayerCollision(ctx: RoundContext, a: PlayerRuntimeView, b: PlayerRuntimeView): void {
    if (a.role === 'zombie' && b.role === 'human') {
      this.infect(ctx, b, a);
    } else if (b.role === 'zombie' && a.role === 'human') {
      this.infect(ctx, a, b);
    }
  }

  public checkRoundEnd(ctx: RoundContext): ModeEndCheck {
    const alive = ctx.getAlivePlayers();
    const humans = alive.filter((p) => p.role === 'human');
    const zombies = alive.filter((p) => p.role === 'zombie');

    if (humans.length === 0) {
      // Original/top-infecting zombie wins
      let bestZombies: PlayerId[] = [];
      let bestInf = -1;
      for (const z of zombies) {
        const c = this.infectionCount.get(z.id) ?? 0;
        if (c > bestInf) {
          bestInf = c;
          bestZombies = [z.id];
        } else if (c === bestInf) {
          bestZombies.push(z.id);
        }
      }
      return {
        ended: true,
        reason: 'The Zombie Horde infected everyone!',
        explicitWinnerIds: bestZombies.length > 0 ? bestZombies : undefined,
      };
    }

    if (zombies.length === 0 && humans.length > 0) {
      return {
        ended: true,
        reason: 'All zombies fell off! Survivors win!',
        explicitWinnerIds: humans.map((h) => h.id),
      };
    }

    if (ctx.timeRemaining <= 0) {
      return {
        ended: true,
        reason: 'Survivors outlasted the Zombie Horde!',
        explicitWinnerIds: humans.map((h) => h.id),
      };
    }

    return { ended: false, reason: '' };
  }
}

// 4. Vampire Arena [Move+Jump] (Live Standings)
export class VampireArenaMode extends BaseGameMode {
  public readonly meta: ModeMetadata = {
    id: 'vampire_arena',
    name: 'Vampire Arena',
    description: 'Your life meter constantly drains! Bump rivals to bite and steal their life.',
    rulesSummary: 'Stay alive by biting rivals to siphon time. Hit 0 life and you shatter!',
    actionSpec: null,
    showStandings: true,
    gridType: 'none',
    allowRespawn: false,
    accentColor: '#2B3A67',
    create: () => new VampireArenaMode(),
  };

  private biteCooldowns: Map<string, number> = new Map();

  public onStart(ctx: RoundContext): void {
    super.onStart(ctx);
    this.biteCooldowns.clear();
    for (const p of ctx.players) {
      p.health = 100;
      p.maxHealth = 100;
      p.score = 100;
    }
    ctx.setModeStatus(null);
  }

  public onFixedUpdate(ctx: RoundContext, dt: number): void {
    for (const [k, cd] of this.biteCooldowns) {
      if (cd - dt <= 0) this.biteCooldowns.delete(k);
      else this.biteCooldowns.set(k, cd - dt);
    }

    for (const p of ctx.getAlivePlayers()) {
      p.health = Math.max(0, p.health - 4.2 * dt);
      p.score = p.health;
      p.setOverheadTag(`${Math.ceil(p.health)} HP`);
      if (p.health <= 0) {
        ctx.eliminatePlayer(p.id, null, 'Drained Dry');
      }
    }
  }

  public onPlayerCollision(ctx: RoundContext, a: PlayerRuntimeView, b: PlayerRuntimeView): void {
    const key = a.id < b.id ? `${a.id}_${b.id}` : `${b.id}_${a.id}`;
    if (this.biteCooldowns.has(key)) return;

    // Faster moving player bites the slower one!
    const speedA = a.getSpeedHorizontal();
    const speedB = b.getSpeedHorizontal();
    const attacker = speedA >= speedB ? a : b;
    const victim = attacker === a ? b : a;
    if (Math.max(speedA, speedB) < 0.7) return;

    const steal = Math.min(18, victim.health);
    victim.health = Math.max(0, victim.health - steal);
    attacker.health = Math.min(100, attacker.health + steal * 0.9);
    victim.score = victim.health;
    attacker.score = attacker.health;
    this.biteCooldowns.set(key, 0.85);
    ctx.audio.playBump();
    ctx.setModeStatus(`${attacker.name} BIT ${victim.name}`);
    if (victim.health <= 0) {
      ctx.eliminatePlayer(victim.id, attacker.id, 'Vampire Bite');
    }
  }

  public getStandings(ctx: RoundContext): StandingsEntry[] {
    if (ctx.isTeamRound) {
      return this.buildTeamStandings(ctx, (sum) => `${Math.ceil(sum)} HP`, 100, (p) => p.health);
    }
    return [...ctx.players]
      .sort((a, b) => b.health - a.health || Number(b.alive) - Number(a.alive))
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.colorCss,
        score: p.health,
        maxScore: 100,
        displayValue: `${Math.ceil(p.health)} HP`,
        alive: p.alive,
      }));
  }
}
