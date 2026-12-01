// OpenWEC (https://openwec.com): a WEC data provider, kept apart from the F1 providers and from imported timing files.
// NOT IN THE DEFAULT BUILD (APEX 1.0): only builds made with VITE_OPENWEC=1 include this module, loaded on demand from the
// WEC Timing page. OpenWEC's written terms (2026-12-01, docs/OPENWEC-PROVIDER.md) keep laps, stints and race control for
// the key holder's own analysis, and allow publishing computed results with attribution but never the responses. So every
// request goes to /openwec/, which only the local dev server answers: it adds the key (scripts/openwec-proxy.ts). The code
// is APEX's own, with tests on synthetic responses. Responses are kept as received (the original) and turned into APEX's
// WEC lap structure (the processed copy) by a versioned transformation.
import { createClient, isAbort, type HttpError } from '../../lib/fetcher.ts';
import { fingerprint } from '../../lib/fingerprint.ts';
import { finish, type ColumnInfo, type Issue, type ValidationReport } from '../../analysis/validation.ts';
import { restoreDataset, type DatasetMeta } from '../datasets.ts';
import { seconds, type TimingFile, type TimingLap } from './timing.ts';
import { OPENWEC_TRANSFORM } from './openwecInfo.ts';
// Moved to openwecInfo.ts (the part the default build needs without this module); re-exported unchanged.
export { OPENWEC_ENABLED, OPENWEC_TRANSFORM, staleAdapterNote } from './openwecInfo.ts';

/** The API the responses come from, recorded with each stored session; requests reach it through /openwec/. */
export const OPENWEC_BASE = 'https://api.openwec.com/api/v1/';
export const OPENWEC_VALIDATOR = { id: 'openwec-session', version: '1.1.0' };
// OpenWEC allows 60 requests a minute per key, with no daily or monthly cap (2026-12-01); 2/s is APEX's own spacing.
// Answers took up to about 2 s (2026-11-30); without a timeout, one that never arrives would stall a whole session load.
const get = createClient('openwec', '/openwec/', { spacing: 600, windows: [{ limit: 2, ms: 1000 }, { limit: 60, ms: 60_000 }], maxInFlight: 2 }, { emptyOn404: false, timeoutMs: 30_000 });

export type OWSeason = { id: number; raw_id: string; year: number; label: string };
export type OWEvent = { id: number; raw_id: string; name: string; round: number };
export type OWSession = { id: number; raw_id: string; name: string; session_type: string; session_at: string | null; imsa_series: string | null; snapshot_hour: number | null };
export type OWDriverRef = { id: number; slot: number; first_name: string; last_name: string; country: string | null };
export type OWResult = {
  position: number | null; car_number: string; car_class: string | null; vehicle: string | null; team: string | null; tyre_supplier?: string | null; status: string | null;
  laps_completed: number | null; total_time_s: number | null; gap_to_first_s: number | null; fl_lap_number: number | null; fl_time_s: number | null; fl_kph: number | null; drivers: OWDriverRef[];
};
export type OWLap = {
  car_number: string; driver_name: string | null; lap_number: number; lap_time_s: number | null; s1_s: number | null; s2_s: number | null; s3_s: number | null; kph: number | null;
  top_speed_kph: number | null; lap_improvement: boolean | null; crossing_finish_in_pit: boolean | null; flag_at_fl: string | null; pit_time_s: number | null; elapsed_raw: string | null; hour_raw: string | null;
};
export type OWStint = { car_number: string; car_class: string | null; team: string | null; stint_number: number; start_lap: number; end_lap: number; lap_count: number; tyre_age_laps: number | null; baseline_pace_s: number | null; degradation_s_per_lap: number | null; consistency_s: number | null; is_final_stint: boolean };
export type OWCaution = { flag: string; label: string; start_lap: number; end_lap: number; duration_laps: number };
export type OWDriverHit = { id: number; first_name: string; last_name: string; country: string | null };
export type OWDriverResult = { series: string; season: number; event: string; session_at: string | null; car_number: string; car_class: string | null; vehicle: string | null; team: string | null; position: number | null; status: string | null; laps_completed: number | null; fl_time_s: number | null };

