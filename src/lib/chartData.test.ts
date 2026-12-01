// Chart data tables and summaries (APEX 0.9): built from the rows a chart draws; ranges, missing values and sampling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cell, sampleRows, summarise, type ChartColumn } from './chartData.ts';

const cols: ChartColumn[] = [{ key: 'lap', label: 'Lap' }, { key: 'driver', label: 'Driver' }, { key: 'time', label: 'Lap time', kind: 'measured', format: v => `${v.toFixed(1)} s` }];
const rows = [{ lap: 1, driver: 'A', time: 101.25 }, { lap: 2, driver: 'B', time: null }, { lap: 3, driver: 'A', time: 99.5 }, { lap: 4, driver: 'B', time: NaN }];

test('summaries give the range of numbers over all rows and count what is not available', () => {
  const [lap, driver, time] = summarise(cols, rows);
  assert.deepEqual(lap, { column: cols[0], type: 'number', min: '1', max: '4', missing: 0 });
  assert.deepEqual(driver, { column: cols[1], type: 'text', values: ['A', 'B'], more: 0, missing: 0 });
  assert.deepEqual(time, { column: cols[2], type: 'number', min: '99.5 s', max: '101.3 s', missing: 2 }, 'null and NaN are not available, never zero');
});

test('cells: formatted numbers, text as given, missing as null', () => {
  assert.equal(cell(cols[2], 99.5), '99.5 s');
  assert.equal(cell(cols[0], 0.1 + 0.2), '0.3');
  assert.equal(cell(cols[1], 'A'), 'A');
  assert.equal(cell(cols[2], null), null);
  assert.equal(cell(cols[2], Infinity), null);
});

test('text columns list up to eight values and say how many more', () => {
  const s = summarise([{ key: 'c', label: 'Car' }], Array.from({ length: 11 }, (_, i) => ({ c: `#${i}` })))[0];
  assert.equal(s.type, 'text');
  assert.equal((s as { values: string[] }).values.length, 8);
  assert.equal((s as { more: number }).more, 3);
});

test('long traces: every k-th row plus the last; short ones untouched', () => {
  const long = Array.from({ length: 1001 }, (_, i) => i);
  const { rows: r, step } = sampleRows(long, 300);
  assert.equal(step, 4);
  assert.equal(r[0], 0);
  assert.equal(r[1], 4);
  assert.equal(r.at(-1), 1000, 'the last row is always shown');
  assert.ok(r.length <= 301);
  assert.deepEqual(sampleRows([1, 2, 3], 300), { rows: [1, 2, 3], step: 1 });
});
