// Real-data validation of engineering models against independent references (APEX 0.7). Pure functions: the data
// comes from scripts/validate-real.ts, which records every result in private/data/real-validation.json; public index src/data/real-validation-public.json. Pass rules are
// fixed here, before any result is seen, and justified by the intended use of each model.
import { cornerMetrics, CORNER_DEFAULTS, type Section } from './corners.ts';
import { fitExponential, fitLinear, fitPiecewise, selectModel, type Fit } from './tyreModels.ts';
import { interp, type LapTrace } from '../lib/telemetry.ts';
import { mean, median } from '../lib/stats.ts';

export type Metrics = { n: number; mae: number | null; rmse: number | null; bias: number | null; p90: number | null; max: number | null };
export function errorMetrics(errors: number[]): Metrics {
  const e = errors.filter(Number.isFinite), a = e.map(Math.abs).sort((x, y) => x - y);
  if (!e.length) return { n: 0, mae: null, rmse: null, bias: null, p90: null, max: null };
  return { n: e.length, mae: mean(a), rmse: Math.sqrt(e.reduce((s, x) => s + x * x, 0) / e.length), bias: mean(e), p90: a[Math.min(a.length - 1, Math.ceil(0.9 * a.length) - 1)], max: a.at(-1)! };
}

/* ---------- Telemetry alignment against official sector times ---------- */

/** RMSE limit (s) at the official sector boundaries; the time-delta chart is meant to locate gains of 0.1 s. */
export const ALIGNMENT_RMSE_LIMIT = 0.1;
export type AlignmentLap = { id: string; trace: LapTrace; s1: number; s2: number };
/**
 * Each official sector boundary is a fixed timing loop. A lap's integrated distance at its official sector time should
 * be the same place on every lap; the session median of those distances stands for the loop. The error is the time the
 * telemetry needs to reach that distance minus the official cumulative sector time, i.e. the error the time-delta chart
 * would have at that point when laps of this session are compared.
 */
export function sectorAlignment(laps: AlignmentLap[]) {
  const at = (tr: LapTrace, t: number) => interp(tr.time, tr.dist, t);
  const d1 = laps.map(l => at(l.trace, l.s1)), d2 = laps.map(l => at(l.trace, l.s1 + l.s2));
  const D1 = median(d1.filter((x): x is number => x !== null)), D2 = median(d2.filter((x): x is number => x !== null));
  const rows = laps.map((l, i) => {
    const t1 = D1 === null ? null : interp(l.trace.dist, l.trace.time, D1), t2 = D2 === null ? null : interp(l.trace.dist, l.trace.time, D2);
    return { id: l.id, e1: t1 === null ? NaN : t1 - l.s1, e2: t2 === null ? NaN : t2 - (l.s1 + l.s2), dd1: d1[i] === null || D1 === null ? NaN : d1[i]! - D1, dd2: d2[i] === null || D2 === null ? NaN : d2[i]! - D2 };
  });
  const s1 = errorMetrics(rows.map(r => r.e1)), s2 = errorMetrics(rows.map(r => r.e2));
  return { rows, loops: { s1: D1, s2: D2 }, s1, s2, distance: { s1: errorMetrics(rows.map(r => r.dd1)), s2: errorMetrics(rows.map(r => r.dd2)) },
    passed: s1.n > 0 && s2.n > 0 && s1.rmse! <= ALIGNMENT_RMSE_LIMIT && s2.rmse! <= ALIGNMENT_RMSE_LIMIT };
}

/* ---------- Estimated braking against the measured brake channel ---------- */

/** Pass rule: estimated braking start within this many sample spacings of the measured start in ≥ 80 % of zones, ≥ 90 % detected. */
export const BRAKE_SPACINGS = 2, BRAKE_WITHIN_SHARE = 0.8, BRAKE_DETECTION_SHARE = 0.9;
export type BrakeZone = { lap: string; measuredStart: number; estimatedStart: number | null; spacing: number; errorM: number | null; errorS: number | null; speed: number };
/**
 * Braking zones are found from the measured on/off brake channel (≥ 30 km/h lost between the brake-on run and the
 * following minimum speed). Corner metrics are then computed twice over the same section: with the channel (MEASURED
 * BRAKE INPUT) and with the channel removed, which makes the app estimate braking from the speed trace (ESTIMATED BRAKING).
 */
