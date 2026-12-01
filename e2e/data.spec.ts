// CSV import, report creation and reproduction, backup and restore, report localization (offline, synthetic file).
import { readFileSync } from 'node:fs';
import { expect, idbGet, importCsv, test } from './fixtures.ts';

test.describe.configure({ mode: 'serial' });

test('CSV import, report, reproduction, backup, delete and restore', async ({ page, errors }) => {
  test.setTimeout(150_000);
  await importCsv(page);
  await page.goto('#/wec/timing');
  await expect(page.getByText(/Driver management/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Create report' }).click();
  await expect(page).toHaveURL(/#\/reports\//);
  await page.getByRole('button', { name: 'Reproduce report' }).click();
  await expect(page.getByText(/Reproduction: Identical outputs/)).toBeVisible();
  const reportUrl = page.url();

  await page.goto('#/storage');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Complete backup' }).click()]);
  const file = await download.path();
  // Format v3: one JSON object per line, headed by the format line and closed by the checksum line.
  const lines = readFileSync(file!, 'utf8').trimEnd().split('\n').map(l => JSON.parse(l) as { t?: string; format?: string; formatVersion?: number; encoding?: string });
  expect([lines[0].format, lines[0].formatVersion]).toEqual(['apex-engineering-backup', 3]);
  expect(lines.filter(l => l.t === 'report').length).toBe(1);
  expect(lines.some(l => l.t === 'dataset' && l.encoding === 'base64')).toBe(true);
  expect(lines.at(-1)!.t).toBe('end');

  // Delete the report through its dialog, then restore it from the backup.
  await page.goto(reportUrl);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page).toHaveURL(/#\/reports$/);
  await page.goto('#/storage');
  await page.locator('input[type=file][accept*=json]').setInputFiles(file!);
  await expect(page.getByText(/checksum verified/)).toBeVisible();
  await page.getByRole('button', { name: 'Restore selected' }).click();
  await expect(page.getByText(/Restored: /)).toBeVisible();
  await page.goto(reportUrl);
  await page.getByRole('button', { name: 'Reproduce report' }).click();
  await expect(page.getByText(/Reproduction: Identical outputs/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a report reads in the selected language without changing its numbers', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await importCsv(page);
  await page.goto('#/wec/timing');
  await page.getByRole('button', { name: 'Create report' }).click();
  await expect(page).toHaveURL(/#\/reports\//);
  const key = `report:${page.url().split('#/reports/')[1]}`;
  const r = (await idbGet(page, key)) as { textLocale: string; outputs: unknown };
  const stored = { locale: r.textLocale, outputs: JSON.stringify(r.outputs) };
  expect(stored.locale).toBe('en');
  await expect(page.getByRole('heading', { name: 'Stints', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '한국어로 전환' }).click();
  await expect(page.getByRole('heading', { name: '스틴트', exact: true })).toBeVisible();
  expect(JSON.stringify(((await idbGet(page, key)) as { outputs: unknown }).outputs)).toBe(stored.outputs);
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.getByRole('heading', { name: 'Stints', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a damaged backup is refused and nothing is restored', async ({ page, errors }) => {
  await page.goto('#/storage');
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"apex-engineering-backup","formatVersion":1,"checksum":"x","contents":{"datasets":[],"reports":[],"configs":[]}}') });
  await expect(page.getByText(/Checksum mismatch/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore selected' })).toHaveCount(0);
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'notjson.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
  await expect(page.getByText('The file is not valid JSON.')).toBeVisible();
  expect(errors).toEqual([]);
});
