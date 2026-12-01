// Chart values without a pointer (APEX 0.9): a text summary of what a chart shows and the rows of its data table.
// Both are computed from the same rows the chart is drawn from, so they cannot drift apart.

/** How a value was obtained; shown in the column header so estimates never read as measurements. */
export type ValueKind = 'measured' | 'derived' | 'estimated' | 'statistical' | 'simulated';
export type ChartColumn = { key: string; label: string; unit?: string; kind?: ValueKind; format?: (v: number) => string };
export type ChartRow = Record<string, unknown>;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Every value of a column as shown in the table; null and non-finite numbers are not available. */
export function cell(c: ChartColumn, v: unknown): string | null {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return null;
  if (typeof v === 'number') return c.format ? c.format(v) : String(+v.toFixed(3));
  return String(v);
}

export type ColumnSummary =
  | { column: ChartColumn; type: 'number'; min: string; max: string; missing: number }
  | { column: ChartColumn; type: 'text'; values: string[]; more: number; missing: number };

/** Range of each numeric column and the distinct values of each text column (up to 8), over all rows. */
export function summarise(columns: ChartColumn[], rows: ChartRow[]): ColumnSummary[] {
  return columns.map(c => {
    const vals = rows.map(r => r[c.key]);
    const missing = vals.filter(v => cell(c, v) === null).length;
    const nums = vals.filter(isNum);
    if (nums.length && nums.length === vals.length - missing) {
      const min = Math.min(...nums), max = Math.max(...nums);
      return { column: c, type: 'number', min: cell(c, min)!, max: cell(c, max)!, missing };
    }
    const distinct = [...new Set(vals.map(v => cell(c, v)).filter((v): v is string => v !== null))];
    return { column: c, type: 'text', values: distinct.slice(0, 8), more: Math.max(0, distinct.length - 8), missing };
  });
}

/** At most `max` rows for the table: every k-th row and the last one; the summary still covers all rows. */
export function sampleRows<T>(rows: T[], max = 300): { rows: T[]; step: number } {
  if (rows.length <= max) return { rows, step: 1 };
  const step = Math.ceil(rows.length / max);
  const out = rows.filter((_, i) => i % step === 0);
  if ((rows.length - 1) % step !== 0) out.push(rows[rows.length - 1]);
  return { rows: out, step };
}
