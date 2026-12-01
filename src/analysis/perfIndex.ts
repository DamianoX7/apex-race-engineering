// Engineering Performance Index: measured and derived metrics per entity (a driver's laps in one session),
// expressed as percent better or worse than a chosen baseline and combined with user weights.
// Only ratio-scale metrics with positive values are combined; anything else is shown but never scored.
import type { DataKind } from '../components/ui.tsx';
import { mean, median, sd } from '../lib/stats.ts';
import { aggregate } from './driverStyle.ts';
import type { CornerMetrics } from './corners.ts';

export type Category = 'Lap Time Performance' | 'Sector Performance' | 'Corner Performance' | 'Braking Performance' | 'Acceleration Performance' | 'Consistency' | 'Tyre Performance';
export const CATEGORIES: Category[] = ['Lap Time Performance', 'Sector Performance', 'Corner Performance', 'Braking Performance', 'Acceleration Performance', 'Consistency', 'Tyre Performance'];

export type MetricId = 'lap.time' | 'lap.median' | 'sector.s1' | 'sector.s2' | 'sector.s3' | 'corner.time' | 'corner.min' | 'corner.exit' | 'vehicle.top'
  | 'braking.decel' | 'braking.duration' | 'accel.ttf' | 'accel.exit' | 'consistency.lapSD' | 'consistency.sectorSD' | 'consistency.trapSD' | 'consistency.pattern'
  | 'tyre.longRun' | 'tyre.retention';
export type MetricDef = { id: MetricId; category: Category; name: string; formula: string; inputs: string; unit: string; better: 'lower' | 'higher'; kind: DataKind };

export const METRICS: MetricDef[] = [
  { id: 'lap.time', category: 'Lap Time Performance', name: 'Selected lap time', formula: 'lap_duration of the selected lap', inputs: 'OpenF1 laps', unit: 's', better: 'lower', kind: 'measured' },
  { id: 'lap.median', category: 'Lap Time Performance', name: 'Median clean lap', formula: 'median(clean lap times)', inputs: 'OpenF1 laps, race control (clean-lap filter)', unit: 's', better: 'lower', kind: 'statistical' },
  { id: 'sector.s1', category: 'Sector Performance', name: 'Best sector 1', formula: 'min(sector 1 of clean laps)', inputs: 'OpenF1 laps', unit: 's', better: 'lower', kind: 'measured' },
  { id: 'sector.s2', category: 'Sector Performance', name: 'Best sector 2', formula: 'min(sector 2 of clean laps)', inputs: 'OpenF1 laps', unit: 's', better: 'lower', kind: 'measured' },
  { id: 'sector.s3', category: 'Sector Performance', name: 'Best sector 3', formula: 'min(sector 3 of clean laps)', inputs: 'OpenF1 laps', unit: 's', better: 'lower', kind: 'measured' },
  { id: 'corner.time', category: 'Corner Performance', name: 'Time through corners', formula: 'Σ section time over corners measured for every entity', inputs: 'Selected lap car data, corner sections', unit: 's', better: 'lower', kind: 'derived' },
  { id: 'corner.min', category: 'Corner Performance', name: 'Mean minimum corner speed', formula: 'mean(minimum speed) over common corners', inputs: 'Selected lap car data, corner sections', unit: 'km/h', better: 'higher', kind: 'derived' },
  { id: 'corner.exit', category: 'Corner Performance', name: 'Mean corner exit speed', formula: 'mean(speed at section exit) over common corners', inputs: 'Selected lap car data, corner sections', unit: 'km/h', better: 'higher', kind: 'derived' },
  { id: 'vehicle.top', category: 'Acceleration Performance', name: 'Top speed on the selected lap', formula: 'max(speed samples of the lap)', inputs: 'Selected lap car data', unit: 'km/h', better: 'higher', kind: 'measured' },
  { id: 'braking.decel', category: 'Braking Performance', name: 'Mean deceleration while braking', formula: 'mean over common corners of (v_brake_start − v_brake_end) / 3.6 / braking duration', inputs: 'Car data speed and brake channels', unit: 'm/s²', better: 'higher', kind: 'derived' },
  { id: 'braking.duration', category: 'Braking Performance', name: 'Mean braking duration', formula: 'mean braking duration over common corners', inputs: 'Car data brake channel', unit: 's', better: 'lower', kind: 'derived' },
  { id: 'accel.ttf', category: 'Acceleration Performance', name: 'Mean time to full throttle', formula: 'mean over common corners of t(throttle ≥ full) − t(throttle ≥ on)', inputs: 'Car data throttle channel', unit: 's', better: 'lower', kind: 'derived' },
  { id: 'accel.exit', category: 'Acceleration Performance', name: 'Mean acceleration, apex to exit', formula: 'mean over common corners of (v_exit − v_apex) / 3.6 / (t_exit − t_apex)', inputs: 'Car data speed channel', unit: 'm/s²', better: 'higher', kind: 'derived' },
  { id: 'consistency.lapSD', category: 'Consistency', name: 'Lap-time SD', formula: 'sample SD of clean lap times (n ≥ 5)', inputs: 'OpenF1 laps, race control', unit: 's', better: 'lower', kind: 'statistical' },
  { id: 'consistency.sectorSD', category: 'Consistency', name: 'Mean sector-time SD', formula: 'mean of the three sector-time SDs over clean laps (n ≥ 5)', inputs: 'OpenF1 laps', unit: 's', better: 'lower', kind: 'statistical' },
  { id: 'consistency.trapSD', category: 'Consistency', name: 'Speed-trap SD', formula: 'sample SD of speed-trap speed over clean laps (n ≥ 5)', inputs: 'OpenF1 laps (st_speed)', unit: 'km/h', better: 'lower', kind: 'statistical' },
  { id: 'consistency.pattern', category: 'Consistency', name: 'Braking-point SD', formula: 'mean over corners of the SD of braking start across the steadiest 5-lap run', inputs: 'Car data of five consecutive clean laps', unit: 'm', better: 'lower', kind: 'statistical' },
  { id: 'tyre.longRun', category: 'Tyre Performance', name: 'Long-run pace', formula: 'median clean lap time in stints with ≥ 8 clean laps', inputs: 'OpenF1 laps, stints, race control', unit: 's', better: 'lower', kind: 'statistical' },
  { id: 'tyre.retention', category: 'Tyre Performance', name: 'Pace retention ratio', formula: 'median(last 3 clean laps) / median(first 3 clean laps) of the longest stint (≥ 8 clean laps)', inputs: 'OpenF1 laps, stints, race control', unit: 'ratio', better: 'lower', kind: 'statistical' },
];
export const metricDef = (id: MetricId) => METRICS.find(m => m.id === id)!;