const enc = encodeURIComponent;
/** WEC series only: APEX keeps other endurance series out of its WEC environment. */
export const openwec = {
  seasons: (signal?: AbortSignal) => get<OWSeason[]>('series/wec/seasons', signal),
  events: (year: number, signal?: AbortSignal) => get<OWEvent[]>(`series/wec/seasons/${year}/events`, signal),
  sessions: (year: number, event: number, signal?: AbortSignal) => get<OWSession[]>(`series/wec/seasons/${year}/events/${event}/sessions`, signal),
  results: (session: number, signal?: AbortSignal) => get<OWResult[]>(`sessions/${session}/results`, signal),
  carLaps: (session: number, car: string, signal?: AbortSignal) => get<OWLap[]>(`sessions/${session}/laps/${enc(car)}`, signal),
  stints: (session: number, signal?: AbortSignal) => get<OWStint[]>(`sessions/${session}/stints`, signal),
  cautions: (session: number, signal?: AbortSignal) => get<OWCaution[]>(`sessions/${session}/race-control`, signal),
  searchDrivers: (name: string, signal?: AbortSignal) => get<OWDriverHit[]>(`drivers/search?name=${enc(name)}&limit=10`, signal),
  driverResults: (id: number, signal?: AbortSignal) => get<OWDriverResult[]>(`drivers/${id}/results?series=WEC&limit=50`, signal),
};

export type Availability = 'AVAILABLE' | 'API KEY REQUIRED' | 'RATE LIMITED' | 'DATA NOT AVAILABLE' | 'NOT VERIFIED' | 'TEMPORARILY UNAVAILABLE';
export type Feature = { id: string; label: string; endpoint: string; key: boolean; note?: string };
/**
 * What the spec asks for, mapped to OpenWEC's endpoints (OpenAPI 0.1.0, 2026-11-20). `key`: OpenWEC's terms keep it for the
 * key holder's own analysis, even where the OpenAPI document makes the key optional (per-car laps, stints, race control).
 */
export const FEATURES: Feature[] = [
  { id: 'seasons', label: 'Season listings', endpoint: 'GET /series/wec/seasons', key: false },
  { id: 'events', label: 'Events and race listings', endpoint: 'GET /series/wec/seasons/{year}/events', key: false },
  { id: 'sessions', label: 'Session listings', endpoint: 'GET …/events/{event}/sessions', key: false },
  { id: 'results', label: 'Official classifications and results', endpoint: 'GET /sessions/{id}/results', key: false },
  { id: 'drivers', label: 'Driver and team information', endpoint: 'GET /drivers/search, /drivers/{id}/results', key: false },
  { id: 'laps', label: 'Lap timing and sector data, per car', endpoint: 'GET /sessions/{id}/laps/{car}', key: true },
  { id: 'allLaps', label: 'Lap timing of all cars in one call', endpoint: 'GET /sessions/{id}/laps', key: true },
  { id: 'stints', label: 'Stint information (OpenWEC’s own segmentation)', endpoint: 'GET /sessions/{id}/stints', key: true, note: 'tyre_age_laps there is counted from the stint, not a tyre measurement' },
  { id: 'pits', label: 'Pit stops (pit-lane crossings in the laps)', endpoint: 'per-car laps', key: true, note: 'pit_time_s values below 10 s cannot be pit-lane times; APEX estimates the time lost from lap times instead' },
  { id: 'pitWindow', label: 'Pit windows (OpenWEC analysis)', endpoint: 'GET /sessions/{id}/pit-window', key: true },
  { id: 'pace', label: 'Pace analysis (OpenWEC analysis)', endpoint: 'GET /sessions/{id}/pace', key: true },
  { id: 'cautions', label: 'Safety Car and Full Course Yellow periods (inferred by OpenWEC from finish-line flags)', endpoint: 'GET /sessions/{id}/race-control', key: true },
  { id: 'tyres', label: 'Tyre data (compound, sets, changes)', endpoint: '—', key: false, note: 'not provided by OpenWEC' },
];

