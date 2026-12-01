// Data validation for datasets before they enter an analysis. Pure functions; never modifies the input.
// Record references are 1-based line numbers of the original file (line 1 = header) or array positions for API data.
import { outliers } from '../lib/stats.ts';
import { autoMap, columnIndex, parseCsv, WEC_FIELDS, type FieldKey, type ImportSettings } from './csv.ts';
import type { Lap, CarSample, Driver, Pit, SessionResult, Stint } from '../data/f1/openf1.ts';

export type Severity = 'error' | 'warning' | 'info';
export type Issue = { check: string; severity: Severity; message: string; records: number[]; column?: string };
export type Status = 'VALID' | 'VALID WITH WARNINGS' | 'INVALID';
export type ColumnInfo = { name: string; type: 'number' | 'time' | 'text' | 'empty'; missing: number; unit: string };
export type ValidationReport = {
  validator: { id: string; version: string }; status: Status;
  totalRecords: number; validRecords: number; invalidRecords: number; missingValues: number; duplicateRecords: number;
  warnings: number; errors: number; columns: ColumnInfo[]; issues: Issue[];
  /** Line numbers / indices left out of the processed copy, with the reason listed in `corrections`. */
  excluded: number[]; corrections: string[];
  /** Analyses that can't run on this data, and why. Everything else may proceed after review. */
  blocks: { analysis: string; reason: string }[];
};

export const VALIDATOR_VERSION = '1.1.0';

const TIME_RE = /^(\d+:)?(\d+:)?\d+(\.\d+)?$/;
const toSeconds = (v: string) => (TIME_RE.test(v) ? v.split(':').map(Number).reduce((a, p) => a * 60 + p, 0) : null);

export function finish(id: string, total: number, issues: Issue[], excluded: Set<number>, columns: ColumnInfo[], corrections: string[], blocks: ValidationReport['blocks'], fatal: boolean, duplicates: number): ValidationReport {
  const errors = issues.filter(i => i.severity === 'error').length, warnings = issues.filter(i => i.severity === 'warning').length;
  const valid = fatal ? 0 : total - excluded.size;
  return {
    validator: { id, version: VALIDATOR_VERSION },
    status: fatal || valid === 0 ? 'INVALID' : errors || warnings ? 'VALID WITH WARNINGS' : 'VALID',
    totalRecords: total, validRecords: valid, invalidRecords: total - valid,
    missingValues: columns.reduce((a, c) => a + c.missing, 0), duplicateRecords: duplicates,
    warnings, errors, columns, issues, excluded: [...excluded].sort((a, b) => a - b), corrections, blocks,
  };
}

const UNITS: Record<string, string> = {
  time: 'time (m:ss.sss or s)', s1: 'seconds', s2: 'seconds', s3: 'seconds', elapsed: 'time (h:mm:ss.sss)', pitTime: 'time (m:ss.sss)',
  topSpeed: 'km/h (assumed by the format)', hour: 'clock time',
};
const KNOWN_CLASSES = ['HYPERCAR', 'LMGT3', 'LMP2', 'LMP2 PRO-AM', 'LMP2 PRO/AM', 'LMP2PROAM', 'LMGTE PRO', 'LMGTE AM', 'LMP1', 'INNOVATIVE CAR'];
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Context from the event the file is said to belong to, used for session/championship consistency checks. */
export type WecContext = { label: string; cars: string[]; classes: string[] } | null;

