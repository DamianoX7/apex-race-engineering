// OpenF1 failures explained (APEX 0.9). api.openf1.org and Jolpica's schedule are answered by the test; nothing here
// reaches the real providers. OpenF1's live-session lock is an HTTP 401 without CORS headers, which a browser cannot
// read. Playwright's route.fulfill skips the browser's CORS check, so the lock is reproduced as the browser sees it:
// the page's (CORS) requests fail, and only APEX's no-cors check of the host gets an answer. The real lock was checked
// in Chromium and WebKit against the real OpenF1 on 2026-11-22 (docs/0.9.0-RELEASE-NOTES.md).
import type { Page, Route } from '@playwright/test';
import { expect, settle, test } from './fixtures.ts';

const LIVE = 'OpenF1 data is temporarily unavailable during this live session due to provider access restrictions.';
const NOTICE = '{"detail":"Live F1 session in progress. Global API access (including past sessions) is restricted to authenticated users until the session ends."}';
const CORS = { 'access-control-allow-origin': '*' };

/** Jolpica's schedule for this year, with one race that started an hour ago (or none). */
async function schedule(page: Page, sessionNow: boolean) {
  const start = new Date(Date.now() - 3600_000);
  const race = { season: String(start.getUTCFullYear()), round: '1', raceName: 'Test Grand Prix', Circuit: { circuitId: 't', circuitName: 'Test', Location: { lat: '0', long: '0', locality: 'T', country: 'T' } },
    date: start.toISOString().slice(0, 10), time: `${start.toISOString().slice(11, 19)}Z` };
  await page.route(/api\.jolpi\.ca\/ergast\/f1\/\d{4}\/races\//, r => r.fulfill({ headers: CORS, contentType: 'application/json',
    body: JSON.stringify({ MRData: { RaceTable: { Races: sessionNow ? [race] : [] } } }) }));
}

/** The browser's view of a response without CORS headers: page requests fail, the no-cors host check is answered. */
const withoutCors = (r: Route) => (r.request().url().includes('meeting_key=latest') ? r.fulfill({ status: 401, body: NOTICE }) : r.abort('failed'));

/** Answers every OpenF1 request with `answer` and counts them. */
async function openf1(page: Page, answer: (r: Route) => Promise<void>) {
  const count = { n: 0 };
  await page.route(/api\.openf1\.org/, r => { count.n++; return answer(r); });
  return count;
}

