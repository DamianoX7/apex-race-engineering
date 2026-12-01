// Shared computations of the corner, driver-style and performance-index tools: the pages and the report
// runners call the same functions on the same stored inputs, so reports reproduce exactly.
import type { CarSample, Driver, Lap, LocationSample, RaceControl, Stint, Weather } from '../data/f1/openf1.ts';
import { lapIssues } from '../data/f1/laps.ts';
import { ms } from '../lib/format.ts';
import { mean, outliers, sd } from '../lib/stats.ts';
import { compareLaps, distanceGrid, lapTrace, resample, type LapTrace } from '../lib/telemetry.ts';
import { cornerMetrics, cornerSections, CURRENT_CORNER_OPTIONS, EST_BRAKE_DECEL, locateCorners, manualSection, scaled, type CornerConfig, type CornerOptions, type MapCorner, type Pt, type Section } from './corners.ts';
import { patternConsistency, sectionMetrics } from './driverStyle.ts';
import { validateF1CarData } from './validation.ts';
import { samplingLine, telemetryQuality } from './telemetryQuality.ts';
import type { EntityContext, EntityFacts, EntityInfo } from './perfIndex.ts';

export type LapSamples = { lap: Lap; samples: CarSample[] };
export type TrackStatusInfo = { status: 'live' | 'cached' | 'unavailable' | 'failed'; retrievedAt: string | null; warnings: string[] };
export type CornerInputs = { ref: LapSamples & { loc: LocationSample[]; session: number }; cmp: (LapSamples & { session: number }) | null; corners: MapCorner[] | null; layoutYear: number | null; rotation?: number | null; trackStatus?: TrackStatusInfo };
export type SlotData = LapSamples & {
  session: number; sessionType: string; year: number; circuit: number; event: string; driver: Driver | null;
  /** This driver's laps in the session, the session's race control messages, stints (races only) and weather. */
  laps: Lap[]; raceControl: RaceControl[]; stints: Stint[] | null; weather: Weather[];
  /** The steadiest five consecutive clean laps and their car data, for driving-pattern consistency. */
  run: { laps: Lap[]; samples: CarSample[] } | null;
};
export type SlotInputs = { loc: LocationSample[]; corners: MapCorner[] | null; layoutYear: number | null; rotation?: number | null; trackStatus?: TrackStatusInfo; slots: SlotData[] };

export function traceOf(x: LapSamples): LapTrace | null {
  if (!x.lap.date_start || !x.lap.lap_duration) return null;
  const start = ms(x.lap.date_start);
  return lapTrace(x.samples.map(c => ({ t: ms(c.date), speed: c.speed, throttle: c.throttle, brake: c.brake, rpm: c.rpm, gear: c.n_gear, drs: c.drs })), start, start + x.lap.lap_duration * 1000);
}

/** Position samples of a lap in ms from its start. Samples at (0,0) are gaps in the feed, not a location. */
export function lapPoints(lap: Lap, loc: LocationSample[]): Pt[] {
  if (!lap.date_start || !lap.lap_duration) return [];
  const a = ms(lap.date_start), len = lap.lap_duration * 1000;
  return loc.map(l => ({ t: ms(l.date) - a, x: l.x, y: l.y })).filter(p => p.t >= 0 && p.t <= len && (p.x || p.y));
}

/** "from-to;from-to" distance ranges entered by hand. */
export const parseManual = (s: string | null | undefined): [number, number][] =>
  (s ?? '').split(';').map(r => r.split('-').map(Number)).filter(r => r.length === 2 && r.every(Number.isFinite)) as [number, number][];

/** Corner sections on the reference lap: published corners when position data allows, plus manual ranges. */
export function buildSections(ref: LapTrace, refLap: Lap, loc: LocationSample[], corners: MapCorner[] | null, c: CornerConfig, manual: [number, number][]): Section[] {
  const pts = lapPoints(refLap, loc);
  const published = corners?.length && pts.length > 20 ? cornerSections(locateCorners(corners, pts, ref), ref, c) : [];
  const own = manual.map(([a, z], i) => manualSection(a, z, ref, i + 1)).filter((x): x is Section => !!x);
  return [...published, ...own];
}