export function validateWecTiming(text: string, context: WecContext = null, settings: Partial<ImportSettings> = {}): ValidationReport {
  const { header, rows, errors: csvErrors } = parseCsv(text, settings.delimiter);
  const mapping = settings.mapping ?? autoMap(header);
  const col = columnIndex(header, mapping);
  const issues: Issue[] = [], excluded = new Set<number>(), corrections: string[] = [], blocks: ValidationReport['blocks'] = [];
  const fieldOf = new Map<number, string>(WEC_FIELDS.filter(f => col[f.key] >= 0).map(f => [col[f.key], f.key]));
  const columns: ColumnInfo[] = header.map((name, i) => {
    const vals = rows.map(r => r.cells[i] ?? ''), present = vals.filter(v => v !== '');
    const type: ColumnInfo['type'] = !present.length ? 'empty' : present.every(v => /^-?\d+(\.\d+)?$/.test(v)) ? 'number' : present.every(v => TIME_RE.test(v)) ? 'time' : 'text';
    const f = fieldOf.get(i);
    return { name: f ? `${name} → ${f}` : name, type, missing: vals.length - present.length, unit: f ? UNITS[f] ?? (type === 'text' ? 'text' : '—') : 'not used' };
  });
  const missingCols = [['car', 'NUMBER'], ['lap', 'LAP_NUMBER'], ['time', 'LAP_TIME']].filter(([k]) => col[k as FieldKey] < 0).map(([, n]) => n);
  if (col.driver < 0 && col.driverNo < 0) missingCols.push('DRIVER_NAME or DRIVER_NUMBER');
  if (missingCols.length) {
    issues.push({ check: 'Missing columns', severity: 'error', message: `Required column(s) missing: ${missingCols.join(', ')}. Map them to the file’s columns, or the file can’t be analysed. Columns found: ${header.join(', ') || 'none'}.`, records: [1] });
    return finish('wec-timing', rows.length, issues, excluded, columns, corrections, [{ analysis: 'all', reason: 'required columns missing' }], true, 0);
  }
  const ignored = header.filter((_, i) => !fieldOf.has(i));
  if (ignored.length) issues.push({ check: 'Unexpected columns', severity: 'info', message: `Columns not used by APEX and ignored: ${ignored.join(', ')}.`, records: [] });
  for (const e of csvErrors) { excluded.add(e.line); }
  if (csvErrors.length) issues.push({ check: 'Unexpected data types', severity: 'error', message: `Rows with an unterminated quoted field are excluded (${csvErrors.length})`, records: csvErrors.map(e => e.line).slice(0, 200) });

  const seen = new Map<string, { line: number; raw: string }>();
  let duplicates = 0;
  const byCar = new Map<string, { line: number; lap: number; time: number | null; elapsed: number | null }[]>();
  const missing = { time: [] as number[], driver: [] as number[], sectors: [] as number[] };
  const bad = { lapNo: [] as number[], time: [] as number[], timeType: [] as number[], sectorSum: [] as number[], speed: [] as number[], car: [] as number[], carFormat: [] as number[], hour: [] as number[], driverName: [] as number[] };
  const speeds: number[] = [], classes = new Set<string>();
  for (const r of rows) {
    if (excluded.has(r.line)) continue;
    const at = (k: FieldKey) => (col[k] >= 0 ? r.cells[col[k]] ?? '' : '');
    const car = at('car'), lapText = at('lap'), timeText = at('time');
    if (!car) { bad.car.push(r.line); excluded.add(r.line); continue; }
    if (!/^[0-9A-Za-z]{1,4}$/.test(car)) { bad.carFormat.push(r.line); excluded.add(r.line); continue; }
    if (!/^\d+$/.test(lapText)) { bad.lapNo.push(r.line); excluded.add(r.line); continue; }
    const key = `${car}|${lapText}`;
    const prev = seen.get(key);
    if (prev) {
      duplicates++;
      excluded.add(r.line);
      issues.push(prev.raw === r.raw
        ? { check: 'Duplicate records', severity: 'warning', message: `Car #${car} lap ${lapText} appears twice with identical values; the processed copy keeps line ${prev.line}.`, records: [prev.line, r.line] }
        : { check: 'Duplicate records', severity: 'error', message: `Car #${car} lap ${lapText} appears twice with different values; the processed copy keeps line ${prev.line} and drops line ${r.line}. Check which is correct.`, records: [prev.line, r.line] });
      continue;
    }
    seen.set(key, { line: r.line, raw: r.raw });
    let time: number | null = null;
    if (!timeText) missing.time.push(r.line);
    else {
      time = toSeconds(timeText);
      if (time === null) { bad.timeType.push(r.line); excluded.add(r.line); }
      else if (time <= 0 || time > 1800) { bad.time.push(r.line); excluded.add(r.line); time = null; }
    }
    if (col.driver >= 0 && !at('driver')) (col.driverNo >= 0 && at('driverNo') ? bad.driverName : missing.driver).push(r.line);
    else if (col.driver < 0 && !at('driverNo')) missing.driver.push(r.line);
    const secs = (['s1', 's2', 's3'] as const).filter(k => col[k] >= 0).map(k => at(k));
    if (secs.some(v => v === '')) missing.sectors.push(r.line);
    const sv = secs.map(v => (v ? toSeconds(v) : null));
    if (secs.length === 3 && time !== null && sv.every(v => v !== null) && Math.abs(sv.reduce((a, b) => a! + b!, 0)! - time) > 0.1) bad.sectorSum.push(r.line);
    if (col.topSpeed >= 0 && at('topSpeed')) {
      const v = Number(at('topSpeed'));
      if (!Number.isFinite(v) || v < 0 || v > 450) bad.speed.push(r.line); else speeds.push(v);
    }
    if (col.hour >= 0 && at('hour') && !/^\d{1,2}:\d{2}:\d{2}(\.\d+)?$/.test(at('hour'))) bad.hour.push(r.line);
    if (col.cls >= 0 && at('cls')) classes.add(at('cls'));
    const list = byCar.get(car) ?? [];
    list.push({ line: r.line, lap: +lapText, time, elapsed: col.elapsed >= 0 ? toSeconds(at('elapsed')) : null });
    byCar.set(car, list);
  }
  const add = (records: number[], check: string, severity: Severity, message: string, column?: string | null) => { if (records.length) issues.push({ check, severity, message: `${message} (${records.length} record${records.length === 1 ? '' : 's'})`, records: records.slice(0, 200), column: column ?? undefined }); };
  add(bad.car, 'Missing identifiers', 'error', 'Rows without a car number are excluded from the processed copy', mapping.car);
  add(bad.carFormat, 'Invalid car numbers', 'error', 'Car numbers must be 1–4 letters or digits (e.g. 7, 007, 51); these rows are excluded', mapping.car);
  add(bad.lapNo, 'Unexpected data types', 'error', 'Lap numbers that are not whole numbers are excluded', mapping.lap);
  add(bad.timeType, 'Unexpected data types', 'error', 'Lap times that are not times (expected m:ss.sss or seconds) are excluded', mapping.time);
  add(bad.time, 'Invalid numerical values', 'error', 'Lap times of zero, negative or over 30 minutes are excluded', mapping.time);
  add(missing.time, 'Missing values', 'warning', 'Laps without a lap time stay in the processed copy but are left out of pace statistics; they are often aborted or pit laps', mapping.time);
  add(missing.driver, 'Missing identifiers', 'warning', 'Laps without any driver identifier cannot be attributed to a driver', mapping.driver ?? mapping.driverNo);
  add(bad.driverName, 'Incomplete driver records', 'warning', 'Laps with a driver number but no driver name; they are attributed to “Driver n”', mapping.driver);
  add(missing.sectors, 'Incomplete channels', 'info', 'Laps with one or more missing sector times');
  add(bad.sectorSum, 'Invalid numerical values', 'warning', 'Sector times that do not add up to the lap time within 0.1 s');
  add(bad.speed, 'Invalid numerical values', 'warning', 'Top speeds that are not numbers between 0 and 450', mapping.topSpeed);
  add(bad.hour, 'Invalid timestamps', 'warning', 'Time-of-day values that are not hh:mm:ss', mapping.hour);
  if (col.driver < 0) issues.push({ check: 'Incomplete driver records', severity: 'info', message: 'No driver-name column is mapped; drivers are shown as “Driver n” from the driver number.', records: [] });
  const oddClasses = [...classes].filter(c => !KNOWN_CLASSES.some(k => norm(k) === norm(c)));
  if (oddClasses.length) issues.push({ check: 'Unknown class identifiers', severity: 'warning', message: `Class value(s) not recognised as WEC classes: ${oddClasses.join(', ')}. They are kept as written.`, records: [], column: mapping.cls ?? undefined });
  const medSpeed = speeds.length ? [...speeds].sort((a, b) => a - b)[speeds.length >> 1] : null;
  if (medSpeed !== null && medSpeed > 100 && medSpeed < 200) issues.push({ check: 'Incorrect units', severity: 'warning', message: `Median top speed is ${medSpeed}; APEX reads this column as km/h, and the values look like mph. They are not converted.`, records: [], column: mapping.topSpeed ?? undefined });
  const msTimes = rows.map(r => r.cells[col.time]).filter(v => v && /^\d{4,}(\.\d+)?$/.test(v));
  if (msTimes.length > rows.length / 2) issues.push({ check: 'Incorrect units', severity: 'error', message: 'Lap times look like milliseconds (plain numbers over 1000); expected m:ss.sss or seconds. They are rejected as too long, not converted.', records: [], column: mapping.time ?? undefined });

  for (const [car, laps] of byCar) {
    const gaps: number[] = [], backwards: number[] = [], clock: number[] = [];
    laps.forEach((l, i) => {
      if (i && l.lap <= laps[i - 1].lap) backwards.push(l.line);
      else if (i && l.lap !== laps[i - 1].lap + 1) gaps.push(l.line);
      if (i && l.elapsed !== null && laps[i - 1].elapsed !== null && l.elapsed <= laps[i - 1].elapsed!) clock.push(l.line);
    });
    add(backwards, 'Inconsistent lap numbers', 'warning', `Car #${car}: lap numbers go backwards or repeat`, mapping.lap);
    add(gaps, 'Inconsistent lap numbers', 'warning', `Car #${car}: lap numbers skip (missing laps before these lines)`, mapping.lap);
    add(clock, 'Invalid timestamps', 'warning', `Car #${car}: elapsed time does not increase`, mapping.elapsed);
    const timed = laps.filter(l => l.time !== null);
    if (!timed.length) issues.push({ check: 'Incomplete stint records', severity: 'warning', message: `Car #${car} has no timed laps; stints and pace can’t be derived for it.`, records: laps.map(l => l.line).slice(0, 50) });
    const flags = outliers(timed.map(l => l.time!), 5);
    add(timed.filter((_, i) => flags[i]).map(l => l.line), 'Suspicious outliers', 'info', `Car #${car}: lap times far from the car’s median (modified z-score above 5); often pit, caution or traffic laps, sometimes timing errors`, mapping.time);
  }

  if (context) {
    const fileCars = [...byCar.keys()];
    const unknown = fileCars.filter(c => !context.cars.includes(c));
    const odd = [...classes].filter(c => !context.classes.some(k => norm(k) === norm(c)));
    if (fileCars.length && unknown.length === fileCars.length) {
      issues.push({ check: 'Incorrect session reference', severity: 'error', message: `None of the file’s cars appear in ${context.label}. The file probably belongs to another event.`, records: [] });
      blocks.push({ analysis: 'source-comparison', reason: `cars do not match ${context.label}` });
    } else if (unknown.length) {
      issues.push({ check: 'Incorrect session reference', severity: 'warning', message: `Cars ${unknown.map(c => `#${c}`).join(', ')} are not in the ${context.label} classification.`, records: [] });
    }
    if (odd.length) issues.push({ check: 'Inconsistent championship information', severity: 'warning', message: `Class value(s) ${odd.join(', ')} do not appear in ${context.label}.`, records: [], column: mapping.cls ?? undefined });
  }

  if (duplicates) corrections.push(`Dropped ${duplicates} duplicate record(s); the first occurrence of each car/lap is kept.`);
  const otherExcluded = excluded.size - duplicates;
  if (otherExcluded > 0) corrections.push(`Left out ${otherExcluded} unreadable record(s) listed under errors.`);
  if (!corrections.length) corrections.push('No corrections needed; the processed copy equals the original rows.');
  return finish('wec-timing', rows.length, issues, excluded, columns, corrections, blocks, false, duplicates);
}

/** OpenF1 laps of one session. Index references are positions in the laps array. */
export function validateF1Laps(laps: Lap[], drivers: Driver[], window: [number, number] | null): ValidationReport {
  const issues: Issue[] = [], excluded = new Set<number>(), seen = new Map<string, number>();
  const known = new Set(drivers.map(d => d.driver_number));
  const groups = { noTime: [] as number[], noStart: [] as number[], badTime: [] as number[], badDate: [] as number[], outside: [] as number[], unknown: [] as number[], sectorSum: [] as number[], speed: [] as number[] };
  let duplicates = 0;
  laps.forEach((l, i) => {
    const key = `${l.driver_number}|${l.lap_number}`;
    if (seen.has(key)) { duplicates++; excluded.add(i); issues.push({ check: 'Duplicate records', severity: 'error', message: `Driver #${l.driver_number} lap ${l.lap_number} appears twice.`, records: [seen.get(key)!, i] }); return; }
    seen.set(key, i);
    if (!known.has(l.driver_number)) groups.unknown.push(i);
    if (l.lap_duration === null) groups.noTime.push(i);
    else if (!(l.lap_duration > 0 && l.lap_duration < 600)) { groups.badTime.push(i); excluded.add(i); }
    if (!l.date_start) groups.noStart.push(i);
    else {
      const t = Date.parse(l.date_start.replace(/(\.\d{3})\d+/, '$1'));
      if (Number.isNaN(t)) { groups.badDate.push(i); excluded.add(i); }
      else if (window && (t < window[0] - 3_600_000 || t > window[1] + 3_600_000)) groups.outside.push(i);
    }
    const s = [l.duration_sector_1, l.duration_sector_2, l.duration_sector_3];
    if (l.lap_duration !== null && s.every(x => x !== null) && Math.abs(s.reduce((a, b) => a! + b!, 0)! - l.lap_duration) > 0.2) groups.sectorSum.push(i);
    if (l.st_speed !== null && (l.st_speed < 0 || l.st_speed > 400)) groups.speed.push(i);
  });
  const add = (records: number[], check: string, severity: Severity, message: string) => { if (records.length) issues.push({ check, severity, message: `${message} (${records.length})`, records: records.slice(0, 200) }); };
  add(groups.noTime, 'Missing values', 'info', 'Laps without a lap time (lap 1 and interrupted laps are usually untimed)');
  add(groups.noStart, 'Missing values', 'warning', 'Laps without a start timestamp');
  add(groups.badTime, 'Invalid numerical values', 'error', 'Lap times outside 0–600 s, excluded from the processed copy');
  add(groups.badDate, 'Invalid timestamps', 'error', 'Unreadable start timestamps, excluded');
  add(groups.outside, 'Incorrect session reference', 'warning', 'Laps starting more than an hour outside the session window');
  add(groups.unknown, 'Missing identifiers', 'warning', 'Laps from drivers missing in the session driver list');
  add(groups.sectorSum, 'Invalid numerical values', 'warning', 'Sector times that do not add up to the lap time within 0.2 s');
  add(groups.speed, 'Invalid numerical values', 'warning', 'Speed-trap values outside 0–400 km/h');
  for (const n of known) {
    const own = laps.map((l, i) => ({ l, i })).filter(x => x.l.driver_number === n);
    const jumps = own.filter((x, k) => k && x.l.lap_number !== own[k - 1].l.lap_number + 1).map(x => x.i);
    add(jumps, 'Inconsistent lap numbers', 'warning', `Driver #${n}: lap numbers not consecutive`);
    const timed = own.filter(x => x.l.lap_duration && x.l.lap_number > 1 && !x.l.is_pit_out_lap);
    const flags = outliers(timed.map(x => x.l.lap_duration!), 5);
    add(timed.filter((_, k) => flags[k]).map(x => x.i), 'Suspicious outliers', 'info', `Driver #${n}: lap times far from the driver’s median (modified z-score above 5)`);
  }
  const columns: ColumnInfo[] = [
    ['driver_number', 'number', '—'], ['lap_number', 'number', '—'], ['date_start', 'text', 'ISO 8601 UTC'], ['lap_duration', 'number', 'seconds'],
    ['duration_sector_1', 'number', 'seconds'], ['duration_sector_2', 'number', 'seconds'], ['duration_sector_3', 'number', 'seconds'], ['st_speed', 'number', 'km/h'],
  ].map(([name, type, unit]) => ({ name, type: type as ColumnInfo['type'], unit, missing: laps.filter(l => (l as Record<string, unknown>)[name] == null).length }));
  const corrections = duplicates || excluded.size ? [`Left out ${excluded.size} record(s) listed under errors from the processed copy.`] : ['No corrections needed.'];
  return finish('f1-laps', laps.length, issues, excluded, columns, corrections, [], !laps.length, duplicates);
}

/** OpenF1 car data of one lap or session. */
export function validateF1CarData(samples: CarSample[]): ValidationReport {
  const issues: Issue[] = [];
  const channels = ['speed', 'throttle', 'brake', 'rpm', 'n_gear', 'drs'] as const;
  const columns: ColumnInfo[] = channels.map(c => ({ name: c, type: 'number', unit: { speed: 'km/h', throttle: '%', brake: '0/100', rpm: 'rpm', n_gear: 'gear', drs: 'state code' }[c], missing: samples.filter(s => s[c] == null).length }));
  for (const c of columns) {
    if (c.missing === samples.length && samples.length) issues.push({ check: 'Incomplete telemetry channels', severity: 'info', message: `Channel ${c.name} is not present in this dataset.`, records: [], column: c.name });
    else if (c.missing) issues.push({ check: 'Incomplete telemetry channels', severity: 'warning', message: `Channel ${c.name} is missing in ${c.missing} sample(s).`, records: samples.map((s, i) => (s[c.name as (typeof channels)[number]] == null ? i : -1)).filter(i => i >= 0).slice(0, 200), column: c.name });
  }
  const t = samples.map(s => Date.parse(s.date.replace(/(\.\d{3})\d+/, '$1')));
  const gaps = t.map((v, i) => (i && v - t[i - 1] > 2000 ? i : -1)).filter(i => i >= 0);
  const back = t.map((v, i) => (i && v <= t[i - 1] ? i : -1)).filter(i => i >= 0);
  if (gaps.length) issues.push({ check: 'Invalid timestamps', severity: 'warning', message: `Sampling gaps over 2 s (${gaps.length}).`, records: gaps.slice(0, 200) });
  if (back.length) issues.push({ check: 'Invalid timestamps', severity: 'warning', message: `Timestamps not increasing (${back.length}).`, records: back.slice(0, 200) });
  return finish('f1-car-data', samples.length, issues, new Set(), columns, ['No corrections applied; channels are used as recorded.'], [], !samples.length, 0);
}

/* ---------- F1 session consistency (APEX 0.7, separate validator so lap and WEC results keep their version) ---------- */

export const F1_SESSION_VALIDATOR = { id: 'f1-session', version: '1.0.0' };
type Rec = { session_key?: number };
export type F1SessionInput = {
  session: { session_key: number; session_name: string; is_cancelled?: boolean };
  /** Every session OpenF1 lists for the meeting. */
  meeting: { session_name: string; is_cancelled?: boolean }[];
  drivers: (Driver & Rec)[]; laps: (Lap & Rec)[]; results: (SessionResult & Rec)[]; pits: (Pit & Rec)[]; stints: (Stint & Rec)[];
};
const FORMATS = { conventional: ['Practice 1', 'Practice 2', 'Practice 3', 'Qualifying', 'Race'], sprint: ['Practice 1', 'Sprint', 'Qualifying', 'Race'] };

/**
 * Consistency of one OpenF1 session across its endpoints: missing sessions in the meeting, drivers without laps,
 * identity conflicts, records from another session, lap sequence and timestamp gaps, sector and speed ranges, pit
 * records, stint ranges and classification lap counts. No single score: every check is listed with its severity.
 */
export function validateF1Session(x: F1SessionInput): ValidationReport {
  const issues: Issue[] = [];
  const add = (check: string, severity: Severity, message: string, records: number[] = []) => issues.push({ check, severity, message, records: records.slice(0, 200) });
  const names = x.meeting.map(s => s.session_name);
  if (names.includes('Race')) {
    const expected = names.some(n => n.startsWith('Sprint')) ? [...FORMATS.sprint, names.includes('Sprint Shootout') ? 'Sprint Shootout' : 'Sprint Qualifying'] : FORMATS.conventional;
    for (const e of expected) if (!names.includes(e)) add('Missing sessions', 'warning', `${e} is missing from OpenF1’s session list for this meeting.`);
  } else add('Missing sessions', 'info', 'No race in this meeting (testing or incomplete): the weekend format check was skipped.');
  for (const s of x.meeting.filter(s => s.is_cancelled)) add('Missing sessions', 'info', `${s.session_name} is marked cancelled.`);
  if (x.session.is_cancelled) add('Missing sessions', 'error', 'This session is marked cancelled.');

  // Records from another session.
  for (const [kind, list] of [['laps', x.laps], ['drivers', x.drivers], ['results', x.results], ['pit stops', x.pits], ['stints', x.stints]] as const) {
    const other = (list as Rec[]).map((r, i) => (r.session_key !== undefined && r.session_key !== x.session.session_key ? i : -1)).filter(i => i >= 0);
    if (other.length) add('Session and event identity', 'error', `${other.length} ${kind} record(s) belong to another session.`, other);
  }

  // Identities.
  const byNumber = new Map<number, (Driver & Rec)[]>();
  for (const d of x.drivers) byNumber.set(d.driver_number, [...(byNumber.get(d.driver_number) ?? []), d]);
  for (const [n, ds] of byNumber) if (new Set(ds.map(d => `${d.name_acronym}|${d.team_name}`)).size > 1) add('Driver and constructor identity', 'error', `Car #${n} is listed with different drivers or teams (${[...new Set(ds.map(d => `${d.name_acronym} · ${d.team_name}`))].join(', ')}).`);
  const byAcr = new Map<string, Set<number>>();
  for (const d of x.drivers) byAcr.set(d.name_acronym, new Set([...(byAcr.get(d.name_acronym) ?? []), d.driver_number]));
  for (const [a, ns] of byAcr) if (ns.size > 1) add('Driver and constructor identity', 'warning', `${a} is listed under car numbers ${[...ns].join(', ')}.`);
  const known = new Set(byNumber.keys());
  for (const [kind, list] of [['classification', x.results], ['pit stops', x.pits], ['stints', x.stints]] as const) {
    const unknown = [...new Set((list as { driver_number: number }[]).map(r => r.driver_number).filter(n => !known.has(n)))];
    if (unknown.length) add('Driver and constructor identity', 'warning', `${kind}: car number(s) ${unknown.join(', ')} not in the session driver list.`);
  }
  const lapsOf = new Map<number, (Lap & Rec)[]>();
  for (const l of x.laps) lapsOf.set(l.driver_number, [...(lapsOf.get(l.driver_number) ?? []), l]);
  const noLaps = [...known].filter(n => !lapsOf.has(n));
  if (noLaps.length && x.laps.length) add('Missing drivers', 'warning', `Car number(s) ${noLaps.join(', ')} are in the driver list but have no laps.`);

  // Lap sequence, timestamps, sectors and speeds.
  const racing = ['Race', 'Sprint'].includes(x.session.session_name);
  if (!racing) add('Timestamp discontinuities', 'info', 'Practice and qualifying laps are not continuous (garage time, cool-down and aborted laps): the gap check applies to races only.');
  const seqErr: number[] = [], gaps: number[] = [], sectorErr: number[] = [], speedErr: number[] = [];
  x.laps.forEach((l, i) => {
    const s = [l.duration_sector_1, l.duration_sector_2, l.duration_sector_3];
    if (s.some(v => v !== null && (v <= 0 || (l.lap_duration !== null && v > l.lap_duration)))) sectorErr.push(i);
    if ([l.i1_speed, l.i2_speed].some(v => v !== null && (v < 0 || v > 400))) speedErr.push(i);
  });
  for (const own of lapsOf.values()) {
    const sorted = [...own].sort((a, b) => a.lap_number - b.lap_number);
    sorted.forEach((l, k) => {
      const prev = sorted[k - 1];
      if (!prev || !l.date_start || !prev.date_start) return;
      // OpenF1 sends microseconds; Safari's Date.parse only reads milliseconds.
      const t = (v: string) => Date.parse(v.replace(/(\.\d{3})\d+/, '$1')), a = t(prev.date_start), b = t(l.date_start);
      if (b <= a) seqErr.push(x.laps.indexOf(l));
      // Laps only follow each other without gaps in races; an out-lap starts after time in the pits.
      else if (racing && !l.is_pit_out_lap && prev.lap_duration && Math.abs(b - (a + prev.lap_duration * 1000)) > 1000) gaps.push(x.laps.indexOf(l));
    });
  }
  if (seqErr.length) add('Invalid lap sequence', 'error', `Laps whose start time is not after the previous lap’s (${seqErr.length})`, seqErr);
  if (gaps.length) add('Timestamp discontinuities', 'warning', `Laps that do not start within 1 s of the previous lap’s end (${gaps.length})`, gaps);
  if (sectorErr.length) add('Sector-time inconsistencies', 'error', `Sector times that are zero, negative or longer than the lap (${sectorErr.length})`, sectorErr);
  if (speedErr.length) add('Invalid speed ranges', 'warning', `Intermediate speed-trap values outside 0–400 km/h (${speedErr.length})`, speedErr);

  // Pit records.
  const pitKey = new Map<string, number>(), pitDup: number[] = [], pitLap: number[] = [], pitLane: number[] = [], pitStop: number[] = [];
  x.pits.forEach((p, i) => {
    const k = `${p.driver_number}|${p.lap_number}`;
    if (pitKey.has(k)) pitDup.push(i); else pitKey.set(k, i);
    const maxLap = Math.max(0, ...(lapsOf.get(p.driver_number) ?? []).map(l => l.lap_number));
    if (maxLap && p.lap_number > maxLap) pitLap.push(i);
    // Outside races a pit visit includes garage time, so the range only applies to Race and Sprint sessions.
    const lane = p.lane_duration ?? p.pit_duration;
    if (racing && lane !== null && lane !== undefined && (lane < 8 || lane > 60)) pitLane.push(i);
    if (p.stop_duration !== null && p.stop_duration !== undefined && (p.stop_duration < 1 || p.stop_duration > 30)) pitStop.push(i);
  });
  if (pitDup.length) add('Invalid pit-stop records', 'error', `Duplicate pit records for the same car and lap (${pitDup.length})`, pitDup);
  if (pitLap.length) add('Invalid pit-stop records', 'warning', `Pit records on a lap after the car’s last recorded lap (${pitLap.length})`, pitLap);
  if (pitLane.length) add('Invalid pit-stop records', 'warning', `Pit-lane times outside 8–60 s: red flag, penalty, drive-through or repair (${pitLane.length})`, pitLane);
  if (pitStop.length) add('Invalid pit-stop records', 'warning', `Stationary times outside 1–30 s (${pitStop.length})`, pitStop);

  // Stints and classification.
  const stintsOf = new Map<number, Stint[]>();
  for (const s of x.stints) stintsOf.set(s.driver_number, [...(stintsOf.get(s.driver_number) ?? []), s]);
  for (const [n, ss] of stintsOf) {
    const sorted = [...ss].sort((a, b) => a.lap_start - b.lap_start);
    sorted.forEach((s, k) => {
      const prev = sorted[k - 1];
      if (prev?.lap_end != null && s.lap_start <= prev.lap_end) add('Stint ranges', 'error', `Car #${n}: stints ${prev.stint_number} and ${s.stint_number} overlap (laps ${prev.lap_start}–${prev.lap_end} and ${s.lap_start}–${s.lap_end ?? '?'}).`);
      else if (prev?.lap_end != null && s.lap_start > prev.lap_end + 1) add('Stint ranges', 'warning', `Car #${n}: laps ${prev.lap_end + 1}–${s.lap_start - 1} are in no stint.`);
    });
  }
  const positions = x.results.map(r => r.position).filter((p): p is number => p !== null);
  if (new Set(positions).size !== positions.length) add('Classification', 'error', 'Two or more cars share a classified position.');
  const lapMismatch = x.results.filter(r => r.number_of_laps !== null && lapsOf.has(r.driver_number) && Math.max(...lapsOf.get(r.driver_number)!.map(l => l.lap_number)) !== r.number_of_laps).map(r => r.driver_number);
  if (lapMismatch.length) add('Classification', 'warning', `Car number(s) ${lapMismatch.join(', ')}: classified lap count differs from the last recorded lap.`);
  if (!x.laps.length) add('Missing values', 'error', 'OpenF1 has no laps for this session.');

  const total = x.laps.length + x.pits.length + x.stints.length + x.results.length + x.drivers.length;
  const report = finish(F1_SESSION_VALIDATOR.id, total, issues, new Set(), [], ['Nothing is corrected: this check describes consistency only.'], [], !x.laps.length, pitDup.length);
  return { ...report, validator: F1_SESSION_VALIDATOR };
}
