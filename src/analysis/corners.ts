// Corner analysis: corner sections on a reference lap and per-lap corner metrics, from car telemetry on a
// distance axis. Every definition below is documented in models.ts ('corner-analysis'); change both together.
import { distanceAt, interp, type LapTrace } from '../lib/telemetry.ts';
import { brakeValidated } from './telemetryQuality.ts';

export type CornerConfig = {
  /** Apex search window around the corner's mapped position (m). */
  searchBefore: number; searchAfter: number;
  /** Section boundaries relative to the apex (m). */
  entry: number; exit: number;
  /** Braking start is searched this far before the apex (m). */
  brakeWindow: number;
  /** Throttle thresholds (%). */
  throttleOn: number; fullThrottle: number;
  /** Full throttle is searched up to this far past the section exit (m). */
  fullSearch: number;
  /** Classification thresholds (km/h). */
  slowMax: number; fastMin: number; heavyBrake: number; accelGain: number;
};
export const CORNER_DEFAULTS: CornerConfig = {
  searchBefore: 150, searchAfter: 100, entry: 150, exit: 150, brakeWindow: 350, throttleOn: 20, fullThrottle: 98, fullSearch: 300,
  slowMax: 120, fastMin: 200, heavyBrake: 100, accelGain: 80,
};
/** URL/config keys for the thresholds, so they are saved with configurations and reports. */
export const CORNER_KEYS: Record<keyof CornerConfig, string> = {
  searchBefore: 'cwb', searchAfter: 'cwa', entry: 'cen', exit: 'cex', brakeWindow: 'cbw', throttleOn: 'cto', fullThrottle: 'cft', fullSearch: 'cfs',
  slowMax: 'cslow', fastMin: 'cfast', heavyBrake: 'cheavy', accelGain: 'caccel',
};
export function cornerConfig(get: (k: string) => string | null | undefined): CornerConfig {
  const c = { ...CORNER_DEFAULTS };
  for (const k of Object.keys(c) as (keyof CornerConfig)[]) {
    const v = Number(get(CORNER_KEYS[k]));
    if (get(CORNER_KEYS[k]) && Number.isFinite(v) && v >= 0) c[k] = v;
  }
  return c;
}
/** Only the thresholds that differ from the defaults, as config parameters. */
export const cornerParams = (c: CornerConfig) =>
  Object.fromEntries((Object.keys(c) as (keyof CornerConfig)[]).filter(k => c[k] !== CORNER_DEFAULTS[k]).map(k => [CORNER_KEYS[k], String(c[k])]));

export type MapCorner = { number: number; letter?: string; angle?: number; trackPosition: { x: number; y: number } };
export type Pt = { t: number; x: number; y: number };
export type Section = { id: string; label: string; source: 'map' | 'manual'; at: number; apex: number; entry: number; exit: number };

/** A lap whose distance is stretched by `scale`, so a comparison lap shares the reference lap's distance axis. */
export const scaled = (tr: LapTrace, scale: number): LapTrace => (scale === 1 ? tr : { ...tr, dist: tr.dist.map(d => d * scale), length: tr.length * scale });

/** Lowest speed sample inside [from, to]. */
function minSpeed(tr: LapTrace, from: number, to: number) {
  let best: { i: number; dist: number; speed: number } | null = null;
  tr.dist.forEach((d, i) => {
    const v = tr.speed[i];
    if (d >= from && d <= to && v !== null && (!best || v < best.speed)) best = { i, dist: d, speed: v };
  });
  return best as { i: number; dist: number; speed: number } | null;
}

/**
 * Where each published corner lies on the reference lap: the position sample nearest to the corner point,
 * converted to distance through its time. `pts` times are ms from the lap start.
 */
export function locateCorners(corners: MapCorner[], pts: Pt[], ref: LapTrace) {
  if (!pts.length) return [];
  return corners.map(c => {
    let best = Infinity, t = 0;
    for (const p of pts) { const d = (p.x - c.trackPosition.x) ** 2 + (p.y - c.trackPosition.y) ** 2; if (d < best) { best = d; t = p.t; } }
    const id = `${c.number}${c.letter ?? ''}`;
    return { id, label: `T${id}`, at: distanceAt(ref, t / 1000) };
  }).sort((a, b) => a.at - b.at);
}

