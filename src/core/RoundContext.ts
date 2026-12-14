import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import type { AudioManager } from './AudioManager';
import type { PlayerId, StandingsEntry, Vec3Like } from './types';

export interface PlayerRuntimeView {
  readonly id: PlayerId;
  readonly name: string;
  readonly colorCss: string;
  readonly colorHex: number;
  readonly isBot: boolean;
  teamId: number | null;
  alive: boolean;
  respawnTimer: number;
  score: number;
  health: number;
  maxHealth: number;
  role: string;
  actionCooldown: number;
  mineCooldown: number;
  shieldTimer: number;
  bubbleShieldActive: boolean;
  movementLocked: boolean;
  standingStillTime: number;
  scaleMultiplier: number;
  isGrounded: boolean;
  holdingItem: string | null;
  getPosition(): Vec3Like;
  getVelocity(): Vec3Like;
  getFacingYaw(): number;
  getSpeedHorizontal(): number;
  setPosition(x: number, y: number, z: number): void;
  setVelocity(x: number, y: number, z: number): void;
  addKnockback(vx: number, vy: number, vz: number, bypassShield?: boolean): void;
  addExternalVelocityTarget(vx: number, vz: number): void;
  triggerSquash(amount?: number): void;
  setHatType(hat: 'none' | 'crown' | 'bomb' | 'ball' | 'boss' | 'zombie'): void;
  setOpacity(alpha: number): void;
  setScaleMultiplier(scale: number): void;
  setBodyTint(hex: number | null): void;
  setOverheadTag(text: string | null): void;
  getOverheadTag(): string | null;
  getMaxAirJumps(): number;
}

export interface GridTileInfo {
  index: number;
  row: number;
  col: number;
  x: number;
  z: number;
  size: number;
  colorIndex: number;
  ownerId: PlayerId | null;
  state: 'solid' | 'cracking' | 'fallen';
  timer: number;
}

export interface ArenaRuntimeView {
  readonly id: string;
  readonly halfExtent: number;
  readonly floorY: number;
  readonly elevatedPoints: Vec3Like[];
  readonly spawnPoints: Vec3Like[];
  readonly gridType: 'none' | 'crumble7' | 'colorDrop6' | 'paint8';
  getGridTiles(): GridTileInfo[];
  getTileAt(x: number, z: number): GridTileInfo | null;
  crumbleTile(tileIndex: number): void;
  paintTile(tileIndex: number, playerId: PlayerId, colorHex: number): void;
  setColorDropSafeColor(colorIndex: number, colorHex: number, colorName: string): void;
  dropNonMatchingColorTiles(safeColorIndex: number): void;
  restoreAllColorTiles(): void;
  setLavaHeight(y: number, active: boolean): void;
  getSafeGroundHeightAt(x: number, z: number): number;
  isOverSolidFloor(x: number, z: number): boolean;
  hitsObstacle(x: number, y: number, z: number, radius: number): boolean;
  resolveObstacleCollision(
    x: number,
    y: number,
    z: number,
    radius: number
  ): { hit: boolean; x: number; z: number; nx: number; nz: number };
}

export interface HazardSnapshot {
  type: 'mine' | 'meteor' | 'anvil' | 'lightning' | 'projectile' | 'blackhole' | 'laser';
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface PickupSnapshot {
  type: 'coin' | 'dodgeball' | 'crown' | 'crate';
  x: number;
  y: number;
  z: number;
  id: number;
}

export interface ArenaEntitiesView {
  spawnProjectile(opts: {
    ownerId: PlayerId;
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    colorHex: number;
    radius: number;
    lethal: boolean;
    damage?: number;
    life: number;
    bounces?: number;
    obstacleMode?: 'bounce' | 'destroy';
    kind: 'laser' | 'blast' | 'dodgeball';
  }): void;
  spawnMine(x: number, y: number, z: number, ownerId: PlayerId | null, armDelay?: number): void;
  spawnShockwave(x: number, y: number, z: number, radius: number, colorHex: number): void;
  spawnMeteor(targetX: number, targetZ: number, fallDelay?: number): void;
  spawnAnvil(targetX: number, targetZ: number, fallDelay?: number): void;
  spawnLightning(targetX: number, targetZ: number, strikeDelay?: number): void;
  spawnCoin(x: number, y: number, z: number, vx?: number, vy?: number, vz?: number): void;
  spawnMysteryCrate(x: number, y: number, z: number): void;
  spawnDodgeballPickup(x: number, y: number, z: number): void;
  spawnCrownPickup(x: number, y: number, z: number): void;
  spawnFallingBlock(x: number, z: number, width: number, height: number, depth: number, colorHex: number): void;
  spawnShatterGibs(x: number, y: number, z: number, colorHex: number, scale?: number): void;
  setBlackHole(active: boolean, x?: number, z?: number): void;
  setPortalEdgesVisible(visible: boolean, halfExtent: number): void;
  getHazardSnapshots(): HazardSnapshot[];
  getPickupSnapshots(): PickupSnapshot[];
  consumeNearestPickup(type: 'coin' | 'dodgeball' | 'crown' | 'crate', x: number, y: number, z: number, radius: number): boolean;
  countPickups(type: 'coin' | 'dodgeball' | 'crown' | 'crate'): number;
}

export interface KillFeedEntry {
  id: number;
  killerName?: string;
  killerColor?: string;
  victimName: string;
  victimColor: string;
}

export interface RoundHudOverlayState {
  bannerText: string | null;
  bannerColor: string;
  modeStatusText: string | null;
  modeProgress?: { ratio: number; color: string; urgent?: boolean } | null;
  showStandings: boolean;
  standings: StandingsEntry[];
  actionLabel: string | null;
  actionCooldownRatio: number; // 0 = ready, 1 = full cooldown
  killFeed?: KillFeedEntry[];
  isTeamRound?: boolean;
}

export interface RoundContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly scene: THREE.Scene;
  readonly arena: ArenaRuntimeView;
  readonly entities: ArenaEntitiesView;
  readonly audio: AudioManager;
  readonly players: PlayerRuntimeView[];
  readonly activeCardIds: readonly string[];
  readonly roundDuration: number;
  readonly isTeamRound: boolean;
  readonly teamCount: number;
  elapsed: number;
  timeRemaining: number;
  timeScale: number;
  modeData: Record<string, unknown>;
  hud: RoundHudOverlayState;
  addCameraTrauma(amount: number): void;
  setCameraRollWobble(amount: number): void;
  eliminatePlayer(playerId: PlayerId, killerId?: PlayerId | null, cause?: string): void;
  respawnPlayer(playerId: PlayerId): void;
  getPlayer(playerId: PlayerId): PlayerRuntimeView | undefined;
  getAlivePlayers(): PlayerRuntimeView[];
  areTeammates(aId: PlayerId, bId: PlayerId): boolean;
  getTeamColorHex(teamId: number): number;
  getTeamColorCss(teamId: number): string;
  getTeamName(teamId: number): string;
  hasCard(cardId: string): boolean;
  setBanner(text: string | null, color?: string): void;
  setModeStatus(text: string | null): void;
  broadcastExplosion(x: number, y: number, z: number, radius: number, force: number, lethal: boolean, sourcePlayerId?: PlayerId | null): void;
}
