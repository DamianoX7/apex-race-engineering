// Data availability for F1 source comparisons: decided before comparing, so missing data is never shown as zero
// and a failed request is never mistaken for missing data.
export type AvailStatus = 'AVAILABLE' | 'PARTIALLY AVAILABLE' | 'NOT AVAILABLE' | 'REQUEST FAILED';
export type F1CompareKind = 'f1-classification' | 'f1-laps' | 'f1-pits';
export type Probe = { source: string; ok: boolean; records: number; error?: string; retrievedAt: string };

/** Session types each comparison supports, because of what Jolpica publishes. */
export const SUPPORTED: Record<F1CompareKind, { sessions: string[]; note: string }> = {
  'f1-classification': { sessions: ['Race', 'Sprint', 'Qualifying'], note: 'Jolpica publishes Grand Prix, sprint and qualifying classifications; no practice or sprint qualifying.' },
  'f1-laps': { sessions: ['Race'], note: 'Jolpica publishes lap-by-lap times only for Grand Prix races (not sprints, qualifying or practice).' },
  'f1-pits': { sessions: ['Race'], note: 'Jolpica publishes pit stops only for Grand Prix races (not sprints).' },
};

export const probeStatus = (p: Probe | null): AvailStatus => (!p ? 'NOT AVAILABLE' : !p.ok ? 'REQUEST FAILED' : p.records ? 'AVAILABLE' : 'NOT AVAILABLE');

export function availability(kind: F1CompareKind, sessionType: string, a: Probe | null, b: Probe | null): { status: AvailStatus; reasons: string[] } {
  const s = SUPPORTED[kind];
  if (!s.sessions.includes(sessionType)) return { status: 'NOT AVAILABLE', reasons: [`Not supported for ${sessionType} sessions. Supported: ${s.sessions.join(', ')}. ${s.note}`] };
  const failed = [a, b].filter((p): p is Probe => !!p && !p.ok);
  if (failed.length) return { status: 'REQUEST FAILED', reasons: failed.map(p => `${p.source}: request failed (${p.error ?? 'unknown error'}). This is a failed request, not missing data; try again later.`) };
  const empty = [a, b].filter((p): p is Probe => !!p && p.ok && !p.records);
  if (!a || !b || empty.length) return { status: 'NOT AVAILABLE', reasons: empty.map(p => `${p.source} returned no records for this session, so there is nothing to compare.`) };
  const ratio = Math.min(a.records, b.records) / Math.max(a.records, b.records);
  if (ratio < 0.9) return { status: 'PARTIALLY AVAILABLE', reasons: [`${a.source} has ${a.records} records and ${b.source} has ${b.records}; records present in only one source are listed as missing, not as zero.`] };
  return { status: 'AVAILABLE', reasons: [] };
}
