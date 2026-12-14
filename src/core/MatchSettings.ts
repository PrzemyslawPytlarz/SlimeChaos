import {
  CosmeticHatId,
  EyeStyleId,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from './cosmetics';
import { t } from './i18n';
import type { TeamCountMode } from '../match/TeamAssignment';
import {
  ConflictPolicy,
  MAX_PLAYERS,
  PlayerId,
  PlayerSlotConfig,
  RoundPlacement,
  SLIME_COLORS,
} from './types';

export interface MatchSettings {
  players: PlayerSlotConfig[];
  picksPerPlayer: number; // 1..12 (default 2)
  cleanFirstRound: boolean; // default true
  roundTimerSeconds: number; // 10..180 (default 40)
  cardsPerDraft: number; // 2..10 (default 5)
  playerJumps: number; // 1..5 (default 2 = double jump)
  conflictPolicy: ConflictPolicy; // 'BLOCK' | 'REPLACE'
  doubleFinalRoundPoints: boolean; // default true
  teamCountMode: TeamCountMode; // 'auto' | 2 | 3 | 4 (default 'auto')
  fairTeamsOnly: boolean; // default true (require equal team sizes)
  modeRotation: 'vote_pool' | string; // 'vote_pool' or locked mode id
  mapRotation: 'liked_pool' | string; // 'liked_pool' or locked map id
}

export const MIN_PICKS_PER_PLAYER = 1;
export const MAX_PICKS_PER_PLAYER = 12;
export const MIN_ROUND_TIMER = 10;
export const MAX_ROUND_TIMER = 180;
export const MIN_CARDS_PER_DRAFT = 2;
export const MAX_CARDS_PER_DRAFT = 10;
export const MIN_PLAYER_JUMPS = 1;
export const MAX_PLAYER_JUMPS = 5;

const HOST_NICK_STORAGE_KEY = 'ccp_host_nickname';
const HOST_COLOR_STORAGE_KEY = 'ccp_host_color';
const HOST_HAT_STORAGE_KEY = 'ccp_host_hat';
const HOST_EYE_STORAGE_KEY = 'ccp_host_eye';

export function getSavedHostNickname(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(HOST_NICK_STORAGE_KEY);
      if (saved && saved.trim()) return saved.trim().slice(0, 16);
    }
  } catch {
    // Ignore storage errors
  }
  return 'Player 1';
}

export function saveHostNickname(nick: string): void {
  const clean = nick.trim().slice(0, 16);
  if (!clean) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HOST_NICK_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getSavedHostColorIndex(): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(HOST_COLOR_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < SLIME_COLORS.length) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 0;
}

export function saveHostColorIndex(colorIndex: number): void {
  const clean = clampInt(colorIndex, 0, SLIME_COLORS.length - 1);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HOST_COLOR_STORAGE_KEY, String(clean));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getSavedHostHatId(): CosmeticHatId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeCosmeticHatId(window.localStorage.getItem(HOST_HAT_STORAGE_KEY));
    }
  } catch {
    // Ignore storage errors
  }
  return 'none';
}

export function saveHostHatId(hatId: CosmeticHatId): void {
  const clean = sanitizeCosmeticHatId(hatId);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HOST_HAT_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getSavedHostEyeId(): EyeStyleId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeEyeStyleId(window.localStorage.getItem(HOST_EYE_STORAGE_KEY));
    }
  } catch {
    // Ignore storage errors
  }
  return 'classic';
}

