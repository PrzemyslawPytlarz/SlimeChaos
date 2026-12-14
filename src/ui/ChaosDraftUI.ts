import { sanitizeCosmeticHatId, sanitizeEyeStyleId } from '../core/cosmetics';
import { localizeCardDesc, localizeCardName, localizeCategory } from '../core/contentI18n';
import { t } from '../core/i18n';
import { CHAOS_CATEGORY_COLORS, getSlotPalette } from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { getCardIconSvg } from './icons';
import { Wardrobe3DRenderer, WardrobePreviewEntry } from './Wardrobe3DRenderer';

export class ChaosDraftUI {
  private readonly slime3D = new Wardrobe3DRenderer();
  private lastRevealGulpKey = '';

  constructor(private readonly match: MatchManager) {}

  public unmount(): void {
    this.lastRevealGulpKey = '';
    this.slime3D.unmount();
  }

  public render(container: HTMLElement): void {
    const ds = this.match.draftState;
    if (!ds) return;

    const winnerSlot = this.match.settings.players[ds.winnerPlayerId];
    const winnerPal = getSlotPalette(winnerSlot, ds.winnerPlayerId);
    const activeCards = this.match.draftManager.getActiveCards();
    const isLocalHumanTurn =
      ds.stage === 'PICKING' && winnerSlot.input !== 'bot' && winnerSlot.input !== 'remote';

    const isLottery =
      ds.stage === 'LOTTERY_PAUSE' ||
      ds.stage === 'LOTTERY_SPIN' ||
      ds.stage === 'LOTTERY_REVEAL';

    let headline = t('draft.lotteryHeadline');
    if (ds.stage === 'LOTTERY_REVEAL') {
      headline = t('draft.revealHeadline', { name: `${winnerPal.label} ${winnerSlot.name}` });
    } else if (ds.stage === 'PICKING') {
      headline =
        winnerSlot.input === 'bot'
          ? t('draft.botPicking', { name: winnerSlot.name })
          : t('draft.humanPicking', {
              name: `${winnerPal.label} ${winnerSlot.name}`,
              count: ds.offeredCards.length,
            });
    } else if (ds.stage === 'CARD_LOCKED') {
      const lockedOffer = ds.offeredCards[ds.lockedCardIndex];
      const lockedLabel = lockedOffer ? localizeCardName(lockedOffer.card) : ds.lockedCardName;
      headline = t('draft.lockedHeadline', { name: winnerSlot.name, card: lockedLabel });
    }

    const bannerBg =
      ds.stage === 'LOTTERY_PAUSE' || ds.stage === 'LOTTERY_SPIN'
        ? 'linear-gradient(90deg, #5352ed, #ffb703, #00b4d8)'
        : `linear-gradient(90deg, ${winnerPal.css}, #ffb703, #00b4d8)`;

    container.innerHTML = `
      <div class="screen screen-scroll draft-screen">
        <div class="draft-shell">
          <div class="draft-banner" style="background:${bannerBg};">
            ${headline}
          </div>

          ${
            isLottery
              ? `
                <div class="lottery-row ${ds.eligiblePlayerIds.length > 8 ? 'compact' : ''}">
                  ${ds.eligiblePlayerIds
                    .map((pid, idx) => {
                      const slot = this.match.settings.players[pid];
                      const pal = getSlotPalette(slot, pid);
                      const isSpinSpot =
                        ds.stage === 'LOTTERY_SPIN' && idx === ds.highlightedLotteryIndex;
                      const isWinner =
                        ds.stage === 'LOTTERY_REVEAL' && pid === ds.winnerPlayerId;
                      const isDimmed =
                        ds.stage === 'LOTTERY_REVEAL' && pid !== ds.winnerPlayerId;
                      return `
                        <div class="lottery-slime-card ${isSpinSpot ? 'spin-active' : ''} ${isWinner ? 'lottery-winner' : ''} ${isDimmed ? 'lottery-dimmed' : ''}">
                          <span class="mini-pill" style="background:${pal.css}; color:#fff; font-size:12px;">${pal.label}</span>
                          <div class="lottery-slime-wrap">
                            <div class="lottery-slime-3d-box" data-lottery-slime-3d="${pid}"></div>
                          </div>
                          <div class="lottery-slime-name">${slot?.name ?? pal.label}</div>
                          ${isWinner ? `<div class="added-stamp">${t('draft.pickerBadge')}</div>` : ''}
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `
              : `
                <div class="draft-cards-row">
                  ${ds.offeredCards
                    .map((offer, idx) => {
                      const c = offer.card;
                      const catStyle = CHAOS_CATEGORY_COLORS[c.category];
                      const isLockedWinner =
                        ds.stage === 'CARD_LOCKED' && idx === ds.lockedCardIndex;
                      const isLockedDimmed =
                        ds.stage === 'CARD_LOCKED' && idx !== ds.lockedCardIndex;
                      const isHighlighted =
                        ds.stage === 'PICKING' &&
                        ds.highlightedCardIndex >= 0 &&
                        idx === ds.highlightedCardIndex;
                      const replacesNames = offer.replacesCardIds
                        .map((id) => {
                          const found = this.match.registry.getCard(id);
                          return found ? localizeCardName(found) : id;
                        })
                        .join(', ');

                      return `
                        <div
                          class="draft-card ${!isLocalHumanTurn ? 'not-pickable' : ''} ${isHighlighted ? 'highlighted' : ''} ${isLockedWinner ? 'locked-winner' : ''} ${isLockedDimmed ? 'locked-dimmed' : ''}"
                          data-draft-idx="${idx}"
                        >
                          ${isLocalHumanTurn ? `<span class="draft-hotkey">[${idx + 1}]</span>` : ''}
                          <div class="svg-badge" style="width:66px; height:66px; background:${catStyle.bg}; color:${catStyle.text};">
                            ${getCardIconSvg(c.id)}
                          </div>
                          <span class="mini-pill" style="background:${catStyle.bg}; color:${catStyle.text};">${localizeCategory(c.category)}</span>
                          <h3 class="card-title">${localizeCardName(c)}</h3>
                          <p class="card-desc">${localizeCardDesc(c)}</p>
                          ${
                            replacesNames
                              ? `<span class="mini-pill" style="background:#FFE3E6;">${t('draft.replaces', { names: replacesNames })}</span>`
                              : ''
                          }
                          ${isLockedWinner ? `<div class="added-stamp">${t('draft.addedBadge')}</div>` : ''}
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `
          }

          <div class="draft-footer-bar">
            <div class="draft-stack-group">
              <span class="draft-stack-label">${t('draft.stackLabel', { count: activeCards.length })}</span>
              ${
                activeCards.length === 0
                  ? `<span class="draft-stack-empty">${t('draft.stackEmpty')}</span>`
                  : activeCards
                      .map((c) => {
                        const cs = CHAOS_CATEGORY_COLORS[c.category];
                        return `<span class="draft-stack-chip" style="background:${cs.bg}; color:${cs.text};">${getCardIconSvg(c.id)}<span>${localizeCardName(c)}</span></span>`;
                      })
                      .join('')
              }
            </div>
            ${
              ds.stage === 'PICKING' && !isLocalHumanTurn
                ? `<span class="draft-status-pill" style="background:#E6F7FF;"><span class="draft-status-dot" style="background:${winnerPal.css};"></span>${t('draft.waiting', { name: winnerSlot.name.toUpperCase() })}</span>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    // Mount live 3D in-game softbody slimes during lottery stages; unmount on card pick stages
    if (isLottery) {
      const entries: WardrobePreviewEntry[] = [];
      ds.eligiblePlayerIds.forEach((pid) => {
        const el = container.querySelector<HTMLElement>(`[data-lottery-slime-3d="${pid}"]`);
        if (!el) return;
        const slot = this.match.settings.players[pid];
        const pal = getSlotPalette(slot, pid);
        const isDimmed = ds.stage === 'LOTTERY_REVEAL' && pid !== ds.winnerPlayerId;
        entries.push({
          kind: 'slime',
          key: `lottery:${pid}`,
          element: el,
          colorHex: pal.hex,
          colorCss: pal.css,
          hatId: sanitizeCosmeticHatId(slot?.hatId),
          eyeId: sanitizeEyeStyleId(slot?.eyeId),
          excited: false,
          dimmed: isDimmed,
          spin: false,
        });
      });
      this.slime3D.mount(entries);
      if (ds.stage === 'LOTTERY_REVEAL') {
        const revealKey = `${this.match.currentRoundIndex}:${ds.winnerPlayerId}:${ds.offeredCards.map((o) => o.card.id).join(',')}`;
        if (revealKey !== this.lastRevealGulpKey) {
          this.lastRevealGulpKey = revealKey;
          this.slime3D.triggerGulp(`lottery:${ds.winnerPlayerId}`);
        }
      } else {
        this.lastRevealGulpKey = '';
      }
    } else {
      this.lastRevealGulpKey = '';
      this.slime3D.unmount();
    }

    // Wire clicks for local human pickers only (remote players pick on their own screen/controller)
    if (ds.stage === 'PICKING' && winnerSlot.input !== 'bot' && winnerSlot.input !== 'remote') {
      container.querySelectorAll<HTMLElement>('[data-draft-idx]').forEach((el) => {
        el.addEventListener('click', () => {
          const idx = Number(el.dataset.draftIdx);
          this.match.selectDraftCard(idx);
        });
      });
    }
  }
}
