import { sanitizeCosmeticHatId, sanitizeEyeStyleId } from '../core/cosmetics';
import { localizeCardName } from '../core/contentI18n';
import { t } from '../core/i18n';
import { CHAOS_CATEGORY_COLORS, getSlotPalette } from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { formatFunStatAward } from '../match/MatchStatsTracker';
import { Wardrobe3DRenderer, WardrobePreviewEntry } from './Wardrobe3DRenderer';

export class MatchSummaryUI {
  private readonly slime3D = new Wardrobe3DRenderer();

  constructor(private readonly match: MatchManager) {}

  public unmount(): void {
    this.slime3D.unmount();
  }

  public render(container: HTMLElement): void {
    const slots = this.match.getActiveSlots();
    const sorted = [...slots].sort(
      (a, b) => (this.match.matchScores.get(b.id) ?? 0) - (this.match.matchScores.get(a.id) ?? 0)
    );
    const champ = sorted[0];
    const activeCards = this.match.draftManager.getActiveCards();
    const compact = sorted.length > 4;

    container.innerHTML = `
      <div class="screen screen-scroll">
        <div class="panel summary-panel">
          <div class="mini-pill" style="background:var(--gold); font-size:13px; padding:5px 14px;">${t('summary.complete')}</div>
          <h1 style="margin:10px 0 4px; font-size:38px; font-weight:900;">
            ${t('summary.winsParty', { name: escapeHtml(champ?.name ?? 'Champion') })}
          </h1>
          <p style="margin:0 0 12px; font-weight:700; color:var(--ink-muted);">
            ${t('summary.finalStandings', { count: this.match.currentRoundIndex })}${this.match.isSuddenDeath ? t('summary.plusSd') : ''}
          </p>

          <div class="podium-grid ${compact ? 'compact' : ''}">
            ${sorted
              .map((slot, idx) => {
                const pal = getSlotPalette(slot);
                const pts = this.match.matchScores.get(slot.id) ?? 0;
                const rankClass = idx === 0 ? 'rank-1' : idx === 1 ? 'rank-2' : idx === 2 ? 'rank-3' : '';
                const award = this.match.matchAwards[String(slot.id)];
                const funBadge = award ? formatFunStatAward(award) : null;
                return `
                  <div class="podium-card ${rankClass}">
                    <div class="podium-rank-row">
                      <span class="podium-rank-pill ${rankClass}">#${idx + 1}</span>
                      <span class="mini-pill" style="background:${pal.css}; color:#fff; font-size:11px;">${pal.label}</span>
                    </div>
                    <div class="podium-slime-wrap">
                      <div class="podium-slime-3d-box" data-summary-slime="${slot.id}"></div>
                    </div>
                    <div class="podium-name">${escapeHtml(slot.name)}</div>
                    <div class="podium-pts" style="color:${pal.cssDark};">${pts} ${t('roundEnd.pts')}</div>
                    ${
                      funBadge
                        ? `
                          <div class="podium-fun-stat">
                            <span class="podium-fun-title">${escapeHtml(funBadge.title)}</span>
                            <span class="podium-fun-detail">${escapeHtml(funBadge.detail)}</span>
                          </div>
                        `
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>

          <div style="margin:14px 0; text-align:left;">
            <div style="font-size:12px; font-weight:900; color:var(--ink-muted); margin-bottom:6px;">
              ${t('summary.finalStack', { count: activeCards.length })}
            </div>
            <div class="tag-row">
              ${
                activeCards.length === 0
                  ? `<span class="mini-pill">${t('summary.cleanMatch')}</span>`
                  : activeCards
                      .map((c) => {
                        const cs = CHAOS_CATEGORY_COLORS[c.category];
                        return `<span class="chaos-mini-pill" style="background:${cs.bg}; color:${cs.text};">${localizeCardName(c)}</span>`;
                      })
                      .join('')
              }
            </div>
          </div>

          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:12px; margin-top:16px;">
            <button class="btn btn-green" data-act="again">${t('summary.playAgain')}</button>
            <button class="btn btn-cyan" data-act="lobby">${t('summary.backLobby')}</button>
            <button class="btn btn-white" data-act="menu">${t('summary.mainMenu')}</button>
          </div>
        </div>
      </div>
    `;

    const entries: WardrobePreviewEntry[] = [];
    for (const slot of sorted) {
      const el = container.querySelector<HTMLElement>(`[data-summary-slime="${slot.id}"]`);
      if (!el) continue;
      const pal = getSlotPalette(slot);
      entries.push({
        kind: 'slime',
        key: `summary:${slot.id}`,
        element: el,
        colorHex: pal.hex,
        colorCss: pal.css,
        hatId: sanitizeCosmeticHatId(slot.hatId),
        eyeId: sanitizeEyeStyleId(slot.eyeId),
        excited: false,
        spin: false,
      });
    }
    this.slime3D.mount(entries);

    container.querySelector('[data-act="again"]')?.addEventListener('click', () => {
      this.slime3D.unmount();
      this.match.audio.playCardReveal();
      this.match.startMatch();
    });
    container.querySelector('[data-act="lobby"]')?.addEventListener('click', () => {
      this.slime3D.unmount();
      this.match.audio.playUiClick();
      this.match.goToLobby();
    });
    container.querySelector('[data-act="menu"]')?.addEventListener('click', () => {
      this.slime3D.unmount();
      this.match.audio.playUiClick();
      this.match.goToMainMenu();
    });
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
