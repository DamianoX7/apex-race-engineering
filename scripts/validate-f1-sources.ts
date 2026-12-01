// Real-data validation of APEX's source comparison on F1 lap times (APEX 1.0): OpenF1 against Jolpica F1 for the last
// four finished 2026 races that Jolpica has laps for. Pass rules are fixed below, before any result is seen, and the
// run appends two records to private/data/real-validation.json with the SHA-256 of every response used.
//
// 1. Model check (source-comparison): APEX's compareSources, with the lap-time field exactly as the Source Comparison
//    page defines it, must classify every lap row (MATCH / DIFFERENCE / MISSING) and difference exactly as an
//    independent implementation written here does. Reference: that implementation, as for the lap-statistics record.
// 2. Data property: how far the two providers agree on lap times. This is a finding about the data, not about APEX.
//
// Data terms: Jolpica data is CC BY-NC-SA 4.0; OpenF1 limits its data to non-commercial use without stating its licence
// (DATA_ATTRIBUTION.md). Jolpica asks for a custom User-Agent. Responses are cached in scripts/.cache/real (gitignored); the records hold derived metrics only.
// Usage: npm run validation:f1sources   (network on the first run, then the cache; APEX_REAL_OUT redirects)
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MODELS } from '../src/analysis/models.ts';
import { compareSources, toSeconds, type Field, type Rec } from '../src/analysis/compare.ts';
import { appendRecords, type RealRecord } from '../src/data/validationRuns.ts';
import { APP_VERSION } from '../src/version.ts';

/** Pass rules, fixed before the run. */
export const TOLERANCE_S = 0.0005; // the Source Comparison page's lap-time tolerance (src/pages/Compare.tsx)
export const IMPLEMENTATION_SHARE = 1; // every lap row identical to the independent implementation
export const AGREEMENT_SHARE = 0.99; // laps timed by both providers that agree within TOLERANCE_S
export const RACES = 4;

const root = new URL('..', import.meta.url).pathname;
const CACHE = `${root}scripts/.cache/real/`, OUT = process.env.APEX_REAL_OUT ?? `${root}private/data/real-validation.json`;
const OF1 = 'https://api.openf1.org/v1/', JOL = 'https://api.jolpi.ca/ergast/f1/';
const UA = 'APEX-Engineering-validation/1.0 (non-commercial portfolio project)';
mkdirSync(CACHE, { recursive: true });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const used = new Map<string, string>();
const last: Record<string, number> = {};

