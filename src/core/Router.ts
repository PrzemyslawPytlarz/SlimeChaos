export type AppRoute =
  | { page: 'menu' }
  | { page: 'codex' }
  | { page: 'lobby' }
  | { page: 'host' }
  | { page: 'game'; roomCode: string }
  | { page: 'join'; roomCode?: string }
  | { page: 'controller'; roomCode?: string };

const REDIRECT_STORAGE_KEY = 'ccp_spa_redirect';
const REDIRECT_QUERY_KEY = '__spa_redirect';

export const KNOWN_APP_ROUTES: readonly string[] = [
  'host',
  'game',
  'join',
  'controller',
  'controler',
  'codex',
  'lobby',
];

export function normalizeBasePath(base: string): string {
  if (!base || base === '/' || base === './' || base === '.') return '';
  let clean = base.trim();
  if (!clean.startsWith('/')) clean = `/${clean}`;
  if (clean.endsWith('/')) clean = clean.slice(0, -1);
  return clean;
}

/**
 * Resolves the effective root base path (always starting and ending with `/`, e.g. `/` or `/FriendsPartyGame/`).
 * - If an explicit absolute `configuredBase` (e.g. `/` or `/FriendsPartyGame/`) was provided, uses it directly.
 * - If built with a portable relative base (`./`), auto-detects the real mount subpath at runtime:
 *   1) First from the loaded ES module URL (`.../assets/index-xxx.js`), which works even on unknown URLs.
 *   2) Fallback from `pathname` by locating the prefix before the first known app route segment.
 */
export function detectRuntimeBasePath(
  configuredBase?: string,
  scriptUrl?: string,
  pathname?: string
): string {
  const trimmed = configuredBase?.trim();
  if (trimmed && trimmed !== './' && trimmed !== '.' && trimmed.startsWith('/')) {
    const clean = normalizeBasePath(trimmed);
    return clean ? `${clean}/` : '/';
  }

  // 1. Authoritative check via Vite bundle script URL: https://host/<base>/assets/<chunk>.js
  const resolvedScriptUrl =
    scriptUrl ?? (typeof import.meta !== 'undefined' ? import.meta.url : undefined);
  if (resolvedScriptUrl && /^https?:\/\//i.test(resolvedScriptUrl)) {
    try {
      const parsed = new URL(resolvedScriptUrl);
      const match = parsed.pathname.match(/^(.*)\/assets\/[^/]+$/);
      if (match) {
        const prefix = normalizeBasePath(match[1] || '/');
        return prefix ? `${prefix}/` : '/';
      }
    } catch {
      // Fall through to pathname heuristic
    }
  }

  // 2. Fallback heuristic via current pathname
  const resolvedPathname =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const parts = resolvedPathname
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== 'index.html');

  const routeIdx = parts.findIndex((seg) => KNOWN_APP_ROUTES.includes(seg.toLowerCase()));
  if (routeIdx > 0) {
    return `/${parts.slice(0, routeIdx).join('/')}/`;
  }
  if (routeIdx === 0 || parts.length === 0) {
    return '/';
  }
  return `/${parts.join('/')}/`;
}

export function sanitizeRoomCode(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function parseRoutePath(pathname: string, baseUrl = '/'): AppRoute {
  const basePrefix = normalizeBasePath(baseUrl);
  let rel = pathname || '/';
  if (basePrefix && rel.toLowerCase().startsWith(basePrefix.toLowerCase())) {
    const after = rel.slice(basePrefix.length);
    if (after === '' || after.startsWith('/')) {
      rel = after || '/';
    }
  }

  const segments = rel
    .split('/')
    .map((s) => decodeURIComponent(s).trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== 'index.html');

  if (segments.length === 0) {
    return { page: 'menu' };
  }

  const head = segments[0].toLowerCase();
  const code = sanitizeRoomCode(segments[1]);

  switch (head) {
    case 'codex':
      return { page: 'codex' };
    case 'lobby':
      return { page: 'lobby' };
    case 'host':
      return { page: 'host' };
    case 'game':
      return code ? { page: 'game', roomCode: code } : { page: 'join' };
    case 'join':
      return code ? { page: 'join', roomCode: code } : { page: 'join' };
    case 'controller':
    case 'controler':
      return code ? { page: 'controller', roomCode: code } : { page: 'controller' };
    default:
      return { page: 'menu' };
  }
}

export function buildRoutePath(route: AppRoute, baseUrl = '/'): string {
  const basePrefix = normalizeBasePath(baseUrl);
  let suffix = '/';
  switch (route.page) {
    case 'menu':
      suffix = '/';
      break;
    case 'codex':
      suffix = '/codex';
      break;
    case 'lobby':
      suffix = '/lobby';
      break;
    case 'host':
      suffix = '/host';
      break;
    case 'game':
      suffix = `/game/${sanitizeRoomCode(route.roomCode)}`;
      break;
    case 'join':
      suffix = route.roomCode ? `/join/${sanitizeRoomCode(route.roomCode)}` : '/join';
      break;
    case 'controller':
      suffix = route.roomCode
        ? `/controller/${sanitizeRoomCode(route.roomCode)}`
        : '/controller';
      break;
  }
  return `${basePrefix}${suffix}`;
}

export class AppRouter {
  private readonly baseUrl: string;
  private listeners: Set<(route: AppRoute) => void> = new Set();
  private current: AppRoute = { page: 'menu' };

  constructor(baseUrl?: string) {
    const rawBase =
      baseUrl ??
      (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : '/');
    this.baseUrl = detectRuntimeBasePath(rawBase);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public init(): AppRoute {
    if (typeof window === 'undefined') {
      this.current = { page: 'menu' };
      return this.current;
    }

    // Restore clean path if redirected from GitHub Pages 404.html or static route stub
    let redirected: string | null = null;
    try {
      redirected = window.sessionStorage.getItem(REDIRECT_STORAGE_KEY);
      if (redirected) {
        window.sessionStorage.removeItem(REDIRECT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors in strict private contexts
    }

    if (!redirected && window.location.search) {
      try {
        const params = new URLSearchParams(window.location.search);
        const queryRedirect = params.get(REDIRECT_QUERY_KEY);
        if (queryRedirect) {
          redirected = queryRedirect;
        }
      } catch {
        // Ignore malformed search strings
      }
    }

    if (redirected) {
      const normalized = redirected.startsWith('/') ? redirected : `/${redirected}`;
      // Guard against protocol-relative URLs (//evil.com)
      if (!normalized.startsWith('//')) {
        window.history.replaceState(null, '', normalized);
      }
    }

    this.current = parseRoutePath(window.location.pathname, this.baseUrl);
    window.addEventListener('popstate', () => {
      const next = parseRoutePath(window.location.pathname, this.baseUrl);
      this.current = next;
      for (const fn of this.listeners) fn(next);
    });
    return this.current;
  }

  public getCurrent(): AppRoute {
    return this.current;
  }

  public onChange(fn: (route: AppRoute) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public navigate(route: AppRoute, options: { replace?: boolean; silent?: boolean } = {}): void {
    const nextPath = buildRoutePath(route, this.baseUrl);
    this.current = route;
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      if (options.replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
    if (!options.silent) {
      for (const fn of this.listeners) fn(route);
    }
  }

  public buildAbsoluteUrl(route: AppRoute): string {
    const path = buildRoutePath(route, this.baseUrl);
    if (typeof window === 'undefined') return path;
    return `${window.location.origin}${path}`;
  }
}
