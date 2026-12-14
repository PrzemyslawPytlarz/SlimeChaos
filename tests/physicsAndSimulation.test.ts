import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ArenaCamera } from '../src/arena/ArenaCamera';
import { AudioManager } from '../src/core/AudioManager';
import { contentRegistry } from '../src/core/ContentRegistry';
import { getVisibleCosmeticHats } from '../src/core/cosmetics';
import { getArenaScaleForPlayerCount } from '../src/core/MatchSettings';
import { MAX_PLAYERS, PlayerId, PlayerSlotConfig, SLIME_COLORS } from '../src/core/types';
import {
  LOBBY_BOUNCE_PAD,
  LOBBY_GOAL_Z,
  LOBBY_HALF_X,
  LOBBY_PARKOUR_BLOCKS,
  LOBBY_PITCH_MAX_Z,
  LOBBY_PITCH_MIN_Z,
  LOBBY_SPAWN_POINTS,
  LobbyWorld,
} from '../src/match/LobbyWorld';
import { MatchStatsTracker } from '../src/match/MatchStatsTracker';
import {
  FIXED_PHYSICS_DT,
  GENTLE_BUMP_FORCE,
  RoundController,
  SUMO_KNOCKBACK_FORCE,
} from '../src/match/RoundController';
import { createEmptyInputFrame, PlayerInputFrame } from '../src/player/InputProvider';
import {
  BASE_COLLIDER_HALF_HEIGHT,
  BASE_COLLIDER_RADIUS,
  BASE_GRAVITY,
  BASE_JUMP_VELOCITY,
  BASE_WALK_SPEED,
  GIANT_SCALE_MULTIPLIER,
  MAX_EXTERNAL_VELOCITY,
  TINY_SCALE_MULTIPLIER,
} from '../src/player/PlayerStats';

const TWO_SLOTS: PlayerSlotConfig[] = [
  { id: 0, name: 'P1', input: 'keyboard_p1' },
  { id: 1, name: 'P2', input: 'keyboard_p2' },
];

function makeInputs(
  overrides: Partial<Record<PlayerId, Partial<PlayerInputFrame>>> = {}
): Map<PlayerId, PlayerInputFrame> {
  const m = new Map<PlayerId, PlayerInputFrame>();
  for (const id of [0, 1] as PlayerId[]) {
    m.set(id, { ...createEmptyInputFrame(), ...(overrides[id] ?? {}) });
  }
  return m;
}

function createTestRound(
  modeId: string,
  mapId = 'floating_courtyard',
  cardIds: string[] = []
): { rc: RoundController; scene: THREE.Scene } {
  const scene = new THREE.Scene();
  const camera = new ArenaCamera(16 / 9);
  const audio = new AudioManager();
  audio.setMuted(true);

  const rc = new RoundController(RAPIER, scene, camera, audio, {
    modeMeta: contentRegistry.getMode(modeId)!,
    mapMeta: contentRegistry.getMap(mapId)!,
    cardDefs: cardIds.map((id) => contentRegistry.getCard(id)!),
    playerSlots: TWO_SLOTS,
    roundDuration: 40,
    isFinalRound: false,
    doubleFinalRoundPoints: true,
    isSuddenDeath: false,
  });
  // Skip GET READY freeze for fast deterministic physics checks
  rc.introTimer = 0;
  return { rc, scene };
}

