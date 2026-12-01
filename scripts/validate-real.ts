// Real-data validation run (APEX 0.7). Fetches public OpenF1 and Jolpica data (cached in scripts/.cache/real, never
// committed: the data belongs to its providers), runs the checks in src/analysis/realValidation.ts and appends one record
// per check to private/data/real-validation.json with the SHA-256 of every response used. Pass rules are defined in the code
// before the run. Usage: npm run validation:real   (needs network on the first run; then works from the cache)
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MODELS } from '../src/analysis/models.ts';
import {
  ALIGNMENT_RMSE_LIMIT, BRAKE_DETECTION_SHARE, BRAKE_SPACINGS, BRAKE_WITHIN_SHARE, brakingAgreement, brakingZones, HOLDOUT_SHARE, MIN_STINT_LAPS,
  PIT_SHARE, PIT_TOLERANCE, pitAgreement, sectorAlignment, tyreHoldout, type AlignmentLap, type BrakeZone, type StintSeries,
} from '../src/analysis/realValidation.ts';
import { brakeValidated } from '../src/analysis/telemetryQuality.ts';
import { lapIssues } from '../src/data/f1/laps.ts';
import type { CarSample, Interval, Lap, Pit, RaceControl, Session, Stint, Weather } from '../src/data/f1/openf1.ts';
import { appendRecords, type RealRecord } from '../src/data/validationRuns.ts';
import { lapTrace } from '../src/lib/telemetry.ts';
import { linearFit, mad, mean, median, outliers, sd } from '../src/lib/stats.ts';
import { APP_VERSION } from '../src/version.ts';

const root = new URL('..', import.meta.url).pathname;
const CACHE = `${root}scripts/.cache/real/`, OUT = process.env.APEX_REAL_OUT ?? `${root}private/data/real-validation.json`;
mkdirSync(CACHE, { recursive: true });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ms = (iso: string) => Date.parse(iso.replace(/(\.\d{3})\d+/, '$1'));

