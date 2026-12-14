import {
  localizeActionLabel,
  localizeCardDesc,
  localizeCardName,
  localizeCategory,
  localizeMapDesc,
  localizeMapName,
  localizeModeDesc,
  localizeModeName,
} from '../core/contentI18n';
import { getLanguage, t } from '../core/i18n';
import { CodexItemKind } from '../core/CodexPreferences';
import {
  CHAOS_CATEGORY_COLORS,
  ChaosCategory,
} from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { DioramaPreviewRenderer } from './DioramaPreviewRenderer';
import { getCardIconSvg, getModeIconSvg } from './icons';

type CodexTab = 'modes' | 'maps' | 'cards';

const CARD_CATEGORIES: Array<'ALL' | ChaosCategory> = [
  'ALL',
  'PHYSICS',
  'MOVEMENT',
  'SIZE',
  'COMBAT',
  'HAZARD',
  'RULE',
  'CHAOS',
  'VISUAL',
];

export class ContentCodexUI {
  private activeTab: CodexTab = 'modes';
  private lastRenderedTab: CodexTab | null = null;
  private savedScrollTop = 0;
  private showLikedOnly = false;
  private cardCategory: 'ALL' | ChaosCategory = 'ALL';
  private dioramaRenderer = new DioramaPreviewRenderer();

  constructor(private readonly match: MatchManager) {}

  public unmount(): void {
    this.dioramaRenderer.unmount();
  }

  public render(container: HTMLElement): void {
    const prevScroller = container.querySelector<HTMLElement>('.screen-scroll');
    const restoreScrollTop =
      this.lastRenderedTab === this.activeTab
        ? prevScroller
          ? prevScroller.scrollTop
          : this.savedScrollTop
        : 0;
    this.savedScrollTop = restoreScrollTop;
    this.lastRenderedTab = this.activeTab;
    this.dioramaRenderer.unmount();

    const reg = this.match.registry;
    const codex = this.match.codex;
    const kind: CodexItemKind = this.activeTab;

    const likedModes = codex.getLikedCount(0, 'modes', reg.getAllModeIds());
    const likedMaps = codex.getLikedCount(0, 'maps', reg.getAllMapIds());
    const likedCards = codex.getLikedCount(0, 'cards', reg.getAllCardIds());

    container.innerHTML = `
      <div class="screen screen-scroll">
        <div class="codex-shell">
          <div class="codex-header">
            <div style="display:flex; align-items:center; gap:12px;">
              <button class="btn btn-sm btn-white" data-act="back">${t('codex.back')}</button>
              <h2 style="margin:0; font-size:24px; font-weight:900;">${t('codex.title')}</h2>
            </div>

            <div class="codex-tabs">
              <button class="tab-btn ${this.activeTab === 'modes' ? 'active' : ''}" data-tab="modes">
                ${t('codex.modes', { liked: likedModes, total: reg.modes.length })}
              </button>
              <button class="tab-btn ${this.activeTab === 'maps' ? 'active' : ''}" data-tab="maps">
                ${t('codex.maps', { liked: likedMaps, total: reg.maps.length })}
              </button>
              <button class="tab-btn ${this.activeTab === 'cards' ? 'active' : ''}" data-tab="cards">
                ${t('codex.cards', { liked: likedCards, total: reg.cards.length })}
              </button>
            </div>
          </div>

          <div class="codex-header" style="padding:10px 16px; flex-direction:column; align-items:stretch; gap:8px;">
            <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">
              <div class="codex-filter-bar">
                <button class="btn btn-sm btn-green" data-act="like-all">${t('codex.likeAll')}</button>
                <button class="btn btn-sm btn-white" data-act="clear-tab">${t('codex.clearTab')}</button>
                <button class="btn btn-sm ${this.showLikedOnly ? 'btn-gold' : 'btn-white'}" data-act="toggle-filter">
                  ${this.showLikedOnly ? t('codex.showLiked') : t('codex.showAll')}
                </button>
              </div>

              ${
                this.activeTab === 'cards'
                  ? `<div class="codex-filter-bar">
                      ${CARD_CATEGORIES.map(
                        (cat) => `
                          <button
                            class="btn btn-sm ${this.cardCategory === cat ? 'btn-dark' : 'btn-white'}"
                            data-cat="${cat}"
                          >${localizeCategory(cat)}</button>
                        `
                      ).join('')}
                    </div>`
                  : ''
              }
            </div>

            <div style="font-size:13px; font-weight:700; color:var(--ink-muted); line-height:1.3;">
              ${
                this.activeTab === 'maps'
                  ? t('codex.mapsHint')
                  : this.activeTab === 'cards'
                    ? t('codex.cardsHint')
                    : t('codex.modesHint')
              }
            </div>
          </div>

          <div class="codex-grid ${this.activeTab === 'maps' ? 'maps-grid' : ''}" id="codex-grid-body">
            ${this.renderGridBody()}
          </div>
        </div>
      </div>
    `;

    // Wire header actions
    container.querySelector('[data-act="back"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.savedScrollTop = 0;
      this.unmount();
      this.match.goToMainMenu();
    });

