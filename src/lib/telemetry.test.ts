import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLaps, interp, lapTrace, resample, distanceGrid, drivingStyle, type RawSample } from './telemetry.ts';

// Constant 180 km/h (50 m/s) for 10 s, sampled at an uneven ~3.7 Hz like OpenF1.
const steady = (kmh: number, start = 0, secs = 10): RawSample[] => {
  const out: RawSample[] = [];
  for (let t = 130; t < secs * 1000; t += 250 + ((t / 250) % 3) * 20) out.push({ t: start + t, speed: kmh, throttle: 100, brake: 0, rpm: 11000, gear: 7, drs: null });
  return out;
};

test('distance integrates speed over the full timed lap', () => {
  const lap = lapTrace(steady(180), 0, 10_000)!;
  assert.ok(Math.abs(lap.length - 500) < 1e-6, `length ${lap.length}`);
  assert.equal(lap.time[0], 0);
  assert.equal(lap.time.at(-1), 10);
  assert.equal(lapTrace(steady(180).slice(0, 5), 0, 10_000), null);
});

test('interpolation is linear, steps for discrete channels, and clamps at the ends', () => {
  assert.equal(interp([0, 10], [0, 100], 2.5), 25);
  assert.equal(interp([0, 10], [3, 4], 9, true), 3);
  assert.equal(interp([0, 10], [3, 4], -5), 3);
  assert.equal(interp([0, 10], [3, 4], 50), 4);
});

test('a lap that is 2% slower everywhere shows a delta growing to its lap-time difference', () => {
  const ref = lapTrace(steady(180), 0, 10_000)!;
  const slow = lapTrace(steady(180 / 1.02, 0, 10.2), 0, 10_200)!;
  const { grid, delta } = compareLaps(ref, slow, 5);
  assert.equal(grid.at(-1), 500);
  assert.ok(Math.abs(delta!.at(-1)! - 0.2) < 1e-6, `final delta ${delta!.at(-1)}`);
  assert.ok(Math.abs(delta![50]! - 0.1) < 1e-6, `delta at 250 m ${delta![50]}`); // half way: half of the 0.2 s loss
});

test('different sampling rates resample onto the same grid', () => {
  const dense = lapTrace(steady(180).flatMap(s => [s, { ...s, t: s.t + 60 }]), 0, 10_000)!;
  const grid = distanceGrid(dense.length, 10);
  const r = resample(dense, grid);
  assert.equal(r.speed.length, grid.length);
  assert.ok(r.time.every((t, i) => i === 0 || t! >= r.time[i - 1]!));
});

test('driving style finds a braking zone', () => {
  const s: RawSample[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i * 250, braking = i >= 10 && i < 18;
    s.push({ t, speed: braking ? 300 - (i - 9) * 25 : i < 10 ? 300 : 100, throttle: braking ? 0 : 100, brake: braking ? 100 : 0 });
  }
  const style = drivingStyle(lapTrace(s, 0, 10_000)!);
  assert.equal(style.brakingZones, 1);
  assert.ok(style.meanDecelG! > 2 && style.meanDecelG! < 4, `decel ${style.meanDecelG}`);
});
