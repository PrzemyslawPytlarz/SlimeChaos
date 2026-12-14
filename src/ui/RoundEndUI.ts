import { sanitizeCosmeticHatId, sanitizeEyeStyleId } from '../core/cosmetics';
import { t } from '../core/i18n';
import { getSlotPalette, PlayerId } from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { Wardrobe3DRenderer, WardrobePreviewEntry } from './Wardrobe3DRenderer';

interface PlayerAbsorbState {
  playerId: PlayerId;
  prevScore: number;
  pointsAwarded: number;
  targetScore: number;
  absorbedCount: number;
  orbTimings: number[]; // Elapsed time (s) when each orb hits the slime
  avatarEl: HTMLElement | null;
  ringEl: HTMLElement | null;
  scoreEl: HTMLElement | null;
  barEl: HTMLElement | null;
  cardEl: HTMLElement | null;
}

/**
 * Post-Round Point Absorption Stage:
 * Shows every active player as a bouncy outlined slime avatar that visibly absorbs
 * staggered golden point orbs (+1 each) with gulp squash-and-stretch, glow rings,
 * chime SFX, live counting total scores, and animated progress bars!
 */
export class RoundEndUI {
  private states: PlayerAbsorbState[] = [];
  private maxBarScore = 10;
  private readonly slime3D = new Wardrobe3DRenderer();

  constructor(private readonly match: MatchManager) {}

  public unmount(): void {
    this.slime3D.unmount();
  }

  public render(container: HTMLElement): void {
    this.states = [];
    const outcome = this.match.lastRoundOutcome;
    if (!outcome) return;

    const winnerNames = outcome.winnerIds
      .map((id) => this.match.settings.players[id]?.name ?? `P${id + 1}`)
      .join(' & ');

    const isDoubled =
      !this.match.isSandboxMode &&
      !outcome.isSuddenDeath &&
      this.match.settings.doubleFinalRoundPoints &&
      this.match.currentRoundIndex >= this.match.totalPlannedRounds;

    // Sort placements cleanly by rank (1st -> 4th)
    const sorted = [...outcome.placements].sort((a, b) => a.rank - b.rank || a.playerId - b.playerId);

    let maxTotal = 6;
    for (const pl of sorted) {
      const target = this.match.matchScores.get(pl.playerId) ?? pl.pointsAwarded;
      if (target > maxTotal) maxTotal = target;
    }
    this.maxBarScore = Math.max(6, maxTotal);

    container.innerHTML = `
      <div class="screen">
        <div class="round-end-stage">
          <div class="round-end-header">
            <div style="display:flex; justify-content:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
              <span class="mini-pill" style="background:var(--gold); font-size:12px; padding:4px 12px;">
                ${this.match.isSandboxMode ? t('roundEnd.sandboxComplete') : outcome.isSuddenDeath ? t('roundEnd.sdComplete') : t('roundEnd.roundComplete', { cur: this.match.currentRoundIndex, total: this.match.totalPlannedRounds })}
              </span>
              ${
                isDoubled
                  ? `<span class="mini-pill" style="background:var(--coral); color:#fff; font-size:12px; padding:4px 12px;">${t('roundEnd.doubleFinal')}</span>`
                  : ''
              }
            </div>
            <h1 class="round-end-title">${winnerNames ? t('roundEnd.wins', { names: winnerNames }) : t('roundEnd.draw')}</h1>
            <div class="round-end-reason">${outcome.reason}</div>
          </div>

          <div class="absorb-players-row">
            ${sorted
              .map((pl) => {
                const slot = this.match.settings.players[pl.playerId];
                const pal = getSlotPalette(slot, pl.playerId);
                const prev = this.match.previousMatchScores.get(pl.playerId) ?? 0;
                const target = this.match.matchScores.get(pl.playerId) ?? prev + pl.pointsAwarded;
                const rankLabel = `#${pl.rank}`;
                const startPct = Math.min(100, (prev / this.maxBarScore) * 100);

                // Generate staggered flying golden orbs (+1 each) curving into the slime!
                const orbsHtml = Array.from({ length: pl.pointsAwarded }, (_, i) => {
                  const delay = (0.35 + i * 0.28).toFixed(2);
                  const startX = ((i % 2 === 0 ? -1 : 1) * (18 + (i % 3) * 14)).toFixed(0);
                  return `<div class="point-orb" style="--orb-delay:${delay}s; --orb-start-x:${startX}px;">+1</div>`;
                }).join('');

                return `
                  <div class="absorb-player-card ${pl.rank === 1 ? 'winner-card' : ''}" data-absorb-card="${pl.playerId}">
                    <div class="absorb-card-top">
                      <span class="rank-badge" style="background:${pl.rank === 1 ? '#FFB703' : '#E9EEFA'}; font-size:13px;">
                        ${rankLabel}
                      </span>
                      <span class="absorb-gain-pill" style="background:${pl.pointsAwarded > 0 ? '#2ED573' : '#E2E6F3'};">
                        ${pl.pointsAwarded > 0 ? `+${pl.pointsAwarded} ${t('roundEnd.pts')}` : `+0 ${t('roundEnd.pts')}`}
                      </span>
                    </div>

                    <div class="absorb-avatar-stage">
                      ${orbsHtml}
                      <div class="absorb-ring" data-absorb-ring="${pl.playerId}" style="border-color:${pal.css};"></div>
                      <div class="absorb-slime-3d-box" data-absorb-avatar="${pl.playerId}"></div>
                    </div>

                    <div class="absorb-player-name">${slot.name}</div>
                    <div class="absorb-total-score" data-absorb-score="${pl.playerId}" style="color:${pal.cssDark};">
                      ${prev} ${t('roundEnd.pts')}
                    </div>

                    <div class="pill-bar-track" style="height:14px;">
                      <div
                        class="pill-bar-fill"
                        data-absorb-bar="${pl.playerId}"
                        style="width:${startPct.toFixed(1)}%; background:${pal.css};"
                      ></div>
                    </div>

                    <div class="absorb-leader-slot" data-absorb-leader="${pl.playerId}">
                      ${target > 0 ? '' : ''}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
          ${
            this.match.isSandboxMode && this.match.sandboxFromCodex
              ? `<div style="display:flex; justify-content:center; margin-top:12px;">
                  <button class="btn btn-md btn-gold" data-round-end-codex="1">${t('hud.backToCodex')}</button>
                </div>`
              : ''
          }
        </div>
      </div>
    `;

    container.querySelector('[data-round-end-codex]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.unmount();
      this.match.goToCodex();
    });

