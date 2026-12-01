// Colour contrast of APEX's theme tokens (APEX 0.8; boundaries and states added in 0.9): WCAG 2.2 contrast ratios
// (relative luminance, (L1 + 0.05) / (L2 + 0.05)) computed from the hex values in src/styles/index.css and the chart
// palette in src/app/theme.ts, in the dark and light themes. A measurement of the tokens, not of rendered pages
// (opacity, images and anti-aliasing are not covered; e2e/contrast.spec.ts measures rendered form fields).
// Usage: npm run a11y:contrast   (exit code 1 if a check WCAG requires falls short)
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
// Chart series colours, read from src/app/theme.ts (importing it would need a browser).
const themeSrc = readFileSync(new URL('../src/app/theme.ts', import.meta.url), 'utf8');
const hexes = (name: string) => [...(themeSrc.match(new RegExp(`${name} = \\[([^\\]]+)\\]`))?.[1] ?? '').matchAll(/#[0-9A-Fa-f]{6}/g)].map(m => m[0]);
export const SERIES = { dark: hexes('DARK_SERIES'), light: hexes('LIGHT_SERIES') };
const block = (start: string) => { const i = css.indexOf(start); return css.slice(i, css.indexOf('}', i)); };
const tokens = (b: string) => Object.fromEntries([...b.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)].map(m => [m[1], m[2]]));
const lum = (hex: string) => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const THEMES: Record<'dark' | 'light', Record<string, string>> = { dark: tokens(block('@theme')), light: { ...tokens(block('@theme')), ...tokens(block('[data-theme="light"]')) } };
const BACKS = ['bg', 'bg-2', 'panel', 'panel-2'];

/** One measured pair. `required` is the WCAG 2.2 minimum when the criterion applies, null when it does not. */
export type Check = { theme: string; what: string; fg: string; bg: string; ratio: number; required: number | null; why: string };

export function measure(): Check[] {
  const out: Check[] = [];
  for (const [theme, t] of Object.entries(THEMES)) {
    for (const fg of ['text', 'muted', 'lime', 'cyan', 'orange', 'red']) for (const bg of BACKS)
      out.push({ theme, what: `text ${fg}`, fg: t[fg], bg, ratio: ratio(t[fg], t[bg]), required: 4.5, why: '1.4.3 text (normal size)' });
    for (const bg of BACKS) {
      out.push({ theme, what: 'form field border (control)', fg: t.control, bg, ratio: ratio(t.control, t[bg]), required: 3, why: '1.4.11: the border is the only boundary of an input, select or text area' });
      out.push({ theme, what: 'focus outline (cyan)', fg: t.cyan, bg, ratio: ratio(t.cyan, t[bg]), required: 3, why: '1.4.11 and 2.4.13-style visible focus' });
      out.push({ theme, what: 'panel and table border (line)', fg: t.line, bg, ratio: ratio(t.line, t[bg]), required: null, why: 'decorative separator; content is identified by headings and text (1.4.11 does not apply)' });
    }
    // Selected states: the current page in the sidebar and the selected tab are marked with a lime bar (and aria-current / aria-selected).
    for (const bg of ['bg-2', 'panel']) out.push({ theme, what: 'selected marker (lime)', fg: t.lime, bg, ratio: ratio(t.lime, t[bg]), required: 3, why: '1.4.11: the state is shown by the bar' });
    // Chart series (lines, points, legend chips and coloured labels) on the panels charts are drawn on (1.0).
    for (const fg of SERIES[theme as 'dark' | 'light']) for (const bg of ['panel', 'panel-2'])
      out.push({ theme, what: `chart series ${fg}`, fg, bg, ratio: ratio(fg, t[bg]), required: 3, why: '1.4.11: graphical objects needed to read a chart (values are also in its data table)' });
  }
  return out;
}

if (import.meta.main) {
  const checks = measure();
  let fails = 0;
  for (const theme of Object.keys(THEMES)) {
    console.log(`\n${theme} theme`);
    console.log(['check', ...BACKS].join(' | '));
    for (const what of [...new Set(checks.filter(c => c.theme === theme).map(c => c.what))]) {
      const row = checks.filter(c => c.theme === theme && c.what === what);
      const cells = BACKS.map(bg => {
        const c = row.find(r => r.bg === bg);
        if (!c) return '—';
        if (c.required !== null && c.ratio < c.required) fails++;
        return `${c.ratio.toFixed(2)}${c.required === null ? '' : c.ratio < c.required ? ' ✗' : ''}`;
      });
      console.log([`${what}${row[0].required === null ? ' (not required)' : ` (≥ ${row[0].required})`}`, ...cells].join(' | '));
    }
  }
  console.log(`\n${fails} required checks below their minimum (✗).`);
  if (fails) process.exitCode = 1;
}
