// Reproducibility section of a report: metadata, re-run, reproduce, compare with another report, exports and views.
import { useState } from 'react';
import { FileJson, FileSpreadsheet, GitCompare, History, Play } from 'lucide-react';
import { href } from '../app/router.ts';
import { model } from '../analysis/models.ts';
import type { OutputDiff } from '../analysis/runners.ts';
import { compareReports, download, rerun, reportCsv, reproduce, type ReproResult } from '../data/reproduce.ts';
import { getOriginal, datasetMeta } from '../data/datasets.ts';
import { recordReproduction, REPORT_TYPES, reportSources, useReports, type Report } from '../data/reports.ts';
import { markStage } from '../data/workflow.ts';
import { date } from '../lib/format.ts';
import { displayValue, useUnits } from '../lib/units.ts';
import { StatusBadge, Term } from './Engineering.tsx';
import { btn, DataTable, Panel, Select, Tag } from './ui.tsx';
import { t as tx, tn } from '../i18n/index.ts';

function DiffTable({ diffs, labels = ['Previous', 'New'] }: { diffs: OutputDiff[]; labels?: [string, string] }) {
  const v = (x: OutputDiff['before']) => { if (x === null) return '—'; if (x.value === null) return 'n/a'; if (typeof x.value !== 'number') return x.value; const d = displayValue(x.value, x.unit); return `${+d.value.toFixed(4)} ${d.unit}`; };
  const unitOf = (d: OutputDiff) => (d.after ?? d.before)?.unit ?? '';
  return (
    <DataTable caption={tx('Output comparison')} rows={diffs} rowKey={d => d.key} initialSort={{ key: 's', dir: -1 }}
      columns={[
        { key: 'k', label: tx('Output'), render: d => <span className="whitespace-normal">{tn(d.key)}</span>, className: 'min-w-[180px]' },
        { key: 't', label: tx('Type'), render: d => (d.after ?? d.before) && <Tag kind={(d.after ?? d.before)!.kind} /> },
        { key: 'a', label: labels[0], render: d => v(d.before), mono: true, align: 'right' },
        { key: 'b', label: labels[1], render: d => v(d.after), mono: true, align: 'right' },
        { key: 'd', label: tx('Abs. diff'), render: d => { if (d.abs === null) return '—'; const x = displayValue(d.abs, unitOf(d)); return `${x.value > 0 ? '+' : ''}${+x.value.toFixed(4)} ${x.unit}`; }, mono: true, align: 'right' },
        { key: 'p', label: tx('% diff'), render: d => (d.pct === null ? '—' : `${d.pct > 0 ? '+' : ''}${d.pct.toFixed(2)} %`), mono: true, align: 'right' },
        { key: 's', label: tx('Status'), render: d => <StatusBadge status={d.same ? 'MATCH' : !d.before || !d.after ? 'MISSING' : 'DIFFERENCE'} />, sort: d => (d.same ? 0 : 1) },
      ]} />
  );
}

