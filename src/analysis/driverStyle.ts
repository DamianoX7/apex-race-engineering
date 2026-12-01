// Driver style comparison: corner metrics of several laps on the reference driver's distance axis, compared
// only over corners where every driver has the metric, and neutral statements above documented thresholds.
import type { LapTrace } from '../lib/telemetry.ts';
import { mean, sd } from '../lib/stats.ts';
import { cornerMetrics, CURRENT_CORNER_OPTIONS, scaled, type CornerConfig, type CornerMetrics, type CornerOptions, type Section } from './corners.ts';

/** Every lap's metrics in every section; traces are scaled to the first (reference) lap's length. */
export function sectionMetrics(traces: LapTrace[], sections: Section[], c: CornerConfig, refLength = traces[0]?.length ?? 0, opts: CornerOptions = CURRENT_CORNER_OPTIONS): CornerMetrics[][] {
  return traces.map(tr => { const s = scaled(tr, refLength / tr.length); return sections.map(sec => cornerMetrics(s, sec, c, opts)); });
}

const brake = (m: CornerMetrics) => (typeof m.brake === 'object' ? m.brake : null);
const thr = (m: CornerMetrics) => (typeof m.throttle === 'object' ? m.throttle : null);

export type StyleMetricId = 'brakeBeforeApex' | 'brakeDuration' | 'decel' | 'release' | 'throttleAfterApex' | 'timeToFull' | 'progression' | 'accel' | 'entry' | 'min' | 'exit' | 'cornerTime';
export const STYLE_METRICS: { id: StyleMetricId; group: 'Braking' | 'Acceleration' | 'Cornering'; label: string; unit: string; sum?: boolean; get: (m: CornerMetrics) => number | null | undefined }[] = [
  { id: 'brakeBeforeApex', group: 'Braking', label: 'Braking start before apex', unit: 'm', get: m => brake(m)?.beforeApex },
  { id: 'brakeDuration', group: 'Braking', label: 'Braking duration', unit: 's', get: m => brake(m)?.duration },
  { id: 'decel', group: 'Braking', label: 'Mean deceleration while braking', unit: 'm/s²', get: m => brake(m)?.decel },
  { id: 'release', group: 'Braking', label: 'Brake release before apex', unit: 'm', get: m => brake(m)?.releaseBeforeApex },
  { id: 'throttleAfterApex', group: 'Acceleration', label: 'Throttle application after apex', unit: 'm', get: m => thr(m)?.afterApex },
  { id: 'timeToFull', group: 'Acceleration', label: 'Time to full throttle', unit: 's', get: m => thr(m)?.timeToFull },
  { id: 'progression', group: 'Acceleration', label: 'Throttle progression', unit: '%/s', get: m => thr(m)?.progression },
  { id: 'accel', group: 'Acceleration', label: 'Acceleration, apex to exit', unit: 'm/s²', get: m => m.accel },
  { id: 'entry', group: 'Cornering', label: 'Corner entry speed', unit: 'km/h', get: m => m.entrySpeed },
  { id: 'min', group: 'Cornering', label: 'Minimum corner speed', unit: 'km/h', get: m => m.minSpeed },
  { id: 'exit', group: 'Cornering', label: 'Corner exit speed', unit: 'km/h', get: m => m.exitSpeed },
  { id: 'cornerTime', group: 'Cornering', label: 'Time through corners', unit: 's', sum: true, get: m => m.time },
];

/** Per metric: the corners where every lap has a value, and each lap's mean (or sum) over exactly those corners. */
export function aggregate(all: CornerMetrics[][]) {
  return STYLE_METRICS.map(def => {
    const n = all[0]?.length ?? 0;
    const common = Array.from({ length: n }, (_, k) => k).filter(k => all.every(ms => typeof def.get(ms[k]) === 'number'));
    const values = all.map(ms => {
      const xs = common.map(k => def.get(ms[k]) as number);
      return xs.length ? (def.sum ? xs.reduce((a, b) => a + b, 0) : mean(xs)) : null;
    });
    return { def, common, values };
  });
}

/** SD across laps of the braking start and minimum speed per corner, averaged over corners with ≥ 3 laps of data. */
export function patternConsistency(laps: LapTrace[], sections: Section[], c: CornerConfig, refLength: number, opts: CornerOptions = CURRENT_CORNER_OPTIONS) {
  if (laps.length < 3) return null;
  const ms = sectionMetrics(laps, sections, c, refLength, opts);
  const brakeSD: number[] = [], minSD: number[] = [];
  sections.forEach((_, k) => {
    const b = ms.map(l => brake(l[k])?.start).filter((v): v is number => typeof v === 'number');
    const v = ms.map(l => l[k].minSpeed).filter((x): x is number => x !== null);
    if (b.length >= 3) brakeSD.push(sd(b)!);
    if (v.length >= 3) minSD.push(sd(v)!);
  });
  return { laps: laps.length, brakeSD: mean(brakeSD), brakeCorners: brakeSD.length, minSpeedSD: mean(minSD), minCorners: minSD.length };
}

