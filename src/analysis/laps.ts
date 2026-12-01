// Lap-time statistics shared by the Lap Time Analysis tool and report reproduction.
import { lapIssues, type LapIssue } from '../data/f1/laps.ts';
import type { Driver, Lap, RaceControl } from '../data/f1/openf1.ts';
import { finite, linearFit, mad, mean, median, outliers, sd } from '../lib/stats.ts';

export const EXCLUSIONS: { key: string; issue: LapIssue; label: string }[] = [
  { key: 'lap1', issue: 'lap 1', label: 'Lap 1' },
  { key: 'out', issue: 'out-lap', label: 'Pit out-laps' },
  { key: 'in', issue: 'in-lap', label: 'Pit in-laps' },
  { key: 'sc', issue: 'SC/VSC', label: 'Safety Car / VSC laps' },
];

/** Settings of the lap statistics, read from URL/config strings with documented defaults. */
export type LapSettings = { k: number; exclude: Set<string>; from: number | null; to: number | null };
export function lapSettings(p: { get: (k: string) => string | null }): LapSettings {
  const ex = p.get('excl');
  return {
    k: Number(p.get('k')) > 0 ? Number(p.get('k')) : 3,
    exclude: new Set(ex === null ? EXCLUSIONS.map(e => e.key) : ex.split(',').filter(Boolean)),
    from: p.get('lapFrom') ? Number(p.get('lapFrom')) : null,
    to: p.get('lapTo') ? Number(p.get('lapTo')) : null,
  };
}

export type DriverLaps = { n: number; acr: string; laps: Lap[]; clean: Lap[]; outlier: Set<Lap>; issues: Map<Lap, LapIssue | null> };

export function summarise(laps: Lap[], drivers: Driver[], rc: RaceControl[], n: number, s: LapSettings, issues = lapIssues(laps, rc)): DriverLaps {
  const own = laps.filter(l => l.driver_number === n && (s.from === null || l.lap_number >= s.from) && (s.to === null || l.lap_number <= s.to)).sort((a, b) => a.lap_number - b.lap_number);
  const allowed = (i: LapIssue | null | undefined) => i === null || (i !== 'no time' && !EXCLUSIONS.some(e => e.issue === i && s.exclude.has(e.key)));
  const clean = own.filter(l => l.lap_duration && allowed(issues.get(l)));
  const flags = outliers(clean.map(l => l.lap_duration!), s.k);
  return { n, acr: drivers.find(d => d.driver_number === n)?.name_acronym ?? String(n), laps: own, clean, outlier: new Set(clean.filter((_, i) => flags[i])), issues };
}

export function lapStats(x: DriverLaps) {
  const steady = x.clean.filter(l => !x.outlier.has(l));
  const t = steady.map(l => l.lap_duration!);
  const timed = finite(x.laps.map(l => l.lap_duration));
  return {
    best: timed.length ? Math.min(...timed) : null,
    mean: mean(t), median: median(t), sd: sd(t), mad: mad(t),
    trend: linearFit(steady.map(l => l.lap_number), t)?.slope ?? null,
    outliers: x.outlier.size, clean: steady.length, timed: timed.length,
  };
}
