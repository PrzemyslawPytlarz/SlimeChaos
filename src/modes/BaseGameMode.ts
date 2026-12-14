import { PlayerRuntimeView, RoundContext } from '../core/RoundContext';
import { ActionSpec, GridModeType, PlayerId, StandingsEntry } from '../core/types';
import type { PlayerInputFrame } from '../player/InputProvider';

export interface ModeMetadata {
  id: string;
  name: string;
  description: string;
  rulesSummary: string;
  actionSpec: ActionSpec | null;
  showStandings: boolean;
  gridType: GridModeType;
  allowRespawn: boolean;
  isSumoMode?: boolean;
  supportsTeamVariant?: boolean;
  accentColor: string;
  create: () => BaseGameMode;
}

export function modeSupportsTeams(meta: ModeMetadata): boolean {
  return meta.supportsTeamVariant !== false;
}

export interface ModeEndCheck {
  ended: boolean;
  reason: string;
  /** Optional explicit winner IDs (for asymmetric modes like Boss Raid / Laser Commander) */
  explicitWinnerIds?: PlayerId[];
}

export abstract class BaseGameMode {
  public abstract readonly meta: ModeMetadata;
  protected eliminationOrder: PlayerId[] = [];

  public onStart(_ctx: RoundContext): void {
    this.eliminationOrder = [];
  }

  public abstract onFixedUpdate(
    ctx: RoundContext,
    dt: number,
    inputs: Map<PlayerId, PlayerInputFrame>
  ): void;

  /**
   * Called ONLY when the mode declares an actionSpec and the player pressed Action.
   * Returns true if the action fired (so cooldown should be applied).
   */
  public onPlayerAction(_ctx: RoundContext, _player: PlayerRuntimeView): boolean {
    return false;
  }

  public onPlayerCollision(
    _ctx: RoundContext,
    _a: PlayerRuntimeView,
    _b: PlayerRuntimeView
  ): void {
    // Optional per-mode contact behavior
  }

  public onPlayerEliminated(_ctx: RoundContext, victim: PlayerRuntimeView, _killerId?: PlayerId | null): void {
    if (!this.eliminationOrder.includes(victim.id)) {
      this.eliminationOrder.push(victim.id);
    }
  }

  protected buildTeamStandings(
    ctx: RoundContext,
    formatValue: (sum: number) => string,
    minMaxScore = 1,
    scoreSelector: (p: PlayerRuntimeView) => number = (p) => p.score
  ): StandingsEntry[] {
    const byTeam = new Map<number, { members: PlayerRuntimeView[]; sum: number; alive: boolean }>();
    for (const p of ctx.players) {
      if (p.teamId === null) continue;
      let entry = byTeam.get(p.teamId);
      if (!entry) {
        entry = { members: [], sum: 0, alive: false };
        byTeam.set(p.teamId, entry);
      }
      entry.members.push(p);
      entry.sum += scoreSelector(p);
      if (p.alive) entry.alive = true;
    }
    const teams = [...byTeam.entries()].sort(
      (a, b) => b[1].sum - a[1].sum || Number(b[1].alive) - Number(a[1].alive)
    );
    const maxScore = Math.max(minMaxScore, ...teams.map(([, d]) => d.sum));
    return teams.map(([teamId, data]) => ({
      playerId: teamId,
      name: ctx.getTeamName(teamId),
      color: ctx.getTeamColorCss(teamId),
      score: data.sum,
      maxScore,
      displayValue: formatValue(data.sum),
      alive: data.alive,
    }));
  }

