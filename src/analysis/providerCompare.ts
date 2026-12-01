// Provider comparison (APEX 0.7): OpenF1 and a FastF1 export of the same F1 session, field by field. Both read Formula
// 1's live-timing feed, so agreement shows consistent processing, not independent validation. Nothing is merged:
// every output keeps the two providers' values apart, and values are only compared where both have them.
import { compareSources, type Comparison, type Field, type Rec } from './compare.ts';
import { errorMetrics, type Metrics } from './realValidation.ts';
import { median } from '../lib/stats.ts';
import { ms } from '../lib/format.ts';
import type { CarSample, Lap, RaceControl, Session, Stint, Weather } from '../data/f1/openf1.ts';
import type { FastF1Export, FSample } from '../data/f1/fastf1.ts';

export const PROVIDER_COMPARISON = { id: 'provider-comparison', version: '1.0.0' };
/** Largest time gap (s) at which a weather sample or a track-status event of one provider is paired with the other's. */
export const PAIR_WINDOW_S = 60;

/** The OpenF1 session an export describes: same year and session name, starting within a day of it. */
export function matchSession(sessions: Session[], x: FastF1Export['session']): Session | null {
  const t = ms(x.date);
  return sessions.find(s => s.year === x.year && s.session_name === x.name && Math.abs(ms(s.date_start) - t) < 86_400_000) ?? null;
}

export const LAP_FIELDS: Field[] = [
  { key: 'lapTime', label: 'Lap time', kind: 'number', unit: 's', tolerance: 0.0005 },
  { key: 's1', label: 'Sector 1', kind: 'number', unit: 's', tolerance: 0.0005 },
  { key: 's2', label: 'Sector 2', kind: 'number', unit: 's', tolerance: 0.0005 },
  { key: 's3', label: 'Sector 3', kind: 'number', unit: 's', tolerance: 0.0005 },
  { key: 'i1', label: 'Speed trap I1', kind: 'number', unit: 'km/h', tolerance: 0 },
  { key: 'i2', label: 'Speed trap I2', kind: 'number', unit: 'km/h', tolerance: 0 },
  { key: 'st', label: 'Speed trap ST', kind: 'number', unit: 'km/h', tolerance: 0 },
  { key: 'compound', label: 'Tyre compound', kind: 'text' },
  { key: 'tyreAge', label: 'Tyre age', kind: 'number', unit: 'laps', tolerance: 0 },
];

function openf1Laps(laps: Lap[], stints: Stint[]): Rec[] {
  return laps.map(l => {
    const st = stints.find(s => s.driver_number === l.driver_number && l.lap_number >= s.lap_start && l.lap_number <= (s.lap_end ?? Infinity));
    return { key: `${l.driver_number}:${l.lap_number}`, label: `#${l.driver_number} lap ${l.lap_number}`, values: {
      lapTime: l.lap_duration, s1: l.duration_sector_1, s2: l.duration_sector_2, s3: l.duration_sector_3, i1: l.i1_speed, i2: l.i2_speed, st: l.st_speed,
      compound: st?.compound ?? null, tyreAge: st && st.tyre_age_at_start !== null ? st.tyre_age_at_start + l.lap_number - st.lap_start : null } };
  });
}
function fastf1Laps(x: FastF1Export): Rec[] {
  return x.laps.filter(l => l.number !== null && l.lap !== null).map(l => ({ key: `${l.number}:${l.lap}`, label: `#${l.number} lap ${l.lap}`, values: {
    lapTime: l.lapTime, s1: l.s1, s2: l.s2, s3: l.s3, i1: l.i1, i2: l.i2, st: l.st, compound: l.compound, tyreAge: l.tyreLife } }));
}

export type FieldSummary = { key: string; label: string; unit?: string; openf1: number; fastf1: number; both: number; match: number; differ: number; diff: Metrics | null };
export type EventKind = 'Safety Car' | 'Virtual Safety Car' | 'Red flag';
export type ProviderComparison = {
  laps: Comparison; fields: FieldSummary[];
  /** Lap start time, FastF1 minus OpenF1 (s), over laps both providers timed. */
  lapStartOffset: Metrics;
  weather: { openf1: number; fastf1: number; paired: number; air: Metrics; track: Metrics; rainfallAgree: number | null };
  events: { kind: EventKind; openf1: string[]; fastf1: string[]; matched: number }[];
  warnings: string[];
};

