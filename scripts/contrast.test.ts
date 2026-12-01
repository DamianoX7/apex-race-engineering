// Theme contrast (APEX 0.9): every check WCAG 2.2 requires meets its minimum in both themes, from the token values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measure, ratio, SERIES, THEMES } from './contrast.ts';

test('the ratio formula gives the WCAG reference values', () => {
  assert.equal(ratio('#000000', '#FFFFFF').toFixed(2), '21.00');
  assert.equal(ratio('#767676', '#FFFFFF').toFixed(2), '4.54');
  assert.equal(ratio('#123456', '#123456'), 1);
});

test('required checks meet their minimum in both themes; decorative borders are marked as not required', () => {
  const checks = measure();
  const short = checks.filter(c => c.required !== null && c.ratio < c.required).map(c => `${c.theme} ${c.what} on ${c.bg}: ${c.ratio.toFixed(2)}`);
  assert.deepEqual(short, []);
  const fields = checks.filter(c => c.what.startsWith('form field border'));
  assert.equal(fields.length, 8, 'four backgrounds in each theme');
  assert.ok(fields.every(c => c.ratio >= 3));
  assert.ok(checks.filter(c => c.what.startsWith('panel and table border')).every(c => c.required === null));
});

test('chart series colours are read from theme.ts and reach 3:1 on the chart panels in both themes (1.0)', () => {
  assert.equal(SERIES.dark.length, 8);
  assert.equal(SERIES.light.length, 8);
  const series = measure().filter(c => c.what.startsWith('chart series'));
  assert.equal(series.length, 32, '8 colours × 2 panels × 2 themes');
  assert.ok(series.every(c => c.ratio >= 3), series.filter(c => c.ratio < 3).map(c => `${c.theme} ${c.fg} on ${c.bg}`).join(', '));
});

test('tyre compound colours, as the light theme draws them, reach 4.5:1 on its backgrounds (1.0: HARD was 1.2:1)', () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const pairs = (block: string) => Object.fromEntries([...block.matchAll(/'?([A-Z#0-9]+)'?: '(#[0-9A-Fa-f]{6})'/g)].map(m => [m[1], m[2].toUpperCase()]));
  const compounds = pairs(src('../src/data/f1/openf1.ts').match(/COMPOUND_COLOUR[^{]*\{([^}]+)\}/)![1]);
  const extra = pairs(src('../src/app/theme.ts').match(/LIGHT_EXTRA[^{]*\{([^}]+)\}/)![1]);
  const toLight = (c: string) => SERIES.light[SERIES.dark.indexOf(c)] ?? extra[c] ?? c;
  assert.deepEqual(Object.keys(compounds).sort(), ['HARD', 'INTERMEDIATE', 'MEDIUM', 'SOFT', 'WET']);
  for (const [name, hex] of Object.entries(compounds)) for (const bg of ['bg', 'bg-2', 'panel', 'panel-2']) {
    const r = ratio(toLight(hex), THEMES.light[bg]);
    assert.ok(r >= 4.5, `${name} ${toLight(hex)} on light ${bg} ${THEMES.light[bg]}: ${r.toFixed(2)}:1`);
  }
});
