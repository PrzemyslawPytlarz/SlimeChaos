import {
  CosmeticHatId,
  EYE_STYLES,
  EyeStyleId,
  getCosmeticHatName,
  getEyeStyleName,
  getVisibleCosmeticHats,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from '../core/cosmetics';
import { localizeMapName, localizeModeName } from '../core/contentI18n';
import { t } from '../core/i18n';
import { formatKeyCode, inputBindings } from '../core/InputBindings';
import {
  applyMatchPreset,
  detectActiveMatchPreset,
  getActivePlayerSlots,
  getArenaSizeLabel,
  MATCH_PRESETS,
  MatchPresetId,
  MAX_CARDS_PER_DRAFT,
  MAX_PICKS_PER_PLAYER,
  MAX_PLAYER_JUMPS,
  MAX_ROUND_TIMER,
  MIN_CARDS_PER_DRAFT,
  MIN_PICKS_PER_PLAYER,
  MIN_PLAYER_JUMPS,
  MIN_ROUND_TIMER,
  saveHostColorIndex,
  saveHostEyeId,
  saveHostHatId,
  saveHostNickname,
} from '../core/MatchSettings';
import { AppRouter } from '../core/Router';
import {
  getSlimeColor,
  getSlotPalette,
  InputSlotType,
  MAX_PLAYERS,
  PlayerId,
  SLIME_COLORS,
} from '../core/types';
import { LobbyStationId } from '../match/LobbyWorld';
import { MatchManager } from '../match/MatchManager';
import { resolveLobbyTeamCount, TeamCountMode } from '../match/TeamAssignment';
import { NetworkHost } from '../net/NetworkHost';
import { bindArcadeSelects, closeActiveArcadeSelect, renderArcadeSelectHtml } from './ArcadeSelect';
import { renderQrCodeSvg } from './QrCodeSvg';
import { Wardrobe3DRenderer, WardrobePreviewEntry } from './Wardrobe3DRenderer';

const INPUT_OPTIONS: Array<{ value: InputSlotType; label: string }> = [
  { value: 'keyboard_p1', label: 'Keyboard P1 (WASD)' },
  { value: 'keyboard_p2', label: 'Keyboard P2 (Arrows)' },
  { value: 'gamepad_0', label: 'Gamepad 1' },
  { value: 'gamepad_1', label: 'Gamepad 2' },
  { value: 'gamepad_2', label: 'Gamepad 3' },
  { value: 'gamepad_3', label: 'Gamepad 4' },
  { value: 'bot', label: 'AI Bot' },
  { value: 'off', label: 'Off' },
];

function sliderPct(val: number, min: number, max: number): string {
  return `${(((val - min) / Math.max(1, max - min)) * 100).toFixed(1)}%`;
}

export type LobbyModalKind = 'none' | 'settings' | 'wardrobe' | 'invite_qr';
export type LobbyConfirmAction = 'none' | 'menu' | 'show_code' | 'stop_online';
type WardrobeTab = 'name' | 'color' | 'eyes' | 'hat';

export interface LobbyNavigationHandlers {
  onBackToMenu: () => void;
  onOpenCodex: () => void;
  onStartOnlineHost: () => void;
  onStopOnlineHost: () => void;
}

/**
 * Among Us-style Interactive 3D Walkable Lobby HUD:
 * - Transparent HUD over the walkable 3D Lobby map
 * - Top-center hideable Room Code pill ("HIDE CODE" / "SHOW CODE") for Online Host
 * - Walk up to SETTINGS PC -> press [E] (or click) to open Game Settings Computer Modal
 * - Walk up to WARDROBE -> press [E] (or click) to open Color & Nickname Wardrobe Modal
 */
export class LobbyUI {
  private codeVisible = true;
  private showAdvanced = false;
  private openModal: LobbyModalKind = 'none';
  private confirmAction: LobbyConfirmAction = 'none';
  private wardrobePlayerId: PlayerId = 0;
  private wardrobeTab: WardrobeTab = 'hat';
  private hatScrollTop = 0;
  private eyeScrollTop = 0;
  private colorScrollTop = 0;
  private nearStation: LobbyStationId | null = null;
  private nearPlayerId: PlayerId = 0;
  private containerRef: HTMLElement | null = null;
  private readonly wardrobe3D = new Wardrobe3DRenderer();

  constructor(
    private readonly match: MatchManager,
    private readonly netHost: NetworkHost,
    private readonly router: AppRouter,
    private readonly nav: LobbyNavigationHandlers
  ) {}

  public setInviteVisible(visible: boolean): void {
    this.codeVisible = visible;
    if (!visible && this.openModal === 'invite_qr') {
      this.openModal = 'none';
    }
  }

  public unmount(): void {
    closeActiveArcadeSelect();
    this.wardrobe3D.unmount();
  }

  public closeModal(): void {
    closeActiveArcadeSelect();
    if (this.confirmAction !== 'none') {
      this.confirmAction = 'none';
      if (this.containerRef) this.render(this.containerRef);
      return;
    }
    if (this.openModal === 'none') return;
    this.openModal = 'none';
    this.wardrobe3D.unmount();
    if (this.containerRef) this.render(this.containerRef);
  }

  public isModalOpen(): boolean {
    return this.openModal !== 'none' || this.confirmAction !== 'none';
  }

  public getFrozenSlotIds(): Set<PlayerId> {
    const out = new Set<PlayerId>();
    if (!this.isModalOpen()) return out;
    // Freeze local human players while interacting with a modal so typing/clicking never moves them
    for (const slot of this.match.settings.players) {
      if (slot.input !== 'off' && slot.input !== 'bot' && slot.input !== 'remote') {
        out.add(slot.id);
      }
    }
    return out;
  }

  public openStation(station: LobbyStationId, playerId?: PlayerId): void {
    if (station === 'wardrobe') {
      if (playerId !== undefined) {
        this.wardrobePlayerId = playerId;
      } else {
        const localHuman = this.match.settings.players.find(
          (s) => s.input !== 'off' && s.input !== 'bot' && s.input !== 'remote'
        );
        this.wardrobePlayerId = localHuman?.id ?? 0;
      }
      this.openModal = 'wardrobe';
    } else {
      this.openModal = 'settings';
    }
    this.match.audio.playUiClick();
    if (this.containerRef) this.render(this.containerRef);
  }

  /**
   * Lightweight 60 Hz HUD proximity check — updates ONLY the bottom prompt button in-place!
   */
  public updateProximityPrompt(container: HTMLElement): void {
    if (!this.match.lobbyWorld) return;
    let foundStation: LobbyStationId | null = null;
    let foundPlayer: PlayerId = 0;

    for (const slot of this.match.settings.players) {
      if (slot.input === 'off' || slot.input === 'bot' || slot.input === 'remote') continue;
      const st = this.match.lobbyWorld.getNearStation(slot.id);
      if (st) {
        foundStation = st;
        foundPlayer = slot.id;
        break;
      }
    }

    if (foundStation === this.nearStation && foundPlayer === this.nearPlayerId) return;
    this.nearStation = foundStation;
    this.nearPlayerId = foundPlayer;

    const promptSlot = container.querySelector<HTMLElement>('[data-lobby-prompt-slot]');
    if (!promptSlot) return;

    if (!foundStation || this.openModal !== 'none') {
      promptSlot.innerHTML = '';
      return;
    }

    const isSettings = foundStation === 'settings';
    const actionKeyLabel = formatKeyCode(inputBindings.getLiveRef().keyboardP1.action);
    promptSlot.innerHTML = `
      <button
        class="btn btn-md ${isSettings ? 'btn-cyan' : 'btn-gold'} lobby-interact-prompt"
        data-open-near-station
      >
        [${actionKeyLabel}] ${isSettings ? t('lobby.settingsPc') : t('lobby.wardrobe')}
      </button>
    `;
    promptSlot.querySelector('[data-open-near-station]')?.addEventListener('click', () => {
      this.openStation(foundStation!, foundPlayer);
    });
  }

  public render(container: HTMLElement): void {
    this.containerRef = container;
    const s = this.match.settings;
    const activeSlots = getActivePlayerSlots(s);
    const activeCount = activeSlots.length;
    const canStart = activeCount >= 2;
    const isOnline = this.netHost.isActive();

    const startLabel =
      s.modeRotation === 'vote_pool' ? t('lobby.proceedVote') : t('lobby.startMatch');

    const joinUrl = isOnline
      ? this.router.buildAbsoluteUrl({ page: 'join', roomCode: this.netHost.roomCode })
      : '';
    const controllerUrl = isOnline
      ? this.router.buildAbsoluteUrl({ page: 'controller', roomCode: this.netHost.roomCode })
      : '';

    const statusBg =
      this.netHost.status === 'online' && this.netHost.cloudConnected
        ? '#2ED573; color:#fff;'
        : this.netHost.status === 'error'
          ? '#FF4757; color:#fff;'
          : '#FFB703;';

    const topCodeBarHtml = !isOnline
      ? ''
      : this.codeVisible
        ? `
          <div class="lobby-top-code-pill">
            <span class="lobby-status-dot" style="background:${statusBg.split(';')[0]};"></span>
            <button
              class="lobby-code-btn"
              type="button"
              title="${t('lobby.copyCode')}"
              data-copy-text="${escapeHtml(this.netHost.roomCode)}"
              data-copy-label="${escapeHtml(t('lobby.codePrefix', { code: this.netHost.roomCode }))}"
            >${t('lobby.codePrefix', { code: this.netHost.roomCode })}</button>
            <button class="btn btn-sm btn-cyan" style="padding:4px 10px; font-size:11px;" data-copy-text="${escapeHtml(joinUrl)}">${t('lobby.link')}</button>
            <button class="btn btn-sm btn-gold" style="padding:4px 10px; font-size:11px;" data-open-qr>${t('lobby.qr')}</button>
            ${
              this.netHost.status === 'online' && !this.netHost.cloudConnected
                ? `<button class="btn btn-sm btn-coral" style="padding:4px 10px; font-size:11px;" data-retry-cloud>${t('lobby.retryCloud')}</button>`
                : ''
            }
            <button class="btn btn-sm btn-white" style="padding:4px 10px; font-size:11px;" data-toggle-code>${t('lobby.hideCode')}</button>
          </div>
        `
        : `
          <div class="lobby-top-code-pill compact">
            <span class="lobby-status-dot" style="background:${statusBg.split(';')[0]};"></span>
            <button class="btn btn-sm btn-gold" style="padding:4px 12px; font-size:12px;" data-toggle-code>${t('lobby.showCode')}</button>
          </div>
        `;

    const actionKeyLabel = formatKeyCode(inputBindings.getLiveRef().keyboardP1.action);
    const promptHtml =
      this.nearStation && this.openModal === 'none'
        ? `
          <button
            class="btn btn-md ${this.nearStation === 'settings' ? 'btn-cyan' : 'btn-gold'} lobby-interact-prompt"
            data-open-near-station
          >
            [${actionKeyLabel}] ${this.nearStation === 'settings' ? t('lobby.settingsPc') : t('lobby.wardrobe')}
          </button>
        `
        : '';

    const modalHtml =
      this.openModal === 'settings'
        ? this.buildSettingsModalHtml()
        : this.openModal === 'wardrobe'
          ? this.buildWardrobeModalHtml()
          : this.openModal === 'invite_qr' && isOnline
            ? this.buildQrModalHtml(joinUrl, controllerUrl)
            : '';

    const confirmHtml = this.buildConfirmModalHtml(isOnline);

    const localHostSlotId =
      s.players.find((p) => p.input !== 'off' && p.input !== 'bot' && p.input !== 'remote')?.id ?? null;

    closeActiveArcadeSelect();
    container.innerHTML = `
      <div class="lobby-hud-layer">
        <!-- Top HUD Bar (ESC opens Pause Menu; top-center hideable Room Code) -->
        <div class="lobby-hud-top">
          <div class="lobby-hud-group">
            ${
              !isOnline
                ? `<button class="btn btn-sm btn-green" data-act="start-online">${t('menu.hostOnline')}</button>`
                : ''
            }
          </div>

          <div class="lobby-hud-center-top">
            ${topCodeBarHtml}
          </div>

          <div class="lobby-hud-group"></div>
        </div>

        <!-- Left-Center Vertical Player List -->
        <div class="lobby-players-panel">
          <div class="lobby-players-head">
            <span>${t('lobby.players')}</span>
            <span class="mini-pill" data-lobby-count style="background:#FFE66D; font-size:12px; padding:2px 9px;">${activeCount}/${MAX_PLAYERS}</span>
          </div>
          ${
            activeCount > 4
              ? `<div class="mini-pill" style="background:#DFF8FF; font-size:11px; text-align:center;">${getArenaSizeLabel(activeCount)}</div>`
              : ''
          }
          <div class="lobby-players-list">
            ${
              activeSlots.length === 0
                ? `<div class="lobby-players-empty">${t('lobby.waitingPlayers')}</div>`
                : activeSlots
                    .map((slot) => {
                      const pal = getSlotPalette(slot);
                      const rp = this.netHost.getRemotePlayerForSlot(slot.id);
                      const isMe = slot.id === localHostSlotId;
                      const tag = rp
                        ? rp.kind === 'controller'
                          ? t('lobby.phone')
                          : t('lobby.pc')
                        : slot.input === 'bot'
                          ? t('lobby.bot')
                          : t('lobby.host');
                      return `
                        <div class="lobby-player-row ${isMe ? 'is-me' : ''}" style="${isMe ? `border-color:${pal.css};` : ''}">
                          <span class="lobby-roster-dot" style="background:${pal.css};"></span>
                          <span class="lobby-player-row-name">${escapeHtml(slot.name)}</span>
                          ${isMe ? `<span class="mini-pill" style="background:${pal.css}; color:#fff; font-size:10px; padding:1px 7px;">${t('lobby.you')}</span>` : ''}
                          <span class="lobby-roster-tag">${tag}</span>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>

        <!-- Bottom HUD Bar -->
        <div class="lobby-hud-bottom">
          <div></div>

          <div class="lobby-bottom-center">
            <div data-lobby-prompt-slot>${promptHtml}</div>
            <button
              class="btn btn-lg ${canStart ? 'btn-green' : 'btn-white'}"
              data-act="start"
              style="min-width:290px;"
              ${canStart ? '' : 'disabled'}
            >
              ${startLabel}
            </button>
          </div>

          <div class="lobby-quick-stations">
            <button class="btn btn-sm btn-cyan" data-quick-station="settings">${t('lobby.settingsPc')}</button>
            <button class="btn btn-sm btn-gold" data-quick-station="wardrobe">${t('lobby.wardrobe')}</button>
          </div>
        </div>
      </div>

      ${modalHtml}
      ${confirmHtml}
    `;

    // Bind Top & Bottom HUD events
    container.querySelector('[data-act="back"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.confirmAction = 'menu';
      this.render(container);
    });
    container.querySelector('[data-act="start-online"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.nav.onStartOnlineHost();
    });
    container.querySelector('[data-toggle-code]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      if (this.codeVisible) {
        this.codeVisible = false;
        this.render(container);
      } else {
        this.confirmAction = 'show_code';
        this.render(container);
      }
    });
    container.querySelector('[data-open-qr]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.openModal = 'invite_qr';
      this.render(container);
    });
    container.querySelector('[data-retry-cloud]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.netHost.retryCloudSignaling();
    });
    container.querySelector('[data-open-near-station]')?.addEventListener('click', () => {
      if (this.nearStation) this.openStation(this.nearStation, this.nearPlayerId);
    });
    container.querySelectorAll<HTMLElement>('[data-quick-station]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.quickStation as LobbyStationId;
        this.openStation(st);
      });
    });
    container.querySelector('[data-act="start"]')?.addEventListener('click', () => {
      if (getActivePlayerSlots(this.match.settings).length < 2) {
        this.match.audio.playWarning();
        return;
      }
      this.openModal = 'none';
      this.confirmAction = 'none';
      this.wardrobe3D.unmount();
      this.match.audio.playCardReveal();
      this.match.startMatch();
    });

    this.bindCopyButtons(container);

    // Bind modal interactions if open
    if (this.openModal === 'settings') {
      this.wardrobe3D.unmount();
      this.bindSettingsModalEvents(container);
    } else if (this.openModal === 'wardrobe') {
      this.bindWardrobeModalEvents(container);
      if (this.confirmAction === 'none') {
        this.mountWardrobe3D(container);
      } else {
        this.wardrobe3D.unmount();
      }
    } else if (this.openModal === 'invite_qr') {
      this.wardrobe3D.unmount();
      this.bindModalCloseEvents(container);
      container.querySelector('[data-toggle-tv-mode]')?.addEventListener('click', () => {
        this.match.audio.playUiClick();
        this.netHost.setHostScreenOnly(!this.netHost.hostScreenOnly);
      });
      container.querySelector('[data-act="stop-online"]')?.addEventListener('click', () => {
        this.match.audio.playUiClick();
        this.confirmAction = 'stop_online';
        this.render(container);
      });
    } else {
      this.wardrobe3D.unmount();
    }

    if (this.confirmAction !== 'none') {
      this.bindConfirmModalEvents(container);
    }
  }

  private buildConfirmModalHtml(isOnline: boolean): string {
    if (this.confirmAction === 'none') return '';
    let title = t('pause.confirmMenuTitle');
    let desc = '';
    let confirmLabel = t('pause.confirmYes');
    let confirmBtnClass = 'btn-coral';

    if (this.confirmAction === 'menu') {
      title = t('pause.confirmMenuTitle');
      desc = isOnline
        ? t('lobby.confirmCloseRoomBody')
        : t('pause.confirmMenuBody');
      confirmLabel = t('pause.confirmYes');
      confirmBtnClass = 'btn-coral';
    } else if (this.confirmAction === 'show_code') {
      title = t('lobby.confirmShowTitle');
      desc = t('lobby.confirmShowBody');
      confirmLabel = t('lobby.confirmShowYes');
      confirmBtnClass = 'btn-gold';
    } else if (this.confirmAction === 'stop_online') {
      title = t('lobby.confirmCloseRoomTitle');
      desc = t('lobby.confirmCloseRoomBody');
      confirmLabel = t('lobby.confirmCloseRoomYes');
      confirmBtnClass = 'btn-coral';
    }

    return `
      <div class="lobby-modal-backdrop lobby-confirm-backdrop" data-confirm-backdrop>
        <div class="panel lobby-confirm-card">
          <h2 style="margin:0; font-size:24px; font-weight:900;">${title}</h2>
          <p style="margin:0; font-size:14px; font-weight:700; color:var(--ink-muted); line-height:1.4;">
            ${desc}
          </p>
          <div class="lobby-confirm-actions">
            <button class="btn btn-md btn-white" data-confirm-cancel>${t('pause.confirmCancel')}</button>
            <button class="btn btn-md ${confirmBtnClass}" data-confirm-yes>${confirmLabel}</button>
          </div>
        </div>
      </div>
    `;
  }

  private bindConfirmModalEvents(container: HTMLElement): void {
    const cancel = () => {
      this.match.audio.playUiClick();
      this.confirmAction = 'none';
      this.render(container);
    };
    container.querySelector('[data-confirm-cancel]')?.addEventListener('click', cancel);
    container.querySelector('[data-confirm-backdrop]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) cancel();
    });
    container.querySelector('[data-confirm-yes]')?.addEventListener('click', () => {
      const action = this.confirmAction;
      this.confirmAction = 'none';
      this.match.audio.playUiClick();
      if (action === 'menu') {
        this.openModal = 'none';
        this.nav.onBackToMenu();
      } else if (action === 'show_code') {
        this.codeVisible = true;
        this.render(container);
      } else if (action === 'stop_online') {
        this.openModal = 'none';
        this.nav.onStopOnlineHost();
      }
    });
  }

  private buildSettingsModalHtml(): string {
    const s = this.match.settings;
    const reg = this.match.registry;
    const isOnline = this.netHost.isActive();
    const activeCount = getActivePlayerSlots(s).length;
    const hasBots = s.players.some((p) => p.input === 'bot');

    // Show all active slots + up to 2 open slots (min 4 rows) so 2-4p stays clean while scaling to 16p!
    const visibleSlots = s.players.filter((slot, idx) => {
      if (slot.input !== 'off') return true;
      if (idx < 4) return true;
      const openBefore = s.players.slice(0, idx).filter((p) => p.input === 'off').length;
      return openBefore < 2;
    });

    return `
      <div class="lobby-modal-backdrop" data-modal-backdrop>
        <div class="panel lobby-modal-card lobby-modal-wide">
          <div class="lobby-modal-header">
            <div style="display:flex; align-items:center; gap:10px;">
              <span class="mini-pill" style="background:#00B4D8; color:#fff; font-size:12px;">${t('lobby.pc')}</span>
              <h2 style="margin:0; font-size:22px; font-weight:900;">${t('lobby.settingsPc')}</h2>
              <span class="mini-pill" style="background:#DFF8FF; font-size:11px;">${getArenaSizeLabel(activeCount)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              ${
                isOnline
                  ? `
                    <button class="btn btn-sm ${this.netHost.hostScreenOnly ? 'btn-purple' : 'btn-white'}" data-toggle-tv-mode>
                      ${this.netHost.hostScreenOnly ? `${t('lobby.hostScreenOnly')}: ${t('lobby.on')}` : `${t('lobby.host')} (P1)`}
                    </button>
                    <button class="btn btn-sm btn-coral" data-act="stop-online">${t('lobby.closeRoom')}</button>
                  `
                  : ''
              }
              <button class="btn btn-sm btn-white" data-close-modal>${t('lobby.closeEsc')}</button>
            </div>
          </div>

          <div class="lobby-modal-grid">
            <!-- Left: Players & Bots (up to 16!) -->
            <div class="lobby-modal-section">
              <div class="lobby-card-head">
                <h3 class="lobby-card-title">${t('lobby.players')} (${activeCount}/${MAX_PLAYERS})</h3>
                <div style="display:flex; gap:6px;">
                  <button class="btn btn-sm btn-green" style="padding:4px 10px; font-size:11px;" data-add-bot ${activeCount >= MAX_PLAYERS ? 'disabled' : ''}>${t('lobby.addBot')}</button>
                  ${hasBots ? `<button class="btn btn-sm btn-white" style="padding:4px 9px; font-size:11px;" data-clear-bots>${t('lobby.removeBot')} ${t('lobby.botsLabel').toUpperCase()}</button>` : ''}
                </div>
              </div>
              <div class="lobby-slots-scroll">
                ${visibleSlots
                  .map((slot) => {
                    const idx = slot.id;
                    const pal = getSlotPalette(slot);
                    const remoteInfo = this.netHost.getRemotePlayerForSlot(slot.id);
                    const isRemote = slot.input === 'remote' && remoteInfo;
                    return `
                      <div class="slot-row" data-slot-row="${idx}" style="${slot.input === 'off' ? 'opacity:0.55;' : ''}">
                        <div class="slot-badge" style="background:${pal.css};">${pal.label}</div>
                        ${
                          isRemote
                            ? `<div class="remote-slot-name" title="${escapeHtml(slot.name)}">${escapeHtml(slot.name)}</div>`
                            : `<input
                                class="lobby-input"
                                type="text"
                                maxlength="16"
                                value="${escapeHtml(slot.name)}"
                                data-player-name="${idx}"
                              />`
                        }
                        ${
                          isRemote
                            ? `
                              <div class="remote-slot-pill-box">
                                <span class="mini-pill" style="background:${remoteInfo.connected ? '#DFF8FF' : '#FFE3E6'};">
                                  ${remoteInfo.kind === 'controller' ? t('lobby.phone') : t('lobby.pc')}${remoteInfo.connected ? '' : ` ${t('lobby.off')}`}
                                </span>
                                <button class="btn btn-sm btn-coral" style="padding:4px 9px; font-size:11px;" data-kick-slot="${idx}">${t('lobby.kick')}</button>
                              </div>
                            `
                            : renderArcadeSelectHtml({
                                dataAttr: `data-player-input="${idx}"`,
                                value: slot.input,
                                options: INPUT_OPTIONS,
                              })
                        }
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>

            <!-- Right: Core Game Rules + Expandable More Options -->
            <div class="lobby-modal-section">
              <div class="lobby-card-head">
                <h3 class="lobby-card-title">${t('lobby.matchRules')}</h3>
                <button class="btn btn-sm btn-white" data-toggle-advanced style="padding:4px 10px; font-size:11px;">
                  ${this.showAdvanced ? '-' : '+'}
                </button>
              </div>

              <div class="preset-bar" aria-label="${t('lobby.presetsLabel')}">
                ${(() => {
                  const activePreset = detectActiveMatchPreset(s);
                  return MATCH_PRESETS.map((preset) => {
                    const isActive = activePreset === preset.id;
                    return `
                      <button
                        class="preset-chip ${isActive ? 'active' : ''}"
                        type="button"
                        data-apply-preset="${preset.id}"
                        style="--preset-accent:${preset.accent};"
                      >
                        ${t(`lobby.preset.${preset.id}`)}
                      </button>
                    `;
                  }).join('');
                })()}
              </div>

              <div class="setting-row">
                <div class="setting-label-col">
                  <span class="setting-label">${t('lobby.picksPerPlayer')}</span>
                  <span class="setting-desc">${t('lobby.picksPerPlayerDesc')}</span>
                </div>
                <div class="slider-wrap">
                  <div class="slider-track-shell" style="--slider-pct:${sliderPct(s.picksPerPlayer, MIN_PICKS_PER_PLAYER, MAX_PICKS_PER_PLAYER)};">
                    <div class="slider-track-rail"><div class="slider-track-fill"></div></div>
                    <input
                      class="game-slider"
                      type="range"
                      min="${MIN_PICKS_PER_PLAYER}"
                      max="${MAX_PICKS_PER_PLAYER}"
                      value="${s.picksPerPlayer}"
                      data-setting="picksPerPlayer"
                    />
                  </div>
                  <div class="slider-val-box">
                    <input
                      class="slider-val-input"
                      type="number"
                      min="${MIN_PICKS_PER_PLAYER}"
                      max="${MAX_PICKS_PER_PLAYER}"
                      value="${s.picksPerPlayer}"
                      data-setting-num="picksPerPlayer"
                    />
                  </div>
                </div>
              </div>

              <div class="setting-row">
                <div class="setting-label-col">
                  <span class="setting-label">${t('lobby.roundTimer')}</span>
                  <span class="setting-desc">${t('lobby.roundTimerDesc')}</span>
                </div>
                <div class="slider-wrap">
                  <div class="slider-track-shell" style="--slider-pct:${sliderPct(s.roundTimerSeconds, MIN_ROUND_TIMER, MAX_ROUND_TIMER)};">
                    <div class="slider-track-rail"><div class="slider-track-fill"></div></div>
                    <input
                      class="game-slider"
                      type="range"
                      min="${MIN_ROUND_TIMER}"
                      max="${MAX_ROUND_TIMER}"
                      step="5"
                      value="${s.roundTimerSeconds}"
                      data-setting="roundTimerSeconds"
                    />
                  </div>
                  <div class="slider-val-box">
                    <input
                      class="slider-val-input"
                      type="number"
                      min="${MIN_ROUND_TIMER}"
                      max="${MAX_ROUND_TIMER}"
                      value="${s.roundTimerSeconds}"
                      data-setting-num="roundTimerSeconds"
                    />
                    <span class="slider-val-unit">s</span>
                  </div>
                </div>
              </div>

              <div class="setting-row">
                <div class="setting-label-col">
                  <span class="setting-label">${t('lobby.modePool')}</span>
                  <span class="setting-desc">${t('lobby.modePoolDesc')}</span>
                </div>
                ${renderArcadeSelectHtml({
                  className: 'setting-select',
                  dataAttr: 'data-select="modeRotation"',
                  value: s.modeRotation,
                  options: [
                    { value: 'vote_pool', label: t('lobby.modeVotePool') },
                    ...reg.modes.map((m) => ({ value: m.id, label: localizeModeName(m) })),
                  ],
                })}
              </div>

              <div class="setting-row" style="${this.showAdvanced ? '' : 'border-bottom:none;'}">
                <div class="setting-label-col">
                  <span class="setting-label">${t('lobby.mapPool')}</span>
                  <span class="setting-desc">${t('lobby.mapPoolDesc')}</span>
                </div>
                ${renderArcadeSelectHtml({
                  className: 'setting-select',
                  dataAttr: 'data-select="mapRotation"',
                  value: s.mapRotation,
                  options: [
                    { value: 'liked_pool', label: t('lobby.likedMapsPool') },
                    ...reg.maps.map((m) => ({ value: m.id, label: localizeMapName(m) })),
                  ],
                })}
              </div>

              ${
                this.showAdvanced
                  ? `
                    <div class="advanced-settings-box">
                      <div class="setting-row">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.cardsPerDraft')}</span>
                          <span class="setting-desc">${t('lobby.cardsPerDraftDesc')}</span>
                        </div>
                        <div class="slider-wrap">
                          <div class="slider-track-shell" style="--slider-pct:${sliderPct(s.cardsPerDraft, MIN_CARDS_PER_DRAFT, MAX_CARDS_PER_DRAFT)};">
                            <div class="slider-track-rail"><div class="slider-track-fill"></div></div>
                            <input
                              class="game-slider"
                              type="range"
                              min="${MIN_CARDS_PER_DRAFT}"
                              max="${MAX_CARDS_PER_DRAFT}"
                              value="${s.cardsPerDraft}"
                              data-setting="cardsPerDraft"
                            />
                          </div>
                          <div class="slider-val-box">
                            <input
                              class="slider-val-input"
                              type="number"
                              min="${MIN_CARDS_PER_DRAFT}"
                              max="${MAX_CARDS_PER_DRAFT}"
                              value="${s.cardsPerDraft}"
                              data-setting-num="cardsPerDraft"
                            />
                          </div>
                        </div>
                      </div>

                      <div class="setting-row">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.playerJumps')}</span>
                          <span class="setting-desc">${t('lobby.playerJumpsDesc')}</span>
                        </div>
                        <div class="slider-wrap">
                          <div class="slider-track-shell" style="--slider-pct:${sliderPct(s.playerJumps, MIN_PLAYER_JUMPS, MAX_PLAYER_JUMPS)};">
                            <div class="slider-track-rail"><div class="slider-track-fill"></div></div>
                            <input
                              class="game-slider"
                              type="range"
                              min="${MIN_PLAYER_JUMPS}"
                              max="${MAX_PLAYER_JUMPS}"
                              value="${s.playerJumps}"
                              data-setting="playerJumps"
                            />
                          </div>
                          <div class="slider-val-box">
                            <input
                              class="slider-val-input"
                              type="number"
                              min="${MIN_PLAYER_JUMPS}"
                              max="${MAX_PLAYER_JUMPS}"
                              value="${s.playerJumps}"
                              data-setting-num="playerJumps"
                            />
                          </div>
                        </div>
                      </div>

                      <div class="setting-row">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.cleanFirstRound')}</span>
                          <span class="setting-desc">${t('lobby.cleanFirstRoundDesc')}</span>
                        </div>
                        <button class="btn btn-sm ${s.cleanFirstRound ? 'btn-green' : 'btn-white'}" data-toggle="cleanFirstRound">
                          ${s.cleanFirstRound ? t('lobby.on') : t('lobby.off')}
                        </button>
                      </div>

                      <div class="setting-row">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.conflictPolicy')}</span>
                          <span class="setting-desc">${t('lobby.conflictPolicyDesc')}</span>
                        </div>
                        <button class="btn btn-sm ${s.conflictPolicy === 'BLOCK' ? 'btn-coral' : 'btn-purple'}" data-toggle="conflictPolicy">
                          ${s.conflictPolicy === 'BLOCK' ? t('lobby.conflictBlock') : t('lobby.conflictReplace')}
                        </button>
                      </div>

                      <div class="setting-row">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.doubleFinal')}</span>
                          <span class="setting-desc">${t('lobby.doubleFinalDesc')}</span>
                        </div>
                        <button class="btn btn-sm ${s.doubleFinalRoundPoints ? 'btn-gold' : 'btn-white'}" data-toggle="doubleFinalRoundPoints">
                          ${s.doubleFinalRoundPoints ? t('lobby.on2x') : t('lobby.off')}
                        </button>
                      </div>

                      <div class="setting-row">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.teamCount')}</span>
                          <span class="setting-desc">
                            ${t('lobby.teamCountDesc')} ${(() => {
                              const resolved = resolveLobbyTeamCount(
                                activeCount,
                                s.teamCountMode,
                                s.fairTeamsOnly
                              );
                              return resolved !== null
                                ? t('lobby.teamStatusOk', { count: resolved })
                                : t('lobby.teamStatusOff', { players: activeCount });
                            })()}
                          </span>
                        </div>
                        ${renderArcadeSelectHtml({
                          className: 'setting-select',
                          dataAttr: 'data-select="teamCountMode"',
                          value: String(s.teamCountMode),
                          options: [
                            { value: 'auto', label: t('lobby.teamAuto') },
                            { value: '2', label: t('lobby.teamN', { count: 2 }) },
                            { value: '3', label: t('lobby.teamN', { count: 3 }) },
                            { value: '4', label: t('lobby.teamN', { count: 4 }) },
                          ],
                        })}
                      </div>

                      <div class="setting-row" style="border-bottom:none; padding-bottom:0;">
                        <div class="setting-label-col">
                          <span class="setting-label">${t('lobby.fairTeams')}</span>
                          <span class="setting-desc">${t('lobby.fairTeamsDesc')}</span>
                        </div>
                        <button class="btn btn-sm ${s.fairTeamsOnly ? 'btn-green' : 'btn-white'}" data-toggle="fairTeamsOnly">
                          ${s.fairTeamsOnly ? t('lobby.on') : t('lobby.off')}
                        </button>
                      </div>
                    </div>
                  `
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private buildWardrobeModalHtml(): string {
    const slot = this.match.settings.players[this.wardrobePlayerId];
    const currentColor = getSlimeColor(slot?.colorIndex, this.wardrobePlayerId);
    const currentHat = sanitizeCosmeticHatId(slot?.hatId);
    const currentEye = sanitizeEyeStyleId(slot?.eyeId);
    const visibleHats = getVisibleCosmeticHats(this.match.getUnlockedHats(this.wardrobePlayerId));
    const takenColors = new Set(
      this.match.settings.players
        .filter((p) => p.id !== this.wardrobePlayerId && p.input !== 'off')
        .map((p) => p.colorIndex ?? p.id)
    );

    const localHumanSlots = this.match.settings.players.filter(
      (p) => p.input !== 'off' && p.input !== 'bot' && p.input !== 'remote'
    );

    const slimePreviewHtml = `
      <div class="wardrobe-preview-stage">
        <div class="wardrobe-slime-3d-box" data-wardrobe-slime="${currentColor.hex}" data-wardrobe-slime-hat="${currentHat}" data-wardrobe-slime-eye="${currentEye}"></div>
        <div class="wardrobe-color-label" data-wardrobe-color-label>
          ${escapeHtml(slot?.name ?? 'Player 1')}
        </div>
      </div>
    `;

    let tabBodyHtml = '';
    if (this.wardrobeTab === 'name') {
      tabBodyHtml = `
        <div class="wardrobe-field">
          <label class="join-label" for="wardrobe-nick-input">${t('lobby.yourName')}</label>
          <input
            id="wardrobe-nick-input"
            class="lobby-input"
            style="font-size:18px; height:48px; text-align:center;"
            type="text"
            maxlength="16"
            value="${escapeHtml(slot?.name ?? 'Player 1')}"
          />
        </div>
      `;
    } else if (this.wardrobeTab === 'color') {
      tabBodyHtml = `
        <div class="wardrobe-field">
          <div class="wardrobe-color-scroll" data-wardrobe-color-scroll>
            <div class="wardrobe-swatches">
              ${SLIME_COLORS.map((c) => {
                const isSelected = c.index === currentColor.index;
                const isTaken = takenColors.has(c.index);
                return `
                  <button
                    class="color-swatch ${isSelected ? 'selected' : ''} ${isTaken ? 'taken' : ''}"
                    type="button"
                    style="background:${c.css};"
                    title="${c.name}${isTaken ? ` ${t('lobby.taken')}` : ''}"
                    data-pick-color="${c.index}"
                    ${isTaken ? 'disabled' : ''}
                  >
                    ${isSelected ? 'OK' : isTaken ? 'X' : ''}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    } else if (this.wardrobeTab === 'eyes') {
      tabBodyHtml = `
        <div class="wardrobe-eye-scroll" data-wardrobe-scroll-clip data-wardrobe-eye-scroll>
          <div class="wardrobe-eye-grid">
            ${EYE_STYLES.map((eye) => {
              const isSelected = eye.id === currentEye;
              return `
                <button
                  class="hat-choice-btn hat-choice-3d eye-choice-btn ${isSelected ? 'selected' : ''}"
                  type="button"
                  data-pick-eye="${eye.id}"
                  title="${escapeHtml(getEyeStyleName(eye.id))}"
                >
                  <span class="hat-3d-viewport eye-3d-viewport" data-wardrobe-eye="${eye.id}" data-wardrobe-eye-color="${currentColor.hex}"></span>
                  <span class="hat-choice-name">${escapeHtml(getEyeStyleName(eye.id))}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `;
    } else {
      tabBodyHtml = `
        <div class="wardrobe-hat-scroll" data-wardrobe-scroll-clip>
          <div class="wardrobe-hat-grid-noscroll">
            ${visibleHats.map((hat) => {
              const isSelected = hat.id === currentHat;
              return `
                <button
                  class="hat-choice-btn hat-choice-3d ${isSelected ? 'selected' : ''} ${hat.secret ? 'is-secret-hat' : ''}"
                  type="button"
                  data-pick-hat="${hat.id}"
                  title="${escapeHtml(getCosmeticHatName(hat.id))}"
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
    }

    return `
      <div class="lobby-modal-backdrop" data-modal-backdrop>
        <div class="panel lobby-modal-card lobby-modal-wardrobe">
          <div class="lobby-modal-header">
            <div style="display:flex; align-items:center; gap:10px;">
              <span class="mini-pill" style="background:#FFB703; font-size:12px;">${t('lobby.wardrobe')}</span>
              <h2 style="margin:0; font-size:21px; font-weight:900;">${t('lobby.playerSelect')}</h2>
            </div>
            <button class="btn btn-sm btn-white" data-close-modal>${t('lobby.closeEsc')}</button>
          </div>

          ${
            localHumanSlots.length > 1
              ? `
                <div style="display:flex; gap:8px; justify-content:center;">
                  ${localHumanSlots
                    .map((ls) => {
                      const p = getSlotPalette(ls);
                      const active = ls.id === this.wardrobePlayerId;
                      return `
                        <button
                          class="btn btn-sm"
                          style="background:${p.css}; color:#fff; outline:${active ? '4px solid #FFB703' : 'none'}; opacity:${active ? 1 : 0.65};"
                          data-wardrobe-player="${ls.id}"
                        >
                          ${p.label} · ${escapeHtml(ls.name)}
                        </button>
                      `;
                    })
                    .join('')}
                </div>
              `
              : ''
          }

          <div class="wardrobe-tabs">
            <button class="tab-btn ${this.wardrobeTab === 'name' ? 'active' : ''}" data-wardrobe-tab="name">
              ${t('lobby.yourName')}
            </button>
            <button class="tab-btn ${this.wardrobeTab === 'color' ? 'active' : ''}" data-wardrobe-tab="color">
              ${t('lobby.slimeColor')}
            </button>
            <button class="tab-btn ${this.wardrobeTab === 'eyes' ? 'active' : ''}" data-wardrobe-tab="eyes">
              ${t('lobby.slimeEyes')} (${EYE_STYLES.length})
            </button>
            <button class="tab-btn ${this.wardrobeTab === 'hat' ? 'active' : ''}" data-wardrobe-tab="hat">
              ${t('lobby.slimeHat')} (${visibleHats.length - 1})
            </button>
          </div>

          <div class="wardrobe-body-layout">
            ${slimePreviewHtml}
            <div class="wardrobe-tab-content">
              ${tabBodyHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private mountWardrobe3D(container: HTMLElement): void {
    const entries: WardrobePreviewEntry[] = [];
    const slimeEl = container.querySelector<HTMLElement>('[data-wardrobe-slime]');
    if (slimeEl) {
      entries.push({
        kind: 'slime',
        key: 'host-wardrobe-slime',
        element: slimeEl,
        colorHex: Number(slimeEl.getAttribute('data-wardrobe-slime') || 0xff4757),
        hatId: sanitizeCosmeticHatId(slimeEl.getAttribute('data-wardrobe-slime-hat')),
        eyeId: sanitizeEyeStyleId(slimeEl.getAttribute('data-wardrobe-slime-eye')),
        spin: false,
      });
    }
    container.querySelectorAll<HTMLElement>('[data-wardrobe-hat]').forEach((el) => {
      const hatId = sanitizeCosmeticHatId(el.getAttribute('data-wardrobe-hat'));
      if (hatId !== 'none') {
        entries.push({ kind: 'hat', key: `host-hat:${hatId}`, element: el, hatId });
      }
    });
    container.querySelectorAll<HTMLElement>('[data-wardrobe-eye]').forEach((el) => {
      const eyeId = sanitizeEyeStyleId(el.getAttribute('data-wardrobe-eye'));
      const colorHex = Number(el.getAttribute('data-wardrobe-eye-color') || 0xff4757);
      entries.push({ kind: 'eye', key: `host-eye:${eyeId}`, element: el, eyeId, colorHex });
    });
    this.wardrobe3D.mount(entries);
  }

  private buildQrModalHtml(joinUrl: string, controllerUrl: string): string {
    const qrSvg = renderQrCodeSvg(controllerUrl, 168);
    return `
      <div class="lobby-modal-backdrop" data-modal-backdrop>
        <div class="panel lobby-modal-card lobby-modal-qr">
          <div class="lobby-modal-header">
            <h2 style="margin:0; font-size:21px; font-weight:900;">${t('lobby.inviteTitle')}</h2>
            <button class="btn btn-sm btn-white" data-close-modal>${t('lobby.closeModal')}</button>
          </div>

          <div style="display:flex; flex-direction:column; align-items:center; gap:12px;">
            <button
              class="online-code-value"
              type="button"
              data-copy-text="${escapeHtml(this.netHost.roomCode)}"
              data-copy-label="${escapeHtml(this.netHost.roomCode)}"
            >${this.netHost.roomCode}</button>

            <div class="online-qr-box">
              ${qrSvg}
              <span class="online-qr-caption">${t('lobby.scanPhone')}</span>
            </div>

            <div class="online-actions-row" style="justify-content:center;">
              <button class="btn btn-sm btn-coral" data-copy-text="${escapeHtml(this.netHost.roomCode)}">${t('lobby.copyCode')}</button>
              <button class="btn btn-sm btn-cyan" data-copy-text="${escapeHtml(joinUrl)}">${t('lobby.copyJoinLink')}</button>
              <button class="btn btn-sm btn-gold" data-copy-text="${escapeHtml(controllerUrl)}">${t('lobby.copyCtrlLink')}</button>
            </div>

            <div class="online-actions-row" style="justify-content:center;">
              <button class="btn btn-sm ${this.netHost.hostScreenOnly ? 'btn-purple' : 'btn-white'}" data-toggle-tv-mode>
                ${this.netHost.hostScreenOnly ? `${t('lobby.hostScreenOnly')}: ${t('lobby.on')}` : `${t('lobby.host')} (P1)`}
              </button>
              <button class="btn btn-sm btn-white" data-act="stop-online">${t('lobby.closeRoom')}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindModalCloseEvents(container: HTMLElement): void {
    container.querySelector('[data-close-modal]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.closeModal();
    });
    container.querySelector('[data-modal-backdrop]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.match.audio.playUiClick();
        this.closeModal();
      }
    });
  }

  private bindSettingsModalEvents(container: HTMLElement): void {
    this.bindModalCloseEvents(container);

    const syncHudInPlace = () => {
      const cur = this.match.settings;
      const actCount = getActivePlayerSlots(cur).length;
      const canStartNow = actCount >= 2;

      const countEl = container.querySelector('[data-lobby-count]');
      if (countEl) {
        countEl.textContent = `${actCount}/${MAX_PLAYERS}`;
      }

      const startBtn = container.querySelector<HTMLButtonElement>('[data-act="start"]');
      if (startBtn) {
        startBtn.disabled = !canStartNow;
        startBtn.className = `btn btn-lg ${canStartNow ? 'btn-green' : 'btn-white'}`;
        startBtn.textContent =
          cur.modeRotation === 'vote_pool' ? t('lobby.proceedVote') : t('lobby.startMatch');
      }

      cur.players.forEach((slot, idx) => {
        const row = container.querySelector<HTMLElement>(`[data-slot-row="${idx}"]`);
        if (row) row.style.opacity = slot.input === 'off' ? '0.55' : '1';
      });
      this.netHost.broadcastRoomState();
    };

    container.querySelector('[data-toggle-advanced]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.showAdvanced = !this.showAdvanced;
      this.render(container);
    });
    container.querySelector('[data-add-bot]')?.addEventListener('click', () => {
      const next = structuredClone(this.match.settings);
      const openSlot = next.players.find((p) => p.input === 'off');
      if (!openSlot) return;
      openSlot.input = 'bot';
      if (openSlot.name.startsWith('Player ')) {
        openSlot.name = `Bot ${openSlot.id + 1}`;
      }
      this.match.audio.playUiClick();
      this.match.updateSettings(next, false);
      this.netHost.broadcastRoomState();
      this.render(container);
    });
    container.querySelector('[data-clear-bots]')?.addEventListener('click', () => {
      const next = structuredClone(this.match.settings);
      for (const p of next.players) {
        if (p.input === 'bot') {
          p.input = 'off';
          p.name = `Player ${p.id + 1}`;
        }
      }
      this.match.audio.playUiClick();
      this.match.updateSettings(next, false);
      this.netHost.broadcastRoomState();
      this.render(container);
    });
    container.querySelector('[data-toggle-tv-mode]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.netHost.setHostScreenOnly(!this.netHost.hostScreenOnly);
    });
    container.querySelector('[data-act="stop-online"]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.confirmAction = 'stop_online';
      this.render(container);
    });
    container.querySelectorAll<HTMLButtonElement>('[data-kick-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.kickSlot) as PlayerId;
        this.match.audio.playUiClick();
        this.netHost.kickSlot(idx);
      });
    });

    container.querySelectorAll<HTMLInputElement>('[data-player-name]').forEach((input) => {
      input.addEventListener('input', () => {
        const idx = Number(input.dataset.playerName) as PlayerId;
        const next = structuredClone(this.match.settings);
        next.players[idx].name = input.value;
        if (idx === 0 && next.players[idx].input !== 'remote') {
          saveHostNickname(input.value);
        }
        this.match.updateSettings(next, false);
        this.netHost.broadcastRoomState();
      });
    });

    bindArcadeSelects(container, '[data-player-input]', (sel, nextVal) => {
      const idx = Number(sel.dataset.playerInput) as PlayerId;
      const next = structuredClone(this.match.settings);
      next.players[idx].input = nextVal as InputSlotType;
      this.match.audio.playUiClick();
      this.match.updateSettings(next, false);
      syncHudInPlace();
      this.render(container);
    });

    container.querySelectorAll<HTMLButtonElement>('[data-apply-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetId = btn.dataset.applyPreset as MatchPresetId;
        const next = applyMatchPreset(this.match.settings, presetId);
        this.match.audio.playCardReveal();
        this.match.updateSettings(next, false);
        this.netHost.broadcastRoomState();
        this.render(container);
      });
    });

    const applyNumericSetting = (
      key: 'picksPerPlayer' | 'roundTimerSeconds' | 'cardsPerDraft' | 'playerJumps',
      rawVal: number,
      syncNumberInput: boolean
    ) => {
      const range = container.querySelector<HTMLInputElement>(`[data-setting="${key}"]`);
      const numEl = container.querySelector<HTMLInputElement>(`[data-setting-num="${key}"]`);
      const min = Number(range?.min ?? numEl?.min ?? 1);
      const max = Number(range?.max ?? numEl?.max ?? 100);
      const clamped = Math.max(min, Math.min(max, Math.round(rawVal)));
      const next = structuredClone(this.match.settings);
      next[key] = clamped;
      this.match.updateSettings(next, false);
      const actual = this.match.settings[key];
      const pctStr = sliderPct(actual, min, max);
      if (range) {
        range.value = String(actual);
        range.closest<HTMLElement>('.slider-track-shell')?.style.setProperty('--slider-pct', pctStr);
      }
      if (numEl && syncNumberInput) {
        numEl.value = String(actual);
      }
      syncHudInPlace();
    };

    container.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((range) => {
      range.addEventListener('input', () => {
        const key = range.dataset.setting as
          | 'picksPerPlayer'
          | 'roundTimerSeconds'
          | 'cardsPerDraft'
          | 'playerJumps';
        applyNumericSetting(key, Number(range.value), true);
      });
    });

    container.querySelectorAll<HTMLInputElement>('[data-setting-num]').forEach((numInput) => {
      const key = numInput.dataset.settingNum as
        | 'picksPerPlayer'
        | 'roundTimerSeconds'
        | 'cardsPerDraft'
        | 'playerJumps';
      numInput.addEventListener('input', () => {
        const parsed = Number(numInput.value);
        if (!Number.isFinite(parsed) || numInput.value.trim() === '') return;
        const min = Number(numInput.min);
        const max = Number(numInput.max);
        if (parsed >= min && parsed <= max) {
          applyNumericSetting(key, parsed, false);
        }
      });
      numInput.addEventListener('change', () => {
        const parsed = Number(numInput.value);
        const fallback = this.match.settings[key];
        applyNumericSetting(key, Number.isFinite(parsed) ? parsed : fallback, true);
      });
      numInput.addEventListener('blur', () => {
        const parsed = Number(numInput.value);
        const fallback = this.match.settings[key];
        applyNumericSetting(key, Number.isFinite(parsed) ? parsed : fallback, true);
      });
    });

    container.querySelectorAll<HTMLElement>('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggle!;
        const next = structuredClone(this.match.settings);
        if (key === 'cleanFirstRound') {
          next.cleanFirstRound = !next.cleanFirstRound;
          btn.textContent = next.cleanFirstRound ? t('lobby.on') : t('lobby.off');
          btn.className = `btn btn-sm ${next.cleanFirstRound ? 'btn-green' : 'btn-white'}`;
        } else if (key === 'doubleFinalRoundPoints') {
          next.doubleFinalRoundPoints = !next.doubleFinalRoundPoints;
          btn.textContent = next.doubleFinalRoundPoints ? t('lobby.on2x') : t('lobby.off');
          btn.className = `btn btn-sm ${next.doubleFinalRoundPoints ? 'btn-gold' : 'btn-white'}`;
        } else if (key === 'conflictPolicy') {
          next.conflictPolicy = next.conflictPolicy === 'BLOCK' ? 'REPLACE' : 'BLOCK';
          btn.textContent = next.conflictPolicy === 'BLOCK' ? t('lobby.conflictBlock') : t('lobby.conflictReplace');
          btn.className = `btn btn-sm ${next.conflictPolicy === 'BLOCK' ? 'btn-coral' : 'btn-purple'}`;
        } else if (key === 'fairTeamsOnly') {
          next.fairTeamsOnly = !next.fairTeamsOnly;
          this.match.audio.playUiClick();
          this.match.updateSettings(next, false);
          syncHudInPlace();
          this.render(container);
          return;
        }
        this.match.audio.playUiClick();
        this.match.updateSettings(next, false);
        syncHudInPlace();
      });
    });

    bindArcadeSelects(container, '[data-select]', (sel, nextVal) => {
      const key = sel.dataset.select as 'modeRotation' | 'mapRotation' | 'teamCountMode';
      const next = structuredClone(this.match.settings);
      if (key === 'teamCountMode') {
        next.teamCountMode =
          nextVal === '2' || nextVal === '3' || nextVal === '4'
            ? (Number(nextVal) as TeamCountMode)
            : 'auto';
        this.match.audio.playUiClick();
        this.match.updateSettings(next, false);
        syncHudInPlace();
        this.render(container);
        return;
      }
      next[key] = nextVal;
      this.match.audio.playUiClick();
      this.match.updateSettings(next, false);
      syncHudInPlace();
    });
  }

  private bindWardrobeModalEvents(container: HTMLElement): void {
    this.bindModalCloseEvents(container);

    container.querySelectorAll<HTMLElement>('[data-wardrobe-player]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.wardrobePlayerId = Number(btn.dataset.wardrobePlayer) as PlayerId;
        this.match.audio.playUiClick();
        this.render(container);
      });
    });

    container.querySelectorAll<HTMLElement>('[data-wardrobe-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.wardrobeTab = (btn.dataset.wardrobeTab as WardrobeTab) || 'hat';
        this.match.audio.playUiClick();
        this.render(container);
      });
    });

    const nickInput = container.querySelector<HTMLInputElement>('#wardrobe-nick-input');
    nickInput?.addEventListener('input', () => {
      const next = structuredClone(this.match.settings);
      next.players[this.wardrobePlayerId].name = nickInput.value;
      if (this.wardrobePlayerId === 0 && next.players[0].input !== 'remote') {
        saveHostNickname(nickInput.value);
      }
      const labelEl = container.querySelector<HTMLElement>('[data-wardrobe-color-label]');
      if (labelEl) {
        labelEl.textContent = nickInput.value.trim() || `Player ${this.wardrobePlayerId + 1}`;
      }
      this.match.updateSettings(next, false);
      this.netHost.broadcastRoomState();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-pick-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ci = Number(btn.dataset.pickColor);
        const next = structuredClone(this.match.settings);
        next.players[this.wardrobePlayerId].colorIndex = ci;
        if (this.wardrobePlayerId === 0 && next.players[0].input !== 'remote') {
          saveHostColorIndex(ci);
        }
        this.match.audio.playCardReveal();
        this.match.updateSettings(next, false);
        this.netHost.broadcastRoomState();
        this.render(container);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-pick-hat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hatId = sanitizeCosmeticHatId(btn.dataset.pickHat) as CosmeticHatId;
        const next = structuredClone(this.match.settings);
        next.players[this.wardrobePlayerId].hatId = hatId;
        if (this.wardrobePlayerId === 0 && next.players[0].input !== 'remote') {
          saveHostHatId(hatId);
        }
        this.match.audio.playCardReveal();
        this.match.updateSettings(next, false);
        this.netHost.broadcastRoomState();
        this.render(container);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-pick-eye]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eyeId = sanitizeEyeStyleId(btn.dataset.pickEye) as EyeStyleId;
        const next = structuredClone(this.match.settings);
        next.players[this.wardrobePlayerId].eyeId = eyeId;
        if (this.wardrobePlayerId === 0 && next.players[0].input !== 'remote') {
          saveHostEyeId(eyeId);
        }
        this.match.audio.playCardReveal();
        this.match.updateSettings(next, false);
        this.netHost.broadcastRoomState();
        this.render(container);
      });
    });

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
  }

  private bindCopyButtons(container: HTMLElement): void {
    container.querySelectorAll<HTMLButtonElement>('[data-copy-text]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.copyText ?? '';
        const orig = btn.dataset.copyLabel ?? btn.textContent ?? 'COPY';
        if (text) copyToClipboard(text);
        this.match.audio.playUiClick();
        btn.textContent = t('lobby.copied');
        setTimeout(() => {
          btn.textContent = orig;
        }, 1200);
      });
    });
  }
}

function copyToClipboard(text: string): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopyText(text));
    return;
  }
  fallbackCopyText(text);
}

function fallbackCopyText(text: string): void {
  if (typeof document === 'undefined') return;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try {
    document.execCommand('copy');
  } catch {
    // Ignore clipboard fallback errors
  }
  document.body.removeChild(ta);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
