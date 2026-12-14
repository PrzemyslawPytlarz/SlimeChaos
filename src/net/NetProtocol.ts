import type { SerializedCodexProfile } from '../core/CodexPreferences';
import type { CosmeticHatId, EyeStyleId } from '../core/cosmetics';
import type { MatchSettings } from '../core/MatchSettings';
import type { RoundHudOverlayState } from '../core/RoundContext';
import type {
  ClientKind,
  DraftStage,
  MatchPhase,
  PlayerId,
  PlayerSlotConfig,
  RemotePlayerInfo,
  RoundOutcome,
} from '../core/types';
import type { PlayerFunStatAward } from '../match/MatchStatsTracker';
import type { CharacterHatType, HeldItemType } from '../player/CharacterMesh';
import type { PlayerInputFrame } from '../player/InputProvider';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const PEER_ID_PREFIX = 'slime-chaos-game-fpg9x4-room-';

export function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return out;
}

export function roomCodeToPeerId(code: string): string {
  return `${PEER_ID_PREFIX}${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ===== WORLD SNAPSHOT (Host -> Remote /game PC at 30 Hz) =====

export interface PlayerNetSnapshot {
  id: PlayerId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  alive: boolean;
  grounded: boolean;
  scale: number;
  hat: CharacterHatType;
  held?: HeldItemType;
  tint: number | null;
  teamColor?: number | null;
  opacity: number;
  bubble: boolean;
  bubbleColor: number;
  tag: string | null;
  score: number;
  health: number;
  role: string;
  actionCooldownRatio: number;
}

export interface ArenaNetSnapshot {
  crates: Array<[number, number, number, number, number, number, number]>; // x,y,z,qx,qy,qz,qw
  movingPlatforms: Array<[number, number, number]>; // x,y,z
  lava: [number, boolean]; // y, active
  crumbleStates?: number[]; // 0=solid, 1=cracking, 2=fallen
  colorDrop?: {
    fallenMask: number[]; // 0=solid, 1=fallen
    safeColorIndex: number;
    safeColorHex: number;
    safeColorName: string;
  };
  paintOwners?: number[]; // -1 or 0..3
}

export interface EntitiesNetSnapshot {
  projectiles: Array<{
    id: number;
    kind: 'laser' | 'blast' | 'dodgeball';
    x: number;
    y: number;
    z: number;
    vx?: number;
    vz?: number;
    radius: number;
    colorHex: number;
  }>;
  mines: Array<{
    id: number;
    x: number;
    y: number;
    z: number;
    armed: boolean;
  }>;
  pickups: Array<{
    id: number;
    type: 'coin' | 'dodgeball' | 'crown' | 'crate';
    x: number;
    y: number;
    z: number;
  }>;
  skyHazards: Array<{
    id: number;
    kind: 'meteor' | 'anvil' | 'lightning';
    x: number;
    z: number;
    timer: number;
    duration: number;
    radius: number;
    struck: boolean;
  }>;
  fallingBlocks: Array<{
    id: number;
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    timer: number;
    duration: number;
    landed: boolean;
    colorHex: number;
  }>;
  blackHole: { active: boolean; x: number; z: number };
  portalEdges: boolean;
}

export interface ModeVisualsNetSnapshot {
  ringRadius?: number;
  beamX?: number;
  beamZ?: number;
  beamOvercharged?: boolean;
  beamState?: 'aim' | 'charge' | 'fire';
  beamProgress?: number;
  discoAngle?: number;
  discoSpeed?: number;
  lightState?: 'green' | 'yellow' | 'red';
  hillX?: number;
  hillZ?: number;
  hillRadius?: number;
  hillOwnerId?: PlayerId | null;
}

export interface LobbyPlayerNetSnapshot {
  id: PlayerId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  colorIndex: number;
  hatId?: CosmeticHatId;
  eyeId?: EyeStyleId;
}

export interface LobbyBallNetSnapshot {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface LobbyWorldNetSnapshot {
  tick: number;
  lobbyScale?: number;
  players: LobbyPlayerNetSnapshot[];
  ball?: LobbyBallNetSnapshot;
  goals?: [number, number];
  bouncePulse?: number;
}

export interface WorldNetSnapshot {
  tick: number;
  phase: 'ROUND_INTRO' | 'ROUND_ACTIVE';
  elapsed: number;
  timeRemaining: number;
  players: PlayerNetSnapshot[];
  arena: ArenaNetSnapshot;
  entities: EntitiesNetSnapshot;
  modeVisuals: ModeVisualsNetSnapshot;
  hud?: RoundHudOverlayState;
}

// ===== DISCRETE EVENTS (VFX / SFX / Haptics) =====

export type NetGameEvent =
  | { type: 'shatter'; x: number; y: number; z: number; colorHex: number; scale: number }
  | { type: 'shockwave'; x: number; y: number; z: number; maxRadius: number; colorHex: number }
  | { type: 'squash'; playerId: PlayerId; amount: number }
  | { type: 'impact'; playerId: PlayerId; vx: number; vy: number; vz: number }
  | { type: 'cameraTrauma'; amount: number }
  | { type: 'cameraRoll'; amount: number }
  | {
      type: 'sfx';
      sound:
        | 'jump'
        | 'land'
        | 'bump'
        | 'sumoHit'
        | 'shatter'
        | 'laser'
        | 'explosion'
        | 'coin'
        | 'crown'
        | 'bounce'
        | 'shield'
        | 'blink'
        | 'warning'
        | 'tick'
        | 'tickUrgent'
        | 'victory'
        | 'uiClick'
        | 'cardReveal';
    }
  | { type: 'haptic'; playerId: PlayerId; pattern: 'bump' | 'bomb' | 'eliminated' | 'win' };

// ===== SHARED ROOM / PHASE STATE =====

export interface SerializedDraftState {
  stage: DraftStage;
  eligiblePlayerIds: PlayerId[];
  highlightedLotteryIndex: number;
  winnerPlayerId: PlayerId;
  offeredCards: Array<{
    cardId: string;
    replacesCardIds: string[];
  }>;
  highlightedCardIndex: number;
  lockedCardIndex: number;
  lockedCardName: string;
}

export interface SerializedModeVoteState {
  picksByPlayer: Record<string, string[]>;
  likedModesByPlayer: Record<string, string[]>;
  combinedCounts: Record<string, number>;
}

export interface SerializedRoomState {
  roomCode: string;
  phase: MatchPhase;
  hostScreenOnly: boolean;
  settings: MatchSettings;
  remotePlayers: RemotePlayerInfo[];
  currentRoundIndex: number;
  totalPlannedRounds: number;
  isSuddenDeath: boolean;
  isTeamRound?: boolean;
  currentModeId: string;
  currentMapId: string;
  activeCardIds: string[];
  matchScores: Record<string, number>;
  previousMatchScores: Record<string, number>;
  roundEndElapsed: number;
  lastRoundOutcome: RoundOutcome | null;
  playerAwards?: Record<string, PlayerFunStatAward>;
  unlockedHatsByPlayer?: Record<string, CosmeticHatId[]>;
  modeVote: SerializedModeVoteState | null;
  draft: SerializedDraftState | null;
}

export interface ControllerStatePayload {
  roomCode: string;
  slotId: PlayerId;
  playerName: string;
  colorIndex: number;
  hatId?: CosmeticHatId;
  eyeId?: EyeStyleId;
  unlockedHats?: CosmeticHatId[];
  takenColorIndices: number[];
  nearStation: 'settings' | 'wardrobe' | null;
  phase: MatchPhase;
  hostScreenOnly: boolean;
  roundIndex: number;
  totalPlannedRounds: number;
  modeId: string;
  modeName: string;
  timeRemaining: number;
  alive: boolean;
  score: number;
  totalMatchPoints: number;
  rank: number;
  overheadTag: string | null;
  modeStatusText: string | null;
  actionLabel: string | null;
  actionCooldownRatio: number;
  voteRemaining: number;
  activeTeamCount?: number | null;
  isTeamRound?: boolean;
  likedModeIds: string[];
  myVotePicks: string[];
  combinedVoteCounts: Record<string, number>;
  voteDotsByMode: Record<string, string[]>;
  isMyDraftTurn: boolean;
  draftStage: DraftStage | null;
  draftWinnerName: string;
  draftOffers: Array<{
    cardId: string;
    replacesCardIds: string[];
  }>;
  lockedCardName: string;
  lastRoundOutcome: RoundOutcome | null;
  remotePlayers: RemotePlayerInfo[];
}

// ===== CLIENT -> HOST MESSAGES =====

export type ClientToHostMessage =
  | {
      type: 'C2H_HELLO';
      sessionToken: string;
      name: string;
      colorIndex?: number;
      hatId?: CosmeticHatId;
      eyeId?: EyeStyleId;
      unlockedHats?: CosmeticHatId[];
      kind: ClientKind;
      codexProfile: SerializedCodexProfile;
    }
  | {
      type: 'C2H_INPUT';
      seq: number;
      frame: PlayerInputFrame;
      jumpSeq?: number;
      actionSeq?: number;
    }
  | {
      type: 'C2H_LOBBY_UPDATE';
      name?: string;
      colorIndex?: number;
      hatId?: CosmeticHatId;
      eyeId?: EyeStyleId;
    }
  | {
      type: 'C2H_VOTE_PICK';
      modeId: string;
    }
  | {
      type: 'C2H_VOTE_UNDO';
    }
  | {
      type: 'C2H_DRAFT_PICK';
      cardIndex: number;
    }
  | {
      type: 'C2H_SKIP_TRANSITION';
    }
  | {
      type: 'C2H_PING';
      t: number;
    };

// ===== HOST -> CLIENT MESSAGES =====

export type HostToClientMessage =
  | {
      type: 'H2C_WELCOME';
      roomCode: string;
      assignedSlotId: PlayerId;
      sessionToken: string;
      reconnected: boolean;
      roomState: SerializedRoomState;
    }
  | {
      type: 'H2C_REJECT';
      reason: 'ROOM_FULL' | 'MATCH_IN_PROGRESS' | 'KICKED' | 'HOST_CLOSED';
      message: string;
    }
  | {
      type: 'H2C_ROOM_STATE';
      roomState: SerializedRoomState;
    }
  | {
      type: 'H2C_ROUND_START';
      modeId: string;
      mapId: string;
      arenaScale?: number;
      activeCardIds: string[];
      playerSlots: PlayerSlotConfig[];
      roundDuration: number;
      roundIndex: number;
      totalPlannedRounds: number;
      isSuddenDeath: boolean;
    }
  | {
      type: 'H2C_WORLD_SNAPSHOT';
      snapshot: WorldNetSnapshot;
    }
  | {
      type: 'H2C_LOBBY_SNAPSHOT';
      snapshot: LobbyWorldNetSnapshot;
    }
  | {
      type: 'H2C_EVENTS';
      events: NetGameEvent[];
    }
  | {
      type: 'H2C_CONTROLLER_STATE';
      state: ControllerStatePayload;
    }
  | {
      type: 'H2C_PONG';
      t: number;
    };

// ===== MINIMAL PEER TRANSPORT ABSTRACTIONS (FOR PEERJS + IN-MEMORY TESTS) =====

export interface NetDataChannelLike {
  readonly peer: string;
  readonly open: boolean;
  readonly reliable?: boolean;
  readonly metadata?: unknown;
  readonly dataChannel?: { readonly bufferedAmount?: number };
  send(data: unknown): void;
  close(): void;
  on(event: 'open', cb: () => void): void;
  on(event: 'data', cb: (data: unknown) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: unknown) => void): void;
}

export interface NetPeerLike {
  readonly id: string;
  readonly destroyed: boolean;
  readonly cloudConnected?: boolean;
  connect(
    peerId: string,
    options?: { reliable?: boolean; metadata?: unknown; serialization?: string }
  ): NetDataChannelLike;
  retryCloud?(): void;
  destroy(): void;
  on(event: 'open', cb: (id: string) => void): void;
  on(event: 'connection', cb: (conn: NetDataChannelLike) => void): void;
  on(event: 'error', cb: (err: unknown) => void): void;
  on(event: 'disconnected', cb: () => void): void;
  on(event: 'close', cb: () => void): void;
}

export type PeerFactory = (peerId?: string) => NetPeerLike;

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};
