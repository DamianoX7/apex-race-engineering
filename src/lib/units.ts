// Unit system. Every measurement is stored in one canonical unit and converted only for display, and only when
// the source unit is known. Source values are never changed.
import { useSyncExternalStore } from 'react';
import { readJSON, writeJSON } from './storage.ts';

/** Canonical internal units. Sources: OpenF1 documents km/h, metres (integrated), °C and seconds. */
export const CANONICAL = { speed: 'km/h', distance: 'm', temperature: '°C', time: 's' } as const;
export type Quantity = keyof typeof CANONICAL;

export type UnitPrefs = { speed: 'kmh' | 'mph'; distance: 'm' | 'ft'; temperature: 'c' | 'f'; time: 'clock' | 'seconds' };
export const DEFAULT_UNITS: UnitPrefs = { speed: 'kmh', distance: 'm', temperature: 'c', time: 'clock' };
export const UNIT_LABEL = { speed: { kmh: 'km/h', mph: 'mph' }, distance: { m: 'm', ft: 'ft' }, temperature: { c: '°C', f: '°F' }, time: { clock: 'm:ss.sss', seconds: 's' } } as const;

const KMH_PER_MPH = 1.609344, M_PER_FT = 0.3048; // exact by definition

/** Canonical value -> preferred unit. `isDifference` handles temperature differences (no offset). */
export function toDisplay(q: 'speed' | 'distance' | 'temperature', canonical: number, prefs: UnitPrefs, isDifference = false): number {
  if (q === 'speed') return prefs.speed === 'mph' ? canonical / KMH_PER_MPH : canonical;
  if (q === 'distance') return prefs.distance === 'ft' ? canonical / M_PER_FT : canonical;
  return prefs.temperature === 'f' ? canonical * 1.8 + (isDifference ? 0 : 32) : canonical;
}

const SOURCE_TO_CANONICAL: Record<string, { q: 'speed' | 'distance' | 'temperature'; f: (v: number) => number }> = {
  'km/h': { q: 'speed', f: v => v }, kph: { q: 'speed', f: v => v }, mph: { q: 'speed', f: v => v * KMH_PER_MPH },
  m: { q: 'distance', f: v => v }, km: { q: 'distance', f: v => v * 1000 }, ft: { q: 'distance', f: v => v * M_PER_FT },
  '°c': { q: 'temperature', f: v => v }, c: { q: 'temperature', f: v => v }, '°f': { q: 'temperature', f: v => (v - 32) / 1.8 },
};

/**
 * A value in a stated source unit, converted to the user's preference. Unknown or ambiguous source units are never
 * converted: the original value comes back with an explicit "unknown unit" label.
 */
export function fromSource(value: number, sourceUnit: string | null | undefined, prefs: UnitPrefs): { value: number; unit: string; converted: boolean } {
  const s = sourceUnit ? SOURCE_TO_CANONICAL[sourceUnit.trim().toLowerCase()] : undefined;
  if (!s) return { value, unit: sourceUnit ? `${sourceUnit} (unknown unit)` : 'unknown unit', converted: false };
  const pref = s.q === 'speed' ? prefs.speed : s.q === 'distance' ? prefs.distance : prefs.temperature;
  return { value: toDisplay(s.q, s.f(value), prefs), unit: (UNIT_LABEL[s.q] as Record<string, string>)[pref], converted: true };
}

const KEY = 'apex.units';
let prefs: UnitPrefs = { ...DEFAULT_UNITS, ...(typeof localStorage === 'undefined' ? {} : readJSON<Partial<UnitPrefs>>(KEY, {})) };
const listeners = new Set<() => void>();
export const getUnits = () => prefs;
export function setUnits(patch: Partial<UnitPrefs>) {
  prefs = { ...prefs, ...patch };
  writeJSON(KEY, prefs);
  listeners.forEach(l => l());
}
/** Run `fn` with canonical units (no listeners notified, nothing saved): stored report text never depends on preferences. */
export function withCanonicalUnits<T>(fn: () => T): T {
  const saved = prefs;
  prefs = DEFAULT_UNITS;
  try { return fn(); } finally { prefs = saved; }
}
export const useUnits = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => prefs);

// Display helpers. Inputs are canonical (km/h, m, °C); missing values render as an em dash.
const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const speedUnit = (p = prefs) => UNIT_LABEL.speed[p.speed];
export const distUnit = (p = prefs) => UNIT_LABEL.distance[p.distance];
export const tempUnit = (p = prefs) => UNIT_LABEL.temperature[p.temperature];
export const speedVal = (kmh: number | null | undefined, p = prefs) => (ok(kmh) ? toDisplay('speed', kmh, p) : null);
export const distVal = (m: number | null | undefined, p = prefs) => (ok(m) ? toDisplay('distance', m, p) : null);
export const fmtSpeed = (kmh: number | null | undefined, digits = 0, p = prefs) => (ok(kmh) ? `${toDisplay('speed', kmh, p).toFixed(digits)} ${speedUnit(p)}` : '—');
export const fmtDist = (m: number | null | undefined, digits = 0, p = prefs) => (ok(m) ? `${toDisplay('distance', m, p).toFixed(digits)} ${distUnit(p)}` : '—');
export const fmtTemp = (c: number | null | undefined, digits = 1, p = prefs) => (ok(c) ? `${toDisplay('temperature', c, p).toFixed(digits)} ${tempUnit(p)}` : '—');

/** Display a stored output value: canonical units convert, other units pass through unchanged. */
export function displayValue(value: number, unit: string, p = prefs): { value: number; unit: string } {
  if (unit === 'km/h') return { value: toDisplay('speed', value, p), unit: speedUnit(p) };
  if (unit === 'm') return { value: toDisplay('distance', value, p), unit: distUnit(p) };
  if (unit === '°C') return { value: toDisplay('temperature', value, p), unit: tempUnit(p) };
  return { value, unit };
}
