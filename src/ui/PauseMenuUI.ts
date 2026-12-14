import { AudioManager } from '../core/AudioManager';
import { MusicManager } from '../core/MusicManager';
import { getLanguage, setLanguage, SUPPORTED_LANGUAGES, t } from '../core/i18n';
import {
  BindingProfileId,
  formatGamepadButton,
  formatKeyCode,
  GamepadActionKey,
  inputBindings,
  KeyboardActionKey,
} from '../core/InputBindings';
import { InputProvider } from '../player/InputProvider';

export interface PauseMenuContext {
  canReturnToLobby: boolean;
  canReturnToCodex?: boolean;
  isRemoteClient: boolean;
  isMainMenu: boolean;
}

export interface PauseMenuCallbacks {
  getContext: () => PauseMenuContext;
  onReturnToLobby: () => void;
  onReturnToCodex?: () => void;
  onGoToMainMenu: () => void;
  onOpenChange: (open: boolean) => void;
}

type PauseView = 'closed' | 'menu' | 'settings';
type SettingsTab = 'general' | 'controls';
type ConfirmTarget = 'none' | 'lobby' | 'menu';

type CaptureTarget =
  | { kind: 'keyboard'; profile: 'keyboardP1' | 'keyboardP2'; action: KeyboardActionKey }
  | { kind: 'gamepad'; action: GamepadActionKey }
  | null;

const KB_ACTION_ROWS: readonly { key: KeyboardActionKey; labelKey: Parameters<typeof t>[0] }[] = [
  { key: 'up', labelKey: 'settings.actionUp' },
  { key: 'down', labelKey: 'settings.actionDown' },
  { key: 'left', labelKey: 'settings.actionLeft' },
  { key: 'right', labelKey: 'settings.actionRight' },
  { key: 'jump', labelKey: 'settings.actionJump' },
  { key: 'action', labelKey: 'settings.actionAction' },
];

const GP_ACTION_ROWS: readonly { key: GamepadActionKey; labelKey: Parameters<typeof t>[0] }[] = [
  { key: 'jump', labelKey: 'settings.actionJump' },
  { key: 'action', labelKey: 'settings.actionAction' },
  { key: 'pause', labelKey: 'settings.actionPause' },
];

export class PauseMenuUI {
  private view: PauseView = 'closed';
  private standaloneSettings = false;
  private activeSettingsTab: SettingsTab = 'general';
  private activeControlsProfile: BindingProfileId = 'keyboardP1';
  private confirmTarget: ConfirmTarget = 'none';
  private captureTarget: CaptureTarget = null;
  private lastGamepadCount = -1;

  constructor(
    private readonly root: HTMLElement,
    private readonly audio: AudioManager,
    private readonly inputProvider: InputProvider,
    private readonly callbacks: PauseMenuCallbacks,
    private readonly music?: MusicManager
  ) {}

  public isOpen(): boolean {
    return this.view !== 'closed';
  }

  public isCapturingInput(): boolean {
    return this.captureTarget !== null;
  }

  public openPause(): void {
    const ctx = this.callbacks.getContext();
    if (ctx.isMainMenu) {
      this.openSettings(true);
      return;
    }
    this.stopCapture();
    this.confirmTarget = 'none';
    this.standaloneSettings = false;
    this.view = 'menu';
    this.audio.playUiClick();
    this.callbacks.onOpenChange(true);
    this.render();
  }

  public openSettings(standalone = false): void {
    this.stopCapture();
    this.confirmTarget = 'none';
    this.standaloneSettings = standalone;
    this.view = 'settings';
    this.audio.playUiClick();
    this.callbacks.onOpenChange(true);
    this.render();
  }

  public close(): void {
    if (this.view === 'closed') return;
    this.stopCapture();
    this.confirmTarget = 'none';
    this.view = 'closed';
    this.root.innerHTML = '';
    this.callbacks.onOpenChange(false);
  }

  /**
   * Handles Escape key press. Returns true if consumed by PauseMenuUI.
   */
  public handleEscape(): boolean {
    if (this.captureTarget) {
      this.stopCapture();
      this.audio.playUiClick();
      this.render();
      return true;
    }
    if (this.view === 'closed') return false;
    if (this.confirmTarget !== 'none') {
      this.confirmTarget = 'none';
      this.audio.playUiClick();
      this.render();
      return true;
    }
    if (this.view === 'settings' && !this.standaloneSettings) {
      this.view = 'menu';
      this.audio.playUiClick();
      this.render();
      return true;
    }
    this.audio.playUiClick();
    this.close();
    return true;
  }

