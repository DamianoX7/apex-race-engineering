// Why a provider request failed, in words a user can act on (APEX 0.9). Pure: the evidence (is the device online,
// did the provider's host answer at all, is an F1 session scheduled now) is gathered by the caller.
//
// OpenF1 refuses every unauthenticated request while a live F1 session runs, with an HTTP 401 that carries no CORS
// headers (observed 2026-11-20 and 2026-11-22). A browser cannot read that answer: fetch fails exactly as it does
// offline. So a failure without a status is only called a live-session restriction when the host did answer (a
// no-cors request to it succeeded) and an F1 session is scheduled at that moment; otherwise it is reported as what
// can be shown.
import { isAbort } from './fetcher.ts';
import { SITE } from './site.ts';
import { jolpica } from '../data/f1/jolpica.ts';

export type FailureKind =
  | 'cancelled' // the request was cancelled on purpose; not an error
  | 'live-restricted' // the provider said so (401 with its live-session message, readable)
  | 'likely-live-restricted' // host answered without CORS headers while an F1 session is scheduled
  | 'refused' // host answered without CORS headers, no session scheduled: the reason is not readable
  | 'auth' // 401/403 without the live-session message
  | 'rate-limited' // 429
  | 'server' // 5xx
  | 'no-data' // 404
  | 'offline' // the device reports no connection
  | 'network' // the host could not be reached
  | 'unknown'; // any other answer

export type ScheduledSession = { name: string; start: string };
export type Evidence = { online: boolean; hostAnswered: boolean | null; liveSession: ScheduledSession | null };
export type Failure = { kind: FailureKind; status: number | null; retry: boolean };

type ErrorLike = { status?: unknown; detail?: unknown } | null | undefined;

/** True for a request that never got a readable answer (network error, blocked, CORS), as opposed to an HTTP status. */
export const isNetworkFailure = (e: unknown) => !isAbort(e) && typeof (e as ErrorLike)?.status !== 'number';

const LIVE = /live .*session/i;

export function classifyFailure(error: unknown, evidence: Evidence | null): Failure {
  const status = typeof (error as ErrorLike)?.status === 'number' ? (error as { status: number }).status : null;
  const detail = String((error as ErrorLike)?.detail ?? '');
  const out = (kind: FailureKind, retry: boolean): Failure => ({ kind, status, retry });
  if (isAbort(error)) return out('cancelled', false);
  if (status !== null) {
    if (status === 401 && LIVE.test(detail)) return out('live-restricted', true);
    if (status === 401 || status === 403) return out('auth', false);
    if (status === 429) return out('rate-limited', true);
    if (status === 404) return out('no-data', false);
    if (status >= 500) return out('server', true);
    return out('unknown', true);
  }
  if (!evidence) return out('network', true);
  if (!evidence.online) return out('offline', true);
  if (evidence.hostAnswered) return out(evidence.liveSession ? 'likely-live-restricted' : 'refused', true);
  return out('network', true);
}

// OpenF1 (FAQ, openf1.org, read 2026-11-22): "Data is considered live from 30 minutes before a session starts until 30
// minutes after it ends." Jolpica's schedule gives start times only, so the end is the start plus the session's
// scheduled length below. Observed 2026-11-22 (Las Vegas race, start 04:00 UTC): locked at 06:29, open at 06:34, i.e.
// start + 2 h + 30 min. MARGIN_MS absorbs clock differences and a session that runs late.
export const LIVE_BEFORE_MS = 30 * 60_000;
export const LIVE_AFTER_MS = 30 * 60_000;
export const MARGIN_MS = 15 * 60_000;
// shortcut: scheduled lengths, not actual ones (red flags can extend a session beyond MARGIN_MS); use the provider's
// session end times if a source that answers during the lock publishes them.
export const SESSION_MINUTES: Record<string, number> = { 'Practice 1': 60, 'Practice 2': 60, 'Practice 3': 60, 'Sprint Qualifying': 45, Sprint: 60, Qualifying: 60, Race: 120 };

/** Session start times of a Jolpica schedule entry (race weekend). */
export type WeekendTimes = {
  raceName: string; date: string; time?: string;
  FirstPractice?: { date: string; time?: string }; SecondPractice?: { date: string; time?: string }; ThirdPractice?: { date: string; time?: string };
  Qualifying?: { date: string; time?: string }; Sprint?: { date: string; time?: string }; SprintQualifying?: { date: string; time?: string };
};

const SESSIONS = [['FirstPractice', 'Practice 1'], ['SecondPractice', 'Practice 2'], ['ThirdPractice', 'Practice 3'], ['SprintQualifying', 'Sprint Qualifying'],
  ['Sprint', 'Sprint'], ['Qualifying', 'Qualifying']] as const;

/** The F1 session whose live window (OpenF1's definition, plus MARGIN_MS) contains `now`, or null. Sessions without a start time are skipped. */
export function sessionAt(races: WeekendTimes[], now: number): ScheduledSession | null {
  for (const r of races) {
    const all = [...SESSIONS.map(([k, label]) => [r[k], label] as const), [{ date: r.date, time: r.time }, 'Race'] as const];
    for (const [s, label] of all) {
      if (!s?.time) continue;
      const start = Date.parse(`${s.date}T${s.time}`);
      const end = start + SESSION_MINUTES[label] * 60_000;
      if (Number.isFinite(start) && now >= start - LIVE_BEFORE_MS - MARGIN_MS && now <= end + LIVE_AFTER_MS + MARGIN_MS) return { name: `${r.raceName} · ${label}`, start: new Date(start).toISOString() };
    }
  }
  return null;
}

let evidence: { at: number; promise: Promise<Evidence> } | null = null;
/**
 * Browser-side evidence for an OpenF1 failure without a readable answer: one no-cors request to the host (it succeeds
 * when the host answers at all, even with a refusal the page may not read) and the F1 schedule from Jolpica. Shared
 * for a minute, so many failing panels cause one check; never retried automatically.
 */
export function openf1Evidence(): Promise<Evidence> {
  if (evidence && Date.now() - evidence.at < 60_000) return evidence.promise;
  const promise = (async (): Promise<Evidence> => {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online || SITE) return { online, hostAnswered: false, liveSession: null };
    const [hostAnswered, liveSession] = await Promise.all([
      fetch('https://api.openf1.org/v1/meetings?meeting_key=latest', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(8000) }).then(() => true, () => false),
      jolpica.schedule(new Date().getUTCFullYear(), AbortSignal.timeout(8000)).then(races => sessionAt(races, Date.now()), () => null),
    ]);
    return { online, hostAnswered, liveSession };
  })();
  evidence = { at: Date.now(), promise };
  return promise;
}