export function brakingZones(lap: string, tr: LapTrace, estDecel?: number): BrakeZone[] {
  const out: BrakeZone[] = [];
  const noBrake: LapTrace = { ...tr, brake: tr.brake.map(() => null) };
  for (let i = 0; i < tr.dist.length; i++) {
    if ((tr.brake[i] ?? 0) <= 0) continue;
    let j = i;
    while (j + 1 < tr.dist.length && (tr.brake[j + 1] ?? 0) > 0) j++;
    let k = j;
    for (let x = j; x < tr.dist.length && tr.dist[x] <= tr.dist[j] + 300; x++) if (tr.speed[x] !== null && tr.speed[x]! < (tr.speed[k] ?? Infinity)) k = x;
    const v0 = tr.speed[i], vmin = tr.speed[k];
    if (v0 !== null && vmin !== null && v0 - vmin >= 30) {
      const apex = tr.dist[k];
      const s: Section = { id: `z${i}`, label: `zone at ${Math.round(apex)} m`, source: 'manual', at: apex, apex, entry: Math.max(0, apex - CORNER_DEFAULTS.entry), exit: apex + CORNER_DEFAULTS.exit };
      const m = cornerMetrics(tr, s, CORNER_DEFAULTS), e = cornerMetrics(noBrake, s, CORNER_DEFAULTS, { estimateBraking: true, estDecel });
      if (typeof m.brake === 'object' && m.brake.source === 'measured') {
        const est = typeof e.brake === 'object' ? e.brake.start : null;
        const spacing = i > 0 ? tr.dist[i] - tr.dist[i - 1] : m.brake.resolution;
        const tAt = (d: number) => interp(tr.dist, tr.time, d);
        out.push({ lap, measuredStart: m.brake.start, estimatedStart: est, spacing, errorM: est === null ? null : est - m.brake.start,
          errorS: est === null ? null : (tAt(est) ?? NaN) - (tAt(m.brake.start) ?? NaN), speed: v0 });
      }
    }
    i = Math.max(j, k);
  }
  return out;
}
export function brakingAgreement(zones: BrakeZone[]) {
  const detected = zones.filter(z => z.estimatedStart !== null);
  const within = detected.filter(z => Math.abs(z.errorM!) <= BRAKE_SPACINGS * Math.max(z.spacing, 1));
  const detection = zones.length ? detected.length / zones.length : 0, withinShare = detected.length ? within.length / detected.length : 0;
  return { zones: zones.length, detected: detected.length, detection, withinShare, metersError: errorMetrics(detected.map(z => z.errorM!)), secondsError: errorMetrics(detected.map(z => z.errorS!)),
    medianSpacing: median(zones.map(z => z.spacing)), passed: zones.length > 0 && detection >= BRAKE_DETECTION_SHARE && withinShare >= BRAKE_WITHIN_SHARE };
}

/* ---------- Tyre degradation: held-out laps of each stint ---------- */

export const HOLDOUT_SHARE = 0.4, MIN_STINT_LAPS = 17;
export type StintSeries = { id: string; compound: string; ages: number[]; times: number[] };
type ModelKey = 'baseline' | 'linear' | 'piecewise' | 'exponential' | 'selected';
/**
 * Calibration on the first 60 % of a stint's clean laps (in order), prediction of the remaining 40 %: no lap of the
 * validation part is used for fitting. The baseline assumes constant pace (calibration mean). Pass rule for the model
 * the app selects: lower error than the baseline in most stints and a positive median improvement; otherwise it adds no
 * information about how lap times evolve.
 */
export function tyreHoldout(stints: StintSeries[]) {
  const rows: { id: string; compound: string; n: number; mae: Partial<Record<ModelKey, number>>; rmse: Partial<Record<ModelKey, number>>; selected: string | null }[] = [];
  for (const s of stints) {
    if (s.ages.length < MIN_STINT_LAPS) continue;
    const cut = Math.floor(s.ages.length * (1 - HOLDOUT_SHARE));
    const [xa, ya, xb, yb] = [s.ages.slice(0, cut), s.times.slice(0, cut), s.ages.slice(cut), s.times.slice(cut)];
    const base = mean(ya)!;
    const sel = selectModel(xa, ya);
    const fits: Partial<Record<ModelKey, Fit | null>> = { linear: fitLinear(xa, ya), piecewise: fitPiecewise(xa, ya), exponential: fitExponential(xa, ya), selected: sel.selected };
    const mae: Partial<Record<ModelKey, number>> = {}, rmse: Partial<Record<ModelKey, number>> = {};
    const score = (k: ModelKey, predict: (x: number) => number) => { const m = errorMetrics(xb.map((x, i) => predict(x) - yb[i])); mae[k] = m.mae!; rmse[k] = m.rmse!; };
    score('baseline', () => base);
    for (const k of ['linear', 'piecewise', 'exponential', 'selected'] as const) { const f = fits[k]; if (f) score(k, f.predict); }
    rows.push({ id: s.id, compound: s.compound, n: s.ages.length, mae, rmse, selected: sel.selected?.model ?? null });
  }
  const summary = (k: ModelKey, subset = rows) => {
    const r = subset.filter(x => x.mae[k] !== undefined);
    const gain = r.map(x => x.mae.baseline! - x.mae[k]!);
    return { stints: r.length, medianMae: median(r.map(x => x.mae[k]!)), medianRmse: median(r.map(x => x.rmse[k]!)), winRate: r.length ? gain.filter(g => g > 0).length / r.length : null, medianGain: median(gain) };
  };
  const models = Object.fromEntries((['baseline', 'linear', 'piecewise', 'exponential', 'selected'] as const).map(k => [k, summary(k)])) as Record<ModelKey, ReturnType<typeof summary>>;
  const compounds = Object.fromEntries([...new Set(rows.map(r => r.compound))].map(c => {
    const subset = rows.filter(r => r.compound === c);
    return [c, { selected: summary('selected', subset), baseline: summary('baseline', subset) }];
  }));
  const s = models.selected;
  return { rows, models, compounds, passed: s.stints > 0 && (s.winRate ?? 0) > 0.5 && (s.medianGain ?? 0) > 0 };
}

