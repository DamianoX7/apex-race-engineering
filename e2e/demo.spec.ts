// The demonstrations of docs/REPRODUCING.md that run offline: the WEC demonstration on the SYNTHETIC timing file
// (section 3) and the F1 strategy with illustrative inputs (section 2.4). The F1 real-data demonstration is checked in
// live.spec.ts. When a value here changes, docs/REPRODUCING.md changes with it.
import type { Page } from '@playwright/test';
import { expect, importCsv, settle, test } from './fixtures.ts';

const row = (page: Page, table: string, name: RegExp) => page.getByRole('table', { name: table }).getByRole('row', { name });

test('WEC demonstration (section 3): synthetic file, stints, distribution, pit stops, caution and report', async ({ page, errors }) => {
  await importCsv(page);
  await expect(page.getByText('synthetic-timing.csv: VALID. 0 error(s), 0 warning(s)')).toBeVisible();
  await expect(page.getByText('e3f535b5d0b0 · 304 rows')).toBeVisible();
  // 3.2 Stints and drivers
  for (const t of ['56', '1:36:29.551', '53.5 %', '1:39.664', '1:40.350', '0.285 s']) await expect(row(page, 'Drivers', /A\. ALPHA/)).toContainText(t);
  for (const t of ['49', '1:23:58.472', '46.5 %', '1:39.379', '1:40.355', '0.324 s']) await expect(row(page, 'Drivers', /B\. BRAVO/)).toContainText(t);
  await expect(page.getByRole('table', { name: 'Stints' }).getByRole('row')).toHaveCount(5);
  await expect(page.getByRole('table', { name: 'Stints' })).toContainText('46:57.211');
  // 3.3 Lap-time distribution
  const spread = page.getByRole('table', { name: 'Lap-time spread by stint' });
  for (const t of ['1:39.828', '1:40.357', '1:40.605', '1:40.111', '1:40.314', '1:40.671', '1:39.845', '1:40.383', '1:40.693', '1:39.890', '1:40.243', '1:40.548']) await expect(spread).toContainText(t);
  await expect(row(page, 'Driver consistency', /A\. ALPHA/)).toContainText('0.168 s');
  await expect(row(page, 'Driver consistency', /B\. BRAVO/)).toContainText('45 (+1 outliers)');
  // 3.4 Pit stops
  for (const t of ['1:03.823', '1:00.270', '1:04.263']) await expect(page.getByRole('table', { name: 'Pit stops' })).toContainText(t);
  for (const t of ['62.6 s', '61.5 s', '62.2 s']) await expect(page.getByRole('table', { name: 'Time lost per pit stop' })).toContainText(t);
  // 3.5 Caution analysis
  for (const t of ['95 · 1:40.351', '4 · 2:05.609', '0 / 3', '62.2 s · —']) await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  // 3.6 Report
  await page.getByRole('button', { name: 'Create report' }).click();
  await expect(page.getByText('Stint analysis · #901 TEST TEAM A')).toBeVisible();
  await expect(page.getByText('REPRODUCIBLE', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('VALIDATED USER DATA').first()).toBeVisible();
  await expect(page.getByText(/synthetic-timing\.csv · e3f535b5d0b0/).first()).toBeVisible();
  for (const m of [/WEC timing parser and validation\s+1\.1\.0\s+DATA NOT AVAILABLE/, /WEC stint segmentation\s+1\.0\.0\s+VALIDATED WITH LIMITATIONS/]) await expect(page.getByRole('row', { name: m })).toBeVisible();
  expect(errors).toEqual([]);
});

test('F1 strategy demonstration (section 2.4): illustrative inputs give the documented totals and sensitivity', async ({ page, errors }) => {
  await page.goto('#/tools/strategy?c=f1');
  await settle(page);
  for (const [label, v] of [[/^Base pace/, '81'], [/^Pit loss/, '22'], [/^Fuel gain/, '0.05'], [/^Stationary time/, '2.4'], ['SOFT offset', '0'], ['SOFT deg', '0.06'], ['MEDIUM offset', '0.3'], ['MEDIUM deg', '0.04'], ['HARD offset', '0.6'], ['HARD deg', '0.025']] as const) await page.getByLabel(label).fill(v);
  await expect(page.getByRole('row', { name: /A · one stop\s+1\s+26 · 31/ })).toContainText('1:16:52.625');
  await expect(page.getByRole('row', { name: /A · one stop\s+1\s+26 · 31/ })).toContainText('24.4');
  for (const t of ['1:17:04.510', '+11.885', '48.8']) await expect(page.getByRole('row', { name: /B · two stops\s+2\s+17 · 20 · 20/ })).toContainText(t);
  const sens = page.getByRole('table', { name: 'Sensitivity analysis' });
  await expect(sens.getByRole('row', { name: /Degradation\s+−25 %/ })).toContainText('−6.156');
  await expect(sens.getByRole('row', { name: /Degradation\s+−25 %/ })).toContainText('−5.127');
  await expect(sens.getByRole('row', { name: /Traffic after stops/ })).toContainText('+1.500');
  await expect(sens.getByRole('row', { name: /Traffic after stops/ })).toContainText('+3.000');
  await expect(sens.getByText('unchanged')).toHaveCount(5);
  expect(errors).toEqual([]);
});
