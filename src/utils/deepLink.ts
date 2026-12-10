import type { AppRoute, ViewId } from '../types';

export const VALID_VIEWS: readonly ViewId[] = [
  'home',
  'vu',
  'zen',
  'reset',
  'smorza',
  'estimator',
  'holdem',
] as const;

const VALID_VIEW_SET = new Set<string>(VALID_VIEWS);

function resolveView(rawValue: string | null): ViewId {
  if (!rawValue) {
    return 'home';
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized === 'agc') {
    return 'vu';
  }
  if (normalized === 'smorza-usei' || normalized === 'compressor') {
    return 'smorza';
  }
  if (normalized === 'time-estimator' || normalized === 'bdsound-estimator') {
    return 'estimator';
  }
  if (VALID_VIEW_SET.has(normalized)) {
    return normalized as ViewId;
  }
  return 'home';
}

/**
 * Short links printed as QR codes on the physical ANDREA DSP™ cards and box.
 * Form: `<base>/?<alias>` (a bare query key, no value), e.g. `/bdsanta2026/?cool`.
 *
 * FROZEN: these keys are printed on paper. Never rename or remove one.
 * The destination may change (for example if a module is redesigned),
 * but every alias must keep resolving to a valid route.
 * `?view=...` always takes precedence over an alias.
 */
export const SHORT_LINK_ALIASES: Readonly<Record<string, AppRoute>> = Object.freeze({
  vu: { view: 'vu' }, // Carta 01 — Gain Reduction
  cool: { view: 'zen', session: 'emergency-cooling' }, // Carta 14 — Thermal Protection (90 s)
  reset: { view: 'reset' }, // Carta 15 — Brain Reboot (game list)
  smorza: { view: 'smorza' }, // Carta 19 — Smorza Usei Bypass
  time: { view: 'estimator' }, // Carta 20 — Time Estimator
});

function resolveShortLink(params: URLSearchParams): AppRoute | null {
  for (const key of params.keys()) {
    const name = key.trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(SHORT_LINK_ALIASES, name)) {
      return { ...SHORT_LINK_ALIASES[name] };
    }
  }
  return null;
}

export function parseRoute(search: string): AppRoute {
  const normalizedSearch = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalizedSearch);

  if (!params.has('view')) {
    const shortRoute = resolveShortLink(params);
    if (shortRoute) {
      return shortRoute;
    }
  }

  const view = resolveView(params.get('view'));
  const route: AppRoute = { view };

  const session = params.get('session')?.trim();
  if (session) {
    route.session = session;
  }

  const game = params.get('game')?.trim();
  if (game) {
    route.game = game;
  }

  const mission = params.get('mission')?.trim();
  if (mission && game) {
    route.mission = mission;
  }

  return route;
}

export function buildRouteUrl(route: AppRoute): string {
  const params = new URLSearchParams();
  params.set('view', route.view);

  if (route.session && route.session.trim().length > 0) {
    params.set('session', route.session.trim());
  }
  if (route.game && route.game.trim().length > 0) {
    params.set('game', route.game.trim());
    if (route.mission && route.mission.trim().length > 0) {
      params.set('mission', route.mission.trim());
    }
  }

  const query = params.toString();
  if (typeof window !== 'undefined' && typeof window.location !== 'undefined') {
    return `${window.location.pathname}?${query}`;
  }
  return `?${query}`;
}

export function syncRouteToHistory(route: AppRoute): void {
  if (
    typeof window === 'undefined' ||
    typeof window.history === 'undefined' ||
    typeof window.history.replaceState !== 'function'
  ) {
    return;
  }
  const url = buildRouteUrl(route);
  window.history.replaceState(null, '', url);
}