export type IndexId = 'driver' | 'vehicle' | 'consistency' | 'corner' | 'tyre';
export const INDEXES: Record<IndexId, { name: string; components: Partial<Record<MetricId, number>>; note: string }> = {
  driver: { name: 'Driver Performance', components: { 'lap.time': 30, 'corner.time': 20, 'braking.decel': 15, 'accel.ttf': 15, 'consistency.lapSD': 20 }, note: 'Valid only between drivers of the same car: telemetry cannot separate driver and car effects.' },
  vehicle: { name: 'Vehicle Performance', components: { 'vehicle.top': 40, 'corner.min': 30, 'accel.exit': 30 }, note: 'Driver influence is included; compare each car’s fastest lap in the same session.' },
  consistency: { name: 'Lap Consistency', components: { 'consistency.lapSD': 40, 'consistency.sectorSD': 30, 'consistency.trapSD': 15, 'consistency.pattern': 15 }, note: 'Lower spread is better; traffic and tyre phases add spread that is not removed.' },
  corner: { name: 'Corner Performance', components: { 'corner.time': 50, 'corner.min': 25, 'corner.exit': 25 }, note: 'Same corner sections for every entity (defined on the baseline’s lap).' },
  tyre: { name: 'Tyre Performance', components: { 'tyre.longRun': 60, 'tyre.retention': 40 }, note: 'Race long runs only; fuel burn and track evolution are not removed.' },
};
/** An index is reported only when the components available for every entity carry at least this share of the weight. */
export const MIN_COVERAGE = 0.5;

export type MetricValue = { value: number | null; n: number; missing?: string };
export type EntityFacts = {
  lapTime: number | null;
  clean: { time: number; s1: number | null; s2: number | null; s3: number | null; trap: number | null }[];
  corners: CornerMetrics[] | null;
  topSpeed: number | null;
  pattern: { brakeSD: number | null; brakeCorners: number } | null;
  /** Clean lap times of each race stint, in lap order. */
  stints: number[][] | null;
};