/** The availability a failed request shows; null for an intentional cancellation. */
export function statusOf(e: unknown): Availability | null {
  if (isAbort(e)) return null;
  const s = (e as HttpError | null)?.status;
  if (s === 401 || s === 403) return 'API KEY REQUIRED';
  if (s === 429) return 'RATE LIMITED';
  if (s === 404) return 'DATA NOT AVAILABLE';
  return 'TEMPORARILY UNAVAILABLE';
}

/** Below this an OpenWEC pit_time_s can't be a pit-lane time (stops take tens of seconds); such values are dropped. */
export const MIN_PIT_TIME_S = 10;

/** OpenWEC laps and classification → APEX's WEC lap structure. Values are copied; nothing is filled in. */

/** The timing of a lap row: two rows of one car and lap with the same timing are the same crossing. */
const timingOf = (l: OWLap) => JSON.stringify([l.lap_time_s, l.s1_s, l.s2_s, l.s3_s, l.elapsed_raw, l.hour_raw, l.crossing_finish_in_pit, l.pit_time_s, l.flag_at_fl, l.top_speed_kph]);

/**
 * One car's laps as APEX reads them (adapter 1.1.0): sorted by lap; a row that repeats a lap with identical timing is
 * dropped (OpenWEC sends every lap of some cars, with three-digit numbers, twice); driver names
 * that differ only in case are written as first seen. Rows of one lap with different timing are all kept.
 */
export function normaliseCarLaps(laps: OWLap[]): { laps: OWLap[]; dropped: OWLap[]; renamed: number } {
  const kept: OWLap[] = [], dropped: OWLap[] = [], seen = new Map<number, Set<string>>(), names = new Map<string, string>();
  let renamed = 0;
  for (const l of [...laps].sort((a, b) => a.lap_number - b.lap_number)) {
    const t = timingOf(l), timings = seen.get(l.lap_number) ?? new Set<string>();
    if (timings.has(t)) { dropped.push(l); continue; }
    seen.set(l.lap_number, timings.add(t));
    const first = l.driver_name ? names.get(l.driver_name.toLowerCase()) : undefined;
    if (l.driver_name && first === undefined) names.set(l.driver_name.toLowerCase(), l.driver_name);
    if (first !== undefined && first !== l.driver_name) { renamed++; kept.push({ ...l, driver_name: first }); } else kept.push(l);
  }
  return { laps: kept, dropped, renamed };
}

export function toTimingFile(name: string, results: OWResult[], lapsByCar: Record<string, OWLap[]>): TimingFile {
  const info = new Map(results.map(r => [r.car_number, r]));
  const order = [...results.map(r => r.car_number), ...Object.keys(lapsByCar).filter(c => !info.has(c))];
  const laps: TimingLap[] = order.flatMap(car => normaliseCarLaps(lapsByCar[car] ?? []).laps.map(l => ({
    car, driver: l.driver_name ?? '', lap: l.lap_number, time: l.lap_time_s, s1: l.s1_s, s2: l.s2_s, s3: l.s3_s,
    elapsed: seconds(l.elapsed_raw ?? undefined), pitIn: !!l.crossing_finish_in_pit,
    pitTime: l.pit_time_s !== null && l.pit_time_s >= MIN_PIT_TIME_S ? l.pit_time_s : null,
    cls: info.get(car)?.car_class ?? '', team: info.get(car)?.team ?? '', manufacturer: info.get(car)?.vehicle ?? '',
    topSpeed: l.top_speed_kph, flag: l.flag_at_fl,
  })));
  const cars = order.filter(c => laps.some(l => l.car === c));
  return { name, laps, cars, classes: [...new Set(laps.map(l => l.cls).filter(Boolean))], columns: ['car_number', 'driver_name', 'lap_number', 'lap_time_s', 's1_s', 's2_s', 's3_s', 'top_speed_kph', 'crossing_finish_in_pit', 'pit_time_s', 'flag_at_fl', 'elapsed_raw'], hasElapsed: laps.some(l => l.elapsed !== null) };
}

const KNOWN = new Set(['HYPERCAR', 'LMGT3', 'LMP2', 'LMGTE PRO', 'LMGTE AM', 'LMGTE', 'LMP1', 'LMP2 PRO/AM', 'INNOVATIVE CAR', 'GTE PRO', 'GTE AM']);