/* ---------- Pit-lane time: OpenF1 against Jolpica ---------- */

/** Pass rule: ≥ 95 % of matched stops agree within 0.1 s, the precision the pit table displays. */
export const PIT_TOLERANCE = 0.1, PIT_SHARE = 0.95;
export function pitAgreement(a: { driver: number; lap: number; lane: number | null }[], b: { driver: number; lap: number; duration: number | null }[]) {
  const pairs = a.flatMap(x => { const y = b.find(z => z.driver === x.driver && z.lap === x.lap); return y && x.lane !== null && y.duration !== null ? [{ driver: x.driver, lap: x.lap, diff: x.lane - y.duration }] : []; });
  const within = pairs.filter(p => Math.abs(p.diff) <= PIT_TOLERANCE).length;
  return { openf1: a.length, jolpica: b.length, matched: pairs.length, withinShare: pairs.length ? within / pairs.length : 0, metrics: errorMetrics(pairs.map(p => p.diff)), pairs,
    passed: pairs.length > 0 && within / pairs.length >= PIT_SHARE };
}

/* ---------- APEX 0.8 studies: the three models that failed in 0.7 (rules fixed before the run) ---------- */

export type StudyLap = AlignmentLap & { car: string };
export type AlignMethod = 'raw' | 'scaled' | 'timeFraction';
/**
 * Loop positions and errors under three alignments: raw integrated distance (the 0.7 check), distance scaled to the
 * session median lap length (what the time-delta chart does: it scales the comparison lap to the reference lap's
 * length) and fraction of lap time. Pair errors (e_a − e_b at the same loop) show what a delta between two laps would
 * get wrong, split into laps of the same car and of different cars. Pass rule: the scaled method within the 0.7 limit
 * (RMSE ≤ 0.1 s) at both loops.
 */
export function alignmentStudy(laps: StudyLap[]) {
  const len = median(laps.map(l => l.trace.length))!;
  const errorsFor = (m: AlignMethod) => {
    const scale = (l: StudyLap) => (m === 'scaled' ? len / l.trace.length : 1);
    const pos = (l: StudyLap, t: number) => (m === 'timeFraction' ? t / l.trace.duration : (interp(l.trace.time, l.trace.dist, t) ?? NaN) * scale(l));
    const back = (l: StudyLap, p: number) => (m === 'timeFraction' ? p * l.trace.duration : interp(l.trace.dist, l.trace.time, p / scale(l)) ?? NaN);
    const L1 = median(laps.map(l => pos(l, l.s1)).filter(Number.isFinite)), L2 = median(laps.map(l => pos(l, l.s1 + l.s2)).filter(Number.isFinite));
    return laps.map(l => ({ car: l.car, e1: L1 === null ? NaN : back(l, L1) - l.s1, e2: L2 === null ? NaN : back(l, L2) - (l.s1 + l.s2) }));
  };
  const out = {} as Record<AlignMethod, { s1: Metrics; s2: Metrics; sameCar: Metrics; crossCar: Metrics }>;
  for (const m of ['raw', 'scaled', 'timeFraction'] as const) {
    const e = errorsFor(m), same: number[] = [], cross: number[] = [];
    for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) for (const k of ['e1', 'e2'] as const) (e[i].car === e[j].car ? same : cross).push(e[i][k] - e[j][k]);
    out[m] = { s1: errorMetrics(e.map(x => x.e1)), s2: errorMetrics(e.map(x => x.e2)), sameCar: errorMetrics(same), crossCar: errorMetrics(cross) };
  }
  const s = out.scaled;
  return { laps: laps.length, medianLength: len, lengthSpreadPct: laps.length ? ((Math.max(...laps.map(l => l.trace.length)) - Math.min(...laps.map(l => l.trace.length))) / len) * 100 : 0,
    methods: out, passed: s.s1.n > 0 && s.s2.n > 0 && s.s1.rmse! <= ALIGNMENT_RMSE_LIMIT && s.s2.rmse! <= ALIGNMENT_RMSE_LIMIT };
}

