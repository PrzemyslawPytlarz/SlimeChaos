import { CodexPreferences } from '../core/CodexPreferences';
import { PlayerId } from '../core/types';
import { decodeModeVote, encodeModeVote } from './TeamAssignment';

export const VOTES_PER_PLAYER = 3;

export interface VoteEntry {
  playerId: PlayerId;
  modeId: string;
}

function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Move-or-Die style Pre-Match Mode Vote pool:
 * - Each active player (and AI bot) submits 3 modes from their liked Codex modes
 *   (duplicates allowed both within one player's 3 picks and across players).
 * - Pool is shuffled once voting finishes.
 * - Each round draws and removes 1 mode from the remaining pool (preserving any
 *   duplicate copies for subsequent rounds).
 */
export class ModeVotePool {
  private submissions: Map<PlayerId, string[]> = new Map();
  private allSubmittedModes: string[] = [];
  private remainingPool: string[] = [];
  private finalized = false;

  public reset(activePlayerIds: readonly PlayerId[]): void {
    this.submissions.clear();
    for (const pid of activePlayerIds) {
      this.submissions.set(pid, []);
    }
    this.allSubmittedModes = [];
    this.remainingPool = [];
    this.finalized = false;
  }

  public getPlayerPicks(playerId: PlayerId): readonly string[] {
    return this.submissions.get(playerId) ?? [];
  }

  public isPlayerDone(playerId: PlayerId): boolean {
    return (this.submissions.get(playerId)?.length ?? 0) >= VOTES_PER_PLAYER;
  }

  public areAllPlayersDone(activePlayerIds: readonly PlayerId[]): boolean {
    return activePlayerIds.every((pid) => this.isPlayerDone(pid));
  }

  /**
   * Submits a single mode pick for `playerId` (either FFA `modeId` or Team `modeId:team`).
   * Strictly enforces `codex` liked pool and team eligibility. Duplicates are allowed!
   */
  public submitPick(
    playerId: PlayerId,
    rawVoteEntry: string,
    codex: CodexPreferences,
    allModeIds: readonly string[],
    teamEligibleModeIds?: readonly string[]
  ): boolean {
    if (this.finalized) return false;
    const list = this.submissions.get(playerId);
    if (!list || list.length >= VOTES_PER_PLAYER) return false;
    const { modeId, isTeam } = decodeModeVote(rawVoteEntry);
    if (!allModeIds.includes(modeId)) return false;
    if (isTeam && (!teamEligibleModeIds || !teamEligibleModeIds.includes(modeId))) {
      return false;
    }

    // Enforce strict personal Codex liked pool (unless player cleared every single mode)
    const liked = codex.getLikedIds(playerId, 'modes', allModeIds);
    if (liked.length > 0 && !liked.includes(modeId)) {
      return false;
    }

    list.push(encodeModeVote(modeId, isTeam));
    return true;
  }

  public undoLastPick(playerId: PlayerId): boolean {
    if (this.finalized) return false;
    const list = this.submissions.get(playerId);
    if (!list || list.length === 0) return false;
    list.pop();
    return true;
  }

  /**
   * Fills any remaining picks for an AI bot strictly from its liked Codex modes
   * (allowing duplicates naturally).
   */
  public autoSubmitForBot(
    botId: PlayerId,
    codex: CodexPreferences,
    allModeIds: readonly string[],
    rng: () => number = Math.random,
    teamEligibleModeIds?: readonly string[]
  ): string[] {
    const liked = codex.getLikedIds(botId, 'modes', allModeIds);
    const pool = liked.length > 0 ? liked : [...allModeIds];
    const teamSet = new Set(teamEligibleModeIds ?? []);
    const added: string[] = [];
    while (!this.isPlayerDone(botId)) {
      const chosenBase = pool[Math.floor(rng() * pool.length)];
      const pickTeam = teamSet.has(chosenBase) && rng() < 0.35;
      const entry = encodeModeVote(chosenBase, pickTeam);
      this.submitPick(botId, entry, codex, allModeIds, teamEligibleModeIds);
      added.push(entry);
    }
    return added;
  }

  public getCombinedPoolCounts(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const picks of this.submissions.values()) {
      for (const m of picks) {
        counts.set(m, (counts.get(m) ?? 0) + 1);
      }
    }
    return counts;
  }

  public finalizeAndShuffle(rng: () => number = Math.random): readonly string[] {
    const combined: string[] = [];
    for (const picks of this.submissions.values()) {
      combined.push(...picks);
    }
    this.allSubmittedModes = [...combined];
    this.remainingPool = shuffle(combined, rng);
    this.finalized = true;
    return [...this.remainingPool];
  }

  public getRemainingPool(): readonly string[] {
    return [...this.remainingPool];
  }

  /**
   * Draws and removes 1 mode from the remaining pool without replacement.
   * Duplicate copies put in by players remain available for later draws.
   * If a very long match or Sudden Death exhausts the pool, cleanly refills from
   * the submitted votes.
   */
  public drawNextMode(rng: () => number = Math.random): string | null {
    if (!this.finalized) {
      this.finalizeAndShuffle(rng);
    }
    if (this.remainingPool.length === 0) {
      if (this.allSubmittedModes.length === 0) return null;
      this.remainingPool = shuffle(this.allSubmittedModes, rng);
    }
    return this.remainingPool.shift() ?? null;
  }
}
