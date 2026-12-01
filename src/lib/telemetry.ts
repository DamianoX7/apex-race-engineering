// Distance-domain telemetry: integration, resampling onto a common grid and time delta. Championship-agnostic.

export type RawSample = { t: number; speed: number | null; throttle?: number | null; brake?: number | null; rpm?: number | null; gear?: number | null; drs?: number | null };
export const CHANNELS = ['speed', 'throttle', 'brake', 'rpm', 'gear', 'drs'] as const;
export type Channel = (typeof CHANNELS)[number];

/** A lap in its own frame: time (s) from the timed lap start and integrated distance (m). */
export type LapTrace = { time: number[]; dist: number[] } & Record<Channel, (number | null)[]> & { length: number; duration: number };

/**
 * Cut one lap out of continuous samples and integrate distance from speed (trapezoidal rule).
 * Samples are extended to the timed start and end with their nearest values, so every lap spans exactly
 * its official duration. Returns null when the lap has fewer than 10 samples with speed.
 */
export function lapTrace(samples: RawSample[], start: number, end: number): LapTrace | null {
  const inLap = samples.filter(s => s.t >= start && s.t <= end && typeof s.speed === 'number');
  if (inLap.length < 10) return null;
  const pts = [{ ...inLap[0], t: start }, ...inLap, { ...inLap[inLap.length - 1], t: end }];
  const trace: LapTrace = { time: [], dist: [], speed: [], throttle: [], brake: [], rpm: [], gear: [], drs: [], length: 0, duration: (end - start) / 1000 };
  let d = 0;
  pts.forEach((p, i) => {
    if (i) d += (((pts[i - 1].speed! + p.speed!) / 2) / 3.6) * ((p.t - pts[i - 1].t) / 1000);
    trace.time.push((p.t - start) / 1000);
    trace.dist.push(d);
    for (const c of CHANNELS) trace[c].push(p[c] ?? null);
  });
  trace.length = d;
  return trace;
}

/** Value of `ys` at `x`, linear between neighbours of a non-decreasing `xs`. */
export function interp(xs: number[], ys: (number | null)[], x: number, step = false): number | null {
  if (!xs.length) return null;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid; else hi = mid;
  }
  const a = ys[lo], b = ys[hi];
  if (step || a === null || b === null || xs[hi] === xs[lo]) return a;
  return a + ((b - a) * (x - xs[lo])) / (xs[hi] - xs[lo]);
}

export type GridLap = { time: (number | null)[] } & Record<Channel, (number | null)[]>;

/**
 * Resample a lap onto `grid` (m). `scale` stretches the lap's distance first, so a comparison lap can be
 * mapped onto the reference lap's length. Gear and DRS take the previous sample instead of interpolating.
 */
export function resample(lap: LapTrace, grid: number[], scale = 1): GridLap {
  const dist = lap.dist.map(d => d * scale);
  const out = { time: [] as (number | null)[] } as GridLap;
  out.time = grid.map(g => interp(dist, lap.time, g));
  for (const c of CHANNELS) out[c] = grid.map(g => interp(dist, lap[c], g, c === 'gear' || c === 'drs'));
  return out;
}

export const distanceGrid = (length: number, step = 5) => Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => i * step);

/** Reference and comparison laps on one grid, with the comparison scaled to the reference length. */
export function compareLaps(ref: LapTrace, cmp: LapTrace | null, step = 5) {
  const grid = distanceGrid(ref.length, step);
  const r = resample(ref, grid);
  const c = cmp ? resample(cmp, grid, ref.length / cmp.length) : null;
  const delta = c ? grid.map((_, i) => (c.time[i] !== null && r.time[i] !== null ? c.time[i]! - r.time[i]! : null)) : null;
  return { grid, ref: r, cmp: c, delta };
}

/** Distance (m) reached at time `t` (s) into the lap. */
export const distanceAt = (lap: LapTrace, t: number) => interp(lap.time, lap.dist, t) ?? 0;

/** Braking and throttle behaviour of one lap, from its grid samples. */
export function drivingStyle(lap: LapTrace) {
  let brakeTime = 0, fullThrottle = 0, zones = 0, decels: number[] = [];
  let zoneStart: number | null = null;
  for (let i = 1; i < lap.time.length; i++) {
    const dt = lap.time[i] - lap.time[i - 1];
    const braking = (lap.brake[i] ?? 0) > 0;
    if (braking) brakeTime += dt;
    if ((lap.throttle[i] ?? 0) >= 98) fullThrottle += dt;
    if (braking && zoneStart === null) zoneStart = i - 1;
    if (!braking && zoneStart !== null) {
      const v0 = lap.speed[zoneStart]!, v1 = lap.speed[i - 1]!, span = lap.time[i - 1] - lap.time[zoneStart];
      // Only real stops count: at least 20 km/h scrubbed over at least 0.3 s.
      if (v0 - v1 >= 20 && span >= 0.3) { zones++; decels.push((v0 - v1) / 3.6 / span / 9.81); }
      zoneStart = null;
    }
  }
  return {
    brakePct: (brakeTime / lap.duration) * 100,
    fullThrottlePct: (fullThrottle / lap.duration) * 100,
    brakingZones: zones,
    meanDecelG: decels.length ? decels.reduce((a, b) => a + b, 0) / decels.length : null,
    topSpeed: Math.max(...(lap.speed.filter(v => v !== null) as number[])),
  };
}