const FF1_EVENT: Record<string, EventKind> = { '4': 'Safety Car', '6': 'Virtual Safety Car', '5': 'Red flag' };
function openf1Event(m: RaceControl): EventKind | null {
  if (m.flag === 'RED') return 'Red flag';
  if (m.category !== 'SafetyCar' || !/DEPLOYED/i.test(m.message)) return null;
  return /VIRTUAL/i.test(m.message) ? 'Virtual Safety Car' : 'Safety Car';
}

/** Pairs each time in a with the nearest unused time in b within the window. */
function pairCount(a: number[], b: number[], windowMs: number) {
  const used = new Set<number>();
  let n = 0;
  for (const t of a) {
    let best = -1;
    b.forEach((u, i) => { if (!used.has(i) && Math.abs(u - t) <= windowMs && (best < 0 || Math.abs(u - t) < Math.abs(b[best] - t))) best = i; });
    if (best >= 0) { used.add(best); n++; }
  }
  return n;
}

export function compareProviders(of1: { laps: Lap[]; stints: Stint[]; weather: Weather[]; raceControl: RaceControl[] }, x: FastF1Export): ProviderComparison {
  const a = openf1Laps(of1.laps, of1.stints), b = fastf1Laps(x);
  const laps = compareSources(a, b, LAP_FIELDS);
  const fields: FieldSummary[] = LAP_FIELDS.map(f => {
    const both = laps.rows.flatMap(r => r.cells.filter(c => c.field === f.key && c.a !== null && c.b !== null));
    return {
      key: f.key, label: f.label, unit: f.unit, openf1: a.filter(r => r.values[f.key] !== null).length, fastf1: b.filter(r => r.values[f.key] !== null).length,
      both: both.length, match: both.filter(c => c.status === 'MATCH').length, differ: both.filter(c => c.status === 'DIFFERENCE').length,
      diff: f.kind === 'number' ? errorMetrics(both.map(c => (c.b as number) - (c.a as number))) : null,
    };
  });

  const starts = new Map(of1.laps.filter(l => l.date_start).map(l => [`${l.driver_number}:${l.lap_number}`, ms(l.date_start!)]));
  const lapStartOffset = errorMetrics(x.laps.flatMap(l => {
    const t = starts.get(`${l.number}:${l.lap}`);
    return t !== undefined && l.start ? [(ms(l.start) - t) / 1000] : [];
  }));

  const ow = of1.weather.map(w => ({ ...w, t: ms(w.date) }));
  const pairs = x.weather.flatMap(w => {
    const t = ms(w.date);
    const near = ow.reduce<(typeof ow)[number] | null>((best, o) => (Math.abs(o.t - t) <= PAIR_WINDOW_S * 1000 && (!best || Math.abs(o.t - t) < Math.abs(best.t - t)) ? o : best), null);
    return near ? [{ f: w, o: near }] : [];
  });
  const rain = pairs.filter(p => p.f.rainfall !== null);
  const weather = {
    openf1: of1.weather.length, fastf1: x.weather.length, paired: pairs.length,
    air: errorMetrics(pairs.flatMap(p => (p.f.air === null ? [] : [p.f.air - p.o.air_temperature]))),
    track: errorMetrics(pairs.flatMap(p => (p.f.track === null ? [] : [p.f.track - p.o.track_temperature]))),
    rainfallAgree: rain.length ? rain.filter(p => p.f.rainfall === p.o.rainfall > 0).length / rain.length : null,
  };

  const events = (['Safety Car', 'Virtual Safety Car', 'Red flag'] as EventKind[]).map(kind => {
    const o = of1.raceControl.filter(m => openf1Event(m) === kind).map(m => m.date);
    const f = x.trackStatus.filter(s => s.date && s.status && FF1_EVENT[s.status] === kind).map(s => s.date!);
    return { kind, openf1: o, fastf1: f, matched: pairCount(f.map(ms), o.map(ms), PAIR_WINDOW_S * 1000) };
  });

  const warnings = [
    'Both providers read the same Formula 1 live-timing feed: agreement shows consistent processing, not independent validation.',
    'Tyre age: OpenF1 gives the age at the start of a stint (age on later laps is counted from it); FastF1 gives laps driven on the set. A constant offset is a definition difference, not a measurement error.',
    'Track status: FastF1 status codes (4 Safety Car, 6 Virtual Safety Car, 5 red flag) are compared with OpenF1 race-control messages, paired within 60 s.',
  ];
  if (x.synthetic) warnings.unshift('The FastF1 file is a SYNTHETIC test file: nothing here is evidence about real data.');
  if (laps.onlyA.length || laps.onlyB.length) warnings.push(`Laps in one provider only: ${laps.onlyA.length} OpenF1, ${laps.onlyB.length} FastF1. They are listed, not filled in.`);
  if (lapStartOffset.n && Math.abs(lapStartOffset.bias ?? 0) > 0.5) warnings.push(`Lap start times differ by ${lapStartOffset.bias!.toFixed(3)} s on average: the providers use different time references.`);
  return { laps, fields, lapStartOffset, weather, events, warnings };
}

