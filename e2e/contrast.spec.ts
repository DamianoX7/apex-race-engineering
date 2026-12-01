// Rendered form-field borders against the background behind them (APEX 0.9, WCAG 2.2 1.4.11), in both themes. The
// colours are read from the page (getComputedStyle), not from the tokens; opacity is taken into account.
import { expect, settle, test } from './fixtures.ts';

const measure = () => {
  const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
  const lum = ([r, g, b]: number[]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const behind = (el: Element) => { for (let e = el.parentElement; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || (c[3] ?? 1) > 0.99) return c.slice(0, 3); } return [255, 255, 255]; };
  return [...document.querySelectorAll<HTMLElement>('input.border-line, select.border-line, textarea.border-line')].filter(el => el.getClientRects().length).map(el => {
    const b = rgb(getComputedStyle(el).borderTopColor), bg = behind(el), a = b[3] ?? 1;
    const seen = b.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a)); // a translucent border over its background
    return { field: el.getAttribute('aria-label') ?? el.id ?? el.tagName, ratio: +ratio(seen, bg).toFixed(2) };
  });
};

for (const theme of ['dark', 'light']) {
  test(`form-field borders reach 3:1 against their background (${theme} theme)`, async ({ page, errors }) => {
    await page.addInitScript(t => localStorage.setItem('apex.theme', t), theme);
    const found: { field: string; ratio: number }[] = [];
    for (const r of ['#/tools/strategy?c=f1', '#/tools/strategy?c=wec&season=2026&round=1', '#/settings/storage', '#/tools/tyres?c=f1&season=2026&s=11412']) {
      await page.goto(r);
      await settle(page);
      found.push(...(await page.evaluate(measure)));
    }
    expect(found.length).toBeGreaterThan(10);
    expect(found.filter(f => f.ratio < 3)).toEqual([]);
    // A required field keeps its own (orange) border: the control colour does not cover state colours.
    await page.goto('#/tools/strategy?c=wec&season=2026&round=1');
    await settle(page);
    const required = page.getByLabel('Driver 1 lap time');
    await required.fill('');
    await expect(required).toHaveClass(/border-orange/);
    expect(await required.evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe(await page.locator('input.border-line').first().evaluate(el => getComputedStyle(el).borderTopColor));
    expect(errors).toEqual([]);
  });
}

// 1.0: chart lines are drawn in the light theme's darker series colours (1.3-3.0:1 on white before).
test('chart lines reach 3:1 against the chart panel in the light theme (rendered)', async ({ page, errors }) => {
  await page.addInitScript(() => localStorage.setItem('apex.theme', 'light'));
  await page.goto('#/tools/strategy?c=f1');
  await settle(page);
  await page.getByLabel(/^Base pace/).fill('90');
  await page.getByLabel(/^Pit loss/).fill('20');
  const fig = page.getByRole('figure', { name: 'Cumulative gap to the best scenario by lap' });
  await expect.poll(() => fig.locator('.recharts-line-curve').count()).toBeGreaterThan(1); // the best scenario's line is flat (zero height)
  const found = await fig.evaluate(f => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);
    const lum = ([r, g, b]: number[]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    let el: Element | null = f; let bg = [255, 255, 255];
    for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; const v = (c.match(/[\d.]+/g) ?? []).map(Number); if (v.length === 3 || (v[3] ?? 1) > 0.99) { bg = v.slice(0, 3); break; } }
    return [...f.querySelectorAll('.recharts-line-curve')].map(p => ({ stroke: getComputedStyle(p).stroke, ratio: +ratio(rgb(getComputedStyle(p).stroke), bg).toFixed(2) }));
  });
  expect(found.length).toBeGreaterThan(1);
  expect(found.filter(x => x.ratio < 3)).toEqual([]);
  expect(errors).toEqual([]);
});
