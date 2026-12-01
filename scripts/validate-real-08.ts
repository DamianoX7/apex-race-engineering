// APEX 0.8 revalidation of the three F1 models that failed in 0.7, on data they were not tuned on. Public OpenF1 data,
// cached in scripts/.cache/real (shared with npm run validation:real, never committed). Rules are fixed in
// src/analysis/realValidation.ts before the run; records are appended to private/data/real-validation.json and the 0.7
// records stay as they are. Usage: npm run validation:real08   (APEX_REAL_OUT redirects the output for a dry run)
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MODELS } from '../src/analysis/models.ts';
import {
  alignmentStudy, ALIGNMENT_RMSE_LIMIT, BRAKE_DETECTION_SHARE, BRAKE_SPACINGS, BRAKE_WITHIN_SHARE, brakingAgreement, brakingDistribution, brakingZones,
  MIN_STINT_LAPS, pickThreshold, TYRE_HORIZONS, tyreHorizons, type BrakeZone, type StintSeries, type StudyLap,
} from '../src/analysis/realValidation.ts';
import { EST_BRAKE_DECEL } from '../src/analysis/corners.ts';
import { brakeValidated } from '../src/analysis/telemetryQuality.ts';
import { lapIssues } from '../src/data/f1/laps.ts';
import type { CarSample, Interval, Lap, RaceControl, Session, Stint, Weather } from '../src/data/f1/openf1.ts';
import { appendRecords, type RealRecord } from '../src/data/validationRuns.ts';
import { lapTrace, type RawSample } from '../src/lib/telemetry.ts';
import { median, outliers } from '../src/lib/stats.ts';
import { APP_VERSION } from '../src/version.ts';

