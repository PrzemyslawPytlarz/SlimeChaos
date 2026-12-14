import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { ArenaCamera } from '../arena/ArenaCamera';
import { BaseArena, MapMetadata } from '../arena/BaseArena';
import { BaseChaosCard, ChaosCardDefinition } from '../chaosCards/BaseChaosCard';
import { AudioManager } from '../core/AudioManager';
import { getArenaScaleForPlayerCount } from '../core/MatchSettings';
import { KillFeedEntry, PlayerRuntimeView, RoundContext, RoundHudOverlayState } from '../core/RoundContext';
import { PlayerId, PlayerSlotConfig, RoundOutcome } from '../core/types';
import { BaseGameMode, ModeMetadata } from '../modes/BaseGameMode';
import type { ModeVisualsNetSnapshot, NetGameEvent, WorldNetSnapshot } from '../net/NetProtocol';
import { InputProvider, PlayerInputFrame } from '../player/InputProvider';
import { PlayerController } from '../player/PlayerController';
import { createBasePlayerStats } from '../player/PlayerStats';
import { ArenaEntities } from './ArenaEntities';
import { MatchStatsTracker } from './MatchStatsTracker';
import { getTeamDisplayName, getTeamPalette } from './TeamAssignment';

export const FIXED_PHYSICS_DT = 1 / 60;
export const PRE_ROUND_FREEZE_SECONDS = 1.85;

// Universal contact physics constants:
// Sumo Knockout is ~3.95x stronger than gentle universal bump for big dramatic launches!
export const GENTLE_BUMP_FORCE = 3.7;
export const SUMO_KNOCKBACK_FORCE = 14.6; // 14.6 / 3.7 = 3.95x stronger!

export interface RoundConfig {
  modeMeta: ModeMetadata;
  mapMeta: MapMetadata;
  cardDefs: readonly ChaosCardDefinition[];
  playerSlots: readonly PlayerSlotConfig[];
  roundDuration: number;
  isFinalRound: boolean;
  doubleFinalRoundPoints: boolean;
  isSuddenDeath: boolean;
  playerJumps?: number;
  statsTracker?: MatchStatsTracker;
  teamAssignments?: ReadonlyMap<PlayerId, number>;
  teamCount?: number;
}

export class RoundController {
  public readonly world: RAPIER.World;
  public readonly arena: BaseArena;
  public readonly entities: ArenaEntities;
  public readonly mode: BaseGameMode;
  public readonly activeCards: BaseChaosCard[];
  public readonly players: PlayerController[] = [];
  public readonly ctx: RoundContext;

  public introTimer = PRE_ROUND_FREEZE_SECONDS;
  public isFinished = false;
  public outcome: RoundOutcome | null = null;

  private readonly scene: THREE.Scene;
  private readonly camera: ArenaCamera;
  private readonly audio: AudioManager;
  private readonly config: RoundConfig;

  private accumulator = 0;
  private bannerTimer = 0;
  private contactCooldowns: Map<string, number> = new Map();
  private lastAttackerByVictim: Map<PlayerId, { killerId: PlayerId; timer: number }> = new Map();
  private killFeedQueue: Array<KillFeedEntry & { ttl: number }> = [];
  private nextKillFeedId = 1;
  private lastCountdownBeep = 4;
  private disposed = false;
  private netEventListener: ((event: NetGameEvent) => void) | null = null;
  private disconnectedRemoteSlots: Set<PlayerId> = new Set();

  public setNetEventListener(listener: ((event: NetGameEvent) => void) | null): void {
    this.netEventListener = listener;
  }

  public setDisconnectedRemoteSlots(slots: Set<PlayerId>): void {
    this.disconnectedRemoteSlots = slots;
  }

  private emitNetEvent(ev: NetGameEvent): void {
    this.netEventListener?.(ev);
  }

