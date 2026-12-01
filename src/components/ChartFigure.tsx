// A chart with its values available without a pointer (APEX 0.9): the figure is named after the chart, a summary of
// what it shows is read by screen readers, and a "Data table" button shows the same rows as a table. The table is
// built only when opened, so long traces cost nothing until then.
import { useId, useState, type ReactNode } from 'react';
import { cell, sampleRows, summarise, type ChartColumn, type ChartRow } from '../lib/chartData.ts';
import { t as tx, tn } from '../i18n/index.ts';

// Units are translated only when they are words ('laps', 'count'): symbols such as 's', 'h' or 'km/h' stay as they are.
const unitText = (u: string) => (/^[a-z]{3,}( [a-z]+)*$/i.test(u) ? tn(u) : u);
const head = (c: ChartColumn) => `${tn(c.label)}${c.unit ? ` (${unitText(c.unit)})` : ''}${c.kind ? ` · ${tx(c.kind)}` : ''}`;

export function ChartFigure({ title, columns, rows, note, children }: { title: string; columns: ChartColumn[]; rows: ChartRow[]; note?: string; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const parts = summarise(columns, rows).map(s => {
    const missing = s.missing ? ` (${tx('{0} values not available', { 0: s.missing })})` : '';
    if (s.type === 'number') return `${head(s.column)}: ${s.min === s.max ? s.min : tx('{0} to {1}', { 0: s.min, 1: s.max })}${missing}`;
    return `${head(s.column)}: ${s.values.map(v => tn(v)).join(', ')}${s.more ? ` ${tx('and {0} more values', { 0: s.more })}` : ''}${missing}`;
  });
  const summary = `${tx('{0} data points.', { 0: rows.length })} ${parts.join('; ')}.${note ? ` ${tn(note)}` : ''}`;
  const shown = open ? sampleRows(rows) : null;
  return (
    <figure aria-label={tn(title)} aria-describedby={`${id}s`} className="min-w-0">
      {children}
      <p id={`${id}s`} className="sr-only">{summary}</p>
      <button type="button" className="no-print mt-1 text-[11px] text-cyan underline underline-offset-2" aria-expanded={open} aria-controls={`${id}t`} onClick={() => setOpen(o => !o)}>
        {open ? tx('Hide data table') : tx('Data table ({0} rows)', { 0: rows.length })}
      </button>
      {shown && (
        <div id={`${id}t`} className="mt-1 max-h-80 overflow-auto border border-line">
          <table className="w-full text-[11px]">
            <caption className="px-2 py-1 text-left text-muted">
              {tn(title)}{shown.step > 1 ? ` · ${tx('every {0}th of {1} rows; the summary covers all of them', { 0: shown.step, 1: rows.length })}` : ''} · {tx('— = not available')}
            </caption>
            <thead className="sticky top-0 bg-panel-2"><tr>{columns.map(c => <th key={c.key} scope="col" className="label px-2 py-1 text-left">{head(c)}</th>)}</tr></thead>
            <tbody>
              {shown.rows.map((r, i) => (
                <tr key={i} className="border-t border-line/50">{columns.map(c => <td key={c.key} className="num whitespace-nowrap px-2 py-0.5">{tn(cell(c, r[c.key]) ?? '—')}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
