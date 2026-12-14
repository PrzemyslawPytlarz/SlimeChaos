import { t } from '../core/i18n';
import { PlayerId } from '../core/types';

export type FunStatKey =
  | 'firstOuts'
  | 'voidFalls'
  | 'jumps'
  | 'airTime'
  | 'bumps'
  | 'eliminations'
  | 'actions'
  | 'stillTime'
  | 'distance'
  | 'deaths';

export interface PlayerMatchStats {
  eliminations: number;
  deaths: number;
  firstOuts: number;
  jumps: number;
  actions: number;
  airTime: number;
  distance: number;
  stillTime: number;
  bumps: number;
  voidFalls: number;
}

export interface PlayerFunStatAward {
  statKey: FunStatKey;
  value: number;
}

function createEmptyStats(): PlayerMatchStats {
  return {
    eliminations: 0,
    deaths: 0,
    firstOuts: 0,
    jumps: 0,
    actions: 0,
    airTime: 0,
    distance: 0,
    stillTime: 0,
    bumps: 0,
    voidFalls: 0,
  };
}

interface StatCategoryDef {
  key: FunStatKey;
  /** Higher weight = funnier / more memorable when tied or picking among stats a player leads */
  humorWeight: number;
  minThreshold: number;
}

const FUN_STAT_CATEGORIES: readonly StatCategoryDef[] = [
  { key: 'firstOuts', humorWeight: 1.55, minThreshold: 1 },
  { key: 'voidFalls', humorWeight: 1.48, minThreshold: 1 },
  { key: 'eliminations', humorWeight: 1.42, minThreshold: 1 },
  { key: 'bumps', humorWeight: 1.36, minThreshold: 2 },
  { key: 'airTime', humorWeight: 1.32, minThreshold: 1.5 },
  { key: 'jumps', humorWeight: 1.28, minThreshold: 3 },
  { key: 'stillTime', humorWeight: 1.24, minThreshold: 2.0 },
  { key: 'actions', humorWeight: 1.2, minThreshold: 2 },
  { key: 'deaths', humorWeight: 1.15, minThreshold: 1 },
  { key: 'distance', humorWeight: 1.0, minThreshold: 1 },
];

/**
 * Tracks playful full-match player statistics across all rounds and selects
 * ONE funniest stat per player (where they led / stood out) for the Match Summary screen.
 */
export class MatchStatsTracker {
  private readonly statsByPlayer: Map<PlayerId, PlayerMatchStats> = new Map();
  private roundFirstOutRecorded = false;

  public reset(playerIds: readonly PlayerId[] = []): void {
    this.statsByPlayer.clear();
    this.roundFirstOutRecorded = false;
    for (const id of playerIds) {
      this.statsByPlayer.set(id, createEmptyStats());
    }
  }

  public startRound(): void {
    this.roundFirstOutRecorded = false;
  }

  private ensure(playerId: PlayerId): PlayerMatchStats {
    let entry = this.statsByPlayer.get(playerId);
    if (!entry) {
      entry = createEmptyStats();
      this.statsByPlayer.set(playerId, entry);
    }
    return entry;
  }

  public getStats(playerId: PlayerId): PlayerMatchStats {
    return { ...this.ensure(playerId) };
  }

  public recordJump(playerId: PlayerId): void {
    this.ensure(playerId).jumps += 1;
  }

  public recordAction(playerId: PlayerId): void {
    this.ensure(playerId).actions += 1;
  }

  public recordBump(playerA: PlayerId, playerB: PlayerId): void {
    this.ensure(playerA).bumps += 1;
    this.ensure(playerB).bumps += 1;
  }

  public recordMotionTick(
    playerId: PlayerId,
    dt: number,
    horizontalSpeed: number,
    grounded: boolean
  ): void {
    if (dt <= 0) return;
    const s = this.ensure(playerId);
    if (!grounded) {
      s.airTime += dt;
    }
    if (horizontalSpeed > 0.35) {
      s.distance += horizontalSpeed * dt;
    } else if (grounded) {
      s.stillTime += dt;
    }
  }

  public recordElimination(
    victimId: PlayerId,
    killerId: PlayerId | null,
    isVoidFall: boolean
  ): void {
    const victim = this.ensure(victimId);
    victim.deaths += 1;
    if (isVoidFall) {
      victim.voidFalls += 1;
    }
    if (!this.roundFirstOutRecorded) {
      this.roundFirstOutRecorded = true;
      victim.firstOuts += 1;
    }
    if (killerId !== null && killerId !== victimId) {
      this.ensure(killerId).eliminations += 1;
    }
  }

