// Race replay model (ported from RACE-ENGINEERING-SYSTEM/race.js): OpenF1 rows in, pit-wall state at time t out.
import { ms } from '../../lib/format.ts';
import type { Driver, Interval, Lap, Pit, Position, RaceControl, Stint, Weather } from './openf1.ts';

type Timed<T> = T & { t: number };
const timed = <T extends { date: string }>(rows: T[]): Timed<T>[] => rows.map(r => ({ ...r, t: ms(r.date) })).sort((a, b) => a.t - b.t);

/** Index of the last item with .t <= t in a list sorted by .t, or -1. */
export function idx(list: { t: number }[], t: number): number {
  let lo = 0, hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) lo = mid + 1; else hi = mid - 1;
  }
  return hi;
}

export type ReplayDriver = Partial<Driver> & {
  driver_number: number; name_acronym: string;
  pos: Timed<Position>[]; gap: Timed<Interval>[]; pits: Timed<Pit>[]; stints: Stint[];
  laps: { n: number; t: number; dur: number | null }[]; outAt: number;
};

export type Feeds = {
  drivers: Driver[]; laps: Lap[]; position: Position[]; intervals: Interval[]; stints: Stint[];
  pit: Pit[]; race_control: RaceControl[]; weather: Weather[];
};

export type Race = ReturnType<typeof buildRace>;

export function buildRace(raw: Feeds) {
  const drivers = new Map<number, ReplayDriver>();
  const driver = (n: number) => {
    let d = drivers.get(n);
    if (!d) drivers.set(n, d = { driver_number: n, name_acronym: String(n), pos: [], gap: [], laps: [], stints: [], pits: [], outAt: Infinity });
    return d;
  };
  for (const d of raw.drivers) Object.assign(driver(d.driver_number), d);
  for (const r of timed(raw.position)) driver(r.driver_number).pos.push(r);
  for (const r of timed(raw.intervals)) driver(r.driver_number).gap.push(r);
  for (const r of timed(raw.pit)) driver(r.driver_number).pits.push(r);
  for (const s of raw.stints) driver(s.driver_number).stints.push(s);
  for (const l of raw.laps) if (l.date_start) driver(l.driver_number).laps.push({ n: l.lap_number, t: ms(l.date_start), dur: l.lap_duration });

  const laps: ReplayDriver['laps'] = [];
  for (const d of drivers.values()) {
    d.laps.sort((a, b) => a.t - b.t);
    d.stints.sort((a, b) => a.lap_start - b.lap_start);
    laps.push(...d.laps);
  }
  if (!laps.length) throw new Error('no lap timing for this session');
  const totalLaps = Math.max(...laps.map(l => l.n));
  const lightsOut = Math.min(...laps.map(l => l.t));
  const final = laps.filter(l => l.n === totalLaps).sort((a, b) => a.t - b.t)[0]; // the winner starts the last lap first
  const finish = final.t + (final.dur ?? 120) * 1000;
  for (const d of drivers.values()) {
    const last = d.laps.at(-1);
    // Finishers start their last lap within about a lap of the winner; anyone stopping well before that retired.
    d.outAt = !last ? -Infinity : last.t < final.t - 180e3 ? last.t + (last.dur ?? 90) * 1000 : Infinity;
  }
  return {
    drivers, totalLaps, lightsOut, finish,
    start: lightsOut - 10e3, end: finish + 120e3,
    rc: timed(raw.race_control.filter(m => m.message && m.flag !== 'BLUE')), // blue flags are half the feed and bury the decisions
    weather: timed(raw.weather),
  };
}

export type ReplayRow = {
  d: ReplayDriver; pos: number; lap: number; last: number | null; gap: Interval['gap_to_leader']; int: Interval['interval'];
  tyre: string | null; age: number | null; stops: number; inPit: boolean; out: boolean;
};

export function stateAt(race: Race, t: number) {
  const rows: ReplayRow[] = [...race.drivers.values()].map(d => {
    const li = idx(d.laps, t), lap = d.laps[li], n = lap?.n ?? 1;
    const done = lap?.dur && lap.t + lap.dur * 1000 <= t ? lap : d.laps[li - 1];
    const stint = d.stints.findLast(s => s.lap_start <= n) ?? d.stints[0];
    const pi = idx(d.pits, t), next = d.pits[pi + 1]; // pit rows are stamped at pit exit
    const g = d.gap[idx(d.gap, t)];
    return {
      d,
      pos: d.pos[idx(d.pos, t)]?.position ?? 99,
      lap: lap?.n ?? 0,
      last: done?.dur ?? null,
      gap: g?.gap_to_leader ?? null,
      int: g?.interval ?? null,
      tyre: stint?.compound ?? null,
      age: stint ? (stint.tyre_age_at_start ?? 0) + Math.max(0, n - stint.lap_start) : null,
      stops: pi + 1,
      inPit: !!next && t >= next.t - (next.pit_duration ?? 0) * 1000,
      out: t >= d.outAt,
    };
  }).sort((a, b) => Number(a.out) - Number(b.out) || a.pos - b.pos || a.d.driver_number - b.d.driver_number);
  return {
    rows,
    lap: Math.min(race.totalLaps, Math.max(0, ...rows.map(r => r.lap))),
    status: trackStatus(race.rc, t),
    weather: race.weather[idx(race.weather, t)] ?? race.weather[0],
    rc: idx(race.rc, t) + 1,
  };
}

export function trackStatus(rc: (Pick<RaceControl, 'message' | 'flag' | 'scope' | 'sector'> & { t: number })[], t: number): string {
  let status = 'GREEN';
  const yellow = new Set<number | null>();
  for (const m of rc) {
    if (m.t > t) break;
    if (m.message.startsWith('VIRTUAL SAFETY CAR')) {
      if (m.message.includes('DEPLOYED')) status = 'VSC';
      else if (m.message.includes('ENDING')) status = 'VSC ENDING';
    } else if (m.message.startsWith('SAFETY CAR')) {
      if (m.message.includes('DEPLOYED')) status = 'SC';
      else if (m.message.includes('IN THIS LAP')) status = 'SC IN THIS LAP';
    } else if (m.scope === 'Track') {
      if (m.flag === 'RED') status = 'RED FLAG';
      else if (m.flag === 'CHEQUERED') status = 'CHEQUERED';
      else if (m.flag === 'GREEN' || m.flag === 'CLEAR') { status = 'GREEN'; yellow.clear(); }
    } else if (m.scope === 'Sector') {
      if (m.flag === 'CLEAR') yellow.delete(m.sector);
      else if (m.flag?.includes('YELLOW')) yellow.add(m.sector);
    }
  }
  return status === 'GREEN' && yellow.size ? 'YELLOW' : status;
}

/**
 * Time ranges with a Safety Car or VSC on track, from race control. Used to keep neutralised laps out of
 * pace statistics. A period runs from DEPLOYED to the next TRACK CLEAR / green flag.
 */
export function neutralisedPeriods(rc: RaceControl[]): [number, number][] {
  const out: [number, number][] = [];
  let from: number | null = null;
  for (const m of [...rc].sort((a, b) => ms(a.date) - ms(b.date))) {
    const t = ms(m.date);
    if (/SAFETY CAR DEPLOYED/.test(m.message) || m.flag === 'RED') from ??= t;
    else if (from !== null && m.scope === 'Track' && (m.flag === 'CLEAR' || m.flag === 'GREEN')) { out.push([from, t]); from = null; }
  }
  if (from !== null) out.push([from, Infinity]);
  return out;
}
