// The worked examples of docs/ALGORITHMS.md, computed by the functions they describe: if a formula changes, this test
// fails until the documentation is updated. Inputs are small made-up numbers, not race data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeIndex, INDEXES, ratio, type MetricId } from './perfIndex.ts';
import { fitLinear, selectModel } from './tyreModels.ts';
import { pitAnalysis } from './pitStops.ts';
import { EST_BRAKE_DECEL } from './corners.ts';
import { f1Sensitivity, simulateF1, simulateWec, wecSensitivity, type F1Params } from '../lib/strategy.ts';
import { compareLaps, lapTrace } from '../lib/telemetry.ts';
import { cautionImpact, pitLosses, stintDistribution, stints, type TimingLap } from '../data/wec/timing.ts';
import type { Driver, Pit } from '../data/f1/openf1.ts';

const near = (a: number | null | undefined, b: number, eps = 5e-4) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test('1. performance index: Corner Performance example', () => {
  const entity = (time: number, min: number, exit: number) => ({ 'corner.time': { value: time, n: 1 }, 'corner.min': { value: min, n: 1 }, 'corner.exit': { value: exit, n: 1 } }) as Record<MetricId, { value: number; n: number }>;
  const r = computeIndex([entity(30.0, 150, 200), entity(29.4, 148.5, 210)], 0, INDEXES.corner.components);
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') return;
  near(r.scores[1].components['corner.time'], 1.0204, 1e-4);
  near(r.scores[1].components['corner.min'], 0.99, 1e-4);
  near(r.scores[1].components['corner.exit'], 1.05, 1e-4);
  near(r.scores[1].ratio, 1.02, 1e-4);
  near(ratio('lap.time', 90.9, 90.0), 0.9901, 1e-4);
});

test('2. tyre degradation: slope, fuel correction and model choice', () => {
  const ages = [1, 2, 3, 4, 5, 6], laps = [92.0, 92.08, 92.15, 92.25, 92.31, 92.4];
  const f = fitLinear(ages, laps)!;
  near(f.params.slope, 0.0797, 1e-4);
  near(f.params.slopeSE, 0.002, 1e-4);
  near(f.r2, 0.997, 1e-3);
  near(fitLinear(ages, laps.map((t, i) => t + 0.04 * i))!.params.slope, 0.1197, 1e-4);
  assert.equal(selectModel(ages, laps).selected?.model, 'linear');
});

test('3. F1 strategy: lap times, total, cliff and sensitivity', () => {
  const p: F1Params = { laps: 10, basePace: 90, pitLoss: 20, stopTime: 2.5, fuelGain: 0.05, compounds: { MEDIUM: { offset: 0, deg: 0.08 }, HARD: { offset: 0.3, deg: 0.04 } } };
  const oneStop = [{ compound: 'MEDIUM', laps: 5 }, { compound: 'HARD', laps: 5 }], twoStop = [{ compound: 'MEDIUM', laps: 3 }, { compound: 'HARD', laps: 4 }, { compound: 'MEDIUM', laps: 3 }];
  const r = simulateF1(p, oneStop);
  [90, 90.03, 90.06, 90.09, 90.12, 112.55, 90.04, 90.03, 90.02, 90.01].forEach((t, i) => near(r.lapTimes[i], t, 1e-9));
  near(r.total, 922.95, 1e-9);
  assert.equal(r.stops, 1);
  near(simulateF1({ ...p, compounds: { ...p.compounds, MEDIUM: { offset: 0, deg: 0.08, cliffAge: 3, cliffDeg: 0.2 } } }, oneStop).lapTimes[4], 90.32, 1e-9);
  const s = f1Sensitivity(p, [{ stints: oneStop }, { stints: twoStop }], { pit: 2, degPct: 25, traffic: 0.5, weather: 1, scShift: 5 });
  near(s.base[1], 944.67, 1e-9);
  const rows = s.rows.slice(0, 4).map(x => x.totals);
  [[920.95, 940.67], [924.95, 948.67], [922.65, 944.49], [923.25, 944.85]].forEach((pair, i) => pair.forEach((t, j) => near(rows[i][j], t, 1e-9)));
  assert.ok(s.rows.every(x => x.fastest === 0));
});

test('4. WEC strategy: two plans and their sensitivity', () => {
  const p = { durationH: 1, pitTime: 60, driverChange: 10, tyreChange: 20, maxStintLaps: 20, minDriveH: null, maxDriveH: null };
  const drivers = [{ name: 'A', lapTime: 100 }, { name: 'B', lapTime: 101 }];
  const plans = [{ rotation: [0, 1], stintLaps: 12, tyreEvery: 1 }, { rotation: [0, 1], stintLaps: 18, tyreEvery: 2 }];
  const [a, b] = plans.map(s => simulateWec(p, drivers, s));
  assert.deepEqual([a.laps, a.stops, a.stopTime, a.tyreSets, a.drive.A, a.drive.B], [35, 2, 180, 3, 2300, 1212]);
  assert.deepEqual([b.laps, b.stops, b.stopTime, b.tyreSets, b.drive.A, b.drive.B], [36, 1, 70, 1, 1800, 1818]);
  const s = wecSensitivity(p, drivers, plans, { pit: 10, lap: 0.5, traffic: 0.5, neutralH: 0.5 });
  assert.deepEqual(s.base.atLaps, [3692, 3587]);
  assert.equal(s.base.fastest, 1);
  assert.deepEqual(s.rows.find(x => x.input === 'Stop time' && x.change.startsWith('+'))!.laps, [34, 36]);
  assert.deepEqual(s.rows.find(x => x.input === 'Driver lap times' && x.change.startsWith('+'))!.laps, [34, 35]);
  assert.ok(s.rows.every(x => !x.rankingChanges));
});

