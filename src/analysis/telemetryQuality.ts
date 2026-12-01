// Car-data quality before analysis: sampling metadata measured from the actual timestamps, and checks for gaps,
// duplicates, irregular intervals, invalid values, unit problems, session mismatches and lap coverage.
import type { CarSample, Lap } from '../data/f1/openf1.ts';
import { ms } from '../lib/format.ts';

export type SamplingStats = {
  samples: number; medianMs: number | null; minMs: number | null; maxMs: number | null; hz: number | null;
  gaps: number; gapMs: number; duplicates: number; cv: number | null;
  /** Time from the lap start to the first sample and from the last sample to the lap end (ms). */
  leadMs: number | null; trailMs: number | null;
};

/** Sampling statistics of the samples inside [start, end] (epoch ms). A gap is an interval over 2× the median and over 1 s. */
export function samplingStats(samples: { date: string }[], start: number, end: number): SamplingStats {
  const t = samples.map(s => ms(s.date)).filter(x => x >= start && x <= end).sort((a, b) => a - b);
  const d = t.slice(1).map((x, i) => x - t[i]);
  const pos = d.filter(x => x > 0).sort((a, b) => a - b);
  const median = pos.length ? pos[Math.floor(pos.length / 2)] : null;
  const mean = pos.length ? pos.reduce((a, b) => a + b, 0) / pos.length : null;
  const sd = pos.length > 1 && mean ? Math.sqrt(pos.reduce((a, b) => a + (b - mean) ** 2, 0) / (pos.length - 1)) : null;
  const gaps = median ? d.filter(x => x > Math.max(2 * median, 1000)) : [];
  return {
    samples: t.length, medianMs: median, minMs: pos[0] ?? null, maxMs: pos.at(-1) ?? null, hz: median ? 1000 / median : null,
    gaps: gaps.length, gapMs: gaps.reduce((a, b) => a + b, 0), duplicates: d.filter(x => x === 0).length, cv: sd !== null && mean ? sd / mean : null,
    leadMs: t.length ? t[0] - start : null, trailMs: t.length ? end - t.at(-1)! : null,
  };
}

/** The OpenF1 brake channel is documented as on/off (0 or 100); anything else means it cannot be trusted as brake input. */
export function brakeValidated(values: (number | null | undefined)[]): boolean {
  const xs = values.filter((v): v is number => typeof v === 'number');
  return xs.length > 0 && xs.filter(v => v === 0 || v === 100).length / xs.length >= 0.99;
}

export type QualityIssue = { check: string; severity: 'error' | 'warning' | 'info'; detail: string };

/**
 * Quality checks for one lap of car data. Errors make the lap unusable for analysis (no speed, wrong session or
 * driver, implausible units); warnings are shown before the analysis runs and recorded with reports.
 */
export function telemetryQuality(name: string, lap: Lap, samples: (CarSample & { session_key?: number; driver_number?: number })[], expected?: { session: number; driver: number }) {
  const issues: QualityIssue[] = [];
  const start = lap.date_start ? ms(lap.date_start) : null, end = start !== null && lap.lap_duration ? start + lap.lap_duration * 1000 : null;
  if (start === null || end === null) return { stats: null, issues: [{ check: 'Lap alignment', severity: 'error' as const, detail: `${name}: the lap has no start time or duration, so car data cannot be aligned to it.` }], brakeValid: false };
  const stats = samplingStats(samples, start, end);
  const inLap = samples.filter(s => ms(s.date) >= start && ms(s.date) <= end);
  if (expected && samples.some(s => (s.session_key !== undefined && s.session_key !== expected.session) || (s.driver_number !== undefined && s.driver_number !== expected.driver)))
    issues.push({ check: 'Session mismatch', severity: 'error', detail: `${name}: some samples belong to another session or driver.` });
  if (stats.gaps) issues.push({ check: 'Missing samples', severity: 'warning', detail: `${name}: ${stats.gaps} gap(s) totalling ${(stats.gapMs / 1000).toFixed(1)} s (intervals over 2× the median).` });
  if (stats.duplicates) issues.push({ check: 'Duplicate timestamps', severity: 'warning', detail: `${name}: ${stats.duplicates} sample(s) share a timestamp with the previous one.` });
  if (stats.cv !== null && stats.cv > 0.5) issues.push({ check: 'Irregular intervals', severity: 'warning', detail: `${name}: sampling intervals vary strongly (coefficient of variation ${stats.cv.toFixed(2)}).` });
  const bad = (k: keyof CarSample, ok: (v: number) => boolean) => inLap.filter(s => typeof s[k] === 'number' && !ok(s[k] as number)).length;
  const invalid = [
    ['speed', bad('speed', v => v >= 0 && v <= 400), '0–400 km/h'], ['throttle', bad('throttle', v => v >= 0 && v <= 100), '0–100 %'],
    ['n_gear', bad('n_gear', v => v >= 0 && v <= 8), '0–8'], ['rpm', bad('rpm', v => v >= 0 && v <= 20000), '0–20000'],
  ] as const;
  for (const [ch, n, range] of invalid) if (n) issues.push({ check: 'Invalid values', severity: 'warning', detail: `${name}: ${n} ${ch} value(s) outside ${range}.` });
  const brakeValid = brakeValidated(inLap.map(s => s.brake));
  if (inLap.some(s => typeof s.brake === 'number') && !brakeValid) issues.push({ check: 'Invalid values', severity: 'warning', detail: `${name}: brake values other than 0 and 100 found; the brake channel is not used, braking is estimated from speed.` });
  const speeds = inLap.map(s => s.speed).filter((v): v is number => typeof v === 'number');
  if (!speeds.length) issues.push({ check: 'Required columns', severity: 'error', detail: `${name}: no speed samples inside the lap.` });
  else if (Math.max(...speeds) < 120 && (lap.lap_duration ?? 0) > 50) issues.push({ check: 'Unit check', severity: 'error', detail: `${name}: the top speed on a timed lap is below 120 km/h, which suggests a unit or data problem.` });
  if ((stats.leadMs ?? 0) > 2000 || (stats.trailMs ?? 0) > 2000) issues.push({ check: 'Lap alignment', severity: 'warning', detail: `${name}: car data starts ${((stats.leadMs ?? 0) / 1000).toFixed(1)} s after the lap start or ends ${((stats.trailMs ?? 0) / 1000).toFixed(1)} s before its end; the edges are extended from the nearest sample.` });
  return { stats, issues, brakeValid };
}

/** One line describing the sampling resolution, for data checks and reports. */
export const samplingLine = (s: SamplingStats) => s.medianMs === null ? `${s.samples} samples` :
  `${s.samples} samples, median interval ${s.medianMs.toFixed(0)} ms (${s.hz!.toFixed(1)} Hz), range ${s.minMs!.toFixed(0)}–${s.maxMs!.toFixed(0)} ms, ${s.gaps} gap(s); resampled by linear interpolation onto a 5 m grid (gear and DRS stepped), no sub-sample precision implied.`;