const root = new URL('..', import.meta.url).pathname;
const CACHE = `${root}scripts/.cache/real/`, OUT = process.env.APEX_REAL_OUT ?? `${root}private/data/real-validation.json`;
mkdirSync(CACHE, { recursive: true });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ms = (iso: string) => Date.parse(iso.replace(/(\.\d{3})\d+/, '$1'));
const iso = (t: number) => new Date(t).toISOString().slice(0, 23);
let lastCall = 0;
/** Same cache layout as scripts/validate-real.ts: one file per URL, so earlier responses are reused byte for byte. */
async function get<T>(url: string, used: Map<string, string>): Promise<T> {
  const file = `${CACHE}${sha(url).slice(0, 32)}.json`;
  let text: string;
  if (existsSync(file)) text = readFileSync(file, 'utf8');
  else {
    await sleep(Math.max(0, lastCall + 2100 - Date.now()));
    for (let attempt = 0; ; attempt++) {
      lastCall = Date.now();
      // A dropped connection or timeout is retried like a rate limit; the cache keeps everything fetched so far.
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(e => { if (attempt < 5) return null; throw e; });
      if (!res) { await sleep(10_000 * (attempt + 1)); continue; }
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
const OF1 = 'https://api.openf1.org/v1/';
const git = (...a: string[]) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const commit = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain').length ? '+uncommitted' : ''}`;
const now = new Date().toISOString(), stamp = now.replace(/[-:.TZ]/g, '').slice(0, 14);
const version = (id: string) => MODELS.find(m => m.id === id)!.version;
const base = { date: now, commit, appVersion: APP_VERSION, command: 'npm run validation:real08' };
const label = (s: Session) => `${s.year} ${s.location} ${s.session_name} (${s.session_key})`;
const sample = (c: CarSample): RawSample => ({ t: ms(c.date), speed: c.speed, throttle: c.throttle, brake: c.brake, rpm: c.rpm, gear: c.n_gear, drs: c.drs });
const records: RealRecord[] = [];
const all = new Map<string, string>();

const races = (await get<Session[]>(`${OF1}sessions?year=2026&session_name=Race`, all))
  .filter(s => !s.is_cancelled && Date.parse(s.date_end) < Date.now()).sort((a, b) => a.date_start.localeCompare(b.date_start));
// New circuits for alignment and braking: Austin and Mexico City (0.7 used São Paulo only).
const study: Session[] = [];
for (const loc of ['Austin', 'Mexico City']) {
  const race = races.find(r => r.location === loc);
  if (!race) throw new Error(`no 2026 race at ${loc}`);
  const quali = (await get<Session[]>(`${OF1}sessions?meeting_key=${race.meeting_key}`, all)).find(s => s.session_name === 'Qualifying');
  if (quali) study.push(quali);
  study.push(race);
}
console.log('Study sessions:', study.map(label).join('; '));

// ---------- Laps for alignment and braking ----------
const used = new Map<string, string>();
const lapsBySession = new Map<number, StudyLap[]>(), halfRate = new Map<number, StudyLap[]>();
const zonesNew: BrakeZone[] = [], tracesNew: { id: string; trace: NonNullable<ReturnType<typeof lapTrace>> }[] = [];
for (const s of study) {
  const lapsAll = await get<Lap[]>(`${OF1}laps?session_key=${s.session_key}`, used);
  const rc = await get<RaceControl[]>(`${OF1}race_control?session_key=${s.session_key}`, used);
  const issues = lapIssues(lapsAll, rc);
  const ok = (l: Lap) => l.lap_duration && l.duration_sector_1 && l.duration_sector_2 && l.duration_sector_3 && l.date_start && !l.is_pit_out_lap && issues.get(l) === null;
  const rows: StudyLap[] = [], half: StudyLap[] = [];
  for (const n of [...new Set(lapsAll.map(l => l.driver_number))].sort((a, b) => a - b)) {
    const own = lapsAll.filter(l => l.driver_number === n && ok(l));
    // Qualifying: the two fastest clean laps. Race: the clean laps nearest laps 15, 30 and 45.
    const picks = s.session_name === 'Qualifying' ? [...own].sort((a, b) => a.lap_duration! - b.lap_duration!).slice(0, 2)
      : [15, 30, 45].map(t => [...own].sort((a, b) => Math.abs(a.lap_number - t) - Math.abs(b.lap_number - t))[0]).filter((l, i, a) => l && a.indexOf(l) === i);
    for (const pick of picks) {
      const start = ms(pick.date_start!), end = start + pick.lap_duration! * 1000;
      const car = await get<CarSample[]>(`${OF1}car_data?session_key=${s.session_key}&driver_number=${n}&date>=${iso(start - 1000)}&date<=${iso(end + 1000)}`, used);
      const tr = lapTrace(car.map(sample), start, end), trHalf = lapTrace(car.filter((_, i) => i % 2 === 0).map(sample), start, end);
      if (!tr) continue;
      const id = `${s.session_key}:${n}:${pick.lap_number}`;
      rows.push({ id, car: String(n), trace: tr, s1: pick.duration_sector_1!, s2: pick.duration_sector_2! });
      if (trHalf) half.push({ id, car: String(n), trace: trHalf, s1: pick.duration_sector_1!, s2: pick.duration_sector_2! });
      if (brakeValidated(tr.brake)) { zonesNew.push(...brakingZones(id, tr)); tracesNew.push({ id, trace: tr }); }
    }
  }
  lapsBySession.set(s.session_key, rows); halfRate.set(s.session_key, half);
}
const sessions = study.map(s => ({ key: s.session_key, label: label(s) }));
const dataset = { description: 'OpenF1 laps, race control and car data: two fastest clean qualifying laps and the race laps nearest laps 15, 30 and 45, per driver (Austin and Mexico City 2026)', sessions, responses: used.size, sha256: datasetHash(used) };

// ---------- 1. Alignment: raw, scaled (as the app does) and time fraction ----------
{
  const per = study.map(s => ({ session: s.session_key, label: label(s), ...alignmentStudy(lapsBySession.get(s.session_key)!), halfRate: alignmentStudy(halfRate.get(s.session_key)!).methods.scaled }));
  const cross = median(per.map(p => p.methods.scaled.crossCar.rmse!).filter(Number.isFinite));
  records.push({
    ...base, id: `real-${stamp}-alignment08`, model: 'telemetry-alignment', modelVersion: version('telemetry-alignment'), component: 'Time delta between laps with the comparison lap scaled to the reference length (as the app draws it)',
    question: 'With each lap’s integrated distance scaled to a common length, as the time-delta chart does, do laps line up at the official sector loops, for laps of the same car and of different cars?',
    reference: 'Official sector times (timing loops at fixed positions), independent of the car-data clock and speed sensor', dataset,
    method: 'Per session: loop positions as the median over laps of each lap’s position at its official S1 and S1+S2 times, under three alignments (raw integrated distance as in 0.7, distance scaled to the session median lap length, fraction of lap time); per-lap error = time to reach the loop − official time; pair error = difference of two laps’ errors at the same loop. Also the scaled method at half the sampling rate (every second sample).',
    rule: `Scaled method: RMSE ≤ ${ALIGNMENT_RMSE_LIMIT} s at both sector boundaries, in every session (the 0.7 limit).`,
    justification: 'The time-delta chart scales the comparison lap to the reference lap’s length; the 0.7 check measured unscaled distance, which the chart does not use. The limit is unchanged: deltas are read at a tenth of a second.',
    metrics: { perSession: per.map(p => ({ session: p.session, label: p.label, laps: p.laps, lengthSpreadPct: p.lengthSpreadPct, methods: p.methods, scaledAtHalfRate: p.halfRate, passed: p.passed })), crossCarRmseMedian: cross, reliableCrossCarDeltaS: cross === null ? null : 2 * cross },
    result: per.every(p => p.passed) ? 'PASSED' : 'FAILED',
    scope: `${per.reduce((a, p) => a + p.laps, 0)} laps at Austin and Mexico City 2026 (qualifying and race), OpenF1 car data at ~3.7 Hz.`,
    limitations: ['Relative check: loop positions come from the same laps, so an error common to all laps is not seen.', 'Two circuits, dry sessions; wet running and other layouts are not covered.', 'Lap ends are pinned to the official lap time, so only mid-lap points are informative.'],
  });
}

// ---------- 2. Braking: current threshold on new circuits, and a candidate calibrated on São Paulo ----------
{
  const agreement = brakingAgreement(zonesNew), dist = brakingDistribution(zonesNew);
  records.push({
    ...base, id: `real-${stamp}-braking08`, model: 'corner-analysis', modelVersion: version('corner-analysis'), component: `ESTIMATED BRAKING start point, current threshold (${EST_BRAKE_DECEL} m/s²), new circuits`,
    question: 'On circuits it was never checked on, does the speed-derived estimate find the braking point the measured brake channel shows?',
    reference: 'Measured on/off brake channel on laps where it validates', dataset,
    method: 'As in 0.7 (zones from the measured channel, corner metrics with and without it), plus the distribution of signed errors and the worst cases.',
    rule: `Estimated start within ±${BRAKE_SPACINGS} sample spacings of the measured start in ≥ ${BRAKE_WITHIN_SHARE * 100} % of detected zones, and ≥ ${BRAKE_DETECTION_SHARE * 100} % detected (the 0.7 rule).`,
    justification: 'Unchanged from 0.7: the estimate is meant to locate braking points at the resolution of ~3.7 Hz data.',
    metrics: { ...agreement, distribution: dist }, result: agreement.passed ? 'PASSED' : 'FAILED',
    scope: `${agreement.zones} braking zones on ${tracesNew.length} laps at Austin and Mexico City 2026.`,
    limitations: ['The reference is on/off: braking intensity stays unvalidated.', 'False detections outside measured zones are not counted.', 'Lift-and-coast, engine braking and energy recovery lower speed without the brake and cannot be told apart from braking using speed alone.'],
  });
  // Calibration on the 0.7 laps (São Paulo, cached), never on the new circuits.
  const cal = new Map<string, string>(), calZones: Record<number, BrakeZone[]> = {};
  const thresholds = [5, 6, 7, 8, 9, 10, 11, 12];
  for (const key of [11408, 11412]) {
    const lapsAll = await get<Lap[]>(`${OF1}laps?session_key=${key}`, cal);
    const rc = await get<RaceControl[]>(`${OF1}race_control?session_key=${key}`, cal);
    const issues = lapIssues(lapsAll, rc);
    const ok = (l: Lap) => l.lap_duration && l.duration_sector_1 && l.duration_sector_2 && l.duration_sector_3 && l.date_start && !l.is_pit_out_lap;
    for (const n of [...new Set(lapsAll.map(l => l.driver_number))].sort((a, b) => a - b)) {
      const own = lapsAll.filter(l => l.driver_number === n && ok(l));
      const pick = key === 11408 ? own.sort((a, b) => a.lap_duration! - b.lap_duration!)[0] : own.filter(l => issues.get(l) === null).sort((a, b) => Math.abs(a.lap_number - 30) - Math.abs(b.lap_number - 30))[0];
      if (!pick) continue;
      const start = ms(pick.date_start!), end = start + pick.lap_duration! * 1000;
      const car = await get<CarSample[]>(`${OF1}car_data?session_key=${key}&driver_number=${n}&date>=${iso(start - 1000)}&date<=${iso(end + 1000)}`, cal);
      const tr = lapTrace(car.map(sample), start, end);
      if (!tr || !brakeValidated(tr.brake)) continue;
      for (const d of thresholds) (calZones[d] ??= []).push(...brakingZones(`${key}:${n}`, tr, d));
    }
  }
  const pick = pickThreshold(thresholds.map(d => ({ decel: d, agreement: brakingAgreement(calZones[d] ?? []) })))!;
  const candZones = tracesNew.flatMap(t => brakingZones(t.id, t.trace, pick.decel)), cand = brakingAgreement(candZones);
  records.push({
    ...base, id: `real-${stamp}-brakecand08`, model: 'corner-analysis', modelVersion: version('corner-analysis'), component: `Candidate threshold ${pick.decel} m/s² (calibrated on São Paulo), new circuits`,
    question: 'Would a deceleration threshold chosen on other data (the 0.7 São Paulo laps) pass the braking rule on the new circuits? The app keeps its current threshold unless it does.',
    reference: 'Measured on/off brake channel on laps where it validates', dataset: { ...dataset, responses: dataset.responses + cal.size },
    method: `Thresholds ${thresholds.join(', ')} m/s² evaluated on the São Paulo laps; the one with the highest within-share (ties: more detections) is then applied to the new circuits.`,
    rule: `As above: ±${BRAKE_SPACINGS} spacings in ≥ ${BRAKE_WITHIN_SHARE * 100} % of detected zones and ≥ ${BRAKE_DETECTION_SHARE * 100} % detected.`,
    justification: 'Choosing the threshold on one dataset and judging it on another keeps the calibration out of the validation.',
    metrics: { calibration: thresholds.map(d => ({ decel: d, ...brakingAgreement(calZones[d] ?? []) })), chosen: pick.decel, validation: { ...cand, distribution: brakingDistribution(candZones) } },
    result: cand.passed ? 'PASSED' : 'FAILED',
    scope: `Calibration: São Paulo 2026; validation: ${cand.zones} zones at Austin and Mexico City 2026.`,
    limitations: ['Investigation only: the app’s threshold changes only if this passes, with a new method version.', 'The reference is on/off.'],
  });
}

// ---------- 3. Tyre trend: prediction error by horizon (last eight finished 2026 races) ----------
{
  const tu = new Map<string, string>(), series: StintSeries[] = [];
  const confounders = { stints: 0, wet: 0, nonDry: 0, short: 0, traffic: 0, outliers: 0, neutralised: 0, compounds: {} as Record<string, number>, trackTemp: [] as number[] };
  const eight = races.slice(-8);
  for (const s of eight) {
    const k = s.session_key;
    const laps = await get<Lap[]>(`${OF1}laps?session_key=${k}`, tu), stints = await get<Stint[]>(`${OF1}stints?session_key=${k}`, tu);
    const rc = await get<RaceControl[]>(`${OF1}race_control?session_key=${k}`, tu), weather = await get<Weather[]>(`${OF1}weather?session_key=${k}`, tu);
    const intervals = await get<Interval[]>(`${OF1}intervals?session_key=${k}`, tu);
    const issues = lapIssues(laps, rc);
    for (const st of stints) {
      if (st.lap_end === null) continue;
      confounders.stints++;
      if (!['SOFT', 'MEDIUM', 'HARD'].includes(st.compound ?? '')) { confounders.nonDry++; continue; }
      const own = laps.filter(l => l.driver_number === st.driver_number && l.lap_number >= st.lap_start && l.lap_number <= st.lap_end!).sort((a, b) => a.lap_number - b.lap_number);
      const timed = own.filter(l => l.date_start && l.lap_duration);
      if (!timed.length) continue;
      const from = ms(timed[0].date_start!), to = ms(timed.at(-1)!.date_start!) + timed.at(-1)!.lap_duration! * 1000;
      const w = weather.filter(x => ms(x.date) >= from && ms(x.date) <= to);
      if (w.some(x => x.rainfall > 0)) { confounders.wet++; continue; }
      confounders.neutralised += own.filter(l => issues.get(l) === 'SC/VSC').length;
      const gaps = intervals.filter(i => i.driver_number === st.driver_number && typeof i.interval === 'number');
      const clean = own.filter(l => issues.get(l) === null).filter(l => {
        const a = ms(l.date_start!), b = a + l.lap_duration! * 1000;
        const traffic = gaps.some(i => { const t = ms(i.date); return t >= a && t <= b && (i.interval as number) < 1.0; });
        if (traffic) confounders.traffic++;
        return !traffic;
      });
      const flags = outliers(clean.map(l => l.lap_duration!));
      confounders.outliers += flags.filter(Boolean).length;
      const kept = clean.filter((_, i) => !flags[i]);
      if (kept.length < MIN_STINT_LAPS) { confounders.short++; continue; }
      confounders.compounds[st.compound!] = (confounders.compounds[st.compound!] ?? 0) + 1;
      confounders.trackTemp.push(...w.map(x => x.track_temperature));
      series.push({ id: `${k}:${st.driver_number}:${st.stint_number}`, compound: st.compound!, ages: kept.map(l => (st.tyre_age_at_start ?? 0) + l.lap_number - st.lap_start), times: kept.map(l => l.lap_duration!) });
    }
  }
  const h = tyreHorizons(series);
  const temps = confounders.trackTemp;
  records.push({
    ...base, id: `real-${stamp}-tyrehorizon08`, model: 'tyre-degradation', modelVersion: version('tyre-degradation'), component: 'Prediction error by horizon (selected model against constant pace)',
    question: 'How far beyond the laps it was fitted on does the selected stint model predict lap times better than assuming constant pace?',
    reference: 'Observed lap times of the later laps of each stint (official timing), never used for fitting',
    dataset: { description: 'OpenF1 laps, stints, race control, weather and intervals of the last eight finished 2026 races', sessions: eight.map(s => ({ key: s.session_key, label: label(s) })), responses: tu.size, sha256: datasetHash(tu) },
    method: `Chronological split as in 0.7 (first 60 % of a stint’s clean laps fitted with the app’s model selection); later laps grouped by laps after the last fitted lap (${TYRE_HORIZONS.map(([a, b]) => `${a}–${Number.isFinite(b) ? b : '∞'}`).join(', ')}); per stint and horizon, mean absolute error of the model against constant pace (mean of the fitted laps).`,
    rule: 'Supported range = the horizons, nearest first, in which the model beats constant pace in more than half of the stints, stopping at the first one where it does not. PASSED if that range reaches at least 3 laps ahead.',
    justification: 'A prediction is only worth showing where it beats the simplest alternative on unseen laps; beyond that range the app should say the data does not support it.',
    metrics: { horizons: h.rows, supportedLaps: h.supportedLaps === Infinity ? 'all' : h.supportedLaps, stints: series.length, confounders: { ...confounders, trackTemp: temps.length ? { min: Math.min(...temps), max: Math.max(...temps) } : null, fuelCorrection: 'none (app default)' } },
    result: h.passed ? 'PASSED' : 'FAILED',
    scope: `${series.length} dry stints from ${eight.length} 2026 races.`,
    limitations: ['The trend mixes tyre wear, fuel burn, track evolution, traffic and driver management; it is not tyre wear.', 'Within-stint only.', 'Traffic is detected from OpenF1 intervals for the car ahead only.'],
  });
}

for (const r of records) console.log(`${r.result} ${r.model} · ${r.component}`);
const list = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as RealRecord[]) : [];
writeFileSync(OUT, `${JSON.stringify(appendRecords(list, records), null, 1)}\n`);
console.log(`${records.length} records appended to ${OUT}`);
