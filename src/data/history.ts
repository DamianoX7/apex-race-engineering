// Loaders for the Historical Analysis page. Every load returns its rows, a per-race coverage list, and provenance
// (sources, dataset fingerprint, retrieval time). Nothing missing is filled in.
import { jolpica, parseTime, type JRace } from './f1/jolpica.ts';
import { finished, openf1 } from './f1/openf1.ts';
import { sessionBasics } from './f1/f1.ts';
import { lapIssues } from './f1/laps.ts';
import { cleanRaceLaps, raceRow, bestQualifying, type RaceRow } from '../analysis/history.ts';
import { fitStints } from '../analysis/tyres.ts';
import { rateAt, selectModel } from '../analysis/tyreModels.ts';
import { fingerprint } from '../lib/fingerprint.ts';
import { getDatasets, snapshotApi, type DatasetMeta } from './datasets.ts';
import { mean } from '../lib/stats.ts';

export type Coverage = { key: string; season: number; round: number; race: string; results: boolean; qualifying: boolean; laps: 'yes' | 'not in source' | 'not requested' | 'request failed'; pitstops: 'yes' | 'not in source' | 'not requested' | 'request failed'; conditions?: 'yes' | 'not in source' };
export type Provenance = { sources: string[]; dataset: string; retrievedAt: string; status: 'UNVERIFIED'; note: string };
export const LAP_TIMES_FROM = 1996, PIT_STOPS_FROM = 2012, OPENF1_FROM = 2023;
/** At most this many races get lap-time analysis per load (2–3 requests each). */
export const LAP_ANALYSIS_LIMIT = 30;

export type HistoryQuery = { entity: 'drivers' | 'constructors'; id: string; seasons?: number[]; circuit?: string; laps: boolean };
const key = (r: { season: string; round: string }) => `${r.season}-${r.round}`;

