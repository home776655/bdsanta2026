import type { AppRoute, ViewId } from '../types';

export const VALID_VIEWS: readonly ViewId[] = [
  'home',
  'vu',
  'zen',
  'reset',
  'smorza',
  'estimator',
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

export function parseRoute(search: string): AppRoute {
  const normalizedSearch = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalizedSearch);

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