test('the live-session lock (401 without CORS headers while a session is scheduled) is explained, with a manual retry', async ({ page, errors }) => {
  await schedule(page, true);
  await openf1(page, withoutCors);
  await page.goto('#/f1/session/11408');
  await settle(page);
  const alert = page.getByRole('alert').filter({ hasText: LIVE }).first();
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('Why APEX thinks so');
  await expect(alert).toContainText('Test Grand Prix · Race');
  await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
  await alert.getByText('Technical details').click();
  await expect(alert).toContainText('likely-live-restricted');
  await expect(alert).toContainText('none (no readable answer)');
  // 1.0: the status bar says the same as the page, not "network error".
  await expect(page.getByRole('banner')).toContainText('OpenF1 error: likely live-session restriction');
  // The session pickers of the tools say the same.
  await page.goto('#/tools/laps?c=f1&season=2026');
  await expect(page.getByRole('alert').filter({ hasText: LIVE }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('OpenF1 unreachable during a scheduled session is a connection failure, not a live restriction', async ({ page, errors }) => {
  await schedule(page, true);
  await openf1(page, r => r.abort('internetdisconnected'));
  await page.goto('#/f1/session/11408');
  await settle(page);
  await expect(page.getByRole('alert').filter({ hasText: 'OpenF1 could not be reached' }).first()).toBeVisible();
  await expect(page.getByText(LIVE)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a refusal without CORS headers outside any session is not called a live restriction', async ({ page, errors }) => {
  await schedule(page, false);
  await openf1(page, withoutCors);
  await page.goto('#/f1/session/11408');
  await settle(page);
  await expect(page.getByRole('alert').filter({ hasText: 'the browser was not allowed to read the answer' }).first()).toBeVisible();
  await expect(page.getByText(LIVE)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a readable 401 with OpenF1’s live notice is a live restriction; its message is in the technical details', async ({ page, errors }) => {
  await openf1(page, r => r.fulfill({ status: 401, headers: CORS, contentType: 'application/json', body: NOTICE }));
  await page.goto('#/f1/session/11408');
  await settle(page);
  const alert = page.getByRole('alert').filter({ hasText: LIVE }).first();
  await expect(alert).toBeVisible();
  await expect(alert).not.toContainText('Why APEX thinks so');
  await alert.getByText('Technical details').click();
  await expect(alert).toContainText('live-restricted');
  await expect(alert).toContainText('Live F1 session in progress');
  expect(errors).toEqual([]);
});

test('server errors are the provider’s; nothing is retried until the user asks', async ({ page, errors }) => {
  const count = await openf1(page, r => r.fulfill({ status: 503, headers: CORS, body: 'unavailable' }));
  await page.goto('#/f1/session/11408');
  await settle(page);
  const alert = page.getByRole('alert').filter({ hasText: 'OpenF1 had a server error (HTTP 503)' }).first();
  await expect(alert).toBeVisible();
  await page.waitForTimeout(3000);
  const before = count.n;
  await page.waitForTimeout(3000);
  expect(count.n, 'no automatic retries').toBe(before);
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => count.n).toBeGreaterThan(before);
  await expect(page.getByRole('alert').filter({ hasText: 'HTTP 503' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('authorisation errors offer no retry; Korean text comes from the translation table', async ({ page, errors }) => {
  await openf1(page, r => r.fulfill({ status: 403, headers: CORS, body: '{"detail":"Forbidden"}' }));
  await page.goto('#/f1/session/11408');
  await settle(page);
  const alert = page.getByRole('alert').filter({ hasText: 'OpenF1 refused this request (HTTP 403)' }).first();
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem('apex.lang', '"ko"'));
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'OpenF1이 이 요청을 거부했습니다(HTTP 403)' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

// The F1 dashboard's session panel (APEX 1.0 fix): a failed OpenF1 meeting lookup used to resolve to an empty list and
// read "OpenF1 has no sessions for this event". Each state below is told apart, and explaining a failure sends no
// further OpenF1 request (the panel skips the no-cors host check).
const NO_SESSIONS = 'OpenF1 has no sessions for this event.';
const UNREAD = 'OpenF1 gave no readable answer';

/** Answers every OpenF1 request with `answer` and records its URL. */
async function openf1Urls(page: Page, answer: (r: Route) => Promise<void>) {
  const urls: string[] = [];
  await page.route(/api\.openf1\.org/, r => { urls.push(r.request().url()); return answer(r); });
  return urls;
}
const json = (r: Route, body: unknown) => r.fulfill({ headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const meetingsOnly = (urls: string[]) => urls.every(u => /\/v1\/meetings\?year=\d{4}$/.test(u));

test('F1 dashboard: an unreachable OpenF1 is a provider failure, not an event without sessions, and no extra request is sent', async ({ page, errors }) => {
  await schedule(page, true);
  const urls = await openf1Urls(page, r => r.abort('internetdisconnected'));
  await page.goto('#/f1');
  await settle(page);
  const alert = page.getByRole('alert').filter({ hasText: UNREAD });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByText(NO_SESSIONS)).toHaveCount(0);
  expect(urls.length).toBeGreaterThan(0);
  expect(meetingsOnly(urls), urls.join(' ')).toBe(true); // no host check, no sessions request
  await page.evaluate(() => localStorage.setItem('apex.lang', '"ko"'));
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'OpenF1에서 읽을 수 있는 응답이 없습니다' })).toBeVisible();
  expect(meetingsOnly(urls), urls.join(' ')).toBe(true);
  expect(errors).toEqual([]);
});

test('F1 dashboard: an OpenF1 server error is the provider’s, with a manual retry', async ({ page, errors }) => {
  await schedule(page, true);
  const urls = await openf1Urls(page, r => r.fulfill({ status: 503, headers: CORS, body: 'unavailable' }));
  await page.goto('#/f1');
  await settle(page);
  const alert = page.getByRole('alert').filter({ hasText: 'OpenF1 had a server error (HTTP 503)' });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByText(NO_SESSIONS)).toHaveCount(0);
  expect(meetingsOnly(urls), urls.join(' ')).toBe(true);
  expect(errors).toEqual([]);
});

test('F1 dashboard: a refused request (HTTP 403) is a failed request, not an empty event', async ({ page, errors }) => {
  await schedule(page, true);
  const urls = await openf1Urls(page, r => r.fulfill({ status: 403, headers: CORS, body: '{"detail":"Forbidden"}' }));
  await page.goto('#/f1');
  await settle(page);
  await expect(page.getByRole('alert').filter({ hasText: 'OpenF1 refused this request (HTTP 403)' })).toBeVisible();
  await expect(page.getByText(NO_SESSIONS)).toHaveCount(0);
  expect(meetingsOnly(urls), urls.join(' ')).toBe(true);
  expect(errors).toEqual([]);
});

test('F1 dashboard: OpenF1 listing no meeting for the race is data not available; no sessions request', async ({ page, errors }) => {
  await schedule(page, true);
  const urls = await openf1Urls(page, r => json(r, []));
  await page.goto('#/f1');
  await settle(page);
  await expect(page.getByText('OpenF1 lists no meeting for this Grand Prix, so its sessions cannot be shown.')).toBeVisible();
  await expect(page.getByText(NO_SESSIONS)).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: /OpenF1/ })).toHaveCount(0);
  expect(meetingsOnly(urls), urls.join(' ')).toBe(true);
  expect(errors).toEqual([]);
});

test('F1 dashboard: a meeting OpenF1 lists without sessions is "no sessions"', async ({ page, errors }) => {
  await schedule(page, true);
  const day = new Date(Date.now() - 3600_000).toISOString().slice(0, 10);
  const meeting = { meeting_key: 9001, meeting_name: 'Test Grand Prix', meeting_official_name: null, location: 'T', country_name: 'T', country_code: 'TST',
    circuit_key: 1, circuit_short_name: 'Test', date_start: `${day}T00:00:00+00:00`, year: +day.slice(0, 4), gmt_offset: '00:00:00' };
  const urls = await openf1Urls(page, r => json(r, r.request().url().includes('/v1/meetings') ? [meeting] : []));
  await page.goto('#/f1');
  await settle(page);
  await expect(page.getByText(NO_SESSIONS)).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /OpenF1/ })).toHaveCount(0);
  expect(urls.some(u => u.includes('/v1/sessions?meeting_key=9001')), urls.join(' ')).toBe(true);
  expect(errors).toEqual([]);
});

test('F1 dashboard: seasons before OpenF1’s coverage are data not available, without any OpenF1 request', async ({ page, errors }) => {
  const race = { season: '2022', round: '1', raceName: 'Test Grand Prix', Circuit: { circuitId: 't', circuitName: 'Test', Location: { lat: '0', long: '0', locality: 'T', country: 'T' } }, date: '2022-03-20', time: '15:00:00Z' };
  await page.route(/api\.jolpi\.ca\/ergast\/f1\/2022\/races\//, r => json(r, { MRData: { RaceTable: { Races: [race] } } }));
  const urls = await openf1Urls(page, r => r.abort('failed'));
  await page.goto('#/f1?season=2022');
  await settle(page);
  await expect(page.getByText(/Session timing and telemetry are available from\s*2023/)).toBeVisible();
  await expect(page.getByText(NO_SESSIONS)).toHaveCount(0);
  expect(urls, 'no OpenF1 request').toEqual([]);
  expect(errors).toEqual([]);
});
