// F1 pit stop analysis from OpenF1 pit records (F1 rules only: no refuelling since 2010, no driver changes; WEC stops
// are analysed separately from imported timing). Pit-lane time and stationary time are used exactly as published;
// a stop without a published stationary time shows DATA NOT AVAILABLE for it, never an estimate.
import type { Driver, Pit } from '../data/f1/openf1.ts';
import { median, sd } from '../lib/stats.ts';

export const LANE_RANGE: [number, number] = [8, 60], STATIONARY_RANGE: [number, number] = [1, 30];
export type PitRow = { driver: number; acronym: string; team: string; stop: number; lap: number; lane: number | null; stationary: number | null; flag: string | null };
export type TeamPit = { team: string; stops: number; laneMedian: number | null; laneSd: number | null; stationaryMedian: number | null; stationarySd: number | null; stationaryN: number; usedN: number };

export function pitAnalysis(pits: Pit[], drivers: Driver[]) {
  const who = new Map(drivers.map(d => [d.driver_number, d]));
  const count = new Map<number, number>();
  const rows: PitRow[] = [...pits].sort((a, b) => a.date.localeCompare(b.date)).map(p => {
    const n = (count.get(p.driver_number) ?? 0) + 1;
    count.set(p.driver_number, n);
    const lane = p.lane_duration ?? p.pit_duration ?? null, stationary = p.stop_duration ?? null;
    // Outside the ranges: red-flag stops, penalties, drive-throughs or long repairs; shown, but kept out of the statistics.
    const flag = lane !== null && (lane < LANE_RANGE[0] || lane > LANE_RANGE[1]) ? `pit-lane time outside ${LANE_RANGE[0]}–${LANE_RANGE[1]} s (red flag, penalty or repair?)`
      : stationary !== null && (stationary < STATIONARY_RANGE[0] || stationary > STATIONARY_RANGE[1]) ? `stationary time outside ${STATIONARY_RANGE[0]}–${STATIONARY_RANGE[1]} s` : null;
    const d = who.get(p.driver_number);
    return { driver: p.driver_number, acronym: d?.name_acronym ?? `#${p.driver_number}`, team: d?.team_name ?? 'Unknown team', stop: n, lap: p.lap_number, lane, stationary, flag };
  });
  const teams: TeamPit[] = [...new Set(rows.map(r => r.team))].map(team => {
    const own = rows.filter(r => r.team === team), used = own.filter(r => !r.flag);
    const lanes = used.map(r => r.lane).filter((x): x is number => x !== null), st = used.map(r => r.stationary).filter((x): x is number => x !== null);
    return { team, stops: own.length, usedN: used.length, laneMedian: median(lanes), laneSd: lanes.length >= 3 ? sd(lanes) : null, stationaryMedian: median(st), stationarySd: st.length >= 3 ? sd(st) : null, stationaryN: st.length };
  }).sort((a, b) => (a.stationaryMedian ?? Infinity) - (b.stationaryMedian ?? Infinity) || a.team.localeCompare(b.team));
  return { rows, teams, coverage: { stops: rows.length, lane: rows.filter(r => r.lane !== null).length, stationary: rows.filter(r => r.stationary !== null).length, flagged: rows.filter(r => r.flag).length } };
}