    container.querySelectorAll<HTMLElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.match.audio.playUiClick();
        this.activeTab = btn.dataset.tab as CodexTab;
        this.render(container);
      });
    });

    container.querySelector('[data-act="like-all"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      codex.likeAll(0, kind);
      this.render(container);
    });

    container.querySelector('[data-act="clear-tab"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      const allIds =
        kind === 'modes'
          ? reg.getAllModeIds()
          : kind === 'maps'
            ? reg.getAllMapIds()
            : reg.getAllCardIds();
      codex.clearTab(0, kind, allIds);
      this.render(container);
    });

    container.querySelector('[data-act="toggle-filter"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.showLikedOnly = !this.showLikedOnly;
      this.render(container);
    });

    container.querySelectorAll<HTMLElement>('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.match.audio.playUiClick();
        this.cardCategory = btn.dataset.cat as 'ALL' | ChaosCategory;
        this.render(container);
      });
    });

    // Wire individual card like toggles & live sandbox launch buttons
    container.querySelectorAll<HTMLElement>('[data-toggle-like]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleLike!;
        this.match.audio.playUiClick();
        codex.toggleLiked(0, kind, id);
        this.render(container);
      });
    });

    const captureScrollBeforeTest = () => {
      const scroller = container.querySelector<HTMLElement>('.screen-scroll');
      this.savedScrollTop = scroller ? scroller.scrollTop : 0;
    };

    container.querySelectorAll<HTMLElement>('[data-try-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        captureScrollBeforeTest();
        this.match.audio.playCardReveal();
        this.unmount();
        this.match.launchSandbox(btn.dataset.tryMode!, 'floating_courtyard', [], true);
      });
    });

    container.querySelectorAll<HTMLElement>('[data-try-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        captureScrollBeforeTest();
        this.match.audio.playCardReveal();
        this.unmount();
        this.match.launchSandbox('sumo_knockout', btn.dataset.tryMap!, [], true);
      });
    });

    container.querySelectorAll<HTMLElement>('[data-try-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        captureScrollBeforeTest();
        this.match.audio.playCardReveal();
        this.unmount();
        this.match.launchSandbox('sumo_knockout', 'floating_courtyard', [btn.dataset.tryCard!], true);
      });
    });

    // Mount live spinning 3D diorama previews on the Maps tab!
    if (this.activeTab === 'maps') {
      const previewEntries: Array<{ element: HTMLElement; meta: (typeof reg.maps)[number] }> = [];
      container.querySelectorAll<HTMLElement>('[data-diorama-map]').forEach((el) => {
        const meta = reg.getMap(el.dataset.dioramaMap!);
        if (meta) previewEntries.push({ element: el, meta });
      });
      this.dioramaRenderer.mount(previewEntries);
    }

    if (restoreScrollTop > 0) {
      const nextScroller = container.querySelector<HTMLElement>('.screen-scroll');
      if (nextScroller) {
        nextScroller.scrollTop = restoreScrollTop;
        requestAnimationFrame(() => {
          nextScroller.scrollTop = restoreScrollTop;
        });
      }
    }
  }

  private renderGridBody(): string {
    const reg = this.match.registry;
    const codex = this.match.codex;

    if (this.activeTab === 'modes') {
      const list = reg.modes.filter(
        (m) => !this.showLikedOnly || codex.isLiked(0, 'modes', m.id)
      );
      const isEn = getLanguage() === 'en';
      return list
        .map((m) => {
          const liked = codex.isLiked(0, 'modes', m.id);
          const actionText = m.actionSpec ? localizeActionLabel(m.actionSpec.label) : t('vote.moveJump');
          return `
            <div class="showcase-card ${liked ? '' : 'unliked'}">
              <div class="showcase-top">
                <div class="svg-badge" style="background:${m.accentColor};">${getModeIconSvg(m.id)}</div>
                <div>
                  <h3 class="card-title">${localizeModeName(m)}</h3>
                  <div class="tag-row" style="margin-top:4px;">
                    <span class="mini-pill" style="background:${m.actionSpec ? '#FFB703' : '#E2F8EE'};">${actionText}</span>
                  </div>
                </div>
              </div>
              <p class="card-desc">${localizeModeDesc(m)}${isEn ? `<br/><span style="color:var(--ink);">${m.rulesSummary}</span>` : ''}</p>
              <div class="card-actions-row">
                <button class="like-toggle ${liked ? 'liked' : 'off'}" data-toggle-like="${m.id}">
                  ${liked ? t('codex.liked') : t('codex.off')}
                </button>
                <button class="btn btn-sm btn-gold" data-try-mode="${m.id}">${t('codex.tryMode')}</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    if (this.activeTab === 'maps') {
      const list = reg.maps.filter(
        (m) => !this.showLikedOnly || codex.isLiked(0, 'maps', m.id)
      );
      return list
        .map((m) => {
          const liked = codex.isLiked(0, 'maps', m.id);
          return `
            <div class="showcase-card ${liked ? '' : 'unliked'}">
              <div class="diorama-viewport" data-diorama-map="${m.id}"></div>
              <h3 class="card-title">${localizeMapName(m)}</h3>
              <p class="card-desc">${localizeMapDesc(m)}</p>
              <div class="card-actions-row">
                <button class="like-toggle ${liked ? 'liked' : 'off'}" data-toggle-like="${m.id}">
                  ${liked ? t('codex.liked') : t('codex.off')}
                </button>
                <button class="btn btn-sm btn-gold" data-try-map="${m.id}">${t('codex.tryMap')}</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Chaos Cards (40)
    const list = reg.cards.filter((c) => {
      if (this.cardCategory !== 'ALL' && c.category !== this.cardCategory) return false;
      if (this.showLikedOnly && !codex.isLiked(0, 'cards', c.id)) return false;
      return true;
    });

    return list
      .map((c) => {
        const liked = codex.isLiked(0, 'cards', c.id);
        const catStyle = CHAOS_CATEGORY_COLORS[c.category];
        const num = `#${String(c.number).padStart(2, '0')}`;
        return `
          <div class="showcase-card ${liked ? '' : 'unliked'}">
            <div class="showcase-top">
              <div class="svg-badge" style="background:${catStyle.bg}; color:${catStyle.text};">${getCardIconSvg(c.id)}</div>
              <div style="flex:1;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                  <span class="mini-pill" style="background:${catStyle.bg}; color:${catStyle.text};">${localizeCategory(c.category)}</span>
                  <span style="font-weight:900; font-size:12px; color:var(--ink-muted);">${num}</span>
                </div>
                <h3 class="card-title" style="margin-top:4px;">${localizeCardName(c)}</h3>
              </div>
            </div>
            <p class="card-desc">${localizeCardDesc(c)}</p>
            <div class="card-actions-row">
              <button class="like-toggle ${liked ? 'liked' : 'off'}" data-toggle-like="${c.id}">
                ${liked ? t('codex.liked') : t('codex.off')}
              </button>
              <button class="btn btn-sm btn-gold" data-try-card="${c.id}">${t('codex.tryCard')}</button>
            </div>
          </div>
        `;
      })
      .join('');
  }
}
