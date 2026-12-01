// WEC real-file validation (APEX 0.7, docs/WEC-REAL-DATA-VALIDATION.md). Runs APEX's import checks on one timing file
// and appends a record to src/data/wec-file-validation.json: file hash, your description of its source, import settings,
// processing versions and results. Only runs marked --genuine (a file from an official or legitimately accessible
// source, never a synthetic or edited one) count as real-data evidence.
//   npm run validation:wec -- <file.csv> --source "<where it came from>" [--genuine] [--delimiter ";"] [--encoding utf-8]
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { autoMap, decodeBytes, DELIMITERS, parseCsv, type Delimiter } from '../src/analysis/csv.ts';
import { validateWecTiming } from '../src/analysis/validation.ts';
import { PARSER } from '../src/data/datasets.ts';
import { parseTiming, pitStops, stints } from '../src/data/wec/timing.ts';
import { APP_VERSION } from '../src/version.ts';

export type WecFileRecord = {
  recordedAt: string; appVersion: string; commit: string; genuine: boolean; source: string;
  file: { name: string; bytes: number; sha256: string };
  importSettings: { encoding: string; encodingWarning: string | null; delimiter: Delimiter; mapping: Record<string, string | null | undefined> };
  processing: { validator: string; parser: string };
  results: {
    status: string; totalRecords: number; validRecords: number; invalidRecords: number; missingValues: number; duplicateRecords: number;
    /** Issues per check name and severity, as shown in Data Validation. */
    checks: Record<string, Record<string, number>>;
    cars: number; classes: string[]; laps: number; stints: number; pitStops: number; driverChanges: number;
    /** Laps per finish-line flag value (race interruptions show here when the file has a flag column). */
    flags: Record<string, number>;
    parseError: string | null;
  };
};

export function validateFile(bytes: Uint8Array, name: string, source: string, genuine: boolean, opts: { delimiter?: Delimiter; encoding?: string } = {}, commit = 'unknown'): WecFileRecord {
  const dec = decodeBytes(bytes, opts.encoding);
  const csv = parseCsv(dec.text, opts.delimiter);
  const settings = { encoding: dec.encoding, delimiter: csv.delimiter, mapping: autoMap(csv.header) };
  const v = validateWecTiming(dec.text, null, settings);
  const checks: WecFileRecord['results']['checks'] = {};
  for (const i of v.issues) (checks[i.check] ??= {})[i.severity] = (checks[i.check][i.severity] ?? 0) + 1;
  let parsed: ReturnType<typeof parseTiming> | null = null, parseError: string | null = null;
  try { parsed = parseTiming(dec.text, name, new Set(v.excluded), settings); } catch (e) { parseError = (e as Error).message; }
  const pits = parsed ? pitStops(parsed.laps) : [];
  const flags: Record<string, number> = {};
  for (const l of parsed?.laps ?? []) if (l.flag) flags[l.flag] = (flags[l.flag] ?? 0) + 1;
  return {
    recordedAt: new Date().toISOString(), appVersion: APP_VERSION, commit, genuine, source,
    file: { name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
    importSettings: { encoding: dec.encoding, encodingWarning: dec.warning ?? null, delimiter: settings.delimiter, mapping: settings.mapping },
    processing: { validator: `${v.validator.id}@${v.validator.version}`, parser: PARSER },
    results: {
      status: v.status, totalRecords: v.totalRecords, validRecords: v.validRecords, invalidRecords: v.invalidRecords, missingValues: v.missingValues, duplicateRecords: v.duplicateRecords,
      checks, cars: parsed?.cars.length ?? 0, classes: parsed?.classes ?? [], laps: parsed?.laps.length ?? 0, stints: parsed ? stints(parsed.laps).length : 0,
      pitStops: pits.length, driverChanges: pits.filter(p => p.driverChange).length, flags, parseError,
    },
  };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { source: { type: 'string' }, genuine: { type: 'boolean', default: false }, delimiter: { type: 'string' }, encoding: { type: 'string' } } });
  const file = positionals[0];
  if (!file || !values.source?.trim()) { console.error('Usage: npm run validation:wec -- <file.csv> --source "<where the file came from>" [--genuine] [--delimiter ";"] [--encoding utf-8]'); process.exit(1); }
  if (values.delimiter && !DELIMITERS.includes(values.delimiter as Delimiter)) { console.error(`--delimiter must be one of ${DELIMITERS.join(' ')}`); process.exit(1); }
  const root = new URL('..', import.meta.url).pathname, out = process.env.APEX_WEC_OUT ?? `${root}src/data/wec-file-validation.json`;
  let commit = 'unknown';
  try { commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim() + (execSync('git status --porcelain', { cwd: root }).toString().trim() ? '+uncommitted' : ''); } catch { /* not a git checkout */ }
  const rec = validateFile(new Uint8Array(readFileSync(file)), basename(file), values.source.trim(), values.genuine, { delimiter: values.delimiter as Delimiter | undefined, encoding: values.encoding }, commit);
  const all: WecFileRecord[] = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : [];
  writeFileSync(out, JSON.stringify([...all, rec], null, 1) + '\n'); // append-only: earlier records are never changed
  console.log(`${rec.file.name} ${rec.file.sha256.slice(0, 12)}: ${rec.results.status}, ${rec.results.laps} laps, ${rec.results.cars} cars, ${rec.results.stints} stints, ${rec.results.pitStops} pit stops (${rec.results.driverChanges} driver changes). ${rec.genuine ? 'Recorded as GENUINE real-data evidence.' : 'Recorded as a software check (not --genuine).'} -> ${out}`);
}
