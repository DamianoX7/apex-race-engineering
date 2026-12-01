// IndexedDB storage of reports and configurations (APEX 0.8), SYNTHETIC records only: the move of 0.7 data out of
// localStorage, and a report collection far above the old Safari limit (~500) created, listed and deleted.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeBackup } from '../src/data/backup.ts';
import { expect, idbGet, settle, test } from './fixtures.ts';

const report = (i: number) => ({ id: `e2e${i}`, type: 'stints', title: `Synthetic report ${i}`, championship: 'wec', season: 2025, event: 'Synthetic', circuit: 'Test', session: 'Race',
  createdAt: new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString(), updatedAt: '2026-11-01T00:00:00.000Z', sources: [], link: '#/wec/timing', params: { car: '7' },
  findings: [{ text: 'x'.repeat(4000), kind: 'calculated' }], tables: [], charts: [], notes: '', schema: 2, appVersion: '0.7.0', methods: [{ id: 'wec-stints', version: '1.0.0' }] });
const config = { id: 'cfg1', name: 'Synthetic configuration', type: 'wec-timing', championship: 'wec', version: 2, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', params: { car: '7' }, extra: null, dataset: null, history: [] };

test('0.7 data in localStorage moves to IndexedDB at the first 0.8 start, unchanged, and localStorage is freed', async ({ page, errors }) => {
  const legacy = [report(1), report(2)];
  await page.addInitScript(([r, c]) => {
    if (sessionStorage.getItem('seeded')) return; // once, as a 0.7 browser would have left it
    localStorage.setItem('apex.reports', JSON.stringify(r)); localStorage.setItem('apex.configs', JSON.stringify(c)); localStorage.setItem('apex.schema', '2');
    sessionStorage.setItem('seeded', '1');
  }, [legacy, [config]] as const);
  await page.goto('#/reports');
  await settle(page);
  await expect(page.getByText('Synthetic report 2')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('apex.schema'), localStorage.getItem('apex.reports'), localStorage.getItem('apex.configs')])).toEqual(['3', null, null]);
  expect(await idbGet(page, 'report:e2e1')).toEqual(legacy[0]);
  expect(await idbGet(page, 'config:cfg1')).toEqual(config);
  await page.reload();
  await expect(page.getByText('Synthetic report 1')).toBeVisible();
  await page.goto('#/settings/storage');
  await expect(page.getByText(/schema 2 → 3|from schema 2 to 3|Migrated/i).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('1,500 reports (about 3 times what Safari’s localStorage held) are created by a restore, listed after a reload and deleted', async ({ page, errors }) => {
  test.setTimeout(240_000);
  const many = Array.from({ length: 1500 }, (_, i) => report(i));
  const file = join(tmpdir(), `apex-e2e-1500-${process.pid}.json`);
  writeFileSync(file, JSON.stringify(await makeBackup({ datasets: [], reports: many as never, configs: [] }, 'complete')));
  await page.goto('#/settings/storage');
  await settle(page);
  await page.locator('input[type=file][accept*=json]').setInputFiles(file);
  await expect(page.getByText(/checksum verified/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Restore selected' }).click();
  await expect(page.getByText(/Restored: 1500 added/)).toBeVisible({ timeout: 120_000 });
  await page.reload();
  await expect(page.getByText('1500 · 0', { exact: true })).toBeVisible({ timeout: 60_000 });
  expect(await idbGet(page, 'report:e2e1499')).toMatchObject({ title: 'Synthetic report 1499' });
  await page.goto('#/reports');
  await expect(page.getByText('Synthetic report 1499', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.goto('#/settings/storage');
  await page.getByRole('button', { name: 'Delete all reports…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('0 · 0', { exact: true })).toBeVisible({ timeout: 60_000 });
  // The deletion is one IndexedDB transaction; wait for it to commit before reloading.
  await expect.poll(() => idbGet(page, 'report:e2e1499'), { timeout: 30_000 }).toBeNull();
  await page.reload();
  await expect(page.getByText('0 · 0', { exact: true })).toBeVisible({ timeout: 60_000 });
  expect(await idbGet(page, 'report:e2e1')).toBeNull();
  expect(errors).toEqual([]);
});