  /**
   * Called once per animation frame before `inputProvider.endTick()`.
   * Handles gamepad button capture during rebinding AND gamepad Pause toggle.
   */
  public tickGamepad(): void {
    if (this.captureTarget?.kind === 'gamepad') {
      const pressed = this.inputProvider.getNewlyPressedGamepadButton();
      if (pressed !== null) {
        inputBindings.setGamepadButton(this.captureTarget.action, pressed);
        this.audio.playCardReveal();
        this.stopCapture();
        this.render();
      }
      return;
    }

    if (this.view === 'settings' && this.activeSettingsTab === 'controls' && this.activeControlsProfile === 'gamepad') {
      const count = this.inputProvider.getConnectedGamepadCount();
      if (count !== this.lastGamepadCount) {
        this.lastGamepadCount = count;
        this.render();
      }
    }

    if (this.inputProvider.isGamepadPauseNewlyPressed()) {
      if (this.isOpen()) {
        this.handleEscape();
      } else if (!this.callbacks.getContext().isMainMenu) {
        this.openPause();
      }
    }
  }

  private startKeyboardCapture(profile: 'keyboardP1' | 'keyboardP2', action: KeyboardActionKey): void {
    this.captureTarget = { kind: 'keyboard', profile, action };
    this.inputProvider.setKeyCaptureHandler((code) => {
      if (code === 'Escape') {
        this.stopCapture();
        this.audio.playUiClick();
        this.render();
        return;
      }
      // Ignore standalone F1 (dev drawer) or meta keys that can break browser focus
      if (code === 'F1' || code === 'MetaLeft' || code === 'MetaRight') return;
      inputBindings.setKeyboardKey(profile, action, code);
      this.audio.playCardReveal();
      this.stopCapture();
      this.render();
    });
    this.render();
  }

  private startGamepadCapture(action: GamepadActionKey): void {
    this.captureTarget = { kind: 'gamepad', action };
    this.inputProvider.setKeyCaptureHandler((code) => {
      if (code === 'Escape') {
        this.stopCapture();
        this.audio.playUiClick();
        this.render();
      }
    });
    this.render();
  }

  private stopCapture(): void {
    this.captureTarget = null;
    this.inputProvider.setKeyCaptureHandler(null);
  }