export function ReportRepro({ report }: { report: Report }) {
  const reports = useReports();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<(ReproResult & { mode: 'reproduce' | 'rerun' }) | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const [view, setView] = useState<'config' | 'source' | 'methods' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const v2 = report.schema === 2;
  const peers = reports.filter(r => r.id !== report.id && r.analysis === report.analysis && r.schema === 2);
  const otherReport = peers.find(r => r.id === other) ?? null;
  const cmp = otherReport ? compareReports(otherReport, report) : null;
  const ds = report.datasets?.[0];

  const run = async (mode: 'reproduce' | 'rerun') => {
    setBusy(mode);
    try {
      const r = mode === 'reproduce' ? await reproduce(report) : await rerun(report);
      setResult({ ...r, mode });
      recordReproduction(report.id, { at: new Date().toISOString(), mode, status: r.status, message: r.message });
      if (r.status === 'identical' && mode === 'reproduce') markStage('reproduced');
    } catch (e) {
      setResult({ mode, status: 'unavailable', message: `Failed: ${(e as Error).message}`, diffs: [], datasetChanged: null });
    }
    setBusy(null);
  };
  const showSource = async () => {
    setView(view === 'source' ? null : 'source');
    if (ds && preview === null) {
      const payload = await getOriginal<unknown>(ds.id);
      setPreview(payload === undefined ? 'The original dataset is not stored in this browser.' : typeof payload === 'string' ? payload.split('\n').slice(0, 12).join('\n') : JSON.stringify(payload, null, 1).slice(0, 2400));
    }
  };

  const meta: [string, string][] = [
    ['Report ID', report.id], ['Application version', report.appVersion ?? '0.1 (no reproducibility metadata)'], ['Generated', date(report.createdAt, true)],
    ['Dataset identifier', ds ? ds.id : report.analysis?.startsWith('strategy') ? 'none (simulation from stored parameters)' : '—'],
    ['Data source', ds ? `${ds.source} · ${ds.label}` : report.sources.join('; ')],
    ['Dataset version', ds ? `${ds.id.slice(0, 12)} (SHA-256 fingerprint)` : '—'],
    ['Configuration', report.config ? (report.config.id ? `${report.config.id} v${report.config.version}` : 'unsaved settings, snapshot stored in report') : '—'],
    ['Calculation methods', (report.methods ?? []).map(m => `${m.id} ${m.version}`).join(', ') || '—'],
  ];
  return (
    <Panel title={tx('Reproducibility')} actions={<StatusBadge status={v2 ? 'reproducible metadata' : 'legacy report'} />}>
      <dl className="grid gap-x-4 gap-y-1 text-[12px] md:grid-cols-2">
        {meta.map(([k, val]) => <div key={k} className="grid grid-cols-[150px_1fr] gap-2"><dt className="label pt-0.5">{tn(k)}</dt><dd className="num break-all">{tn(val)}</dd></div>)}
      </dl>
      {ds && <p className="mt-1 text-[11px] text-muted">{tx('Stored in')} {ds.storage === 'indexeddb' ? tx('this browser’s IndexedDB') : tx('memory only (lost on reload)')}{datasetMeta(ds.id) ? '' : tx('; not found in this browser now')}. <Term k="fingerprint">{tx('Fingerprint')}</Term> {tx('checked before every reproduction.')}</p>}
      <div className="no-print mt-3 flex flex-wrap gap-2">
        <button className={btn} disabled={!v2 || !!busy} onClick={() => run('rerun')}><Play size={13} aria-hidden /> {busy === 'rerun' ? tx('Re-running…') : tx('Re-run analysis')}</button>
        <button className={btn} disabled={!v2 || !!busy} onClick={() => run('reproduce')}><History size={13} aria-hidden /> {busy === 'reproduce' ? tx('Reproducing…') : tx('Reproduce report')}</button>
        <button className={btn} onClick={() => download(`${report.id}.csv`, reportCsv(report), 'text/csv')}><FileSpreadsheet size={13} aria-hidden /> {tx('Export CSV')}</button>
        <button className={btn} onClick={() => download(`${report.id}.json`, JSON.stringify({ ...report, sources: reportSources(report) }, null, 2), 'application/json')}><FileJson size={13} aria-hidden /> {tx('Export JSON')}</button>
        <button className={btn} aria-pressed={view === 'config'} onClick={() => setView(view === 'config' ? null : 'config')}>{tx('View configuration')}</button>
        <button className={btn} aria-pressed={view === 'source'} onClick={showSource}>{tx('View source data')}</button>
        <button className={btn} aria-pressed={view === 'methods'} onClick={() => setView(view === 'methods' ? null : 'methods')}>{tx('View calculation methods')}</button>
      </div>
      <p className="mt-1 text-[11px] text-muted">{tx('Reproduce: same stored dataset, same configuration, current methods. Re-run: fetch the data again from the original source. Neither ever substitutes another dataset.')}</p>

      {view === 'config' && (
        <div className="mt-3 border border-line bg-panel-2 p-3 text-[12px]">
          <div className="label mb-1">{tx('Configuration snapshot')}</div>
          <pre className="num max-h-60 overflow-auto whitespace-pre-wrap text-[11px]">{JSON.stringify(report.config ?? report.params, null, 1)}</pre>
        </div>
      )}
      {view === 'source' && (
        <div className="mt-3 border border-line bg-panel-2 p-3 text-[12px]">
          <div className="label mb-1">{tx('Source data')} {ds ? `· ${ds.label} · ${ds.kind}` : ''}</div>
          {ds ? <pre className="num max-h-60 overflow-auto whitespace-pre-wrap text-[11px]">{preview ?? tx('Loading…')}</pre> : <p className="text-muted">{tx('No dataset:')} {report.analysis?.startsWith('strategy') ? tx('the simulation runs only on the stored parameters.') : tx('this report has no stored dataset.')}</p>}
          {ds?.endpoints && <p className="mt-1 text-muted">{tx('Endpoints:')} {ds.endpoints.join(', ')}</p>}
        </div>
      )}
      {view === 'methods' && (
        <ul className="mt-3 space-y-1 border border-line bg-panel-2 p-3 text-[12px]">
          {(report.methods ?? []).map(m => { const cur = model(m.id); return (
            <li key={m.id}><a className="text-cyan underline" href={href('/documentation/models', { m: m.id })}>{cur?.name ?? m.id}</a> <span className="num">{tx('v')}{tn(m.version)}</span>{cur && cur.version !== m.version && <span className="text-orange"> {tx('(current v')}{tn(cur.version)})</span>} <span className="text-muted">· {tn(cur?.method)}</span></li>
          ); })}
          {!report.methods?.length && <li className="text-muted">{tx('No method versions recorded (legacy report).')}</li>}
        </ul>
      )}

      {result && (
        <div className="mt-3 border border-line">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-[12px]">
            <StatusBadge status={result.status.toUpperCase()} /><span>{result.mode === 'reproduce' ? tx('Reproduction') : tx('Re-run')}: {tn(result.message)}</span>
          </div>
          {result.diffs.length > 0 && <DiffTable diffs={result.diffs} labels={['Report', result.mode === 'reproduce' ? 'Reproduced' : 'Re-run']} />}
        </div>
      )}

      <div className="no-print mt-3 flex flex-wrap items-end gap-2">
        <Select className="w-80" label={tx('Compare with previous report')} value={other} options={peers.map(r => ({ value: r.id, label: `${r.title} · ${date(r.createdAt, true)}` }))} onChange={v => setOther(v)} />
        {!peers.length && <span className="text-[11px] text-muted">{tx('No other')} {report.analysis ? REPORT_TYPES[report.type].toLowerCase() : tx('report')} {tx('with reproducibility metadata.')}</span>}
      </div>
      {cmp && otherReport && (
        <div className="mt-3 border border-line">
          <div className="border-b border-line px-3 py-2 text-[12px]">
            <div className="mb-1 flex items-center gap-2"><GitCompare size={13} aria-hidden /> {tx('Previous:')} {tn(otherReport.title)} ({date(otherReport.createdAt, true)}{tx(') → this report')}</div>
            <ul className="list-disc pl-5">{cmp.causes.map(c => <li key={c}>{tn(c)}</li>)}</ul>
            {cmp.params.length > 0 && <p className="num mt-1 text-[11px]">{tx('Changed parameters:')} {cmp.params.map(p => `${p.key}: ${p.a ?? '—'} → ${p.b ?? '—'}`).join('; ')}</p>}
            {cmp.extraChanged && <p className="text-[11px]">{tx('Simulation parameters changed.')}</p>}
            {cmp.datasets.changed && <p className="num text-[11px]">{tx('Datasets:')} {cmp.datasets.a.map(x => x.slice(0, 12)).join(', ') || '—'} → {cmp.datasets.b.map(x => x.slice(0, 12)).join(', ') || '—'}</p>}
            {cmp.methods.length > 0 && <p className="num text-[11px]">{tx('Methods:')} {cmp.methods.map(m => `${m.id} ${m.a ?? '—'} → ${m.b ?? '—'}`).join('; ')}</p>}
          </div>
          <DiffTable diffs={cmp.outputs} />
        </div>
      )}
      {!!report.reproductions?.length && (
        <details className="mt-3 text-[11px] text-muted">
          <summary className="cursor-pointer">{tx('History (')}{tn(report.reproductions.length)})</summary>
          <ul className="mt-1 space-y-0.5">{report.reproductions.map((h, i) => <li key={i}><span className="num">{date(h.at, true)}</span> · {tn(h.mode)} · {tn(h.status)} · {tn(h.message)}</li>)}</ul>
        </details>
      )}
    </Panel>
  );
}

