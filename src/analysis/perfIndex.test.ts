// Synthetic test data only: hand-made metric values and generated laps, not real performance data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lapTrace, type RawSample } from '../lib/telemetry.ts';
import { CORNER_DEFAULTS, manualSection } from './corners.ts';
import { aggregate, patternConsistency, sectionMetrics, styleSummary } from './driverStyle.ts';
import { asPercent, compatibility, computeIndex, computeIndexV1, indexStatus, metricsFor, parseWeights, ratio, relativeV1, validityV1, weightsParam, type EntityContext, type EntityFacts, type MetricId, type MetricValue } from './perfIndex.ts';

function lap(brakeAt: number, minV: number, brake = true) {
  const speedAt = (d: number) => d < brakeAt ? 300 : d < 520 ? 300 - ((d - brakeAt) / (520 - brakeAt)) * (300 - minV) : d < 560 ? minV : d < 800 ? minV + ((d - 560) / 240) * (250 - minV) : 250;
  const s: RawSample[] = [];
  let d = 0, t = 0;
  while (d < 1000) { s.push({ t, speed: speedAt(d), throttle: d >= brakeAt && d < 560 ? 0 : 100, brake: brake ? (d >= brakeAt && d < 520 ? 100 : 0) : null, gear: 5, rpm: 10000, drs: null }); d += (speedAt(d) / 3.6) * 0.25; t += 250; }
  s.push({ ...s.at(-1)!, t });
  return lapTrace(s, 0, t)!;
}

