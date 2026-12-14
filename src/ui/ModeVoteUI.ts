import { localizeActionLabel, localizeModeName } from '../core/contentI18n';
import { t } from '../core/i18n';
import { getSlotPalette, PlayerId } from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { VOTES_PER_PLAYER } from '../match/ModeVotePool';
import { encodeModeVote } from '../match/TeamAssignment';
import { modeSupportsTeams } from '../modes/BaseGameMode';
import { InputProvider } from '../player/InputProvider';
import { getModeIconSvg } from './icons';

/**
 * Parallel Move-or-Die style Pre-Match Mode Vote:
 * - Single grid of all 20 modes with colored cursors for each active human player
 *   driven simultaneously by their own input (WASD / Arrows / Gamepad)
 * - Full mouse click support with quick active-voter pills
 * - Strict per-player Codex liked pool filtering + duplicate picks allowed!
 */
export class ModeVoteUI {
  private cursors: Map<PlayerId, number> = new Map();
  private mouseVoterId: PlayerId = 0;
  private scrollTop = 0;

  constructor(private readonly match: MatchManager) {}

  public resetCursors(): void {
    // Keep cursors empty until a player explicitly navigates with keyboard/gamepad
    // so card #1 never displays a misleading "P1" badge before anyone votes!
    this.cursors.clear();
    this.scrollTop = 0;
    const activeSlots = this.match.getActiveSlots();
    const firstHuman =
      activeSlots.find((s) => s.input !== 'bot' && s.input !== 'remote') ??
      activeSlots.find((s) => s.input !== 'bot');
    this.mouseVoterId = firstHuman ? firstHuman.id : (activeSlots[0]?.id ?? 0);
  }

  public updateInputs(dt: number, inputProvider: InputProvider, container: HTMLElement): void {
    const slots = this.match.getActiveSlots();
    const modes = this.match.registry.modes;
    const allModeIds = this.match.registry.getAllModeIds();
    const teamEligible = this.match.getTeamEligibleModeIds();
    const cols = 5;
    let dirty = false;
    let voteChanged = false;

    for (const slot of slots) {
      if (slot.input === 'bot' || slot.input === 'remote') continue;
      if (this.match.modeVotePool.isPlayerDone(slot.id)) continue;

      const nav = inputProvider.pollUiNav(slot.input, dt);
      const hasCursor = this.cursors.has(slot.id);
      let idx = this.cursors.get(slot.id) ?? 0;

      if (nav.dx !== 0 || nav.dz !== 0) {
        idx = hasCursor
          ? (idx + nav.dx + nav.dz * cols + modes.length) % modes.length
          : 0;
        this.cursors.set(slot.id, idx);
        this.match.audio.playUiClick();
        dirty = true;
      }

      if (nav.confirm && this.cursors.has(slot.id)) {
        const chosen = modes[idx];
        if (chosen) {
          const ok = this.match.modeVotePool.submitPick(
            slot.id,
            chosen.id,
            this.match.codex,
            allModeIds,
            teamEligible
          );
          if (ok) {
            this.match.audio.playCardReveal();
            this.advanceMouseVoterIfNeeded();
            dirty = true;
            voteChanged = true;
          } else {
            this.match.audio.playWarning();
          }
        }
      }
    }
    inputProvider.endTick();

    if (dirty) {
      const activeIds = slots.map((s) => s.id);
      if (this.match.modeVotePool.areAllPlayersDone(activeIds)) {
        this.match.finalizeModeVoteAndBegin();
      } else if (voteChanged) {
        // Broadcast updated mode votes immediately to all online /game and /controller clients!
        this.match.emitChange();
      } else {
        this.render(container);
      }
    }
  }

  private advanceMouseVoterIfNeeded(): void {
    const curSlot = this.match.settings.players[this.mouseVoterId];
    if (curSlot && curSlot.input !== 'remote' && !this.match.modeVotePool.isPlayerDone(this.mouseVoterId)) {
      return;
    }
    const nextLocal = this.match
      .getActiveSlots()
      .find(
        (s) =>
          s.input !== 'bot' &&
          s.input !== 'remote' &&
          !this.match.modeVotePool.isPlayerDone(s.id)
      );
    if (nextLocal) {
      this.mouseVoterId = nextLocal.id;
    }
  }