/** Corner sections from the reference lap: apex = lowest speed near the corner, entry/exit at fixed offsets. */
export function cornerSections(located: { id: string; label: string; at: number }[], ref: LapTrace, c: CornerConfig): Section[] {
  return located.map(k => {
    const apex = minSpeed(ref, k.at - c.searchBefore, k.at + c.searchAfter)?.dist ?? k.at;
    return { ...k, source: 'map' as const, apex, entry: Math.max(0, apex - c.entry), exit: Math.min(ref.length, apex + c.exit) };
  });
}

/** A section chosen by hand as a distance range; the apex is still the lowest speed inside it. */
export function manualSection(from: number, to: number, ref: LapTrace, n = 1): Section | null {
  const a = Math.max(0, Math.min(from, to)), z = Math.min(ref.length, Math.max(from, to));
  if (z - a < 20) return null;
  const apex = minSpeed(ref, a, z)?.dist ?? (a + z) / 2;
  return { id: `M${n}`, label: `M${n}`, source: 'manual', at: apex, apex, entry: a, exit: z };
}

/** `source`: 'measured' = from the validated on/off brake channel; 'estimated' = from the speed trace (no usable brake channel). */
export type BrakeMetrics = { start: number; end: number; duration: number; startSpeed: number; endSpeed: number; decel: number | null; beforeApex: number; releaseBeforeApex: number; resolution: number; source: 'measured' | 'estimated' };
/** Options that change with the corner-analysis version; reports pass the version they were created with. */
/** estDecel only exists for validation studies (scripts/validate-real-08.ts); the app always uses EST_BRAKE_DECEL. */
export type CornerOptions = { estimateBraking: boolean; estDecel?: number };
export const CURRENT_CORNER_OPTIONS: CornerOptions = { estimateBraking: true };
/** Deceleration (m/s²) that marks estimated braking when no usable brake channel exists. */
export const EST_BRAKE_DECEL = 8;
export type ThrottleMetrics = { on: number; afterApex: number; full: number | null; timeToFull: number | null; progression: number | null };
export type CornerMetrics = {
  entrySpeed: number | null; minSpeed: number | null; apex: number | null; exitSpeed: number | null; gear: number | null;
  time: number | null; length: number;
  brake: BrakeMetrics | 'no channel' | 'none';
  throttle: ThrottleMetrics | 'no channel' | 'no lift' | 'not reached';
  /** Mean longitudinal acceleration from apex to exit (m/s²). */
  accel: number | null;
};

const at = (tr: LapTrace, ch: 'speed' | 'time', d: number) => (ch === 'time' ? interp(tr.dist, tr.time, d) : interp(tr.dist, tr.speed, d));
const has = (xs: (number | null)[]) => xs.some(v => v !== null);

/** Linear crossing of `level` between samples j-1 and j: distance and time. */
function crossing(tr: LapTrace, ys: (number | null)[], j: number, level: number) {
  const a = ys[j - 1] ?? level, b = ys[j] ?? level;
  const f = j > 0 && b !== a ? Math.min(1, Math.max(0, (level - a) / (b - a))) : 1;
  const k = Math.max(0, j - 1);
  return { dist: tr.dist[k] + f * (tr.dist[j] - tr.dist[k]), time: tr.time[k] + f * (tr.time[j] - tr.time[k]) };
}

