import test from 'node:test';
import assert from 'node:assert/strict';
import { F1_RANGES, f1Sensitivity, simulateF1, simulateWec, stopTemplates, timeAtLap, WEC_RANGES, wecSensitivity } from './strategy.ts';

const f1 = { laps: 10, basePace: 90, pitLoss: 20, fuelGain: 0, compounds: { SOFT: { offset: 0, deg: 0.1 }, HARD: { offset: 0.5, deg: 0 } } };

test('F1: totals add degradation, offsets and pit loss', () => {
  const r = simulateF1(f1, [{ compound: 'SOFT', laps: 5 }, { compound: 'HARD', laps: 5 }]);
  // soft: 5×90 + 0.1×(0+1+2+3+4) = 451; hard: 5×90.5 = 452.5; one stop 20
  assert.ok(Math.abs(r.total - 923.5) < 1e-9);
  assert.equal(r.stops, 1);
  assert.deepEqual(r.issues, []);
});

test('F1: rule and distance checks', () => {
  const one = simulateF1(f1, [{ compound: 'SOFT', laps: 10 }]);
  assert.match(one.issues.join(' '), /two different dry compounds/);
  const short = simulateF1(f1, [{ compound: 'SOFT', laps: 4 }, { compound: 'HARD', laps: 4 }]);
  assert.match(short.issues.join(' '), /cover 8 laps; the race is 10/);
  assert.equal(simulateF1(f1, [{ compound: 'INTERMEDIATE', laps: 10 }]).issues.some(i => /two different/.test(i)), false);
});

test('WEC: stints rotate, stops cost time, the race ends on the lap in progress', () => {
  const p = { durationH: 1, pitTime: 60, driverChange: 10, tyreChange: 15, maxStintLaps: 30, minDriveH: null, maxDriveH: 0.47 };
  const r = simulateWec(p, [{ name: 'A', lapTime: 100 }, { name: 'B', lapTime: 110 }], { rotation: [0, 1], stintLaps: 15, tyreEvery: 2 });
  // A 15 laps (1500 s) · stop 60 + change 10 · B 15 laps (to 3220 s) · stop 60 + change 10 + tyres 15 · A from 3305 s:
  // laps end at 3405, 3505 and 3605 s; the third is in progress when the hour expires, so it counts.
  assert.deepEqual(r.stints.map(s => [s.driver, s.laps]), [['A', 15], ['B', 15], ['A', 3]]);
  assert.equal(r.laps, 33);
  assert.equal(r.stops, 2);
  assert.equal(r.tyreSets, 2);
  assert.deepEqual(r.issues, ['A drives 0.50 h, over the 0.47 h maximum.']);
});

// Model 2.0. Synthetic parameters only.
test('F1 2.0: without new inputs the result equals model 1.0; stationary time, traffic and weather add up', () => {
  const plan = [{ compound: 'SOFT', laps: 5 }, { compound: 'HARD', laps: 5 }];
  assert.equal(simulateF1({ ...f1, neutral: [], traffic: null, weather: null }, plan).total, simulateF1(f1, plan).total);
  const r = simulateF1({ ...f1, stopTime: 2.5, traffic: { laps: 2, loss: 0.4 }, weather: { from: 9, to: 10, delta: 3 } }, plan);
  // 923.5 + 2.5 stationary + 2 × 0.4 traffic after the stop + 2 × 3 weather
  assert.ok(Math.abs(r.total - (923.5 + 2.5 + 0.8 + 6)) < 1e-9);
  assert.deepEqual(r.stints.map(s => [s.compound, s.startLap, s.laps]), [['SOFT', 1, 5], ['HARD', 6, 5]]);
  assert.ok(Math.abs(r.stints[0].last - 90.4) < 1e-9, 'tyre performance per stint: last soft lap 90 + 0.1 × 4');
});

test('F1 2.0: a stop under the Safety Car costs the SC loss; neutralised laps take the SC lap time; inputs are required', () => {
  const plan = [{ compound: 'SOFT', laps: 5 }, { compound: 'HARD', laps: 5 }];
  const sc = { ...f1, scLapTime: 120, scPitLoss: 9, neutral: [{ kind: 'SC' as const, lap: 6, laps: 2 }] };
  const r = simulateF1(sc, plan);
  // laps 6–7 at 120 s instead of 90.5; the stop on lap 6 costs 9 s instead of 20
  assert.ok(Math.abs(r.total - (923.5 - 20 + 9 + 2 * (120 - 90.5))) < 1e-9);
  assert.equal(r.cheapStops, 1);
  assert.equal(r.neutralLaps, 2);
  assert.equal(simulateF1(sc, plan, false).total, simulateF1(f1, plan).total, 'scenario without the neutralisation');
  assert.match(simulateF1({ ...f1, neutral: [{ kind: 'VSC', lap: 3, laps: 1 }] }, plan).issues.join(' '), /enter the VSC lap time/);
});

test('F1 2.0: one-, two- and three-stop templates cover the race distance with legal compounds', () => {
  const t = stopTemplates(57, ['SOFT', 'MEDIUM', 'HARD']);
  assert.deepEqual(t.map(x => x.stints.length), [2, 3, 4]);
  for (const x of t) {
    assert.equal(x.stints.reduce((a, s) => a + s.laps, 0), 57);
    assert.deepEqual(simulateF1({ ...f1, laps: 57, compounds: { SOFT: f1.compounds.SOFT, MEDIUM: f1.compounds.SOFT, HARD: f1.compounds.HARD } }, x.stints).issues, []);
  }
});