  public render(container: HTMLElement): void {
    const slots = this.match.getActiveSlots();
    const modes = this.match.registry.modes;
    const allModeIds = this.match.registry.getAllModeIds();
    const pool = this.match.modeVotePool;
    const activeIds = slots.map((s) => s.id);
    const allDone = pool.areAllPlayersDone(activeIds);

    this.advanceMouseVoterIfNeeded();

    const activeLikedSet = new Set(
      this.match.codex.getLikedIds(this.mouseVoterId, 'modes', allModeIds)
    );
    const activeTeamCount = this.match.getActiveTeamCount();
    const teamEligible = this.match.getTeamEligibleModeIds();
    const canLocalVote = slots.some(
      (s) => s.input !== 'bot' && s.input !== 'remote' && !pool.isPlayerDone(s.id)
    );

    const prevScroll = container.querySelector<HTMLElement>('[data-vote-scroll]')?.scrollTop;
    if (prevScroll !== undefined) {
      this.scrollTop = prevScroll;
    }

    container.innerHTML = `
      <div class="screen screen-scroll" data-vote-scroll>
        <div class="vote-shell">
          <div class="codex-header">
            <div style="display:flex; align-items:center; gap:12px;">
              <button class="btn btn-sm btn-white" data-act="back-lobby">${t('summary.backLobby')}</button>
              <div>
                <h2 style="margin:0; font-size:24px; font-weight:900;">${t('vote.title')}</h2>
                <div style="font-size:13px; font-weight:700; color:var(--ink-muted);">
                  ${t('vote.hostSub', { count: VOTES_PER_PLAYER })}
                </div>
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px;">
              ${slots
                .map((slot) => {
                  const pal = getSlotPalette(slot);
                  const picks = pool.getPlayerPicks(slot.id);
                  const done = picks.length >= VOTES_PER_PLAYER;
                  const isLocalHuman = slot.input !== 'bot' && slot.input !== 'remote';
                  const isMouseTarget = slot.id === this.mouseVoterId && isLocalHuman;
                  return `
                    <button
                      class="btn btn-sm"
                      style="background:${pal.css}; color:#fff; opacity:${done ? 0.65 : 1}; outline:${isMouseTarget ? '4px solid #FFB703' : 'none'};"
                      data-select-voter="${slot.id}"
                      ${!isLocalHuman ? 'disabled' : ''}
                    >
                      ${slot.name}: ${picks.length}/${VOTES_PER_PLAYER}${done ? ` ${t('vote.done')}` : ''}
                    </button>
                  `;
                })
                .join('')}
              <button class="btn btn-sm btn-white" data-act="undo">${t('vote.undo')}</button>
              ${
                allDone
                  ? `<button class="btn btn-sm btn-green" data-act="go">${t('lobby.startMatch')}</button>`
                  : `<button class="btn btn-sm btn-gold" data-act="autofill">${t('vote.autofill')}</button>`
              }
            </div>
          </div>

          <div class="vote-grid">
            ${modes
              .map((m, idx) => {
                const canTeam = activeTeamCount !== null && modeSupportsTeams(m);
                const teamEntryId = encodeModeVote(m.id, true);
                const ffaVoterColors: string[] = [];
                const teamVoterColors: string[] = [];
                for (const s of slots) {
                  const pColor = getSlotPalette(s).css;
                  for (const pickedId of pool.getPlayerPicks(s.id)) {
                    if (pickedId === m.id) ffaVoterColors.push(pColor);
                    else if (pickedId === teamEntryId) teamVoterColors.push(pColor);
                  }
                }
                const totalVoterColors = [...ffaVoterColors, ...teamVoterColors];
                const cursorsHere = slots.filter(
                  (s) =>
                    s.input !== 'bot' &&
                    s.input !== 'remote' &&
                    !pool.isPlayerDone(s.id) &&
                    this.cursors.get(s.id) === idx
                );
                const blockedForMouse = canLocalVote && activeLikedSet.size > 0 && !activeLikedSet.has(m.id);
                const firstCursorPal =
                  cursorsHere.length > 0 ? getSlotPalette(cursorsHere[0]) : null;
                return `
                  <div
                    class="vote-tile ${canTeam ? 'has-team-choice' : ''} ${blockedForMouse ? 'blocked-for-active' : ''} ${!canLocalVote ? 'vote-locked' : ''}"
                    data-vote-mode="${m.id}"
                  >
                    ${
                      firstCursorPal
                        ? `<div class="vote-cursor-ring" style="border-color:${firstCursorPal.css};"></div>`
                        : ''
                    }
                    ${
                      totalVoterColors.length > 0
                        ? `<div class="vote-picks-dots">
                             ${totalVoterColors
                               .map(
                                 (css) =>
                                   `<span class="vote-pick-dot" style="background:${css};"></span>`
                               )
                               .join('')}
                           </div>`
                        : ''
                    }
                    <div class="svg-badge" style="width:44px; height:44px; min-width:44px; background:${m.accentColor};">
                      ${getModeIconSvg(m.id)}
                    </div>
                    <div style="font-size:13px; font-weight:900; line-height:1.15;">${localizeModeName(m)}</div>
                    <div class="mini-pill" style="font-size:10px; background:${m.actionSpec ? '#FFE66D' : '#E6FAF0'};">
                      ${blockedForMouse ? t('vote.unliked') : m.actionSpec ? localizeActionLabel(m.actionSpec.label) : t('vote.moveJump')}
                    </div>
                    ${
                      canTeam
                        ? `
                          <div class="vote-variant-row">
                            <button
                              class="vote-variant-btn is-ffa"
                              type="button"
                              data-vote-entry="${m.id}"
                              ${blockedForMouse || !canLocalVote ? 'disabled' : ''}
                            >
                              <span>${t('vote.ffa')}</span>
                              ${
                                ffaVoterColors.length > 0
                                  ? `<span class="vote-variant-dots">${ffaVoterColors
                                      .map((css) => `<span class="vote-pick-dot" style="background:${css};"></span>`)
                                      .join('')}</span>`
                                  : ''
                              }
                            </button>
                            <button
                              class="vote-variant-btn is-team"
                              type="button"
                              data-vote-entry="${teamEntryId}"
                              ${blockedForMouse || !canLocalVote ? 'disabled' : ''}
                            >
                              <span>${t('vote.team', { count: activeTeamCount })}</span>
                              ${
                                teamVoterColors.length > 0
                                  ? `<span class="vote-variant-dots">${teamVoterColors
                                      .map((css) => `<span class="vote-pick-dot" style="background:${css};"></span>`)
                                      .join('')}</span>`
                                  : ''
                              }
                            </button>
                          </div>
                        `
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;

    const scrollEl = container.querySelector<HTMLElement>('[data-vote-scroll]');
    if (scrollEl) {
      scrollEl.scrollTop = this.scrollTop;
      scrollEl.addEventListener(
        'scroll',
        () => {
          this.scrollTop = scrollEl.scrollTop;
        },
        { passive: true }
      );
    }

    container.querySelectorAll<HTMLElement>('[data-select-voter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mouseVoterId = Number(btn.dataset.selectVoter) as PlayerId;
        this.match.audio.playUiClick();
        this.render(container);
      });
    });

    const submitMouseEntry = (entry: string) => {
      const voterSlot = this.match.settings.players[this.mouseVoterId];
      if (!voterSlot || voterSlot.input === 'bot' || voterSlot.input === 'remote') return;
      const ok = pool.submitPick(
        this.mouseVoterId,
        entry,
        this.match.codex,
        allModeIds,
        teamEligible
      );
      if (ok) {
        this.match.audio.playCardReveal();
        this.advanceMouseVoterIfNeeded();
        if (pool.areAllPlayersDone(activeIds)) {
          this.match.finalizeModeVoteAndBegin();
        } else {
          this.match.emitChange();
        }
      } else {
        this.match.audio.playWarning();
      }
    };

    container.querySelectorAll<HTMLButtonElement>('[data-vote-entry]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const entry = btn.dataset.voteEntry;
        if (entry) submitMouseEntry(entry);
      });
    });

    container.querySelectorAll<HTMLElement>('[data-vote-mode]').forEach((tile) => {
      tile.addEventListener('click', () => {
        const modeId = tile.dataset.voteMode;
        if (modeId) submitMouseEntry(modeId);
      });
    });

    container.querySelector('[data-act="undo"]')?.addEventListener('click', () => {
      const voterSlot = this.match.settings.players[this.mouseVoterId];
      if (!voterSlot || voterSlot.input === 'bot' || voterSlot.input === 'remote') return;
      if (pool.undoLastPick(this.mouseVoterId)) {
        this.match.audio.playUiClick();
        this.match.emitChange();
      }
    });

    container.querySelector('[data-act="autofill"]')?.addEventListener('click', () => {
      this.match.audio.playCardReveal();
      this.match.finalizeModeVoteAndBegin();
    });

    container.querySelector('[data-act="go"]')?.addEventListener('click', () => {
      this.match.audio.playCardReveal();
      this.match.finalizeModeVoteAndBegin();
    });

    container.querySelector('[data-act="back-lobby"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.match.goToLobby();
    });
  }
}