export function cornerAnalysis(i: CornerInputs, c: CornerConfig, manual: [number, number][], opts: CornerOptions = CURRENT_CORNER_OPTIONS) {
  const ref = traceOf(i.ref), cmpRaw = i.cmp ? traceOf(i.cmp) : null;
  if (!ref) return null;
  const sections = buildSections(ref, i.ref.lap, i.ref.loc, i.corners, c, manual);
  const cmp = cmpRaw ? scaled(cmpRaw, ref.length / cmpRaw.length) : null;
  return {
    ref, cmpRaw, cmp, sections, grid: compareLaps(ref, cmpRaw, 5),
    refMetrics: sections.map(s => cornerMetrics(ref, s, c, opts)),
    cmpMetrics: cmp ? sections.map(s => cornerMetrics(cmp, s, c, opts)) : null,
  };
}

/** Clean, non-outlier laps (clean-lap filter, then modified z-score above 3 removed), in lap order. */
export function cleanLaps(laps: Lap[], rc: RaceControl[]): Lap[] {
  const issues = lapIssues(laps, rc);
  const clean = laps.filter(l => issues.get(l) === null).sort((a, b) => a.lap_number - b.lap_number);
  const out = outliers(clean.map(l => l.lap_duration!), 3);
  return clean.filter((_, i) => !out[i]);
}

/** Five consecutive clean laps with the lowest lap-time SD, or null when no such run exists. */
export function steadyRun(clean: Lap[], size = 5): Lap[] | null {
  let best: Lap[] | null = null, bestSd = Infinity;
  for (let i = 0; i + size <= clean.length; i++) {
    const w = clean.slice(i, i + size);
    if (w.at(-1)!.lap_number - w[0].lap_number !== size - 1) continue;
    const v = sd(w.map(l => l.lap_duration!))!;
    if (v < bestSd) { bestSd = v; best = w; }
  }
  return best;
}

export function slotSections(i: SlotInputs, c: CornerConfig, manual: [number, number][]) {
  const traces = i.slots.map(traceOf);
  const ref = traces[0];
  return { traces, ref, sections: ref ? buildSections(ref, i.slots[0].lap, i.loc, i.corners, c, manual) : [] };
}

/** Measured inputs of the performance index for every slot. */
export function slotFacts(i: SlotInputs, c: CornerConfig, manual: [number, number][], opts: CornerOptions = CURRENT_CORNER_OPTIONS): EntityFacts[] {
  const { traces, ref, sections } = slotSections(i, c, manual);
  const all = ref && traces.every(Boolean) && sections.length ? sectionMetrics(traces as LapTrace[], sections, c, ref.length, opts) : null;
  return i.slots.map((s, k) => {
    const clean = cleanLaps(s.laps, s.raceControl);
    const runTraces = s.run ? s.run.laps.map(lap => traceOf({ lap, samples: s.run!.samples })).filter((t): t is LapTrace => !!t) : [];
    const pattern = ref && sections.length && runTraces.length >= 3 ? patternConsistency(runTraces, sections, c, ref.length, opts) : null;
    const tr = traces[k];
    return {
      lapTime: s.lap.lap_duration,
      clean: clean.map(l => ({ time: l.lap_duration!, s1: l.duration_sector_1, s2: l.duration_sector_2, s3: l.duration_sector_3, trap: l.st_speed })),
      corners: all ? all[k] : null,
      topSpeed: tr ? Math.max(...(tr.speed.filter(v => v !== null) as number[])) : null,
      pattern: pattern ? { brakeSD: pattern.brakeSD, brakeCorners: pattern.brakeCorners } : null,
      stints: s.stints === null || s.sessionType !== 'Race' ? null : s.stints.filter(st => st.driver_number === s.lap.driver_number).sort((a, b) => a.stint_number - b.stint_number)
        .map(st => clean.filter(l => l.lap_number >= st.lap_start && l.lap_number <= (st.lap_end ?? Infinity)).map(l => l.lap_duration!)),
    };
  });
}

export const slotName = (s: SlotData) => `${s.driver?.name_acronym ?? `#${s.lap.driver_number}`} L${s.lap.lap_number}`;
export const slotInfo = (i: SlotInputs): EntityInfo[] => i.slots.map(s => ({ name: slotName(s), team: s.driver?.team_name ?? '—', circuit: s.circuit, session: s.session, sessionType: s.sessionType, year: s.year }));

/** Median interval between car-data samples inside the selected lap (ms), from the actual timestamps. */
export function samplingInterval(s: LapSamples): number | null {
  if (!s.lap.date_start || !s.lap.lap_duration) return null;
  const a = ms(s.lap.date_start), z = a + s.lap.lap_duration * 1000;
  const t = s.samples.map(x => ms(x.date)).filter(x => x >= a && x <= z).sort((x, y) => x - y);
  const d = t.slice(1).map((x, i) => x - t[i]).filter(x => x > 0).sort((x, y) => x - y);
  return d.length ? d[Math.floor(d.length / 2)] : null;
}

