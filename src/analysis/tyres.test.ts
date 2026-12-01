// Predictions from a stint fit stay inside the range the 0.8 horizon validation supports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predictAhead } from './tyres.ts';
import { fitLinear } from './tyreModels.ts';

test('the next 3 laps are ESTIMATED; further ahead is NOT SUPPORTED (no number); no fit is INSUFFICIENT DATA', () => {
  const ages = [1, 2, 3, 4, 5, 6, 7, 8], fit = fitLinear(ages, ages.map(a => 90 + 0.1 * a))!;
  assert.deepEqual([1, 2, 3].map(k => predictAhead(fit, 8, k).status), ['ESTIMATED', 'ESTIMATED', 'ESTIMATED']);
  assert.ok(Math.abs(predictAhead(fit, 8, 2).value! - 91.0) < 1e-9);
  assert.deepEqual(predictAhead(fit, 8, 4), { status: 'NOT SUPPORTED', value: null });
  assert.deepEqual(predictAhead(fit, 8, 0), { status: 'NOT SUPPORTED', value: null });
  assert.deepEqual(predictAhead(null, 8, 1), { status: 'INSUFFICIENT DATA', value: null });
});