export type ChannelDiff = { channel: string; unit: string; diff: Metrics };
export type TelemetryComparison = {
  openf1: { samples: number; hz: number | null }; fastf1: { samples: number; hz: number | null };
  /** FastF1 samples with an OpenF1 sample at the same time (±1 ms), and the nearest-sample offset, FastF1 minus OpenF1 (ms). */
  sameTime: number; offset: Metrics; channels: ChannelDiff[]; brakeAgree: number | null; drsAgree: number | null; warnings: string[];
};
const hz = (ts: number[]) => { const m = median(ts.slice(1).map((t, i) => t - ts[i]).filter(d => d > 0)); return m ? 1000 / m : null; };

/** Car data of one lap from both providers, compared only at identical timestamps: no interpolation or resampling. */
export function compareTelemetry(of1: CarSample[], ff1: FSample[]): TelemetryComparison {
  const o = of1.map(s => ({ ...s, t: ms(s.date) })).sort((p, q) => p.t - q.t), f = ff1.map(s => ({ ...s, t: ms(s.date) })).sort((p, q) => p.t - q.t);
  const offsets: number[] = [], pairs: [(typeof o)[number], (typeof f)[number]][] = [];
  let j = 0;
  for (const s of f) {
    while (j + 1 < o.length && Math.abs(o[j + 1].t - s.t) <= Math.abs(o[j].t - s.t)) j++;
    if (!o.length) break;
    offsets.push(s.t - o[j].t);
    if (Math.abs(s.t - o[j].t) <= 1) pairs.push([o[j], s]);
  }
  const ch = (channel: string, unit: string, get: (c: CarSample) => number | null, getF: (c: FSample) => number | null): ChannelDiff =>
    ({ channel, unit, diff: errorMetrics(pairs.flatMap(([p, q]) => { const u = get(p), v = getF(q); return u === null || v === null ? [] : [v - u]; })) });
  const brake = pairs.filter(([p, q]) => p.brake !== null && q.brake !== null), drs = pairs.filter(([p, q]) => p.drs !== null && q.drs !== null);
  const warnings = ['Brake: OpenF1 publishes 0 or 100, FastF1 true or false; compared as on/off. Neither is brake pressure.'];
  if (f.length && pairs.length < 0.9 * f.length) warnings.push(`Only ${pairs.length} of ${f.length} FastF1 samples have an OpenF1 sample at the same time; values are compared there only.`);
  return {
    openf1: { samples: o.length, hz: hz(o.map(s => s.t)) }, fastf1: { samples: f.length, hz: hz(f.map(s => s.t)) },
    sameTime: pairs.length, offset: errorMetrics(offsets),
    channels: [ch('Speed', 'km/h', c => c.speed, c => c.speed), ch('Throttle', '%', c => c.throttle, c => c.throttle), ch('Gear', '', c => c.n_gear, c => c.gear), ch('RPM', 'rpm', c => c.rpm, c => c.rpm)],
    brakeAgree: brake.length ? brake.filter(([p, q]) => (p.brake! > 0) === q.brake).length / brake.length : null,
    drsAgree: drs.length ? drs.filter(([p, q]) => p.drs === q.drs).length / drs.length : null,
    warnings,
  };
}