/** Tyre compound of the selected lap from the session's stints, or null when stints were not fetched. */
export const lapCompound = (s: SlotData) => s.stints?.find(st => st.driver_number === s.lap.driver_number && st.lap_start <= s.lap.lap_number && (st.lap_end ?? Infinity) >= s.lap.lap_number)?.compound ?? null;

/** Per-entity context for index compatibility: identity plus compound, sampling interval and weather. */
export const slotContexts = (i: SlotInputs): EntityContext[] => slotInfo(i).map((e, k) => ({ ...e, compound: lapCompound(i.slots[k]), samplingMs: samplingInterval(i.slots[k]), weather: lapWeather(i.slots[k]) }));

/** Weather during each selected lap: mean track temperature and whether rain was recorded (± 2 min). */
export function lapWeather(s: SlotData) {
  if (!s.lap.date_start || !s.lap.lap_duration) return null;
  const a = ms(s.lap.date_start) - 120_000, z = ms(s.lap.date_start) + s.lap.lap_duration * 1000 + 120_000;
  const w = s.weather.filter(x => ms(x.date) >= a && ms(x.date) <= z);
  return w.length ? { track: mean(w.map(x => x.track_temperature))!, rain: w.some(x => x.rainfall > 0) } : null;
}

/** Compatibility notes between the reference slot and the others: circuit, season, session type, weather. */
export function compatibility(i: SlotInputs): { blocking: string[]; warnings: string[] } {
  const [r, ...rest] = i.slots, blocking: string[] = [], warnings: string[] = [];
  if (!r) return { blocking, warnings };
  const wr = lapWeather(r);
  for (const s of rest) {
    const n = slotName(s);
    if (s.circuit !== r.circuit) blocking.push(`${n} is from another circuit; distances and corners cannot be aligned.`);
    if (s.year !== r.year) warnings.push(`${n} is from ${s.year}, the reference from ${r.year}: cars, tyres and the layout may differ.`);
    if (s.sessionType !== r.sessionType) warnings.push(`${n} is from a ${s.sessionType} session, the reference from ${r.sessionType}: fuel loads and tyre use differ.`);
    else if (s.session !== r.session) warnings.push(`${n} is from a different session: track conditions may differ.`);
    if (s.driver?.team_name && r.driver?.team_name && s.driver.team_name !== r.driver.team_name) warnings.push(`${n} drives a different car (${s.driver.team_name} vs ${r.driver.team_name}): car and driver effects are combined.`);
    const ws = lapWeather(s);
    if (wr && ws && Math.abs(ws.track - wr.track) > 5) warnings.push(`Track temperature differs by ${Math.abs(ws.track - wr.track).toFixed(1)} °C between ${slotName(r)} and ${n}.`);
    if (wr && ws && ws.rain !== wr.rain) warnings.push(`Rain was recorded during ${ws.rain ? n : slotName(r)}'s lap but not the other.`);
  }
  return { blocking, warnings };
}

/** "s.d.l;s.d.l" slot parameter. */
export const parseSlots = (p: string | null | undefined) => (p ?? '').split(';').map(x => x.split('.').map(Number)).filter(x => x.length === 3 && x.every(Number.isFinite)).map(([s, d, l]) => ({ s, d, l }));
export const slotsParam = (xs: { s: number; d: number; l: number }[]) => xs.map(x => `${x.s}.${x.d}.${x.l}`).join(';');

export type Check = { check: string; status: 'pass' | 'warn' | 'fail'; detail: string };

/**
 * Pre-analysis checks for laps of car data: availability, required channels (through the existing car-data
 * validator), units and distance alignment against the first lap. `required` channels fail; others warn.
 */
