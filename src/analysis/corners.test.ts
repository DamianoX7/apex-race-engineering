// Synthetic test data only: a 1 km straight-brake-corner-accelerate lap generated below, not real telemetry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareLaps, lapTrace, type RawSample } from '../lib/telemetry.ts';
import { classify, compareCorner, CORNER_DEFAULTS, cornerConfig, cornerMetrics, cornerParams, cornerSections, locateCorners, manualSection, scaled, speedLoss } from './corners.ts';

/** 4 Hz samples of one lap: 300 km/h, brake from `brakeAt` to 520 m, apex `minV` at 540 m, accelerate to 250 km/h by 800 m. */
function synthLap({ brakeAt = 400, minV = 100, brake = true, throttle = true } = {}) {
  const speedAt = (d: number) => d < brakeAt ? 300 : d < 520 ? 300 - ((d - brakeAt) / (520 - brakeAt)) * (300 - minV) : d < 560 ? minV + Math.abs(d - 540) * 0.05 : d < 800 ? minV + ((d - 560) / 240) * (250 - minV) : 250;
  const thrAt = (d: number) => d < brakeAt ? 100 : d < 520 ? 0 : d < 560 ? 10 : d < 640 ? 30 + ((d - 560) / 80) * 70 : 100;
  const samples: RawSample[] = [], pts: { t: number; x: number; y: number }[] = [];
  let d = 0, t = 0;
  while (d < 1000) {
    samples.push({ t, speed: speedAt(d), throttle: throttle ? thrAt(d) : null, brake: brake ? (d >= brakeAt && d < 520 ? 100 : 0) : null, gear: d < 520 ? 8 : 3, rpm: 11000, drs: null });
    pts.push({ t, x: d, y: 0 });
    d += (speedAt(d) / 3.6) * 0.25; t += 250;
  }
  samples.push({ ...samples.at(-1)!, t });
  return { trace: lapTrace(samples, 0, t)!, pts };
}

test('corner identification: published corner point maps to lap distance; apex, entry and exit follow the configuration', () => {
  const { trace, pts } = synthLap();
  const [k] = locateCorners([{ number: 4, trackPosition: { x: 540, y: 3 } }], pts, trace);
  assert.equal(k.label, 'T4');
  assert.ok(Math.abs(k.at - 540) < 25, `located at ${k.at}`);
  const [s] = cornerSections([k], trace, CORNER_DEFAULTS);
  assert.ok(Math.abs(s.apex - 540) < 25, `apex ${s.apex}`);
  assert.equal(+(s.apex - s.entry).toFixed(6), 150);
  assert.equal(+(s.exit - s.apex).toFixed(6), 150);
  assert.equal(locateCorners([{ number: 1, trackPosition: { x: 0, y: 0 } }], [], trace).length, 0, 'no position data → no corners');
});

test('entry, minimum and exit speeds; braking start and duration; throttle application and full throttle', () => {
  const { trace, pts } = synthLap();
  const [s] = cornerSections(locateCorners([{ number: 4, trackPosition: { x: 540, y: 0 } }], pts, trace), trace, CORNER_DEFAULTS);
  const m = cornerMetrics(trace, s, CORNER_DEFAULTS);
  assert.equal(m.entrySpeed, 300);
  assert.ok(Math.abs(m.minSpeed! - 100) < 1);
  assert.ok(m.exitSpeed! > 170 && m.exitSpeed! < 195, `exit ${m.exitSpeed}`);
  assert.equal(m.gear, 3);
  assert.ok(typeof m.brake === 'object');
  if (typeof m.brake === 'object') {
    assert.equal(m.brake.source, 'measured');
    assert.ok(m.brake.start >= 395 && m.brake.start <= 425, `brake start ${m.brake.start} (one 4 Hz sample ≈ 21 m at 300 km/h)`);
    assert.ok(m.brake.duration > 1.5 && m.brake.duration < 3, `duration ${m.brake.duration}`);
    assert.ok(m.brake.decel! > 15 && m.brake.decel! < 40, `decel ${m.brake.decel} m/s²`);
    assert.ok(m.brake.resolution > 15 && m.brake.resolution < 25);
  }
  assert.ok(typeof m.throttle === 'object');
  if (typeof m.throttle === 'object') {
    assert.ok(Math.abs(m.throttle.on - 560) < 12, `throttle on ${m.throttle.on}`);
    assert.ok(Math.abs(m.throttle.full! - 637) < 12, `full ${m.throttle.full}`);
    assert.ok(m.throttle.timeToFull! > 1 && m.throttle.timeToFull! < 3);
  }
  assert.ok(m.time! > 6 && m.time! < 9, `section time ${m.time} (300 m at 100–190 km/h)`);
  assert.equal(m.length, 300);
  assert.ok(m.accel! > 0);
});