/** Cached GET: the same URL always returns the same stored bytes; uncached requests are spaced for the free tiers. */
const last: Record<string, number> = {};
async function get<T>(url: string, used: Map<string, string>): Promise<T> {
  const file = `${CACHE}${sha(url).slice(0, 32)}.json`;
  let text: string;
  if (existsSync(file)) text = readFileSync(file, 'utf8');
  else {
    const host = new URL(url).host, gap = host.includes('openf1') ? 2100 : 400;
    const wait = (last[host] ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    for (let attempt = 0; ; attempt++) {
      last[host] = Date.now();
      const res = await fetch(url);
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
const datasetHash = (used: Map<string, string>) => sha(JSON.stringify([...used].sort(([a], [b]) => a.localeCompare(b))));
const OF1 = 'https://api.openf1.org/v1/', JOL = 'https://api.jolpi.ca/ergast/f1/';
const iso = (t: number) => new Date(t).toISOString().slice(0, 23);

const git = (...a: string[]) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const commit = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain').length ? '+uncommitted' : ''}`;
const now = new Date().toISOString(), stamp = now.replace(/[-:.TZ]/g, '').slice(0, 14);
const version = (id: string) => MODELS.find(m => m.id === id)!.version;
const base = { date: now, commit, appVersion: APP_VERSION, command: 'npm run validation:real' };
const label = (s: Session) => `${s.year} ${s.location} ${s.session_name} (${s.session_key})`;

// ---------- Sessions: the last four finished 2026 races, and the São Paulo qualifying and race ----------
const all = new Map<string, string>();
const races = (await get<Session[]>(`${OF1}sessions?year=2026&session_name=Race`, all))
  .filter(s => !s.is_cancelled && Date.parse(s.date_end) < Date.now()).sort((a, b) => a.date_start.localeCompare(b.date_start)).slice(-4);
const [quali] = await get<Session[]>(`${OF1}sessions?session_key=11408`, all), [saoRace] = await get<Session[]>(`${OF1}sessions?session_key=11412`, all);
console.log('Races:', races.map(label).join('; '));
const records: RealRecord[] = [];

// ---------- 1. Telemetry alignment and braking estimation (São Paulo qualifying and race) ----------
{
  const used = new Map<string, string>(), alignRows: AlignmentLap[] = [], zones: BrakeZone[] = [];
  let laps = 0, brakeChannel = 0;
  for (const s of [quali, saoRace]) {
    const lapsAll = await get<Lap[]>(`${OF1}laps?session_key=${s.session_key}`, used);
    const rc = await get<RaceControl[]>(`${OF1}race_control?session_key=${s.session_key}`, used);
    const issues = lapIssues(lapsAll, rc);
    const ok = (l: Lap) => l.lap_duration && l.duration_sector_1 && l.duration_sector_2 && l.duration_sector_3 && l.date_start && !l.is_pit_out_lap;
    for (const n of [...new Set(lapsAll.map(l => l.driver_number))].sort((a, b) => a - b)) {
      const own = lapsAll.filter(l => l.driver_number === n && ok(l));
      // Qualifying: the driver's fastest lap. Race: the clean lap nearest to lap 30.
      const pick = s.session_key === quali.session_key ? own.sort((a, b) => a.lap_duration! - b.lap_duration!)[0]
        : own.filter(l => issues.get(l) === null).sort((a, b) => Math.abs(a.lap_number - 30) - Math.abs(b.lap_number - 30))[0];
      if (!pick) continue;
      const start = ms(pick.date_start!), end = start + pick.lap_duration! * 1000;
      const car = await get<CarSample[]>(`${OF1}car_data?session_key=${s.session_key}&driver_number=${n}&date>=${iso(start - 1000)}&date<=${iso(end + 1000)}`, used);
      const tr = lapTrace(car.map(c => ({ t: ms(c.date), speed: c.speed, throttle: c.throttle, brake: c.brake, rpm: c.rpm, gear: c.n_gear, drs: c.drs })), start, end);
      if (!tr) continue;
      laps++;
      alignRows.push({ id: `${s.session_key}:${n}:${pick.lap_number}`, trace: tr, s1: pick.duration_sector_1!, s2: pick.duration_sector_2! });
      if (brakeValidated(tr.brake)) { brakeChannel++; zones.push(...brakingZones(`${s.session_key}:${n}:${pick.lap_number}`, tr)); }
    }
  }
  const sessions = [quali, saoRace].map(s => ({ key: s.session_key, label: label(s) }));
  const dataset = { description: 'OpenF1 laps, race control and car data of one lap per driver (qualifying: fastest; race: clean lap nearest lap 30)', sessions, responses: used.size, sha256: datasetHash(used) };
  // Alignment is checked per session (each session has its own loop positions).
  const perSession = [quali, saoRace].map(s => ({ session: s.session_key, ...sectorAlignment(alignRows.filter(r => r.id.startsWith(`${s.session_key}:`))) }));
  const passed = perSession.every(p => p.passed);
  records.push({
    ...base, id: `real-${stamp}-alignment`, model: 'telemetry-alignment', modelVersion: version('telemetry-alignment'), component: 'Time and distance alignment of laps',
    question: 'Does the integrated distance put each lap at the same place when the official sector timing loops are passed, so that time deltas between laps are right at those points?',
    reference: 'Official sector times (timing loops at fixed positions), independent of the car-data clock and speed sensor', dataset,
    method: 'For each lap, the distance at its official S1 and S1+S2 times; the session median of those distances stands for each loop; error = telemetry time to reach that distance − official cumulative sector time.',
    rule: `RMSE ≤ ${ALIGNMENT_RMSE_LIMIT} s at both sector boundaries, in every session.`,
    justification: 'The time-delta chart is meant to locate gains and losses of a tenth of a second; a larger alignment error at independent timing points would misplace them.',
    metrics: { laps, perSession: perSession.map(p => ({ session: p.session, s1: p.s1, s2: p.s2, distanceMetres: p.distance, loops: p.loops, passed: p.passed })) },
    result: passed ? 'PASSED' : 'FAILED',
    scope: `${laps} laps of the 2026 São Paulo GP qualifying and race (Interlagos), OpenF1 car data at its native ~3.7 Hz.`,
    limitations: ['One circuit; other layouts and wet sessions are not covered.', 'Relative check: the loop position is estimated from the same laps, so an error common to all laps is not seen.', 'Lap ends are pinned to the official lap time by the method, so only mid-lap points are informative.'],
  });
  const agreement = brakingAgreement(zones);
  records.push({
    ...base, id: `real-${stamp}-braking`, model: 'corner-analysis', modelVersion: version('corner-analysis'), component: 'ESTIMATED BRAKING start point (speed-derived)',
    question: 'Where no usable brake channel exists, does the speed-derived estimate find the braking point that the measured brake channel shows?',
    reference: 'Measured on/off brake channel (direct measurement of brake application) on laps where it validates', dataset,
    method: 'Braking zones from the measured channel (≥ 30 km/h lost); corner metrics computed with the channel and again with it removed; start-point difference in metres and seconds.',
    rule: `Estimated start within ±${BRAKE_SPACINGS} sample spacings of the measured start in ≥ ${BRAKE_WITHIN_SHARE * 100} % of detected zones, and ≥ ${BRAKE_DETECTION_SHARE * 100} % of zones detected.`,
    justification: 'Both onsets are quantised to the ~3.7 Hz samples (one spacing ≈ 20 m at 300 km/h); the estimate is meant to locate braking points at the resolution the data supports.',
    metrics: { lapsWithValidatedBrake: brakeChannel, ...agreement }, result: agreement.passed ? 'PASSED' : 'FAILED',
    scope: `${agreement.zones} braking zones on ${brakeChannel} laps at Interlagos (2026 qualifying and race).`,
    limitations: ['The reference is on/off: it shows when the pedal is applied, not how hard; braking intensity stays unvalidated.', 'Zones are found from the measured channel, so false detections of the estimate outside them are not counted.'],
  });
}

// ---------- 2. Tyre models on held-out laps (last four 2026 races) ----------
{
  const used = new Map<string, string>(), series: StintSeries[] = [];
  const counts = { stints: 0, wet: 0, nonDry: 0, short: 0, traffic: 0, outliers: 0, neutralised: 0 };
  for (const s of races) {
    const k = s.session_key;
    // Sequential: parallel calls would defeat the spacing for the free tier.
    const laps = await get<Lap[]>(`${OF1}laps?session_key=${k}`, used), stints = await get<Stint[]>(`${OF1}stints?session_key=${k}`, used);
    const rc = await get<RaceControl[]>(`${OF1}race_control?session_key=${k}`, used), weather = await get<Weather[]>(`${OF1}weather?session_key=${k}`, used);
    const intervals = await get<Interval[]>(`${OF1}intervals?session_key=${k}`, used);
    const issues = lapIssues(laps, rc);
    for (const st of stints) {
      if (st.lap_end === null) continue;
      counts.stints++;
      if (!['SOFT', 'MEDIUM', 'HARD'].includes(st.compound ?? '')) { counts.nonDry++; continue; }
      const own = laps.filter(l => l.driver_number === st.driver_number && l.lap_number >= st.lap_start && l.lap_number <= st.lap_end!).sort((a, b) => a.lap_number - b.lap_number);
      const timed = own.filter(l => l.date_start && l.lap_duration);
      if (!timed.length) continue;
      const from = ms(timed[0].date_start!), to = ms(timed.at(-1)!.date_start!) + timed.at(-1)!.lap_duration! * 1000;
      if (weather.some(w => w.rainfall > 0 && ms(w.date) >= from && ms(w.date) <= to)) { counts.wet++; continue; }
      counts.neutralised += own.filter(l => issues.get(l) === 'SC/VSC').length;
      const myGaps = intervals.filter(i => i.driver_number === st.driver_number && typeof i.interval === 'number');
      const clean = own.filter(l => issues.get(l) === null).filter(l => {
        const a = ms(l.date_start!), b = a + l.lap_duration! * 1000;
        const traffic = myGaps.some(i => { const t = ms(i.date); return t >= a && t <= b && (i.interval as number) < 1.0; });
        if (traffic) counts.traffic++;
        return !traffic;
      });
      const flags = outliers(clean.map(l => l.lap_duration!));
      counts.outliers += flags.filter(Boolean).length;
      const kept = clean.filter((_, i) => !flags[i]);
      if (kept.length < MIN_STINT_LAPS) { counts.short++; continue; }
      series.push({ id: `${k}:${st.driver_number}:${st.stint_number}`, compound: st.compound!, ages: kept.map(l => (st.tyre_age_at_start ?? 0) + l.lap_number - st.lap_start), times: kept.map(l => l.lap_duration!) });
    }
  }
  const r = tyreHoldout(series);
  records.push({
    ...base, id: `real-${stamp}-tyres`, model: 'tyre-degradation', modelVersion: version('tyre-degradation'), component: 'Lap-time trend within a stint (selected model)',
    question: 'Fitted on the first 60 % of a stint’s clean laps, does the model predict the remaining laps better than assuming constant pace?',
    reference: 'Observed lap times of the held-out last 40 % of each stint (official timing), never used for fitting',
    dataset: { description: 'OpenF1 laps, stints, race control, weather and intervals of the last four finished 2026 races', sessions: races.map(s => ({ key: s.session_key, label: label(s) })), responses: used.size, sha256: datasetHash(used) },
    method: `Dry compounds only; no rainfall during the stint; SC/VSC, lap 1, in- and out-laps removed; laps within 1.0 s of the car ahead (OpenF1 interval) removed as traffic; modified-z outliers removed; stints with ≥ ${MIN_STINT_LAPS} remaining laps; calibration = first ${100 - HOLDOUT_SHARE * 100} %, validation = last ${HOLDOUT_SHARE * 100} %; no fuel correction (the app's default).`,
    rule: 'The selected model has a lower validation MAE than the constant-pace baseline in more than half of the stints, and a positive median MAE improvement.',
    justification: 'The model is used to describe how lap times evolve over a stint; if it cannot beat constant pace on unseen laps of the same stint, the fitted trend carries no reliable information.',
    metrics: { exclusions: counts, models: r.models, compounds: r.compounds, stints: r.rows }, result: r.passed ? 'PASSED' : 'FAILED',
    scope: `${r.rows.length} dry stints from ${races.length} 2026 races; extrapolation over the last ${HOLDOUT_SHARE * 100} % of each stint.`,
    limitations: ['The lap-time trend mixes tyre wear with fuel burn, track evolution, traffic and driver management; this checks the fitted trend, not tyre wear.', 'Within-stint extrapolation only; predicting another driver’s or race’s stint is not tested.', 'Traffic is detected from OpenF1 intervals sampled every few seconds and only for the car ahead.'],
  });
}

// ---------- 3. Pit-lane time: OpenF1 against Jolpica ----------
{
  const used = new Map<string, string>();
  const schedule = await get<{ MRData: { RaceTable: { Races: { round: string; date: string }[] } } }>(`${JOL}2026.json`, used);
  const a: { driver: number; lap: number; lane: number | null }[] = [], b: { driver: number; lap: number; duration: number | null }[] = [];
  const toSec = (v: string) => { const p = v.split(':').map(Number); return p.length === 2 ? p[0] * 60 + p[1] : p[0]; };
  for (const s of races) {
    // Jolpica dates are local race days; night races fall on the next UTC day.
    const round = schedule.MRData.RaceTable.Races.find(r => Math.abs(Date.parse(r.date) - Date.parse(s.date_start.slice(0, 10))) <= 86_400_000)?.round;
    if (!round) continue;
    const pits = await get<Pit[]>(`${OF1}pit?session_key=${s.session_key}`, used);
    const res = await get<{ MRData: { RaceTable: { Races: { Results: { number: string; Driver: { driverId: string } }[] }[] } } }>(`${JOL}2026/${round}/results.json?limit=100`, used);
    const stops = await get<{ MRData: { RaceTable: { Races: { PitStops?: { driverId: string; lap: string; duration: string }[] }[] } } }>(`${JOL}2026/${round}/pitstops.json?limit=200`, used);
    const numberOf = new Map((res.MRData.RaceTable.Races[0]?.Results ?? []).map(r => [r.Driver.driverId, Number(r.number)]));
    a.push(...pits.map(p => ({ driver: p.driver_number + s.session_key * 1000, lap: p.lap_number, lane: p.lane_duration ?? p.pit_duration })));
    b.push(...(stops.MRData.RaceTable.Races[0]?.PitStops ?? []).map(p => ({ driver: (numberOf.get(p.driverId) ?? -1) + s.session_key * 1000, lap: Number(p.lap), duration: toSec(p.duration) })));
  }
  const r = pitAgreement(a, b);
  records.push({
    ...base, id: `real-${stamp}-pits`, model: 'pit-stops-f1', modelVersion: version('pit-stops-f1'), component: 'Pit-lane time per stop',
    question: 'Do the pit-lane times APEX shows (OpenF1) agree with an independently published copy (Jolpica)?',
    reference: 'Jolpica F1 pit-stop durations (Ergast-compatible publication) for the same races, matched by car number and lap',
    dataset: { description: 'OpenF1 pit records and Jolpica results and pit stops of the last four finished 2026 races', sessions: races.map(s => ({ key: s.session_key, label: label(s) })), responses: used.size, sha256: datasetHash(used) },
    method: 'Stops matched by car number and in-lap; difference = OpenF1 lane duration − Jolpica duration.',
    rule: `≥ ${PIT_SHARE * 100} % of matched stops agree within ${PIT_TOLERANCE} s.`,
    justification: 'The pit table shows pit-lane time to 0.1 s; disagreement beyond that between two publications would make the displayed values unreliable.',
    metrics: { openf1Stops: r.openf1, jolpicaStops: r.jolpica, matched: r.matched, withinShare: r.withinShare, difference: r.metrics, largest: [...r.pairs].sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)).slice(0, 5).map(p => ({ session: Math.floor(p.driver / 1000), car: p.driver % 1000, lap: p.lap, diff: p.diff })) },
    result: r.passed ? 'PASSED' : 'FAILED',
    scope: `${r.matched} matched stops in ${races.length} 2026 races. Stationary time has no independent reference and is not validated.`,
    limitations: ['Both publications may derive from the same official timing, so agreement shows consistency of publication, not measurement accuracy.', 'Stops present in only one source are counted but not compared.'],
  });
}

// ---------- 4. Lap statistics against an independent implementation (Python statistics) ----------
{
  const py = `${root}scripts/fastf1/.venv/bin/python`;
  const used = new Map<string, string>(), sets: { id: string; laps: number[]; times: number[] }[] = [];
  for (const s of races) {
    const laps = await get<Lap[]>(`${OF1}laps?session_key=${s.session_key}`, used), rc = await get<RaceControl[]>(`${OF1}race_control?session_key=${s.session_key}`, used);
    const issues = lapIssues(laps, rc);
    for (const n of [...new Set(laps.map(l => l.driver_number))]) {
      const own = laps.filter(l => l.driver_number === n && issues.get(l) === null).sort((x, y) => x.lap_number - y.lap_number);
      if (own.length >= 3) sets.push({ id: `${s.session_key}:${n}`, laps: own.map(l => l.lap_number), times: own.map(l => l.lap_duration!) });
    }
  }
  if (!existsSync(py)) console.log('Python environment missing (scripts/fastf1/.venv): lap-statistics check NOT PERFORMED.');
  else {
    const code = 'import json,sys,statistics as st\nd=json.load(sys.stdin)\nout={}\nfor s in d:\n  t=s["times"];m=st.median(t)\n  out[s["id"]]={"mean":st.mean(t),"median":m,"sd":st.stdev(t),"mad":st.median([abs(x-m) for x in t]),"slope":st.linear_regression(s["laps"],t).slope}\nprint(json.dumps(out))';
    const run = spawnSync(py, ['-I', '-c', code], { input: JSON.stringify(sets), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const ref = JSON.parse(run.stdout) as Record<string, Record<string, number>>;
    const pyVersion = spawnSync(py, ['-I', '-c', 'import sys;print(sys.version.split()[0])'], { encoding: 'utf8' }).stdout.trim();
    let maxDiff = 0, values = 0;
    for (const s of sets) {
      const ours = { mean: mean(s.times)!, median: median(s.times)!, sd: sd(s.times)!, mad: mad(s.times)!, slope: linearFit(s.laps, s.times)!.slope };
      for (const k of Object.keys(ours) as (keyof typeof ours)[]) { maxDiff = Math.max(maxDiff, Math.abs(ours[k] - ref[s.id][k])); values++; }
    }
    records.push({
      ...base, id: `real-${stamp}-lapstats`, model: 'lap-statistics', modelVersion: version('lap-statistics'), component: 'Mean, median, sample SD, MAD and trend slope',
      question: 'Do APEX’s lap statistics equal an independent implementation on real lap data?',
      reference: `Python ${pyVersion} standard library statistics module (mean, median, stdev, linear_regression), run on the same laps`,
      dataset: { description: 'Clean laps per driver (lap 1, in/out-laps and SC/VSC laps removed) of the last four finished 2026 races, OpenF1', sessions: races.map(s => ({ key: s.session_key, label: label(s) })), responses: used.size, sha256: datasetHash(used) },
      method: 'The same lap sets go to both implementations; the largest absolute difference over every statistic and set is reported.',
      rule: 'Largest absolute difference ≤ 1e-9 s (or s/lap) over every statistic and lap set.',
      justification: 'These are standard descriptive statistics; agreement to floating-point precision with an independent implementation verifies the computation.',
      metrics: { sets: sets.length, values, maxAbsDifference: maxDiff }, result: maxDiff <= 1e-9 ? 'PASSED' : 'FAILED',
      scope: `${sets.length} lap sets (${values} values) from ${races.length} 2026 races.`,
      limitations: ['Verifies the computation only; whether a statistic is meaningful for a set of laps (mixed conditions, traffic) is not something this check can show.', 'The outlier rule (modified z-score) is APEX’s own definition and is not part of this comparison.'],
    });
  }
}

const list = JSON.parse(readFileSync(OUT, 'utf8')) as RealRecord[];
writeFileSync(OUT, `${JSON.stringify(appendRecords(list, records), null, 1)}\n`);
for (const r of records) console.log(`${r.result.padEnd(6)} ${r.model} · ${r.component} · ${r.scope}`);
