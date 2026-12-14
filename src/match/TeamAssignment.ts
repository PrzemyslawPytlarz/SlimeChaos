import { t, TranslationKey } from '../core/i18n';
import { PlayerId } from '../core/types';

export type TeamCountMode = 'auto' | 2 | 3 | 4;

export interface TeamPalette {
  id: number;
  hex: number;
  css: string;
  cssDark: string;
  nameKey: TranslationKey;
}

export const TEAM_PALETTES: readonly TeamPalette[] = [
  { id: 0, hex: 0x00b4d8, css: '#00B4D8', cssDark: '#0077B6', nameKey: 'team.blue' },
  { id: 1, hex: 0xff4757, css: '#FF4757', cssDark: '#C81D2E', nameKey: 'team.red' },
  { id: 2, hex: 0x22c55e, css: '#22C55E', cssDark: '#15803D', nameKey: 'team.green' },
  { id: 3, hex: 0xffb703, css: '#FFB703', cssDark: '#C77D00', nameKey: 'team.gold' },
] as const;

export function getTeamPalette(teamId: number): TeamPalette {
  const idx = ((Math.floor(teamId) % TEAM_PALETTES.length) + TEAM_PALETTES.length) % TEAM_PALETTES.length;
  return TEAM_PALETTES[idx];
}

export function getTeamDisplayName(teamId: number): string {
  return t(getTeamPalette(teamId).nameKey);
}

const AUTO_TEAM_COUNT_MAP: Readonly<Record<number, 2 | 3 | 4>> = {
  2: 2,
  4: 2,
  6: 3,
  8: 2,
  9: 3,
  10: 2,
  12: 4,
  14: 2,
  15: 3,
  16: 4,
};

/**
 * Resolves the active team count (2, 3, or 4) for `playerCount` players under the host's
 * `teamCountMode` and `fairTeamsOnly` settings.
 * Returns `null` when team variants cannot be formed (e.g. uneven player count while `fairTeamsOnly` is ON,
 * or fewer players than teams).
 */
export function resolveLobbyTeamCount(
  playerCount: number,
  teamCountMode: TeamCountMode,
  fairTeamsOnly: boolean
): number | null {
  if (!Number.isFinite(playerCount) || playerCount < 2) return null;
  const n = Math.floor(playerCount);

  if (teamCountMode === 'auto') {
    const mapped = AUTO_TEAM_COUNT_MAP[n];
    if (mapped !== undefined) {
      if (n >= mapped && (!fairTeamsOnly || n % mapped === 0)) {
        return mapped;
      }
    }
    if (fairTeamsOnly) {
      // For standard 2..16 player counts, strictly follow AUTO_TEAM_COUNT_MAP
      // (so 3, 5, 7, 11, 13 return null when fairTeamsOnly is ON).
      if (n > 16) {
        if (n % 2 === 0) return 2;
        if (n % 3 === 0) return 3;
        if (n % 4 === 0) return 4;
      }
      return null;
    }
    return 2;
  }

  const k = teamCountMode;
  if (n < k) return null;
  if (fairTeamsOnly && n % k !== 0) return null;
  return k;
}

/**
 * Assigns active players to `teamCount` balanced teams based on their current match scores:
 * - Players are sorted descending by match score (1st place, 2nd place, 3rd place...).
 * - Players tied on the exact same score are randomly shuffled so teams stay fresh across tied rounds.
 * - Sorted players are dealt cyclically 1, 2, ..., K, 1, 2, ..., K (`rankIndex % teamCount`),
 *   keeping #1 and #2 strictly on opposite teams!
 */
export function assignBalancedTeamsByScore(
  playerIds: readonly PlayerId[],
  matchScores: ReadonlyMap<PlayerId, number> | Record<string, number>,
  teamCount: number,
  rng: () => number = Math.random
): Map<PlayerId, number> {
  const result = new Map<PlayerId, number>();
  const k = Math.max(2, Math.min(4, Math.floor(teamCount)));
  if (playerIds.length === 0) return result;

  const getScore = (id: PlayerId): number => {
    if (matchScores instanceof Map) {
      return matchScores.get(id) ?? 0;
    }
    return (matchScores as Record<string, number>)[String(id)] ?? 0;
  };

  // Pre-assign random tie-breakers so ties are shuffled cleanly without breaking deterministic sort
  const ranked = playerIds.map((id) => ({
    id,
    score: getScore(id),
    tieBreaker: rng(),
  }));

  ranked.sort((a, b) => b.score - a.score || a.tieBreaker - b.tieBreaker);

  ranked.forEach((entry, idx) => {
    result.set(entry.id, idx % k);
  });

  return result;
}

export const TEAM_VOTE_SUFFIX = ':team';

export function encodeModeVote(modeId: string, isTeam: boolean): string {
  const base = modeId.endsWith(TEAM_VOTE_SUFFIX)
    ? modeId.slice(0, -TEAM_VOTE_SUFFIX.length)
    : modeId;
  return isTeam ? `${base}${TEAM_VOTE_SUFFIX}` : base;
}

export function decodeModeVote(entry: string): { modeId: string; isTeam: boolean } {
  if (entry.endsWith(TEAM_VOTE_SUFFIX)) {
    return {
      modeId: entry.slice(0, -TEAM_VOTE_SUFFIX.length),
      isTeam: true,
    };
  }
  return { modeId: entry, isTeam: false };
}