/** Results, qualifying, pole times and optional race pace for a driver or constructor, by seasons or at one circuit. */
export async function loadHistory(q: HistoryQuery) {
  const base = q.circuit ? [`${q.entity}/${q.id}/circuits/${q.circuit}/`] : (q.seasons ?? []).map(s => `${s}/${q.entity}/${q.id}/`);
  const results = (await Promise.all(base.map(b => jolpica.races(`${b}results/`)))).flat();
  const quali = (await Promise.all(base.map(b => jolpica.races(`${b}qualifying/`)))).flat();
  const poles = q.circuit ? await jolpica.races(`circuits/${q.circuit}/qualifying/1/`) : (await Promise.all((q.seasons ?? []).map(s => jolpica.poles(s)))).flat();
  const poleOf = new Map(poles.map(r => [key(r), r.QualifyingResults?.[0] ? bestQualifying(r.QualifyingResults[0]) : null]));
  const qualiOf = new Map(quali.flatMap(r => (r.QualifyingResults ?? []).map(x => [`${key(r)}:${x.Driver.driverId}`, x] as const)));
  const sorted = [...results].sort((a, b) => +a.season - +b.season || +a.round - +b.round);
  const lapRaces = q.laps ? sorted.filter(r => +r.season >= LAP_TIMES_FROM).slice(-LAP_ANALYSIS_LIMIT) : [];
  const winners = q.laps ? (q.circuit ? await jolpica.races(`circuits/${q.circuit}/results/1/`) : (await Promise.all((q.seasons ?? []).map(s => jolpica.finishers(s, 1)))).flat()) : [];
  const winnerOf = new Map(winners.map(r => [key(r), r.Results?.[0]?.Driver.driverId]));
  const rows: RaceRow[] = [], coverage: Coverage[] = [], payload: unknown[] = [results, quali, poles];
  for (const race of sorted) {
    const k = key(race), lapsWanted = lapRaces.includes(race);
    const pace = new Map<string, ReturnType<typeof cleanRaceLaps> | null>();
    let winnerMedian: number | null = null, lapState: Coverage['laps'] = +race.season < LAP_TIMES_FROM ? 'not in source' : lapsWanted ? 'yes' : 'not requested';
    let pitState: Coverage['pitstops'] = +race.season < PIT_STOPS_FROM ? 'not in source' : lapsWanted ? 'yes' : 'not requested';
    if (lapsWanted) {
      try {
        const stops = +race.season >= PIT_STOPS_FROM ? await jolpica.pitstops(+race.season, +race.round) : [];
        const lapsOf = async (driverId: string) => (await jolpica.laps(+race.season, +race.round, driverId)).map(l => ({ lap: +l.number, time: parseTime(l.Timings[0]?.time) ?? NaN })).filter(l => Number.isFinite(l.time));
        const pitLaps = (d: string) => stops.filter(s => s.driverId === d).map(s => +s.lap);
        const w = winnerOf.get(k);
        if (w) { const wl = await lapsOf(w); winnerMedian = cleanRaceLaps(wl, pitLaps(w)).median; payload.push(wl); }
        for (const r of race.Results ?? []) { const dl = await lapsOf(r.Driver.driverId); pace.set(r.Driver.driverId, dl.length ? cleanRaceLaps(dl, pitLaps(r.Driver.driverId)) : null); payload.push(dl); }
        if (!(race.Results ?? []).some(r => pace.get(r.Driver.driverId))) lapState = 'not in source';
        payload.push(stops);
      } catch { lapState = 'request failed'; pitState = 'request failed'; }
    }
    for (const r of race.Results ?? []) rows.push(raceRow(race, r, qualiOf.get(`${k}:${r.Driver.driverId}`) ?? null, poleOf.get(k) ?? null, pace.get(r.Driver.driverId) ?? null, winnerMedian));
    coverage.push({ key: k, season: +race.season, round: +race.round, race: race.raceName, results: !!race.Results?.length, qualifying: (race.Results ?? []).some(r => qualiOf.has(`${k}:${r.Driver.driverId}`)), laps: lapState, pitstops: pitState });
  }
  const provenance: Provenance = {
    sources: ['Jolpica F1 (Ergast-compatible): results, qualifying, pole times' + (q.laps ? ', lap times, pit stops' : '')],
    dataset: (await fingerprint(payload)).slice(0, 12), retrievedAt: new Date().toISOString(), status: 'UNVERIFIED',
    note: 'Public community data used as received; parsed and range-checked, not cross-checked against official FIA documents.',
  };
  return { rows, coverage, provenance, payload, truncated: q.laps && sorted.filter(r => +r.season >= LAP_TIMES_FROM).length > LAP_ANALYSIS_LIMIT };
}

export const HISTORY_SCHEMA = 1;
/** Deterministic source reference of a historical query (what was asked of which source). */
export const sourceRef = (q: HistoryQuery) => `jolpica:${q.entity}/${q.id}/${q.circuit ? `circuits/${q.circuit}` : `seasons/${(q.seasons ?? []).join(',')}`}${q.laps ? '+laps' : ''}`;

/**
 * Deduplication of saved historical datasets: identical content (same SHA-256) is never stored twice; the same source
 * reference with different content (the source changed its data) is kept as a new revision that names the earlier one.
 */
export function dedupHistorical(existing: Pick<DatasetMeta, 'id' | 'category' | 'sourceRef' | 'retrievedAt'>[], ref: string, hash: string) {
  const same = existing.find(m => m.id === hash);
  if (same) return { status: 'identical' as const, previous: same };
  const previous = existing.filter(m => m.category === 'historical' && m.sourceRef === ref).sort((a, b) => b.retrievedAt.localeCompare(a.retrievedAt))[0];
  return previous ? { status: 'revision' as const, previous } : { status: 'new' as const, previous: null };
}

