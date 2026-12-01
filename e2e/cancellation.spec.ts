// Request cancellation and stale answers (APEX 0.8, moved here in 1.0 when the OpenWEC panel was removed from the
// default build). OpenF1 is answered by the test with delays, so cancellation and late answers are observable.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, settle, test } from './fixtures.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const session = (key: number, year: number, meeting: number) => ({ session_key: key, session_type: 'Race', session_name: 'Race', date_start: `${year}-05-01T13:00:00+00:00`,
  date_end: `${year}-05-01T15:00:00+00:00`, meeting_key: meeting, circuit_key: 1, circuit_short_name: 'Test', location: 'Test', country_name: 'Test', year });

test('switching seasons quickly: the earlier, slower answer never replaces the current one', async ({ page, errors }) => {
  await page.route(/api\.openf1\.org\/v1\/sessions\?year=2025/, async r => { await sleep(1500); await r.fulfill({ json: [session(25, 2025, 925)] }).catch(() => undefined); });
  await page.route(/api\.openf1\.org\/v1\/sessions\?year=2024/, r => r.fulfill({ json: [session(24, 2024, 924)] }));
  await page.route(/api\.openf1\.org\/v1\/sessions\?year=2026/, r => r.fulfill({ json: [] }));
  await page.route(/api\.openf1\.org\/v1\/meetings\?year=(\d{4})/, r => {
    const y = Number(/year=(\d{4})/.exec(r.request().url())![1]);
    return r.fulfill({ json: [{ meeting_key: 900 + (y - 2000), meeting_name: y === 2025 ? 'STALE GP' : 'CURRENT GP', meeting_official_name: null, location: 'Test', country_name: 'Test',
      country_code: 'TST', circuit_key: 1, circuit_short_name: 'Test', date_start: `${y}-05-01T13:00:00+00:00`, year: y, gmt_offset: '00:00:00' }] });
  });
  await page.goto('#/tools/laps?c=f1&season=2026');
  await settle(page);
  const season = page.getByLabel('Season'), sessionSelect = page.getByLabel('Session');
  await season.selectOption('2025');
  await page.waitForTimeout(300); // the 2025 answer is on its way (1.5 s)
  await season.selectOption('2024');
  await expect(sessionSelect).toContainText('CURRENT GP · Race');
  await page.waitForTimeout(1800); // the 2025 answer would have arrived by now
  await expect(sessionSelect).toContainText('CURRENT GP · Race');
  await expect(sessionSelect).not.toContainText('STALE GP');
  expect(errors).toEqual([]);
});

test('leaving a page cancels the requests only it was waiting for; the next page is not held up', async ({ page, errors }) => {
  const started: { url: string; at: number }[] = [];
  await page.route(/api\.openf1\.org\/v1\//, async r => { started.push({ url: r.request().url(), at: Date.now() }); await sleep(1500); await r.fulfill({ json: [] }).catch(() => undefined); });
  await page.goto('#/f1/session/11408');
  await expect.poll(() => started.length).toBeGreaterThan(0);
  const left = Date.now();
  await page.goto('#/about');
  await settle(page);
  await page.waitForTimeout(3000);
  // After the 500 ms grace period, nothing more from the F1 page was sent.
  expect(started.filter(s => s.at > left + 900).map(s => s.url)).toEqual([]);
  await expect(page.locator('main h1')).toHaveText(/About/);
  expect(errors).toEqual([]);
});

// The default build does not include OpenWEC: its terms keep laps, stints and race control for the key holder's own analysis.
test('the WEC timing page sends nothing to OpenWEC and says why it is not included', async ({ page, errors }) => {
  const openwec: string[] = [];
  page.on('request', r => { if (/api\.openwec\.com|\/openwec\//.test(r.url())) openwec.push(r.url()); });
  await page.goto('#/wec/timing');
  await settle(page);
  await expect(page.getByRole('heading', { name: 'OpenWEC (not included)' })).toBeVisible();
  await expect(page.getByText(/for the API key holder’s own analysis, so a public build does not offer them/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load session from OpenWEC' })).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(openwec).toEqual([]);
  expect(errors).toEqual([]);
});

// Conditional loading (APEX 1.0): the default build contains no OpenWEC client or panel code; builds made with
// VITE_OPENWEC=1 are tested in openwec-enabled.spec.ts. The Korean translation table keeps the panel's strings (text only).
test('the default build leaves the OpenWEC client and panel out of every file', () => {
  const dir = new URL('../dist/assets/', import.meta.url).pathname;
  const files = readdirSync(dir).filter(f => f.endsWith('.js'));
  expect(files.length).toBeGreaterThan(0);
  // openwecInfo.ts may be a file of its own: the attribution and the check for stored sessions, with no client.
  expect(files.filter(f => /openwec/i.test(f) && !f.startsWith('openwecInfo-'))).toEqual([]);
  const client = ['api.openwec.com/api/v1', '/openwec/', 'series/wec/seasons', 'drivers/search?name=', 'X-API-Key', 'OPENWEC_API_KEY'];
  expect(files.filter(f => client.some(m => readFileSync(dir + f, 'utf8').includes(m)))).toEqual([]);
});