/** Output values recorded at creation, each with its data classification. */
export function OutputsPanel({ report }: { report: Report }) {
  useUnits();
  const rows = Object.entries(report.outputs ?? {});
  if (!rows.length) return null;
  return (
    <Panel title={tx('Output values')} bodyClass="p-0">
      <DataTable caption={tx('Outputs')} rows={rows} rowKey={([k]) => k}
        columns={[
          { key: 'k', label: tx('Output'), render: ([k]) => <span className="whitespace-normal">{tn(k)}</span>, className: 'min-w-[200px]' },
          { key: 'v', label: tx('Value'), render: ([, o]) => (o.value === null ? 'n/a' : typeof o.value === 'number' ? +displayValue(o.value, o.unit).value.toFixed(4) : o.value), mono: true, align: 'right' },
          { key: 'u', label: tx('Unit'), render: ([, o]) => (typeof o.value === 'number' ? displayValue(o.value, o.unit).unit : o.unit) || '—', mono: true },
          { key: 't', label: tx('Type'), render: ([, o]) => <Tag kind={o.kind} /> },
        ]} />
      {!!report.assumptions?.length && <ul className="list-disc px-8 py-2 text-[11px] text-muted">{report.assumptions.map(a => <li key={a}>{tn(a)}</li>)}</ul>}
    </Panel>
  );
}
