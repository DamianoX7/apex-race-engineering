// The public website (npm run e2e:site): built without F1 data and served under the path GitHub Pages uses. Every page is
// opened, also with addresses that ask for F1 data, and nothing may be requested from, or refused for, another address.
import { readdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, overflow, settle, test } from './fixtures.ts';

const F1_PAGES = ['#/f1', '#/f1?tab=drivers&season=2026', '#/f1/session/11408', '#/f1/session/11412?tab=replay', '#/tools/telemetry?c=f1&season=2026&s=11408', '#/tools/track?c=f1&season=2026&s=11408',
  '#/tools/corners?c=f1&season=2026&s=11408', '#/tools/driver-style?c=f1&season=2026&s=11408', '#/tools/index?c=f1&season=2026&s=11408', '#/compare/providers'];
// Shared pages, most of them with F1 parameters: they must show WEC.
const SHARED = ['#/', '#/wec', '#/wec?tab=standings', '#/wec?tab=entries&class=Hypercar', '#/wec/timing', '#/tools/laps?c=f1&season=2026&s=11404&d=63', '#/tools/tyres?c=f1&season=2026&s=11404&d=63',
  '#/tools/strategy?c=f1&season=2026&s=11404', '#/analysis/history', '#/analysis/history?tab=driver', '#/analysis/history?tab=events', '#/analysis/history?tab=coverage', '#/validation?src=f1&season=2026&s=11404',
  '#/compare?kind=f1-laps&s=11404&d=63', '#/library/archive?c=f1&season=2025', '#/library/circuits?c=f1', '#/library/drivers?c=f1', '#/library/teams?c=f1', '#/configs', '#/reports', '#/documentation/models',
  '#/validation/models', '#/validation/models?tab=real', '#/validation/models?tab=history', '#/validation/models?tab=coverage', '#/validation/models?tab=sources', '#/settings', '#/settings/storage', '#/settings/sync', '#/about', '#/does-not-exist'];

/** Requests to any other address, and connections the page policy refused (they can be missing from the requests). */
async function watch(page: Page, baseURL: string) {
  const outside = new Set<string>();
  page.on('request', r => { if (!r.url().startsWith(baseURL) && !/^(data|blob):/.test(r.url())) outside.add(r.url()); });
  await page.addInitScript(() => {
    const w = window as unknown as { refused: string[] };
    w.refused = [];
    document.addEventListener('securitypolicyviolation', e => w.refused.push(`${e.effectiveDirective} ${e.blockedURI}`));
  });
  return async () => [...outside, ...await page.evaluate(() => (window as unknown as { refused: string[] }).refused)];
}

test('no page asks another address for anything, and pages that need F1 data show the notice', async ({ page, errors, baseURL }) => {
  test.setTimeout(240_000);
  const outside = await watch(page, baseURL!);
  await page.goto('#/');
  await settle(page);
  for (const r of F1_PAGES) {
    await page.goto(r);
    await expect(page.getByRole('heading', { name: 'F1 tools are not part of this website' }), r).toBeVisible();
  }
  const problems: string[] = [];
  for (const r of SHARED) {
    await page.goto(r);
    await settle(page);
    await expect(page.locator('main'), r).not.toBeEmpty();
    if (await page.locator('main').getByRole('button', { name: /^(FORMULA 1|F1 SESSION DATA)$/ }).count()) problems.push(`${r}: offers F1`);
    if (await page.locator('main').getByText(/loads no data from other providers|could not be reached/).count()) problems.push(`${r}: tried to load provider data`);
    if (await overflow(page) > 0) problems.push(`${r}: horizontal overflow`);
  }
  expect(problems).toEqual([]);
  expect(await outside()).toEqual([]);
  expect(errors).toEqual([]);
});

