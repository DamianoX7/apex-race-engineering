// Chart values without a pointer (APEX 0.9): each chart is a named figure with a summary for screen readers and a
// data table built from the same rows. Offline: the synthetic WEC timing file and the manual strategy inputs.
import { expect, importCsv, settle, test } from './fixtures.ts';

test('WEC lap chart: named figure, summary, and a data table with one row per plotted lap', async ({ page, errors }) => {
  await importCsv(page);
  const fig = page.getByRole('figure', { name: /^Lap time by lap for car .+, by driver$/ });
  await expect(fig).toBeVisible();
  const summary = await fig.evaluate(f => document.getElementById(f.getAttribute('aria-describedby')!)?.textContent ?? '');
  expect(summary).toMatch(/^\d+ data points\. /);
  expect(summary).toContain('Lap time (min:s) · measured:');
  expect(summary).toContain('Clean lap · derived: ');
  const points = await fig.locator('.recharts-scatter-symbol').count();
  expect(points).toBeGreaterThan(10);
  // Keyboard only: focus the button and press Enter.
  const button = fig.getByRole('button', { name: `Data table (${points} rows)` });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(fig.getByRole('button', { name: 'Hide data table' })).toHaveAttribute('aria-expanded', 'true');
  const table = fig.getByRole('table');
  await expect(table.locator('caption')).toContainText('Lap time by lap for car');
  await expect(table.locator('thead th')).toHaveText(['Lap', 'Driver', 'Lap time (min:s) · measured', 'Clean lap · derived']);
  await expect(table.locator('tbody tr')).toHaveCount(points);
  expect(await table.locator('thead th[scope=col]').count()).toBe(4);
  // The first row is the first lap, its time in the chart's format.
  await expect(table.locator('tbody tr').first().locator('td').nth(0)).toHaveText('1');
  await expect(table.locator('tbody tr').first().locator('td').nth(2)).toHaveText(/^\d+:\d{2}\.\d{3}$/);
  expect(errors).toEqual([]);
});

test('simulated values are labelled simulated in the strategy chart table; Korean labels', async ({ page, errors }) => {
  await page.goto('#/tools/strategy?c=f1');
  await settle(page);
  await page.getByLabel(/^Base pace/).fill('90');
  await page.getByLabel(/^Pit loss/).fill('20');
  const fig = page.getByRole('figure', { name: 'Cumulative gap to the best scenario by lap' });
  await expect(fig).toBeVisible();
  await fig.getByRole('button', { name: /^Data table \(\d+ rows\)$/ }).click();
  await expect(fig.locator('thead th').nth(1)).toContainText('(s) · simulated');
  await page.evaluate(() => localStorage.setItem('apex.lang', '"ko"'));
  await page.reload();
  await settle(page);
  await page.getByLabel(/^기본 페이스/).fill('90');
  await page.getByLabel(/^피트 손실/).fill('20');
  const ko = page.getByRole('figure', { name: '랩별 최선 시나리오 대비 누적 차이' });
  await ko.getByRole('button', { name: /^데이터 표\(\d+행\)$/ }).click();
  await expect(ko.locator('thead th').nth(1)).toContainText('(s) · 시뮬레이션');
  expect(errors).toEqual([]);
});
