// Keyboard navigation, popovers and dialogs, theme switching, charts, and storage errors (offline).
import { expect, settle, test } from './fixtures.ts';

test('sidebar navigation by click and arrow keys', async ({ page, errors }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('#/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Storage & Backup' }).click();
  await expect(page).toHaveURL(/#\/settings\/storage$/);
  await expect(page.locator('main h1')).toHaveText('Storage & Backup');
  const links = nav.getByRole('link');
  await links.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(links.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(links.last()).toBeFocused();
  expect(errors).toEqual([]);
});

test('glossary popover opens on focus, closes with Escape and its close button', async ({ page, errors }) => {
  await page.goto('#/tools/strategy?c=wec&season=2026&round=1');
  await settle(page);
  const term = page.locator('button.term').first();
  await term.focus();
  const pop = page.locator('[role=status] > span.fixed');
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await term.click();
  await expect(pop).toBeVisible();
  await pop.getByRole('button', { name: /^Close explanation/ }).click();
  await expect(pop).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('theme switch applies and persists after reload', async ({ page, errors }) => {
  await page.goto('#/settings');
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click();
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(after).not.toBe(before);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(after);
  expect(errors).toEqual([]);
});

test('F1 strategy from manual parameters: scenarios, chart and sensitivity render', async ({ page, errors }) => {
  await page.goto('#/tools/strategy?c=f1');
  await settle(page);
  await page.getByLabel(/^Base pace/).fill('90');
  await page.getByLabel(/^Pit loss/).fill('20');
  await expect(page.getByText('FASTEST AMONG ENTERED SCENARIOS')).toBeVisible();
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /Sensitivity analysis/i })).toBeVisible();
  // Charts carry a description for assistive technology (Recharts title/desc or aria-label).
  const unnamed = await page.locator('.recharts-surface').evaluateAll(svgs => svgs.filter(s => !s.getAttribute('aria-label') && !s.querySelector('title')?.textContent?.trim()).length);
  expect(unnamed).toBe(0);
  expect(errors).toEqual([]);
});

test('WEC strategy calculation matches the model (synthetic inputs: 33 laps)', async ({ page, errors }) => {
  // The event data arrives after the inputs are typed (as on a slow machine): typed values must be kept.
  await page.route('**/data/wec/**', async r => { await new Promise(res => setTimeout(res, 2500)); await r.continue(); });
  await page.goto('#/tools/strategy?c=wec&season=2026&round=1');
  await settle(page);
  for (const [label, v] of [[/^Duration/, '1'], [/^Max/, '30'], [/^Stop \(/, '60'], [/^Driver change/, '10'], [/^Tyre change/, '15']] as const) await page.getByLabel(label).first().fill(v);
  await page.getByLabel('Driver 1 lap time').fill('100');
  await page.getByLabel('Driver 2 lap time').fill('110');
  await page.getByLabel('Driver 3 lap time').fill('120');
  await page.getByLabel('Rotation A').fill('1,2');
  await page.getByLabel('Stint laps A').fill('15');
  await page.getByLabel('Tyre change interval A').fill('2');
  const rowA = page.locator('tbody tr').filter({ has: page.getByLabel('Rotation A') });
  await expect(rowA).toContainText('33');
  await page.waitForResponse(/data\/wec\/2026\.json/).catch(() => undefined);
  await page.waitForTimeout(500);
  await expect(page.getByLabel(/^Duration/).first()).toHaveValue('1');
  await expect(rowA).toContainText('33');
  expect(errors).toEqual([]);
});

test('a refused storage write is reported and the app keeps working', async ({ page, errors }) => {
  // Configurations live in IndexedDB since 0.8: the browser refuses to store them (quota).
  await page.addInitScript(() => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v: unknown, k?: IDBValidKey) { if (String(k).startsWith('config:')) throw new DOMException('quota', 'QuotaExceededError'); return orig.call(this, v, k); };
  });
  page.on('dialog', d => d.accept('E2E config'));
  await page.goto('#/tools/strategy?c=wec&season=2026&round=1');
  await settle(page);
  await page.getByRole('button', { name: 'Save configuration' }).click();
  await expect(page.getByText('Browser storage refused the configuration.')).toBeVisible();
  await expect(page.locator('main h1')).toBeVisible();
  expect(errors).toEqual([]);
});

test('WEC strategy: with nothing typed, the selected event’s duration fills the field', async ({ page, errors }) => {
  await page.goto('#/tools/strategy?c=wec&season=2026&round=1');
  await settle(page);
  await expect(page.getByLabel(/^Duration/).first()).toHaveValue('6');
  expect(errors).toEqual([]);
});
