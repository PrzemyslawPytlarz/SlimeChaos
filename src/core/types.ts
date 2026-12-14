export const MAX_PLAYERS = 16;
import type { CosmeticHatId, EyeStyleId } from './cosmetics';

export type PlayerId = number;

export type InputSlotType =
  | 'keyboard_p1'
  | 'keyboard_p2'
  | 'gamepad_0'
  | 'gamepad_1'
  | 'gamepad_2'
  | 'gamepad_3'
  | 'remote'
  | 'bot'
  | 'off';

export type ClientKind = 'game' | 'controller';

export interface RemotePlayerInfo {
  slotId: PlayerId;
  peerId: string;
  sessionToken: string;
  kind: ClientKind;
  name: string;
  connected: boolean;
  pingMs: number;
}

export interface PlayerPalette {
  id: PlayerId;
  label: string;
  css: string;
  cssDark: string;
  cssLight: string;
  hex: number;
  accentHex: number;
}

export interface SlimeColorDef {
  index: number;
  name: string;
  css: string;
  cssDark: string;
  cssLight: string;
  hex: number;
  accentHex: number;
}

export const SLIME_COLORS: readonly SlimeColorDef[] = [
  {
    index: 0,
    name: 'Coral',
    css: '#FF4757',
    cssDark: '#C82333',
    cssLight: '#FF8590',
    hex: 0xff4757,
    accentHex: 0xff9aa3,
  },
  {
    index: 1,
    name: 'Cyan',
    css: '#00B4D8',
    cssDark: '#007EA7',
    cssLight: '#6EE7FF',
    hex: 0x00b4d8,
    accentHex: 0x90e0ef,
  },
  {
    index: 2,
    name: 'Gold',
    css: '#FFB703',
    cssDark: '#D98A00',
    cssLight: '#FFE066',
    hex: 0xffb703,
    accentHex: 0xffe66d,
  },
  {
    index: 3,
    name: 'Purple',
    css: '#9B51E0',
    cssDark: '#6C2BB9',
    cssLight: '#D0A2FF',
    hex: 0x9b51e0,
    accentHex: 0xd5a6ff,
  },
  {
    index: 4,
    name: 'Mint',
    css: '#2ED573',
    cssDark: '#1A9A4E',
    cssLight: '#7CF2AC',
    hex: 0x2ed573,
    accentHex: 0x8ef5b8,
  },
  {
    index: 5,
    name: 'Pink',
    css: '#FF2E93',
    cssDark: '#BA0E63',
    cssLight: '#FF85C0',
    hex: 0xff2e93,
    accentHex: 0xff99cc,
  },
  {
    index: 6,
    name: 'Orange',
    css: '#FF7F2A',
    cssDark: '#C94E00',
    cssLight: '#FFB680',
    hex: 0xff7f2a,
    accentHex: 0xffbe8f,
  },
  {
    index: 7,
    name: 'Cobalt',
    css: '#3B82F6',
    cssDark: '#1D4ED8',
    cssLight: '#93C5FD',
    hex: 0x3b82f6,
    accentHex: 0x93c5fd,
  },
  {
    index: 8,
    name: 'Lime',
    css: '#84CC16',
    cssDark: '#4D7C0F',
    cssLight: '#BEF264',
    hex: 0x84cc16,
    accentHex: 0xd9f99d,
  },
  {
    index: 9,
    name: 'Teal',
    css: '#14B8A6',
    cssDark: '#0F766E',
    cssLight: '#5EEAD4',
    hex: 0x14b8a6,
    accentHex: 0x99f6e4,
  },
  {
    index: 10,
    name: 'Crimson',
    css: '#DC2626',
    cssDark: '#991B1B',
    cssLight: '#F87171',
    hex: 0xdc2626,
    accentHex: 0xfca5a5,
  },
  {
    index: 11,
    name: 'Lavender',
    css: '#C084FC',
    cssDark: '#7E22CE',
    cssLight: '#E9D5FF',
    hex: 0xc084fc,
    accentHex: 0xe9d5ff,
  },
  {
    index: 12,
    name: 'Lemon',
    css: '#EAB308',
    cssDark: '#A16207',
    cssLight: '#FEF08A',
    hex: 0xeab308,
    accentHex: 0xfef08a,
  },
  {
    index: 13,
    name: 'Indigo',
    css: '#6366F1',
    cssDark: '#3730A3',
    cssLight: '#A5B4FC',
    hex: 0x6366f1,
    accentHex: 0xc7d2fe,
  },
  {
    index: 14,
    name: 'Rose',
    css: '#F43F5E',
    cssDark: '#BE123C',
    cssLight: '#FDA4AF',
    hex: 0xf43f5e,
    accentHex: 0xfecdd3,
  },
  {
    index: 15,
    name: 'Sky',
    css: '#0EA5E9',
    cssDark: '#0369A1',
    cssLight: '#7DD3FC',
    hex: 0x0ea5e9,
    accentHex: 0xbae6fd,
  },
] as const;

