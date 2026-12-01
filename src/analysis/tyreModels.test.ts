// Synthetic test data only: generated lap times with known shapes and a fixed pseudo-random noise sequence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitExponential, fitLinear, fitPiecewise, rateAt, selectModel } from './tyreModels.ts';

const noise = (i: number) => (((i * 7919) % 13) - 6) * 0.01; // deterministic, ±0.06 s
const ages = Array.from({ length: 20 }, (_, i) => i + 1);

test('linear data: linear model kept, slope and its standard error recovered', () => {
  const y = ages.map((a, i) => 90 + 0.05 * a + noise(i));
  const s = selectModel(ages, y);
  assert.equal(s.selected!.model, 'linear');
  assert.ok(Math.abs(s.selected!.params.slope - 0.05) < 0.005);
  assert.ok(s.selected!.params.slopeSE > 0 && s.selected!.params.slopeSE < 0.01);
  assert.match(s.reason, /no other model lowers AICc/);
});

test('a clear tyre cliff selects the piecewise model with its break age', () => {
  const y = ages.map((a, i) => 90 + 0.02 * a + (a > 12 ? 0.4 * (a - 12) : 0) + noise(i));
  const s = selectModel(ages, y);
  assert.equal(s.selected!.model, 'piecewise');
  assert.ok(Math.abs(s.selected!.params.break - 12) <= 1, `break ${s.selected!.params.break}`);
  assert.ok(rateAt(s.selected!, 18) > rateAt(s.selected!, 5));
});

test('exponential growth is fitted; AICc decides, not R² alone', () => {
  const y = ages.map((a, i) => 90 + 0.1 * (Math.exp(0.15 * a) - 1) + noise(i));
  const e = fitExponential(ages, y)!;
  assert.ok(Math.abs(e.params.rate - 0.15) <= 0.02, `rate ${e.params.rate}`);
  const s = selectModel(ages, y);
  assert.notEqual(s.selected!.model, 'linear');
  // On linear data a complex model can have a higher R² but must not be chosen without an AICc gain.
  const yl = ages.map((a, i) => 90 + 0.05 * a + noise(i));
  assert.ok(fitPiecewise(ages, yl)!.r2 >= fitLinear(ages, yl)!.r2);
  assert.equal(selectModel(ages, yl).selected!.model, 'linear');
});

test('insufficient samples, few laps for complex models, and outlier flags', () => {
  assert.equal(selectModel([1, 2, 3, 4], [90, 90.1, 90.2, 90.3]).status, 'insufficient');
  const few = selectModel([1, 2, 3, 4, 5, 6], [90, 90.1, 90.2, 90.3, 90.4, 90.5]);
  assert.equal(few.fits.length, 1);
  assert.match(few.reason, /fewer than 10 clean laps/);
  const y = ages.map((a, i) => 90 + 0.05 * a + noise(i));
  y[7] += 3;
  assert.deepEqual(selectModel(ages, y).outliers, [7]);
});
