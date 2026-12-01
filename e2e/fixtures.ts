// Shared test setup: English UI unless a test switches it, public APIs blocked (offline projects), and every
// uncaught error or console error collected. Failed requests to the blocked APIs are expected and ignored.
import { test as base, expect, type Page } from '@playwright/test';

export const BLOCKED = /api\.openf1\.org|api\.jolpi\.ca|api\.multiviewer\.app|api\.openwec\.com|livetiming\.formula1\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/;
const EXPECTED = /Failed to load resource|net::ERR_FAILED|NS_ERROR|Load failed|blocked|ERR_BLOCKED|CORS|Fetch API cannot load|due to access control checks/i;
// WebKit's log line for a blocked request, as a page error (below): the message starts with "/<host>" of a blocked API.
const BLOCKED_URL = new RegExp(`^/(?:${BLOCKED.source})[/?#:]`);

export const test = base.extend<{ errors: string[]; blockApis: boolean }>({
  blockApis: [true, { option: true }],
  errors: async ({ page, blockApis }, provide) => {
    const errors: string[] = [];
    // Playwright's WebKit reports console errors from the "javascript" source as page errors, split at the first colon,
    // and WebKit can log a blocked request that way ("Fetch API cannot load https://… due to access control checks.").
    const blockedLog = (e: Error) => e.name === 'Fetch API cannot load https' && BLOCKED_URL.test(e.message) && e.message.endsWith(' due to access control checks.');
    page.on('pageerror', e => { if (!blockedLog(e)) errors.push(`pageerror: ${e.message}`); });
    page.on('console', m => { if (m.type() === 'error' && !EXPECTED.test(m.text())) errors.push(`console: ${m.text().slice(0, 300)}`); });
    await page.addInitScript(() => { try { if (!localStorage.getItem('apex.lang')) localStorage.setItem('apex.lang', '"en"'); } catch { /* storage blocked */ } });
    if (blockApis) await page.route(BLOCKED, r => r.abort());
    await provide(errors);
  },
});
export { expect };

/** Waits until the page has rendered its main heading and finished visible loading states. */
export async function settle(page: Page) {
  await page.locator('main h1').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await expect(page.locator('main')).not.toContainText(/Loading|Reading browser storage|Fetching/, { timeout: 25_000 }).catch(() => undefined);
}
export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

export const CSV = new URL('./fixtures/synthetic-timing.csv', import.meta.url).pathname;
/** Imports the synthetic WEC timing file through the import preview. */
export async function importCsv(page: Page) {
  await page.goto('#/wec/timing');
  await settle(page);
  await page.locator('input[type=file][accept*=csv]').setInputFiles(CSV);
  await expect(page.getByText(/columns detected/)).toBeVisible();
  await page.getByRole('button', { name: 'Import and validate' }).click();
  await expect(page.getByText(/synthetic-timing\.csv: VALID/)).toBeVisible();
}

/** A value from APEX's IndexedDB store (reports and configurations live there since 0.8), or null. */
export const idbGet = (page: Page, key: string) => page.evaluate(k => new Promise<unknown>((resolve, reject) => {
  const open = indexedDB.open('apex-engineering');
  open.onsuccess = () => { const r = open.result.transaction('datasets').objectStore('datasets').get(k); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => reject(r.error); };
  open.onerror = () => reject(open.error);
}), key);