/** Smallest differences that are stated: below these, sampling and alignment error could explain the gap. */
export const STYLE_THRESHOLDS = { distance: 10, speed: 3, time: 0.05, lapSD: 0.05, minLaps: 5 };

export type Statement = { text: string; kind: 'derived' | 'statistical' };
type Fmt = { dist: (m: number) => string; speed: (kmh: number) => string };

/**
 * Neutral, data-backed statements comparing every driver with the reference (index 0). A per-corner difference
 * counts only when it exceeds the threshold and, for braking points, both laps' sample spacing at that point.
 */
export function styleSummary(names: string[], sections: Section[], all: CornerMetrics[][], lapSD: ({ sd: number | null; n: number } | null)[], fmt: Fmt): Statement[] {
  const out: Statement[] = [];
  const T = STYLE_THRESHOLDS;
  const tally = (j: number, get: (m: CornerMetrics) => number | null | undefined, thr: (a: CornerMetrics, b: CornerMetrics) => number) => {
    const rows = sections.map((s, k) => {
      const a = get(all[0][k]), b = get(all[j][k]);
      return typeof a === 'number' && typeof b === 'number' ? { s, d: b - a, thr: thr(all[0][k], all[j][k]) } : null;
    }).filter((r): r is { s: Section; d: number; thr: number } => !!r);
    const pos = rows.filter(r => r.d >= r.thr), neg = rows.filter(r => r.d <= -r.thr);
    const top = (xs: typeof rows) => xs.reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a));
    return { n: rows.length, rows, pos, neg, top };
  };
  for (let j = 1; j < names.length; j++) {
    const A = names[0], B = names[j];
    const br = tally(j, m => brake(m)?.start, (a, b) => Math.max(T.distance, brake(a)?.resolution ?? 0, brake(b)?.resolution ?? 0));
    // brake start of B minus A: positive = B brakes later = A brakes earlier.
    if (br.pos.length) { const t = br.top(br.pos); out.push({ kind: 'derived', text: `${A} begins braking earlier than ${B} in ${br.pos.length} of ${br.n} comparable corners (largest ${fmt.dist(t.d)} at ${t.s.label}).` }); }
    if (br.neg.length) { const t = br.top(br.neg); out.push({ kind: 'derived', text: `${B} begins braking earlier than ${A} in ${br.neg.length} of ${br.n} comparable corners (largest ${fmt.dist(-t.d)} at ${t.s.label}).` }); }
    const ft = tally(j, m => thr(m)?.full, () => T.distance);
    if (ft.neg.length) { const t = ft.top(ft.neg); out.push({ kind: 'derived', text: `${B} reaches full throttle earlier than ${A} in ${ft.neg.length} of ${ft.n} comparable corners (largest ${fmt.dist(-t.d)} at ${t.s.label}).` }); }
    if (ft.pos.length) { const t = ft.top(ft.pos); out.push({ kind: 'derived', text: `${A} reaches full throttle earlier than ${B} in ${ft.pos.length} of ${ft.n} comparable corners (largest ${fmt.dist(t.d)} at ${t.s.label}).` }); }
    const mv = tally(j, m => m.minSpeed, () => T.speed);
    if (mv.neg.length) { const t = mv.top(mv.neg); out.push({ kind: 'derived', text: `${A} maintains a higher minimum speed than ${B} in ${mv.neg.length} of ${mv.n} corners (largest ${fmt.speed(-t.d)} at ${t.s.label}).` }); }
    if (mv.pos.length) { const t = mv.top(mv.pos); out.push({ kind: 'derived', text: `${B} maintains a higher minimum speed than ${A} in ${mv.pos.length} of ${mv.n} corners (largest ${fmt.speed(t.d)} at ${t.s.label}).` }); }
    const ct = tally(j, m => m.time, () => 0);
    const sum = ct.rows.reduce((acc, r) => acc + r.d, 0);
    if (ct.n && Math.abs(sum) >= T.time) out.push({ kind: 'derived', text: `${sum > 0 ? A : B} is ${Math.abs(sum).toFixed(3)} s faster than ${sum > 0 ? B : A} through the ${ct.n} corners measured for both.` });
    const a = lapSD[0], b = lapSD[j];
    if (a?.sd != null && b?.sd != null && a.n >= T.minLaps && b.n >= T.minLaps && Math.abs(a.sd - b.sd) >= T.lapSD) {
      const [lo, hi] = a.sd < b.sd ? [A, B] : [B, A];
      out.push({ kind: 'statistical', text: `${lo} has a smaller lap-to-lap variation than ${hi} (SD ${Math.min(a.sd, b.sd).toFixed(3)} s vs ${Math.max(a.sd, b.sd).toFixed(3)} s over clean laps).` });
    }
  }
  return out;
}