/** Cached GET; uncached requests are spaced for the free tiers (OpenF1 3/s and 30/min, Jolpica 4/s and 500/h). */
async function get<T>(url: string): Promise<T> {
  const file = `${CACHE}${sha(url).slice(0, 32)}.json`;
  let text: string;
  if (existsSync(file)) text = readFileSync(file, 'utf8');
  else {
    const host = new URL(url).host, gap = host.includes('openf1') ? 2100 : 400;
    const wait = (last[host] ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    for (let attempt = 0; ; attempt++) {
      last[host] = Date.now();
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.status === 429 && attempt < 5) { await sleep(15_000 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      text = await res.text();
      break;
    }
    writeFileSync(file, text);
  }
  used.set(url, sha(text));
  return JSON.parse(text) as T;
}

type Session = { session_key: number; session_name: string; date_start: string; date_end: string; location: string; year: number; is_cancelled?: boolean };
type OLap = { driver_number: number; lap_number: number; lap_duration: number | null; date_start: string | null };
type JRace = { season: string; round: string; raceName: string; date: string; Results?: { number: string; Driver: { driverId: string } }[]; Laps?: { number: string; Timings: { driverId: string; time: string }[] }[] };
type MR<T> = { MRData: T };

// ---------- Sessions: the last RACES finished 2026 races whose Jolpica result and laps exist ----------
const sessions = (await get<Session[]>(`${OF1}sessions?year=2026&session_name=Race`)).filter(s => !s.is_cancelled && Date.parse(s.date_end) < Date.now())
  .sort((a, b) => a.date_start.localeCompare(b.date_start));
const schedule = (await get<MR<{ RaceTable: { Races: JRace[] } }>>(`${JOL}2026/races/?format=json&limit=100`)).MRData.RaceTable.Races;
type Pair = { session: Session; round: number; raceName: string; numberOf: Map<string, number> };
const pairs: Pair[] = [];
for (const s of [...sessions].reverse()) {
  if (pairs.length === RACES) break;
  const race = schedule.find(r => Math.abs(Date.parse(r.date) - Date.parse(s.date_start)) < 2 * 86_400_000);
  if (!race) continue;
  const result = (await get<MR<{ RaceTable: { Races: JRace[] } }>>(`${JOL}2026/${race.round}/results/?format=json&limit=100`)).MRData.RaceTable.Races[0];
  if (!result?.Results?.length) continue; // Jolpica has not published this race yet
  pairs.unshift({ session: s, round: +race.round, raceName: race.raceName, numberOf: new Map(result.Results.map(r => [r.Driver.driverId, +r.number])) });
}
console.log('Races:', pairs.map(p => `${p.raceName} (OpenF1 ${p.session.session_key}, Jolpica round ${p.round})`).join('; '));

// The field exactly as the Source Comparison page defines it.
const FIELD: Field = { key: 'time', label: 'Lap time', kind: 'number', unit: 's', ratio: true, tolerance: TOLERANCE_S };

/** Independent implementation of the per-lap classification (written without reading compare.ts's internals). */
function independent(a: Map<number, number | null>, b: Map<number, number | null>) {
  const out = new Map<string, { status: string; diff: number | null }>();
  for (const lap of new Set([...a.keys(), ...b.keys()])) {
    if (!a.has(lap) || !b.has(lap)) { out.set(String(lap), { status: 'MISSING', diff: null }); continue; }
    const x = a.get(lap)!, y = b.get(lap)!;
    if (x === null || y === null) { out.set(String(lap), { status: x === y ? 'MATCH' : 'MISSING', diff: null }); continue; }
    const diff = Math.round((y - x) * 1e6) / 1e6;
    out.set(String(lap), { status: Math.abs(diff) <= TOLERANCE_S ? 'MATCH' : 'DIFFERENCE', diff });
  }
  return out;
}

let rows = 0, identical = 0, bothTimed = 0, agree = 0, onlyOpenF1 = 0, onlyJolpica = 0, untimedOpenF1 = 0;
const mismatches: string[] = [], disagreements: { race: string; car: number; lap: number; openf1: number; jolpica: number; diff: number }[] = [];
const perRace: { race: string; drivers: number; laps: number; bothTimed: number; agree: number }[] = [];
for (const p of pairs) {
  const oLaps = await get<OLap[]>(`${OF1}laps?session_key=${p.session.session_key}`);
  let raceBoth = 0, raceAgree = 0, raceLaps = 0;
  for (const [driverId, number] of p.numberOf) {
    const jl = (await get<MR<{ RaceTable: { Races: JRace[] } }>>(`${JOL}2026/${p.round}/drivers/${driverId}/laps/?format=json&limit=100`)).MRData.RaceTable.Races[0]?.Laps ?? [];
    // A: OpenF1, keyed as the page does (laps with a start time); B: Jolpica.
    const a: Rec[] = oLaps.filter(l => l.driver_number === number && l.date_start).map(l => ({ key: String(l.lap_number), label: `Lap ${l.lap_number}`, values: { time: l.lap_duration } }));
    const b: Rec[] = jl.map(l => ({ key: l.number, label: `Lap ${l.number}`, values: { time: toSeconds(l.Timings[0]?.time) } }));
    const apex = compareSources(a, b, [FIELD]);
    const ind = independent(new Map(a.map(r => [+r.key, r.values.time as number | null])), new Map(b.map(r => [+r.key, r.values.time as number | null])));
    for (const row of apex.rows) {
      rows++;
      const want = ind.get(row.key), cell = row.cells[0];
      if (want && want.status === row.status && (want.diff === null ? cell.abs === null : cell.abs !== null && Math.abs(cell.abs - want.diff) < 1e-9)) identical++;
      else if (mismatches.length < 20) mismatches.push(`${p.raceName} #${number} lap ${row.key}: APEX ${row.status} ${cell.abs}, independent ${want?.status} ${want?.diff}`);
    }
    if (apex.rows.length !== ind.size && mismatches.length < 20) mismatches.push(`${p.raceName} #${number}: ${apex.rows.length} rows, independent ${ind.size}`);
    // Data property: laps both providers time.
    for (const row of apex.rows) {
      const c = row.cells[0];
      raceLaps++;
      if (row.status === 'MISSING') {
        if (c.a === null && c.b !== null) { if (a.some(r => r.key === row.key)) untimedOpenF1++; else onlyJolpica++; }
        else if (c.b === null && c.a !== null) onlyOpenF1++;
        continue;
      }
      if (typeof c.a !== 'number' || typeof c.b !== 'number') continue;
      bothTimed++; raceBoth++;
      if (row.status === 'MATCH') { agree++; raceAgree++; } else if (disagreements.length < 30) disagreements.push({ race: p.raceName, car: number, lap: +row.key, openf1: c.a, jolpica: c.b, diff: c.abs! });
    }
  }
  perRace.push({ race: p.raceName, drivers: p.numberOf.size, laps: raceLaps, bothTimed: raceBoth, agree: raceAgree });
}

const implShare = rows ? identical / rows : 0, agreeShare = bothTimed ? agree / bothTimed : 0;
const git = (...a: string[]) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const commit = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain').length ? '+uncommitted' : ''}`;
const date = new Date().toISOString(), stamp = date.replace(/\D/g, '').slice(0, 14);
const dataset = {
  description: `2026 F1 races: ${pairs.map(p => p.raceName).join(', ')}. OpenF1 laps (licence of the data not confirmed) and Jolpica F1 laps and results (CC BY-NC-SA 4.0), non-commercial use; derived metrics only.`,
  sessions: pairs.map(p => ({ key: p.session.session_key, label: `2026 ${p.raceName} Race (Jolpica round ${p.round})` })),
  responses: used.size, sha256: sha([...used].sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => `${k}:${v}`).join('\n')),
};
const version = MODELS.find(m => m.id === 'source-comparison')!.version;
const base = { date, commit, appVersion: APP_VERSION, dataset, command: 'npm run validation:f1sources', model: 'source-comparison', modelVersion: version };
const records: RealRecord[] = [
  { ...base, id: `real-${stamp}-f1sources-impl`, component: 'Lap-by-lap comparison against an independent implementation',
    question: 'On real lap data of two providers, does APEX’s source comparison classify every lap (MATCH, DIFFERENCE, MISSING) and compute every difference as an independent implementation does?',
    reference: 'An independent implementation of the same rule, written in the validation script (same approach as the lap-statistics record)',
    method: `OpenF1 laps against Jolpica laps per driver for ${pairs.length} races, through compareSources with the Source Comparison page’s lap-time field (tolerance ${TOLERANCE_S} s); each row compared with the independent result.`,
    rule: `${IMPLEMENTATION_SHARE * 100} % of lap rows identical (status and difference to 1e-9 s).`,
    justification: 'The comparison decides what the page reports as agreement or disagreement; any row classified differently from the rule would mislead. Real data brings untimed laps, laps one provider lacks and rounding that synthetic tests may miss.',
    metrics: { races: pairs.length, rows, identical, share: implShare, mismatches },
    result: implShare >= IMPLEMENTATION_SHARE ? 'PASSED' : 'FAILED', scope: 'F1 race lap times, 2026; the position field and the classification and pit-stop comparisons are not covered.',
    limitations: ['An independent implementation checks the computation and matching, not which provider is right.', 'Both providers derive from Formula 1’s timing; agreement between them is not independent of that origin.'] },
  { ...base, id: `real-${stamp}-f1sources-agreement`, component: 'OpenF1 and Jolpica lap times agree (data property)',
    question: 'For laps both providers time, how often do OpenF1 and Jolpica give the same lap time within the page’s tolerance?',
    reference: 'Jolpica F1 lap times (compiled from official results after the event) against OpenF1’s',
    method: `Laps with a time in both providers, per driver and lap number, for ${pairs.length} races; agreement within ${TOLERANCE_S} s. Laps one provider lacks or does not time are counted apart.`,
    rule: `≥ ${AGREEMENT_SHARE * 100} % of laps timed by both agree within ${TOLERANCE_S} s.`,
    justification: 'Lap-time analyses use OpenF1; if a second provider’s times differed often, results would depend on the source. 99 % leaves room for rare corrections between the live feed and the published results.',
    metrics: { bothTimed, agree, share: agreeShare, onlyOpenF1, onlyJolpica, untimedOpenF1, perRace, disagreements },
    result: agreeShare >= AGREEMENT_SHARE ? 'PASSED' : 'FAILED', scope: 'F1 race lap times, 2026.',
    limitations: ['A property of the data, not a check of an APEX model.', 'Both providers derive from Formula 1’s timing.'] },
];
for (const r of records) console.log(`${r.result} ${r.component}: ${JSON.stringify(r.metrics).slice(0, 300)}`);
const list = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as RealRecord[]) : [];
writeFileSync(OUT, `${JSON.stringify(appendRecords(list, records), null, 1)}\n`);
console.log(`${records.length} records appended to ${OUT}`);