/** Metrics of one lap through one section. `tr` must already be on the reference distance axis (see `scaled`). */
export function cornerMetrics(tr: LapTrace, s: Section, c: CornerConfig, opts: CornerOptions = CURRENT_CORNER_OPTIONS): CornerMetrics {
  const m = minSpeed(tr, s.entry, s.exit);
  const apex = m?.dist ?? null;
  const tIn = at(tr, 'time', s.entry), tOut = at(tr, 'time', s.exit);
  const inSection = tr.dist.map((d, i) => (d >= s.entry && d <= s.exit ? i : -1)).filter(i => i >= 0);
  const gears = inSection.map(i => tr.gear[i]).filter((g): g is number => g !== null);
  const out: CornerMetrics = {
    entrySpeed: at(tr, 'speed', s.entry), minSpeed: m?.speed ?? null, apex, exitSpeed: at(tr, 'speed', s.exit),
    gear: gears.length ? Math.min(...gears) : null, time: tIn !== null && tOut !== null ? tOut - tIn : null, length: s.exit - s.entry,
    brake: 'no channel', throttle: 'no channel', accel: null,
  };
  if (m && tOut !== null && out.exitSpeed !== null && tOut > tr.time[m.i]) out.accel = (out.exitSpeed - m.speed) / 3.6 / (tOut - tr.time[m.i]);
  if (!m) return out;

  // Braking: the last run of brake-on samples that starts before the apex and reaches into the search window.
  // Model 1.1: the channel must validate as on/off; without it, braking is estimated from the speed trace.
  const measured = opts.estimateBraking ? has(tr.brake) && brakeValidated(tr.brake) : has(tr.brake);
  if (!measured && opts.estimateBraking && m) {
    const dec = (i: number) => (i > 0 && tr.speed[i] !== null && tr.speed[i - 1] !== null && tr.time[i] > tr.time[i - 1] ? (tr.speed[i - 1]! - tr.speed[i]!) / 3.6 / (tr.time[i] - tr.time[i - 1]) : 0);
    let run: [number, number] | null = null;
    for (let i = 1; i < tr.dist.length && tr.dist[i] <= m.dist; i++) {
      if (dec(i) < (opts.estDecel ?? EST_BRAKE_DECEL)) continue;
      let j = i;
      while (j + 1 < tr.dist.length && dec(j + 1) >= (opts.estDecel ?? EST_BRAKE_DECEL)) j++;
      // At least two consecutive hard-deceleration intervals, so one noisy sample is not called braking.
      if (j > i && tr.dist[j] >= m.dist - c.brakeWindow) run = [i - 1, j];
      i = j;
    }
    out.brake = 'none';
    if (run) {
      const [i, j] = run, duration = tr.time[j] - tr.time[i], v0 = tr.speed[i]!, v1 = tr.speed[j]!;
      out.brake = { start: tr.dist[i], end: tr.dist[j], duration, startSpeed: v0, endSpeed: v1, decel: duration >= 0.3 && v0 > v1 ? (v0 - v1) / 3.6 / duration : null,
        beforeApex: m.dist - tr.dist[i], releaseBeforeApex: m.dist - tr.dist[j], resolution: i > 0 ? tr.dist[i] - tr.dist[i - 1] : 0, source: 'estimated' };
    }
  }
  if (measured) {
    out.brake = 'none';
    let run: [number, number] | null = null;
    for (let i = 0; i < tr.dist.length && tr.dist[i] <= m.dist; i++) {
      if ((tr.brake[i] ?? 0) <= 0) continue;
      let j = i;
      while (j + 1 < tr.dist.length && (tr.brake[j + 1] ?? 0) > 0) j++;
      if (tr.dist[j] >= m.dist - c.brakeWindow) run = [i, j];
      i = j;
    }
    if (run) {
      const [i, j] = run, duration = tr.time[j] - tr.time[i];
      const v0 = tr.speed[i] ?? m.speed, v1 = tr.speed[j] ?? m.speed;
      out.brake = {
        start: tr.dist[i], end: tr.dist[j], duration, startSpeed: v0, endSpeed: v1,
        // Deceleration from the speed trace; only over a real stop (≥ 0.3 s, speed falling).
        decel: duration >= 0.3 && v0 > v1 ? (v0 - v1) / 3.6 / duration : null,
        beforeApex: m.dist - tr.dist[i], releaseBeforeApex: m.dist - tr.dist[j],
        resolution: i > 0 ? tr.dist[i] - tr.dist[i - 1] : 0, source: 'measured',
      };
    }
  }

  // Throttle: first crossing of the "on" level after the lowest throttle in the corner, then of the "full" level.
  if (has(tr.throttle)) {
    const from = typeof out.brake === 'object' ? Math.min(out.brake.start, s.entry) : s.entry;
    let low = -1;
    tr.dist.forEach((d, i) => { if (d >= from && d <= s.exit && tr.throttle[i] !== null && (low < 0 || tr.throttle[i]! < tr.throttle[low]!)) low = i; });
    if (low < 0 || tr.throttle[low]! >= c.throttleOn) out.throttle = 'no lift';
    else {
      const limit = s.exit + c.fullSearch;
      let j = low;
      while (j < tr.dist.length && tr.dist[j] <= limit && (tr.throttle[j] ?? 0) < c.throttleOn) j++;
      if (j >= tr.dist.length || tr.dist[j] > limit) out.throttle = 'not reached';
      else {
        const on = crossing(tr, tr.throttle, j, c.throttleOn);
        let k = j;
        while (k < tr.dist.length && tr.dist[k] <= limit && (tr.throttle[k] ?? 0) < c.fullThrottle) k++;
        const full = k < tr.dist.length && tr.dist[k] <= limit ? crossing(tr, tr.throttle, k, c.fullThrottle) : null;
        const ttf = full ? full.time - on.time : null;
        out.throttle = { on: on.dist, afterApex: on.dist - m.dist, full: full?.dist ?? null, timeToFull: ttf, progression: ttf && ttf > 0 ? (c.fullThrottle - c.throttleOn) / ttf : null };
      }
    }
  }
  return out;
}

