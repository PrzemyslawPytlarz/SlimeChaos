import {
  localizeCardName,
  localizeCategory,
  localizeMapName,
  localizeModeName,
} from '../core/contentI18n';
import { t } from '../core/i18n';
import { CHAOS_CATEGORY_COLORS, ChaosCategory } from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { bindArcadeSelects, closeActiveArcadeSelect, renderArcadeSelectHtml } from './ArcadeSelect';

const DEV_CATEGORIES: Array<'ALL' | ChaosCategory> = [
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

export class DevPanel {
  private open = false;
  private selectedModeId = 'sumo_knockout';
  private selectedMapId = 'floating_courtyard';
  private selectedCardIds: Set<string> = new Set();
  private categoryFilter: 'ALL' | ChaosCategory = 'ALL';

  constructor(
    private readonly match: MatchManager,
    private readonly container: HTMLElement
  ) {}

  public isOpen(): boolean {
    return this.open;
  }

  public toggle(): void {
    this.open = !this.open;
    if (this.open) {
      this.selectedModeId = this.match.currentModeId;
      this.selectedMapId = this.match.currentMapId;
      this.selectedCardIds = new Set(this.match.draftManager.getActiveCardIds());
    }
    this.render();
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    this.render();
  }

  public render(): void {
    closeActiveArcadeSelect();
    if (!this.open) {
      this.container.innerHTML = '';
      return;
    }

    const reg = this.match.registry;
    const cards = reg.cards.filter(
      (c) => this.categoryFilter === 'ALL' || c.category === this.categoryFilter
    );

    this.container.innerHTML = `
      <div class="dev-drawer">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <h3 style="margin:0; font-size:20px; font-weight:900;">${t('menu.devSandbox')}</h3>
          <button class="btn btn-sm btn-coral" data-dev="close">${t('pause.close')}</button>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div>
            <label style="font-size:11px; font-weight:900; display:block; margin-bottom:3px;">${t('lobby.modePool').toUpperCase()} (20)</label>
            ${renderArcadeSelectHtml({
              dataAttr: 'data-dev="mode"',
              value: this.selectedModeId,
              options: reg.modes.map((m) => ({ value: m.id, label: localizeModeName(m) })),
            })}
          </div>
          <div>
            <label style="font-size:11px; font-weight:900; display:block; margin-bottom:3px;">${t('lobby.mapPool').toUpperCase()} (12)</label>
            ${renderArcadeSelectHtml({
              dataAttr: 'data-dev="map"',
              value: this.selectedMapId,
              options: reg.maps.map((m) => ({ value: m.id, label: localizeMapName(m) })),
            })}
          </div>
        </div>

        <div style="display:flex; align-items:center; justify-content:space-between;">
          <span style="font-size:12px; font-weight:900;">${t('draft.stackLabel', { count: this.selectedCardIds.size })}</span>
          <button class="btn btn-sm btn-white" data-dev="clear-cards">${t('settings.resetProfile')}</button>
        </div>

        <div class="tag-row">
          ${DEV_CATEGORIES.map(
            (cat) => `
              <button
                class="btn btn-sm ${this.categoryFilter === cat ? 'btn-dark' : 'btn-white'}"
                style="padding:4px 8px; font-size:10px;"
                data-dev-cat="${cat}"
              >${localizeCategory(cat)}</button>
            `
          ).join('')}
        </div>

        <div class="dev-cards-scroll">
          ${cards
            .map((c) => {
              const active = this.selectedCardIds.has(c.id);
              const cs = CHAOS_CATEGORY_COLORS[c.category];
              return `
                <button class="dev-card-chip ${active ? 'active' : ''}" data-dev-card="${c.id}">
                  <span style="width:10px; height:10px; border-radius:99px; background:${cs.bg}; border:1.5px solid var(--border); flex-shrink:0;"></span>
                  <span>#${c.number} ${localizeCardName(c)}</span>
                </button>
              `;
            })
            .join('')}
        </div>

        <div style="display:flex; gap:8px;">
          <button class="btn btn-green" style="flex:1;" data-dev="launch">${t('lobby.startMatch')}</button>
          <button class="btn btn-cyan" data-dev="restart">${t('summary.playAgain')}</button>
        </div>
      </div>
    `;

    this.container.querySelector('[data-dev="close"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.close();
    });

    bindArcadeSelects(this.container, '[data-dev="mode"]', (_el, nextVal) => {
      this.selectedModeId = nextVal;
      this.match.audio.playUiClick();
    });

    bindArcadeSelects(this.container, '[data-dev="map"]', (_el, nextVal) => {
      this.selectedMapId = nextVal;
      this.match.audio.playUiClick();
    });

    this.container.querySelector('[data-dev="clear-cards"]')?.addEventListener('click', () => {
      this.selectedCardIds.clear();
      this.match.audio.playUiClick();
      this.render();
    });

    this.container.querySelectorAll<HTMLElement>('[data-dev-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.categoryFilter = btn.dataset.devCat as 'ALL' | ChaosCategory;
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLElement>('[data-dev-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.devCard!;
        if (this.selectedCardIds.has(id)) this.selectedCardIds.delete(id);
        else this.selectedCardIds.add(id);
        this.match.audio.playUiClick();
        this.render();
      });
    });

    this.container.querySelector('[data-dev="launch"]')?.addEventListener('click', () => {
      this.match.audio.playCardReveal();
      this.match.launchSandbox(this.selectedModeId, this.selectedMapId, [...this.selectedCardIds]);
      this.close();
    });

    this.container.querySelector('[data-dev="restart"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      if (this.match.isSandboxMode) {
        this.match.restartSandboxRound();
      } else {
        this.match.launchSandbox(this.selectedModeId, this.selectedMapId, [...this.selectedCardIds]);
      }
      this.close();
    });
  }
}
