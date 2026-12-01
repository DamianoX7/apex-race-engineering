// Synthetic test data only: generated car-data samples with deliberate defects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brakeValidated, samplingLine, samplingStats, telemetryQuality } from './telemetryQuality.ts';
import type { CarSample, Lap } from '../data/f1/openf1.ts';

const t0 = Date.UTC(2026, 0, 1, 12);
const sample = (ms: number, o: Partial<CarSample & { session_key: number; driver_number: number }> = {}): CarSample & { session_key: number; driver_number: number } =>
  ({ date: new Date(t0 + ms).toISOString(), speed: 250, throttle: 100, brake: 0, n_gear: 7, rpm: 11000, drs: 0, session_key: 1, driver_number: 4, ...o });
const lap = { driver_number: 4, lap_number: 3, date_start: new Date(t0).toISOString(), lap_duration: 20 } as Lap;

test('sampling metadata comes from the actual timestamps', () => {
  const xs = Array.from({ length: 81 }, (_, i) => sample(i * 250));
  const s = samplingStats(xs, t0, t0 + 20000);
  assert.equal(s.samples, 81);
  assert.equal(s.medianMs, 250);
  assert.equal(s.hz, 4);
  assert.equal(s.gaps, 0);
  assert.match(samplingLine(s), /median interval 250 ms \(4\.0 Hz\)/);
});

test('quality checks: gaps, duplicates, invalid values, non-binary brake, session mismatch, coverage, units', () => {
  const xs = Array.from({ length: 81 }, (_, i) => sample(i * 250)).filter((_, i) => i < 30 || i > 40);
  xs.push(sample(5000), sample(1000, { throttle: 104 }), sample(1500, { brake: 37 }));
  const q = telemetryQuality('L3', lap, xs, { session: 1, driver: 4 });
  const text = q.issues.map(i => `${i.check}: ${i.detail}`).join('\n');
  assert.match(text, /Missing samples: L3: 1 gap/);
  assert.match(text, /Duplicate timestamps/);
  assert.match(text, /throttle value\(s\) outside 0–100 %/);
  assert.match(text, /brake values other than 0 and 100/);
  assert.equal(q.brakeValid, false);
  assert.equal(telemetryQuality('L3', lap, [sample(0, { session_key: 2 })], { session: 1, driver: 4 }).issues.some(i => i.check === 'Session mismatch'), true);
  const late = telemetryQuality('L3', lap, Array.from({ length: 30 }, (_, i) => sample(5000 + i * 250)));
  assert.ok(late.issues.some(i => i.check === 'Lap alignment'));
  const slow = telemetryQuality('L3', { ...lap, lap_duration: 80 } as Lap, Array.from({ length: 300 }, (_, i) => sample(i * 250, { speed: 70 })));
  assert.ok(slow.issues.some(i => i.check === 'Unit check' && i.severity === 'error'));
  assert.equal(brakeValidated([0, 100, 0, null]), true);
  assert.equal(brakeValidated([null, null]), false, 'no brake data is not validated brake data');
});