export type CornerClass = 'Slow corner' | 'Medium-speed corner' | 'High-speed corner' | 'Heavy braking zone' | 'Acceleration zone';
/** Classes from the reference lap's metrics and the configured thresholds. */
export function classify(m: CornerMetrics, c: CornerConfig): CornerClass[] {
  if (m.minSpeed === null) return [];
  const out: CornerClass[] = [m.minSpeed < c.slowMax ? 'Slow corner' : m.minSpeed < c.fastMin ? 'Medium-speed corner' : 'High-speed corner'];
  if (typeof m.brake === 'object' && m.brake.startSpeed - m.minSpeed >= c.heavyBrake) out.push('Heavy braking zone');
  if (m.exitSpeed !== null && m.exitSpeed - m.minSpeed >= c.accelGain) out.push('Acceleration zone');
  return out;
}

const diff = (a: number | null | undefined, b: number | null | undefined) => (typeof a === 'number' && typeof b === 'number' ? b - a : null);

/** Comparison minus reference for one section; positive time = comparison slower, positive brake = comparison brakes later. */
export function compareCorner(ref: CornerMetrics, cmp: CornerMetrics) {
  const rb = typeof ref.brake === 'object' ? ref.brake : null, cb = typeof cmp.brake === 'object' ? cmp.brake : null;
  const rt = typeof ref.throttle === 'object' ? ref.throttle : null, ct = typeof cmp.throttle === 'object' ? cmp.throttle : null;
  return {
    entry: diff(ref.entrySpeed, cmp.entrySpeed), min: diff(ref.minSpeed, cmp.minSpeed), exit: diff(ref.exitSpeed, cmp.exitSpeed),
    time: diff(ref.time, cmp.time),
    brakeLater: rb && cb ? cb.start - rb.start : null,
    brakeDuration: rb && cb ? cb.duration - rb.duration : null,
    throttleLater: rt && ct ? ct.on - rt.on : null,
    fullLater: rt?.full != null && ct?.full != null ? ct.full - rt.full : null,
  };
}

/** Speed difference (comparison − reference, km/h) over a section on a shared grid: mean and largest loss. */
export function speedLoss(grid: number[], ref: (number | null)[], cmp: (number | null)[], s: Section) {
  const d = grid.map((x, i) => (x >= s.entry && x <= s.exit && ref[i] !== null && cmp[i] !== null ? cmp[i]! - ref[i]! : null)).filter((v): v is number => v !== null);
  return d.length ? { mean: d.reduce((a, b) => a + b, 0) / d.length, worst: Math.min(...d), n: d.length } : null;
}
