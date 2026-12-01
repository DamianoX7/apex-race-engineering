// Synthetic data only: these tests check the validation arithmetic, not any model's accuracy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignmentStudy, brakingAgreement, brakingDistribution, brakingZones, errorMetrics, pickThreshold, pitAgreement, sectorAlignment, tyreHoldout, tyreHorizons, type BrakeZone, type StudyLap } from './realValidation.ts';
import { lapTrace, type RawSample } from '../lib/telemetry.ts';

test('error metrics: MAE, RMSE, bias, p90 and max', () => {
  const m = errorMetrics([1, -1, 2, -2, NaN]);
  assert.deepEqual([m.n, m.mae, m.bias, m.max], [4, 1.5, 0, 2]);
  assert.ok(Math.abs(m.rmse! - Math.sqrt(2.5)) < 1e-12);
  assert.equal(errorMetrics([]).mae, null);
});

/** A synthetic lap at 4 Hz: 60 m/s straights, one braking zone from 300 to 150 km/h. */
function lap(offsetMs = 0, brakeAt = 20, brakeLagSamples = 0): RawSample[] {
  const s: RawSample[] = [];
  for (let i = 0; i <= 240; i++) {
    const t = i * 250 + offsetMs;
    const braking = i >= brakeAt && i < brakeAt + 12;
    const speed = i < brakeAt ? 300 : braking ? 300 - (i - brakeAt + 1) * 12.5 : Math.min(300, 150 + (i - brakeAt - 12) * 5);
    s.push({ t, speed, brake: i >= brakeAt - brakeLagSamples && i < brakeAt + 12 ? 100 : 0, throttle: braking ? 0 : 100, gear: 7, rpm: 11000, drs: 0 });
  }
  return s;
}

test('sector alignment: identical laps have zero error at the timing loops; a clock offset shows up as error', () => {
  const tr = lapTrace(lap(), 0, 60_000)!;
  const same = sectorAlignment([1, 2, 3].map(i => ({ id: `l${i}`, trace: tr, s1: 20, s2: 20 })));
  assert.equal(same.s1.rmse, 0);
  assert.equal(same.passed, true);
  const shifted = sectorAlignment([{ id: 'a', trace: tr, s1: 20, s2: 20 }, { id: 'b', trace: tr, s1: 20, s2: 20 }, { id: 'c', trace: tr, s1: 20.5, s2: 19.5 }]);
  assert.ok(shifted.s1.max! > 0.4, 'a lap whose official sector time disagrees with its telemetry is detected');
  assert.equal(shifted.passed, false);
});

test('braking: estimated start compared with the measured on/off channel, in metres and sample spacings', () => {
  const zones = brakingZones('l1', lapTrace(lap(), 0, 60_000)!);
  assert.equal(zones.length, 1);
  assert.ok(zones[0].estimatedStart !== null);
  assert.ok(Math.abs(zones[0].errorM!) <= 2 * zones[0].spacing, 'speed falls from the first brake sample: within two spacings');
  const late = brakingZones('l2', lapTrace(lap(0, 20, 4), 0, 60_000)!);
  assert.ok(late[0].errorM! > 2 * late[0].spacing, 'brake applied 4 samples before deceleration: estimate is late');
  const a = brakingAgreement([...zones, ...late]);
  assert.deepEqual([a.zones, a.detected, a.withinShare], [2, 2, 0.5]);
  assert.equal(a.passed, false);
});

test('tyre holdout: calibration and validation laps never overlap; a linear trend beats constant pace', () => {
  const ages = Array.from({ length: 20 }, (_, i) => i + 1);
  const r = tyreHoldout([{ id: 's1', compound: 'MEDIUM', ages, times: ages.map(a => 90 + 0.08 * a + (a % 2 ? 0.02 : -0.02)) }, { id: 'short', compound: 'SOFT', ages: [1, 2, 3], times: [90, 90.1, 90.2] }]);
  assert.equal(r.rows.length, 1, 'stints under 17 clean laps are not used');
  assert.ok(r.rows[0].mae.linear! < r.rows[0].mae.baseline!);
  assert.equal(r.models.selected.winRate, 1);
  assert.equal(r.passed, true);
  // Flat calibration laps: every model predicts constant pace, so none can beat the baseline.
  const flat = tyreHoldout([{ id: 'f', compound: 'HARD', ages, times: ages.map(a => (a <= 12 ? 90 : 90 + (a % 2 ? 0.2 : -0.2))) }]);
  assert.equal(flat.passed, false, 'no trend: the model gains nothing over constant pace');
});