test('WEC 2.0: model 1.0 unchanged without new inputs; fuel service, traffic, FCY and stop savings', () => {
  const p = { durationH: 1, pitTime: 60, driverChange: 10, tyreChange: 15, maxStintLaps: 30, minDriveH: null, maxDriveH: null };
  const ds = [{ name: 'A', lapTime: 100 }, { name: 'B', lapTime: 110 }];
  const s = { rotation: [0, 1], stintLaps: 15, tyreEvery: 2 };
  const base = simulateWec(p, ds, s);
  assert.equal(base.laps, 33);
  assert.equal(base.finish, 3605);
  assert.equal(timeAtLap(base, 15), 1500);
  // 2 s/lap of fuel for each 15-lap stint adds 30 s to every stop.
  const fuel = simulateWec({ ...p, refuelPerLap: 2 }, ds, s);
  assert.equal(fuel.stopTime, base.stopTime + 2 * 30);
  const traffic = simulateWec({ ...p, trafficLoss: 1 }, ds, s);
  assert.equal(timeAtLap(traffic, 15), 1515);
  const fcy = { ...p, fcyLapTime: 150, neutralStopSaving: 20, neutral: [{ kind: 'FCY' as const, startH: 0.4, minutes: 5 }] };
  const r = simulateWec(fcy, ds, s);
  assert.equal(r.stopTime, base.stopTime - 20, 'the stop at 1500 s falls in the FCY window (1440–1740 s)');
  assert.ok(timeAtLap(r, 20)! > timeAtLap(base, 20)!, 'laps starting in the FCY window are slower');
  assert.deepEqual(simulateWec(fcy, ds, { ...s, neutral: false }).timeline, base.timeline, 'scenario without the neutralisation');
  assert.match(simulateWec({ ...p, neutral: [{ kind: 'SC', startH: 0.2, minutes: 5 }] }, ds, s).issues.join(' '), /enter the SC lap time/);
});

// Model 2.1 and sensitivity. Synthetic parameters only.
test('F1 2.1: an optional tyre cliff adds degradation after the cliff age; totals break down pit loss and traffic', () => {
  const plan = [{ compound: 'SOFT', laps: 5 }, { compound: 'HARD', laps: 5 }];
  const cliff = { ...f1, compounds: { ...f1.compounds, SOFT: { offset: 0, deg: 0.1, cliffAge: 2, cliffDeg: 1 } } };
  // soft ages 3 and 4 add 1 and 2 s
  assert.ok(Math.abs(simulateF1(cliff, plan).total - (923.5 + 3)) < 1e-9);
  const r = simulateF1({ ...f1, stopTime: 2, traffic: { laps: 2, loss: 0.5 } }, plan);
  assert.equal(r.pitLossTotal, 22);
  assert.equal(r.trafficTotal, 1);
});

test('F1 sensitivity: one input at a time, ranking changes reported, observed spread row when available', () => {
  const p = { ...f1, laps: 20, pitLoss: 20, compounds: { SOFT: { offset: 0, deg: 0.2 }, HARD: { offset: 0.6, deg: 0.02 } } };
  const scen = [{ stints: [{ compound: 'SOFT', laps: 10 }, { compound: 'HARD', laps: 10 }] }, { stints: [{ compound: 'SOFT', laps: 7 }, { compound: 'HARD', laps: 6 }, { compound: 'SOFT', laps: 7 }] }];
  const s = f1Sensitivity(p, scen, { ...F1_RANGES, pit: 15 }, { SOFT: [0.05, 0.4], HARD: [0.01, 0.05] });
  assert.equal(s.base.length, 2);
  const pitDown = s.rows.find(x => x.input === 'Pit-lane loss' && x.change.startsWith('−'))!;
  assert.ok(pitDown.totals[1]! < s.base[1]!, 'two-stop gains more from cheaper stops');
  assert.ok(s.rows.some(x => x.basis === 'observed spread'));
  assert.ok(s.rows.every(x => typeof x.rankingChanges === 'boolean'));
  assert.equal(s.rows.some(x => x.input === 'Safety Car timing'), false, 'no SC rows without SC periods');
});

test('WEC sensitivity: laps and time at the common lap count per change', () => {
  const p = { durationH: 1, pitTime: 60, driverChange: 10, tyreChange: 15, maxStintLaps: 30, minDriveH: null, maxDriveH: null };
  const ds = [{ name: 'A', lapTime: 100 }, { name: 'B', lapTime: 110 }];
  const w = wecSensitivity(p, ds, [{ rotation: [0, 1], stintLaps: 15, tyreEvery: 2 }, { rotation: [0, 1], stintLaps: 10, tyreEvery: 1 }], WEC_RANGES);
  assert.deepEqual(w.base.laps, [33, simulateWec(p, ds, { rotation: [0, 1], stintLaps: 10, tyreEvery: 1 }).laps]);
  const slower = w.rows.find(x => x.input === 'Driver lap times' && x.change.startsWith('+'))!;
  assert.ok(slower.atLaps.every((t, i) => t === null || t > w.base.atLaps[i]!));
});