const v = (value: number | null | undefined, n: number, missing: string): MetricValue => (typeof value === 'number' && Number.isFinite(value) ? { value, n } : { value: null, n, missing });

/** Metric values for every entity. Corner metrics use only corners measured for all entities. */
export function metricsFor(facts: EntityFacts[]): Record<MetricId, MetricValue>[] {
  const withCorners = facts.every(f => f.corners?.length) ? aggregate(facts.map(f => f.corners!)) : null;
  const cornerVal = (id: string, k: number, label: string): MetricValue => {
    const a = withCorners?.find(x => x.def.id === id);
    if (!a) return { value: null, n: 0, missing: 'no corner sections or no car data for every entity' };
    return v(a.values[k], a.common.length, `${label} not measurable in any corner common to every entity`);
  };
  return facts.map((f, k) => {
    const times = f.clean.map(c => c.time), n = times.length;
    const secs = (key: 's1' | 's2' | 's3') => f.clean.map(c => c[key]).filter((x): x is number => x !== null);
    const traps = f.clean.map(c => c.trap).filter((x): x is number => x !== null);
    const long = (f.stints ?? []).filter(s => s.length >= 8);
    const longest = long.reduce<number[] | null>((a, s) => (!a || s.length > a.length ? s : a), null);
    const sdOrMissing = (xs: number[], what: string) => (xs.length >= 5 ? v(sd(xs), xs.length, '') : { value: null, n: xs.length, missing: `${what}: fewer than 5 clean laps` });
    return {
      'lap.time': v(f.lapTime, 1, 'selected lap has no time'),
      'lap.median': n >= 3 ? v(median(times), n, '') : { value: null, n, missing: 'fewer than 3 clean laps' },
      'sector.s1': v(secs('s1').length ? Math.min(...secs('s1')) : null, secs('s1').length, 'no sector 1 times'),
      'sector.s2': v(secs('s2').length ? Math.min(...secs('s2')) : null, secs('s2').length, 'no sector 2 times'),
      'sector.s3': v(secs('s3').length ? Math.min(...secs('s3')) : null, secs('s3').length, 'no sector 3 times'),
      'corner.time': cornerVal('cornerTime', k, 'section time'),
      'corner.min': cornerVal('min', k, 'minimum speed'),
      'corner.exit': cornerVal('exit', k, 'exit speed'),
      'vehicle.top': v(f.topSpeed, 1, 'no car data for the selected lap'),
      'braking.decel': f.corners ? cornerVal('decel', k, 'deceleration') : { value: null, n: 0, missing: 'no car data' },
      'braking.duration': f.corners ? cornerVal('brakeDuration', k, 'braking duration') : { value: null, n: 0, missing: 'no car data' },
      'accel.ttf': f.corners ? cornerVal('timeToFull', k, 'time to full throttle') : { value: null, n: 0, missing: 'no car data' },
      'accel.exit': f.corners ? cornerVal('accel', k, 'acceleration') : { value: null, n: 0, missing: 'no car data' },
      'consistency.lapSD': sdOrMissing(times, 'lap times'),
      'consistency.sectorSD': (['s1', 's2', 's3'] as const).every(key => secs(key).length >= 5) ? v(mean((['s1', 's2', 's3'] as const).map(key => sd(secs(key))!)), Math.min(...(['s1', 's2', 's3'] as const).map(key => secs(key).length)), '') : { value: null, n: Math.min(...(['s1', 's2', 's3'] as const).map(key => secs(key).length)), missing: 'sector times: fewer than 5 clean laps' },
      'consistency.trapSD': sdOrMissing(traps, 'speed trap'),
      'consistency.pattern': f.pattern ? v(f.pattern.brakeSD, f.pattern.brakeCorners, 'braking points found in fewer than 3 laps of any corner') : { value: null, n: 0, missing: 'no run of 5 consecutive clean laps with car data' },
      'tyre.longRun': f.stints === null ? { value: null, n: 0, missing: 'no stint data (race sessions only)' } : long.length ? v(median(long.flat()), long.flat().length, '') : { value: null, n: 0, missing: 'no stint with 8 or more clean laps' },
      'tyre.retention': longest ? v(median(longest.slice(-3))! / median(longest.slice(0, 3))!, longest.length, '') : { value: null, n: 0, missing: f.stints === null ? 'no stint data (race sessions only)' : 'no stint with 8 or more clean laps' },
    };
  });
}