export async function saveHistorical(q: HistoryQuery, d: { payload: unknown; rows: RaceRow[]; coverage: Coverage[] }, label: string) {
  const ref = sourceRef(q), hash = await fingerprint(d.payload), dd = dedupHistorical(getDatasets(), ref, hash);
  if (dd.status === 'identical') return { status: dd.status, id: dd.previous.id, previous: null };
  const seasons = [...new Set(d.coverage.map(c => c.season))];
  const meta = await snapshotApi({
    name: `History · ${label}`, championship: 'f1', source: 'Jolpica F1 (Ergast-compatible)', season: seasons.length === 1 ? seasons[0] : null,
    event: q.circuit ? `Circuit ${q.circuit}` : seasons.length ? `${Math.min(...seasons)}–${Math.max(...seasons)}` : null, session: 'Race',
    fields: ['results', 'qualifying', 'poles', ...(q.laps ? ['lap times', 'pit stops'] : [])], endpoints: [ref], payload: d.payload, records: d.rows.length,
    validation: null, category: 'historical', schema: HISTORY_SCHEMA, sourceRef: ref, revisionOf: dd.previous?.id ?? null,
  });
  return { status: dd.status, id: meta.id, previous: dd.previous?.id ?? null };
}

/** OpenF1 conditions (2023+) for races at a circuit: mean track temperature, rain, and the driver's compounds. */
export async function loadConditions(races: { season: number; date: string }[], driverCode: string | null) {
  const sessions = (await openf1.raceSessions()).filter(s => finished(s) && s.session_name === 'Race');
  const out = new Map<string, { track: number | null; rain: boolean; compounds: string[] | null; session: number }>();
  for (const r of races.filter(x => x.season >= OPENF1_FROM)) {
    const s = sessions.find(x => x.year === r.season && x.date_start.slice(0, 10) === r.date);
    if (!s) continue;
    const [weather, stints, drivers] = await Promise.all([openf1.weather(s.session_key), driverCode ? openf1.stints(s.session_key) : Promise.resolve([]), driverCode ? openf1.drivers(s.session_key) : Promise.resolve([])]);
    const num = drivers.find(d => d.name_acronym === driverCode)?.driver_number;
    const temps = weather.map(w => w.track_temperature).filter(t => t > 0);
    out.set(`${r.season}-${r.date}`, { track: temps.length ? mean(temps) : null, rain: weather.some(w => w.rainfall > 0), session: s.session_key,
      compounds: num !== undefined ? [...new Set(stints.filter(x => x.driver_number === num).map(x => x.compound ?? 'UNKNOWN'))] : null });
  }
  return out;
}

/** Long-term tyre analysis (OpenF1, 2023+): per stint observed trend and selected model, for one driver over races. */
export async function loadTyreHistory(sessionKeys: number[], acronym: string, fuel: number) {
  const out: { session: number; event: string; year: number; stint: number; compound: string; laps: number; observed: number | null; model: string; endRate: number | null; n: number }[] = [];
  for (const s of sessionKeys) {
    const [b, rc, stints] = await Promise.all([sessionBasics(s), openf1.raceControl(s), openf1.stints(s)]);
    const d = b.drivers.find(x => x.name_acronym === acronym);
    if (!d) continue;
    for (const f of fitStints(b, lapIssues(b.laps, rc), stints.filter(x => x.driver_number === d.driver_number), [], fuel)) {
      const sel = selectModel(f.used.map(u => u.age), f.used.map(u => u.time));
      out.push({ session: s, event: b.event, year: b.session.year, stint: f.stint.stint_number, compound: f.stint.compound ?? 'UNKNOWN', laps: f.laps.length,
        observed: f.slope, model: sel.selected?.model ?? 'INSUFFICIENT DATA', endRate: sel.selected ? rateAt(sel.selected, f.used.at(-1)!.age) : null, n: f.used.length });
    }
  }
  return { rows: out, retrievedAt: new Date().toISOString(), dataset: (await fingerprint(out)).slice(0, 12) };
}

export type { JRace };