describe('Rapier3D Physics, Core Game-Feel Invariants & Full Content Smoke Suite', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('enforces deliberate walk speed (~2.9-3.2 m/s), Tiny/Giant scale ratios, and zero dash on Action', () => {
    expect(BASE_WALK_SPEED).toBeGreaterThanOrEqual(2.9);
    expect(BASE_WALK_SPEED).toBeLessThanOrEqual(3.2);
    expect(TINY_SCALE_MULTIPLIER).toBeCloseTo(0.6, 2);
    expect(GIANT_SCALE_MULTIPLIER).toBeCloseTo(1.67, 2);

    // 1.5x default jump height (~2.41m vs previous ~1.60m) & compact 1:1 slime hitbox (~1.00m tall)
    const apexHeight = (BASE_JUMP_VELOCITY * BASE_JUMP_VELOCITY) / (2 * BASE_GRAVITY);
    expect(apexHeight).toBeGreaterThanOrEqual(2.35);
    expect(apexHeight).toBeLessThanOrEqual(2.48);
    expect(2 * (BASE_COLLIDER_HALF_HEIGHT + BASE_COLLIDER_RADIUS)).toBeCloseTo(1.0, 2);

    // 1. Move+Jump mode (Sumo Knockout): pressing Action does NOTHING (no dash!) and hides HUD Action badge
    const { rc } = createTestRound('sumo_knockout', 'floating_courtyard', []);
    expect(rc.ctx.hud.actionLabel).toBeNull();

    // Settle on floor first
    for (let i = 0; i < 30; i++) rc.stepFixed(FIXED_PHYSICS_DT, makeInputs());

    const p0 = rc.players[0];
    const before = p0.getPosition();
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true, actionHeld: true } }));
    const velAfterAction = p0.getVelocity();
    expect(Math.hypot(velAfterAction.x, velAfterAction.z)).toBeLessThan(0.05);
    expect(Math.hypot(p0.getPosition().x - before.x, p0.getPosition().z - before.z)).toBeLessThan(0.02);

    // Walk forward steadily and verify capped deliberate walk speed
    for (let i = 0; i < 40; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    const walkVel = p0.getVelocity();
    expect(walkVel.x).toBeGreaterThan(2.85);
    expect(walkVel.x).toBeLessThanOrEqual(3.25);

    // Default Double Jump works mid-air for recovery (ground jump + 1 mid-air jump)
    expect(p0.stats.maxAirJumps).toBe(1);
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { jumpPressed: true, jumpHeld: true } }));
    for (let i = 0; i < 14; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: -1 } }));
    }
    expect(p0.isGrounded).toBe(false);
    const vyBeforeAirJump = p0.getVelocity().y;
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: -1, jumpPressed: true, jumpHeld: true } }));
    expect(p0.getVelocity().y).toBeGreaterThan(vyBeforeAirJump + 2.5);
    rc.dispose();

    // 1b. Bot falling off cliff edge MUST NOT infinitely jump / wall-climb in mid-air (same 1 air-jump limit as humans!)
    const botScene = new THREE.Scene();
    const botCam = new ArenaCamera(16 / 9);
    const botAudio = new AudioManager();
    botAudio.setMuted(true);
    const rcBot = new RoundController(RAPIER, botScene, botCam, botAudio, {
      modeMeta: contentRegistry.getMode('sumo_knockout')!,
      mapMeta: contentRegistry.getMap('floating_courtyard')!,
      cardDefs: [],
      playerSlots: [
        { id: 0, name: 'Human', input: 'keyboard_p1' },
        { id: 1, name: 'TestBot', input: 'bot' },
      ],
      roundDuration: 40,
      isFinalRound: false,
      doubleFinalRoundPoints: true,
      isSuddenDeath: false,
    });
    rcBot.introTimer = 0;
    const bot = rcBot.players[1];
    // Place bot below the arena lip scraping the vertical cliff side while falling downward
    // (1 fair double-jump cannot clear the lip; any infinite-jump or wall-climb bug would spike >1 times!)
    bot.setPosition(7.96, -2.5, 0);
    bot.setVelocity(0.5, -2.0, 0);
    let midAirJumpSpikes = 0;
    let prevVy = -2.0;
    for (let i = 0; i < 140; i++) {
      const botInput = bot.botBrain.computeInput(bot, rcBot.ctx, 'sumo_knockout', FIXED_PHYSICS_DT);
      const inputs = new Map<PlayerId, PlayerInputFrame>([
        [0, createEmptyInputFrame()],
        [1, botInput],
      ]);
      rcBot.stepFixed(FIXED_PHYSICS_DT, inputs);
      if (!bot.alive) break;
      const curVy = bot.getVelocity().y;
      if (curVy - prevVy > 3.0) {
        midAirJumpSpikes++;
      }
      prevVy = curVy;
    }
    expect(midAirJumpSpikes).toBeLessThanOrEqual(1);
    expect(bot.alive).toBe(false);
    rcBot.dispose();

    // 2. Dash Mines card in Move+Jump mode unlocks ACTION: MINE, drops mine, still ZERO dash!
    const { rc: rcMine } = createTestRound('sumo_knockout', 'floating_courtyard', ['dash_mines']);
    expect(rcMine.ctx.hud.actionLabel).toBe('MINE');
    for (let i = 0; i < 20; i++) rcMine.stepFixed(FIXED_PHYSICS_DT, makeInputs());
    rcMine.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true } }));
    expect(rcMine.players[0].getSpeedHorizontal()).toBeLessThan(0.05);
    expect(rcMine.entities.getHazardSnapshots().some((h) => h.type === 'mine')).toBe(true);
    rcMine.dispose();
  });

  it('prevents stationary players from spontaneously bouncing and keeps Sumo ~3.7x stronger than gentle bump', () => {
    expect(SUMO_KNOCKBACK_FORCE / GENTLE_BUMP_FORCE).toBeGreaterThanOrEqual(3.5);
    expect(SUMO_KNOCKBACK_FORCE / GENTLE_BUMP_FORCE).toBeLessThanOrEqual(4.0);

    // Two stationary players standing right beside each other in Red Light, Green Light MUST NOT bounce
    const { rc } = createTestRound('red_light_green_light', 'floating_courtyard', ['bubble_shield']);
    rc.players[0].setPosition(0, 0.85, 0);
    rc.players[1].setPosition(0.86, 0.85, 0);
    for (let i = 0; i < 25; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs());
    }
    expect(rc.players[0].getSpeedHorizontal()).toBeLessThan(0.15);
    expect(rc.players[1].getSpeedHorizontal()).toBeLessThan(0.15);
    expect(rc.players[0].alive).toBe(true);
    expect(rc.players[1].alive).toBe(true);

    // Walking into rival triggers gentle bump that does NOT pop Bubble Shield!
    expect(rc.players[1].bubbleShieldActive).toBe(true);
    for (let i = 0; i < 12; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    expect(rc.players[1].bubbleShieldActive).toBe(true);
    rc.dispose();

    // Sumo Knockout hitbox accuracy: players 1.2m apart on flat courtyard must NOT bounce prematurely,
    // and true skin-to-skin collision delivers a strong Sumo launch!
    const { rc: rcSumo } = createTestRound('sumo_knockout', 'floating_courtyard', []);
    rcSumo.players[0].setPosition(-0.6, 0.55, -2.8);
    rcSumo.players[1].setPosition(0.6, 0.55, -2.8);
    rcSumo.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    // Still ~1.15m apart -> rival stays completely unlaunched
    expect(rcSumo.players[1].getSpeedHorizontal()).toBeLessThan(0.1);

    // Now collide skin-to-skin at full charge speed -> rival launches strongly!
    for (let i = 0; i < 24; i++) {
      rcSumo.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    expect(rcSumo.players[1].getSpeedHorizontal()).toBeGreaterThan(8.5);
    rcSumo.dispose();
  });

  it('strictly caps combined external forces (Wind + Black Hole + Magnets) <= 2.0 m/s', () => {
    const { rc } = createTestRound('crown_hoarder', 'floating_courtyard', [
      'hurricane_wind',
      'black_hole',
      'player_magnets',
    ]);
    rc.players[0].setPosition(-5, 0.9, 0);
    rc.players[1].setPosition(4, 0.9, 0);

    for (let i = 0; i < 120; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs());
      expect(rc.players[0].getExternalVelocityMagnitude()).toBeLessThanOrEqual(
        MAX_EXTERNAL_VELOCITY + 0.001
      );
      expect(rc.players[1].getExternalVelocityMagnitude()).toBeLessThanOrEqual(
        MAX_EXTERNAL_VELOCITY + 0.001
      );
    }
    rc.dispose();
  });

  it('protects movementLocked players (Laser Commander pilot) from displacement and kill cards', () => {
    const { rc } = createTestRound('laser_commander', 'floating_courtyard', [
      'move_or_die',
      'body_swap',
      'hurricane_wind',
      'earthquake',
      'portal_edges',
      'falling_anvils',
    ]);
    const pilot = rc.players.find((p) => p.role === 'pilot')!;
    expect(pilot).toBeDefined();
    expect(pilot.movementLocked).toBe(true);
    const startPos = pilot.getPosition();

    // Run 8 seconds of simulation (past Move or Die 1.55s, Earthquake 4.5s, Body Swap 7.5s)
    for (let i = 0; i < 480; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs());
      if (rc.isFinished) break;
    }

    expect(pilot.alive).toBe(true);
    const endPos = pilot.getPosition();
    expect(Math.hypot(endPos.x - startPos.x, endPos.y - startPos.y, endPos.z - startPos.z)).toBeLessThan(
      0.05
    );
    rc.dispose();
  });

  it('spawns exactly 16 tumbling 3D gib pieces on player shatter death and cleans up completely on dispose', () => {
    const { rc, scene } = createTestRound('sumo_knockout', 'floating_courtyard', []);
    expect(rc.entities.getGibCount()).toBe(0);
    rc.ctx.eliminatePlayer(0, 1, 'Test Shatter');
    expect(rc.entities.getGibCount()).toBe(16);

    rc.dispose();
    expect(rc.entities.getActiveEntityCount()).toBe(0);
    expect(scene.children.length).toBe(0);
  });

  it('smoke-runs all 20 modes, all 12 maps, and all 40 Chaos Cards with clean resets and zero errors', () => {
    const maps = contentRegistry.getAllMapIds();
    const cards = contentRegistry.getAllCardIds();

    // Sweep all 20 modes paired across all 12 maps and chunks of all 40 Chaos Cards
    contentRegistry.modes.forEach((modeMeta, idx) => {
      const mapId = maps[idx % maps.length];
      const cardSlice = [
        cards[(idx * 2) % cards.length],
        cards[(idx * 2 + 1) % cards.length],
      ];
      const { rc, scene } = createTestRound(modeMeta.id, mapId, cardSlice);
      for (let tick = 0; tick < 15; tick++) {
        rc.stepFixed(
          FIXED_PHYSICS_DT,
          makeInputs({
            0: { moveX: 0.6, jumpPressed: tick === 3, actionPressed: tick === 6 },
            1: { moveZ: -0.6, jumpPressed: tick === 4, actionPressed: tick === 7 },
          })
        );
      }
      rc.dispose();
      expect(rc.entities.getActiveEntityCount()).toBe(0);
      expect(scene.children.length).toBe(0);
    });
  });

  it('supports up to 16 players with dynamic map scaling tiers (>4, >8, >=12) and 16 distinct spawn points', () => {
    expect(MAX_PLAYERS).toBe(16);
    expect(SLIME_COLORS.length).toBe(16);

    expect(getArenaScaleForPlayerCount(2)).toBe(1.0);
    expect(getArenaScaleForPlayerCount(4)).toBe(1.0);
    expect(getArenaScaleForPlayerCount(5)).toBeGreaterThan(1.0);
    expect(getArenaScaleForPlayerCount(8)).toBe(getArenaScaleForPlayerCount(5));
    expect(getArenaScaleForPlayerCount(9)).toBeGreaterThan(getArenaScaleForPlayerCount(8));
    expect(getArenaScaleForPlayerCount(11)).toBe(getArenaScaleForPlayerCount(9));
    expect(getArenaScaleForPlayerCount(12)).toBeGreaterThan(getArenaScaleForPlayerCount(11));
    expect(getArenaScaleForPlayerCount(16)).toBe(getArenaScaleForPlayerCount(12));

    const slots16: PlayerSlotConfig[] = Array.from({ length: 16 }, (_, i) => ({
      id: i,
      name: `P${i + 1}`,
      input: 'bot',
      colorIndex: i,
    }));

    const scene = new THREE.Scene();
    const camera = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    audio.setMuted(true);

    const rc = new RoundController(RAPIER, scene, camera, audio, {
      modeMeta: contentRegistry.getMode('sumo_knockout')!,
      mapMeta: contentRegistry.getMap('floating_courtyard')!,
      cardDefs: [],
      playerSlots: slots16,
      roundDuration: 40,
      isFinalRound: false,
      doubleFinalRoundPoints: true,
      isSuddenDeath: false,
    });
    rc.introTimer = 0;

    expect(rc.players.length).toBe(16);
    expect(rc.arena.arenaScale).toBeCloseTo(1.9, 2);
    expect(rc.arena.halfExtent).toBeCloseTo(7.5 * 1.9, 2);
    expect(rc.arena.spawnPoints.length).toBeGreaterThanOrEqual(16);

    const emptyInputs = new Map<PlayerId, PlayerInputFrame>();
    for (let i = 0; i < 16; i++) emptyInputs.set(i, createEmptyInputFrame());
    for (let tick = 0; tick < 10; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, emptyInputs);
    }
    const snap = rc.exportWorldSnapshot(1, 'ROUND_ACTIVE');
    expect(snap.players.length).toBe(16);
    rc.dispose();
  });

  it('smoothly climbs up a ledge when a slime is hanging at eye level on a platform edge', () => {
    const { rc } = createTestRound('sumo_knockout', 'floating_courtyard', []);
    const p0 = rc.players[0];
    // Arena deck edge is at x = 7.5, top surface at y = 0.
    // Place slime just outside edge at x = 7.96, y = -0.08 (feet at -0.58, eyes peeking above y = 0!)
    p0.setPosition(7.96, -0.08, 0);
    p0.setVelocity(0, 0, 0);

    // Push inward toward the deck (-X) WITHOUT pressing Jump
    for (let tick = 0; tick < 60; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: -1 } }));
    }

    const endPos = p0.getPosition();
    expect(p0.alive).toBe(true);
    // Must have climbed smoothly onto the deck (x < 7.35 and center y >= 0.42 -> feet on y = 0!)
    expect(endPos.x).toBeLessThan(7.35);
    expect(endPos.y).toBeGreaterThanOrEqual(0.42);
    rc.dispose();
  });

  it('destroys One-Shot laser bolts on solid arena obstacles while still hitting rivals in open lanes', () => {
    const { rc } = createTestRound('one_shot', 'floating_courtyard', []);
    const p0 = rc.players[0];
    const p1 = rc.players[1];

    // Turn P0 cleanly to face +X (yaw = PI/2) before positioning for both shots
    for (let tick = 0; tick < 25; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    expect(Math.sin(p0.getFacingYaw())).toBeGreaterThan(0.99);

    // 1. Place P0 and P1 on opposite sides of the central pedestal (x in [-1.7, 1.7], y in [0, 0.95], z in [-1.7, 1.7])
    p0.setPosition(-3.2, 0.52, 0);
    p0.setVelocity(0, 0, 0);
    p1.setPosition(3.2, 0.52, 0);
    p1.setVelocity(0, 0, 0);

    // Fire directly toward +X through the central pedestal
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true } }));
    for (let tick = 0; tick < 45; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    // Laser must have shattered against the central pedestal and left P1 alive!
    expect(p1.alive).toBe(true);

    // 2. Move both players into a clear open floor lane (z = -3.8) and verify laser travels freely & eliminates P1
    p0.actionCooldown = 0;
    p0.setPosition(-2.2, 0.52, -3.8);
    p0.setVelocity(0, 0, 0);
    p1.setPosition(2.0, 0.52, -3.8);
    p1.setVelocity(0, 0, 0);

    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true } }));
    for (let tick = 0; tick < 35; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    expect(p1.alive).toBe(false);
    rc.dispose();
  });

  it('bounces Dodgeball projectiles off solid arena obstacles instead of clipping through them', () => {
    const { rc } = createTestRound('dodgeball', 'floating_courtyard', []);
    const p0 = rc.players[0];
    const p1 = rc.players[1];

    // Turn P0 cleanly to face +X
    for (let tick = 0; tick < 25; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    expect(Math.sin(p0.getFacingYaw())).toBeGreaterThan(0.99);

    // 1. Throw straight into the central pedestal (x in [-1.7, 1.7], y in [0, 0.95], z in [-1.7, 1.7])
    // Put P0 at (-3.4, 0.52, 0.6) so after rebounding back toward -X, we can move P0 aside or verify rebound
    p0.setPosition(-3.4, 0.52, 0);
    p0.setVelocity(0, 0, 0);
    p1.setPosition(3.2, 0.52, 0);
    p1.setVelocity(0, 0, 0);
    p0.holdingItem = 'dodgeball';

    // Throw toward +X
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true } }));
    // Move P0 out of the rebound path (north) while the ball flies into the pedestal and rebounds back
    p0.setPosition(-3.4, 0.52, -3.5);
    p0.setVelocity(0, 0, 0);

    for (let tick = 0; tick < 18; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    // Ball must have bounced off the pedestal back toward -X (still alive as projectile, x < -2.2) and P1 must stay alive
    const snapAfterBounce = rc.exportWorldSnapshot(1, 'ROUND_ACTIVE');
    const ball = snapAfterBounce.entities.projectiles.find((pr) => pr.kind === 'dodgeball');
    expect(ball).toBeDefined();
    expect(ball!.x).toBeLessThan(-2.2);
    expect(p1.alive).toBe(true);

    // 2. Throw in a clear open floor lane (z = -3.8) and verify ball hits & eliminates P1
    p0.actionCooldown = 0;
    p0.holdingItem = 'dodgeball';
    p0.setPosition(-2.2, 0.52, -3.8);
    p0.setVelocity(0, 0, 0);
    p1.setPosition(2.0, 0.52, -3.8);
    p1.setVelocity(0, 0, 0);

    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true } }));
    for (let tick = 0; tick < 35; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    expect(p1.alive).toBe(false);
    rc.dispose();
  });

  it('destroys Boss Raid hunter energy blasts on solid obstacles while still damaging the Boss in open lanes', () => {
    const { rc } = createTestRound('boss_raid', 'floating_courtyard', []);
    const boss = rc.players.find((p) => p.role === 'boss')!;
    const hunter = rc.players.find((p) => p.role !== 'boss')!;
    const startHp = boss.health;

    // Turn hunter cleanly toward +X
    for (let tick = 0; tick < 25; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ [hunter.id]: { moveX: 1 } }));
    }
    expect(Math.sin(hunter.getFacingYaw())).toBeGreaterThan(0.99);

    // 1. Place hunter and boss on opposite sides of the central pedestal
    hunter.setPosition(-3.2, 0.52, 0);
    hunter.setVelocity(0, 0, 0);
    boss.setPosition(3.2, 0.8, 0);
    boss.setVelocity(0, 0, 0);

    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ [hunter.id]: { actionPressed: true } }));
    for (let tick = 0; tick < 45; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    // Blast must shatter on the pedestal and deal zero damage to the boss
    expect(boss.health).toBe(startHp);

    // 2. Move both into an open floor lane (z = -3.8) and verify blast damages boss
    hunter.actionCooldown = 0;
    hunter.setPosition(-2.2, 0.52, -3.8);
    hunter.setVelocity(0, 0, 0);
    boss.setPosition(2.0, 0.8, -3.8);
    boss.setVelocity(0, 0, 0);

    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ [hunter.id]: { actionPressed: true } }));
    for (let tick = 0; tick < 35; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    expect(boss.health).toBeLessThan(startHp);
    rc.dispose();
  });

  it('holds Dodgeball and Hot Potato bomb at the slime right side without replacing cosmetic hats', () => {
    const { rc } = createTestRound('dodgeball', 'floating_courtyard', []);
    const p0 = rc.players[0];
    p0.setCosmeticHat('top_hat');
    p0.setHatType('ball');
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));

    const snapBall = rc.exportWorldSnapshot(1, 'ROUND_ACTIVE');
    const ps0Ball = snapBall.players.find((p) => p.id === p0.id)!;
    expect(ps0Ball.held).toBe('ball');
    expect(ps0Ball.hat).toBe('top_hat');

    p0.setHatType('bomb');
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    const snapBomb = rc.exportWorldSnapshot(2, 'ROUND_ACTIVE');
    const ps0Bomb = snapBomb.players.find((p) => p.id === p0.id)!;
    expect(ps0Bomb.held).toBe('bomb');
    expect(ps0Bomb.hat).toBe('top_hat');

    p0.setHatType('none');
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    const snapNone = rc.exportWorldSnapshot(3, 'ROUND_ACTIVE');
    const ps0None = snapNone.players.find((p) => p.id === p0.id)!;
    expect(ps0None.held).toBe('none');
    expect(ps0None.hat).toBe('top_hat');
    rc.dispose();
  });

  it('runs balanced Laser Commander: inertia reticle, auto-fire progress bar, 0.45s telegraph, runner Blink, and pilot rotation', () => {
    const { rc } = createTestRound('laser_commander', 'floating_courtyard', []);
    const initialPilot = rc.players.find((p) => p.role === 'pilot')!;
    const runner = rc.players.find((p) => p.role === 'runner')!;
    expect(initialPilot).toBeDefined();
    expect(runner).toBeDefined();

    // 1. Move runner clear of origin, then verify runner Blink teleports safely with zero dash velocity
    runner.setPosition(-3.0, 0.52, -3.5);
    runner.setVelocity(0, 0, 0);
    const beforeBlink = runner.getPosition();
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ [runner.id]: { actionPressed: true } }));
    const afterBlink = runner.getPosition();
    expect(Math.hypot(afterBlink.x - beforeBlink.x, afterBlink.z - beforeBlink.z)).toBeGreaterThan(0.7);
    expect(runner.getSpeedHorizontal()).toBeLessThan(0.15);

    // 2. Verify HUD auto-fire progress bar rises smoothly during aim and reticle stays harmless while aiming
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ [initialPilot.id]: { moveX: 1 } }));
    const earlyBeamX = rc.ctx.modeData.beamX as number;
    expect(earlyBeamX).toBeGreaterThan(0);
    expect(earlyBeamX).toBeLessThan(0.05); // Smooth inertia acceleration, NOT instant full-speed jump!
    expect(rc.ctx.hud.modeProgress).toBeTruthy();

    // Park runner safely away from reticle so round stays alive through auto-fire & pilot rotation
    runner.setPosition(4.8, 0.52, 4.8);
    runner.setVelocity(0, 0, 0);

    let sawCharge = false;
    let sawFire = false;
    // Step ~4.5s (3.4s aim + 0.45s charge + 0.38s fire -> rotates pilot!)
    for (let tick = 0; tick < 280; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
      if (rc.ctx.modeData.beamState === 'charge') sawCharge = true;
      if (rc.ctx.modeData.beamState === 'fire') sawFire = true;
    }

    expect(sawCharge).toBe(true);
    expect(sawFire).toBe(true);
    // Pilot MUST have rotated to the other alive player after firing!
    const newPilot = rc.players.find((p) => p.role === 'pilot')!;
    expect(newPilot.id).not.toBe(initialPilot.id);
    expect(initialPilot.role).toBe('runner');
    expect(initialPilot.movementLocked).toBe(false);
    expect(newPilot.movementLocked).toBe(true);
    rc.dispose();
  });

  it('sweeps raised hills in Laser Disco (requiring double jump / hill jump / Blink) and lets AI bots survive sweeps', () => {
    const slots: PlayerSlotConfig[] = [
      TWO_SLOTS[0],
      { id: 1, name: 'Bot 1', input: 'bot' },
      { id: 2, name: 'Bot 2', input: 'bot' },
    ];
    const scene = new THREE.Scene();
    const camera = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    audio.setMuted(true);

    const rc = new RoundController(RAPIER, scene, camera, audio, {
      modeMeta: contentRegistry.getMode('laser_disco')!,
      mapMeta: contentRegistry.getMap('floating_courtyard')!,
      cardDefs: [],
      playerSlots: slots,
      roundDuration: 40,
      isFinalRound: false,
      doubleFinalRoundPoints: true,
      isSuddenDeath: false,
    });
    rc.introTimer = 0;

    const camper = rc.players[0];
    const bot1 = rc.players[1];
    const bot2 = rc.players[2];
    // Park human camper AFK on top of the 1.15m raised corner terrace!
    camper.setPosition(5.0, 1.68, 5.0);
    camper.setVelocity(0, 0, 0);
    // Start bots on flat ground away from hub
    bot1.setPosition(-4.0, 0.52, -1.0);
    bot1.setVelocity(0, 0, 0);
    bot2.setPosition(1.0, 0.52, -4.0);
    bot2.setVelocity(0, 0, 0);

    // Run 8 seconds feeding each bot's real BotBrain AI into stepFixed!
    for (let tick = 0; tick < 480; tick++) {
      const inputs = new Map<PlayerId, PlayerInputFrame>();
      inputs.set(0, createEmptyInputFrame());
      inputs.set(1, bot1.botBrain.computeInput(bot1, rc.ctx, 'laser_disco', FIXED_PHYSICS_DT));
      inputs.set(2, bot2.botBrain.computeInput(bot2, rc.ctx, 'laser_disco', FIXED_PHYSICS_DT));
      rc.stepFixed(FIXED_PHYSICS_DT, inputs);
      if (rc.isFinished) break;
    }

    // AFK hill camper MUST be eliminated by the tall stacked laser beams, while at least one AI bot survives multiple full sweeps!
    expect(camper.alive).toBe(false);
    expect(bot1.alive || bot2.alive).toBe(true);
    rc.dispose();
  });

  it('eliminates players inside a Meteor impact zone without pushing nearby players outside it', () => {
    const { rc } = createTestRound('meteor_shower', 'floating_courtyard', []);
    const victim = rc.players[0];
    const nearby = rc.players[1];

    // Place P0 directly inside meteor zone at (-2.0, 0.52, -3.5) and P1 just outside (dist = 2.5m, inside old 3.5m push ring)
    victim.setPosition(-2.0, 0.52, -3.5);
    victim.setVelocity(0, 0, 0);
    nearby.setPosition(0.5, 0.52, -3.5);
    nearby.setVelocity(0, 0, 0);

    // Spawn a fast deterministic meteor at (-2.0, -3.5)
    rc.entities.spawnMeteor(-2.0, -3.5, 0.2);
    for (let tick = 0; tick < 16; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }

    expect(victim.alive).toBe(false);
    expect(nearby.alive).toBe(true);
    // Nearby player outside the meteor ring must NOT be pushed/knocked back!
    expect(nearby.getSpeedHorizontal()).toBeLessThan(0.05);
    rc.dispose();
  });

  it('uses Shove instead of High Leap on Action in Floor is Lava, launching rivals without self-leap', () => {
    const { rc } = createTestRound('floor_is_lava', 'floating_courtyard', []);
    expect(rc.mode.meta.actionSpec?.label).toBe('SHOVE');

    const shover = rc.players[0];
    const rival = rc.players[1];

    // Turn shover toward +X
    for (let tick = 0; tick < 25; tick++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }

    shover.setPosition(-1.0, 0.52, -3.6);
    shover.setVelocity(0, 0, 0);
    rival.setPosition(0.6, 0.52, -3.6);
    rival.setVelocity(0, 0, 0);

    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { actionPressed: true } }));

    // Shover must NOT launch vertically like the old High Leap
    expect(shover.getVelocity().y).toBeLessThan(2.0);
    // Rival in front must be shoved strongly forward (+X)
    expect(rival.getVelocity().x).toBeGreaterThan(7.0);
    rc.dispose();
  });

  it('hides body/eyes/hat while keeping ground shadow on Stealth Sprint, and requires standing still briefly for full Camo Freeze invisibility', () => {
    // 1. Stealth Sprint: moving fast -> body/eyes/hat/held item completely hidden, ground shadow STILL visible!
    const { rc: rcSprint } = createTestRound('sumo_knockout', 'floating_courtyard', ['stealth_sprint']);
    const p0 = rcSprint.players[0];
    p0.setCosmeticHat('top_hat');
    p0.setHatType('ball');
    rcSprint.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    expect(p0.mesh.getOpacity()).toBe(1);
    expect(p0.mesh.isBodyHidden()).toBe(false);

    for (let i = 0; i < 18; i++) {
      rcSprint.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    expect(p0.mesh.getOpacity()).toBeCloseTo(0.02, 2);
    expect(p0.mesh.isBodyHidden()).toBe(true);
    expect(p0.mesh.isShadowVisible()).toBe(true);
    rcSprint.dispose();

    // 2. Camo Freeze: must stand still for ~0.65s before vanishing completely (including shadow); moving reveals!
    const { rc: rcCamo } = createTestRound('sumo_knockout', 'floating_courtyard', ['camo_freeze']);
    const c0 = rcCamo.players[0];
    c0.setCosmeticHat('top_hat');

    // Immediately after standing still (1 tick = 0.017s) -> STILL visible!
    rcCamo.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    expect(c0.mesh.isFullyHidden()).toBe(false);
    expect(c0.mesh.getOpacity()).toBe(1);

    // After standing still for ~0.75s (45 ticks) -> 100% invisible INCLUDING shadow!
    for (let i = 0; i < 45; i++) {
      rcCamo.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }
    expect(c0.mesh.getOpacity()).toBe(0);
    expect(c0.mesh.isFullyHidden()).toBe(true);

    // Moving reveals immediately
    for (let i = 0; i < 12; i++) {
      rcCamo.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { moveX: 1 } }));
    }
    expect(c0.mesh.getOpacity()).toBe(1);
    expect(c0.mesh.isFullyHidden()).toBe(false);
    expect(c0.mesh.root.visible).toBe(true);
    rcCamo.dispose();
  });

  it('simulates Lobby 3D toys (soccer ball, goal scoring, corner bounce pad) and exports them in lobby snapshot', () => {
    const scene = new THREE.Scene();
    const camera = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    audio.setMuted(true);

    const unlockedByPlayer: Record<number, string[]> = {};
    const lobby = new LobbyWorld(RAPIER, scene, camera, audio, TWO_SLOTS, 2, (pid, hatId) => {
      unlockedByPlayer[pid] = [...(unlockedByPlayer[pid] ?? []), hatId];
    });
    const initialSnap = lobby.exportSnapshot(1);
    expect(initialSnap.ball).toBeDefined();
    expect(initialSnap.goals).toEqual([0, 0]);
    expect(LOBBY_PARKOUR_BLOCKS.length).toBeGreaterThanOrEqual(5);
    // Every spawn point sits cleanly in the TOP spawn zone above the soccer pitch
    for (const sp of LOBBY_SPAWN_POINTS) {
      expect(sp.z).toBeLessThan(LOBBY_PITCH_MIN_Z);
    }

    // Park P0 directly onto the bottom-left corner Bounce Pad -> should launch high & right toward Parkour!
    const p0 = lobby.getPlayer(0)!;
    p0.setPosition(LOBBY_BOUNCE_PAD.x, 0.52, LOBBY_BOUNCE_PAD.z);
    p0.setVelocity(0, 0, 0);
    lobby.update(FIXED_PHYSICS_DT * 2, null);
    expect(p0.getVelocity().y).toBeGreaterThan(10.0);
    expect(p0.getVelocity().x).toBeGreaterThan(2.5);

    // Ball kicked hard toward top/bottom barrier MUST stay strictly inside the enclosed soccer pitch!
    const ballBody = (lobby as unknown as { ballBody: RAPIER.RigidBody }).ballBody;
    ballBody.setTranslation({ x: 0, y: 1.5, z: LOBBY_PITCH_MIN_Z - 0.5 }, true);
    ballBody.setLinvel({ x: 0, y: 0, z: -12 }, true);
    lobby.update(FIXED_PHYSICS_DT * 2, null);
    expect(ballBody.translation().z).toBeGreaterThan(LOBBY_PITCH_MIN_Z);
    expect(ballBody.translation().z).toBeLessThan(LOBBY_PITCH_MAX_Z);

    // Neither secret Lobby reward hat is visible in Wardrobe before unlocking!
    const lockedWardrobeIds = new Set<string>(getVisibleCosmeticHats([]).map((h) => h.id));
    expect(lockedWardrobeIds.has('parkour_crown')).toBe(false);
    expect(lockedWardrobeIds.has('soccer_cap')).toBe(false);

    // Park P0 onto the golden Parkour summit -> unlocks & equips Parkour Crown in Wardrobe!
    const summit = LOBBY_PARKOUR_BLOCKS[LOBBY_PARKOUR_BLOCKS.length - 1];
    p0.setPosition(summit.x, summit.height + 0.52, summit.z);
    p0.setVelocity(0, 0, 0);
    for (let i = 0; i < 6; i++) lobby.update(FIXED_PHYSICS_DT, null);
    expect(p0.mesh.getHatType()).toBe('parkour_crown');
    expect(unlockedByPlayer[0]).toContain('parkour_crown');
    expect(lobby.exportSnapshot(3).players.find((p) => p.id === 0)?.hatId).toBe('parkour_crown');

    // P1 touches/kicks the soccer ball and scores into Right Coral goal -> unlocks & equips Soccer Cap!
    const p1 = lobby.getPlayer(1)!;
    p1.setPosition(LOBBY_HALF_X - 1.3, 0.52, LOBBY_GOAL_Z);
    p1.setVelocity(3.0, 0, 0);
    ballBody.setTranslation({ x: LOBBY_HALF_X - 1.0, y: 0.5, z: LOBBY_GOAL_Z }, true);
    ballBody.setLinvel({ x: 2.0, y: 0, z: 0 }, true);
    lobby.update(FIXED_PHYSICS_DT * 2, null);
    ballBody.setTranslation({ x: LOBBY_HALF_X - 0.55, y: 0.5, z: LOBBY_GOAL_Z }, true);
    ballBody.setLinvel({ x: 2.0, y: 0, z: 0 }, true);
    lobby.update(FIXED_PHYSICS_DT * 2, null);
    expect(lobby.goalScores).toEqual([1, 0]);
    const scoredSnap = lobby.exportSnapshot(4);
    expect(scoredSnap.goals).toEqual([1, 0]);
    expect(p1.mesh.getHatType()).toBe('soccer_cap');
    expect(unlockedByPlayer[1]).toContain('soccer_cap');
    expect(scoredSnap.players.find((p) => p.id === 1)?.hatId).toBe('soccer_cap');

    lobby.dispose();
  });

  it('populates and expires HUD Kill Feed entries and records MatchStatsTracker during live rounds', () => {
    const threeSlots: PlayerSlotConfig[] = [
      ...TWO_SLOTS,
      { id: 2, name: 'P3', input: 'bot' },
    ];
    const tracker = new MatchStatsTracker();
    tracker.reset([0, 1, 2]);
    tracker.startRound();

    const scene = new THREE.Scene();
    const camera = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    audio.setMuted(true);

    const rc = new RoundController(RAPIER, scene, camera, audio, {
      modeMeta: contentRegistry.getMode('sumo_knockout')!,
      mapMeta: contentRegistry.getMap('floating_courtyard')!,
      cardDefs: [],
      playerSlots: threeSlots,
      roundDuration: 40,
      isFinalRound: false,
      doubleFinalRoundPoints: true,
      isSuddenDeath: false,
      statsTracker: tracker,
    });
    rc.introTimer = 0;

    // P0 jumps once and moves
    rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({ 0: { jumpPressed: true, jumpHeld: true, moveX: 1 } }));
    expect(tracker.getStats(0).jumps).toBeGreaterThanOrEqual(1);

    // P0 eliminates P1 -> Kill Feed gets entry "P1 -> P2"
    rc.ctx.eliminatePlayer(1, 0, 'Knocked out');
    expect(rc.ctx.hud.killFeed?.length).toBe(1);
    expect(rc.ctx.hud.killFeed?.[0].killerName).toBe('P1');
    expect(rc.ctx.hud.killFeed?.[0].victimName).toBe('P2');
    expect(tracker.getStats(0).eliminations).toBe(1);
    expect(tracker.getStats(1).firstOuts).toBe(1);

    // After 3 seconds of ticking, the Kill Feed toast cleanly expires
    for (let i = 0; i < 190; i++) {
      rc.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }
    expect(rc.ctx.hud.killFeed?.length).toBe(0);

    rc.dispose();
  });

  it('enforces team outline colors, zero friendly-fire (Sumo & Lasers), and shared team victory rankings', () => {
    const fourSlots: PlayerSlotConfig[] = [
      { id: 0, name: 'P1', input: 'keyboard_p1' },
      { id: 1, name: 'P2', input: 'keyboard_p2' },
      { id: 2, name: 'P3', input: 'bot' },
      { id: 3, name: 'P4', input: 'bot' },
    ];
    // Team 0 = [P0, P2], Team 1 = [P1, P3]
    const teamAssignments = new Map<PlayerId, number>([
      [0, 0],
      [1, 1],
      [2, 0],
      [3, 1],
    ]);

    const scene = new THREE.Scene();
    const camera = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    audio.setMuted(true);

    // 1. Team Sumo Knockout: zero friendly-fire knockback + round continues until entire rival team is out!
    const rcSumo = new RoundController(RAPIER, scene, camera, audio, {
      modeMeta: contentRegistry.getMode('sumo_knockout')!,
      mapMeta: contentRegistry.getMap('floating_courtyard')!,
      cardDefs: [],
      playerSlots: fourSlots,
      roundDuration: 40,
      isFinalRound: false,
      doubleFinalRoundPoints: true,
      isSuddenDeath: false,
      teamAssignments,
      teamCount: 2,
    });
    rcSumo.introTimer = 0;

    const p0 = rcSumo.players.find((p) => p.id === 0)!;
    const p2 = rcSumo.players.find((p) => p.id === 2)!;
    expect(rcSumo.ctx.isTeamRound).toBe(true);
    expect(rcSumo.ctx.areTeammates(0, 2)).toBe(true);
    expect(rcSumo.ctx.areTeammates(0, 1)).toBe(false);
    expect(p0.mesh.getTeamColorHex()).not.toBeNull();
    expect(p0.mesh.getTeamColorHex()).toBe(p2.mesh.getTeamColorHex());
    expect(rcSumo.exportWorldSnapshot(1, 'ROUND_ACTIVE').players.find((p) => p.id === 0)?.teamColor).toBe(
      p0.mesh.getTeamColorHex()
    );

    // Teammates P0 & P2 colliding at speed must NOT trigger Sumo knockback launch (vy stays low!)
    p0.setPosition(-0.4, 0.52, 0);
    p0.setVelocity(3.5, 0, 0);
    p2.setPosition(0.4, 0.52, 0);
    p2.setVelocity(-3.5, 0, 0);
    rcSumo.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    expect(p0.getVelocity().y).toBeLessThan(2.5);
    expect(p2.getVelocity().y).toBeLessThan(2.5);

    // Eliminating only P1 leaves P3 alive on Team 1 -> round MUST continue!
    rcSumo.ctx.eliminatePlayer(1, 0, 'Knocked out');
    rcSumo.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    expect(rcSumo.isFinished).toBe(false);

    // Eliminating P3 wipes Team 1 -> Team 0 wins and BOTH P0 and P2 share rank 1!
    rcSumo.ctx.eliminatePlayer(3, 0, 'Knocked out');
    rcSumo.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    expect(rcSumo.isFinished).toBe(true);
    expect(rcSumo.outcome?.winnerIds.sort()).toEqual([0, 2]);
    rcSumo.dispose();

    // 2. Team One-Shot: laser fired by P0 passes harmlessly through teammate P2!
    const rcLaser = new RoundController(RAPIER, scene, camera, audio, {
      modeMeta: contentRegistry.getMode('one_shot')!,
      mapMeta: contentRegistry.getMap('floating_courtyard')!,
      cardDefs: [],
      playerSlots: fourSlots,
      roundDuration: 40,
      isFinalRound: false,
      doubleFinalRoundPoints: true,
      isSuddenDeath: false,
      teamAssignments,
      teamCount: 2,
    });
    rcLaser.introTimer = 0;
    const lp0 = rcLaser.players.find((p) => p.id === 0)!;
    const lp2 = rcLaser.players.find((p) => p.id === 2)!;
    lp0.setPosition(-2.0, 0.52, -3.5);
    lp2.setPosition(0.0, 0.52, -3.5);
    rcLaser.entities.spawnProjectile({
      ownerId: 0,
      x: -1.4,
      y: 0.65,
      z: -3.5,
      vx: 14,
      vz: 0,
      colorHex: 0x00b4d8,
      radius: 0.3,
      lethal: true,
      life: 1.5,
      kind: 'laser',
    });
    for (let i = 0; i < 15; i++) {
      rcLaser.stepFixed(FIXED_PHYSICS_DT, makeInputs({}));
    }
    expect(lp2.alive).toBe(true);
    rcLaser.dispose();
  });
});
