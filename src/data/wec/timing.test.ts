import test from 'node:test';
import assert from 'node:assert/strict';
import { classPositions, driverTotals, parseTiming, pitStops, seconds, stints } from './timing.ts';

// Synthetic test file in the Al Kamel "Analysis" layout (not real data).
const CSV = [
  'NUMBER; DRIVER_NUMBER; LAP_NUMBER; LAP_TIME; CROSSING_FINISH_LINE_IN_PIT; S1; S2; S3; ELAPSED; DRIVER_NAME; PIT_TIME; CLASS; TEAM; MANUFACTURER; FLAG_AT_FL',
  '8;1;1;1:45.000;;35.0;35.0;35.0;1:45.000;A. ONE;;HYPERCAR;Team X;Toyota;GF',
  '8;1;2;1:40.000;;33.0;33.0;34.0;3:25.000;A. ONE;;HYPERCAR;Team X;Toyota;GF',
  '8;1;3;1:41.000;B;33.0;34.0;34.0;5:06.000;A. ONE;;HYPERCAR;Team X;Toyota;GF',
  '8;2;4;2:20.000;;60.0;40.0;40.0;7:26.000;B. TWO;1:05.300;HYPERCAR;Team X;Toyota;GF',
  '8;2;5;1:39.500;;33.0;33.0;33.5;9:05.500;B. TWO;;HYPERCAR;Team X;Toyota;FCY',
  '8;2;6;1:39.000;;33.0;33.0;33.0;10:44.500;B. TWO;;HYPERCAR;Team X;Toyota;GF',
  '51;1;1;1:44.000;;35.0;35.0;34.0;1:44.000;C. THREE;;HYPERCAR;Team Y;Ferrari;GF',
  '51;1;2;1:43.000;;34.0;35.0;34.0;3:27.000;C. THREE;;HYPERCAR;Team Y;Ferrari;GF',
].join('\n');

test('time strings parse to seconds', () => {
  assert.ok(Math.abs(seconds('1:41.234')! - 101.234) < 1e-9);
  assert.equal(seconds('1:02:41.5'), 3761.5);
  assert.equal(seconds(''), null);
  assert.equal(seconds('x'), null);
});

test('the file parses with trimmed headers and semicolons', () => {
  const f = parseTiming(CSV, 'test.csv');
  assert.deepEqual(f.cars, ['8', '51']);
  assert.equal(f.laps.length, 8);
  assert.equal(f.laps[2].pitIn, true);
  assert.equal(f.laps[3].pitTime, 65.3);
  assert.equal(f.hasElapsed, true);
});

test('unknown files are refused with the columns found', () => {
  assert.throws(() => parseTiming('A;B;C\n1;2;3', 'x.csv'), /missing NUMBER, LAP_NUMBER, LAP_TIME, DRIVER_NAME or DRIVER_NUMBER\. Columns found: A, B, C/);
});

test('stints split at the pit lane and driver changes; clean laps skip out/in-laps and cautions', () => {
  const f = parseTiming(CSV, 'test.csv');
  const st = stints(f.laps).filter(s => s.car === '8');
  assert.deepEqual(st.map(s => [s.driver, s.startLap, s.endLap]), [['A. ONE', 1, 3], ['B. TWO', 4, 6]]);
  assert.deepEqual(st[0].clean.map(l => l.lap), [2]);
  assert.deepEqual(st[1].clean.map(l => l.lap), [6]);
  assert.equal(st[0].start, 0);
  assert.equal(st[1].duration, 10 * 60 + 44.5 - (5 * 60 + 6));
});

test('pit stops, driver totals and class positions', () => {
  const f = parseTiming(CSV, 'test.csv');
  const stops = pitStops(f.laps);
  assert.deepEqual(stops, [{ car: '8', lap: 3, duration: 65.3, driverIn: 'A. ONE', driverOut: 'B. TWO', driverChange: true }]);
  const totals = driverTotals(f.laps, stints(f.laps));
  assert.equal(totals.find(t => t.driver === 'A. ONE')!.drivingTime, 306);
  const pos = classPositions(f.laps, ['8', '51'], 200);
  assert.deepEqual(pos[0].pos, { '51': 1, '8': 2 }); // at 200 s both have one lap; #51 completed it first (104 s vs 105 s)
  assert.deepEqual(pos.at(-1)!.pos, { '8': 1, '51': 2 }); // at the end #8 has six laps
});
