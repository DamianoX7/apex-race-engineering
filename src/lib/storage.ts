// localStorage with a fallback: private browsing or full storage must not break the page.
// A value that no longer parses is copied aside (quarantined) before the fallback is used, so the next save cannot
// overwrite the only copy of damaged data; the Storage page lists quarantined copies.
export type Quarantined = { key: string; copy: string; at: string; length: number };
const QUARANTINE = 'apex.corrupt';
/** Keys whose damaged value could not be copied aside: writes are refused so the original is not overwritten. */
const unsafe = new Set<string>();

function quarantine(key: string, raw: string) {
  try {
    const list = JSON.parse(localStorage.getItem(QUARANTINE) ?? '[]') as Quarantined[];
    if (list.some(q => q.key === key && localStorage.getItem(q.copy) === raw)) return;
    const copy = `${key}.corrupt.${Date.now()}`;
    localStorage.setItem(copy, raw);
    localStorage.setItem(QUARANTINE, JSON.stringify([...list, { key, copy, at: new Date().toISOString(), length: raw.length }]));
  } catch {
    unsafe.add(key);
  }
}

export function readJSON<T>(key: string, fallback: T): T {
  let raw: string | null;
  try { raw = localStorage.getItem(key); } catch { return fallback; }
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    quarantine(key, raw);
    return fallback;
  }
}

/** Returns false when the browser refused to store the value, so callers can tell the user. */
export function writeJSON(key: string, value: unknown): boolean {
  if (unsafe.has(key)) return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function quarantined(): Quarantined[] {
  try { return (JSON.parse(localStorage.getItem(QUARANTINE) ?? '[]') as Quarantined[]).filter(q => localStorage.getItem(q.copy) !== null); } catch { return []; }
}
export function quarantinedValue(copy: string): string | null {
  try { return localStorage.getItem(copy); } catch { return null; }
}
/** Only on an explicit user decision. */
export function discardQuarantined(copy: string) {
  try {
    localStorage.removeItem(copy);
    localStorage.setItem(QUARANTINE, JSON.stringify(quarantined().filter(q => q.copy !== copy)));
  } catch { /* blocked: nothing removed */ }
}
