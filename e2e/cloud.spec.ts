// Optional cloud storage end to end, against a real APEX cloud server started by playwright.config.ts (in-memory
// database on 127.0.0.1:8788). Two browser contexts act as two devices. Synthetic account and synthetic data only.
import type { Page } from '@playwright/test';
import { expect, importCsv, settle, test } from './fixtures.ts';

const API = 'http://127.0.0.1:8788', PASSWORD = 'synthetic e2e password';
const panel = (page: Page, title: string) => page.locator('section', { has: page.getByRole('heading', { name: title, exact: true }) });

async function connect(page: Page, email: string, create: boolean, api = API) {
  await page.goto('#/settings/storage');
  await settle(page);
  await page.getByRole('radio', { name: /LOCAL \+ CLOUD SYNC/ }).check();
  await page.getByLabel('Server address').fill(api);
  await page.getByRole('button', { name: 'Save address' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: create ? 'Create account' : 'Sign in' }).click();
  await expect(page.getByText(/Signed in as/)).toBeVisible();
  await expect(panel(page, 'Cloud account')).toContainText('Connected (session confirmed by the server)');
}
async function agree(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Before the first upload' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Agree and continue' }).click();
}

test('LOCAL ONLY by default, consent before upload, cloud backup, synchronisation to a second device, account deletion keeps local data', async ({ page, browser, browserName, errors }) => {
  test.setTimeout(240_000);
  const email = `e2e-${browserName}-${Date.now()}@example.test`;
  await importCsv(page);
  await page.goto('#/wec/timing');
  await page.getByRole('button', { name: 'Create report' }).click();
  await expect(page).toHaveURL(/#\/reports\//);
  await expect(page.getByRole('button', { name: 'Reproduce report' })).toBeVisible();
  const title = (await page.locator('main h1').first().textContent())!.trim();

  await page.goto('#/settings/storage');
  await settle(page);
  await expect(page.getByRole('radio', { name: /LOCAL ONLY/ })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Cloud account' })).toHaveCount(0);
  await connect(page, email, true);
  // 0.7: same site (127.0.0.1): the session is an HttpOnly cookie; no token in localStorage.
  await expect(page.getByText(/Session held in an HttpOnly cookie/)).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /token/i.test(localStorage.getItem(k) ?? '')))).toEqual([]);

  // Consent first. Opened from the keyboard, Escape closes it, returns focus to the button and uploads nothing.
  const upload = page.getByRole('button', { name: 'Upload complete backup to cloud' });
  await upload.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Before the first upload' })).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Before the first upload' })).toBeHidden();
  await expect(upload).toBeFocused();
  await upload.click();
  await agree(page);
  await expect(page.getByText('Uploaded; the server’s SHA-256 matches the bytes sent.')).toBeVisible();

  // Inspect the cloud backup before restoring: verified, every item identical to what is stored.
  const backups = panel(page, 'Cloud backups');
  await expect(backups.getByRole('row')).toHaveCount(2);
  await backups.getByRole('button', { name: 'Inspect and restore…' }).click();
  await expect(page.getByText(/checksum verified/)).toBeVisible();
  await expect(panel(page, 'Restore').getByText('DIFFERENCE')).toHaveCount(0);
  await panel(page, 'Restore').getByRole('button', { name: 'Cancel' }).click();

  // Synchronise the report and its dataset.
  const sync = panel(page, 'Synchronisation');
  await sync.getByRole('checkbox', { name: /^Reports/ }).check();
  await sync.getByRole('checkbox', { name: /synthetic-timing\.csv/ }).check();
  await sync.getByRole('button', { name: 'Synchronise now' }).click();
  await expect(page.getByText(/Synchronisation finished/)).toBeVisible();
  await page.goto('#/settings/sync');
  await settle(page);
  // The cloud backup, the report and the dataset were uploaded, each logged with its versions.
  await expect(page.getByRole('cell', { name: 'upload', exact: true })).toHaveCount(3);
  await expect(page.getByRole('row').filter({ hasText: 'synthetic-timing.csv' }).filter({ hasText: 'upload' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: title }).filter({ hasText: 'upload' })).toHaveCount(1);

  // Second device: same account, fresh browser storage.
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:4173/', acceptDownloads: true });
  await ctx.addInitScript(() => localStorage.setItem('apex.lang', '"en"'));
  const p2 = await ctx.newPage();
  await connect(p2, email, false);
  const sync2 = panel(p2, 'Synchronisation');
  await sync2.getByRole('checkbox', { name: /^Reports/ }).check();
  await sync2.getByRole('button', { name: 'Synchronise now' }).click();
  await agree(p2);
  await expect(p2.getByText(/Synchronisation finished/)).toBeVisible();
  await p2.goto('#/reports');
  await p2.getByRole('link', { name: title }).click();
  await p2.getByRole('button', { name: 'Reproduce report' }).click();
  await expect(p2.getByText(/Reproduction: Identical outputs/)).toBeVisible();

  // Deleting the account from the second device keeps its local data and switches it to LOCAL ONLY.
  await p2.goto('#/settings/storage');
  await settle(p2);
  await p2.getByRole('button', { name: 'Delete account…' }).click();
  const confirm = p2.getByRole('dialog', { name: 'Delete cloud account' });
  await confirm.getByLabel('Confirm with your password').fill(PASSWORD);
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(p2.getByText(/Account deleted. Data in this browser is unchanged/)).toBeVisible();
  await expect(p2.getByRole('radio', { name: /LOCAL ONLY/ })).toBeChecked();
  await p2.goto('#/reports');
  await expect(p2.getByRole('link', { name: title })).toBeVisible();
  await ctx.close();

  // The first device learns the session is gone; its data is untouched.
  await page.goto('#/settings/storage');
  await settle(page);
  await expect(panel(page, 'Storage mode')).toContainText(/Not signed in/);
  await page.goto('#/reports');
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a server on another site: the session stays in page memory only and a reload signs out', async ({ page, browserName, errors }) => {
  test.setTimeout(120_000);
  // localhost and 127.0.0.1 are different sites, so the server's SameSite cookie is not sent from this page.
  await connect(page, `e2e-x-${browserName}-${Date.now()}@example.test`, true, 'http://localhost:8788');
  await expect(page.getByText(/Session kept in this page’s memory only/)).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /token/i.test(localStorage.getItem(k) ?? '')))).toEqual([]);
  await page.reload();
  await settle(page);
  await expect(page.getByText(/Signed out after the page was reloaded/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('the app served by the APEX server itself: strict Content-Security-Policy, no violations, cookie session on one origin', async ({ page, browserName, errors }) => {
  test.setTimeout(150_000);
  const origin = 'http://127.0.0.1:8789';
  // Violations are recorded from the browser's own event (console wording differs by engine).
  await page.addInitScript(() => { (window as unknown as { csp: string[] }).csp = []; document.addEventListener('securitypolicyviolation', e => (window as unknown as { csp: string[] }).csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  const violations = async () => page.evaluate(() => (window as unknown as { csp: string[] }).csp);
  const first = await page.goto(`${origin}/#/`);
  expect(first?.headers()['content-security-policy']).toContain("script-src 'self'");
  // Hash routes are the same document: no new response, but every page must render under the policy.
  for (const r of ['/#/settings/storage', '/#/validation/models', '/#/tools/strategy?c=f1', '/#/wec/timing']) {
    await page.goto(origin + r);
    await settle(page);
    expect(await violations(), r).toEqual([]);
  }
  await page.goto(`${origin}/#/tools/strategy?c=f1`);
  await page.getByLabel(/^Base pace/).fill('90');
  await page.getByLabel(/^Pit loss/).fill('20');
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await page.goto(`${origin}/#/settings/storage`);
  await settle(page);
  await page.getByRole('radio', { name: /LOCAL \+ CLOUD SYNC/ }).check();
  await page.getByLabel('Server address').fill(origin);
  await page.getByRole('button', { name: 'Save address' }).click();
  await page.getByLabel('Email').fill(`e2e-o-${browserName}-${Date.now()}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Session held in an HttpOnly cookie/)).toBeVisible();
  expect(errors).toEqual([]);
});
