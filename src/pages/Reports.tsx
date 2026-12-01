import { cloneElement, useEffect, useState, type ReactElement } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileDown, Pencil, Save, Trash2 } from 'lucide-react';
import { href, navigate, setQuery, useRoute } from '../app/router.ts';
import { PALETTE, usePalette } from '../app/theme.ts';
import { btn, btnPrimary, DataTable, Modal, PageHeader, Panel, Select, Tag, Unavailable, type DataKind } from '../components/ui.tsx';
import { ChartFigure } from '../components/ChartFigure.tsx';
import type { ValueKind } from '../lib/chartData.ts';
import { deleteReport, getReport, REPORT_TYPES, reportSources, updateReport, useReports, type Report } from '../data/reports.ts';
import { date } from '../lib/format.ts';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import { APP_VERSION } from '../version.ts';
import { reproducibility } from '../data/backup.ts';
import { PROVENANCE_CRITERIA } from '../data/provenance.ts';
import { useDatasets, type DatasetMeta } from '../data/datasets.ts';
import { staleAdapterNote } from '../data/wec/openwecInfo.ts';
import { StatusBadge } from '../components/Engineering.tsx';
import { MODELS, VALIDATION } from '../analysis/models.ts';
import { displayValue, distUnit, useUnits } from '../lib/units.ts';
import { OutputsPanel, ReportRepro } from '../components/ReportRepro.tsx';
import { t as tx, rt } from '../i18n/index.ts';