/** Error distribution (signed metres, estimate − measured) and the worst cases, for the braking-point record. */
export const BRAKE_BINS = [-Infinity, -100, -50, -20, -10, 10, 20, 50, 100, Infinity];
export function brakingDistribution(zones: BrakeZone[]) {
  const e = zones.filter(z => z.errorM !== null);
  const bins = BRAKE_BINS.slice(1).map((hi, i) => ({ from: BRAKE_BINS[i], to: hi, n: e.filter(z => z.errorM! >= BRAKE_BINS[i] && z.errorM! < hi).length }));
  const a = e.map(z => Math.abs(z.errorM!)).sort((x, y) => x - y), q = (p: number) => (a.length ? a[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)] : null);
  return { bins, absP50: q(0.5), absP90: q(0.9), absP95: q(0.95), undetected: zones.length - e.length,
    worst: [...e].sort((x, y) => Math.abs(y.errorM!) - Math.abs(x.errorM!)).slice(0, 10).map(z => ({ lap: z.lap, measured: Math.round(z.measuredStart), estimated: Math.round(z.estimatedStart!), errorM: Math.round(z.errorM!), speed: Math.round(z.speed) })) };
}
/** Calibration rule for a candidate threshold: the highest within-share on the calibration zones, ties to more detections. */
export function pickThreshold(byThreshold: { decel: number; agreement: ReturnType<typeof brakingAgreement> }[]) {
  return [...byThreshold].sort((a, b) => b.agreement.withinShare - a.agreement.withinShare || b.agreement.detection - a.agreement.detection)[0] ?? null;
}

/** Prediction horizons (laps after the last calibration lap) for the tyre record. */
export const TYRE_HORIZONS: [number, number][] = [[1, 3], [4, 6], [7, 10], [11, Infinity]];
/**
 * Chronological split as in 0.7 (first 60 % of a stint's clean laps fit, the rest predicted), errors grouped by how far
 * ahead each predicted lap is. Supported range (rule fixed before the run): the horizons, from the nearest out, in which
 * the selected model beats constant pace in more than half of the stints; it stops at the first horizon where it doesn't.
 */
export function tyreHorizons(stints: StintSeries[]) {
  const per = TYRE_HORIZONS.map(([lo, hi]) => ({ lo, hi, stints: 0, wins: 0, model: [] as number[], base: [] as number[] }));
  for (const s of stints) {
    if (s.ages.length < MIN_STINT_LAPS) continue;
    const cut = Math.floor(s.ages.length * (1 - HOLDOUT_SHARE));
    const xa = s.ages.slice(0, cut), ya = s.times.slice(0, cut), base = mean(ya)!, fit = selectModel(xa, ya).selected;
    if (!fit) continue;
    for (const b of per) {
      const idx = s.ages.map((a, i) => (i >= cut && a - xa[xa.length - 1] >= b.lo && a - xa[xa.length - 1] <= b.hi ? i : -1)).filter(i => i >= 0);
      if (!idx.length) continue;
      const m = mean(idx.map(i => Math.abs(fit.predict(s.ages[i]) - s.times[i])))!, c = mean(idx.map(i => Math.abs(base - s.times[i])))!;
      b.stints++; if (m < c) b.wins++; b.model.push(m); b.base.push(c);
    }
  }
  const rows = per.map(b => ({ horizon: `${b.lo}–${Number.isFinite(b.hi) ? b.hi : '∞'}`, stints: b.stints, winRate: b.stints ? b.wins / b.stints : null, medianMaeModel: median(b.model), medianMaeBaseline: median(b.base) }));
  let supported = 0;
  for (const [i, r] of rows.entries()) { if ((r.winRate ?? 0) > 0.5) supported = Number.isFinite(per[i].hi) ? per[i].hi : Infinity; else break; }
  return { rows, supportedLaps: supported, passed: supported >= TYRE_HORIZONS[0][1] };
}
