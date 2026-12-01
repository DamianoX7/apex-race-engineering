// Display formatting. Every function returns '—' for missing values so tables never show "NaN" or "null".
import { getUnits } from './units.ts';

export const DASH = '—';
const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 83.456 -> "1:23.456", or "83.456 s" when the time preference is seconds. */
export function lapTime(s: number | null | undefined): string {
  if (!ok(s)) return DASH;
  if (getUnits().time === 'seconds') return `${s.toFixed(3)} s`;
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(3).padStart(6, '0');
  return m ? `${m}:${rest}` : (s).toFixed(3);
}

/** Race time: 5723.504 -> "1:35:23.504" */
export function raceTime(s: number | null | undefined): string {
  if (!ok(s)) return DASH;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(3).padStart(6, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Signed delta: 0.1234 -> "+0.123" */
export function delta(s: number | null | undefined, digits = 3): string {
  if (!ok(s)) return DASH;
  return `${s >= 0 ? '+' : '−'}${Math.abs(s).toFixed(digits)}`;
}

/** Gap values from timing feeds may be numbers or strings such as "+1 LAP". */
export function gap(v: number | string | null | undefined): string {
  if (typeof v === 'string') return v;
  if (!ok(v) || v === 0) return DASH;
  return `+${v.toFixed(3)}`;
}

export const num = (v: number | null | undefined, digits = 0, unit = '') => (ok(v) ? `${v.toFixed(digits)}${unit}` : DASH);

export function date(iso: string | null | undefined, withTime = false): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleString('en-GB', withTime
    ? { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }
    : { year: 'numeric', month: 'short', day: '2-digit' });
}

export const clock = (ms: number | undefined) => (ms ? new Date(ms).toLocaleTimeString('en-GB', { hour12: false }) : DASH);

/** OpenF1 timestamps carry microseconds; trim to milliseconds so every browser's Date.parse accepts them. */
export const ms = (iso: string) => Date.parse(iso.replace(/(\.\d{3})\d+/, '$1'));