test('5. telemetry: scaling to the reference length and the time delta', () => {
  const lap = (kmh: number, seconds: number) => lapTrace(Array.from({ length: seconds + 1 }, (_, i) => ({ t: i * 1000, speed: kmh })), 0, seconds * 1000)!;
  const ref = lap(180, 20), cmp = lap(175, 21);
  near(ref.length, 1000, 1e-9);
  near(cmp.length, 1020.83, 0.01);
  const c = compareLaps(ref, cmp, 5);
  assert.equal(c.grid.length, 201);
  near(c.delta![100], 0.5, 1e-9);
  near(c.delta!.at(-1), 1.0, 1e-9);
  near(0.5 * (70 + 75) * 0.27, 19.575, 1e-9);
});

test('6. braking: the estimated-braking threshold of the example', () => {
  assert.equal(EST_BRAKE_DECEL, 8);
  near((300 - 275) / 3.6 / 0.25, 27.8, 0.05);
});

test('7. F1 pit stops: a flagged stop and the team medians', () => {
  const pits = [[1, 21.8, 2.4], [1, 22.6, 2.9], [2, 22.1, 2.2], [2, 65.2, 30.8], [2, 22.4, 2.5]].map(([d, lane, st], i) => ({ driver_number: d, lane_duration: lane, pit_duration: null, stop_duration: st, lap_number: 10 + 5 * i, date: `2026-01-01T00:0${i}:00Z` })) as unknown as Pit[];
  const r = pitAnalysis(pits, [{ driver_number: 1, name_acronym: 'AAA', team_name: 'Team X' }, { driver_number: 2, name_acronym: 'BBB', team_name: 'Team X' }] as unknown as Driver[]);
  assert.equal(r.coverage.flagged, 1);
  const t = r.teams[0];
  assert.equal(t.usedN, 4);
  near(t.laneMedian, 22.25, 1e-9);
  near(t.laneSd, 0.35, 0.005);
  near(t.stationaryMedian, 2.45, 1e-9);
  near(t.stationarySd, 0.29, 0.005);
});

// Sections 8 and 9: one synthetic car, a stop with a driver change on lap 5 and Full Course Yellow on laps 8–9.
const lap = (n: number, driver: string, time: number, o: Partial<TimingLap> = {}) => ({ car: '7', cls: 'HYPERCAR', team: 'T', manufacturer: 'M', driver, lap: n, time, s1: null, s2: null, s3: null, elapsed: null, pitIn: false, pitTime: null, flag: 'GF', kph: null, topSpeed: null, ...o });
let elapsed = 0;
const car = [lap(1, 'A', 105), lap(2, 'A', 100.2), lap(3, 'A', 100.4), lap(4, 'A', 100.1), lap(5, 'A', 128.4, { pitIn: true }), lap(6, 'B', 151.2, { pitTime: 62 }),
  lap(7, 'B', 100.6), lap(8, 'B', 130.5, { flag: 'FCY' }), lap(9, 'B', 131.0, { flag: 'FCY' }), lap(10, 'B', 100.3), lap(11, 'B', 100.5)].map(l => ({ ...l, elapsed: (elapsed += l.time ?? 0) })) as unknown as TimingLap[];

test('8. WEC stints: boundaries, clean laps and durations', () => {
  const s = stints(car);
  assert.deepEqual(s.map(x => [x.startLap, x.endLap, x.clean.map(l => l.lap)]), [[1, 5, [2, 3, 4]], [6, 11, [7, 10, 11]]]);
  near(s[0].duration, 534.1, 1e-6);
  near(s[1].duration, 714.1, 1e-6);
});

test('9. WEC stop loss, stint spread and caution impact', () => {
  const [loss] = pitLosses(car);
  near(loss.reference, 100.35, 1e-9);
  near(loss.loss, 78.9, 1e-9);
  assert.equal(loss.driverChange, true);
  assert.equal(loss.underCaution, false);
  const spread = stintDistribution(stints(car))[0];
  near(spread.p10, 100.12, 1e-9);
  near(spread.median, 100.2, 1e-9);
  near(spread.p90, 100.36, 1e-9);
  near(spread.iqr, 0.15, 1e-9);
  const c = cautionImpact(car, '7');
  assert.deepEqual([c.green.laps, c.caution.laps, c.stops, c.stopsUnderCaution], [7, 2, 1, 0]);
  near(c.green.median, 100.4, 1e-9);
  near(c.caution.median, 130.75, 1e-9);
});
