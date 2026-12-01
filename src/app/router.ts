// Hash router: works from any static host path without server rewrites, and keeps selector state in the URL
// so analyses can be bookmarked and linked from reports.
import { SITE } from '../lib/site.ts';
import { useSyncExternalStore } from 'react';
import { newRouteScope } from '../lib/fetcher.ts';

export type Route = { path: string; query: URLSearchParams };
type Query = Record<string, string | number | null | undefined>;

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
const snapshot = () => window.location.hash.slice(1) || '/';

export function parse(raw: string): Route {
  const i = raw.indexOf('?');
  return { path: i < 0 ? raw : raw.slice(0, i), query: new URLSearchParams(i < 0 ? '' : raw.slice(i + 1)) };
}

export const useRoute = (): Route => parse(useSyncExternalStore(subscribe, snapshot));

// Leaving a page cancels the requests only it was waiting for (see newRouteScope); a query change stays on the page.
if (typeof window !== 'undefined') {
  let last = parse(snapshot()).path;
  window.addEventListener('hashchange', () => { const p = parse(snapshot()).path; if (p !== last) { last = p; newRouteScope(); } });
}

export function href(path: string, query: Query = {}): string {
  const qs = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)]),
  ).toString();
  return `#${path}${qs ? `?${qs}` : ''}`;
}

/** Merge into the current query. Replaces the history entry so selector changes don't flood the back button. */
export function setQuery(patch: Query) {
  const { path, query } = parse(snapshot());
  history.replaceState(null, '', href(path, { ...Object.fromEntries(query), ...patch }));
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function navigate(path: string, query: Query = {}) {
  window.location.hash = href(path, query).slice(1);
}

/** '/f1/session/:key' against '/f1/session/9839' -> { key: '9839' }. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/'), b = path.split('/');
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export type Championship = 'f1' | 'wec';

/** The championship a shared page shows: its `c` parameter, F1 without one; always WEC on the public website (no F1 data). */
export const selectedChampionship = (query: URLSearchParams): Championship => (SITE || query.get('c') === 'wec' ? 'wec' : 'f1');

/** Championship context of a route: the module itself, or the `c` parameter of shared tools and library pages. */
export function championshipOf({ path, query }: Route): Championship | null {
  if (path.startsWith('/f1')) return SITE ? null : 'f1';
  if (path.startsWith('/wec')) return 'wec';
  if (path.startsWith('/tools') || path.startsWith('/library')) return selectedChampionship(query);
  if (path === '/compare') return SITE || (query.get('kind') ?? 'f1').startsWith('wec') ? 'wec' : 'f1';
  return null;
}
