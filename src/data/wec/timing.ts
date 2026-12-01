// Parser and derived analysis for official WEC timing CSV files (Al Kamel "Analysis" layout) that the user supplies.
// The parser accepts known column names only and refuses files it cannot read, listing what it found.
import { autoMap, columnIndex, parseCsv, type FieldKey, type ImportSettings } from '../../analysis/csv.ts';
import { median } from '../../lib/stats.ts';

export type TimingLap = {
  car: string; driver: string; lap: number; time: number | null; s1: number | null; s2: number | null; s3: number | null;
  elapsed: number | null; pitIn: boolean; pitTime: number | null; cls: string; team: string; manufacturer: string;
  topSpeed: number | null; flag: string | null;
};
export type TimingFile = { name: string; laps: TimingLap[]; cars: string[]; classes: string[]; columns: string[]; hasElapsed: boolean; datasetId?: string; /** Attribution to show with the laps and anything computed from them; set on loading, like datasetId. */ credit?: string };

/** "1:02:41.234" | "1:41.234" | "41.234" -> seconds; blanks and junk -> null. */
export function seconds(v: string | undefined): number | null {
  const s = v?.trim().replace(',', '.');
  if (!s) return null;
  const parts = s.split(':').map(Number);
  if (parts.some(p => Number.isNaN(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/**
 * `skip` holds original line numbers (from validation) left out of this processed copy; the text itself is never
 * changed. `settings` carries the delimiter and column mapping chosen at import.
 */
export function parseTiming(text: string, name: string, skip: ReadonlySet<number> = new Set(), settings: Partial<ImportSettings> = {}): TimingFile {
  const { header, rows } = parseCsv(text, settings.delimiter);
  if (!rows.length) throw new Error('The file has no data rows.');
  const mapping = settings.mapping ?? autoMap(header);
  const col = columnIndex(header, mapping);
  const missing = (['car', 'lap', 'time'] as const).filter(k => col[k] < 0).map(k => ({ car: 'NUMBER', lap: 'LAP_NUMBER', time: 'LAP_TIME' })[k]);
  if (col.driver < 0 && col.driverNo < 0) missing.push('DRIVER_NAME or DRIVER_NUMBER');
  if (missing.length) {
    throw new Error(`Not a recognised timing file: missing ${missing.join(', ')}. Columns found: ${header.filter(Boolean).slice(0, 30).join(', ')}`);
  }
  const laps: TimingLap[] = [];
  for (const row of rows) {
    if (skip.has(row.line)) continue;
    const at = (k: FieldKey) => (col[k] >= 0 ? row.cells[col[k]] : undefined);
    const lap = Number(at('lap'));
    const car = at('car');
    if (!car || !Number.isFinite(lap)) continue;
    laps.push({
      car, lap, driver: at('driver') || `Driver ${at('driverNo') || '?'}`,
      time: seconds(at('time')), s1: seconds(at('s1')), s2: seconds(at('s2')), s3: seconds(at('s3')),
      elapsed: seconds(at('elapsed')), pitIn: !!at('pitIn'), pitTime: seconds(at('pitTime')),
      cls: at('cls') ?? '', team: at('team') ?? '', manufacturer: at('manufacturer') ?? '',
      topSpeed: Number(at('topSpeed')) || null, flag: at('flag') || null,
    });
  }
  if (!laps.length) throw new Error('No laps could be read from the file.');
  laps.sort((a, b) => a.car.localeCompare(b.car, undefined, { numeric: true }) || a.lap - b.lap);
  return {
    name, laps, columns: header,
    cars: [...new Set(laps.map(l => l.car))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    classes: [...new Set(laps.map(l => l.cls).filter(Boolean))],
    hasElapsed: laps.some(l => l.elapsed !== null),
  };
}

export type Stint = {
  car: string; n: number; driver: string; laps: TimingLap[]; startLap: number; endLap: number;
  start: number | null; end: number | null; duration: number | null; best: number | null; clean: TimingLap[];
};

/** Green-flag laps: timed, not the out-lap or in-lap of a stint, and no caution flag at the finish line. */
export const isCaution = (l: TimingLap) => !!l.flag && !/^(GF|GREEN)$/i.test(l.flag);

/** A stint ends when a lap crosses the line in the pit lane or the next lap has another driver. */
export function stints(laps: TimingLap[]): Stint[] {
  const out: Stint[] = [];
  const byCar = new Map<string, TimingLap[]>();
  for (const l of laps) byCar.set(l.car, [...(byCar.get(l.car) ?? []), l]);
  for (const [car, own] of byCar) {
    let current: TimingLap[] = [];
    const close = () => {
      if (!current.length) return;
      const first = current[0], last = current[current.length - 1];
      const start = first.elapsed !== null && first.time !== null ? first.elapsed - first.time : null;
      const clean = current.filter((l, i) => l.time !== null && i > 0 && !(i === current.length - 1 && l.pitIn) && !isCaution(l));
      out.push({
        car, n: out.filter(s => s.car === car).length + 1, driver: first.driver, laps: current, startLap: first.lap, endLap: last.lap,
        start, end: last.elapsed, duration: start !== null && last.elapsed !== null ? last.elapsed - start : null,
        best: Math.min(...current.map(l => l.time ?? Infinity)) || null, clean,
      });
      current = [];
    };
    own.forEach((l, i) => {
      if (current.length && l.driver !== current[current.length - 1].driver) close();
      current.push(l);
      if (l.pitIn || i === own.length - 1) close();
    });
  }
  return out;
}

export type PitStop = { car: string; lap: number; duration: number | null; driverIn: string; driverOut: string | null; driverChange: boolean };

/** Stops from laps that cross the line in the pit lane. Duration is the pit-lane time from the in-lap or the lap after. */
export function pitStops(laps: TimingLap[]): PitStop[] {
  const out: PitStop[] = [];
  laps.forEach((l, i) => {
    if (!l.pitIn) return;
    const next = laps[i + 1]?.car === l.car ? laps[i + 1] : null;
    out.push({ car: l.car, lap: l.lap, duration: next?.pitTime ?? l.pitTime, driverIn: l.driver, driverOut: next?.driver ?? null, driverChange: !!next && next.driver !== l.driver });
  });
  return out;
}

export type DriverTotal = { car: string; driver: string; laps: number; drivingTime: number; best: number | null; stints: number };

export function driverTotals(laps: TimingLap[], st: Stint[]): DriverTotal[] {
  const map = new Map<string, DriverTotal>();
  for (const l of laps) {
    const k = `${l.car}|${l.driver}`;
    const d = map.get(k) ?? { car: l.car, driver: l.driver, laps: 0, drivingTime: 0, best: null, stints: 0 };
    d.laps++;
    d.drivingTime += l.time ?? 0;
    if (l.time !== null && (d.best === null || l.time < d.best)) d.best = l.time;
    map.set(k, d);
  }
  for (const s of st) { const d = map.get(`${s.car}|${s.driver}`); if (d) d.stints++; }
  return [...map.values()];
}

/** Class position of each car at each checkpoint (seconds of race time), ordered by laps done then time. */
export function classPositions(laps: TimingLap[], cars: string[], every: number): { t: number; pos: Record<string, number> }[] {
  const end = Math.max(...laps.filter(l => cars.includes(l.car)).map(l => l.elapsed ?? 0));
  const byCar = new Map(cars.map(c => [c, laps.filter(l => l.car === c && l.elapsed !== null)]));
  const out: { t: number; pos: Record<string, number> }[] = [];
  for (let t = every; t <= end + every; t += every) {
    const at = Math.min(t, end);
    const standing = cars.map(c => {
      const done = byCar.get(c)!.filter(l => l.elapsed! <= at);
      return { c, laps: done.length, last: done.at(-1)?.elapsed ?? Infinity };
    }).filter(s => s.laps).sort((a, b) => b.laps - a.laps || a.last - b.last);
    out.push({ t: at, pos: Object.fromEntries(standing.map((s, i) => [s.c, i + 1])) });
    if (at === end) break;
  }
  return out;
}

/* ---------- WEC race analysis (method wec-race-analysis 1.0.0, APEX 0.8); WEC-specific, no F1 assumptions ---------- */

export const WEC_RACE_ANALYSIS = { id: 'wec-race-analysis', version: '1.0.0' };
const quantile = (sorted: number[], p: number) => {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p, lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
};

export type PitLoss = { car: string; lap: number; driverChange: boolean; underCaution: boolean; inLap: number | null; outLap: number | null; reference: number | null; loss: number | null };
/**
 * Time lost per stop, ESTIMATED from lap times: in-lap + out-lap − 2 × the car's median clean green-flag lap. It holds
 * pit-lane transit, stationary time and the driver change together and is not a measured pit-lane time.
 */
export function pitLosses(laps: TimingLap[]): PitLoss[] {
  const ref = new Map<string, number | null>();
  for (const s of stints(laps)) ref.set(s.car, null);
  for (const car of ref.keys()) ref.set(car, median(stints(laps.filter(l => l.car === car)).flatMap(s => s.clean.map(l => l.time!))));
  return pitStops(laps).map(s => {
    const own = laps.filter(l => l.car === s.car), i = own.findIndex(l => l.lap === s.lap);
    const inL = own[i], outL = own[i + 1] ?? null, r = ref.get(s.car) ?? null;
    const inLap = inL?.time ?? null, outLap = outL?.time ?? null;
    return { car: s.car, lap: s.lap, driverChange: s.driverChange, underCaution: (!!inL && isCaution(inL)) || (!!outL && isCaution(outL)), inLap, outLap, reference: r, loss: inLap !== null && outLap !== null && r !== null ? inLap + outLap - 2 * r : null };
  });
}

export type StintSpread = { car: string; n: number; driver: string; laps: number; p10: number | null; median: number | null; p90: number | null; iqr: number | null };
/** Clean-lap distribution per stint (the wec-stints clean laps): 10th, 50th and 90th percentile and interquartile range. */
export function stintDistribution(st: Stint[]): StintSpread[] {
  return st.map(s => {
    const t = s.clean.map(l => l.time!).sort((a, b) => a - b), q1 = quantile(t, 0.25), q3 = quantile(t, 0.75);
    return { car: s.car, n: s.n, driver: s.driver, laps: t.length, p10: quantile(t, 0.1), median: quantile(t, 0.5), p90: quantile(t, 0.9), iqr: q1 !== null && q3 !== null ? q3 - q1 : null };
  });
}

export type CautionImpact = { green: { laps: number; median: number | null }; caution: { laps: number; median: number | null }; stops: number; stopsUnderCaution: number; medianLossGreen: number | null; medianLossCaution: number | null };
/** One car: timed laps behind a non-green flag at the line against green-flag laps, and stops made under caution. */
export function cautionImpact(laps: TimingLap[], car: string): CautionImpact {
  const own = laps.filter(l => l.car === car), timed = own.filter((l, i) => l.time !== null && !l.pitIn && !own[i - 1]?.pitIn);
  const g = timed.filter(l => !isCaution(l)).map(l => l.time!), c = timed.filter(isCaution).map(l => l.time!);
  const pl = pitLosses(own), under = pl.filter(p => p.underCaution);
  const losses = (xs: PitLoss[]) => median(xs.flatMap(p => (p.loss === null ? [] : [p.loss])));
  return { green: { laps: g.length, median: median(g) }, caution: { laps: c.length, median: median(c) }, stops: pl.length, stopsUnderCaution: under.length, medianLossGreen: losses(pl.filter(p => !p.underCaution)), medianLossCaution: losses(under) };
}
