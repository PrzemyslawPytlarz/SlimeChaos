type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

/**
 * Returns true on phones/tablets (coarse touch pointer, mobile UA, or narrow touch screen),
 * avoiding unwanted fullscreen takeover on normal desktop PC browsers.
 */
export function isMobileTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors
  }
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) {
    return true;
  }
  return (navigator.maxTouchPoints ?? 0) > 0 && window.innerWidth <= 1100;
}

export function canUseFullscreenApi(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  const el = document.documentElement as FullscreenElement | null;
  if (!el) return false;
  const hasFn =
    typeof el.requestFullscreen === 'function' ||
    typeof el.webkitRequestFullscreen === 'function' ||
    typeof el.msRequestFullscreen === 'function';
  if (!hasFn) return false;
  if (doc.fullscreenEnabled === false && doc.webkitFullscreenEnabled !== true) {
    return false;
  }
  return true;
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement);
}

/**
 * Requests browser fullscreen with `navigationUI: 'hide'` so the mobile URL bar disappears.
 * Must be invoked from a user gesture (click / touchend / pointerup) to succeed on mobile browsers.
 */
export async function requestControllerFullscreen(options: { force?: boolean } = {}): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isFullscreenActive()) return true;
  if (!options.force && !isMobileTouchDevice()) return false;
  if (!canUseFullscreenApi()) return false;

  const el = document.documentElement as FullscreenElement;

  if (typeof el.requestFullscreen === 'function') {
    try {
      await el.requestFullscreen({ navigationUI: 'hide' });
      return isFullscreenActive();
    } catch {
      // Some older mobile WebViews reject options object; retry without options
      try {
        await el.requestFullscreen();
        return isFullscreenActive();
      } catch {
        return false;
      }
    }
  }

  try {
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return isFullscreenActive();
    }
    if (typeof el.msRequestFullscreen === 'function') {
      await el.msRequestFullscreen();
      return isFullscreenActive();
    }
  } catch {
    return false;
  }

  return false;
}

export async function exitControllerFullscreen(): Promise<void> {
  if (typeof document === 'undefined' || !isFullscreenActive()) return;
  const doc = document as FullscreenDocument;
  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    } else if (typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
    }
  } catch {
    // Ignore exit errors
  }
}