// ---- Model 1.0.0 (APEX 0.4). Kept unchanged so reports created with it reproduce exactly. ----

/** Model 1.0.0: percent better (+) or worse (−) than the baseline. Unbounded below −100 % for lower-is-better metrics. */
export function relativeV1(value: number, base: number, better: 'lower' | 'higher'): number | null {
  if (!(value > 0) || !(base > 0)) return null;
  return better === 'lower' ? ((base - value) / base) * 100 : ((value - base) / base) * 100;
}

export type IndexResultV1 =
  | { status: 'invalid-weights'; total: number }
  | { status: 'insufficient'; coverage: number; common: MetricId[]; excluded: { id: MetricId; reason: string }[] }
  | { status: 'ok'; coverage: number; common: MetricId[]; excluded: { id: MetricId; reason: string }[]; scores: { index: number; components: Partial<Record<MetricId, number>> }[] };

/**
 * Weighted mean of relative scores over the components available for every entity (and the baseline).
 * Components missing for any entity are excluded for all, never counted as zero; the remaining weights are
 * rescaled to 100 %. Below MIN_COVERAGE of the original weight the index is INSUFFICIENT DATA.
 */
export function computeIndexV1(values: Record<MetricId, MetricValue>[], baseline: number, weights: Partial<Record<MetricId, number>>): IndexResultV1 {
  const ids = Object.keys(weights) as MetricId[];
  const total = ids.reduce((a, id) => a + (weights[id] ?? 0), 0);
  if (Math.abs(total - 100) > 1e-6 || ids.some(id => (weights[id] ?? 0) < 0)) return { status: 'invalid-weights', total };
  const excluded: { id: MetricId; reason: string }[] = [];
  const common = ids.filter(id => {
    if (!weights[id]) return false;
    const missing = values.findIndex(e => e[id].value === null);
    if (missing >= 0) { excluded.push({ id, reason: values[missing][id].missing ?? 'missing' }); return false; }
    if (values.some(e => !(e[id].value! > 0))) { excluded.push({ id, reason: 'not a positive ratio-scale value' }); return false; }
    return true;
  });
  const coverage = common.reduce((a, id) => a + weights[id]!, 0) / 100;
  if (!common.length || coverage < MIN_COVERAGE || !values[baseline]) return { status: 'insufficient', coverage, common, excluded };
  const scores = values.map(e => {
    const components = Object.fromEntries(common.map(id => [id, relativeV1(e[id].value!, values[baseline][id].value!, metricDef(id).better)!])) as Partial<Record<MetricId, number>>;
    const index = common.reduce((a, id) => a + components[id]! * weights[id]!, 0) / (coverage * 100);
    return { index, components };
  });
  return { status: 'ok', coverage, common, excluded, scores };
}

export type EntityInfo = { name: string; team: string; circuit: number; session: number; sessionType: string; year: number };

/** Model 1.0.0: whether an index may compare these entities at all (valid) and whether conditions match (reliable). */
export function validityV1(id: IndexId, es: EntityInfo[], weatherNotes: string[] = []) {
  const reasons: string[] = [];
  let valid = true, reliable = true;
  if (new Set(es.map(e => e.circuit)).size > 1) { valid = false; reasons.push('Entities are from different circuits.'); }
  if (id === 'driver' && new Set(es.map(e => e.team)).size > 1) { valid = false; reasons.push('Different cars: driver and car effects cannot be separated, so the Driver Performance index is not computed.'); }
  if (new Set(es.map(e => e.year)).size > 1) { reliable = false; reasons.push('Different seasons: the layout, cars and tyres may differ.'); }
  if (new Set(es.map(e => e.sessionType)).size > 1) { reliable = false; reasons.push('Different session types: fuel loads and tyre use differ.'); }
  else if (new Set(es.map(e => e.session)).size > 1) { reliable = false; reasons.push('Different sessions: track conditions may differ.'); }
  if (weatherNotes.length) { reliable = false; reasons.push(...weatherNotes); }
  return { valid, reliable, reasons };
}

/** Default weights of an index, as a mutable copy. */
export const defaultWeights = (id: IndexId) => ({ ...INDEXES[id].components });