export function telemetryChecks(laps: { name: string; samples: CarSample[]; trace: LapTrace | null; lap?: Lap; session?: number }[]): Check[] {
  const out: Check[] = [];
  const ref = laps[0]?.trace;
  for (const l of laps) {
    if (l.lap) {
      // Quality first: sampling measured from the timestamps, then gaps, duplicates, invalid values, coverage.
      const q = telemetryQuality(l.name, l.lap, l.samples, l.session !== undefined ? { session: l.session, driver: l.lap.driver_number } : undefined);
      if (q.stats) out.push({ check: 'Sampling resolution', status: 'pass', detail: `${l.name}: ${samplingLine(q.stats)}` });
      for (const i of q.issues) out.push({ check: i.check, status: i.severity === 'error' ? 'fail' : 'warn', detail: i.detail });
      out.push(q.brakeValid ? { check: 'Braking data', status: 'pass', detail: `${l.name}: MEASURED BRAKE INPUT (on/off channel, validated). Braking intensity is ESTIMATED BRAKING from the speed trace.` }
        : { check: 'Braking data', status: 'warn', detail: `${l.name}: no validated brake channel; braking points are ESTIMATED BRAKING from the speed trace (deceleration ≥ ${EST_BRAKE_DECEL} m/s²), or DATA UNAVAILABLE where the speed trace shows none.` });
    }
    out.push(l.trace ? { check: 'Dataset availability', status: 'pass', detail: `${l.name}: ${l.samples.length} car-data samples.` }
      : { check: 'Dataset availability', status: 'fail', detail: `${l.name}: fewer than 10 samples with speed; this lap cannot be analysed.` });
    const v = validateF1CarData(l.samples);
    const absent = v.columns.filter(c => c.missing === l.samples.length).map(c => c.name);
    const need = absent.filter(c => c === 'speed');
    const opt = absent.filter(c => ['throttle', 'brake', 'n_gear'].includes(c));
    out.push(need.length ? { check: 'Required columns', status: 'fail', detail: `${l.name}: no speed channel.` }
      : opt.length ? { check: 'Required columns', status: 'warn', detail: `${l.name}: ${opt.join(', ')} missing; metrics that need ${opt.length > 1 ? 'them' : 'it'} are disabled.` }
        : { check: 'Required columns', status: 'pass', detail: `${l.name}: speed, throttle, brake and gear present (validator: ${v.status}).` });
    const speeds = l.samples.map(s => s.speed).filter((x): x is number => x !== null), thr = l.samples.map(s => s.throttle).filter((x): x is number => x !== null);
    const odd = speeds.some(x => x < 0 || x > 400) || thr.some(x => x < 0 || x > 105);
    out.push({ check: 'Units', status: odd ? 'warn' : 'pass', detail: odd ? `${l.name}: values outside 0–400 km/h or 0–100 % found.` : `${l.name}: speed in km/h (0–400), throttle in % (0–100), brake on/off (0/100), as documented by OpenF1.` });
    if (ref && l.trace && l.trace !== ref) {
      const d = Math.abs(l.trace.length - ref.length) / ref.length * 100;
      out.push({ check: 'Distance alignment', status: d <= 1 ? 'pass' : d <= 3 ? 'warn' : 'fail', detail: `${l.name}: integrated lap length differs from the reference by ${d.toFixed(2)} % (scaled to the reference before comparison).` });
    }
  }
  return out;
}

/** Every trace on the reference distance grid (scaled to its length), with time deltas to the reference. */
export function gridRows(traces: LapTrace[], step = 5) {
  const ref = traces[0], grid = distanceGrid(ref.length, step);
  const laps = traces.map(t => resample(t, grid, ref.length / t.length));
  const delta = laps.map(l => grid.map((_, i) => (l.time[i] !== null && laps[0].time[i] !== null ? l.time[i]! - laps[0].time[i]! : null)));
  return { grid, laps, delta };
}

/** Data check describing where corner positions came from (live, cached copy, unavailable, failed). */
export function cornerSourceCheck(i: { corners: MapCorner[] | null; layoutYear: number | null; trackStatus?: TrackStatusInfo }, sections: Section[]): Check[] {
  const st = i.trackStatus?.status ?? (i.corners ? 'live' : 'unavailable');
  const placed = sections.filter(x => x.source === 'map').length, manual = sections.filter(x => x.source === 'manual').length;
  const label = st === 'live' ? `MultiViewer (live, ${i.layoutYear} layout)` : st === 'cached' ? `MultiViewer (cached copy of ${i.trackStatus?.retrievedAt?.slice(0, 10)}, ${i.layoutYear} layout)` : st === 'failed' ? 'MultiViewer request failed' : 'no published corner positions';
  return [
    { check: 'Corner identification', status: placed ? 'pass' : 'warn', detail: `${placed} published corners placed from ${label}; ${manual} manual sections.` },
    ...(i.trackStatus?.warnings ?? []).map(w => ({ check: 'Track-position source', status: 'warn' as const, detail: w })),
  ];
}
