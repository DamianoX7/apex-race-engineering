// Source comparison: align two datasets of the same session by a reliable key and compare field by field.
// Neither source is treated as correct; differences are reported, not resolved.

export type Rec = { key: string; label: string; values: Record<string, number | string | null> };
export type Field = { key: string; label: string; kind: 'number' | 'ordinal' | 'text'; unit?: string; ratio?: boolean; tolerance?: number };
export type CellStatus = 'MATCH' | 'DIFFERENCE' | 'MISSING';
export type Cell = { field: string; a: number | string | null; b: number | string | null; status: CellStatus; abs: number | null; pct: number | null };
export type Row = { key: string; label: string; status: CellStatus; cells: Cell[] };
export type Comparison = { rows: Row[]; summary: Record<CellStatus, number>; onlyA: Rec[]; onlyB: Rec[] };

export function compareSources(a: Rec[], b: Rec[], fields: Field[]): Comparison {
  const mapA = new Map(a.map(r => [r.key, r])), mapB = new Map(b.map(r => [r.key, r]));
  const keys = [...new Set([...mapA.keys(), ...mapB.keys()])];
  const rows: Row[] = keys.map(key => {
    const ra = mapA.get(key), rb = mapB.get(key);
    if (!ra || !rb) return { key, label: (ra ?? rb)!.label, status: 'MISSING', cells: fields.map(f => ({ field: f.key, a: ra?.values[f.key] ?? null, b: rb?.values[f.key] ?? null, status: 'MISSING', abs: null, pct: null })) };
    const cells = fields.map(f => {
      const x = ra.values[f.key] ?? null, y = rb.values[f.key] ?? null;
      if (x === null || y === null) return { field: f.key, a: x, b: y, status: (x === y ? 'MATCH' : 'MISSING') as CellStatus, abs: null, pct: null };
      if (f.kind === 'number' && typeof x === 'number' && typeof y === 'number') {
        const abs = +(y - x).toFixed(6);
        const pct = f.ratio && x !== 0 ? +((abs / Math.abs(x)) * 100).toFixed(4) : null;
        return { field: f.key, a: x, b: y, status: (Math.abs(abs) <= (f.tolerance ?? 0) ? 'MATCH' : 'DIFFERENCE') as CellStatus, abs, pct };
      }
      return { field: f.key, a: x, b: y, status: (String(x) === String(y) ? 'MATCH' : 'DIFFERENCE') as CellStatus, abs: null, pct: null };
    });
    return { key, label: ra.label, status: cells.some(c => c.status === 'DIFFERENCE') ? 'DIFFERENCE' : cells.some(c => c.status === 'MISSING') ? 'MISSING' : 'MATCH', cells };
  });
  const summary = { MATCH: 0, DIFFERENCE: 0, MISSING: 0 } as Record<CellStatus, number>;
  for (const r of rows) summary[r.status]++;
  return { rows, summary, onlyA: a.filter(r => !mapB.has(r.key)), onlyB: b.filter(r => !mapA.has(r.key)) };
}

/** "1:23.456" | "83.456" | 83.456 -> seconds. Converting a lap-time string to seconds is a valid unit normalisation. */
export function toSeconds(v: string | number | null | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (!v || !/^(\d+:)?(\d+:)?\d+(\.\d+)?$/.test(v.trim())) return null;
  return v.trim().split(':').map(Number).reduce((acc, p) => acc * 60 + p, 0);
}

export type Compatibility = { ok: boolean; reasons: string[] };

/** Same championship, event and session; same measurement definition for every compared field. */
export function compatibility(a: { championship: string; event: string; session: string; fields: string[] }, b: typeof a, fields: Field[]): Compatibility {
  const reasons: string[] = [];
  if (a.championship !== b.championship) reasons.push(`Different championships (${a.championship} vs ${b.championship}).`);
  if (a.event !== b.event) reasons.push(`Different events (${a.event} vs ${b.event}).`);
  if (a.session !== b.session) reasons.push(`Different sessions (${a.session} vs ${b.session}).`);
  const missing = fields.filter(f => !a.fields.includes(f.key) || !b.fields.includes(f.key)).map(f => f.label);
  if (missing.length === fields.length) reasons.push('No compared field is available in both datasets.');
  return { ok: !reasons.length, reasons };
}
