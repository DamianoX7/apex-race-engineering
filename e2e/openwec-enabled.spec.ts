// Builds made with VITE_OPENWEC=1 (npm run e2e:openwec, served from dist-openwec). The app asks its own origin
// (/openwec/…), which only the dev server passes on (scripts/openwec-proxy.ts). Here every such request is answered in the
// browser by SYNTHETIC responses, and a request to api.openwec.com itself fails the test (and is aborted by the fixture).
// The first three tests are 0.9's openwec.spec.ts, restored for the enabled build.
import { expect, settle, test } from './fixtures.ts';
import type { Page } from '@playwright/test';
import { OPENWEC_ATTRIBUTION } from '../src/data/wec/openwecInfo.ts';

/** Lists requests to OpenWEC itself and /openwec/ responses from a real server (a mocked one has no server address); expected: none. */
function watchOpenWec(page: Page) {
  const seen: Promise<string | null>[] = [], direct: string[] = [];
  page.on('request', r => { if (r.url().includes('api.openwec.com')) direct.push(r.url()); });
  page.on('response', r => { if (r.url().includes('/openwec/')) seen.push(r.serverAddr().then(a => (a ? r.url() : null))); });
  return async () => {
    expect(seen.length, 'OpenWEC requests answered by the mock').toBeGreaterThan(0);
    return [...direct, ...(await Promise.all(seen)).filter(Boolean)];
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const lap = (car: string, n: number, driver: string, t: number, pit = false) => ({ car_number: car, driver_name: driver, lap_number: n, lap_time_s: t, s1_s: t / 3, s2_s: t / 3, s3_s: t / 3, kph: 200, top_speed_kph: 300, lap_improvement: false, crossing_finish_in_pit: pit, flag_at_fl: n === 7 ? 'Other' : 'GF', pit_time_s: n === 6 ? 1.0 : null, elapsed_raw: null, hour_raw: null });
const laps = (car: string) => Array.from({ length: 12 }, (_, i) => lap(car, i + 1, i < 5 ? 'A. ONE' : 'B. TWO', i === 4 ? 110 : i === 5 ? 150 : 100 + (car === '8' ? 0.5 : 0), i === 4));

/** Answers OpenWEC requests; `slow` (ms) delays per-car laps and the "al" driver search. */
async function mockOpenWec(page: Page, slow = { laps: 0, search: 1500 }) {
  const api: Record<string, unknown> = {
    'series/wec/seasons': [{ id: 1, raw_id: '13_2025', year: 2025, label: '2025' }],
    'series/wec/seasons/2025/events': [{ id: 104, raw_id: '03_TEST', name: 'TESTVILLE', round: 3 }],
    'series/wec/seasons/2025/events/104/sessions': [{ id: 900, raw_id: 'r', name: 'Race', session_type: 'Race', session_at: '2025-05-10 14:00:00+00', imsa_series: null, snapshot_hour: null }],
    'sessions/900/results': ['7', '8'].map((c, i) => ({ position: i + 1, car_number: c, car_class: 'HYPERCAR', vehicle: 'Maker X', team: `Team ${c}`, status: 'Classified', laps_completed: 12, total_time_s: 1240 + i * 6, gap_to_first_s: null, fl_lap_number: 1, fl_time_s: 100, fl_kph: 200, drivers: [{ id: 1, slot: 1, first_name: 'A.', last_name: 'ONE', country: null }] })),
    'sessions/900/stints': [], 'sessions/900/race-control': [{ flag: 'Other', label: 'Safety Car', start_lap: 7, end_lap: 7, duration_laps: 1 }],
  };
  await page.route(/\/openwec\//, async r => {
    const u = new URL(r.request().url()), path = u.pathname.replace('/openwec/', '');
    if (path.startsWith('sessions/900/laps/')) { await sleep(slow.laps); return r.fulfill({ json: laps(path.split('/').pop()!) }).catch(() => undefined); }
    if (path === 'drivers/search') {
      const q = u.searchParams.get('name');
      if (q === 'al') { await sleep(slow.search); return r.fulfill({ json: [{ id: 1, first_name: 'Stale', last_name: 'ANSWER', country: null }] }).catch(() => undefined); }
      return r.fulfill({ json: [{ id: 2, first_name: 'Current', last_name: `ANSWER-${q}`, country: 'XYZ' }] });
    }
    return r.fulfill({ json: api[path] ?? [] });
  });
}

test('OpenWEC: a session loads with progress into the WEC analysis, with its provenance and data-quality report', async ({ page, errors }) => {
  await mockOpenWec(page);
  const fromServer = watchOpenWec(page);
  await page.goto('#/wec/timing');
  await settle(page);
  await page.getByRole('button', { name: 'Load session from OpenWEC' }).click();
  await expect(page.getByText(/laps stored \(VALID WITH WARNINGS\)/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Driver management/i).first()).toBeVisible();
  await expect(page.getByText('openwec:wec/2025/104/900')).toBeVisible();
  await expect(page.getByText(/Invalid pit-stop records: pit_time_s values below 10 s/)).toBeVisible(); // OpenWEC's 1 s pit times are left out
  await expect(page.getByRole('table', { name: 'Time lost per pit stop' })).toContainText('60.0 s'); // 110 + 150 − 2 × 100
  await expect(page.getByText(OPENWEC_ATTRIBUTION, { exact: true })).toHaveCount(2); // in the OpenWEC panel and next to the loaded session
  await page.getByRole('button', { name: 'Check' }).click();
  const table = page.getByRole('table', { name: 'OpenWEC data availability' });
  await expect(table.getByRole('row', { name: /Lap timing and sector data, per car/ })).toContainText('AVAILABLE');
  await expect(table.getByRole('row', { name: /Lap timing and sector data, per car/ })).toContainText('API key needed: own analysis only');
  await expect(table.getByRole('row', { name: /all cars in one call/ })).toContainText('NOT VERIFIED'); // APEX doesn't use it, so it isn't checked
  await expect(table.getByRole('row', { name: /Tyre data/ })).toContainText('DATA NOT AVAILABLE');
  expect(await fromServer()).toEqual([]);
  expect(errors).toEqual([]);
});

test('without the dev server (so without the key) OpenWEC cannot be loaded, and the page says so', async ({ page, errors }) => {
  const direct: string[] = [];
  page.on('request', r => { if (r.url().includes('api.openwec.com')) direct.push(r.url()); });
  await page.goto('#/wec/timing');
  await settle(page);
  await expect(page.getByRole('alert').filter({ hasText: 'OpenWEC can’t be reached' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load session from OpenWEC' })).toBeDisabled();
  expect(direct).toEqual([]);
  expect(errors).toEqual([]);
});

test('OpenWEC: cancelling a load stores nothing', async ({ page, errors }) => {
  await mockOpenWec(page, { laps: 2000, search: 0 });
  const fromServer = watchOpenWec(page);
  await page.goto('#/wec/timing');
  await settle(page);
  await page.getByRole('button', { name: 'Load session from OpenWEC' }).click();
  await expect(page.getByRole('status').filter({ hasText: /of \d+: Car #/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Cancelled. Nothing was stored.')).toBeVisible();
  await expect(page.getByText(/Import an official timing CSV or load a session from OpenWEC/)).toBeVisible();
  expect(await fromServer()).toEqual([]);
  expect(errors).toEqual([]);
});

test('rapid search input: the earlier, slower answer is cancelled and never replaces the current one', async ({ page, errors, browserName }) => {
  await mockOpenWec(page);
  const fromServer = watchOpenWec(page);
  const sent: string[] = [], aborted: string[] = [];
  page.on('request', r => { if (r.url().includes('drivers/search?name=al&')) sent.push(r.url()); });
  page.on('requestfailed', r => { if (r.url().includes('drivers/search?name=al&')) aborted.push(r.failure()?.errorText ?? ''); });
  await page.goto('#/wec/timing');
  await settle(page);
  const box = page.getByRole('searchbox', { name: 'Driver search' });
  await box.fill('al');
  await page.waitForTimeout(400); // past the 250 ms debounce: the "al" request is on its way (answers after 1.5 s)
  await box.fill('alo');
  await expect(page.getByText('Current ANSWER-alo')).toBeVisible();
  await page.waitForTimeout(1800); // the stale answer would have arrived by now
  await expect(page.getByText('Current ANSWER-alo')).toBeVisible();
  await expect(page.getByText(/Stale/)).toHaveCount(0);
  // Either the "al" request left the queue unsent, or it was sent and then aborted; it never completed.
  expect(aborted.length, `${browserName}: ${sent.length} sent, ${aborted.length} aborted`).toBe(sent.length);
  console.log(`[${browserName}] stale search request: ${sent.length ? 'sent, then aborted' : 'dropped from the queue before it was sent'}`);
  expect(await fromServer()).toEqual([]);
  expect(errors).toEqual([]);
});

test('the OpenWEC panel and client load on demand, only on the WEC Timing page', async ({ page, errors }) => {
  await mockOpenWec(page);
  const fromServer = watchOpenWec(page);
  const chunk = /\/assets\/OpenWec-[\w-]+\.js$/, loaded: string[] = [];
  page.on('request', r => { if (chunk.test(r.url())) loaded.push(r.url()); });
  await page.goto('#/');
  await settle(page);
  expect(loaded).toEqual([]);
  await page.goto('#/wec/timing');
  await settle(page);
  await expect(page.getByRole('button', { name: 'Load session from OpenWEC' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'OpenWEC (not included)' })).toHaveCount(0);
  expect(loaded).toHaveLength(1);
  expect(await fromServer()).toEqual([]);
  expect(errors).toEqual([]);
});