/** Weights from a config string "30,20,15,15,20" in component order; anything malformed gives the defaults. */
export function parseWeights(id: IndexId, s: string | null | undefined): Partial<Record<MetricId, number>> {
  const keys = Object.keys(INDEXES[id].components) as MetricId[];
  const xs = (s ?? '').split(',').map(Number);
  return xs.length === keys.length && xs.every(x => Number.isFinite(x) && x >= 0) ? Object.fromEntries(keys.map((k, i) => [k, xs[i]])) : defaultWeights(id);
}
export const weightsParam = (id: IndexId, w: Partial<Record<MetricId, number>>) => (Object.keys(INDEXES[id].components) as MetricId[]).map(k => w[k] ?? 0).join(',');

// ---- Model 2.0.0 (APEX 0.5). ----
// Each component is a performance ratio R = baseline / value (lower is better) or value / baseline (higher is
// better): R > 0 always, R = 1 is the baseline, R = 1.05 means 5 % better. The index is the weighted geometric
// mean of the ratios, so it stays positive and symmetric in log terms; the percent shown is (R − 1) × 100, which
// can never fall below −100 %. Values outside a metric's valid range are excluded with the reason, never clamped.

/** Plausible ranges of each metric (canonical units); anything outside is treated as invalid input. */
export const METRIC_RANGES: Record<MetricId, [number, number]> = {
  'lap.time': [30, 300], 'lap.median': [30, 300], 'sector.s1': [5, 150], 'sector.s2': [5, 150], 'sector.s3': [5, 150],
  'corner.time': [0.5, 300], 'corner.min': [20, 360], 'corner.exit': [20, 380], 'vehicle.top': [100, 400],
  'braking.decel': [1, 60], 'braking.duration': [0.05, 15], 'accel.ttf': [0.05, 15], 'accel.exit': [0.05, 25],
  'consistency.lapSD': [0.005, 60], 'consistency.sectorSD': [0.002, 30], 'consistency.trapSD': [0.01, 60], 'consistency.pattern': [0.05, 300],
  'tyre.longRun': [30, 300], 'tyre.retention': [0.8, 1.3],
};

/** Performance ratio against the baseline, or null when either value is outside the metric's valid range. */
export function ratio(id: MetricId, value: number, base: number): number | null {
  const [lo, hi] = METRIC_RANGES[id];
  if (!(value >= lo && value <= hi && base >= lo && base <= hi)) return null;
  return metricDef(id).better === 'lower' ? base / value : value / base;
}
export const asPercent = (r: number) => (r - 1) * 100;

export type IndexResult =
  | { status: 'invalid-weights'; total: number }
  | { status: 'insufficient'; coverage: number; common: MetricId[]; excluded: { id: MetricId; reason: string }[] }
  | { status: 'ok'; coverage: number; common: MetricId[]; excluded: { id: MetricId; reason: string }[]; scores: { ratio: number; components: Partial<Record<MetricId, number>> }[] };

/**
 * Weighted geometric mean of performance ratios over the components available, and inside their valid range, for
 * every entity and the baseline. Excluded components are listed with the reason and their weight is rescaled away;
 * below MIN_COVERAGE of the weight the result is INSUFFICIENT DATA.
 */
export function computeIndex(values: Record<MetricId, MetricValue>[], baseline: number, weights: Partial<Record<MetricId, number>>): IndexResult {
  const ids = Object.keys(weights) as MetricId[];
  const total = ids.reduce((a, id) => a + (weights[id] ?? 0), 0);
  if (Math.abs(total - 100) > 1e-6 || ids.some(id => (weights[id] ?? 0) < 0)) return { status: 'invalid-weights', total };
  const excluded: { id: MetricId; reason: string }[] = [];
  const common = ids.filter(id => {
    if (!weights[id]) return false;
    const missing = values.findIndex(e => e[id].value === null);
    if (missing >= 0) { excluded.push({ id, reason: values[missing][id].missing ?? 'missing' }); return false; }
    const [lo, hi] = METRIC_RANGES[id];
    if (values.some(e => !(e[id].value! >= lo && e[id].value! <= hi))) { excluded.push({ id, reason: `outside the valid range ${lo}–${hi} ${metricDef(id).unit}` }); return false; }
    return true;
  });
  const coverage = common.reduce((a, id) => a + weights[id]!, 0) / 100;
  if (!common.length || coverage < MIN_COVERAGE || !values[baseline]) return { status: 'insufficient', coverage, common, excluded };
  const scores = values.map(e => {
    const components = Object.fromEntries(common.map(id => [id, ratio(id, e[id].value!, values[baseline][id].value!)!])) as Partial<Record<MetricId, number>>;
    const log = common.reduce((a, id) => a + Math.log(components[id]!) * weights[id]!, 0) / (coverage * 100);
    return { ratio: Math.exp(log), components };
  });
  return { status: 'ok', coverage, common, excluded, scores };
}

