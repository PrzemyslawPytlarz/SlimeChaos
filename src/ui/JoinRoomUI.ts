import {
  CosmeticHatId,
  EyeStyleId,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from '../core/cosmetics';
import { t } from '../core/i18n';
import { sanitizeRoomCode } from '../core/Router';
import { ClientKind, SLIME_COLORS } from '../core/types';

export interface JoinRoomHandlers {
  onJoin: (roomCode: string, kind: ClientKind, nickname: string) => void;
  onBack: () => void;
}

const NICK_STORAGE_KEY = 'ccp_last_nickname';
const COLOR_STORAGE_KEY = 'ccp_last_color';
const HAT_STORAGE_KEY = 'ccp_last_hat';
const EYE_STORAGE_KEY = 'ccp_last_eye';

export function getSavedNickname(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(NICK_STORAGE_KEY);
      if (saved && saved.trim()) return saved.trim().slice(0, 16);
    }
  } catch {
    // Ignore storage errors
  }
  return 'Player';
}

export function saveNickname(nick: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(NICK_STORAGE_KEY, nick.trim().slice(0, 16));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getSavedColorIndex(): number | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(COLOR_STORAGE_KEY);
      if (raw !== null) {
        const n = Number(raw);
        if (Number.isInteger(n) && n >= 0 && n < SLIME_COLORS.length) return n;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return undefined;
}

export function saveColorIndex(colorIndex: number): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        COLOR_STORAGE_KEY,
        String(Math.max(0, Math.min(SLIME_COLORS.length - 1, Math.floor(colorIndex))))
      );
    }
  } catch {
    // Ignore storage errors
  }
}

export function getSavedHatId(): CosmeticHatId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeCosmeticHatId(window.localStorage.getItem(HAT_STORAGE_KEY));
    }
  } catch {
    // Ignore storage errors
  }
  return 'none';
}

export function saveHatId(hatId: CosmeticHatId): void {
  const clean = sanitizeCosmeticHatId(hatId);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HAT_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getSavedEyeId(): EyeStyleId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeEyeStyleId(window.localStorage.getItem(EYE_STORAGE_KEY));
    }
  } catch {
    // Ignore storage errors
  }
  return 'classic';
}

export function saveEyeId(eyeId: EyeStyleId): void {
  const clean = sanitizeEyeStyleId(eyeId);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(EYE_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export class JoinRoomUI {
  constructor(private readonly handlers: JoinRoomHandlers) {}

  public render(
    container: HTMLElement,
    initialCode = '',
    errorBanner = '',
    defaultKind: ClientKind = 'game'
  ): void {
    const cleanCode = sanitizeRoomCode(initialCode);
    const savedNick = getSavedNickname();

    container.innerHTML = `
      <div class="screen screen-scroll">
        <div class="join-card panel">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%;">
            <button class="btn btn-sm btn-white" data-join-back>${t('join.back')}</button>
            <span class="mini-pill" style="background:#DFF8FF;">PEERJS P2P</span>
          </div>

          <h2 class="join-title">${t('join.title')}</h2>
          <p class="join-sub">${t('join.sub')}</p>

          ${
            errorBanner
              ? `<div class="join-error-banner">${escapeHtml(errorBanner)}</div>`
              : ''
          }

          <div class="join-field">
            <label class="join-label" for="join-code-input">${t('join.roomCode')}</label>
            <input
              id="join-code-input"
              class="join-code-input"
              type="text"
              maxlength="6"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="ABCD"
              value="${escapeHtml(cleanCode)}"
            />
          </div>

          <div class="join-field">
            <label class="join-label" for="join-nick-input">${t('join.nickname')}</label>
            <input
              id="join-nick-input"
              class="lobby-input"
              style="font-size:18px; height:48px; text-align:center;"
              type="text"
              maxlength="16"
              placeholder="Player"
              value="${escapeHtml(savedNick)}"
            />
          </div>

          <div class="join-mode-grid">
            <button
              class="btn btn-lg ${defaultKind === 'game' ? 'btn-coral' : 'btn-cyan'} join-mode-btn"
              data-join-kind="game"
            >
              <span>${t('join.fullScreen')}</span>
              <small>${t('join.fullScreenSub')}</small>
            </button>
            <button
              class="btn btn-lg ${defaultKind === 'controller' ? 'btn-coral' : 'btn-gold'} join-mode-btn"
              data-join-kind="controller"
            >
              <span>${t('join.phoneCtrl')}</span>
              <small>${t('join.phoneCtrlSub')}</small>
            </button>
          </div>
        </div>
      </div>
    `;

    const codeInput = container.querySelector<HTMLInputElement>('#join-code-input');
    const nickInput = container.querySelector<HTMLInputElement>('#join-nick-input');

    codeInput?.addEventListener('input', () => {
      codeInput.value = sanitizeRoomCode(codeInput.value);
    });

    const submit = (kind: ClientKind) => {
      const code = sanitizeRoomCode(codeInput?.value);
      if (code.length < 3) {
        codeInput?.focus();
        codeInput?.classList.add('input-shake');
        setTimeout(() => codeInput?.classList.remove('input-shake'), 350);
        return;
      }
      const nick = (nickInput?.value || 'Player').trim().slice(0, 16) || 'Player';
      saveNickname(nick);
      this.handlers.onJoin(code, kind, nick);
    };

    container.querySelector('[data-join-back]')?.addEventListener('click', () => {
      this.handlers.onBack();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-join-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.joinKind === 'controller' ? 'controller' : 'game';
        submit(kind);
      });
    });

    codeInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit(defaultKind);
    });
    nickInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit(defaultKind);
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
