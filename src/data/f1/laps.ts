// Which F1 laps represent green-flag pace. Pace statistics use clean laps only; the reason is kept for display.
import { ms } from '../../lib/format.ts';
import type { Lap, RaceControl } from './openf1.ts';
import { neutralisedPeriods } from './replay.ts';

export type LapIssue = 'lap 1' | 'out-lap' | 'in-lap' | 'no time' | 'SC/VSC';

export function lapIssues(laps: Lap[], rc: RaceControl[]): Map<Lap, LapIssue | null> {
  const periods = neutralisedPeriods(rc);
  const outLaps = new Set(laps.filter(l => l.is_pit_out_lap).map(l => `${l.driver_number}:${l.lap_number}`));
  const out = new Map<Lap, LapIssue | null>();
  for (const l of laps) {
    let issue: LapIssue | null = null;
    if (!l.lap_duration || !l.date_start) issue = 'no time';
    else if (l.lap_number === 1) issue = 'lap 1';
    else if (l.is_pit_out_lap) issue = 'out-lap';
    else if (outLaps.has(`${l.driver_number}:${l.lap_number + 1}`)) issue = 'in-lap';
    else {
      const a = ms(l.date_start), b = a + l.lap_duration * 1000;
      if (periods.some(([from, to]) => a < to && b > from)) issue = 'SC/VSC';
    }
    out.set(l, issue);
  }
  return out;
}

export const byDriver = (laps: Lap[], n: number) => laps.filter(l => l.driver_number === n).sort((a, b) => a.lap_number - b.lap_number);

export const fastestLap = (laps: Lap[]) => laps.reduce<Lap | null>((b, l) => (l.lap_duration && (!b || l.lap_duration < b.lap_duration!) ? l : b), null);
