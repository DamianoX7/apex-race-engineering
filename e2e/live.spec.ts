// Real-data checks against the public sources (OpenF1, Jolpica, MultiViewer). Run with one worker:
//   npx playwright test --project='live-*' --workers=1
// Dataset: 2026 São Paulo Grand Prix (OpenF1 sessions 11408 qualifying, 11412 race), Jolpica history.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, settle, test as base } from './fixtures.ts';

// OpenF1's free tier allows 30 requests a minute and every test opens a new page, so the app's own limiter starts empty.
// A test sends up to 13 OpenF1 requests (measured 2026-11-22), so each starts 60 s after the previous one ended, across
// browsers and runs; the wait has its own timeout and does not count against the test's.
// shortcut: assumes one live run at a time on this machine; parallel runs from one network would still add up.
const LAST_END = join(tmpdir(), 'apex-live-last-test');
// The expected OpenF1 values are private (derived from OpenF1 data, not in the public export); without them the tests
// check the same workflow and the shape of each value.
const EXPECTED_PATH = new URL('../private/data/f1-demo-expected.json', import.meta.url);
const X = existsSync(EXPECTED_PATH) ? JSON.parse(readFileSync(EXPECTED_PATH, 'utf8')) as { sessionBest: string; laps: string[]; fingerprint: string; paceFinding: string; tyres: [string, string][]; pitStops: string } : undefined;
const literal = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const test = base.extend<{ pace: void }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright fixtures take an object pattern
  pace: [async ({}, use) => {
    let last = 0;
    try { last = Number(readFileSync(LAST_END, 'utf8')) || 0; } catch { /* no live test has run yet */ }
    const wait = last + 60_000 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    await use();
    writeFileSync(LAST_END, String(Date.now()));
  }, { auto: true, timeout: 75_000 }],
});

test.use({ blockApis: false });
test.describe.configure({ mode: 'serial' });

test('telemetry comparison of two qualifying laps', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await page.goto('#/tools/telemetry?c=f1&season=2026&s=11408&d=63&l=18&d2=1&l2=8');
  await settle(page);
  await expect(page.getByText(/Time delta/i).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Sampling resolution/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('corner analysis of turn 4 with braking source and data checks', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await page.goto('#/tools/corners?c=f1&season=2026&s=11408&d=63&l=18&d2=1&l2=8&corner=4');
  await expect(page.getByText(/Corner T4 metrics/i)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/MEASURED BRAKE INPUT|ESTIMATED BRAKING/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('circuit history from Jolpica with comparability warnings', async ({ page, errors }) => {
  test.setTimeout(150_000);
  await page.goto('#/analysis/history?tab=circuit&hc=interlagos&hk=drivers&hpick=2026&hid=hamilton');
  await expect(page.getByText(/regulation eras/).first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/dataset [0-9a-f]{12}/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('F1 pit stops of the 2026 São Paulo GP race: stationary time only where OpenF1 publishes it', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await page.goto('#/f1/session/11412?tab=pits');
  await expect(page.getByRole('heading', { name: 'Pit stops by team' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(X ? literal(X.pitStops) : /\d+ stops; stationary time published for \d+, pit-lane time for \d+/)).toBeVisible();
  await expect(page.getByText('DATA NOT AVAILABLE').first()).toBeVisible();
  expect(errors).toEqual([]);
});

// The F1 demonstration of docs/REPRODUCING.md (sections 2.1, 2.3 and 2.5) on real OpenF1 data: if the data or the
// application changes, this fails and the document is updated with the reason.
test('F1 demonstration: lap analysis, report and tyres of the 2026 Mexico City race', async ({ page, errors }) => {
  test.setTimeout(180_000);
  await page.goto('#/tools/laps?c=f1&season=2026&s=11404&d=63&d2=1');
  await expect(page.getByText(X ? literal(X.sessionBest) : /Session best \d:\d\d\.\d{3} \([A-Z]{3}, lap \d+\)/)).toBeVisible({ timeout: 60_000 });
  if (X) for (const t of X.laps) await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Create report' }).click();
  await expect(page.getByText('Driver comparison · RUS vs NOR')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(X ? literal(X.fingerprint) : /[0-9a-f]{12}/).first()).toBeVisible();
  await expect(page.getByText(X ? X.paceFinding : /^Median pace difference NOR − RUS: [+−-]?\d+\.\d{3} s\.$/)).toBeVisible();
  await page.goto('#/tools/tyres?c=f1&season=2026&s=11404&d=63');
  const fits = page.getByRole('table', { name: 'Degradation model comparison' });
  await expect(fits.getByRole('row', { name: /^1 · SOFT/ })).toBeVisible({ timeout: 60_000 });
  for (const [row, text] of X?.tyres ?? []) await expect(fits.getByRole('row', { name: new RegExp(row) })).toContainText(text);
  expect(errors).toEqual([]);
});