test('driver comparison: metrics on the reference axis, common corners only, neutral statements above thresholds', () => {
  const A = lap(400, 100), B = lap(360, 92);
  const s = manualSection(380, 700, A)!;
  const all = sectionMetrics([A, B], [s], CORNER_DEFAULTS);
  const agg = aggregate(all);
  const min = agg.find(x => x.def.id === 'min')!;
  assert.equal(min.common.length, 1);
  assert.ok(min.values[0]! - min.values[1]! > 7);
  const fmt = { dist: (m: number) => `${m.toFixed(0)} m`, speed: (v: number) => `${v.toFixed(0)} km/h` };
  const text = styleSummary(['AAA', 'BBB'], [s], all, [{ sd: 0.2, n: 8 }, { sd: 0.4, n: 8 }], fmt).map(x => x.text).join('\n');
  assert.match(text, /BBB begins braking earlier than AAA in 1 of 1 comparable corners/);
  assert.match(text, /AAA maintains a higher minimum speed than BBB/);
  assert.match(text, /AAA has a smaller lap-to-lap variation than BBB \(SD 0\.200 s vs 0\.400 s/);
  assert.doesNotMatch(text, /aggressive|smooth|risky/i);
  // Identical laps produce no statements at all.
  assert.equal(styleSummary(['AAA', 'CCC'], [s], sectionMetrics([A, A], [s], CORNER_DEFAULTS), [null, null], fmt).length, 0);
  // A lap without a brake channel. Corner model 1.0.0: braking metrics have no common corners, speed metrics still do.
  const noBrake = aggregate(sectionMetrics([A, lap(400, 100, false)], [s], CORNER_DEFAULTS, undefined, { estimateBraking: false }));
  assert.equal(noBrake.find(x => x.def.id === 'brakeBeforeApex')!.common.length, 0);
  assert.equal(noBrake.find(x => x.def.id === 'min')!.common.length, 1);
  // Corner model 1.1.0: braking is estimated from speed for that lap, so the corner becomes comparable (labelled estimated).
  const est = sectionMetrics([A, lap(400, 100, false)], [s], CORNER_DEFAULTS);
  assert.equal(typeof est[1][0].brake === 'object' && est[1][0].brake.source, 'estimated');
  assert.equal(aggregate(est).find(x => x.def.id === 'brakeBeforeApex')!.common.length, 1);
});

test('driving-pattern consistency needs three laps; SD of braking points across laps', () => {
  const s = manualSection(300, 700, lap(400, 100))!;
  assert.equal(patternConsistency([lap(400, 100), lap(400, 100)], [s], CORNER_DEFAULTS, 1000), null);
  const p = patternConsistency([lap(380, 100), lap(400, 100), lap(420, 100)], [s], CORNER_DEFAULTS, lap(400, 100).length)!;
  assert.equal(p.laps, 3);
  assert.ok(p.brakeSD! > 10 && p.brakeSD! < 35, `brake SD ${p.brakeSD}`);
});

const mv = (value: number | null, missing?: string): MetricValue => ({ value, n: 5, ...(missing ? { missing } : {}) });
const entity = (o: Partial<Record<MetricId, MetricValue>>) => new Proxy(o, { get: (t, k: string) => t[k as MetricId] ?? mv(null, 'not provided') }) as Record<MetricId, MetricValue>;

test('model 1.0.0 (legacy, kept for reproduction): percent relative to the baseline', () => {
  assert.equal(relativeV1(99, 100, 'lower'), 1);
  assert.equal(relativeV1(101, 100, 'lower'), -1);
  assert.equal(relativeV1(310, 300, 'higher')!.toFixed(4), '3.3333');
  assert.equal(relativeV1(-0.1, 0.2, 'lower'), null, 'negative values are not ratio scale');
});

test('model 1.0.0: weights must total 100 %; components missing for any entity are excluded for all; insufficient data', () => {
  const a = entity({ 'lap.time': mv(90), 'corner.time': mv(30), 'consistency.lapSD': mv(0.2) });
  const b = entity({ 'lap.time': mv(90.9), 'corner.time': mv(30.3), 'consistency.lapSD': mv(null, 'fewer than 5 clean laps') });
  assert.deepEqual(computeIndexV1([a, b], 0, { 'lap.time': 50, 'corner.time': 40 }), { status: 'invalid-weights', total: 90 });
  const r = computeIndexV1([a, b], 0, { 'lap.time': 50, 'corner.time': 30, 'consistency.lapSD': 20 });
  assert.equal(r.status, 'ok');
  if (r.status === 'ok') {
    assert.deepEqual(r.common, ['lap.time', 'corner.time']);
    assert.deepEqual(r.excluded, [{ id: 'consistency.lapSD', reason: 'fewer than 5 clean laps' }]);
    assert.equal(r.coverage, 0.8);
    assert.equal(r.scores[0].index, 0, 'the baseline scores 0 %');
    // (−1 % × 50 + −1 % × 30) / 80 = −1 %
    assert.equal(+r.scores[1].index.toFixed(6), -1);
    assert.equal(r.scores[1].components['consistency.lapSD'], undefined, 'never scored as zero');
  }
  const thin = computeIndexV1([a, b], 0, { 'lap.time': 20, 'consistency.lapSD': 80 });
  assert.equal(thin.status, 'insufficient');
  assert.equal(computeIndexV1([entity({}), entity({})], 0, { 'lap.time': 100 }).status, 'insufficient');
});

test('scores are reproducible and metric extraction reports missing data instead of zeros', () => {
  const facts: EntityFacts = { lapTime: 90, clean: Array.from({ length: 6 }, (_, i) => ({ time: 91 + i * 0.1, s1: 30, s2: 31, s3: 30 + i * 0.1, trap: 300 + i })), corners: null, topSpeed: 320, pattern: null, stints: null };
  const [m] = metricsFor([facts]);
  assert.equal(m['lap.time'].value, 90);
  assert.equal(m['corner.time'].value, null);
  assert.match(m['corner.time'].missing!, /no corner sections/);
  assert.equal(m['tyre.longRun'].missing, 'no stint data (race sessions only)');
  assert.ok(m['consistency.lapSD'].value! > 0);
  const short = metricsFor([{ ...facts, clean: facts.clean.slice(0, 4) }])[0];
  assert.equal(short['consistency.lapSD'].value, null);
  assert.match(short['consistency.lapSD'].missing!, /fewer than 5/);
  const run = () => computeIndexV1(metricsFor([facts, { ...facts, lapTime: 90.5, topSpeed: 318 }]), 0, { 'lap.time': 50, 'vehicle.top': 50 });
  assert.deepEqual(run(), run());
  const stints = metricsFor([{ ...facts, stints: [[95, 95.1, 95.2, 95.3, 95.4, 95.5, 95.6, 95.9, 96]] }])[0];
  assert.equal(stints['tyre.retention'].value!.toFixed(4), (95.9 / 95.1).toFixed(4));
});

test('model 1.0.0 validity: driver index only for the same car; different conditions are flagged unreliable', () => {
  const e = (team: string, session = 1, type = 'Race', year = 2026) => ({ name: team, team, circuit: 7, session, sessionType: type, year });
  assert.equal(validityV1('driver', [e('Red Bull'), e('McLaren')]).valid, false);
  assert.equal(validityV1('driver', [e('Red Bull'), e('Red Bull')]).valid, true);
  const x = validityV1('corner', [e('A'), e('B', 2, 'Qualifying')]);
  assert.equal(x.valid, true);
  assert.equal(x.reliable, false);
  assert.match(x.reasons.join(' '), /session types/);
  assert.deepEqual(parseWeights('corner', '50,25,25'), { 'corner.time': 50, 'corner.min': 25, 'corner.exit': 25 });
  assert.deepEqual(parseWeights('corner', 'bad'), { 'corner.time': 50, 'corner.min': 25, 'corner.exit': 25 });
  assert.equal(weightsParam('corner', { 'corner.time': 60, 'corner.min': 20, 'corner.exit': 20 }), '60,20,20');
});

test('model 2.0.0: performance ratios, never an invalid percentage, valid ranges instead of clamping', () => {
  assert.equal(ratio('lap.time', 99, 100)!.toFixed(6), (100 / 99).toFixed(6));
  // An SD three times the baseline: model 1.0 gave −200 %; the ratio is 1/3, i.e. −66.7 % of the baseline's performance.
  assert.equal(relativeV1(0.6, 0.2, 'lower')!.toFixed(6), '-200.000000');
  const r = ratio('consistency.lapSD', 0.6, 0.2)!;
  assert.equal(r.toFixed(6), (1 / 3).toFixed(6));
  assert.ok(asPercent(r) > -100);
  assert.equal(ratio('lap.time', 5, 90), null, 'a 5 s lap time is outside the valid range');
  const a = entity({ 'lap.time': mv(90), 'corner.time': mv(30), 'consistency.lapSD': mv(0.2) });
  const b = entity({ 'lap.time': mv(99), 'corner.time': mv(27.27), 'consistency.lapSD': mv(0.6) });
  const x = computeIndex([a, b], 0, { 'lap.time': 50, 'corner.time': 30, 'consistency.lapSD': 20 });
  assert.equal(x.status, 'ok');
  if (x.status === 'ok') {
    assert.equal(x.scores[0].ratio, 1, 'baseline = 1');
    // geometric mean: exp((50 ln(90/99) + 30 ln(30/27.27) + 20 ln(1/3)) / 100)
    const expect = Math.exp((50 * Math.log(90 / 99) + 30 * Math.log(30 / 27.27) + 20 * Math.log(1 / 3)) / 100);
    assert.ok(Math.abs(x.scores[1].ratio - expect) < 1e-12);
    assert.ok(x.scores[1].ratio > 0);
  }
  const bad = computeIndex([a, entity({ 'lap.time': mv(3), 'corner.time': mv(30), 'consistency.lapSD': mv(0.2) })], 0, { 'lap.time': 60, 'corner.time': 20, 'consistency.lapSD': 20 });
  assert.equal(bad.status, 'insufficient', 'out-of-range lap time is excluded, leaving 40 % coverage');
  if (bad.status === 'insufficient') assert.match(bad.excluded[0].reason, /outside the valid range 30–300 s/);
  assert.deepEqual(computeIndex([a, b], 0, { 'lap.time': 60 }), { status: 'invalid-weights', total: 60 });
});

test('model 2.0.0 compatibility: VALID, VALID WITH WARNINGS, NOT COMPARABLE, INSUFFICIENT DATA', () => {
  const e = (o: Partial<EntityContext> = {}): EntityContext => ({ name: 'X', team: 'T', circuit: 1, session: 9, sessionType: 'Race', year: 2026, compound: 'SOFT', samplingMs: 270, weather: { track: 40, rain: false }, ...o });
  assert.equal(compatibility('corner', [e(), e()]).status, 'VALID');
  const w = compatibility('corner', [e(), e({ compound: 'HARD', samplingMs: 400, weather: { track: 47, rain: true } })]);
  assert.equal(w.status, 'VALID WITH WARNINGS');
  assert.match(w.reasons.map(r => r.text).join(' '), /different tyre compounds.*|Track temperatures differ/);
  assert.ok(w.reasons.some(r => /sampling intervals differ/.test(r.text)));
  assert.equal(compatibility('corner', [e(), e({ circuit: 2 })]).status, 'NOT COMPARABLE');
  assert.equal(compatibility('driver', [e(), e({ team: 'U' })]).status, 'NOT COMPARABLE');
  assert.equal(compatibility('vehicle', [e(), e({ year: 2025 })]).status, 'NOT COMPARABLE', 'different regulations');
  assert.equal(compatibility('corner', [e(), e({ year: 2025 })]).status, 'VALID WITH WARNINGS');
  const thin = computeIndex([entity({}), entity({})], 0, { 'lap.time': 100 });
  assert.equal(indexStatus({ status: 'VALID' }, thin), 'INSUFFICIENT DATA');
  assert.equal(indexStatus({ status: 'NOT COMPARABLE' }, thin), 'NOT COMPARABLE');
});

test('0.7 review: zero, negative, NaN, infinite and out-of-range values are excluded for everyone, never scored or clamped', () => {
  const w = { 'lap.time': 50, 'corner.time': 50 };
  const ok = entity({ 'lap.time': mv(90), 'corner.time': mv(4) });
  for (const bad of [0, -4, Number.NaN, Number.POSITIVE_INFINITY, 1e9]) {
    const r = computeIndex([ok, entity({ 'lap.time': mv(91), 'corner.time': mv(bad) })], 0, w);
    assert.equal(r.status, 'ok', String(bad));
    if (r.status !== 'ok') continue;
    assert.deepEqual(r.common, ['lap.time'], `${bad}: corner.time left out for both entities`);
    assert.match(r.excluded[0].reason, /outside the valid range/);
    assert.ok(Number.isFinite(r.scores[1].ratio) && r.scores[1].ratio > 0);
  }
  const missing = computeIndex([ok, entity({ 'lap.time': mv(91), 'corner.time': mv(null, 'no car data') })], 0, w);
  assert.equal(missing.status, 'ok');
  if (missing.status === 'ok') assert.deepEqual(missing.excluded, [{ id: 'corner.time', reason: 'no car data' }]);
});

test('0.7 review: geometric mean behaviour — baseline is 1, gains and losses cancel in log terms, scale-free, bounded by the components', () => {
  const w = { 'lap.time': 50, 'corner.time': 50 };
  const base = entity({ 'lap.time': mv(100), 'corner.time': mv(10) });
  const mixed = entity({ 'lap.time': mv(50), 'corner.time': mv(20) }); // twice as fast on laps, half as fast in corners
  const r = computeIndex([base, mixed], 0, w);
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') return;
  assert.equal(r.scores[0].ratio, 1);
  assert.ok(Math.abs(r.scores[1].ratio - 1) < 1e-12, 'a ×2 gain and a ×2 loss with equal weights cancel exactly');
  const scaled = computeIndex([entity({ 'lap.time': mv(200), 'corner.time': mv(20) }), entity({ 'lap.time': mv(100), 'corner.time': mv(40) })], 0, w);
  if (scaled.status === 'ok') assert.ok(Math.abs(scaled.scores[1].ratio - r.scores[1].ratio) < 1e-12, 'units cancel: only ratios matter');
  const better = computeIndex([base, entity({ 'lap.time': mv(95), 'corner.time': mv(9) })], 0, w);
  if (better.status === 'ok') {
    const c = Object.values(better.scores[1].components) as number[];
    assert.ok(better.scores[1].ratio >= Math.min(...c) && better.scores[1].ratio <= Math.max(...c));
    assert.ok(asPercent(better.scores[1].ratio) > -100);
  }
  // Extreme but valid inputs stay finite.
  const extreme = computeIndex([entity({ 'lap.time': mv(30), 'corner.time': mv(0.5) }), entity({ 'lap.time': mv(300), 'corner.time': mv(300) })], 0, w);
  if (extreme.status === 'ok') { assert.ok(Number.isFinite(extreme.scores[1].ratio)); assert.ok(asPercent(extreme.scores[1].ratio) > -100); }
});

test('0.7 review: malformed weights from a configuration fall back to the defaults; totals other than 100 are refused', () => {
  for (const s of ['30,20,NaN,15,20', '30,20,-5,35,20', 'a,b,c,d,e', '100']) assert.deepEqual(parseWeights('driver', s), parseWeights('driver', null), s);
  const a = entity({ 'lap.time': mv(90) });
  assert.equal(computeIndex([a, a], 0, { 'lap.time': 99.5 }).status, 'invalid-weights');
});