export function ReportsList() {
  const reports = useReports();
  const { metas, loaded } = useDatasets();
  const stored = new Set(metas.map(m => m.id)), notes = datasetNotes(metas);
  const { query } = useRoute();
  const q = query.get('q') ?? '', champ = query.get('champ') ?? 'all', event = query.get('event') ?? 'all';
  const [confirm, setConfirm] = useState<Report | null>(null);
  const events = [...new Set(reports.filter(r => champ === 'all' || r.championship === champ).map(r => r.event))].sort();
  const shown = reports.filter(r =>
    (champ === 'all' || r.championship === champ) && (event === 'all' || r.event === event) &&
    (!q || `${r.title} ${r.event} ${r.circuit} ${r.session} ${REPORT_TYPES[r.type]}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Engineering Reports')} subtitle={tx('Reports are created from the analysis tools (Create report) and stored in this browser.')}>
        <label className="flex flex-col gap-1"><span className="label">{tx('Search')}</span>
          <input type="search" value={q} onChange={e => setQuery({ q: e.target.value || null })} placeholder={tx('Title, event, circuit…')} className="h-8 w-56 border border-line bg-panel-2 px-2" /></label>
        <Select label={tx('Championship')} value={champ} className="w-36" options={[{ value: 'all', label: tx('All') }, { value: 'f1', label: tx('Formula 1') }, { value: 'wec', label: tx('FIA WEC') }]} onChange={v => setQuery({ champ: v === 'all' ? null : v, event: null })} />
        <Select label={tx('Event')} value={event} className="w-56" options={[{ value: 'all', label: tx('All events') }, ...events.map(e => ({ value: e, label: e }))]} onChange={v => setQuery({ event: v === 'all' ? null : v })} />
      </PageHeader>
      <Panel title={tx('{0} of {1} reports', { 0: shown.length, 1: reports.length })} bodyClass="p-0">
        {!reports.length ? (
          <Unavailable>{tx('No reports yet. Open a tool such as')} <a className="text-cyan underline" href={href('/tools/telemetry')}>{tx('Telemetry Analysis')}</a> {tx('and choose')} <em>{tx('Create report')}</em>.</Unavailable>
        ) : (
          <DataTable<Report>
            caption={tx('Saved reports')}
            rows={shown}
            rowKey={r => r.id}
            initialSort={{ key: 'c', dir: -1 }}
            empty={tx('No report matches these filters.')}
            columns={[
              { key: 't', label: tx('Title'), render: r => <a className="hover:text-cyan hover:underline" href={href(`/reports/${r.id}`)}>{rt(r.title)}</a>, sort: r => r.title },
              { key: 'y', label: tx('Type'), render: r => REPORT_TYPES[r.type], sort: r => r.type },
              { key: 'ch', label: tx('Champ.'), render: r => <span className="num text-[11px]">{r.championship === 'f1' ? tx('F1') : tx('WEC')}</span>, sort: r => r.championship },
              { key: 'e', label: tx('Event'), render: r => `${r.event}${r.season ? ` ${r.season}` : ''}`, sort: r => r.event },
              { key: 's', label: tx('Session'), render: r => r.session },
              { key: 'c', label: tx('Created'), render: r => date(r.createdAt, true), sort: r => r.createdAt, mono: true },
              { key: 'rp', label: tx('Reproducibility'), render: r => (loaded ? <span title={reproducibility(r, stored, notes).reasons.join(' ')}><StatusBadge status={reproducibility(r, stored, notes).status} /></span> : '…') },
              { key: 'x', label: '', render: r => <button className="text-muted hover:text-red" aria-label={tx('Delete {0}', { 0: r.title })} onClick={e => { e.stopPropagation(); setConfirm(r); }}><Trash2 size={14} /></button> },
            ]}
          />
        )}
      </Panel>
      <ConfirmDelete report={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

function ConfirmDelete({ report, onClose, after }: { report: Report | null; onClose: () => void; after?: () => void }) {
  return (
    <Modal open={!!report} onClose={onClose} title={tx('Delete report')}>
      <p>{tx('Delete “')}{rt(report?.title)}{tx('”? This cannot be undone.')}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Cancel')}</button>
        <button className={`${btn} border-red/70 text-red`} onClick={() => { if (report) void deleteReport(report.id); onClose(); after?.(); }}>{tx('Delete')}</button>
      </div>
    </Modal>
  );
}

const KIND_NOTE: Record<DataKind, string> = {
  measured: 'Measured', derived: 'Derived calculation', estimated: 'Estimate from indirect evidence', statistical: 'Statistical interpretation', simulated: 'Simulated scenario', note: 'Engineer’s note', demo: 'Demonstration data',
};

export function ReportView({ id }: { id: string }) {
  useReports(); // re-render after edits
  useUnits();
  const { metas: dsMetas, loaded: dsLoaded } = useDatasets();
  const report = getReport(id);
  const C = usePalette();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Pick<Report, 'title' | 'notes' | 'findings'> | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [forcePrint, setForcePrint] = useState(false);
  const printing = usePrintMode() || forcePrint;
  if (!report) return <Unavailable>{tx('This report does not exist in this browser.')} <a className="text-cyan underline" href={href('/reports')}>{tx('All reports')}</a></Unavailable>;
  const tableRows = report.tables.reduce((a, t) => a + t.rows.length, 0);
  const printable = !report.findings.length && !report.tables.length && !report.charts.length && !Object.keys(report.outputs ?? {}).length
    ? { ok: false, reason: tx('This report has no content to print.') }
    : { ok: true, reason: tableRows > 400 ? `This report has ${tableRows} table rows (roughly ${Math.ceil(tableRows / 40)} printed pages). Consider Export CSV instead.` : '' };
  const r = editing && draft ? { ...report, ...draft } : report;
  const meta: [string, string][] = [
    ['Championship', report.championship === 'f1' ? 'Formula 1' : 'FIA World Endurance Championship'], ['Season', report.season ? String(report.season) : '—'],
    ['Event', report.event], ['Circuit', report.circuit], ['Session', report.session], ['Created', date(report.createdAt, true)], ['Updated', date(report.updatedAt, true)],
  ];
  return (
    <div className="print-area mx-auto max-w-5xl space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <a className="text-[12px] text-cyan hover:underline" href={href('/reports')}>{tx('← All reports')}</a>
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <button className={btnPrimary} onClick={async () => { if (draft && (await updateReport(id, draft))) { setEditing(false); setError(''); } else setError('Could not save: browser storage refused the change.'); }}><Save size={14} /> {tx('Save')}</button>
          ) : (
            <button className={btn} onClick={() => { setDraft({ title: report.title, notes: report.notes, findings: report.findings }); setEditing(true); }}><Pencil size={14} /> {tx('Edit')}</button>
          )}
          {editing && <button className={btn} onClick={() => setEditing(false)}>{tx('Cancel')}</button>}
          <button className={btn} disabled={editing || !printable.ok} title={printable.ok ? tx('Opens the print dialog; choose Save as PDF') : printable.reason} onClick={() => {
            setForcePrint(true);
            requestAnimationFrame(() => requestAnimationFrame(() => { window.print(); setForcePrint(false); }));
          }}><FileDown size={14} /> {tx('Export PDF')}</button>
          <button className={`${btn} text-red`} onClick={() => setConfirm(true)}><Trash2 size={14} /> {tx('Delete')}</button>
        </div>
      </div>
      {error && <p role="alert" className="text-[12px] text-red">{rt(error)}</p>}
      {printable.reason && <p role="status" className="no-print border border-orange/50 px-3 py-2 text-[12px] text-orange">{rt(printable.reason)}</p>}
      <p className="print-only text-[9pt]">{tx('APEX Engineering')} {rt(APP_VERSION)} {tx('· printed')} {date(new Date().toISOString(), true)} {tx('· report generated')} {date(report.createdAt, true)} {tx('· data classification: measured, derived, statistical, simulated and engineer’s notes are labelled on each item.')}</p>

      <article className="space-y-3">
        <header className="border border-line bg-panel px-4 py-3">
          <p className="label flex flex-wrap items-center gap-2">{rt(REPORT_TYPES[report.type])} {tx('· APEX Engineering ·')} <span className="num normal-case">{tx('ID')} {rt(report.id)}</span>{dsLoaded && <StatusBadge status={reproducibility(report, new Set(dsMetas.map(m => m.id)), datasetNotes(dsMetas)).status} />}</p>
          {editing ? (
            <input aria-label={tx('Report title')} value={r.title} onChange={e => setDraft({ ...draft!, title: e.target.value })} className="mt-1 w-full border border-line bg-panel-2 px-2 py-1 text-lg font-semibold" />
          ) : <h1 className="mt-1 text-lg font-semibold">{rt(r.title)}</h1>}
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-4">
            {meta.map(([k, v]) => <div key={k}><dt className="label">{rt(k)}</dt><dd className="num">{rt(v)}</dd></div>)}
          </dl>
          <p className="mt-2 text-[11px] text-muted">{tx('Dataset source:')} {reportSources(report).join('; ')} · <a className="no-print text-cyan underline" href={report.link}>{tx('reopen this analysis')}</a></p>
        </header>

        {dsLoaded && <ReproducibilityNote report={report} stored={new Set(dsMetas.map(m => m.id))} notes={datasetNotes(dsMetas)} />}
        <ProvenancePanel report={report} />
        <ModelsUsed report={report} />
        <ReportRepro report={report} />
        <OutputsPanel report={report} />

        <Panel title={tx('Analysis parameters')}>
          <dl className="grid gap-x-4 gap-y-1 text-[12px] sm:grid-cols-2">
            {Object.entries(report.params).map(([k, v]) => <div key={k} className="grid grid-cols-[150px_1fr] gap-2"><dt className="label pt-0.5">{rt(k)}</dt><dd className="num">{rt(v)}</dd></div>)}
          </dl>
        </Panel>

        <Panel title={tx('Key findings')}>
          <ul className="space-y-1.5">
            {r.findings.map((f, i) => (
              <li key={i} className="flex items-start gap-2">
                <Tag kind={f.kind} title={KIND_NOTE[f.kind]} />
                {editing ? (
                  <textarea aria-label={tx('Finding {0}', { 0: i + 1 })} value={f.text} rows={2} className="w-full border border-line bg-panel-2 px-2 py-1"
                    onChange={e => setDraft({ ...draft!, findings: draft!.findings.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)) })} />
                ) : <span>{rt(f.text)}</span>}
              </li>
            ))}
          </ul>
        </Panel>

        {report.charts.map(ch => (
          <Panel key={ch.title} title={ch.title} actions={<Tag kind={ch.kind} />}>
            <ErrorBoundary fallback={<p className="text-[12px] text-orange">{tx('This chart could not be rendered. Its values are listed in the output values and tables of this report.')}</p>}>
            <ChartFigure title={ch.title} rows={ch.series.flatMap(s => s.points.map(([x, y]) => ({ series: s.name, x: /\(m\)/.test(ch.x) ? displayValue(x, 'm').value : x, y: displayValue(y, ch.unit).value })))}
              columns={[{ key: 'series', label: 'Series' }, { key: 'x', label: ch.x.replace('(m)', `(${distUnit()})`) }, { key: 'y', label: 'Value', unit: displayValue(0, ch.unit).unit || undefined, kind: VALUE_KIND[ch.kind] }]}>
            <ChartFrame printing={printing}>
              <LineChart title={ch.title} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
                <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} tick={{ fill: C.muted }} stroke={C.grid} label={{ value: ch.x.replace('(m)', `(${distUnit()})`), position: 'insideBottomRight', offset: -2, fill: C.muted, fontSize: 10 }} />
                <YAxis tick={{ fill: C.muted }} stroke={C.grid} width={50} label={{ value: displayValue(0, ch.unit).unit, angle: -90, position: 'insideLeft', fill: C.muted, fontSize: 10 }} />
                <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {ch.series.map(s => <Line key={s.name} data={s.points.map(([x, y]) => ({ x: /\(m\)/.test(ch.x) ? displayValue(x, 'm').value : x, y: displayValue(y, ch.unit).value }))} dataKey="y" name={s.name} stroke={(printing ? PALETTE.light : C).map(s.color)} dot={false} isAnimationActive={false} strokeWidth={1.4} />)}
              </LineChart>
            </ChartFrame>
            </ChartFigure>
            </ErrorBoundary>
          </Panel>
        ))}

        {report.tables.map(t => (
          <Panel key={t.title} title={rt(t.title)} actions={<Tag kind={t.kind} />} bodyClass="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <caption className="sr-only">{rt(t.title)}</caption>
                <thead><tr className="border-b border-line">{t.columns.map(c => <th key={c} scope="col" className="label px-2 py-1.5 text-left">{rt(c)}</th>)}</tr></thead>
                <tbody>{t.rows.map((row, i) => <tr key={i} className="border-b border-line/50 last:border-0">{row.map((v, k) => <td key={k} className="num whitespace-nowrap px-2 py-1">{rt(v)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </Panel>
        ))}

        <Panel title={tx('Engineering notes')} actions={<Tag kind="note" />}>
          {editing ? (
            <textarea aria-label={tx('Engineering notes')} value={r.notes} rows={6} onChange={e => setDraft({ ...draft!, notes: e.target.value })} className="w-full border border-line bg-panel-2 px-2 py-1" placeholder={tx('Interpretation, actions, follow-ups…')} />
          ) : <p className="whitespace-pre-wrap">{r.notes || <span className="text-muted">{tx('No notes. Choose Edit to add them.')}</span>}</p>}
        </Panel>

        <footer className="flex flex-wrap gap-3 border border-line bg-panel px-4 py-2 text-[11px] text-muted">
          {(['measured', 'derived', 'estimated', 'statistical', 'simulated', 'note'] as DataKind[]).map(k => <span key={k} className="flex items-center gap-1.5"><Tag kind={k} /> {rt(KIND_NOTE[k])}</span>)}
        </footer>
      </article>
      <ConfirmDelete report={confirm ? report : null} onClose={() => setConfirm(false)} after={() => navigate('/reports')} />
    </div>
  );
}

/** Report data kinds as table column kinds; notes and demo values have none. */
const VALUE_KIND: Partial<Record<DataKind, ValueKind>> = { measured: 'measured', derived: 'derived', estimated: 'estimated', statistical: 'statistical', simulated: 'simulated' };

/** True while the page is being printed (beforeprint/afterprint, print media) or when ?print=1 forces print layout. */
function usePrintMode() {
  const { query } = useRoute();
  const [on, setOn] = useState(false);
  useEffect(() => {
    const yes = () => setOn(true), no = () => setOn(false);
    const mq = window.matchMedia('print');
    const change = (e: MediaQueryListEvent) => setOn(e.matches);
    window.addEventListener('beforeprint', yes);
    window.addEventListener('afterprint', no);
    mq.addEventListener('change', change);
    return () => { window.removeEventListener('beforeprint', yes); window.removeEventListener('afterprint', no); mq.removeEventListener('change', change); };
  }, []);
  return on || query.get('print') === '1';
}

/** Printed pages have a fixed width, so charts get explicit dimensions instead of measuring a container. */
function ChartFrame({ printing, children }: { printing: boolean; children: ReactElement<{ width?: number; height?: number }> }) {
  if (printing) return <div className="print-avoid">{cloneElement(children, { width: 660, height: 220 })}</div>;
  return <ResponsiveContainer width="100%" height={220}>{children}</ResponsiveContainer>;
}

/** Stored datasets whose processed copy predates the current transformation (an OpenWEC session loaded before 0.9). */
const datasetNotes = (metas: DatasetMeta[]) => new Map(metas.flatMap(m => { const n = staleAdapterNote(m); return n ? [[m.id, n.text] as const] : []; }));

/** Why a report has its reproducibility class. */
function ReproducibilityNote({ report, stored, notes }: { report: Report; stored: Set<string>; notes: Map<string, string> }) {
  const r = reproducibility(report, stored, notes);
  if (!r.reasons.length) return null;
  return (
    <Panel title={tx('Reproducibility')} actions={<StatusBadge status={r.status} />}>
      <ul className="list-disc space-y-0.5 pl-5 text-[12px]">{r.reasons.map(x => <li key={x}>{rt(x)}</li>)}</ul>
    </Panel>
  );
}

/** The models behind the report and their validation status today (APEX 1.0): a report never looks more certain than its models. */
function ModelsUsed({ report }: { report: Report }) {
  const used = (report.methods ?? []).map(m => ({ ...m, info: MODELS.find(x => x.id === m.id) ?? null, v: VALIDATION[m.id] ?? null }));
  if (!used.length) return null;
  return (
    <Panel title={tx('Models and validation status')} bodyClass="p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <caption className="sr-only">{tx('Models and validation status')}</caption>
          <thead><tr className="border-b border-line">{['Model', 'Version used', 'Validation status', 'Main limitation'].map(c => <th key={c} scope="col" className="label px-2 py-1.5 text-left">{tx(c)}</th>)}</tr></thead>
          <tbody>
            {used.map(m => (
              <tr key={m.id} className="border-b border-line/50 last:border-0 align-top">
                <td className="px-2 py-1"><a className="no-print text-cyan underline" href={href('/validation/models', { m: m.id })}>{rt(m.info?.name ?? m.id)}</a><span className="print-only">{rt(m.info?.name ?? m.id)}</span></td>
                <td className="num px-2 py-1">{m.version}{m.info && m.info.version !== m.version ? ` (${tx('now')} ${m.info.version})` : ''}</td>
                <td className="px-2 py-1">{m.v ? <StatusBadge status={m.v.status} /> : '—'}</td>
                <td className="px-2 py-1 text-muted">{rt(m.info?.limitations[0] ?? '—')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Statuses are the models’ validation status in this version of APEX; the report itself is not re-validated. Evidence: Model Validation.')}</p>
    </Panel>
  );
}

/** Provenance recorded at creation (APEX 0.5 reports): dataset status, source, retrieval, and data warnings. */
function ProvenancePanel({ report }: { report: Report }) {
  if (!report.provenance && !report.warnings) return null;
  return (
    <Panel title={tx('Data provenance')} bodyClass="p-0">
      {!!report.provenance?.length && (
        <DataTable caption={tx('Data provenance')} rows={report.provenance} rowKey={p => p.id}
          columns={[
            { key: 's', label: tx('Status'), render: p => <span title={rt(PROVENANCE_CRITERIA[p.status])}><StatusBadge status={p.status} /></span> },
            { key: 'l', label: tx('Dataset'), render: p => <span className="num">{p.label} · {p.id.slice(0, 12)}</span>, className: 'whitespace-normal min-w-[200px]' },
            { key: 'src', label: tx('Source'), render: p => rt(p.source), className: 'whitespace-normal' },
            { key: 'r', label: tx('Retrieved / imported'), render: p => date(p.retrievedAt, true), mono: true },
            { key: 'v', label: tx('Validation'), render: p => p.validation ?? tx('format and range checks') },
          ]} />
      )}
      {!report.provenance?.length && <p className="px-3 pt-2 text-[12px] text-muted">{tx('No dataset: this result was produced from entered parameters (SIMULATED).')}</p>}
      {report.warnings?.length ? <ul className="list-disc space-y-0.5 px-8 py-2 text-[12px] text-orange">{report.warnings.map(w => <li key={w}>{rt(w)}</li>)}</ul>
        : <p className="px-3 py-2 text-[11px] text-muted">{tx('No data warnings were recorded when this report was created.')}</p>}
    </Panel>
  );
}