test('the browser itself refuses a connection to an F1 data provider', async ({ page, baseURL }) => {
  const refused = await watch(page, baseURL!);
  await page.goto('#/');
  await settle(page);
  for (const host of ['api.openf1.org', 'api.jolpi.ca', 'api.multiviewer.app', 'api.openwec.com']) {
    expect(await page.evaluate(h => fetch(`https://${h}/`, { mode: 'no-cors' }).then(() => 'answered', () => 'refused'), host), host).toBe('refused');
    await expect.poll(async () => (await refused()).some(x => x.startsWith('connect-src') && x.includes(host)), { message: `${host}: refused by the page policy` }).toBe(true);
  }
});

test('the synthetic example loads with one click and is analysed', async ({ page, errors, baseURL }) => {
  const outside = await watch(page, baseURL!);
  await page.goto('#/wec/timing');
  await settle(page);
  await expect(page.getByText('Its cars, drivers and times are invented.')).toBeVisible();
  await page.getByRole('button', { name: 'Load the synthetic example' }).click();
  await expect(page.getByText('synthetic-timing.csv: VALID. 0 error(s), 0 warning(s)')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Drivers' }).getByRole('row', { name: /A\. ALPHA/ })).toContainText('1:36:29.551');
  await expect(page.getByRole('table', { name: 'Time lost per pit stop' })).toContainText('62.6 s');
  await page.goto('#/tools/laps');
  await expect(page.getByRole('heading', { name: /Lap times · #901/i })).toBeVisible();
  expect(await outside()).toEqual([]);
  expect(errors).toEqual([]);
});

test('every page credits Wikipedia with its licence and says the website is unofficial; the home page has the F1 notice', async ({ page, errors }) => {
  for (const r of ['#/', '#/wec', '#/library/archive', '#/tools/strategy', '#/f1']) {
    await page.goto(r);
    const footer = page.locator('footer').last();
    await expect(footer, r).toContainText('Wikipedia contributors; their tables were extracted and restructured');
    await expect(footer.getByRole('link', { name: 'CC BY-SA 4.0' }), r).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
    await expect(footer, r).toContainText('Not affiliated with the FIA, the FIA WEC, the ACO, Formula 1');
    await expect(footer.getByRole('link', { name: 'Source code' }), r).toHaveAttribute('href', 'https://github.com/DamianoX7/apex-race-engineering');
  }
  await page.goto('#/');
  await expect(page.getByText('This website is unofficial and is not associated in any way with the Formula 1 companies.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Telemetry Analysis' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('phone width and Korean: the main pages fit, and the notice is translated', async ({ page, errors }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const r of ['#/', '#/f1', '#/wec', '#/wec/timing', '#/tools/strategy']) {
    await page.goto(r);
    await settle(page);
    expect(await overflow(page), r).toBeLessThanOrEqual(0);
  }
  await page.goto('#/f1');
  await page.getByRole('button', { name: '한국어로 전환' }).click();
  await expect(page.getByRole('heading', { name: '이 웹사이트에는 F1 도구가 없습니다' })).toBeVisible();
  await expect(page.locator('footer').last()).toContainText('비공식, 비상업 프로젝트입니다');
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('the built files hold the policy and no OpenWEC client, key or F1-only page', () => {
  test.skip(!!process.env.APEX_SITE_URL, 'reads the local build');
  const dir = new URL('../dist-site/', import.meta.url).pathname, html = readFileSync(`${dir}index.html`, 'utf8').replaceAll('&#39;', "'");
  expect(html).toContain("connect-src 'self'; object-src 'none'");
  expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
  expect(html).toContain('without F1 data');
  const files = readdirSync(`${dir}assets`).filter(f => f.endsWith('.js'));
  expect(files.filter(f => /^(Telemetry|Track|Corners|DriverStyle|PerfIndex|ProviderComparison|F1Session)-/.test(f) || (/openwec/i.test(f) && !f.startsWith('openwecInfo-')))).toEqual([]);
  const strings = ['api.openwec.com/api/v1', '/openwec/', 'X-API-Key', 'OPENWEC_API_KEY', 'livetiming.formula1.com', 'team_radio'];
  expect(files.filter(f => strings.some(s => readFileSync(`${dir}assets/${f}`, 'utf8').includes(s)))).toEqual([]);
});
