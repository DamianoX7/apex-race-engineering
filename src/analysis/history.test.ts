// Synthetic test data only: invented results, qualifying times and lap times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparability } from './history.ts';
import { bestQualifying, classifyStatus, cleanRaceLaps, eraOf, gapPct, raceRow, seasonSummary } from './history.ts';
import type { JQualifying, JResult } from '../data/f1/jolpica.ts';

test('status classes: classified, mechanical, incident, other', () => {
  assert.equal(classifyStatus('Finished'), 'finished');
  assert.equal(classifyStatus('+1 Lap'), 'lapped');
  assert.equal(classifyStatus('Gearbox'), 'mechanical');
  assert.equal(classifyStatus('Power Unit'), 'mechanical');
  assert.equal(classifyStatus('Collision damage'), 'incident');
  assert.equal(classifyStatus('Accident'), 'incident');
  assert.equal(classifyStatus('Disqualified'), 'other');
  assert.equal(classifyStatus('Did not start'), 'other');
});

test('qualifying gap to pole and clean race laps (lap 1, pit laps and >107 % removed)', () => {
  assert.equal(bestQualifying({ Q1: '1:21.000', Q2: '1:20.500', Q3: '' }), 80.5);
  assert.equal(gapPct(80.5, 80)!.toFixed(4), '0.6250');
  const laps = Array.from({ length: 20 }, (_, i) => ({ lap: i + 1, time: i === 0 ? 100 : i === 9 ? 110 : i === 14 ? 120 : 90 + (i % 2) * 0.2 }));
  const c = cleanRaceLaps(laps, [9]);
  // removed: lap 1, laps 9 and 10 (pit in/out), lap 15 (120 s > 107 % of median)
  assert.equal(c.n, 16);
  assert.ok(c.median! >= 90 && c.median! <= 90.2);
  assert.ok(c.cv! > 0);
});

test('race rows and season summary; pit-lane start has no positions gained; eras', () => {
  const race = { season: '2024', round: '3', raceName: 'Synthetic GP', date: '2024-03-24', Circuit: { circuitId: 'x' } };
  const res = (grid: string, pos: string, status: string) => ({ grid, positionText: pos, status, Driver: { code: 'AAA', familyName: 'A' }, Constructor: { name: 'T' } }) as unknown as JResult;
  const q = { position: '2', Q1: '1:20.400' } as JQualifying;
  const a = raceRow(race, res('5', '2', 'Finished'), q, 80, null, null);
  assert.equal(a.gained, 3);
  assert.equal(a.qualiGap!.toFixed(2), '0.50');
  const b = raceRow({ ...race, round: '4' }, res('0', 'R', 'Engine'), null, null, { n: 30, median: 91, mean: 91, best: 90, sd: 0.3, cv: 0.33 }, 90);
  assert.equal(b.gained, null);
  assert.equal(b.paceDelta!.toFixed(3), '1.111');
  const [s] = seasonSummary([a, b]);
  assert.equal(s.starts, 2);
  assert.equal(s.completion, 0.5);
  assert.equal(s.mechanical, 1);
  assert.equal(eraOf(2023), '2022 ground-effect cars');
  assert.equal(eraOf(2010), 'before 2014');
});

test('comparability warnings name eras and rule changes crossed by the seasons, and nothing within one era', () => {
  const w = comparability([2020, 2021, 2022, 2023, 2024]);
  assert.match(w[0], /2 regulation eras/);
  assert.ok(w.some(x => /sprint weekends/.test(x)) && w.some(x => /18-inch wheels/.test(x)));
  assert.ok(!w.some(x => /refuelling/.test(x)), 'only changes inside the range');
  assert.deepEqual(comparability([2023, 2024]), []);
  assert.ok(comparability([2009, 2010]).some(x => /refuelling/.test(x)));
});
