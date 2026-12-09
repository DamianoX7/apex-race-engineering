// Rate-limited JSON clients with a shared status registry.
// The status bar and data panels read the registry, so "reachable" is only ever shown after a real response.
import { SITE } from './site.ts';

export type SourceId = 'openf1' | 'jolpica' | 'multiviewer' | 'wec' | 'openwec';

export type SourceStatus = {
  state: 'idle' | 'ok' | 'error';
  lastOk?: number;
  error?: string;
  requests: number;
};

export const SOURCES: Record<SourceId, { name: string; url: string; covers: string; licence: string; credit?: string }> = {
  openf1: { name: 'OpenF1', url: 'https://openf1.org', covers: 'F1 timing, telemetry, positions, stints, pit stops, race control, weather (2023 onwards, historical only on the free tier)', licence: 'Written permission from OpenF1 (2026-12-09): public historical analysis, portfolio use included; CC BY-NC-SA 4.0 covers its data and adapted datasets, not charts and analyses derived from them; unofficial, not affiliated with Formula 1' },
  // credit: the attribution in the wording the jolpica-f1 team suggested (e-mail, 2026-12-05); shown untranslated.
  jolpica: { name: 'Jolpica F1', url: 'https://github.com/jolpica/jolpica-f1', credit: 'F1 data provided by jolpica-f1', covers: 'F1 schedules, results, qualifying and standings (1950 onwards)', licence: 'Data CC BY-NC-SA 4.0, non-commercial use; Ergast-compatible community API' },
  multiviewer: { name: 'MultiViewer', url: 'https://multiviewer.app', covers: 'F1 corner positions and pit-loss estimates per circuit', licence: 'Unofficial; no API terms published; read at run time, nothing stored by APEX' },
  wec: { name: 'WEC dataset', url: 'https://en.wikipedia.org/wiki/FIA_World_Endurance_Championship', covers: 'WEC calendars, entries, race classifications and standings (2024 onwards), a snapshot of Wikipedia built by scripts/fetch-wec.ts', licence: 'Wikipedia text and tables, CC BY-SA 4.0, attributed per article' },
  openwec: { name: 'OpenWEC', url: 'https://openwec.com', covers: 'WEC seasons, events, sessions, classifications and drivers, open to anyone; per-car laps with sectors and pit flags, stints and caution periods with an API key, for the key holder’s own analysis (2012 onwards)', licence: 'Written terms from OpenWEC (2026-12-01): results computed from its data may be published with attribution, its raw responses may not. Source data: Al Kamel Systems public timing exports. Not in the default APEX build' },
};

/** The sources this build can use, for lists of sources: on the public website only the WEC snapshot. */
export const SOURCE_IDS = (Object.keys(SOURCES) as SourceId[]).filter(id => !SITE || id === 'wec');

const status: Record<SourceId, SourceStatus> = {
  openf1: { state: 'idle', requests: 0 },
  jolpica: { state: 'idle', requests: 0 },
  multiviewer: { state: 'idle', requests: 0 },
  wec: { state: 'idle', requests: 0 },
  openwec: { state: 'idle', requests: 0 },
};
let snapshot = { ...status };
const listeners = new Set<() => void>();

export function report(source: SourceId, ok: boolean, error?: string) {
  const s = status[source];
  status[source] = { ...s, state: ok ? 'ok' : 'error', lastOk: ok ? Date.now() : s.lastOk, error: ok ? undefined : error, requests: s.requests + 1 };
  snapshot = { ...status };
  listeners.forEach(l => l());
}
/** Replaces a failed source's short error text once the failure has been explained (providerFailure.ts), so the status bar and the page say the same. */
export function describeFailure(source: SourceId, text: string) {
  if (status[source].state !== 'error' || status[source].error === text) return;
  status[source] = { ...status[source], error: text };
  snapshot = { ...status };
  listeners.forEach(l => l());
}
export const subscribeStatus = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getStatus = () => snapshot;

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

type Limits = { spacing: number; windows: { limit: number; ms: number }[]; maxInFlight: number };
/** An answer other than 2xx; `status` lets a provider tell missing data, missing keys and rate limits apart. */
export type HttpError = Error & { status: number; source: SourceId; detail: string };
/** Failed requests carry the source they were sent to, so the page can explain the failure (providerFailure.ts). */
export const sourceOf = (e: unknown): SourceId | null => ((e as { source?: SourceId } | null)?.source ?? null);

/** Intentional cancellation, as opposed to a network or server failure. */
export const isAbort = (e: unknown) => (e as { name?: string } | null)?.name === 'AbortError';
const abortError = () => new DOMException('The request was cancelled.', 'AbortError');