/** Data-quality checks of one OpenWEC session, in the same report format as imported files (validator openwec-session). */
export function validateOpenWec(results: OWResult[], lapsByCar: Record<string, OWLap[]>, missingCars: string[] = []): ValidationReport {
  const issues: Issue[] = [];
  const add = (check: string, severity: Issue['severity'], message: string) => issues.push({ check, severity, message, records: [] });
  const all = Object.values(lapsByCar).flat();
  let duplicates = 0, gaps = 0, noTime = 0, sectorOff = 0, noDriver = 0, renamed = 0;
  const badPit: number[] = [], index = new Map(all.map((l, i) => [l, i])), excluded = new Set<number>();
  for (const [car, ls] of Object.entries(lapsByCar)) {
    const n = normaliseCarLaps(ls);
    for (const l of n.dropped) excluded.add(index.get(l)!);
    renamed += n.renamed;
    const seen = new Set<number>();
    const sorted = [...ls].sort((a, b) => a.lap_number - b.lap_number);
    sorted.forEach((l, i) => {
      if (seen.has(l.lap_number)) duplicates++;
      seen.add(l.lap_number);
      if (i && l.lap_number - sorted[i - 1].lap_number > 1) gaps++;
      if (l.lap_time_s === null) noTime++;
      if (!l.driver_name) noDriver++;
      if (l.pit_time_s !== null && l.pit_time_s < MIN_PIT_TIME_S) badPit.push(l.pit_time_s);
      const sum = (l.s1_s ?? NaN) + (l.s2_s ?? NaN) + (l.s3_s ?? NaN);
      if (l.lap_time_s !== null && Number.isFinite(sum) && Math.abs(sum - l.lap_time_s) > 0.1) sectorOff++;
    });
    const r = results.find(x => x.car_number === car);
    // Compared by distinct lap numbers; duplicates are reported on their own.
    if (r?.laps_completed != null && r.laps_completed !== seen.size) add('Classification consistency', 'warning', `Car #${car}: ${seen.size} laps in the lap data, ${r.laps_completed} in the classification.`);
    if (r?.status === 'Classified' && r.total_time_s !== null && seen.size === r.laps_completed) {
      const total = [...new Map(sorted.map(l => [l.lap_number, l])).values()].reduce((a, l) => a + (l.lap_time_s ?? NaN), 0);
      if (Number.isFinite(total) && Math.abs(total - r.total_time_s) > 1) add('Total time consistency', 'warning', `Car #${car}: lap times add up to ${total.toFixed(3)} s, the classification gives ${r.total_time_s.toFixed(3)} s.`);
    }
  }
  if (missingCars.length) add('Missing cars', 'error', `No lap data could be read for car(s) ${missingCars.join(', ')}; analyses cover the other cars only.`);
  if (duplicates) add('Duplicate records', duplicates > excluded.size ? 'error' : 'warning', `Laps that appear twice for the same car (${duplicates}); ${excluded.size} repeat a lap with identical timing and are left out of the processed copy`);
  if (gaps) add('Inconsistent lap numbers', 'warning', `Gaps in the lap numbers of a car (${gaps})`);
  if (noTime) add('Missing values', 'info', `Laps without a lap time (${noTime})`);
  if (noDriver) add('Missing identifiers', 'warning', `Laps without a driver name (${noDriver})`);
  if (sectorOff) add('Sector-time inconsistencies', 'warning', `Laps whose sectors do not add up to the lap time within 0.1 s (${sectorOff})`);
  if (badPit.length) add('Invalid pit-stop records', 'warning', `pit_time_s values below ${MIN_PIT_TIME_S} s (${badPit.length}, e.g. ${badPit[0]} s) are not pit-lane times; they are left out. Time lost in the pits is estimated from lap times instead.`);
  const odd = [...new Set(results.map(r => r.car_class).filter((c): c is string => !!c && !KNOWN.has(c.toUpperCase())))];
  if (odd.length) add('Unknown class identifiers', 'warning', `Class value(s) not recognised as WEC classes: ${odd.join(', ')}`);
  const columns: ColumnInfo[] = (['lap_time_s', 's1_s', 's2_s', 's3_s', 'driver_name', 'pit_time_s', 'flag_at_fl'] as const).map(k => ({ name: k, type: k === 'driver_name' || k === 'flag_at_fl' ? 'text' : 'number', missing: all.filter(l => l[k] === null).length, unit: k.endsWith('_s') ? 'seconds' : 'text' }));
  const corrections = [
    ...(badPit.length ? [`${badPit.length} implausible pit_time_s value(s) left out of the processed copy`] : []),
    ...(excluded.size ? [`${excluded.size} lap row(s) repeating a lap with identical timing left out of the processed copy`] : []),
    ...(renamed ? [`${renamed} driver name(s) differing only in case written as first seen`] : []),
  ];
  const r = finish(OPENWEC_VALIDATOR.id, all.length, issues, excluded, columns, corrections, [], all.length === 0, duplicates);
  return { ...r, validator: OPENWEC_VALIDATOR };
}

