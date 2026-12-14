import {
  EYE_STYLES,
  getCosmeticHatName,
  getEyeStyleName,
  getSavedUnlockedHats,
  getVisibleCosmeticHats,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from '../core/cosmetics';
import {
  localizeActionLabel,
  localizeCardDesc,
  localizeCardName,
  localizeCategory,
  localizeModeName,
} from '../core/contentI18n';
import { ContentRegistry } from '../core/ContentRegistry';
import { localizeInRoundText } from '../core/gameTextI18n';
import { getLanguage, LanguageCode, setLanguage, SUPPORTED_LANGUAGES, t } from '../core/i18n';
import {
  canUseFullscreenApi,
  exitControllerFullscreen,
  isFullscreenActive,
  isMobileTouchDevice,
  requestControllerFullscreen,
} from '../core/MobileFullscreen';
import { sanitizeRoomCode } from '../core/Router';
import { CHAOS_CATEGORY_COLORS, getSlimeColor, SLIME_COLORS } from '../core/types';
import { encodeModeVote } from '../match/TeamAssignment';
import { modeSupportsTeams } from '../modes/BaseGameMode';
import { ControllerStatePayload, NetGameEvent } from '../net/NetProtocol';
import { ClientConnectionStatus, NetworkClient } from '../net/NetworkClient';
import { InputProvider, PlayerInputFrame } from '../player/InputProvider';
import { getCardIconSvg, getModeIconSvg } from './icons';
import { getSavedNickname, saveColorIndex, saveEyeId, saveHatId, saveNickname } from './JoinRoomUI';
import { Wardrobe3DRenderer, WardrobePreviewEntry } from './Wardrobe3DRenderer';

/**
 * Full-screen mobile-first Dynamic Controller (/controller and /controller/:CODE).
 * Morphs cleanly across LOBBY, MODE_VOTE, CHAOS_DRAFT, ROUND_ACTIVE (floating analog stick +
 * Jump + conditional role-aware Action with cooldown + haptics), ROUND_END, and MATCH_SUMMARY.
 */
export class DynamicControllerUI {
  private lastScreenKey = '';
  private currentState: ControllerStatePayload | null = null;
  private connStatus: ClientConnectionStatus = 'idle';
  private connMessage = '';
  private lobbyWardrobeOpen = false;
  private wardrobeTab: 'name' | 'color' | 'eyes' | 'hat' = 'hat';
  private hatScrollTop = 0;
  private eyeScrollTop = 0;
  private colorScrollTop = 0;
  private wardrobeShellScrollTop = 0;
  private voteScrollTop = 0;
  private menuOpen = false;
  private confirmDisconnect = false;
  private menuHost: HTMLElement | null = null;
  private lastMenuKey = '';
  private lastContainer: HTMLElement | null = null;
  private readonly wardrobe3D = new Wardrobe3DRenderer();

  // Live analog touch pad state (isolated per pointerId for rock-solid multi-touch!)
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private jumpPointerId: number | null = null;
  private actionPointerId: number | null = null;
  private touchJumpHeld = false;
  private touchJumpQueued = false;
  private touchActionHeld = false;
  private touchActionQueued = false;

  private padRootMounted = false;
  private stickBaseEl: HTMLElement | null = null;
  private stickKnobEl: HTMLElement | null = null;
  private actionBtnEl: HTMLButtonElement | null = null;
  private actionCdEl: HTMLElement | null = null;
  private topStatusEl: HTMLElement | null = null;
  private alertEl: HTMLElement | null = null;
  private timerEl: HTMLElement | null = null;

  private wakeLockSentinel: { release: () => Promise<void> } | null = null;
  private fullscreenGuardActive = false;
  private fullscreenGestureBound = false;
  private fullscreenChangeBound = false;

  private readonly handleFirstFullscreenGesture = (): void => {
    if (!this.fullscreenGuardActive) {
      this.unbindFullscreenGesture();
      return;
    }
    if (isFullscreenActive()) {
      this.unbindFullscreenGesture();
      return;
    }
    void requestControllerFullscreen().then((entered) => {
      if (entered || isFullscreenActive()) {
        this.unbindFullscreenGesture();
      }
    });
  };

  private readonly handleFullscreenChange = (): void => {
    if (isFullscreenActive()) {
      this.unbindFullscreenGesture();
    }
    if (this.lastContainer && this.connStatus === 'connected' && this.currentState) {
      this.lastMenuKey = '';
      this.syncCornerMenuOverlay(this.lastContainer);
    }
  };

  constructor(
    private readonly netClient: NetworkClient,
    private readonly registry: ContentRegistry,
    private readonly onConnectRequest: (roomCode: string, nickname: string) => void,
    private readonly onExitToMenu: () => void,
    private readonly onImmediateInput?: () => void
  ) {}

  public activateFullscreenGuard(): void {
    this.fullscreenGuardActive = true;
    this.bindFullscreenChange();
    // Immediate attempt succeeds synchronously when triggered from a click (Join / Connect button)
    void requestControllerFullscreen().then((entered) => {
      if (entered || isFullscreenActive()) {
        this.unbindFullscreenGesture();
      }
    });
    // For direct QR code page loads (/controller/:CODE), arm first-tap fullscreen activation on mobile
    if (!isFullscreenActive() && isMobileTouchDevice() && canUseFullscreenApi()) {
      this.bindFullscreenGesture();
    }
  }

  public deactivateFullscreenGuard(exitFullscreen = false): void {
    this.fullscreenGuardActive = false;
    this.unbindFullscreenGesture();
    this.unbindFullscreenChange();
    if (exitFullscreen) {
      void exitControllerFullscreen();
    }
  }

  private bindFullscreenGesture(): void {
    if (this.fullscreenGestureBound || typeof document === 'undefined') return;
    this.fullscreenGestureBound = true;
    document.addEventListener('touchend', this.handleFirstFullscreenGesture, { capture: true, passive: true });
    document.addEventListener('pointerup', this.handleFirstFullscreenGesture, { capture: true, passive: true });
    document.addEventListener('click', this.handleFirstFullscreenGesture, { capture: true, passive: true });
  }

  private unbindFullscreenGesture(): void {
    if (!this.fullscreenGestureBound || typeof document === 'undefined') return;
    this.fullscreenGestureBound = false;
    document.removeEventListener('touchend', this.handleFirstFullscreenGesture, { capture: true });
    document.removeEventListener('pointerup', this.handleFirstFullscreenGesture, { capture: true });
    document.removeEventListener('click', this.handleFirstFullscreenGesture, { capture: true });
  }

  private bindFullscreenChange(): void {
    if (this.fullscreenChangeBound || typeof document === 'undefined') return;
    this.fullscreenChangeBound = true;
    document.addEventListener('fullscreenchange', this.handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this.handleFullscreenChange);
  }

  private unbindFullscreenChange(): void {
    if (!this.fullscreenChangeBound || typeof document === 'undefined') return;
    this.fullscreenChangeBound = false;
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', this.handleFullscreenChange);
  }

  public reset(): void {
    this.lastScreenKey = '';
    this.padRootMounted = false;
    this.lobbyWardrobeOpen = false;
    this.menuOpen = false;
    this.confirmDisconnect = false;
    this.wardrobeShellScrollTop = 0;
    this.voteScrollTop = 0;
    this.currentState = null;
    this.wardrobe3D.unmount();
    this.unmountCornerMenuOverlay();
    this.clearTouchState();
    this.releaseWakeLock();
  }

  public invalidate(): void {
    this.lastScreenKey = '';
    this.padRootMounted = false;
  }

  public setConnectionStatus(status: ClientConnectionStatus, message: string): void {
    this.connStatus = status;
    this.connMessage = message;
    this.lastScreenKey = '';
  }

  public setControllerState(state: ControllerStatePayload): void {
    const prevTag = this.currentState?.overheadTag;
    this.currentState = state;
    // Trigger subtle haptic alert when receiving the Hot Potato bomb!
    if (
      state.overheadTag &&
      state.overheadTag.startsWith('BOMB') &&
      (!prevTag || !prevTag.startsWith('BOMB'))
    ) {
      this.vibrate(45);
    }
    if (state.phase === 'ROUND_ACTIVE' || state.phase === 'ROUND_INTRO') {
      void this.requestWakeLock();
    }
  }

  public handleEvents(events: NetGameEvent[]): void {
    for (const ev of events) {
      if (ev.type !== 'haptic') continue;
      if (ev.pattern === 'bump') this.vibrate(28);
      else if (ev.pattern === 'bomb') this.vibrate([45, 30, 45]);
      else if (ev.pattern === 'eliminated') this.vibrate(120);
      else if (ev.pattern === 'win') this.vibrate([40, 40, 80]);
    }
  }

  private vibrate(pattern: number | number[]): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore unsupported devices
    }
  }

  private async requestWakeLock(): Promise<void> {
    if (this.wakeLockSentinel) return;
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request(type: 'screen'): Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock) {
        this.wakeLockSentinel = await nav.wakeLock.request('screen');
      }
    } catch {
      // Optional feature
    }
  }

  private releaseWakeLock(): void {
    if (this.wakeLockSentinel) {
      void this.wakeLockSentinel.release().catch(() => {});
      this.wakeLockSentinel = null;
    }
  }

  private clearTouchState(): void {
    this.stickPointerId = null;
    this.jumpPointerId = null;
    this.actionPointerId = null;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchJumpHeld = false;
    this.touchJumpQueued = false;
    this.touchActionHeld = false;
    this.touchActionQueued = false;
  }

  /**
   * Combines touch controls + optional desktop keyboard/gamepad into one input frame
   * and sends it over WebRTC fast channel during active rounds.
   */
  public sampleCombinedInput(inputProvider: InputProvider): PlayerInputFrame {
    const local = inputProvider.pollPrimaryLocal();
    let moveX = this.touchMoveX + local.moveX;
    let moveZ = this.touchMoveZ + local.moveZ;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }
    const frame: PlayerInputFrame = {
      moveX: Number(moveX.toFixed(3)),
      moveZ: Number(moveZ.toFixed(3)),
      jumpHeld: this.touchJumpHeld || local.jumpHeld,
      jumpPressed: this.touchJumpQueued || local.jumpPressed,
      actionHeld: this.touchActionHeld || local.actionHeld,
      actionPressed: this.touchActionQueued || local.actionPressed,
    };
    this.touchJumpQueued = false;
    this.touchActionQueued = false;
    return frame;
  }

  public render(container: HTMLElement, initialRoomCode = ''): void {
    this.lastContainer = container;
    // 1. Not connected yet -> Quick code entry or connecting/error status
    if (this.connStatus !== 'connected' || !this.currentState) {
      this.wardrobe3D.unmount();
      this.unmountCornerMenuOverlay();
      this.padRootMounted = false;
      this.clearTouchState();
      const key = `conn:${this.connStatus}:${this.connMessage}:${initialRoomCode}`;
      if (key === this.lastScreenKey) return;
      this.lastScreenKey = key;

      if (this.connStatus === 'connecting' || this.connStatus === 'reconnecting') {
        container.innerHTML = `
          <div class="ctrl-shell ctrl-centered">
            <div class="panel ctrl-status-card">
              <div class="ctrl-spinner"></div>
              <h2 style="margin:0; font-size:24px; font-weight:900;">${t('lobby.connecting')}</h2>
              <p style="margin:6px 0 14px; font-weight:800; color:var(--ink-muted);">${escapeHtml(
                this.connMessage
              )}</p>
              <button class="btn btn-sm btn-white" data-ctrl-leave>${t('pause.confirmCancel')}</button>
            </div>
          </div>
        `;
        container.querySelector('[data-ctrl-leave]')?.addEventListener('click', () => {
          this.onExitToMenu();
        });
        return;
      }

      const cleanCode = sanitizeRoomCode(initialRoomCode || this.netClient.roomCode);
      const savedNick = getSavedNickname();
      container.innerHTML = `
        <div class="ctrl-shell ctrl-centered">
          <div class="panel ctrl-status-card">
            <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
              <button class="btn btn-sm btn-white" data-ctrl-leave>${t('join.back')}</button>
              <span class="mini-pill" style="background:#FFE66D;">${t('lobby.phone')}</span>
            </div>
            <h2 style="margin:8px 0 4px; font-size:26px; font-weight:900;">${t('ctrl.connectTitle')}</h2>
            <p style="margin:0 0 12px; font-size:13px; font-weight:700; color:var(--ink-muted);">
              ${t('ctrl.connectSub')}
            </p>
            ${
              this.connMessage
                ? `<div class="join-error-banner">${escapeHtml(this.connMessage)}</div>`
                : ''
            }
            <input
              id="ctrl-code-input"
              class="join-code-input"
              type="text"
              maxlength="6"
              autocomplete="off"
              autocapitalize="characters"
              placeholder="ABCD"
              value="${escapeHtml(cleanCode)}"
            />
            <input
              id="ctrl-nick-input"
              class="lobby-input"
              style="text-align:center; font-size:17px; height:46px; margin-top:10px;"
              type="text"
              maxlength="16"
              placeholder="Your Nickname"
              value="${escapeHtml(savedNick)}"
            />
            <button class="btn btn-lg btn-coral" style="width:100%; margin-top:14px;" data-ctrl-connect>
              ${t('ctrl.connectBtn')}
            </button>
          </div>
        </div>
      `;

      const codeEl = container.querySelector<HTMLInputElement>('#ctrl-code-input');
      const nickEl = container.querySelector<HTMLInputElement>('#ctrl-nick-input');
      codeEl?.addEventListener('input', () => {
        codeEl.value = sanitizeRoomCode(codeEl.value);
      });
      const go = () => {
        const code = sanitizeRoomCode(codeEl?.value);
        if (code.length < 3) {
          codeEl?.focus();
          return;
        }
        const nick = (nickEl?.value || 'Player').trim().slice(0, 16) || 'Player';
        saveNickname(nick);
        void requestControllerFullscreen();
        this.onConnectRequest(code, nick);
      };
      container.querySelector('[data-ctrl-connect]')?.addEventListener('click', go);
      container.querySelector('[data-ctrl-leave]')?.addEventListener('click', () => {
        this.onExitToMenu();
      });
      return;
    }

    const st = this.currentState;
    const col = getSlimeColor(st.colorIndex, st.slotId);
    const pal = { css: col.css, label: `P${st.slotId + 1}` };
    this.syncCornerMenuOverlay(container);

    // 2. Active Round OR Walkable 3D Lobby (when Wardrobe is closed) -> Persistent Touch Gamepad!
    if (
      st.phase === 'ROUND_INTRO' ||
      st.phase === 'ROUND_ACTIVE' ||
      (st.phase === 'LOBBY' && !this.lobbyWardrobeOpen)
    ) {
      this.wardrobe3D.unmount();
      if (!this.padRootMounted) {
        this.mountGamepadDom(container, st, pal.css, pal.label);
      }
      this.updateGamepadLive(st, pal.css);
      return;
    }

    // Leaving gameplay -> clean touch state
    if (this.padRootMounted) {
      this.padRootMounted = false;
      this.clearTouchState();
      this.releaseWakeLock();
    }

    // 3. LOBBY WARDROBE (Tabbed Name / Color / Eyes / 3D Hats on phone!)
    if (st.phase === 'LOBBY' && this.lobbyWardrobeOpen) {
      const myHat = sanitizeCosmeticHatId(st.hatId);
      const myEye = sanitizeEyeStyleId(st.eyeId);
      const myUnlocked = [...getSavedUnlockedHats(), ...(st.unlockedHats ?? [])];
      const visibleHats = getVisibleCosmeticHats(myUnlocked);
      const key = `lobbyWardrobe:${st.slotId}:${st.playerName}:${st.colorIndex}:${myHat}:${myEye}:${visibleHats.length}:${this.wardrobeTab}:${st.takenColorIndices.join(',')}:${st.roomCode}:${getLanguage()}`;
      if (key === this.lastScreenKey) return;
      this.lastScreenKey = key;

      const takenSet = new Set(st.takenColorIndices);

      const slimePreviewHtml = `
        <div class="wardrobe-preview-stage">
          <div class="wardrobe-slime-3d-box" data-wardrobe-slime="${col.hex}" data-wardrobe-slime-hat="${myHat}" data-wardrobe-slime-eye="${myEye}"></div>
          <div class="wardrobe-color-label">${escapeHtml(st.playerName)}</div>
        </div>
      `;

      const tabBodyHtml =
        this.wardrobeTab === 'name'
          ? `
            <div class="wardrobe-field">
              <div class="join-label">${t('join.nickname')}</div>
              <div style="display:flex; gap:8px;">
                <input
                  id="ctrl-lobby-nick"
                  class="lobby-input"
                  style="font-size:16px; height:46px;"
                  type="text"
                  maxlength="16"
                  value="${escapeHtml(st.playerName)}"
                />
                <button class="btn btn-sm btn-cyan" data-ctrl-save-nick>${t('lobby.save')}</button>
              </div>
            </div>
          `
          : this.wardrobeTab === 'color'
            ? `
              <div class="wardrobe-field">
                <div class="wardrobe-color-scroll" data-wardrobe-color-scroll>
                  <div class="wardrobe-swatches">
                    ${SLIME_COLORS.map((c) => {
                      const isSelected = c.index === col.index;
                      const isTaken = takenSet.has(c.index);
                      return `
                        <button
                          class="color-swatch ${isSelected ? 'selected' : ''} ${isTaken ? 'taken' : ''}"
                          type="button"
                          style="background:${c.css};"
                          data-ctrl-pick-color="${c.index}"
                          ${isTaken ? 'disabled' : ''}
                        >
                          ${isSelected ? 'OK' : isTaken ? 'X' : ''}
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              </div>
            `
            : this.wardrobeTab === 'eyes'
              ? `
                <div class="wardrobe-eye-scroll" data-wardrobe-scroll-clip data-wardrobe-eye-scroll>
                  <div class="wardrobe-eye-grid">
                    ${EYE_STYLES.map((eye) => {
                      const isSelected = eye.id === myEye;
                      return `
                        <button
                          class="hat-choice-btn hat-choice-3d eye-choice-btn ${isSelected ? 'selected' : ''}"
                          type="button"
                          data-ctrl-pick-eye="${eye.id}"
                        >
                          <span class="hat-3d-viewport eye-3d-viewport" data-wardrobe-eye="${eye.id}" data-wardrobe-eye-color="${col.hex}"></span>
                          <span class="hat-choice-name">${escapeHtml(getEyeStyleName(eye.id))}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              `
              : `
              <div class="wardrobe-hat-scroll" data-wardrobe-scroll-clip>
                <div class="wardrobe-hat-grid-noscroll ctrl-hat-grid">
                  ${visibleHats.map((hat) => {
                    const isSelected = hat.id === myHat;
                    return `
                      <button
                        class="hat-choice-btn hat-choice-3d ${isSelected ? 'selected' : ''} ${hat.secret ? 'is-secret-hat' : ''}"
                        type="button"
                        data-ctrl-pick-hat="${hat.id}"
                      >
                        ${
                          hat.id === 'none'
                            ? `<span class="hat-3d-viewport hat-none-icon" style="color:${hat.accent};">${hat.svg}</span>`
                            : `<span class="hat-3d-viewport" data-wardrobe-hat="${hat.id}"></span>`
                        }
                        <span class="hat-choice-name">${escapeHtml(getCosmeticHatName(hat.id))}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            `;

      container.innerHTML = `
        <div class="ctrl-shell ctrl-scroll">
          <div class="ctrl-player-banner" style="background:${pal.css};">
            <span>${pal.label} · ${t('ctrl.wardrobe')}</span>
            <span class="mini-pill" style="background:#ffffff;">${t('ctrl.roomBadge', { code: st.roomCode })}</span>
          </div>

          <div class="panel ctrl-card" style="display:flex; flex-direction:column; gap:12px;">
            <button class="btn btn-lg btn-green" style="width:100%;" data-ctrl-close-wardrobe>
              ${t('ctrl.backToCtrl')}
            </button>

            <div class="wardrobe-tabs">
              <button class="tab-btn ${this.wardrobeTab === 'name' ? 'active' : ''}" data-ctrl-wardrobe-tab="name">
                ${t('lobby.yourName')}
              </button>
              <button class="tab-btn ${this.wardrobeTab === 'color' ? 'active' : ''}" data-ctrl-wardrobe-tab="color">
                ${t('lobby.slimeColor')}
              </button>
              <button class="tab-btn ${this.wardrobeTab === 'eyes' ? 'active' : ''}" data-ctrl-wardrobe-tab="eyes">
                ${t('lobby.slimeEyes')}
              </button>
              <button class="tab-btn ${this.wardrobeTab === 'hat' ? 'active' : ''}" data-ctrl-wardrobe-tab="hat">
                ${t('lobby.slimeHat')}
              </button>
            </div>

            ${slimePreviewHtml}
            ${tabBodyHtml}
          </div>
        </div>
      `;

      const nickInput = container.querySelector<HTMLInputElement>('#ctrl-lobby-nick');
      const commitNick = () => {
        const val = (nickInput?.value || '').trim().slice(0, 16);
        if (val) {
          saveNickname(val);
          this.netClient.sendLobbyUpdate({ name: val });
        }
      };
      container.querySelector('[data-ctrl-save-nick]')?.addEventListener('click', commitNick);
      nickInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitNick();
        }
      });
      container.querySelectorAll<HTMLButtonElement>('[data-ctrl-pick-color]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ci = Number(btn.dataset.ctrlPickColor);
          this.vibrate(18);
          saveColorIndex(ci);
          this.netClient.sendLobbyUpdate({ colorIndex: ci });
        });
      });
      container.querySelectorAll<HTMLButtonElement>('[data-ctrl-pick-hat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const hatId = sanitizeCosmeticHatId(btn.dataset.ctrlPickHat);
          this.vibrate(18);
          saveHatId(hatId);
          this.netClient.sendLobbyUpdate({ hatId });
        });
      });
      container.querySelectorAll<HTMLButtonElement>('[data-ctrl-pick-eye]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eyeId = sanitizeEyeStyleId(btn.dataset.ctrlPickEye);
          this.vibrate(18);
          saveEyeId(eyeId);
          this.netClient.sendLobbyUpdate({ eyeId });
        });
      });
      container.querySelectorAll<HTMLButtonElement>('[data-ctrl-wardrobe-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.wardrobeTab = (btn.dataset.ctrlWardrobeTab as 'name' | 'color' | 'eyes' | 'hat') || 'hat';
          this.vibrate(12);
          this.lastScreenKey = '';
          this.render(container);
        });
      });

      const ctrlShell = container.querySelector<HTMLElement>('.ctrl-shell.ctrl-scroll');
      if (ctrlShell) {
        ctrlShell.scrollTop = this.wardrobeShellScrollTop;
        ctrlShell.addEventListener(
          'scroll',
          () => {
            this.wardrobeShellScrollTop = ctrlShell.scrollTop;
          },
          { passive: true }
        );
      }

      const hatScroll = container.querySelector<HTMLElement>('.wardrobe-hat-scroll');
      if (hatScroll) {
        hatScroll.scrollTop = this.hatScrollTop;
        hatScroll.addEventListener(
          'scroll',
          () => {
            this.hatScrollTop = hatScroll.scrollTop;
          },
          { passive: true }
        );
      }
      const eyeScroll = container.querySelector<HTMLElement>('[data-wardrobe-eye-scroll]');
      if (eyeScroll) {
        eyeScroll.scrollTop = this.eyeScrollTop;
        eyeScroll.addEventListener(
          'scroll',
          () => {
            this.eyeScrollTop = eyeScroll.scrollTop;
          },
          { passive: true }
        );
      }
      const colorScroll = container.querySelector<HTMLElement>('[data-wardrobe-color-scroll]');
      if (colorScroll) {
        colorScroll.scrollTop = this.colorScrollTop;
        colorScroll.addEventListener('scroll', () => {
          this.colorScrollTop = colorScroll.scrollTop;
        });
      }

      const entries: WardrobePreviewEntry[] = [];
      const slimeEl = container.querySelector<HTMLElement>('[data-wardrobe-slime]');
      if (slimeEl) {
        entries.push({
          kind: 'slime',
          key: 'phone-wardrobe-slime',
          element: slimeEl,
          colorHex: Number(slimeEl.getAttribute('data-wardrobe-slime') || 0xff4757),
          hatId: sanitizeCosmeticHatId(slimeEl.getAttribute('data-wardrobe-slime-hat')),
          eyeId: sanitizeEyeStyleId(slimeEl.getAttribute('data-wardrobe-slime-eye')),
          spin: false,
        });
      }
      container.querySelectorAll<HTMLElement>('[data-wardrobe-hat]').forEach((el) => {
        const hatId = sanitizeCosmeticHatId(el.getAttribute('data-wardrobe-hat'));
        if (hatId !== 'none') entries.push({ kind: 'hat', key: `phone-hat:${hatId}`, element: el, hatId });
      });
      container.querySelectorAll<HTMLElement>('[data-wardrobe-eye]').forEach((el) => {
        const eyeId = sanitizeEyeStyleId(el.getAttribute('data-wardrobe-eye'));
        const colorHex = Number(el.getAttribute('data-wardrobe-eye-color') || 0xff4757);
        entries.push({ kind: 'eye', key: `phone-eye:${eyeId}`, element: el, eyeId, colorHex });
      });
      this.wardrobe3D.mount(entries);

      container.querySelector('[data-ctrl-close-wardrobe]')?.addEventListener('click', () => {
        this.vibrate(14);
        this.lobbyWardrobeOpen = false;
        this.wardrobeShellScrollTop = 0;
        this.wardrobe3D.unmount();
        this.lastScreenKey = '';
        this.render(container);
      });
      return;
    }

    // 4. MODE VOTE (Matches PC Mode Vote tiles: colored voter dots for every vote, icon, action pill, Shared Pool)
    this.wardrobe3D.unmount();
    if (st.phase !== 'MODE_VOTE') {
      this.voteScrollTop = 0;
    }
    if (st.phase === 'MODE_VOTE') {
      const dotsByMode = st.voteDotsByMode ?? {};
      const activeTeamCount = st.activeTeamCount ?? null;
      const key = `vote:${activeTeamCount}:${st.voteRemaining}:${st.myVotePicks.join(',')}:${JSON.stringify(dotsByMode)}`;
      if (key === this.lastScreenKey) return;
      this.lastScreenKey = key;

      const prevVoteScroll = container.querySelector<HTMLElement>('[data-ctrl-vote-scroll]')?.scrollTop;
      if (prevVoteScroll !== undefined) {
        this.voteScrollTop = prevVoteScroll;
      }

      const likedSet = new Set(st.likedModeIds);
      const locked = st.voteRemaining === 0;

      container.innerHTML = `
        <div class="ctrl-shell ctrl-scroll" data-ctrl-vote-scroll>
          <div class="ctrl-player-banner ctrl-draft-sticky-header" style="background:${pal.css};">
            <span>${t('vote.title')} · ${escapeHtml(st.playerName)}</span>
            <div style="display:flex; align-items:center; gap:6px;">
              ${
                st.myVotePicks.length > 0
                  ? `<button class="btn btn-sm btn-white" style="padding:3px 10px; font-size:11px;" data-ctrl-vote-undo>${t('vote.undo')}</button>`
                  : ''
              }
              <span class="mini-pill" style="background:#FFE66D;">
                ${st.voteRemaining > 0 ? t('ctrl.tapVote', { left: st.voteRemaining }) : t('ctrl.votesLocked')}
              </span>
            </div>
          </div>

          ${
            locked
              ? `
                <div class="ctrl-vote-status-strip">
                  ${t('vote.clientLockedSub')}
                </div>
              `
              : ''
          }

          <div class="ctrl-vote-grid">
            ${this.registry.modes
              .map((m) => {
                const isLiked = likedSet.size === 0 || likedSet.has(m.id);
                const blocked = !isLiked;
                const canTeam = activeTeamCount !== null && modeSupportsTeams(m);
                const teamEntryId = encodeModeVote(m.id, true);
                const ffaColors = dotsByMode[m.id] ?? [];
                const teamColors = dotsByMode[teamEntryId] ?? [];
                const totalColors = [...ffaColors, ...teamColors];
                if (canTeam) {
                  return `
                    <div
                      class="vote-tile ctrl-vote-tile has-team-choice ${blocked ? 'blocked-for-active' : ''} ${locked ? 'vote-locked' : ''}"
                      ${!blocked && !locked ? `data-ctrl-vote-card="${m.id}"` : ''}
                    >
                      ${
                        totalColors.length > 0
                          ? `<div class="vote-picks-dots">
                               ${totalColors
                                 .map((css) => `<span class="vote-pick-dot" style="background:${css};"></span>`)
                                 .join('')}
                             </div>`
                          : ''
                      }
                      <button
                        class="ctrl-vote-card-hit"
                        type="button"
                        data-ctrl-vote="${m.id}"
                        ${blocked || locked ? 'disabled' : ''}
                      >
                        <div class="svg-badge" style="width:44px; height:44px; min-width:44px; background:${m.accentColor}; color:#fff;">
                          ${getModeIconSvg(m.id)}
                        </div>
                        <div style="font-weight:900; font-size:13px; line-height:1.15; color:var(--ink);">${localizeModeName(m)}</div>
                        <div class="mini-pill" style="font-size:10px; background:${m.actionSpec ? '#FFE66D' : '#E6FAF0'};">
                          ${blocked ? t('vote.unliked') : m.actionSpec ? localizeActionLabel(m.actionSpec.label) : t('vote.moveJump')}
                        </div>
                      </button>
                      <div class="vote-variant-row">
                        <button
                          class="vote-variant-btn is-ffa"
                          type="button"
                          data-ctrl-vote="${m.id}"
                          ${blocked || locked ? 'disabled' : ''}
                        >
                          <span>${t('vote.ffa')}</span>
                          ${
                            ffaColors.length > 0
                              ? `<span class="vote-variant-dots">${ffaColors
                                  .map((css) => `<span class="vote-pick-dot" style="background:${css};"></span>`)
                                  .join('')}</span>`
                              : ''
                          }
                        </button>
                        <button
                          class="vote-variant-btn is-team"
                          type="button"
                          data-ctrl-vote="${teamEntryId}"
                          ${blocked || locked ? 'disabled' : ''}
                        >
                          <span>${t('vote.team', { count: activeTeamCount })}</span>
                          ${
                            teamColors.length > 0
                              ? `<span class="vote-variant-dots">${teamColors
                                  .map((css) => `<span class="vote-pick-dot" style="background:${css};"></span>`)
                                  .join('')}</span>`
                              : ''
                          }
                        </button>
                      </div>
                    </div>
                  `;
                }
                return `
                  <button
                    class="vote-tile ctrl-vote-tile ${blocked ? 'blocked-for-active' : ''} ${locked ? 'vote-locked' : ''}"
                    data-ctrl-vote="${m.id}"
                    ${blocked || locked ? 'disabled' : ''}
                  >
                    ${
                      ffaColors.length > 0
                        ? `<div class="vote-picks-dots">
                             ${ffaColors
                               .map((css) => `<span class="vote-pick-dot" style="background:${css};"></span>`)
                               .join('')}
                           </div>`
                        : ''
                    }
                    <div class="svg-badge" style="width:44px; height:44px; min-width:44px; background:${m.accentColor}; color:#fff;">
                      ${getModeIconSvg(m.id)}
                    </div>
                    <div style="font-weight:900; font-size:13px; line-height:1.15; color:var(--ink);">${localizeModeName(m)}</div>
                    <div class="mini-pill" style="font-size:10px; background:${m.actionSpec ? '#FFE66D' : '#E6FAF0'};">
                      ${blocked ? t('vote.unliked') : m.actionSpec ? localizeActionLabel(m.actionSpec.label) : t('vote.moveJump')}
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      `;

      const voteScrollEl = container.querySelector<HTMLElement>('[data-ctrl-vote-scroll]');
      if (voteScrollEl) {
        voteScrollEl.scrollTop = this.voteScrollTop;
        voteScrollEl.addEventListener(
          'scroll',
          () => {
            this.voteScrollTop = voteScrollEl.scrollTop;
          },
          { passive: true }
        );
      }

      container.querySelectorAll<HTMLButtonElement>('[data-ctrl-vote]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const modeId = btn.dataset.ctrlVote;
          if (modeId && !locked) {
            this.vibrate(20);
            this.netClient.sendVotePick(modeId);
          }
        });
      });
      container.querySelectorAll<HTMLElement>('[data-ctrl-vote-card]').forEach((card) => {
        card.addEventListener('click', (e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('button')) return;
          const modeId = card.dataset.ctrlVoteCard;
          if (modeId && !locked) {
            this.vibrate(20);
            this.netClient.sendVotePick(modeId);
          }
        });
      });
      container.querySelector('[data-ctrl-vote-undo]')?.addEventListener('click', () => {
        this.vibrate(14);
        this.netClient.sendVoteUndo();
      });
      return;
    }

    // 5. CHAOS DRAFT (Power-Up Selection)
    if (st.phase === 'CHAOS_DRAFT') {
      const key = `draft:${st.draftStage}:${st.isMyDraftTurn}:${st.draftWinnerName}:${st.lockedCardName}:${st.draftOffers
        .map((o) => o.cardId)
        .join(',')}`;
      if (key === this.lastScreenKey) return;
      this.lastScreenKey = key;

      if (st.isMyDraftTurn && st.draftOffers.length > 0) {
        container.innerHTML = `
          <div class="ctrl-shell ctrl-scroll">
            <div class="ctrl-player-banner ctrl-draft-sticky-header" style="background:${pal.css};">
              <span>${t('ctrl.pickCard')}</span>
              <span class="mini-pill" style="background:#FFE66D;">1 / ${st.draftOffers.length}</span>
            </div>
            <div class="ctrl-draft-list">
              ${st.draftOffers
                .map((offer, idx) => {
                  const card = this.registry.getCard(offer.cardId);
                  if (!card) return '';
                  const cs = CHAOS_CATEGORY_COLORS[card.category];
                  const replacesNames = offer.replacesCardIds
                    .map((id) => {
                      const found = this.registry.getCard(id);
                      return found ? localizeCardName(found) : id;
                    })
                    .join(', ');
                  return `
                    <button
                      class="ctrl-draft-card"
                      style="border-left:10px solid ${cs.bg};"
                      data-ctrl-draft="${idx}"
                    >
                      <div class="svg-badge ctrl-draft-icon" style="background:${cs.bg}; color:${cs.text};">
                        ${getCardIconSvg(card.id)}
                      </div>
                      <div class="ctrl-draft-body">
                        <div class="ctrl-draft-title-row">
                          <span class="ctrl-draft-title">${localizeCardName(card)}</span>
                          <span class="mini-pill" style="background:${cs.bg}; color:${cs.text}; font-size:11px;">${localizeCategory(card.category)}</span>
                        </div>
                        <div class="ctrl-draft-desc">${localizeCardDesc(card)}</div>
                        ${
                          replacesNames
                            ? `<div class="ctrl-draft-replaces">${t('draft.replaces', { names: escapeHtml(replacesNames) })}</div>`
                            : ''
                        }
                      </div>
                      <div class="ctrl-draft-pick-pill">${t('draft.pickerBadge')}</div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>
        `;
        container.querySelectorAll<HTMLButtonElement>('[data-ctrl-draft]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.ctrlDraft ?? 0);
            this.vibrate(35);
            this.netClient.sendDraftPick(idx);
          });
        });
      } else {
        const lockedCard =
          st.draftStage === 'CARD_LOCKED' && st.lockedCardName
            ? this.registry.cards.find((c) => c.name === st.lockedCardName) ?? null
            : null;
        const lockedCs = lockedCard ? CHAOS_CATEGORY_COLORS[lockedCard.category] : null;
        const stageBadge =
          st.draftStage === 'CARD_LOCKED'
            ? t('draft.addedBadge')
            : st.draftStage === 'PICKING'
              ? t('draft.pickerBadge')
              : t('draft.lotteryHeadline');
        const msg =
          st.draftStage === 'CARD_LOCKED'
            ? t('draft.lockedHeadline', {
                name: st.draftWinnerName,
                card: lockedCard ? localizeCardName(lockedCard) : st.lockedCardName,
              })
            : st.draftStage === 'PICKING'
              ? t('draft.otherPicking', { name: st.draftWinnerName })
              : st.draftStage === 'LOTTERY_REVEAL'
                ? t('draft.revealHeadline', { name: st.draftWinnerName })
                : t('draft.lotteryHeadline');

        container.innerHTML = `
          <div class="ctrl-shell ctrl-centered">
            <div class="panel ctrl-status-card" style="gap:12px;">
              <div class="ctrl-player-banner" style="background:${pal.css}; width:100%; border-radius:14px;">
                <span>${pal.label} · ${escapeHtml(st.playerName)}</span>
                <span class="mini-pill" style="background:#FFE66D;">${stageBadge}</span>
              </div>
              <h2 style="margin:4px 0 0; font-size:22px; font-weight:900;">${escapeHtml(msg)}</h2>
              ${
                lockedCard && lockedCs
                  ? `
                    <div class="ctrl-draft-locked-preview" style="border-left:8px solid ${lockedCs.bg};">
                      <div class="svg-badge" style="width:54px; height:54px; min-width:54px; background:${lockedCs.bg}; color:${lockedCs.text};">
                        ${getCardIconSvg(lockedCard.id)}
                      </div>
                      <div style="text-align:left;">
                        <div style="font-size:18px; font-weight:900; color:var(--ink);">${localizeCardName(lockedCard)}</div>
                        <div style="font-size:14px; font-weight:700; color:#2c3352; margin-top:3px; line-height:1.35;">
                          ${localizeCardDesc(lockedCard)}
                        </div>
                      </div>
                    </div>
                  `
                  : `<p style="margin:0; font-size:15px; font-weight:700; color:var(--ink-muted);">${t('ctrl.waitDraft', { name: escapeHtml(st.draftWinnerName) })}</p>`
              }
            </div>
          </div>
        `;
      }
      return;
    }

    // 6. ROUND_END / MATCH_SUMMARY
    const key = `post:${st.phase}:${st.rank}:${st.totalMatchPoints}`;
    if (key === this.lastScreenKey) return;
    this.lastScreenKey = key;

    const myPlacement = st.lastRoundOutcome?.placements.find((p) => p.playerId === st.slotId);
    container.innerHTML = `
      <div class="ctrl-shell ctrl-centered">
        <div class="panel ctrl-status-card">
          <div class="ctrl-player-banner" style="background:${pal.css}; width:100%; border-radius:14px;">
            <span>${pal.label} · ${escapeHtml(st.playerName)}</span>
            <span class="mini-pill" style="background:#FFE66D;">#${st.rank}</span>
          </div>
          <h2 style="margin:14px 0 6px; font-size:28px; font-weight:900;">
            ${st.phase === 'MATCH_SUMMARY' ? t('summary.complete') : t('ctrl.roundOver')}
          </h2>
          <div style="font-size:22px; font-weight:900; color:var(--coral);">
            ${st.totalMatchPoints} ${t('roundEnd.pts')} ${
              myPlacement && myPlacement.pointsAwarded > 0
                ? `(+${myPlacement.pointsAwarded})`
                : ''
            }
          </div>
          ${
            st.phase === 'MATCH_SUMMARY'
              ? `<p style="margin:12px 0 0; font-weight:700; color:var(--ink-muted);">${t('summary.waitingHost')}</p>`
              : ''
          }
        </div>
      </div>
    `;
  }

  private mountGamepadDom(
    container: HTMLElement,
    st: ControllerStatePayload,
    colorCss: string,
    label: string
  ): void {
    this.padRootMounted = true;
    this.lastScreenKey = 'gamepad';

    container.innerHTML = `
      <div class="ctrl-pad-root">
        <div class="ctrl-pad-topbar" style="border-bottom-color:${colorCss};">
          <span class="mini-pill" style="background:${colorCss}; color:#fff; font-size:14px; padding:5px 12px;">
            ${label} · ${escapeHtml(st.playerName)}
          </span>
          <span class="ctrl-pad-mode" data-pad-status>${escapeHtml(st.modeName)}</span>
          <span class="ctrl-pad-timer" data-pad-timer>${st.timeRemaining}</span>
        </div>

        <div class="ctrl-pad-alert" data-pad-alert style="display:none;"></div>

        <div class="ctrl-pad-body">
          <div class="ctrl-stick-zone" data-stick-zone>
            <div class="ctrl-stick-hint">${t('hud.move').toUpperCase()}</div>
            <div class="ctrl-stick-base" data-stick-base>
              <div class="ctrl-stick-knob" data-stick-knob style="background:${colorCss};"></div>
            </div>
          </div>

          <div class="ctrl-buttons-zone">
            <button class="ctrl-btn-action" data-btn-action style="display:none;">
              <div class="ctrl-btn-cd" data-action-cd></div>
              <span class="ctrl-btn-label" data-action-label>${t('ctrl.interact')}</span>
            </button>
            <button class="ctrl-btn-jump" data-btn-jump>
              <span class="ctrl-btn-label">${t('ctrl.jump')}</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this.stickBaseEl = container.querySelector('[data-stick-base]');
    this.stickKnobEl = container.querySelector('[data-stick-knob]');
    this.actionBtnEl = container.querySelector('[data-btn-action]');
    this.actionCdEl = container.querySelector('[data-action-cd]');
    this.topStatusEl = container.querySelector('[data-pad-status]');
    this.alertEl = container.querySelector('[data-pad-alert]');
    this.timerEl = container.querySelector('[data-pad-timer]');

    const stickZone = container.querySelector<HTMLElement>('[data-stick-zone]');
    const jumpBtn = container.querySelector<HTMLButtonElement>('[data-btn-jump]');
    const actionBtn = this.actionBtnEl;
    const maxRadius = 58;
    const edgePad = 46;

    const clampOrigin = (clientX: number, clientY: number, rect: DOMRect) => {
      const padX = Math.min(edgePad, rect.width * 0.45);
      const padY = Math.min(edgePad, rect.height * 0.45);
      return {
        x: Math.max(rect.left + padX, Math.min(rect.right - padX, clientX)),
        y: Math.max(rect.top + padY, Math.min(rect.bottom - padY, clientY)),
      };
    };

    const updateStickVisual = (dx: number, dy: number) => {
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(maxRadius, dist);
      const ang = Math.atan2(dy, dx);
      const kx = Math.cos(ang) * clampedDist;
      const ky = Math.sin(ang) * clampedDist;

      const norm = clampedDist / maxRadius;
      if (norm < 0.14) {
        this.touchMoveX = 0;
        this.touchMoveZ = 0;
      } else {
        this.touchMoveX = Math.cos(ang) * norm;
        this.touchMoveZ = Math.sin(ang) * norm;
      }

      if (this.stickKnobEl) {
        this.stickKnobEl.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
      }
    };

    stickZone?.addEventListener('pointerdown', (e) => {
      if (this.stickPointerId !== null) return;
      e.preventDefault();
      stickZone.setPointerCapture(e.pointerId);
      this.stickPointerId = e.pointerId;
      const rect = stickZone.getBoundingClientRect();
      const clamped = clampOrigin(e.clientX, e.clientY, rect);
      this.stickOriginX = clamped.x;
      this.stickOriginY = clamped.y;
      if (this.stickBaseEl) {
        this.stickBaseEl.style.left = `${(this.stickOriginX - rect.left).toFixed(1)}px`;
        this.stickBaseEl.style.top = `${(this.stickOriginY - rect.top).toFixed(1)}px`;
        this.stickBaseEl.classList.add('active');
      }
      updateStickVisual(e.clientX - this.stickOriginX, e.clientY - this.stickOriginY);
      this.onImmediateInput?.();
    });

    stickZone?.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      let dx = e.clientX - this.stickOriginX;
      let dy = e.clientY - this.stickOriginY;
      const dist = Math.hypot(dx, dy);
      // Brawl Stars-style follow joystick: dragging past maxRadius smoothly pulls the base along!
      if (dist > maxRadius) {
        const excess = dist - maxRadius;
        const rect = stickZone.getBoundingClientRect();
        const nextOrigin = clampOrigin(
          this.stickOriginX + (dx / dist) * excess,
          this.stickOriginY + (dy / dist) * excess,
          rect
        );
        this.stickOriginX = nextOrigin.x;
        this.stickOriginY = nextOrigin.y;
        if (this.stickBaseEl) {
          this.stickBaseEl.style.left = `${(this.stickOriginX - rect.left).toFixed(1)}px`;
          this.stickBaseEl.style.top = `${(this.stickOriginY - rect.top).toFixed(1)}px`;
        }
        dx = e.clientX - this.stickOriginX;
        dy = e.clientY - this.stickOriginY;
      }
      updateStickVisual(dx, dy);
    });

    const releaseStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      this.stickPointerId = null;
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      if (this.stickBaseEl) this.stickBaseEl.classList.remove('active');
      if (this.stickKnobEl) this.stickKnobEl.style.transform = 'translate(0px, 0px)';
      this.onImmediateInput?.();
    };
    stickZone?.addEventListener('pointerup', releaseStick);
    stickZone?.addEventListener('pointercancel', releaseStick);

    // JUMP button (multi-touch isolated)
    jumpBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      jumpBtn.setPointerCapture(e.pointerId);
      this.jumpPointerId = e.pointerId;
      this.touchJumpHeld = true;
      this.touchJumpQueued = true;
      jumpBtn.classList.add('pressed');
      this.vibrate(14);
      this.onImmediateInput?.();
    });
    const releaseJump = (e: PointerEvent) => {
      if (e.pointerId !== this.jumpPointerId) return;
      this.jumpPointerId = null;
      this.touchJumpHeld = false;
      jumpBtn?.classList.remove('pressed');
      this.onImmediateInput?.();
    };
    jumpBtn?.addEventListener('pointerup', releaseJump);
    jumpBtn?.addEventListener('pointercancel', releaseJump);

    // Dynamic ACTION button (also opens Wardrobe in 3D Lobby!)
    actionBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.currentState?.phase === 'LOBBY') {
        this.vibrate(18);
        this.lobbyWardrobeOpen = true;
        this.padRootMounted = false;
        this.clearTouchState();
        this.lastScreenKey = '';
        this.render(container);
        return;
      }
      actionBtn.setPointerCapture(e.pointerId);
      this.actionPointerId = e.pointerId;
      this.touchActionHeld = true;
      this.touchActionQueued = true;
      actionBtn.classList.add('pressed');
      this.vibrate(18);
      this.onImmediateInput?.();
    });
    const releaseAction = (e: PointerEvent) => {
      if (e.pointerId !== this.actionPointerId) return;
      this.actionPointerId = null;
      this.touchActionHeld = false;
      actionBtn?.classList.remove('pressed');
      this.onImmediateInput?.();
    };
    actionBtn?.addEventListener('pointerup', releaseAction);
    actionBtn?.addEventListener('pointercancel', releaseAction);
  }

  private updateGamepadLive(st: ControllerStatePayload, colorCss: string): void {
    const isLobby = st.phase === 'LOBBY';
    if (this.stickKnobEl) {
      this.stickKnobEl.style.background = colorCss;
    }
    if (this.topStatusEl) {
      const modeObj = this.registry.modes.find((m) => m.name === st.modeName);
      const localizedMode = modeObj ? localizeModeName(modeObj) : st.modeName;
      this.topStatusEl.textContent = isLobby
        ? `LOBBY · ${st.roomCode}`
        : st.alive
          ? localizedMode
          : t('ctrl.eliminated');
    }
    const moveHint = this.lastContainer?.querySelector<HTMLElement>('.ctrl-stick-hint');
    if (moveHint) moveHint.textContent = t('hud.move').toUpperCase();
    const jumpLabel = this.lastContainer?.querySelector<HTMLElement>('[data-btn-jump] .ctrl-btn-label');
    if (jumpLabel) jumpLabel.textContent = t('ctrl.jump');
    if (this.timerEl) {
      this.timerEl.style.display = isLobby ? 'none' : '';
      this.timerEl.textContent = isLobby ? '' : String(Math.max(0, st.timeRemaining));
      this.timerEl.classList.toggle('urgent', !isLobby && st.timeRemaining <= 5 && st.phase === 'ROUND_ACTIVE');
    }

    // Dynamic Action button visibility & cooldown
    if (this.actionBtnEl) {
      if (isLobby) {
        this.actionBtnEl.style.display = 'flex';
        const lbl = this.actionBtnEl.querySelector('[data-action-label]');
        if (lbl) lbl.textContent = t('ctrl.wardrobe');
        if (this.actionCdEl) this.actionCdEl.style.height = '0%';
      } else if (st.actionLabel) {
        this.actionBtnEl.style.display = 'flex';
        const lbl = this.actionBtnEl.querySelector('[data-action-label]');
        if (lbl) lbl.textContent = localizeActionLabel(st.actionLabel);
        if (this.actionCdEl) {
          const pct = Math.max(0, Math.min(100, st.actionCooldownRatio * 100));
          this.actionCdEl.style.height = `${pct.toFixed(1)}%`;
        }
      } else {
        this.actionBtnEl.style.display = 'none';
      }
    }

    // Urgent alert banner (bomb fuse, storm, Red Light, Lava, Color Drop, eliminated)
    if (this.alertEl) {
      if (isLobby) {
        this.alertEl.style.display = 'block';
        this.alertEl.textContent = t('ctrl.lobbyWalk');
        this.alertEl.style.color = '';
        this.alertEl.classList.remove('urgent');
      } else if (!st.alive) {
        this.alertEl.style.display = 'block';
        this.alertEl.textContent = t('ctrl.eliminated');
        this.alertEl.style.color = '';
        this.alertEl.classList.add('urgent');
      } else {
        const rawAlert = st.overheadTag || st.modeStatusText || '';
        if (rawAlert) {
          const info = localizeInRoundText(rawAlert);
          this.alertEl.style.display = 'block';
          this.alertEl.textContent = info.text;
          const urgent =
            rawAlert.includes('BOMB') ||
            rawAlert.includes('RED') ||
            rawAlert.includes('LAVA') ||
            rawAlert.includes('STORM');
          this.alertEl.classList.toggle('urgent', urgent && !info.textColor);
          this.alertEl.style.color = info.textColor ?? '';
        } else {
          this.alertEl.style.display = 'none';
          this.alertEl.style.color = '';
        }
      }
    }
  }

  private unmountCornerMenuOverlay(): void {
    this.lastMenuKey = '';
    if (this.menuHost) {
      this.menuHost.remove();
      this.menuHost = null;
    }
  }

  private syncCornerMenuOverlay(container: HTMLElement): void {
    if (typeof document === 'undefined') return;
    if (!this.menuHost) {
      this.menuHost = document.createElement('div');
      this.menuHost.className = 'ctrl-menu-overlay-root';
      document.body.appendChild(this.menuHost);
    }

    const curLang = getLanguage();
    const isFs = isFullscreenActive();
    const fsSupported = canUseFullscreenApi();
    const menuKey = `${this.menuOpen}:${this.confirmDisconnect}:${curLang}:${isFs}:${fsSupported}`;
    if (menuKey === this.lastMenuKey) return;
    this.lastMenuKey = menuKey;

    const menuIconSvg = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`;

    const modalHtml = !this.menuOpen
      ? ''
      : this.confirmDisconnect
        ? `
          <div class="lobby-modal-backdrop lobby-confirm-backdrop" data-ctrl-menu-backdrop>
            <div class="panel lobby-confirm-card">
              <h2 style="margin:0; font-size:23px; font-weight:900;">${t('ctrl.confirmDisconnectTitle')}</h2>
              <p style="margin:0; font-size:14px; font-weight:700; color:var(--ink-muted); line-height:1.4;">
                ${t('ctrl.confirmDisconnectBody')}
              </p>
              <div class="lobby-confirm-actions">
                <button class="btn btn-md btn-white" data-ctrl-confirm-cancel>${t('pause.confirmCancel')}</button>
                <button class="btn btn-md btn-coral" data-ctrl-confirm-yes>${t('ctrl.confirmDisconnectYes')}</button>
              </div>
            </div>
          </div>
        `
        : `
          <div class="lobby-modal-backdrop lobby-confirm-backdrop" data-ctrl-menu-backdrop>
            <div class="panel ctrl-menu-modal-card">
              <div class="lobby-modal-header">
                <h2 style="margin:0; font-size:22px; font-weight:900;">${t('pause.title')}</h2>
                <button class="btn btn-sm btn-white" data-ctrl-menu-close>${t('lobby.closeModal')}</button>
              </div>

              <div class="ctrl-menu-section">
                <div class="join-label">${t('settings.languageSection')}</div>
                <div class="ctrl-menu-lang-grid">
                  ${SUPPORTED_LANGUAGES.map((lang) => {
                    const active = lang.code === curLang;
                    return `
                      <button
                        class="btn btn-sm ${active ? 'btn-gold' : 'btn-white'}"
                        type="button"
                        data-ctrl-set-lang="${lang.code}"
                      >
                        ${escapeHtml(lang.nativeName)}
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>

              ${
                fsSupported
                  ? `
                    <button class="btn btn-md btn-cyan" style="width:100%;" data-ctrl-toggle-fullscreen>
                      ${isFs ? t('ctrl.exitFullscreen') : t('ctrl.enterFullscreen')}
                    </button>
                  `
                  : ''
              }

              <button class="btn btn-lg btn-coral" style="width:100%;" data-ctrl-menu-disconnect>
                ${t('ctrl.disconnect')}
              </button>
            </div>
          </div>
        `;

    this.menuHost.innerHTML = `
      <button
        class="ctrl-corner-menu-btn"
        type="button"
        aria-label="Menu"
        data-ctrl-open-menu
      >
        ${menuIconSvg}
      </button>
      ${modalHtml}
    `;

    this.menuHost.querySelector('[data-ctrl-open-menu]')?.addEventListener('click', () => {
      this.vibrate(12);
      this.menuOpen = !this.menuOpen;
      this.confirmDisconnect = false;
      this.syncCornerMenuOverlay(container);
    });

    const closeMenu = () => {
      this.vibrate(10);
      this.menuOpen = false;
      this.confirmDisconnect = false;
      this.syncCornerMenuOverlay(container);
    };

    this.menuHost.querySelector('[data-ctrl-menu-close]')?.addEventListener('click', closeMenu);
    this.menuHost.querySelector('[data-ctrl-menu-backdrop]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeMenu();
    });

    this.menuHost.querySelectorAll<HTMLButtonElement>('[data-ctrl-set-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLang = btn.dataset.ctrlSetLang as LanguageCode;
        if (!nextLang || nextLang === getLanguage()) return;
        this.vibrate(14);
        setLanguage(nextLang);
        this.lastScreenKey = '';
        this.lastMenuKey = '';
        this.syncCornerMenuOverlay(container);
        this.render(container);
      });
    });

    this.menuHost.querySelector('[data-ctrl-toggle-fullscreen]')?.addEventListener('click', () => {
      this.vibrate(14);
      const action = isFullscreenActive()
        ? exitControllerFullscreen()
        : requestControllerFullscreen({ force: true });
      void action.finally(() => {
        this.menuOpen = false;
        this.confirmDisconnect = false;
        this.lastMenuKey = '';
        this.syncCornerMenuOverlay(container);
      });
    });

    this.menuHost.querySelector('[data-ctrl-menu-disconnect]')?.addEventListener('click', () => {
      this.vibrate(18);
      this.confirmDisconnect = true;
      this.syncCornerMenuOverlay(container);
    });

    this.menuHost.querySelector('[data-ctrl-confirm-cancel]')?.addEventListener('click', () => {
      this.vibrate(10);
      this.confirmDisconnect = false;
      this.syncCornerMenuOverlay(container);
    });

    this.menuHost.querySelector('[data-ctrl-confirm-yes]')?.addEventListener('click', () => {
      this.vibrate(20);
      this.menuOpen = false;
      this.confirmDisconnect = false;
      this.unmountCornerMenuOverlay();
      this.onExitToMenu();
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