// Requests made without their own signal belong to the page they were made on. When the path changes, the old page's
// scope is cancelled after a short grace period, so requests the new page also asks for keep running (they have a
// user there) and only the ones nobody needs any more are dropped from the queue or aborted.
let route = new AbortController();
export const routeSignal = () => route.signal;
export function newRouteScope(graceMs = 500) {
  const old = route;
  route = new AbortController();
  setTimeout(() => old.abort(), graceMs);
}

export function createClient(source: SourceId, base: string, limits: Limits, opts: { emptyOn404?: boolean; headers?: Record<string, string>; timeoutMs?: number } = {}) {
  // The public website never asks a provider for data, whichever page or stored report tries to.
  if (SITE) return function refuse<T>(_path: string, _signal?: AbortSignal): Promise<T> { return Promise.reject(new Error('This website loads no data from other providers.')); };
  const sent: number[] = [];
  type Entry = { promise: Promise<unknown>; ctrl: AbortController; users: number; done: boolean };
  const cache = new Map<string, Entry>();
  let inFlight = 0;

  async function slot(signal: AbortSignal) {
    for (;;) {
      if (signal.aborted) throw abortError(); // dropped from the queue before it was sent
      const now = Date.now();
      let delay = (sent.at(-1) ?? 0) + limits.spacing - now;
      for (const w of limits.windows) {
        const inWindow = sent.filter(t => now - t < w.ms);
        if (inWindow.length >= w.limit) delay = Math.max(delay, inWindow[0] + w.ms - now);
      }
      if (delay <= 0 && inFlight < limits.maxInFlight) {
        inFlight++;
        sent.push(now);
        const longest = Math.max(...limits.windows.map(w => w.ms));
        while (sent.length && now - sent[0] > longest) sent.shift();
        return;
      }
      await wait(Math.max(delay, 50));
    }
  }

  async function load<T>(path: string, signal: AbortSignal): Promise<T> {
    for (let tries = 1; ; tries++) {
      await slot(signal);
      let res: Response;
      let body: unknown;
      try {
        res = await fetch(base + path, { signal: opts.timeoutMs ? AbortSignal.any([signal, AbortSignal.timeout(opts.timeoutMs)]) : signal, headers: opts.headers });
        if (res.ok) body = await res.json();
      } catch (e) {
        if (!isAbort(e)) {
          report(source, false, 'network error');
          if (e && typeof e === 'object') Object.assign(e, { source });
        }
        throw e;
      } finally {
        inFlight--;
      }
      if (res.ok) { report(source, true); return body as T; }
      // OpenF1 answers "no results" with a 404; an empty list is the honest answer there (other providers: an error).
      if (res.status === 404 && opts.emptyOn404 !== false) { report(source, true); return [] as T; }
      if (res.status !== 429 || tries === 4) {
        report(source, res.status === 404, `HTTP ${res.status}`);
        // The provider's own explanation (e.g. OpenF1's live-session notice), kept short for the technical details.
        const detail = await res.text().then(t => t.slice(0, 500), () => '');
        throw Object.assign(new Error(`${SOURCES[source].name} answered ${res.status}`), { status: res.status, source, detail }) as HttpError;
      }
      report(source, false, 'rate limited, retrying');
      await wait(5000 * tries);
      if (signal.aborted) throw abortError();
    }
  }

  /**
   * One request per path, shared by everyone who asks for it. Each caller's signal (or the current page's) only
   * cancels that caller; the request itself is cancelled when its last user is gone before the answer arrives.
   */
  return function get<T>(path: string, signal: AbortSignal = routeSignal()): Promise<T> {
    let e = cache.get(path);
    if (!e) {
      const ctrl = new AbortController();
      const entry: Entry = { ctrl, users: 0, done: false, promise: Promise.resolve() };
      entry.promise = load<T>(path, ctrl.signal).then(v => { entry.done = true; return v; }, err => { if (cache.get(path) === entry) cache.delete(path); throw err; });
      entry.promise.catch(() => undefined); // failures reach the callers below
      cache.set(path, (e = entry));
    }
    const entry = e;
    if (entry.done) return entry.promise as Promise<T>;
    entry.users++;
    return new Promise<T>((resolve, reject) => {
      const leave = () => {
        entry.users--;
        if (!entry.done && entry.users <= 0) { entry.ctrl.abort(); if (cache.get(path) === entry) cache.delete(path); }
        reject(abortError());
      };
      if (signal.aborted) return leave();
      signal.addEventListener('abort', leave, { once: true });
      entry.promise.then(v => { signal.removeEventListener('abort', leave); resolve(v as T); }, err => { signal.removeEventListener('abort', leave); reject(err); });
    });
  };
}