  /**
   * Assigns each active player ONE distinct funniest stat where they achieved the highest
   * value (or stood out most). Purely for laughs at the end of the match — no bonus points.
   */
  public computeFunniestPlayerAwards(
    playerIds: readonly PlayerId[]
  ): Record<string, PlayerFunStatAward> {
    const result: Record<string, PlayerFunStatAward> = {};
    if (playerIds.length === 0) return result;

    // Precompute max value per category across active players
    const maxByCat = new Map<FunStatKey, number>();
    const sumByCat = new Map<FunStatKey, number>();
    for (const cat of FUN_STAT_CATEGORIES) {
      let maxVal = 0;
      let sumVal = 0;
      for (const pid of playerIds) {
        const val = this.ensure(pid)[cat.key];
        if (val > maxVal) maxVal = val;
        sumVal += val;
      }
      maxByCat.set(cat.key, maxVal);
      sumByCat.set(cat.key, sumVal);
    }

    // Build scored candidate pairs (player, category) where the player leads or shines
    interface Candidate {
      pid: PlayerId;
      cat: StatCategoryDef;
      value: number;
      isLeader: boolean;
      score: number;
    }
    const candidates: Candidate[] = [];
    for (const pid of playerIds) {
      const stats = this.ensure(pid);
      for (const cat of FUN_STAT_CATEGORIES) {
        const val = stats[cat.key];
        const maxVal = maxByCat.get(cat.key) ?? 0;
        if (val < cat.minThreshold || maxVal <= 0) continue;
        const avgVal = (sumByCat.get(cat.key) ?? 0) / Math.max(1, playerIds.length);
        const isLeader = val >= maxVal - 1e-4;
        const dominance = avgVal > 0 ? val / avgVal : 1;
        // Strongly prioritize categories where this player actually holds the #1 record!
        const leaderBonus = isLeader ? 10 : val / maxVal;
        const score = leaderBonus * cat.humorWeight + Math.min(3, dominance) * 0.65;
        candidates.push({ pid, cat, value: val, isLeader, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    const assignedPlayers = new Set<PlayerId>();
    const usedCategories = new Set<FunStatKey>();

    // Pass 1: Assign unique categories where the player is #1 leader
    for (const c of candidates) {
      if (!c.isLeader) continue;
      if (assignedPlayers.has(c.pid) || usedCategories.has(c.cat.key)) continue;
      assignedPlayers.add(c.pid);
      usedCategories.add(c.cat.key);
      result[String(c.pid)] = { statKey: c.cat.key, value: roundStatValue(c.cat.key, c.value) };
    }

    // Pass 2: Assign remaining players a unique non-zero category they performed strongly in
    for (const c of candidates) {
      if (assignedPlayers.has(c.pid) || usedCategories.has(c.cat.key)) continue;
      assignedPlayers.add(c.pid);
      usedCategories.add(c.cat.key);
      result[String(c.pid)] = { statKey: c.cat.key, value: roundStatValue(c.cat.key, c.value) };
    }

    // Pass 3: Fallback (e.g. >10 players or ultra-short match) — pick player's highest-scoring non-zero stat
    for (const pid of playerIds) {
      if (assignedPlayers.has(pid)) continue;
      const stats = this.ensure(pid);
      let best: { key: FunStatKey; value: number } = { key: 'distance', value: Math.round(stats.distance) };
      for (const cat of FUN_STAT_CATEGORIES) {
        const val = stats[cat.key];
        if (val > 0) {
          best = { key: cat.key, value: roundStatValue(cat.key, val) };
          break;
        }
      }
      assignedPlayers.add(pid);
      result[String(pid)] = { statKey: best.key, value: best.value };
    }

    return result;
  }
}

function roundStatValue(key: FunStatKey, value: number): number {
  if (key === 'airTime' || key === 'stillTime') {
    return Math.round(value * 10) / 10;
  }
  return Math.round(value);
}

export function formatFunStatAward(award: PlayerFunStatAward): { title: string; detail: string } {
  const title = t(`stats.${award.statKey}.title`);
  const valueStr =
    award.statKey === 'airTime' || award.statKey === 'stillTime'
      ? award.value.toFixed(1)
      : String(Math.round(award.value));
  const detail = t(`stats.${award.statKey}.value`, { n: valueStr });
  return { title, detail };
}