export function saveHostEyeId(eyeId: EyeStyleId): void {
  const clean = sanitizeEyeStyleId(eyeId);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HOST_EYE_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Dynamic map footprint multiplier based on active player count:
 * - 1..4 players:  1.0x (15x15m)
 * - 5..8 players:  1.3x (~19.5x19.5m)
 * - 9..11 players: 1.6x (24x24m)
 * - 12..16 players: 1.9x (~28.5x28.5m)
 */
export function getArenaScaleForPlayerCount(activePlayerCount: number): number {
  if (activePlayerCount >= 12) return 1.9;
  if (activePlayerCount > 8) return 1.6;
  if (activePlayerCount > 4) return 1.3;
  return 1.0;
}

export function getArenaSizeLabel(activePlayerCount: number): string {
  if (activePlayerCount >= 12) return t('lobby.mapMega');
  if (activePlayerCount > 8) return t('lobby.mapXl');
  if (activePlayerCount > 4) return t('lobby.mapLarge');
  return t('lobby.mapStandard');
}

export function createDefaultMatchSettings(): MatchSettings {
  const hostColor = getSavedHostColorIndex();
  const used = new Set<number>([hostColor]);
  const pickUnused = (preferred: number): number => {
    if (!used.has(preferred)) {
      used.add(preferred);
      return preferred;
    }
    for (let i = 0; i < SLIME_COLORS.length; i++) {
      if (!used.has(i)) {
        used.add(i);
        return i;
      }
    }
    return preferred % SLIME_COLORS.length;
  };
  const players: PlayerSlotConfig[] = [];
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (i === 0) {
      players.push({
        id: 0,
        name: getSavedHostNickname(),
        input: 'keyboard_p1',
        colorIndex: hostColor,
        hatId: getSavedHostHatId(),
        eyeId: getSavedHostEyeId(),
      });
    } else {
      players.push({
        id: i,
        name: `Player ${i + 1}`,
        input: 'off',
        colorIndex: pickUnused(i),
        hatId: 'none',
        eyeId: 'classic',
      });
    }
  }
  return {
    players,
    picksPerPlayer: 2,
    cleanFirstRound: true,
    roundTimerSeconds: 40,
    cardsPerDraft: 5,
    playerJumps: 2,
    conflictPolicy: 'BLOCK',
    doubleFinalRoundPoints: true,
    teamCountMode: 'auto',
    fairTeamsOnly: true,
    modeRotation: 'vote_pool',
    mapRotation: 'liked_pool',
  };
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeMatchSettings(settings: MatchSettings): MatchSettings {
  const sanitizedPlayers: PlayerSlotConfig[] = [];
  for (let index = 0; index < MAX_PLAYERS; index++) {
    const slot = settings.players[index];
    sanitizedPlayers.push({
      id: index as PlayerId,
      name: ((slot?.name || `Player ${index + 1}`).trim().slice(0, 16)) || `Player ${index + 1}`,
      input: slot?.input ?? 'off',
      colorIndex: clampInt(
        typeof slot?.colorIndex === 'number' ? slot.colorIndex : index,
        0,
        SLIME_COLORS.length - 1
      ),
      hatId: sanitizeCosmeticHatId(slot?.hatId),
      eyeId: sanitizeEyeStyleId(slot?.eyeId),
    });
  }

  return {
    players: sanitizedPlayers,
    picksPerPlayer: clampInt(settings.picksPerPlayer, MIN_PICKS_PER_PLAYER, MAX_PICKS_PER_PLAYER),
    cleanFirstRound: Boolean(settings.cleanFirstRound),
    roundTimerSeconds: clampInt(settings.roundTimerSeconds, MIN_ROUND_TIMER, MAX_ROUND_TIMER),
    cardsPerDraft: clampInt(settings.cardsPerDraft, MIN_CARDS_PER_DRAFT, MAX_CARDS_PER_DRAFT),
    playerJumps: clampInt(
      typeof settings.playerJumps === 'number' ? settings.playerJumps : 2,
      MIN_PLAYER_JUMPS,
      MAX_PLAYER_JUMPS
    ),
    conflictPolicy: settings.conflictPolicy === 'REPLACE' ? 'REPLACE' : 'BLOCK',
    doubleFinalRoundPoints: Boolean(settings.doubleFinalRoundPoints),
    teamCountMode:
      settings.teamCountMode === 2 || settings.teamCountMode === 3 || settings.teamCountMode === 4
        ? settings.teamCountMode
        : 'auto',
    fairTeamsOnly: settings.fairTeamsOnly !== undefined ? Boolean(settings.fairTeamsOnly) : true,
    modeRotation: settings.modeRotation || 'vote_pool',
    mapRotation: settings.mapRotation || 'liked_pool',
  };
}

export function getActivePlayerSlots(settings: MatchSettings): PlayerSlotConfig[] {
  return settings.players.filter((p) => p.input !== 'off');
}

export function getActiveHumanIds(settings: MatchSettings): PlayerId[] {
  return settings.players
    .filter((p) => p.input !== 'off' && p.input !== 'bot')
    .map((p) => p.id);
}

export function getTotalPlannedRounds(settings: MatchSettings): number {
  const activeCount = Math.max(2, getActivePlayerSlots(settings).length);
  return activeCount * settings.picksPerPlayer + (settings.cleanFirstRound ? 1 : 0);
}

const BASE_RANK_POINTS = [3, 2, 1, 0] as const;

export function awardPlacementPoints(
  rankedEntries: Array<{ playerId: PlayerId; rank: number; score: number; survived: boolean }>,
  isFinalRound: boolean,
  doubleFinalRoundPoints: boolean
): RoundPlacement[] {
  const multiplier = isFinalRound && doubleFinalRoundPoints ? 2 : 1;
  return rankedEntries.map((entry) => {
    const idx = Math.max(0, Math.min(BASE_RANK_POINTS.length - 1, entry.rank - 1));
    const basePoints = BASE_RANK_POINTS[idx];
    return {
      playerId: entry.playerId,
      rank: entry.rank,
      pointsAwarded: basePoints * multiplier,
      score: entry.score,
      survived: entry.survived,
    };
  });
}

export type MatchPresetId = 'quick_party' | 'classic_chaos' | 'total_chaos' | 'pure_skill';

export interface MatchPresetRuleValues {
  picksPerPlayer: number;
  cleanFirstRound: boolean;
  roundTimerSeconds: number;
  cardsPerDraft: number;
  playerJumps: number;
  conflictPolicy: ConflictPolicy;
  doubleFinalRoundPoints: boolean;
}

export interface MatchPresetDef {
  id: MatchPresetId;
  accent: string;
  rules: MatchPresetRuleValues;
}

export const MATCH_PRESETS: readonly MatchPresetDef[] = [
  {
    id: 'quick_party',
    accent: '#22C55E',
    rules: {
      picksPerPlayer: 1,
      cleanFirstRound: true,
      roundTimerSeconds: 30,
      cardsPerDraft: 5,
      playerJumps: 2,
      conflictPolicy: 'BLOCK',
      doubleFinalRoundPoints: true,
    },
  },
  {
    id: 'classic_chaos',
    accent: '#00B4D8',
    rules: {
      picksPerPlayer: 2,
      cleanFirstRound: true,
      roundTimerSeconds: 40,
      cardsPerDraft: 5,
      playerJumps: 2,
      conflictPolicy: 'BLOCK',
      doubleFinalRoundPoints: true,
    },
  },
  {
    id: 'total_chaos',
    accent: '#FF4757',
    rules: {
      picksPerPlayer: 4,
      cleanFirstRound: false,
      roundTimerSeconds: 45,
      cardsPerDraft: 8,
      playerJumps: 3,
      conflictPolicy: 'REPLACE',
      doubleFinalRoundPoints: true,
    },
  },
  {
    id: 'pure_skill',
    accent: '#8B5CF6',
    rules: {
      picksPerPlayer: 1,
      cleanFirstRound: true,
      roundTimerSeconds: 50,
      cardsPerDraft: 2,
      playerJumps: 1,
      conflictPolicy: 'BLOCK',
      doubleFinalRoundPoints: false,
    },
  },
] as const;

export function applyMatchPreset(current: MatchSettings, presetId: MatchPresetId): MatchSettings {
  const preset = MATCH_PRESETS.find((p) => p.id === presetId);
  if (!preset) return sanitizeMatchSettings(current);
  return sanitizeMatchSettings({
    ...current,
    ...preset.rules,
  });
}

export function detectActiveMatchPreset(settings: MatchSettings): MatchPresetId | null {
  for (const preset of MATCH_PRESETS) {
    const r = preset.rules;
    if (
      settings.picksPerPlayer === r.picksPerPlayer &&
      settings.cleanFirstRound === r.cleanFirstRound &&
      settings.roundTimerSeconds === r.roundTimerSeconds &&
      settings.cardsPerDraft === r.cardsPerDraft &&
      settings.playerJumps === r.playerJumps &&
      settings.conflictPolicy === r.conflictPolicy &&
      settings.doubleFinalRoundPoints === r.doubleFinalRoundPoints
    ) {
      return preset.id;
    }
  }
  return null;
}