test('classification uses the configured thresholds and reports them', () => {
  const { trace, pts } = synthLap();
  const [s] = cornerSections(locateCorners([{ number: 4, trackPosition: { x: 540, y: 0 } }], pts, trace), trace, CORNER_DEFAULTS);
  const m = cornerMetrics(trace, s, CORNER_DEFAULTS);
  assert.deepEqual(classify(m, { ...CORNER_DEFAULTS, accelGain: 200 }), ['Slow corner', 'Heavy braking zone']);
  assert.ok(classify(m, { ...CORNER_DEFAULTS, accelGain: 50 }).includes('Acceleration zone'));
  assert.deepEqual(classify(m, { ...CORNER_DEFAULTS, slowMax: 80, heavyBrake: 250, accelGain: 200 }), ['Medium-speed corner']);
  const cfg = cornerConfig(k => ({ cslow: '90', cbw: 'x' } as Record<string, string>)[k]);
  assert.equal(cfg.slowMax, 90);
  assert.equal(cfg.brakeWindow, CORNER_DEFAULTS.brakeWindow, 'invalid values fall back to the default');
  assert.deepEqual(cornerParams(cfg), { cslow: '90' });
});

test('corner comparison: time delta, speed differences and braking point on the shared distance axis', () => {
  const a = synthLap(), b = synthLap({ brakeAt: 380, minV: 90 });
  const [s] = cornerSections(locateCorners([{ number: 4, trackPosition: { x: 540, y: 0 } }], a.pts, a.trace), a.trace, CORNER_DEFAULTS);
  const cmpTrace = scaled(b.trace, a.trace.length / b.trace.length);
  const ra = cornerMetrics(a.trace, s, CORNER_DEFAULTS), rb = cornerMetrics(cmpTrace, s, CORNER_DEFAULTS);
  const c = compareCorner(ra, rb);
  assert.ok(c.min! < -8 && c.min! > -12, `min diff ${c.min}`);
  assert.ok(c.time! > 0, 'slower corner gives a positive time delta');
  assert.ok(c.brakeLater! < -10, `comparison brakes earlier: ${c.brakeLater}`);
  const g = compareLaps(a.trace, b.trace, 5);
  const loss = speedLoss(g.grid, g.ref.speed, g.cmp!.speed, s)!;
  assert.ok(loss.mean < 0 && loss.worst <= -9);
  // The section time delta equals the change of the integrated delta across the section (same definition).
  const i0 = g.grid.findIndex(x => x >= s.entry), i1 = g.grid.findLastIndex(x => x <= s.exit);
  assert.ok(Math.abs((g.delta![i1]! - g.delta![i0]!) - c.time!) < 0.05);
});

test('missing channels disable only the affected metrics; manual sections', () => {
  const { trace, pts } = synthLap({ brake: false, throttle: false });
  const [s] = cornerSections(locateCorners([{ number: 4, trackPosition: { x: 540, y: 0 } }], pts, trace), trace, CORNER_DEFAULTS);
  // Model 1.0.0 behaviour (kept for old reports): no brake channel, no braking metrics.
  const legacy = cornerMetrics(trace, s, CORNER_DEFAULTS, { estimateBraking: false });
  assert.equal(legacy.brake, 'no channel');
  assert.equal(legacy.throttle, 'no channel');
  assert.ok(legacy.minSpeed !== null && legacy.time !== null, 'speed-based metrics still computed');
  // Model 1.1.0: braking is estimated from the speed trace and labelled as such; throttle stays unavailable.
  const m = cornerMetrics(trace, s, CORNER_DEFAULTS);
  assert.equal(m.throttle, 'no channel');
  assert.ok(typeof m.brake === 'object' && m.brake.source === 'estimated', 'estimated braking');
  if (typeof m.brake === 'object') assert.ok(m.brake.start >= 380 && m.brake.start <= 430, `estimated start ${m.brake.start}`);
  const man = manualSection(650, 450, trace, 2)!;
  assert.equal(man.id, 'M2');
  assert.equal(man.entry, 450);
  assert.ok(Math.abs(man.apex - 540) < 25);
  assert.equal(manualSection(500, 510, trace), null, 'sections shorter than 20 m are refused');
});