  constructor(
    rapier: typeof RAPIER,
    scene: THREE.Scene,
    camera: ArenaCamera,
    audio: AudioManager,
    config: RoundConfig
  ) {
    this.scene = scene;
    this.camera = camera;
    this.audio = audio;
    this.config = config;

    this.world = new rapier.World({ x: 0, y: -22, z: 0 });
    this.mode = config.modeMeta.create();
    this.activeCards = config.cardDefs.map((d) => d.create());

    // Build themed arena scaled dynamically for active player count (<=4: 1.0x, 5-8: 1.3x, 9-11: 1.6x, 12-16: 1.9x)
    const arenaScale = getArenaScaleForPlayerCount(config.playerSlots.length);
    this.arena = new BaseArena(
      config.mapMeta,
      scene,
      rapier,
      this.world,
      config.modeMeta.gridType,
      arenaScale
    );
    this.entities = new ArenaEntities(scene);

    // Spawn players with configured base jump count + combined Chaos Card stats
    const baseStats = createBasePlayerStats();
    if (typeof config.playerJumps === 'number') {
      baseStats.maxAirJumps = Math.max(0, Math.round(config.playerJumps) - 1);
    }
    for (const card of this.activeCards) {
      card.modifyPlayerStats(baseStats);
    }

    const teamMap = config.teamAssignments;
    const isTeamRound = Boolean(teamMap && teamMap.size > 0 && (config.teamCount ?? 0) >= 2);
    const teamCount = isTeamRound ? (config.teamCount ?? 2) : 0;

    // Order spawn points angularly when playing in Teams so teammates spawn together on the same side!
    const orderedSpawns = isTeamRound
      ? [...this.arena.spawnPoints].sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x))
      : this.arena.spawnPoints;
    const orderedSlots = isTeamRound
      ? [...config.playerSlots].sort((a, b) => (teamMap!.get(a.id) ?? 0) - (teamMap!.get(b.id) ?? 0))
      : [...config.playerSlots];

    orderedSlots.forEach((slot, idx) => {
      const sp = orderedSpawns[idx % orderedSpawns.length] ?? { x: 0, y: 1.5, z: 0 };
      const player = new PlayerController(
        slot.id,
        slot.name,
        slot.input,
        { x: sp.x, y: sp.y + 0.25, z: sp.z },
        rapier,
        this.world,
        scene,
        audio,
        slot.colorIndex,
        slot.hatId,
        slot.eyeId
      );
      if (isTeamRound) {
        const tid = teamMap!.get(slot.id) ?? 0;
        player.setTeam(tid, getTeamPalette(tid).hex);
      }
      player.applyStats({ ...baseStats });
      this.players.push(player);
    });

    const hud: RoundHudOverlayState = {
      bannerText: 'GET READY!',
      bannerColor: '#FFB703',
      modeStatusText: null,
      modeProgress: null,
      showStandings: config.modeMeta.showStandings,
      standings: [],
      actionLabel: this.computeHudActionLabel(),
      actionCooldownRatio: 0,
      killFeed: [],
      isTeamRound,
    };

    const activeCardIds = config.cardDefs.map((c) => c.id);
    this.ctx = {
      rapier,
      world: this.world,
      scene,
      arena: this.arena,
      entities: this.entities,
      audio,
      players: this.players,
      activeCardIds,
      roundDuration: config.roundDuration,
      isTeamRound,
      teamCount,
      elapsed: 0,
      timeRemaining: config.roundDuration,
      timeScale: 1.0,
      modeData: {},
      hud,
      addCameraTrauma: (amt) => {
        this.camera.addTrauma(amt);
        this.emitNetEvent({ type: 'cameraTrauma', amount: amt });
      },
      setCameraRollWobble: (amt) => {
        this.camera.setRollWobble(amt);
        this.emitNetEvent({ type: 'cameraRoll', amount: amt });
      },
      eliminatePlayer: (pid, killerId, cause) => this.handleElimination(pid, killerId ?? null, cause),
      respawnPlayer: (pid) => this.handleRespawn(pid),
      getPlayer: (pid) => this.players.find((p) => p.id === pid),
      getAlivePlayers: () => this.players.filter((p) => p.alive),
      areTeammates: (aId, bId) => {
        if (!isTeamRound || aId === bId) return false;
        const pa = this.players.find((p) => p.id === aId);
        const pb = this.players.find((p) => p.id === bId);
        return pa !== undefined && pb !== undefined && pa.teamId !== null && pa.teamId === pb.teamId;
      },
      getTeamColorHex: (tid) => getTeamPalette(tid).hex,
      getTeamColorCss: (tid) => getTeamPalette(tid).css,
      getTeamName: (tid) => getTeamDisplayName(tid),
      hasCard: (cardId) => activeCardIds.includes(cardId),
      setBanner: (text, color = '#FFB703') => {
        this.ctx.hud.bannerText = text;
        this.ctx.hud.bannerColor = color;
        this.bannerTimer = text ? 1.0 : 0;
      },
      setModeStatus: (text) => {
        this.ctx.hud.modeStatusText = text;
      },
      broadcastExplosion: (x, y, z, radius, force, lethal, sourceId) =>
        this.handleExplosion(x, y, z, radius, force, lethal, sourceId ?? null),
    };

    this.camera.resetEffects();
    this.camera.setMode('gameplay', this.arena.halfExtent);

    // Initialize mode and all active Chaos Cards
    this.mode.onStart(this.ctx);
    for (const card of this.activeCards) {
      card.onRoundStart(this.ctx);
    }

    this.ctx.hud.standings = this.mode.getStandings(this.ctx);
  }

  private computeHudActionLabel(): string | null {
    const modeAction = this.config.modeMeta.actionSpec;
    const hasDashMines = this.config.cardDefs.some((c) => c.id === 'dash_mines');
    if (modeAction && hasDashMines) {
      return `${modeAction.label} + MINE`;
    }
    if (modeAction) {
      return modeAction.roleOnly ? `${modeAction.label} (${modeAction.roleOnly.toUpperCase()})` : modeAction.label;
    }
    if (hasDashMines) {
      return 'MINE';
    }
    return null; // Hidden cleanly in Move+Jump-only modes!
  }

  /**
   * Frame update driving fixed 60 Hz physics ticks.
   */
  public updateFrame(frameDt: number, inputProvider: InputProvider | null): void {
    if (this.disposed || this.isFinished) return;

    const clampedDt = Math.min(0.08, Math.max(0, frameDt));
    this.accumulator += clampedDt * this.ctx.timeScale;

    let steps = 0;
    const maxSteps = 5;
    while (this.accumulator >= FIXED_PHYSICS_DT && steps < maxSteps) {
      const inputs = this.collectInputs(inputProvider, FIXED_PHYSICS_DT);
      this.stepFixed(FIXED_PHYSICS_DT, inputs);
      inputProvider?.endTick();
      this.accumulator -= FIXED_PHYSICS_DT;
      steps++;
    }

    // Update camera smoothly toward alive players' average focus
    const alive = this.players.filter((p) => p.alive && !p.movementLocked);
    if (alive.length > 0) {
      let fx = 0;
      let fz = 0;
      for (const p of alive) {
        const pos = p.getPosition();
        fx += pos.x;
        fz += pos.z;
      }
      this.camera.update(clampedDt, { x: fx / alive.length, y: 0, z: fz / alive.length });
    } else {
      this.camera.update(clampedDt);
    }
  }

  private collectInputs(
    inputProvider: InputProvider | null,
    dt: number
  ): Map<PlayerId, PlayerInputFrame> {
    const map = new Map<PlayerId, PlayerInputFrame>();
    for (const p of this.players) {
      if (p.isBot || (p.inputSlot === 'remote' && this.disconnectedRemoteSlots.has(p.id))) {
        map.set(p.id, p.botBrain.computeInput(p, this.ctx, this.mode.meta.id, dt));
      } else if (inputProvider) {
        map.set(p.id, inputProvider.pollSlot(p.inputSlot, p.id));
      } else {
        map.set(p.id, {
          moveX: 0,
          moveZ: 0,
          jumpHeld: false,
          jumpPressed: false,
          actionHeld: false,
          actionPressed: false,
        });
      }
    }
    return map;
  }

  /**
   * Executes one deterministic 60 Hz physics & gameplay tick (callable directly by tests!).
   */
  public stepFixed(dt: number, inputs: Map<PlayerId, PlayerInputFrame>): void {
    if (this.disposed || this.isFinished) return;

    // 1. Pre-round freeze phase (~1.85s GET READY -> GO!)
    if (this.introTimer > 0) {
      this.introTimer -= dt;
      const ceilSec = Math.ceil(this.introTimer);
      if (ceilSec < this.lastCountdownBeep && ceilSec >= 1) {
        this.lastCountdownBeep = ceilSec;
        this.audio.playCountdown(false);
      }
      this.ctx.hud.bannerText = `GET READY!`;
      this.ctx.hud.bannerColor = '#FFB703';

      // Keep arena platforms & player visuals synced while frozen
      this.arena.update(dt, this.players, this.audio);
      const worldResolver = (wx: number, wy: number, wz: number, rad: number) =>
        this.arena.resolveSoftbodyNode(wx, wy, wz, rad);
      const allSnapshots = this.players
        .filter((pl) => pl.alive)
        .map((pl) => {
          const pp = pl.getPosition();
          return {
            id: pl.id,
            x: pp.x,
            y: pp.y,
            z: pp.z,
            radius: pl.getColliderRadius(),
            halfHeight: pl.getColliderHalfHeight(),
          };
        });
      for (const p of this.players) {
        const empty: PlayerInputFrame = {
          moveX: 0,
          moveZ: 0,
          jumpHeld: false,
          jumpPressed: false,
          actionHeld: false,
          actionPressed: false,
        };
        const rivals = allSnapshots.filter((s) => s.id !== p.id);
        p.fixedUpdate(dt, empty, false, worldResolver, rivals);
      }
      this.world.step();

      if (this.introTimer <= 0) {
        this.ctx.setBanner('GO!', '#2ED573');
        this.audio.playCountdown(true);
      }
      return;
    }

    // 2. Active round clocks
    this.ctx.elapsed += dt;
    this.ctx.timeRemaining = Math.max(0, this.ctx.timeRemaining - dt);
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.ctx.hud.bannerText = null;
      }
    }

    for (const [k, cd] of this.contactCooldowns) {
      if (cd - dt <= 0) this.contactCooldowns.delete(k);
      else this.contactCooldowns.set(k, cd - dt);
    }

    // 3. Chaos Cards continuous effects (e.g. Wind, Black Hole, Magnets, Anvils, Portal Edges)
    for (const card of this.activeCards) {
      card.onFixedUpdate(this.ctx, dt);
    }

    // 4. Player actions (ZERO dash ever!) & player movement physics
    for (const p of this.players) {
      if (!p.alive) {
        if (this.mode.meta.allowRespawn && p.respawnTimer > 0) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) {
            this.handleRespawn(p.id);
          }
        }
        continue;
      }

      const frame = inputs.get(p.id) ?? {
        moveX: 0,
        moveZ: 0,
        jumpHeld: false,
        jumpPressed: false,
        actionHeld: false,
        actionPressed: false,
      };

      if (frame.actionPressed) {
        this.config.statsTracker?.recordAction(p.id);
        this.dispatchPlayerAction(p);
      }

      const worldResolver = (wx: number, wy: number, wz: number, rad: number) =>
        this.arena.resolveSoftbodyNode(wx, wy, wz, rad);
      const rivals = this.players
        .filter((other) => other.id !== p.id && other.alive && !other.movementLocked)
        .map((other) => {
          const op = other.getPosition();
          return {
            x: op.x,
            y: op.y,
            z: op.z,
            radius: other.getColliderRadius(),
            halfHeight: other.getColliderHalfHeight(),
          };
        });

      const { jumped } = p.fixedUpdate(dt, frame, true, worldResolver, rivals);
      if (jumped) {
        this.config.statsTracker?.recordJump(p.id);
        for (const card of this.activeCards) {
          card.onPlayerJump(this.ctx, p);
        }
      }
      this.config.statsTracker?.recordMotionTick(p.id, dt, p.getSpeedHorizontal(), p.isGrounded);
    }

    // Decay recent-attacker tracking & Kill Feed toasts
    for (const [vid, info] of this.lastAttackerByVictim) {
      info.timer -= dt;
      if (info.timer <= 0) this.lastAttackerByVictim.delete(vid);
    }
    if (this.killFeedQueue.length > 0) {
      let changed = false;
      for (let i = this.killFeedQueue.length - 1; i >= 0; i--) {
        this.killFeedQueue[i].ttl -= dt;
        if (this.killFeedQueue[i].ttl <= 0) {
          this.killFeedQueue.splice(i, 1);
          changed = true;
        }
      }
      if (changed) {
        this.syncKillFeedHud();
      }
    }

    // 5. Step Rapier3D physics & interactive arena props
    this.arena.update(dt, this.players, this.audio);
    this.world.step();

    // 6. Pairwise player body pushing, gentle bump vs Sumo knockback, & mode contacts
    this.resolvePlayerContacts(dt);

    // 7. Update active mode & dynamic entities
    this.mode.onFixedUpdate(this.ctx, dt, inputs);
    this.entities.fixedUpdate(this.ctx, dt);

    // 8. Check void falls
    for (const p of this.players) {
      if (!p.alive || p.movementLocked) continue;
      if (p.getPosition().y < -5.2) {
        this.handleElimination(p.id, null, 'Fell into the Void');
      }
    }

    // 9. Refresh HUD overlay state (standings & primary human cooldown)
    if (this.mode.meta.showStandings) {
      this.ctx.hud.standings = this.mode.getStandings(this.ctx);
    }
    const primaryHuman = this.players.find((p) => !p.isBot && p.alive) ?? this.players[0];
    if (primaryHuman) {
      const spec = this.mode.meta.actionSpec;
      if (spec) {
        const denom = Math.max(0.1, spec.cooldown * primaryHuman.stats.cooldownMultiplier);
        this.ctx.hud.actionCooldownRatio = Math.min(1, primaryHuman.actionCooldown / denom);
      } else if (this.ctx.hasCard('dash_mines')) {
        const denom = Math.max(0.1, 2.4 * primaryHuman.stats.cooldownMultiplier);
        this.ctx.hud.actionCooldownRatio = Math.min(1, primaryHuman.mineCooldown / denom);
      } else {
        this.ctx.hud.actionCooldownRatio = 0;
      }
    }

    // 10. Check round completion
    const endCheck = this.mode.checkRoundEnd(this.ctx);
    if (endCheck.ended) {
      this.finishRound(endCheck.reason, endCheck.explicitWinnerIds);
    }
  }

  /**
   * Strictly enforces the NO-DASH Action rule:
   * - Fires mode.onPlayerAction ONLY if mode defines an actionSpec (and matches roleOnly)
   * - Fires Chaos Card onPlayerAction (e.g. Dash Mines drops a mine — zero dash!)
   * - Does nothing in Move+Jump-only modes without Dash Mines.
   */
  private dispatchPlayerAction(player: PlayerController): void {
    const spec = this.mode.meta.actionSpec;
    if (spec && player.actionCooldown <= 0) {
      if (!spec.roleOnly || player.role === spec.roleOnly) {
        const fired = this.mode.onPlayerAction(this.ctx, player);
        if (fired) {
          player.actionCooldown = spec.cooldown * player.stats.cooldownMultiplier;
        }
      }
    }

    for (const card of this.activeCards) {
      card.onPlayerAction(this.ctx, player);
    }
  }

  /**
   * Universal Body Pushing + Playful Gentle Bump (non-Sumo) vs High-Impact Sumo Knockout.
   * Guarantees two stationary players standing next to each other NEVER bounce spontaneously!
   */
  private resolvePlayerContacts(dt: number): void {
    const isSumo = Boolean(this.mode.meta.isSumoMode);

    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive || a.movementLocked) continue;

      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive || b.movementLocked) continue;

        const pa = a.getPosition();
        const pb = b.getPosition();
        if (Math.abs(pa.y - pb.y) > 0.96 * Math.max(a.scaleMultiplier, b.scaleMultiplier)) continue;

        const dx = pb.x - pa.x;
        const dz = pb.z - pa.z;
        const dist = Math.hypot(dx, dz);
        // Tight skin-to-skin contact distance so players never bounce from afar!
        const touchDist = a.getColliderRadius() + b.getColliderRadius() + 0.015;

        if (dist <= touchDist && dist > 0.0001) {
          const nx = dx / dist;
          const nz = dz / dist;
          const teammates = this.ctx.areTeammates(a.id, b.id);

          // Notify mode only for rival collisions (no friendly-fire steals/bites/bomb passes!)
          if (!teammates) {
            this.mode.onPlayerCollision(this.ctx, a, b);
          }

          const va = a.getVelocity();
          const vb = b.getVelocity();
          const speedA = Math.hypot(va.x, va.z);
          const speedB = Math.hypot(vb.x, vb.z);

          // Relative speed closing toward each other along the contact normal
          const closingSpeed = (va.x - vb.x) * nx + (va.z - vb.z) * nz;

          // Stationary guard: two idle players touching MUST NOT bounce (Red Light, Green Light safe!)
          if (speedA < 0.25 && speedB < 0.25 && closingSpeed < 0.2) {
            continue;
          }

          // 1. Universal continuous smooth body pushing scaled by character size ratio
          const ratioAtoB = a.scaleMultiplier / b.scaleMultiplier;
          const ratioBtoA = b.scaleMultiplier / a.scaleMultiplier;
          const aWalksIntoB = va.x * nx + va.z * nz;
          const bWalksIntoA = -(vb.x * nx + vb.z * nz);

          const shoveScale = teammates ? 0.35 : 0.95;
          if (aWalksIntoB > 0.45) {
            const shove = Math.min(3.4, aWalksIntoB * shoveScale * ratioAtoB) * Math.min(1, dt * 18);
            b.applyBodyShove(nx * shove, nz * shove);
          }
          if (bWalksIntoA > 0.45) {
            const shove = Math.min(3.4, bWalksIntoA * shoveScale * ratioBtoA) * Math.min(1, dt * 18);
            a.applyBodyShove(-nx * shove, -nz * shove);
          }

          // Teammates never trigger Sumo knockback or friendly-fire bumps!
          if (teammates) continue;

          // 2. Initial impact bump (with per-pair cooldown so it triggers crisply once per clash)
          const pairKey = `${a.id}_${b.id}`;
          if (!this.contactCooldowns.has(pairKey) && closingSpeed > 0.55) {
            this.contactCooldowns.set(pairKey, 0.3);
            this.config.statsTracker?.recordBump(a.id, b.id);
            this.lastAttackerByVictim.set(b.id, { killerId: a.id, timer: 4.0 });
            this.lastAttackerByVictim.set(a.id, { killerId: b.id, timer: 4.0 });

            if (isSumo) {
              // Strong high-impact Sumo Knockout knockback (~3.95x stronger than gentle bump)
              // Faster charger deals heavier launch and takes less recoil!
              const chargeA = Math.max(0, aWalksIntoB);
              const chargeB = Math.max(0, bWalksIntoA);
              const totalCharge = chargeA + chargeB + 0.01;
              const hitShareOnB = 0.72 + (chargeA / totalCharge) * 0.62;
              const hitShareOnA = 0.72 + (chargeB / totalCharge) * 0.62;
              const speedBoost = Math.min(1.5, 0.88 + closingSpeed * 0.16);

              const forceOnB =
                SUMO_KNOCKBACK_FORCE *
                ratioAtoB *
                a.stats.knockbackDealtMultiplier *
                hitShareOnB *
                speedBoost;
              const forceOnA =
                SUMO_KNOCKBACK_FORCE *
                ratioBtoA *
                b.stats.knockbackDealtMultiplier *
                hitShareOnA *
                speedBoost;
              b.addKnockback(nx * forceOnB, 5.4, nz * forceOnB);
              a.addKnockback(-nx * forceOnA, 5.4, -nz * forceOnA);
              this.audio.playSumoHit();
              this.camera.addTrauma(0.38);
              this.emitNetEvent({ type: 'impact', playerId: b.id, vx: nx * forceOnB, vy: 5.4, vz: nz * forceOnB });
              this.emitNetEvent({ type: 'impact', playerId: a.id, vx: -nx * forceOnA, vy: 5.4, vz: -nz * forceOnA });
              this.emitNetEvent({ type: 'sfx', sound: 'sumoHit' });
              this.emitNetEvent({ type: 'cameraTrauma', amount: 0.38 });
              this.emitNetEvent({ type: 'haptic', playerId: a.id, pattern: 'bump' });
              this.emitNetEvent({ type: 'haptic', playerId: b.id, pattern: 'bump' });
            } else {
              // Light playful gentle bump (~3.7x weaker than Sumo, tiny hop, zero stun, does NOT pop Bubble Shield)
              const forceOnB = GENTLE_BUMP_FORCE * ratioAtoB * a.stats.knockbackDealtMultiplier;
              const forceOnA = GENTLE_BUMP_FORCE * ratioBtoA * b.stats.knockbackDealtMultiplier;
              b.applyGentleBump(nx * forceOnB, 1.35, nz * forceOnB);
              a.applyGentleBump(-nx * forceOnA, 1.35, -nz * forceOnA);
              this.audio.playBump();
              this.emitNetEvent({ type: 'squash', playerId: a.id, amount: 0.14 });
              this.emitNetEvent({ type: 'squash', playerId: b.id, amount: 0.14 });
              this.emitNetEvent({ type: 'sfx', sound: 'bump' });
            }
          }
        }
      }
    }
  }

  private syncKillFeedHud(): void {
    this.ctx.hud.killFeed = this.killFeedQueue.map(({ id, killerName, killerColor, victimName, victimColor }) => ({
      id,
      killerName,
      killerColor,
      victimName,
      victimColor,
    }));
  }

  private handleElimination(playerId: PlayerId, killerId: PlayerId | null, cause?: string): void {
    const victim = this.players.find((p) => p.id === playerId);
    if (!victim || !victim.alive) return;

    // Attribute knockoff falls within 4s of a shove/bump to the attacker
    let resolvedKillerId = killerId;
    if (resolvedKillerId === null) {
      const recent = this.lastAttackerByVictim.get(victim.id);
      if (recent && recent.killerId !== victim.id) {
        resolvedKillerId = recent.killerId;
      }
    }
    this.lastAttackerByVictim.delete(victim.id);

    const isVoidFall = cause === 'Fell into the Void';
    this.config.statsTracker?.recordElimination(victim.id, resolvedKillerId, isVoidFall);

    const killer =
      resolvedKillerId !== null && resolvedKillerId !== victim.id
        ? this.players.find((p) => p.id === resolvedKillerId) ?? null
        : null;
    this.killFeedQueue.push({
      id: this.nextKillFeedId++,
      killerName: killer?.name,
      killerColor: killer?.colorCss,
      victimName: victim.name,
      victimColor: victim.colorCss,
      ttl: 2.8,
    });
    while (this.killFeedQueue.length > 3) {
      this.killFeedQueue.shift();
    }
    this.syncKillFeedHud();

    const pos = victim.getPosition();
    // 16-piece 3D tumbling gib shatter VFX!
    this.entities.spawnShatterGibs(pos.x, pos.y, pos.z, victim.colorHex, victim.scaleMultiplier);
    this.audio.playShatter();
    this.camera.addTrauma(0.45);
    this.emitNetEvent({
      type: 'shatter',
      x: pos.x,
      y: pos.y,
      z: pos.z,
      colorHex: victim.colorHex,
      scale: victim.scaleMultiplier,
    });
    this.emitNetEvent({ type: 'sfx', sound: 'shatter' });
    this.emitNetEvent({ type: 'cameraTrauma', amount: 0.45 });
    this.emitNetEvent({ type: 'haptic', playerId: victim.id, pattern: 'eliminated' });

    victim.markEliminated();
    this.mode.onPlayerEliminated(this.ctx, victim, killerId);
    for (const card of this.activeCards) {
      card.onPlayerEliminated(this.ctx, victim, killerId);
    }

    if (this.mode.meta.allowRespawn) {
      victim.respawnTimer = 2.0;
    } else if (cause) {
      this.ctx.setBanner(`${victim.name} OUT!`, '#FF4757');
    }
  }

  private handleRespawn(playerId: PlayerId): void {
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p || p.alive) return;
    const sp = this.arena.spawnPoints[playerId % this.arena.spawnPoints.length] ?? { x: 0, y: 1.8, z: 0 };
    p.respawnAt({ x: sp.x, y: sp.y + 0.6, z: sp.z });
    this.audio.playPortal();
  }

  private handleExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    force: number,
    lethal: boolean,
    sourcePlayerId: PlayerId | null
  ): void {
    this.entities.spawnShockwave(x, Math.max(0.12, y), z, radius, 0xff5400);
    this.audio.playExplosion();
    this.camera.addTrauma(0.5);
    this.emitNetEvent({
      type: 'shockwave',
      x,
      y: Math.max(0.12, y),
      z,
      maxRadius: radius,
      colorHex: 0xff5400,
    });
    this.emitNetEvent({ type: 'sfx', sound: 'explosion' });
    this.emitNetEvent({ type: 'cameraTrauma', amount: 0.5 });

    for (const p of this.players) {
      if (!p.alive || p.movementLocked) continue;
      if (sourcePlayerId !== null && this.ctx.areTeammates(sourcePlayerId, p.id)) continue;
      const pos = p.getPosition();
      const dx = pos.x - x;
      const dz = pos.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius) {
        if (lethal && dist <= radius * 0.68) {
          if (p.shieldTimer > 0 || p.bubbleShieldActive) {
            if (p.bubbleShieldActive && p.shieldTimer <= 0) p.bubbleShieldActive = false;
            this.audio.playShield();
          } else {
            this.handleElimination(p.id, sourcePlayerId, 'Explosion');
          }
        } else if (dist > 0.01) {
          const falloff = 1 - dist / radius;
          p.addKnockback((dx / dist) * force * (0.5 + falloff * 0.5), 4.6, (dz / dist) * force * (0.5 + falloff * 0.5));
        }
      }
    }
  }

  private finishRound(reason: string, explicitWinnerIds?: PlayerId[]): void {
    if (this.isFinished) return;
    this.isFinished = true;

    const rankings = this.mode.computeRankings(this.ctx, {
      ended: true,
      reason,
      explicitWinnerIds,
    });
    const multiplier =
      this.config.isFinalRound && this.config.doubleFinalRoundPoints && !this.config.isSuddenDeath
        ? 2
        : 1;
    const basePoints = [3, 2, 1, 0];

    const placements = rankings.map((r) => {
      const pts = this.config.isSuddenDeath
        ? r.rank === 1
          ? 1
          : 0
        : (basePoints[Math.max(0, Math.min(3, r.rank - 1))] ?? 0) * multiplier;
      return {
        playerId: r.playerId,
        rank: r.rank,
        pointsAwarded: pts,
        score: r.score,
        survived: r.survived,
      };
    });

    const winnerIds = placements.filter((p) => p.rank === 1).map((p) => p.playerId);
    this.outcome = {
      winnerIds,
      placements,
      reason,
      isSuddenDeath: this.config.isSuddenDeath,
    };

    this.audio.playVictory();
  }

  public getPlayer(id: PlayerId): PlayerRuntimeView | undefined {
    return this.players.find((p) => p.id === id);
  }

  public exportWorldSnapshot(
    tick: number,
    phase: 'ROUND_INTRO' | 'ROUND_ACTIVE',
    options: { includeHud?: boolean; includeGrid?: boolean } = {}
  ): WorldNetSnapshot {
    const includeHud = options.includeHud !== false;
    const includeGrid = options.includeGrid !== false;
    const q2 = (v: number) => Math.round(v * 100) * 0.01;
    const q3 = (v: number) => Math.round(v * 1000) * 0.001;
    const modeAction = this.config.modeMeta.actionSpec;
    const baseCd = modeAction ? modeAction.cooldown : 2.5;
    const md = this.ctx.modeData;

    const modeVisuals: ModeVisualsNetSnapshot = {};
    if (typeof md.ringRadius === 'number') modeVisuals.ringRadius = q2(md.ringRadius);
    if (typeof md.beamX === 'number' && typeof md.beamZ === 'number') {
      modeVisuals.beamX = q2(md.beamX);
      modeVisuals.beamZ = q2(md.beamZ);
      modeVisuals.beamOvercharged = Boolean(md.beamOvercharged);
      if (md.beamState === 'aim' || md.beamState === 'charge' || md.beamState === 'fire') {
        modeVisuals.beamState = md.beamState;
      }
      if (typeof md.beamProgress === 'number') {
        modeVisuals.beamProgress = q3(md.beamProgress);
      }
    }
    if (typeof md.discoAngle === 'number') modeVisuals.discoAngle = q3(md.discoAngle);
    if (typeof md.discoSpeed === 'number') modeVisuals.discoSpeed = q2(md.discoSpeed);
    if (md.lightState === 'green' || md.lightState === 'yellow' || md.lightState === 'red') {
      modeVisuals.lightState = md.lightState;
    }
    if (typeof md.hillX === 'number' && typeof md.hillZ === 'number') {
      modeVisuals.hillX = q2(md.hillX);
      modeVisuals.hillZ = q2(md.hillZ);
      modeVisuals.hillRadius = typeof md.hillRadius === 'number' ? md.hillRadius : 2.5;
      modeVisuals.hillOwnerId =
        typeof md.hillOwnerId === 'number' ? (md.hillOwnerId as PlayerId) : null;
    }

    const snap: WorldNetSnapshot = {
      tick,
      phase,
      elapsed: q2(this.ctx.elapsed),
      timeRemaining: q2(this.ctx.timeRemaining),
      players: this.players.map((p) =>
        p.exportNetSnapshot(Math.min(1, p.actionCooldown / Math.max(0.2, baseCd)))
      ),
      arena: this.arena.exportNetSnapshot(includeGrid),
      entities: this.entities.exportNetSnapshot(),
      modeVisuals,
    };
    if (includeHud) {
      snap.hud = {
        ...this.ctx.hud,
        standings: this.ctx.hud.standings.map((s) => ({ ...s })),
      };
    }
    return snap;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const card of this.activeCards) {
      card.onRoundEnd(this.ctx);
    }
    this.mode.dispose(this.ctx);
    this.entities.dispose();
    for (const p of this.players) {
      p.dispose(this.scene);
    }
    this.arena.dispose();
    this.world.free();
    this.camera.resetEffects();
  }
}
