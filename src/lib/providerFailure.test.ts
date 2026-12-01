// OpenF1 failure classification (APEX 0.9): every outcome, and the rule that a network failure is only called a
// live-session restriction when the host answered while a session was scheduled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailure, isNetworkFailure, LIVE_AFTER_MS, LIVE_BEFORE_MS, MARGIN_MS, sessionAt, type Evidence, type WeekendTimes } from './providerFailure.ts';

const http = (status: number, detail = '') => Object.assign(new Error(`OpenF1 answered ${status}`), { status, detail, source: 'openf1' });
const net = () => Object.assign(new TypeError('Failed to fetch'), { source: 'openf1' });
const session = { name: 'Las Vegas Grand Prix · Race', start: '2026-11-22T04:00:00.000Z' };
const ev = (e: Partial<Evidence>): Evidence => ({ online: true, hostAnswered: false, liveSession: null, ...e });
// The body OpenF1 sent on 2026-11-22 (curl; a browser cannot read it because the answer has no CORS headers).
const LIVE_BODY = '{"detail":"Live F1 session in progress. Global API access (including past sessions) is restricted to authenticated users until the session ends."}';

test('HTTP answers: live notice, auth, rate limit, missing data, server error, other', () => {
  assert.deepEqual(classifyFailure(http(401, LIVE_BODY), null), { kind: 'live-restricted', status: 401, retry: true });
  assert.equal(classifyFailure(http(401, '{"detail":"Invalid API key"}'), null).kind, 'auth');
  assert.equal(classifyFailure(http(403), null).kind, 'auth');
  assert.equal(classifyFailure(http(401), null).retry, false, 'retrying cannot fix missing authorisation');
  assert.deepEqual(classifyFailure(http(429), null), { kind: 'rate-limited', status: 429, retry: true });
  assert.deepEqual(classifyFailure(http(404), null), { kind: 'no-data', status: 404, retry: false });
  for (const s of [500, 502, 503, 504]) assert.equal(classifyFailure(http(s), null).kind, 'server');
  assert.equal(classifyFailure(http(418), null).kind, 'unknown');
});

test('a network failure is never called a live restriction without both signals', () => {
  // Offline device: offline, whatever the schedule says.
  assert.equal(classifyFailure(net(), ev({ online: false, liveSession: session })).kind, 'offline');
  // Host unreachable during a session: still a network failure (could be the user's connection, a blocker, DNS).
  assert.equal(classifyFailure(net(), ev({ hostAnswered: false, liveSession: session })).kind, 'network');
  // Host answered without CORS headers, but no session scheduled: refused, reason unknown.
  assert.equal(classifyFailure(net(), ev({ hostAnswered: true })).kind, 'refused');
  // Host answered without CORS headers while a session is scheduled: likely the live-session lock.
  assert.deepEqual(classifyFailure(net(), ev({ hostAnswered: true, liveSession: session })), { kind: 'likely-live-restricted', status: null, retry: true });
  // Evidence not gathered (yet): a plain network failure.
  assert.equal(classifyFailure(net(), null).kind, 'network');
});

test('cancellation is not a failure', () => {
  const abort = new DOMException('The request was cancelled.', 'AbortError');
  assert.deepEqual(classifyFailure(abort, ev({ hostAnswered: true, liveSession: session })), { kind: 'cancelled', status: null, retry: false });
  assert.equal(isNetworkFailure(abort), false);
  assert.equal(isNetworkFailure(net()), true);
  assert.equal(isNetworkFailure(http(500)), false);
});

const vegas: WeekendTimes = {
  raceName: 'Las Vegas Grand Prix', date: '2026-11-22', time: '04:00:00Z',
  FirstPractice: { date: '2026-11-20', time: '00:30:00Z' }, Qualifying: { date: '2026-11-21', time: '04:00:00Z' },
  Sprint: { date: '2026-11-21' }, // no time published: skipped
};

test('the live window follows OpenF1’s definition (30 min before the start to 30 min after the scheduled end, plus a margin)', () => {
  const race = Date.parse('2026-11-22T04:00:00Z'), min = 60_000;
  assert.deepEqual(sessionAt([vegas], race + 149 * min), session, 'observed: still locked at 06:29');
  assert.equal(sessionAt([vegas], race + 120 * min + LIVE_AFTER_MS + MARGIN_MS)?.name, 'Las Vegas Grand Prix · Race', 'last moment of the window');
  assert.equal(sessionAt([vegas], race + 120 * min + LIVE_AFTER_MS + MARGIN_MS + 1), null, 'after the window');
  assert.equal(sessionAt([vegas], race - LIVE_BEFORE_MS - MARGIN_MS)?.name, 'Las Vegas Grand Prix · Race');
  assert.equal(sessionAt([vegas], race - LIVE_BEFORE_MS - MARGIN_MS - 1), null, 'before the window');
  // Practice is 60 min: its window closes 60 + 30 + 15 min after its start.
  const fp1 = Date.parse('2026-11-20T00:30:00Z');
  assert.equal(sessionAt([vegas], fp1 + 105 * min)?.name, 'Las Vegas Grand Prix · Practice 1');
  assert.equal(sessionAt([vegas], fp1 + 106 * min), null);
  assert.equal(sessionAt([vegas], Date.parse('2026-11-21T12:00:00Z')), null, 'between sessions');
  assert.equal(sessionAt([], race), null);
});
