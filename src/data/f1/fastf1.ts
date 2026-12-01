// FastF1 exports (scripts/fastf1/export.py): a second F1 provider, kept separate from OpenF1. A file is untrusted input:
// anything that does not match format apex-fastf1-export v1 is refused with its reasons, never repaired or filled in.
import { ms } from '../../lib/format.ts';

export const FASTF1_PARTS = ['laps', 'telemetry', 'weather', 'results', 'trackStatus', 'raceControl'] as const;
export type FastF1Part = (typeof FASTF1_PARTS)[number];
export type FLap = {
  driver: string | null; number: number | null; lap: number | null; start: string | null; lapTime: number | null; s1: number | null; s2: number | null; s3: number | null;
  i1: number | null; i2: number | null; fl: number | null; st: number | null; compound: string | null; tyreLife: number | null; stint: number | null;
  pitIn: boolean; pitOut: boolean; trackStatus: string | null; deleted: boolean | null; accurate: boolean | null;
};
export type FSample = { date: string; speed: number | null; rpm: number | null; gear: number | null; throttle: number | null; brake: boolean | null; drs: number | null };
export type FastF1Export = {
  format: 'apex-fastf1-export'; formatVersion: 1; synthetic: boolean;
  provider: { name: 'FastF1'; version: string; upstream: string; official: false };
  retrievedAt: string;
  session: { year: number; event: string; round: number; name: string; date: string; location: string | null; country: string | null };
  coverage: Record<FastF1Part, boolean>; notes: string[];
  laps: FLap[];
  telemetry: { number: number; lap: number; samples: FSample[] }[];
  weather: { date: string; air: number | null; track: number | null; humidity: number | null; pressure: number | null; rainfall: boolean | null; windSpeed: number | null; windDirection: number | null }[];
  results: { number: number | null; abbreviation: string | null; team: string | null; position: number | null; classified: string | null; status: string | null; points: number | null }[];
  trackStatus: { date: string | null; status: string | null; message: string | null }[];
  raceControl: { date: string | null; category: string | null; message: string | null; flag: string | null; lap: number | null }[];
};

// Field types: n number, s string, b boolean, d ISO date; a trailing ? allows null.
type Spec = Record<string, string>;
const LAP: Spec = { driver: 's?', number: 'n?', lap: 'n?', start: 'd?', lapTime: 'n?', s1: 'n?', s2: 'n?', s3: 'n?', i1: 'n?', i2: 'n?', fl: 'n?', st: 'n?', compound: 's?', tyreLife: 'n?', stint: 'n?', pitIn: 'b', pitOut: 'b', trackStatus: 's?', deleted: 'b?', accurate: 'b?' };
const SAMPLE: Spec = { date: 'd', speed: 'n?', rpm: 'n?', gear: 'n?', throttle: 'n?', brake: 'b?', drs: 'n?' };
const WEATHER: Spec = { date: 'd', air: 'n?', track: 'n?', humidity: 'n?', pressure: 'n?', rainfall: 'b?', windSpeed: 'n?', windDirection: 'n?' };
const RESULT: Spec = { number: 'n?', abbreviation: 's?', team: 's?', position: 'n?', classified: 's?', status: 's?', points: 'n?' };
const STATUS: Spec = { date: 'd?', status: 's?', message: 's?' };
const RC: Spec = { date: 'd?', category: 's?', message: 's?', flag: 's?', lap: 'n?' };
const SESSION: Spec = { year: 'n', event: 's', round: 'n', name: 's', date: 'd', location: 's?', country: 's?' };

function fits(v: unknown, t: string): boolean {
  if (v === null) return t.endsWith('?');
  switch (t[0]) {
    case 'n': return typeof v === 'number' && Number.isFinite(v);
    case 's': return typeof v === 'string';
    case 'b': return typeof v === 'boolean';
    default: return typeof v === 'string' && Number.isFinite(ms(v));
  }
}
function check(o: unknown, spec: Spec, where: string, errors: string[]) {
  if (!o || typeof o !== 'object') { errors.push(`${where}: not an object`); return; }
  for (const [k, t] of Object.entries(spec)) if (!fits((o as Record<string, unknown>)[k], t)) errors.push(`${where}.${k}: expected ${t}, got ${JSON.stringify((o as Record<string, unknown>)[k])?.slice(0, 40)}`);
}
function list(o: Record<string, unknown>, key: string, spec: Spec, errors: string[]) {
  const v = o[key];
  if (!Array.isArray(v)) { errors.push(`${key}: not a list`); return; }
  v.forEach((r, i) => check(r, spec, `${key}[${i}]`, errors));
}

/** Reads an export; refused files list their first problems (at most 10). */
export function parseFastF1Export(text: string): { ok: true; data: FastF1Export } | { ok: false; errors: string[] } {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text); } catch { return { ok: false, errors: ['Not a JSON file.'] }; }
  if (!o || typeof o !== 'object' || o.format !== 'apex-fastf1-export') return { ok: false, errors: ['Not an APEX FastF1 export (format apex-fastf1-export).'] };
  if (o.formatVersion !== 1) return { ok: false, errors: [`Export format version ${JSON.stringify(o.formatVersion)} is not supported (this APEX reads version 1).`] };
  const errors: string[] = [];
  const p = o.provider as Record<string, unknown> | undefined;
  if (p?.name !== 'FastF1' || typeof p.version !== 'string' || p.official !== false) errors.push('provider: must be FastF1 with a version, marked not official');
  if (typeof o.synthetic !== 'boolean') errors.push('synthetic: must be true or false');
  if (!fits(o.retrievedAt, 'd')) errors.push('retrievedAt: not a date');
  check(o.session, SESSION, 'session', errors);
  const cov = o.coverage as Record<string, unknown> | undefined;
  for (const k of FASTF1_PARTS) if (typeof cov?.[k] !== 'boolean') errors.push(`coverage.${k}: must be true or false`);
  if (!Array.isArray(o.notes) || o.notes.some(n => typeof n !== 'string')) errors.push('notes: must be a list of texts');
  list(o, 'laps', LAP, errors);
  list(o, 'weather', WEATHER, errors);
  list(o, 'results', RESULT, errors);
  list(o, 'trackStatus', STATUS, errors);
  list(o, 'raceControl', RC, errors);
  if (!Array.isArray(o.telemetry)) errors.push('telemetry: not a list');
  else o.telemetry.forEach((t: Record<string, unknown>, i: number) => {
    check(t, { number: 'n', lap: 'n' }, `telemetry[${i}]`, errors);
    if (!Array.isArray(t?.samples)) errors.push(`telemetry[${i}].samples: not a list`);
    else t.samples.forEach((s: unknown, j: number) => check(s, SAMPLE, `telemetry[${i}].samples[${j}]`, errors));
  });
  return errors.length ? { ok: false, errors: errors.slice(0, 10) } : { ok: true, data: o as unknown as FastF1Export };
}
