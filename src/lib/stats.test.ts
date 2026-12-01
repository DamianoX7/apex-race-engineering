import test from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, sd, mad, linearFit, outliers, steadiestWindow, histogram } from './stats.ts';

test('central tendency and spread', () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.ok(Math.abs(sd([2, 4, 4, 4, 5, 5, 7, 9])! - 2.138) < 1e-3);
  assert.equal(mad([1, 1, 2, 2, 4, 6, 9]), 1);
});

test('linear fit recovers a known slope', () => {
  const fit = linearFit([1, 2, 3, 4], [90.1, 90.2, 90.3, 90.4])!;
  assert.ok(Math.abs(fit.slope - 0.1) < 1e-9);
  assert.ok(Math.abs(fit.r2 - 1) < 1e-9);
  assert.equal(linearFit([1, 2], [1, 2]), null);
});

test('outliers flag a pit lap but not normal scatter', () => {
  const laps = [90.1, 90.3, 90.2, 90.4, 112.5, 90.2];
  assert.deepEqual(outliers(laps), [false, false, false, false, true, false]);
});

test('steadiest window and histogram', () => {
  assert.deepEqual(steadiestWindow([90, 95, 90.1, 90.1, 90.2, 99], 3)?.start, 2);
  const h = histogram([90.05, 90.15, 90.18, 90.6], 0.2);
  assert.equal(h.reduce((a, b) => a + b.count, 0), 4);
  assert.equal(h[0].count, 3);
});
