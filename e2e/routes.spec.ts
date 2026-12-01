// Every route loads without uncaught errors or horizontal overflow, with the public APIs blocked (offline): F1
// pages must show their failure states, never crash. Layout is checked at 390, 768, 1280 and 1920 px.
import { expect, overflow, settle, test } from './fixtures.ts';

const ROUTES = [
  '#/', '#/f1', '#/f1?tab=drivers&season=2026', '#/f1/session/11408', '#/wec', '#/wec?tab=entries&class=Hypercar', '#/wec/timing',
  '#/tools/telemetry?c=f1&season=2026&s=11408', '#/tools/laps?c=f1&season=2026&s=11412', '#/tools/track?c=f1&season=2026&s=11408',
  '#/tools/corners?c=f1&season=2026&s=11408', '#/tools/corners?c=wec', '#/tools/tyres?c=f1&season=2026&s=11412', '#/tools/driver-style?c=f1&season=2026&s=11408',
  '#/tools/strategy?c=f1', '#/tools/strategy?c=wec&season=2026&round=1', '#/tools/index?c=f1&season=2026&s=11408', '#/tools/index?c=wec',
  '#/analysis/history', '#/analysis/history?tab=wec', '#/analysis/history?tab=coverage', '#/analysis/history?tab=events',
  '#/validation', '#/configs', '#/compare', '#/documentation/models', '#/models', '#/reports', '#/library/archive?c=wec&season=2025&round=4',
  '#/library/circuits?c=wec', '#/settings', '#/storage', '#/about', '#/does-not-exist',
  '#/settings/storage', '#/settings/sync', '#/validation/models', '#/validation/models?tab=history', '#/validation/models?tab=coverage',
  '#/validation/models?tab=sources', '#/validation/models?m=wec-strategy', '#/f1/session/11412?tab=pits',
  '#/validation/models?tab=real', '#/validation/models?m=tyre-degradation', '#/validation/models?m=openwec-adapter',
];

test('all routes render without uncaught errors or overflow at 1280 px', async ({ page, errors }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const problems: string[] = [];
  for (const r of ROUTES) {
    await page.goto(r);
    await settle(page);
    await expect(page.locator('main')).not.toBeEmpty();
    const o = await overflow(page);
    if (o > 0) problems.push(`${r}: ${o}px horizontal overflow`);
  }
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

const LAYOUT = ['#/', '#/wec', '#/wec/timing', '#/tools/strategy?c=wec&season=2026&round=1', '#/tools/strategy?c=f1', '#/tools/corners?c=f1&season=2026&s=11408',
  '#/tools/index?c=f1&season=2026&s=11408', '#/analysis/history?tab=coverage', '#/storage', '#/settings', '#/reports', '#/documentation/models',
  '#/settings/storage', '#/settings/sync', '#/validation/models', '#/validation/models?tab=coverage'];

for (const width of [390, 768, 1280, 1920]) {
  test(`no horizontal overflow and a working navigation at ${width} px`, async ({ page, errors }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    const problems: string[] = [];
    for (const r of LAYOUT) {
      await page.goto(r);
      await settle(page);
      const o = await overflow(page);
      if (o > 0) problems.push(`${r}: ${o}px`);
    }
    expect(problems).toEqual([]);
    // Navigation: the sidebar from 1024 px, the drawer below.
    if (width >= 1024) await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    else {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Close navigation' })).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}

test('interactive controls have accessible names', async ({ page, errors }) => {
  test.setTimeout(120_000);
  const missing: string[] = [];
  for (const r of ['#/', '#/storage', '#/tools/strategy?c=wec&season=2026&round=1', '#/tools/strategy?c=f1', '#/settings', '#/wec/timing', '#/analysis/history?tab=wec',
    '#/settings/storage', '#/settings/sync', '#/validation/models', '#/validation/models?tab=history', '#/validation/models?tab=coverage']) {
    await page.goto(r);
    await settle(page);
    missing.push(...(await page.evaluate(r => [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=hidden]), select, textarea')]
      .filter(el => el.offsetParent !== null || el.getClientRects().length)
      .filter(el => {
        const label = el.getAttribute('aria-label') || el.getAttribute('title') || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent || el.getAttribute('placeholder') || '';
        return !label.trim() && !el.closest('[aria-hidden=true]');
      })
      .map(el => `${r}: <${el.tagName.toLowerCase()} class="${el.className.toString().slice(0, 40)}">`), r)));
  }
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});

test('data tables have captions and column headers with scope', async ({ page, errors }) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  for (const r of ['#/validation/models', '#/validation/models?tab=coverage', '#/settings/sync', '#/analysis/history?tab=coverage', '#/documentation/models']) {
    await page.goto(r);
    await settle(page);
    problems.push(...(await page.evaluate(r => [...document.querySelectorAll('table')].flatMap((t, i) => [
      ...(!t.querySelector('caption')?.textContent?.trim() && !t.getAttribute('aria-label') ? [`${r}: table ${i} has no caption`] : []),
      ...[...t.querySelectorAll('thead th')].filter(th => th.getAttribute('scope') !== 'col').map(() => `${r}: table ${i} header without scope`),
    ]), r)));
  }
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

// 0.9: WEC Timing has its own sidebar entry (tester finding M1); it opens without OpenWEC, a file or an API key.
for (const width of [1280, 390]) {
  test(`WEC Timing opens from the ${width >= 1024 ? 'sidebar' : 'drawer'}, by URL and after a reload`, async ({ page, errors }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('#/f1');
    await settle(page);
    if (width < 1024) await page.getByRole('button', { name: 'Open navigation' }).click();
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('link', { name: 'WEC Timing' }).click();
    await expect(page).toHaveURL(/#\/wec\/timing$/);
    await expect(page.locator('main h1')).toHaveText('WEC timing analysis');
    if (width < 1024) await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(nav.getByRole('link', { name: 'WEC Timing' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'WEC', exact: true })).not.toHaveAttribute('aria-current', 'page');
    if (width < 1024) await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.locator('main h1')).toHaveText('WEC timing analysis');
    await expect(page).toHaveTitle('WEC Timing · APEX Engineering');
    await expect(page.getByRole('banner')).toContainText('FIA WEC');
    // F1 navigation is unchanged.
    if (width < 1024) await page.getByRole('button', { name: 'Open navigation' }).click();
    await nav.getByRole('link', { name: 'Formula 1' }).click();
    await expect(page).toHaveURL(/#\/f1$/);
    await expect(page.getByRole('banner')).toContainText('FORMULA 1');
    expect(errors).toEqual([]);
  });
}