  public getStandings(ctx: RoundContext): StandingsEntry[] {
    if (ctx.isTeamRound) {
      return this.buildTeamStandings(ctx, (sum) => String(Math.round(sum)), 1);
    }
    const maxScore = Math.max(1, ...ctx.players.map((p) => p.score));
    return [...ctx.players]
      .sort((a, b) => b.score - a.score || Number(b.alive) - Number(a.alive))
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.colorCss,
        score: p.score,
        maxScore,
        displayValue: String(Math.round(p.score)),
        alive: p.alive,
      }));
  }

  /**
   * Default Last-Survivor-Standing end check for elimination modes.
   * In Team rounds, ends when at most 1 team still has surviving members.
   */
  public checkRoundEnd(ctx: RoundContext): ModeEndCheck {
    const alive = ctx.getAlivePlayers();
    if (ctx.isTeamRound) {
      const aliveTeams = new Set<number>();
      for (const p of alive) {
        if (p.teamId !== null) aliveTeams.add(p.teamId);
      }
      if (ctx.players.length > 1 && aliveTeams.size <= 1) {
        if (aliveTeams.size === 1) {
          const winTeam = [...aliveTeams][0];
          return {
            ended: true,
            reason: `${ctx.getTeamName(winTeam)} wins the round!`,
          };
        }
        return { ended: true, reason: 'Everyone was eliminated!' };
      }
      if (ctx.timeRemaining <= 0) {
        return { ended: true, reason: 'Time is up!' };
      }
      return { ended: false, reason: '' };
    }
    if (ctx.players.length > 1 && alive.length <= 1) {
      return {
        ended: true,
        reason: alive.length === 1 ? `${alive[0].name} is the last survivor!` : 'Everyone was eliminated!',
      };
    }
    if (ctx.timeRemaining <= 0) {
      return { ended: true, reason: 'Time is up!' };
    }
    return { ended: false, reason: '' };
  }

  /**
   * Builds final ranked ordering (rank 1 = best) when round ends.
   * In Team rounds, all members of the same team share their team's final placement!
   */
  public computeRankings(ctx: RoundContext, endCheck: ModeEndCheck): Array<{
    playerId: PlayerId;
    rank: number;
    score: number;
    survived: boolean;
  }> {
    if (endCheck.explicitWinnerIds && endCheck.explicitWinnerIds.length > 0) {
      const winnerSet = new Set(endCheck.explicitWinnerIds);
      return ctx.players.map((p) => ({
        playerId: p.id,
        rank: winnerSet.has(p.id) ? 1 : 2,
        score: p.score,
        survived: p.alive,
      }));
    }

    if (ctx.isTeamRound) {
      const teamIds = [...new Set(ctx.players.map((p) => p.teamId).filter((t): t is number => t !== null))];
      if (this.meta.showStandings) {
        const teamScores = teamIds.map((tid) => {
          const members = ctx.players.filter((p) => p.teamId === tid);
          const sum = members.reduce((acc, m) => acc + m.score, 0);
          const anyAlive = members.some((m) => m.alive);
          return { tid, sum, anyAlive };
        });
        teamScores.sort((a, b) => b.sum - a.sum || Number(b.anyAlive) - Number(a.anyAlive));
        const rankByTeam = new Map<number, number>();
        let rank = 1;
        teamScores.forEach((entry, idx) => {
          if (idx > 0 && teamScores[idx - 1].sum > entry.sum) {
            rank = idx + 1;
          }
          rankByTeam.set(entry.tid, rank);
        });
        return ctx.players.map((p) => ({
          playerId: p.id,
          rank: p.teamId !== null ? (rankByTeam.get(p.teamId) ?? 4) : 4,
          score: p.score,
          survived: p.alive,
        }));
      }

      // Team elimination ranking: surviving teams share rank 1; eliminated teams ranked by last member eliminated
      const teamInfo = teamIds.map((tid) => {
        const members = ctx.players.filter((p) => p.teamId === tid);
        const anyAlive = members.some((m) => m.alive);
        let lastElimIdx = -1;
        for (const m of members) {
          const ei = this.eliminationOrder.indexOf(m.id);
          if (ei > lastElimIdx) lastElimIdx = ei;
        }
        return { tid, anyAlive, lastElimIdx };
      });
      teamInfo.sort((a, b) => Number(b.anyAlive) - Number(a.anyAlive) || b.lastElimIdx - a.lastElimIdx);
      const rankByTeam = new Map<number, number>();
      teamInfo.forEach((entry, idx) => {
        rankByTeam.set(entry.tid, entry.anyAlive ? 1 : idx + 1);
      });
      return ctx.players.map((p) => ({
        playerId: p.id,
        rank: p.teamId !== null ? (rankByTeam.get(p.teamId) ?? 4) : 4,
        score: p.score,
        survived: p.alive,
      }));
    }

    if (this.meta.showStandings) {
      const sorted = [...ctx.players].sort(
        (a, b) => b.score - a.score || Number(b.alive) - Number(a.alive)
      );
      let rank = 1;
      return sorted.map((p, idx) => {
        if (idx > 0 && sorted[idx - 1].score > p.score) {
          rank = idx + 1;
        }
        return {
          playerId: p.id,
          rank,
          score: p.score,
          survived: p.alive,
        };
      });
    }

    // Elimination ranking: alive first, then reverse elimination order
    const aliveIds = ctx.getAlivePlayers().map((p) => p.id);
    const deadReversed = [...this.eliminationOrder].reverse().filter((id) => !aliveIds.includes(id));
    const ordered = [...aliveIds, ...deadReversed];
    for (const p of ctx.players) {
      if (!ordered.includes(p.id)) ordered.push(p.id);
    }

    return ordered.map((pid, idx) => {
      const p = ctx.getPlayer(pid)!;
      // All surviving players share rank 1 on timeout
      const rank = p.alive ? 1 : idx + 1;
      return {
        playerId: pid,
        rank,
        score: p.score,
        survived: p.alive,
      };
    });
  }

  public dispose(_ctx: RoundContext): void {
    // Cleanup any mode-created meshes
  }
}
