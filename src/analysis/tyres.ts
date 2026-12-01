// Stint degradation fits shared by the Tyre Performance tool and report reproduction.
import type { LapIssue } from '../data/f1/laps.ts';
import type { Driver, Lap, Stint, Weather } from '../data/f1/openf1.ts';
import { ms } from '../lib/format.ts';
import { linearFit, median, outliers } from '../lib/stats.ts';
import { MEASURED_UNCERTAINTY } from './models.ts';
import type { Fit } from './tyreModels.ts';

export type StintFit = {
  driver: number; acr: string; stint: Stint; laps: Lap[]; used: { age: number; lap: number; time: number }[];
  slope: number | null; r2: number | null; medianLap: number | null; trackTemp: [number, number] | null;
};

/**
 * Least-squares slope of lap time vs tyre age per stint over clean, non-outlier laps. `fuel` (s/lap) adds back the
 * gain from burning fuel since the stint started. Needs 4 laps for a slope. Track temperature 0 is a sensor gap.
 */
export function fitStints(src: { laps: Lap[]; drivers: Driver[] }, issues: Map<Lap, LapIssue | null>, stints: Stint[], weather: Weather[], fuel: number): StintFit[] {
  return stints.filter(s => s.lap_end !== null).map(stint => {
    const laps = src.laps.filter(l => l.driver_number === stint.driver_number && l.lap_number >= stint.lap_start && l.lap_number <= stint.lap_end!).sort((a, c) => a.lap_number - c.lap_number);
    const clean = laps.filter(l => issues.get(l) === null);
    const flags = outliers(clean.map(l => l.lap_duration!));
    const used = clean.filter((_, i) => !flags[i]).map(l => ({ age: (stint.tyre_age_at_start ?? 0) + l.lap_number - stint.lap_start, lap: l.lap_number, time: l.lap_duration! + fuel * (l.lap_number - stint.lap_start) }));
    const fit = used.length >= 4 ? linearFit(used.map(u => u.age), used.map(u => u.time)) : null;
    const timed = laps.filter(l => l.date_start);
    const from = timed[0]?.date_start ? ms(timed[0].date_start) : null, to = timed.at(-1)?.date_start ? ms(timed.at(-1)!.date_start!) : null;
    const temps = from !== null && to !== null ? weather.filter(w => { const t = ms(w.date); return t >= from && t <= to && w.track_temperature > 0; }).map(w => w.track_temperature) : [];
    return {
      driver: stint.driver_number, acr: src.drivers.find(d => d.driver_number === stint.driver_number)?.name_acronym ?? String(stint.driver_number),
      stint, laps, used, slope: fit?.slope ?? null, r2: fit?.r2 ?? null, medianLap: median(used.map(u => u.time)),
      trackTemp: temps.length ? [Math.min(...temps), Math.max(...temps)] : null,
    };
  });
}

/**
 * A lap time predicted from a stint fit, only inside the range the 0.8 validation supports (up to
 * MEASURED_UNCERTAINTY.tyreSupportedAhead laps after the last fitted lap). Further out the answer is NOT SUPPORTED,
 * never a number; without a fit it is INSUFFICIENT DATA.
 */
export function predictAhead(fit: Fit | null, lastAge: number, ahead: number): { status: 'ESTIMATED' | 'NOT SUPPORTED' | 'INSUFFICIENT DATA'; value: number | null } {
  if (!fit) return { status: 'INSUFFICIENT DATA', value: null };
  if (ahead < 1 || ahead > MEASURED_UNCERTAINTY.tyreSupportedAhead) return { status: 'NOT SUPPORTED', value: null };
  return { status: 'ESTIMATED', value: fit.predict(lastAge + ahead) };
}
