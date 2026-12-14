import { t } from '../core/i18n';
import { MatchManager } from '../match/MatchManager';

export interface MainMenuActions {
  onPlayLocal: () => void;
  onHostOnline: () => void;
  onJoinOnline: () => void;
  onOpenCodex: () => void;
  onOpenSettings: () => void;
}

export class MainMenuUI {
  constructor(
    private readonly match: MatchManager,
    private readonly actions: MainMenuActions
  ) {}

  public render(container: HTMLElement): void {
    container.innerHTML = `
      <div class="screen">
        <div class="menu-card">
          <h1 class="game-logo">Slime Chaos</h1>
          <p class="game-tagline">${t('menu.tagline')}</p>

          <div class="menu-actions">
            <button class="btn btn-lg btn-coral" data-action="play">${t('menu.playLocal')}</button>
            <div class="menu-online-row">
              <button class="btn btn-md btn-green" data-action="host">${t('menu.hostOnline')}</button>
              <button class="btn btn-md btn-purple" data-action="join">${t('menu.joinRoom')}</button>
            </div>
            <div class="menu-online-row">
              <button class="btn btn-md btn-cyan" data-action="codex">${t('menu.codex')}</button>
              <button class="btn btn-md btn-white" data-action="settings">${t('menu.settings')}</button>
            </div>
          </div>

          <div class="tag-row" style="justify-content:center; margin-top:4px;">
            <span class="mini-pill">${t('menu.tagLocal')}</span>
            <span class="mini-pill">${t('menu.tagOnline')}</span>
            <span class="mini-pill">${t('menu.tagPhones')}</span>
          </div>

          <div class="menu-footer">
            ${t('menu.footer')}
          </div>
        </div>
      </div>
    `;

    container.querySelector('[data-action="play"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.actions.onPlayLocal();
    });
    container.querySelector('[data-action="host"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.actions.onHostOnline();
    });
    container.querySelector('[data-action="join"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.actions.onJoinOnline();
    });
    container.querySelector('[data-action="codex"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.actions.onOpenCodex();
    });
    container.querySelector('[data-action="settings"]')?.addEventListener('click', () => {
      this.actions.onOpenSettings();
    });
  }
}