export type CompatStatus = 'VALID' | 'VALID WITH WARNINGS' | 'NOT COMPARABLE';
export type IndexStatus = CompatStatus | 'INSUFFICIENT DATA';
export type EntityContext = EntityInfo & { compound: string | null; samplingMs: number | null; weather: { track: number; rain: boolean } | null };

/**
 * Whether entities can be compared by an index. Blocking: different circuits; different cars for the driver index;
 * different seasons (regulations) for the vehicle index. Warnings: season, session, session type, weather, tyre
 * compound of the selected lap, and car-data sampling interval (more than 25 % apart).
 */
export function compatibility(id: IndexId, es: EntityContext[]): { status: CompatStatus; reasons: { level: 'block' | 'warn'; text: string }[] } {
  const reasons: { level: 'block' | 'warn'; text: string }[] = [];
  const distinct = <T,>(xs: T[]) => new Set(xs).size > 1;
  if (distinct(es.map(e => e.circuit))) reasons.push({ level: 'block', text: 'Entities are from different circuits.' });
  if (id === 'driver' && distinct(es.map(e => e.team))) reasons.push({ level: 'block', text: 'Different cars: driver and car effects cannot be separated, so the Driver Performance index is not computed.' });
  if (distinct(es.map(e => e.year))) reasons.push(id === 'vehicle'
    ? { level: 'block', text: 'Different seasons: cars are built to different regulations, so vehicle performance is not comparable.' }
    : { level: 'warn', text: 'Different seasons: regulations, the layout, cars and tyres may differ.' });
  if (distinct(es.map(e => e.sessionType))) reasons.push({ level: 'warn', text: 'Different session types: fuel loads and tyre use differ.' });
  else if (distinct(es.map(e => e.session))) reasons.push({ level: 'warn', text: 'Different sessions: track conditions may differ.' });
  const w = es.map(e => e.weather).filter((x): x is { track: number; rain: boolean } => !!x);
  if (w.length === es.length && w.length > 1) {
    const t = w.map(x => x.track);
    if (Math.max(...t) - Math.min(...t) > 5) reasons.push({ level: 'warn', text: `Track temperatures differ by ${(Math.max(...t) - Math.min(...t)).toFixed(1)} °C.` });
    if (distinct(w.map(x => x.rain))) reasons.push({ level: 'warn', text: 'Rain was recorded for some selected laps but not others.' });
  } else if (w.length < es.length) reasons.push({ level: 'warn', text: 'Weather is unknown for some selected laps.' });
  if (id !== 'consistency') {
    const c = es.map(e => e.compound);
    if (c.some(x => x === null)) reasons.push({ level: 'warn', text: 'The tyre compound of some selected laps is unknown.' });
    else if (distinct(c)) reasons.push({ level: 'warn', text: `The selected laps use different tyre compounds (${[...new Set(c)].join(', ')}).` });
  }
  const sm = es.map(e => e.samplingMs).filter((x): x is number => x !== null);
  if (sm.length > 1 && Math.max(...sm) / Math.min(...sm) > 1.25) reasons.push({ level: 'warn', text: `Car-data sampling intervals differ (${Math.min(...sm).toFixed(0)}–${Math.max(...sm).toFixed(0)} ms), which affects braking and throttle points.` });
  return { status: reasons.some(r => r.level === 'block') ? 'NOT COMPARABLE' : reasons.length ? 'VALID WITH WARNINGS' : 'VALID', reasons };
}

/** Final status of an index: blocked comparisons first, then missing data, then warnings. */
export function indexStatus(c: { status: CompatStatus }, r: IndexResult): IndexStatus | 'invalid-weights' {
  if (c.status === 'NOT COMPARABLE') return 'NOT COMPARABLE';
  if (r.status === 'invalid-weights') return 'invalid-weights';
  if (r.status === 'insufficient') return 'INSUFFICIENT DATA';
  return c.status;
}