test('pit agreement: matched by driver and lap, share within 0.1 s', () => {
  const r = pitAgreement([{ driver: 1, lap: 10, lane: 22.05 }, { driver: 4, lap: 12, lane: 23.5 }, { driver: 16, lap: 30, lane: 21 }], [{ driver: 1, lap: 10, duration: 22.0 }, { driver: 4, lap: 12, duration: 23.8 }]);
  assert.deepEqual([r.matched, r.withinShare], [2, 0.5]);
  assert.equal(r.passed, false);
});

// ---------- APEX 0.8 studies (synthetic laps and stints with known answers) ----------

test('0.8 alignment study: a car whose speed sensor reads 2 % high misplaces raw distance, not scaled distance', () => {
  // Same lap shape and timing for every car; car "B" integrates 2 % too much distance (speed bias).
  const mk = (car: string, bias: number, i: number): StudyLap => {
    const s: RawSample[] = Array.from({ length: 400 }, (_, k) => ({ t: k * 250, speed: (150 + 80 * Math.sin(k / 15)) * bias }));
    return { id: `${car}${i}`, car, trace: lapTrace(s, 0, 99_750)!, s1: 30, s2: 35 };
  };
  const r = alignmentStudy([mk('A', 1, 1), mk('A', 1, 2), mk('A', 1, 3), mk('B', 1.02, 1), mk('B', 1.02, 2)]);
  assert.ok(r.methods.raw.crossCar.rmse! > 0.2, `raw cross-car ${r.methods.raw.crossCar.rmse}`);
  assert.ok(r.methods.scaled.crossCar.rmse! < 0.01, `scaled cross-car ${r.methods.scaled.crossCar.rmse}`);
  assert.equal(r.methods.scaled.sameCar.rmse, 0, 'identical laps of one car');
  assert.ok(r.methods.timeFraction.s1.rmse! < 1e-9, 'identical timing: time fraction exact');
  assert.equal(r.passed, true);
});

test('0.8 braking distribution: signed bins, percentiles and the worst cases; the calibration pick', () => {
  const z = (e: number | null): BrakeZone => ({ lap: 'l', measuredStart: 1000, estimatedStart: e === null ? null : 1000 + e, spacing: 20, errorM: e, errorS: null, speed: 300 });
  const d = brakingDistribution([z(-120), z(-15), z(5), z(5), z(30), z(null)]);
  assert.deepEqual(d.bins.map(b => b.n), [1, 0, 0, 1, 2, 0, 1, 0, 0]);
  assert.equal(d.undetected, 1);
  assert.deepEqual(d.worst.map(w => w.errorM), [-120, 30, -15, 5, 5]);
  const a = (w: number, det: number) => ({ zones: 10, detected: 10, detection: det, withinShare: w, metersError: errorMetrics([]), secondsError: errorMetrics([]), medianSpacing: 20, passed: false });
  assert.equal(pickThreshold([{ decel: 6, agreement: a(0.6, 1) }, { decel: 9, agreement: a(0.7, 0.9) }, { decel: 10, agreement: a(0.7, 0.95) }])!.decel, 10);
});

test('0.8 tyre horizons: a real trend is supported far ahead; noise around constant pace is not supported at all', () => {
  const ages = Array.from({ length: 30 }, (_, i) => i + 1);
  const trend = tyreHorizons([1, 2, 3, 4].map(k => ({ id: `t${k}`, compound: 'MEDIUM', ages, times: ages.map(a => 90 + 0.08 * a + (a % 2 ? 0.01 : -0.01) * k) })));
  assert.equal(trend.supportedLaps, Infinity);
  assert.equal(trend.passed, true);
  const noise = tyreHorizons([1, 2, 3, 4].map(k => ({ id: `n${k}`, compound: 'HARD', ages, times: ages.map(a => 90 + Math.sin(a * 1.7 + k) * 0.3 + (a <= 18 ? 0.02 * a : 0)) })));
  assert.equal(noise.supportedLaps, 0);
  assert.equal(noise.passed, false);
});