    // Cache live DOM references, orb impact timings, & mount real 3D softbody slimes!
    const previewEntries: WardrobePreviewEntry[] = [];
    for (const pl of sorted) {
      const slot = this.match.settings.players[pl.playerId];
      const pal = getSlotPalette(slot, pl.playerId);
      const prev = this.match.previousMatchScores.get(pl.playerId) ?? 0;
      const target = this.match.matchScores.get(pl.playerId) ?? prev + pl.pointsAwarded;
      const orbTimings = Array.from(
        { length: pl.pointsAwarded },
        (_, i) => 0.35 + i * 0.28 + 0.38
      );
      const avatarEl = container.querySelector<HTMLElement>(`[data-absorb-avatar="${pl.playerId}"]`);
      if (avatarEl) {
        previewEntries.push({
          kind: 'slime',
          key: `absorb:${pl.playerId}`,
          element: avatarEl,
          colorHex: pal.hex,
          colorCss: pal.css,
          hatId: sanitizeCosmeticHatId(slot?.hatId),
          eyeId: sanitizeEyeStyleId(slot?.eyeId),
          excited: false,
          spin: false,
        });
      }
      this.states.push({
        playerId: pl.playerId,
        prevScore: prev,
        pointsAwarded: pl.pointsAwarded,
        targetScore: target,
        absorbedCount: 0,
        orbTimings,
        avatarEl,
        ringEl: container.querySelector(`[data-absorb-ring="${pl.playerId}"]`),
        scoreEl: container.querySelector(`[data-absorb-score="${pl.playerId}"]`),
        barEl: container.querySelector(`[data-absorb-bar="${pl.playerId}"]`),
        cardEl: container.querySelector(`[data-absorb-card="${pl.playerId}"]`),
      });
    }
    this.slime3D.mount(previewEntries);
  }

  /**
   * Called each frame during ROUND_END to tick absorbed point counts, trigger
   * slime gulp squash animations + ring pulses + chime SFX, and highlight current leader!
   */
  public update(elapsed: number): void {
    if (this.states.length === 0) return;

    let anyChanged = false;
    for (const st of this.states) {
      while (
        st.absorbedCount < st.orbTimings.length &&
        elapsed >= st.orbTimings[st.absorbedCount]
      ) {
        st.absorbedCount++;
        anyChanged = true;
        const currentScore = st.prevScore + st.absorbedCount;

        if (st.scoreEl) {
          st.scoreEl.textContent = `${currentScore} ${t('roundEnd.pts')}`;
          st.scoreEl.classList.remove('score-pop');
          void st.scoreEl.offsetWidth;
          st.scoreEl.classList.add('score-pop');
        }
        if (st.barEl) {
          const pct = Math.min(100, (currentScore / this.maxBarScore) * 100);
          st.barEl.style.width = `${pct.toFixed(1)}%`;
        }
        if (st.avatarEl) {
          this.slime3D.triggerGulp(`absorb:${st.playerId}`);
        }
        if (st.ringEl) {
          st.ringEl.classList.remove('ring-burst');
          void st.ringEl.offsetWidth;
          st.ringEl.classList.add('ring-burst');
        }
        this.match.audio.playCoin();
      }
    }

    // Update current LEADER badge dynamically as scores climb!
    if (anyChanged || elapsed < 0.08) {
      let bestScore = -1;
      for (const st of this.states) {
        const cur = st.prevScore + st.absorbedCount;
        if (cur > bestScore) bestScore = cur;
      }
      for (const st of this.states) {
        const cur = st.prevScore + st.absorbedCount;
        const slotEl = st.cardEl?.querySelector(`[data-absorb-leader="${st.playerId}"]`);
        if (slotEl) {
          slotEl.innerHTML =
            bestScore > 0 && cur === bestScore
              ? `<span class="mini-pill" style="background:var(--gold); font-size:11px;">LEADER</span>`
              : '';
        }
      }
    }
  }
}