  public render(): void {
    if (this.view === 'closed') {
      this.root.innerHTML = '';
      return;
    }

    const ctx = this.callbacks.getContext();

    if (this.confirmTarget !== 'none') {
      const isLobby = this.confirmTarget === 'lobby';
      const title = isLobby
        ? t('pause.confirmLobbyTitle')
        : ctx.isRemoteClient
          ? t('pause.confirmLeaveTitle')
          : t('pause.confirmMenuTitle');
      const body = isLobby
        ? t('pause.confirmLobbyBody')
        : ctx.isRemoteClient
          ? t('pause.confirmLeaveBody')
          : t('pause.confirmMenuBody');

      this.root.innerHTML = `
        <div class="pause-backdrop" data-pause-backdrop>
          <div class="pause-card pause-confirm-card">
            <h2 class="pause-title">${title}</h2>
            <p class="pause-sub">${body}</p>
            <div class="pause-confirm-actions">
              <button class="btn btn-md btn-white" data-pause-confirm-cancel>${t('pause.confirmCancel')}</button>
              <button class="btn btn-md btn-coral" data-pause-confirm-yes>${t('pause.confirmYes')}</button>
            </div>
          </div>
        </div>
      `;

      this.root.querySelector('[data-pause-backdrop]')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) {
          this.confirmTarget = 'none';
          this.audio.playUiClick();
          this.render();
        }
      });
      this.root.querySelector('[data-pause-confirm-cancel]')?.addEventListener('click', () => {
        this.confirmTarget = 'none';
        this.audio.playUiClick();
        this.render();
      });
      this.root.querySelector('[data-pause-confirm-yes]')?.addEventListener('click', () => {
        const target = this.confirmTarget;
        this.audio.playUiClick();
        this.close();
        if (target === 'lobby') {
          this.callbacks.onReturnToLobby();
        } else {
          this.callbacks.onGoToMainMenu();
        }
      });
      return;
    }

    if (this.view === 'menu') {
      this.root.innerHTML = `
        <div class="pause-backdrop" data-pause-backdrop>
          <div class="pause-card">
            <div class="pause-header-centered">
              <h2 class="pause-title">${t('pause.title')}</h2>
              <div class="pause-live-pill">${t('pause.liveNote')}</div>
            </div>

            <div class="pause-menu-stack">
              <button class="btn btn-lg btn-green" data-pause-resume>${t('pause.resume')}</button>
              <button class="btn btn-md btn-cyan" data-pause-settings>${t('pause.settings')}</button>
              ${
                ctx.canReturnToCodex
                  ? `<button class="btn btn-md btn-gold" data-pause-codex>${t('hud.backToCodex')}</button>`
                  : ctx.canReturnToLobby
                    ? `<button class="btn btn-md btn-gold" data-pause-lobby>${t('pause.returnLobby')}</button>`
                    : ''
              }
              <button class="btn btn-md btn-coral" data-pause-exit>
                ${ctx.isRemoteClient ? t('pause.leaveRoom') : t('pause.mainMenu')}
              </button>
            </div>

            <div class="pause-footer-hint">${t('pause.escHint')}</div>
          </div>
        </div>
      `;

      this.root.querySelector('[data-pause-backdrop]')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) {
          this.audio.playUiClick();
          this.close();
        }
      });
      this.root.querySelector('[data-pause-resume]')?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.close();
      });
      this.root.querySelector('[data-pause-settings]')?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.view = 'settings';
        this.render();
      });
      this.root.querySelector('[data-pause-codex]')?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.close();
        this.callbacks.onReturnToCodex?.();
      });
      this.root.querySelector('[data-pause-lobby]')?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.confirmTarget = 'lobby';
        this.render();
      });
      this.root.querySelector('[data-pause-exit]')?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.confirmTarget = 'menu';
        this.render();
      });
      return;
    }

    // Settings view
    const muted = this.audio.isMuted();
    const volPct = Math.round(this.audio.getVolume() * 100);
    const musicVolPct = this.music ? Math.round(this.music.getVolume() * 100) : 45;
    const currentLang = getLanguage();
    const bindings = inputBindings.get();
    const padCount = this.inputProvider.getConnectedGamepadCount();
    this.lastGamepadCount = padCount;

    const generalHtml = `
      <div class="settings-section">
        <div class="settings-section-title">${t('settings.audioSection')}</div>
        <div class="settings-audio-row">
          <div class="settings-row-label">${t('settings.sfxLabel')}</div>
          <div style="display:flex; align-items:center; gap:8px;">
            <button class="btn btn-sm ${muted ? 'btn-coral' : 'btn-green'}" data-set-mute>
              ${muted ? t('settings.sfxOff') : t('settings.sfxOn')}
            </button>
            <button class="btn btn-sm btn-white" data-set-test-sfx ${muted ? 'disabled' : ''}>
              ${t('settings.testSound')}
            </button>
          </div>
        </div>

        <div class="settings-slider-row">
          <div class="settings-slider-top">
            <span class="settings-row-label">${t('settings.volumeLabel')}</span>
            <span class="settings-vol-badge" data-vol-label>${volPct}%</span>
          </div>
          <div class="slider-track-shell is-orange ${muted ? 'is-disabled' : ''}" style="--slider-pct:${volPct}%;">
            <div class="slider-track-rail"><div class="slider-track-fill"></div></div>
            <input
              type="range"
              class="arcade-range"
              min="0"
              max="100"
              step="5"
              value="${volPct}"
              data-set-volume
              ${muted ? 'disabled' : ''}
            />
          </div>
        </div>

        ${
          this.music
            ? `
              <div class="settings-slider-row">
                <div class="settings-slider-top">
                  <span class="settings-row-label">${t('settings.musicVolumeLabel')}</span>
                  <span class="settings-vol-badge" data-music-vol-label>${musicVolPct}%</span>
                </div>
                <div class="slider-track-shell is-cyan ${muted ? 'is-disabled' : ''}" style="--slider-pct:${musicVolPct}%;">
                  <div class="slider-track-rail"><div class="slider-track-fill"></div></div>
                  <input
                    type="range"
                    class="arcade-range"
                    min="0"
                    max="100"
                    step="5"
                    value="${musicVolPct}"
                    data-set-music-volume
                    ${muted ? 'disabled' : ''}
                  />
                </div>
              </div>
            `
            : ''
        }
      </div>

      <div class="settings-section">
        <div class="settings-section-title">${t('settings.languageSection')}</div>
        <div class="settings-section-hint">${t('settings.languageHint')}</div>
        <div class="settings-lang-grid">
          ${SUPPORTED_LANGUAGES.map(
            (lang) => `
              <button
                class="settings-lang-btn ${currentLang === lang.code ? 'active' : ''}"
                data-set-lang="${lang.code}"
              >
                <span class="settings-lang-code">${lang.shortLabel}</span>
                <span class="settings-lang-name">${lang.nativeName}</span>
              </button>
            `
          ).join('')}
        </div>
      </div>
    `;

    const controlsHtml = `
      <div class="settings-profile-tabs">
        <button class="tab-btn ${this.activeControlsProfile === 'keyboardP1' ? 'active' : ''}" data-ctrl-profile="keyboardP1">
          ${t('settings.profileP1')}
        </button>
        <button class="tab-btn ${this.activeControlsProfile === 'keyboardP2' ? 'active' : ''}" data-ctrl-profile="keyboardP2">
          ${t('settings.profileP2')}
        </button>
        <button class="tab-btn ${this.activeControlsProfile === 'gamepad' ? 'active' : ''}" data-ctrl-profile="gamepad">
          ${t('settings.profileGamepad')}
        </button>
      </div>

      ${
        this.activeControlsProfile === 'gamepad'
          ? `
            <div class="settings-gamepad-banner ${padCount > 0 ? 'connected' : ''}">
              ${padCount > 0 ? t('settings.gamepadConnected', { count: padCount }) : t('settings.noGamepad')}
            </div>

            <div class="settings-bind-list">
              <div class="settings-bind-row">
                <span class="settings-bind-label">${t('settings.gamepadStick')}</span>
                <div class="settings-stick-toggle">
                  <button
                    class="btn btn-sm ${bindings.gamepad.stick === 'left' ? 'btn-gold' : 'btn-white'}"
                    data-gp-stick="left"
                  >${t('settings.stickLeft')}</button>
                  <button
                    class="btn btn-sm ${bindings.gamepad.stick === 'right' ? 'btn-gold' : 'btn-white'}"
                    data-gp-stick="right"
                  >${t('settings.stickRight')}</button>
                </div>
              </div>

              ${GP_ACTION_ROWS.map((row) => {
                const isCapturing =
                  this.captureTarget?.kind === 'gamepad' && this.captureTarget.action === row.key;
                return `
                  <div class="settings-bind-row">
                    <span class="settings-bind-label">${t(row.labelKey)}</span>
                    <button
                      class="settings-bind-btn ${isCapturing ? 'capturing' : ''}"
                      data-rebind-gp="${row.key}"
                    >
                      ${isCapturing ? t('settings.pressButton') : formatGamepadButton(bindings.gamepad[row.key])}
                    </button>
                  </div>
                `;
              }).join('')}
            </div>
            <div class="settings-section-hint">${t('settings.gamepadNote')}</div>
          `
          : `
            <div class="settings-bind-list">
              ${KB_ACTION_ROWS.map((row) => {
                const prof = this.activeControlsProfile as 'keyboardP1' | 'keyboardP2';
                const isCapturing =
                  this.captureTarget?.kind === 'keyboard' &&
                  this.captureTarget.profile === prof &&
                  this.captureTarget.action === row.key;
                return `
                  <div class="settings-bind-row">
                    <span class="settings-bind-label">${t(row.labelKey)}</span>
                    <button
                      class="settings-bind-btn ${isCapturing ? 'capturing' : ''}"
                      data-rebind-kb="${row.key}"
                    >
                      ${isCapturing ? t('settings.pressKey') : formatKeyCode(bindings[prof][row.key])}
                    </button>
                  </div>
                `;
              }).join('')}
            </div>
            <div class="settings-section-hint">${t('settings.swapHint')}</div>
          `
      }

      <div class="settings-controls-footer">
        <button class="btn btn-sm btn-white" data-ctrl-reset>${t('settings.resetProfile')}</button>
      </div>
    `;

    this.root.innerHTML = `
      <div class="pause-backdrop" data-pause-backdrop>
        <div class="pause-card pause-settings-card">
          <div class="pause-settings-header">
            <h2 class="pause-title" style="margin:0;">${t('settings.title')}</h2>
            <button class="btn btn-sm btn-white" data-settings-back>
              ${this.standaloneSettings ? t('pause.close') : t('pause.back')}
            </button>
          </div>

          <div class="settings-main-tabs">
            <button class="tab-btn ${this.activeSettingsTab === 'general' ? 'active' : ''}" data-settings-tab="general">
              ${t('settings.tabGeneral')}
            </button>
            <button class="tab-btn ${this.activeSettingsTab === 'controls' ? 'active' : ''}" data-settings-tab="controls">
              ${t('settings.tabControls')}
            </button>
          </div>

          <div class="settings-body">
            ${this.activeSettingsTab === 'general' ? generalHtml : controlsHtml}
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('[data-pause-backdrop]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget && !this.captureTarget) {
        this.audio.playUiClick();
        if (this.standaloneSettings) {
          this.close();
        } else {
          this.view = 'menu';
          this.render();
        }
      }
    });

    this.root.querySelector('[data-settings-back]')?.addEventListener('click', () => {
      this.stopCapture();
      this.audio.playUiClick();
      if (this.standaloneSettings) {
        this.close();
      } else {
        this.view = 'menu';
        this.render();
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.stopCapture();
        this.audio.playUiClick();
        this.activeSettingsTab = (btn.dataset.settingsTab as SettingsTab) || 'general';
        this.render();
      });
    });

    // Audio controls
    this.root.querySelector('[data-set-mute]')?.addEventListener('click', () => {
      this.audio.toggleMute();
      this.render();
    });

    this.root.querySelector('[data-set-test-sfx]')?.addEventListener('click', () => {
      this.audio.playCardReveal();
    });

    const volSlider = this.root.querySelector<HTMLInputElement>('[data-set-volume]');
    const volLabel = this.root.querySelector<HTMLElement>('[data-vol-label]');
    volSlider?.addEventListener('input', () => {
      const pct = Number(volSlider.value);
      volSlider.closest<HTMLElement>('.slider-track-shell')?.style.setProperty('--slider-pct', `${pct}%`);
      this.audio.setVolume(pct / 100);
      if (volLabel) volLabel.textContent = `${pct}%`;
    });
    volSlider?.addEventListener('change', () => {
      this.audio.playUiClick();
    });

    const musicSlider = this.root.querySelector<HTMLInputElement>('[data-set-music-volume]');
    const musicLabel = this.root.querySelector<HTMLElement>('[data-music-vol-label]');
    musicSlider?.addEventListener('input', () => {
      const pct = Number(musicSlider.value);
      musicSlider.closest<HTMLElement>('.slider-track-shell')?.style.setProperty('--slider-pct', `${pct}%`);
      this.music?.setVolume(pct / 100);
      if (musicLabel) musicLabel.textContent = `${pct}%`;
    });

    // Language picker
    this.root.querySelectorAll<HTMLButtonElement>('[data-set-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lang = btn.dataset.setLang as 'en' | 'pl' | 'de' | 'es';
        if (lang) {
          setLanguage(lang);
          this.audio.playCardReveal();
          this.render();
        }
      });
    });

    // Controls sub-tabs
    this.root.querySelectorAll<HTMLButtonElement>('[data-ctrl-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.stopCapture();
        this.audio.playUiClick();
        this.activeControlsProfile = (btn.dataset.ctrlProfile as BindingProfileId) || 'keyboardP1';
        this.render();
      });
    });

    // Keyboard rebind buttons
    this.root.querySelectorAll<HTMLButtonElement>('[data-rebind-kb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.rebindKb as KeyboardActionKey;
        const prof = this.activeControlsProfile as 'keyboardP1' | 'keyboardP2';
        this.audio.playUiClick();
        this.startKeyboardCapture(prof, action);
      });
    });

    // Gamepad stick toggle
    this.root.querySelectorAll<HTMLButtonElement>('[data-gp-stick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stick = btn.dataset.gpStick === 'right' ? 'right' : 'left';
        this.stopCapture();
        inputBindings.setGamepadStick(stick);
        this.audio.playUiClick();
        this.render();
      });
    });

    // Gamepad rebind buttons
    this.root.querySelectorAll<HTMLButtonElement>('[data-rebind-gp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.rebindGp as GamepadActionKey;
        this.audio.playUiClick();
        this.startGamepadCapture(action);
      });
    });

    // Reset profile defaults
    this.root.querySelector('[data-ctrl-reset]')?.addEventListener('click', () => {
      this.stopCapture();
      inputBindings.resetProfile(this.activeControlsProfile);
      this.audio.playUiClick();
      this.render();
    });
  }
}