export const PLAYER_PALETTES: readonly PlayerPalette[] = SLIME_COLORS.map((c, idx) => ({
  id: idx as PlayerId,
  label: `P${idx + 1}`,
  css: c.css,
  cssDark: c.cssDark,
  cssLight: c.cssLight,
  hex: c.hex,
  accentHex: c.accentHex,
}));

export function getSlimeColor(colorIndex: number | undefined, fallbackId: PlayerId = 0): SlimeColorDef {
  const safeFallback = ((fallbackId % SLIME_COLORS.length) + SLIME_COLORS.length) % SLIME_COLORS.length;
  const idx =
    typeof colorIndex === 'number' && Number.isFinite(colorIndex)
      ? Math.max(0, Math.min(SLIME_COLORS.length - 1, Math.floor(colorIndex)))
      : safeFallback;
  return SLIME_COLORS[idx] ?? SLIME_COLORS[0];
}

export function getSlotPalette(
  slot: { id: PlayerId; colorIndex?: number } | undefined,
  fallbackId: PlayerId = 0
): PlayerPalette {
  const id = slot?.id ?? fallbackId;
  const col = getSlimeColor(slot?.colorIndex, id);
  return {
    id,
    label: `P${id + 1}`,
    css: col.css,
    cssDark: col.cssDark,
    cssLight: col.cssLight,
    hex: col.hex,
    accentHex: col.accentHex,
  };
}

export interface PlayerSlotConfig {
  id: PlayerId;
  name: string;
  input: InputSlotType;
  colorIndex?: number;
  hatId?: CosmeticHatId;
  eyeId?: EyeStyleId;
}

export type ChaosCategory =
  | 'PHYSICS'
  | 'MOVEMENT'
  | 'SIZE'
  | 'COMBAT'
  | 'HAZARD'
  | 'RULE'
  | 'CHAOS'
  | 'VISUAL';

export const UNIFIED_CARD_AND_MODE_COLOR = '#2B3A67';

export const CHAOS_CATEGORY_COLORS: Record<ChaosCategory, { bg: string; border: string; text: string }> = {
  PHYSICS: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  MOVEMENT: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  SIZE: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  COMBAT: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  HAZARD: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  RULE: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  CHAOS: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
  VISUAL: { bg: UNIFIED_CARD_AND_MODE_COLOR, border: '#171A2B', text: '#FFFFFF' },
};

export type ConflictTag =
  | '#rule_move'
  | '#gravity'
  | '#speed'
  | '#size'
  | '#wind'
  | '#vortex'
  | '#time'
  | '#jump'
  | '#cooldown'
  | '#magnet'
  | '#stealth';

export type ConflictPolicy = 'BLOCK' | 'REPLACE';

export type GridModeType = 'none' | 'crumble7' | 'colorDrop6' | 'paint8';

export interface ActionSpec {
  label: string;
  cooldown: number;
  description: string;
  roleOnly?: string;
}

export interface StandingsEntry {
  playerId: PlayerId;
  name: string;
  color: string;
  score: number;
  maxScore: number;
  displayValue: string;
  alive: boolean;
  subtitle?: string;
}

export interface RoundPlacement {
  playerId: PlayerId;
  rank: number;
  pointsAwarded: number;
  score: number;
  survived: boolean;
}

export interface RoundOutcome {
  winnerIds: PlayerId[];
  placements: RoundPlacement[];
  reason: string;
  isSuddenDeath: boolean;
}

export type MatchPhase =
  | 'MAIN_MENU'
  | 'CODEX'
  | 'LOBBY'
  | 'MODE_VOTE'
  | 'ROUND_INTRO'
  | 'ROUND_ACTIVE'
  | 'ROUND_END'
  | 'CHAOS_DRAFT'
  | 'MATCH_SUMMARY';

export type DraftStage =
  | 'LOTTERY_PAUSE'
  | 'LOTTERY_SPIN'
  | 'LOTTERY_REVEAL'
  | 'PICKING'
  | 'CARD_LOCKED';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ArenaThemePalette {
  skyTop: number;
  skyBottom: number;
  fogColor: number;
  platformMain: number;
  platformTrim: number;
  platformAccent: number;
  ambientHex: number;
  sunHex: number;
}