export type SessionPick = { year: number; event: OWEvent; session: OWSession };
export type Progress = { done: number; total: number; label: string };

/**
 * Reads one session (classification, then the laps of each car in turn, stints and caution periods) and stores it as a
 * dataset: original responses with their resource paths, processed laps, provenance and the data-quality report.
 */
export async function importOpenWecSession(pick: SessionPick, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<DatasetMeta> {
  const responses: Record<string, unknown> = {};
  const res = await openwec.results(pick.session.id, signal);
  responses[`sessions/${pick.session.id}/results`] = res;
  const lapsByCar: Record<string, OWLap[]> = {}, missing: string[] = [];
  for (const [i, r] of res.entries()) {
    onProgress({ done: i, total: res.length + 2, label: `Car #${r.car_number}` });
    try { const l = await openwec.carLaps(pick.session.id, r.car_number, signal); lapsByCar[r.car_number] = l; responses[`sessions/${pick.session.id}/laps/${r.car_number}`] = l; }
    catch (e) { if (isAbort(e)) throw e; missing.push(r.car_number); }
  }
  const optional = async <T,>(path: string, load: () => Promise<T>) => { try { const v = await load(); responses[path] = v; return v; } catch (e) { if (isAbort(e)) throw e; return null; } };
  onProgress({ done: res.length, total: res.length + 2, label: 'Stints' });
  await optional(`sessions/${pick.session.id}/stints`, () => openwec.stints(pick.session.id, signal));
  onProgress({ done: res.length + 1, total: res.length + 2, label: 'Caution periods' });
  await optional(`sessions/${pick.session.id}/race-control`, () => openwec.cautions(pick.session.id, signal));
  const retrievedAt = new Date().toISOString();
  const label = `WEC ${pick.year} ${pick.event.name} · ${pick.session.name}`;
  const original = { provider: 'OpenWEC', base: OPENWEC_BASE, api: 'v1 (OpenAPI 0.1.0)', retrievedAt, identifiers: { series: 'wec', year: pick.year, event: pick.event, session: pick.session }, responses };
  const file = toTimingFile(`OpenWEC · ${label}`, res, lapsByCar);
  const validation = validateOpenWec(res, lapsByCar, missing);
  const id = await fingerprint(original);
  const meta: DatasetMeta = {
    id, kind: 'api-snapshot', name: `OpenWEC · ${label}`, championship: 'wec', source: 'OpenWEC (api.openwec.com)', season: pick.year, event: pick.event.name, session: pick.session.name,
    retrievedAt, version: 'api v1', fields: file.columns, records: file.laps.length, bytes: JSON.stringify(original).length, endpoints: Object.keys(responses),
    validation, processedBy: OPENWEC_TRANSFORM, importSettings: null, storage: 'indexeddb', sourceRef: `openwec:wec/${pick.year}/${pick.event.id}/${pick.session.id}`, schema: 1,
  };
  await restoreDataset(meta, original, file);
  onProgress({ done: res.length + 2, total: res.length + 2, label: 'Stored' });
  return meta;
}
