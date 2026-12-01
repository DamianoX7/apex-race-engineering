import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { href, setQuery, useRoute } from '../app/router.ts';
import { validateF1CarData, validateF1Laps, validateF1Session, type ValidationReport } from '../analysis/validation.ts';
import { StatusBadge, Term, WorkflowStatus } from '../components/Engineering.tsx';
import { F1SessionPicker, useParams } from '../components/ToolKit.tsx';
import { Async, btn, DataTable, PageHeader, Panel, Select, Stat, Unavailable } from '../components/ui.tsx';
import { TimingImport } from '../components/wec/Timing.tsx';
import { revalidate, useDatasets, type DatasetMeta } from '../data/datasets.ts';
import { DeleteDatasets } from '../components/DataSafety.tsx';
import { sessionBasics } from '../data/f1/f1.ts';
import { fastestLap } from '../data/f1/laps.ts';
import { lapWindow, openf1 } from '../data/f1/openf1.ts';
import { wec } from '../data/wec/dataset.ts';
import { markStage } from '../data/workflow.ts';
import { date, ms } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

export default function Validation() {
  const { query } = useRoute();
  const { metas, loaded } = useDatasets();
  const src = !SITE && query.get('src') === 'f1' ? 'f1' : 'wec';
  const imported = metas.filter(m => m.kind === 'imported-file');
  const selected = imported.find(m => m.id === query.get('ds')) ?? imported[0] ?? null;
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Data Validation')} subtitle={tx('Every dataset is checked before it enters an analysis. Originals are never modified.')} />
      <WorkflowStatus current="validated" />
      <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="space-y-3">
          {!SITE && <div className="grid grid-cols-2 border border-line" role="group" aria-label={tx('Dataset type')}>
            {(['wec', 'f1'] as const).map(x => (
              <button key={x} aria-pressed={src === x} onClick={() => setQuery({ src: x === 'wec' ? null : x })}
                className={`num py-1.5 text-[11px] font-semibold ${src === x ? 'bg-panel-2 text-lime' : 'text-muted hover:text-text'}`}>{x === 'wec' ? tx('IMPORTED FILES') : tx('F1 SESSION DATA')}</button>
            ))}
          </div>}
          {src === 'wec' ? (
            <>
              <TimingImport />
              <Panel title={tx('Imported datasets')} bodyClass="p-0">
                {!loaded ? <p className="p-3 text-[12px] text-muted">{tx('Reading browser storage…')}</p> : !imported.length ? <Unavailable>{tx('No imported datasets.')}</Unavailable> : (
                  <ul>{imported.map(m => (
                    <li key={m.id}>
                      <button onClick={() => setQuery({ ds: m.id })} aria-pressed={m.id === selected?.id}
                        className={`flex w-full items-center justify-between gap-2 border-b border-line/60 px-3 py-2 text-left text-[12px] ${m.id === selected?.id ? 'bg-panel-2' : 'hover:bg-panel-2'}`}>
                        <span className="min-w-0"><span className="block truncate">{tn(m.name)}</span><span className="num text-[10px] text-muted">{m.id.slice(0, 12)} · {date(m.retrievedAt, true)}</span></span>
                        <StatusBadge status={m.validation?.status ?? 'INVALID'} />
                      </button>
                    </li>
                  ))}</ul>
                )}
              </Panel>
            </>
          ) : <Panel title={tx('F1 session')}><div className="space-y-2"><F1SessionPicker /></div><p className="mt-2 text-[11px] text-muted">{tx('OpenF1 laps and the fastest lap’s car data are validated as fetched. They are not stored unless a report snapshots them.')}</p></Panel>}
        </div>
        <div className="min-w-0 space-y-3">
          {src === 'wec' ? (selected ? <ImportedView meta={selected} /> : <Panel title={tx('Validation report')}><Unavailable>{tx('Import a timing file to validate it.')}</Unavailable></Panel>) : <F1View />}
        </div>
      </div>
    </div>
  );
}

function ImportedView({ meta }: { meta: DatasetMeta }) {
  const v = meta.validation;
  const events = useAsync(async () => {
    const idx = await wec.index();
    const seasons = await Promise.all(idx.seasons.map(s => wec.season(s.season)));
    return seasons.flatMap(s => s.rounds.filter(r => r.results?.length).map(r => ({ value: `${s.season}-${r.round}`, label: tx('{0} R{1} · {2}', { 0: s.season, 1: r.round, 2: r.name }), season: s.season, r }))).reverse();
  }, []);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<string[]>([]);
  if (!v) return <Panel title={tx('Validation report')}><Unavailable>{tx('This dataset has no validation report.')}</Unavailable></Panel>;
  const blocked = v.blocks.some(b => b.analysis === 'all');
  return (
    <>
      <ReportView v={v} title={meta.name} refLabel="line" storage={
        <>
          <p>{tx('Original:')} <span className="num">{meta.id.slice(0, 16)}…</span> <Term k="fingerprint">{tx('SHA-256')}</Term>, {meta.bytes.toLocaleString('en-GB')} {tx('characters, stored unchanged in')} {meta.storage === 'indexeddb' ? tx('this browser’s IndexedDB') : tx('memory for this visit only')}.</p>
          <p><Term k="processed">{tx('Processed copy')}</Term>: {meta.processedBy ? tx('{0} records, built by {1}, stored separately.', { 0: v.validRecords, 1: meta.processedBy }) : tx('not created (dataset invalid).')}</p>
          <p>{tx('Imported')} {date(meta.retrievedAt, true)} {tx('· validator')} {tn(v.validator.id)} {tx('v')}{tn(v.validator.version)}{meta.event ? tx(' · checked against {0}', { 0: meta.event }) : tx(' · no event associated')}</p>
        </>
      } />
      <Panel title={tx('Review and proceed')}>
        <div className="flex flex-wrap items-end gap-3">
          <Async state={events} label={tx('Loading events…')}>
            {opts => (
              <Select className="w-72" label={tx('Check against event')} value={meta.association ? `${meta.association.season}-${meta.association.round}` : ''}
                options={[{ value: '', label: tx('No event') }, ...opts.map(o => ({ value: o.value, label: o.label }))]}
                onChange={async val => {
                  const o = opts.find(x => x.value === val);
                  setBusy(true);
                  await revalidate(meta.id, o ? { season: o.season, round: o.r.round, label: tx('{0} R{1} {2}', { 0: o.season, 1: o.r.round, 2: o.r.name }) } : null,
                    o ? { label: tx('{0} R{1} {2}', { 0: o.season, 1: o.r.round, 2: o.r.name }), cars: o.r.results!.map(x => x.number), classes: [...new Set(o.r.results!.map(x => x.class))] } : null);
                  setBusy(false);
                }} />
            )}
          </Async>
          <button className={btn} onClick={() => markStage('reviewed')}>{tx('Mark issues reviewed')}</button>
          {blocked ? <span className="text-[12px] text-red">{tx('Analysis blocked:')} {v.blocks.map(b => b.reason).join('; ')}.</span>
            : <a className={btn} href={href('/wec/timing', { ds: meta.id })} onClick={() => markStage('reviewed', 'selected')}>{tx('Proceed to WEC timing analysis')}</a>}
          <button className={`${btn} text-red`} onClick={() => setDel([meta.id])}><Trash2 size={13} aria-hidden /> {tx('Delete dataset…')}</button>
        </div>
        {busy && <p className="mt-2 text-[12px] text-muted">{tx('Re-validating…')}</p>}
        <DeleteDatasets ids={del} onClose={() => setDel([])} />
        <p className="mt-2 text-[11px] text-muted">{tx('Warnings never block an analysis on their own. Only data that can’t support a calculation is blocked, and the reason is shown.')}</p>
      </Panel>
    </>
  );
}

async function f1Validation(session: number, signal?: AbortSignal) {
  const b = await sessionBasics(session, signal);
  const laps = validateF1Laps(b.laps, b.drivers, [ms(b.session.date_start), ms(b.session.date_end)]);
  const [meeting, results, pits, stints] = await Promise.all([openf1.sessions({ meeting_key: b.session.meeting_key }), openf1.sessionResult(session), openf1.pit(session), openf1.stints(session)]);
  const consistency = validateF1Session({ session: b.session, meeting, drivers: b.drivers, laps: b.laps, results, pits, stints });
  const best = fastestLap(b.laps);
  const w = best && lapWindow(best);
  const car = best && w ? validateF1CarData(await openf1.carData(session, best.driver_number, w[0] - 1000, w[1] + 1000)) : null;
  return { b, laps, consistency, car, best };
}

function F1View() {
  const p = useParams();
  const data = useAsync(sig => (p.s ? f1Validation(p.s, sig) : Promise.resolve(null)), [p.s]);
  if (!p.s) return <Panel title={tx('Validation report')}><Unavailable>{tx('Select a season and session.')}</Unavailable></Panel>;
  return (
    <Async state={data} label={tx('Fetching and validating session data…')}>
      {d => d && (
        <>
          <ReportView v={d.laps} title={tx('{0} {1} · OpenF1 laps', { 0: d.b.event, 1: d.b.session.session_name })} refLabel="record" storage={<p>{tx('Fetched from OpenF1 for session')} {tn(d.b.session.session_key)}{tx('; record references are positions in the laps response.')}</p>} />
          <ReportView v={d.consistency} title={tx('{0} {1} · session consistency', { 0: d.b.event, 1: d.b.session.session_name })} refLabel="record" storage={<p>{tx('Laps, drivers, classification, pit stops, stints and the meeting’s session list checked against each other (validator f1-session 1.0.0). No single quality score: each check keeps its own severity, so a critical failure can’t be averaged away. Record references are positions in each endpoint’s list.')}</p>} />
          {d.car && <ReportView v={d.car} title={tx('Car data · fastest lap (#{0}, lap {1})', { 0: d.best!.driver_number, 1: d.best!.lap_number })} refLabel="sample" storage={<p>{tx('OpenF1 car_data for one lap; references are sample positions.')}</p>} />}
        </>
      )}
    </Async>
  );
}

function ReportView({ v, title, refLabel, storage }: { v: ValidationReport; title: string; refLabel: string; storage: React.ReactNode }) {
  return (
    <>
      <Panel title={tx('Validation report · {0}', { 0: title })} actions={<StatusBadge status={v.status} />}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
          <Stat label={tx('Total records')} value={v.totalRecords} />
          <Stat label={tx('Valid')} value={v.validRecords} tone="lime" />
          <Stat label={tx('Invalid')} value={v.invalidRecords} tone={v.invalidRecords ? 'red' : undefined} />
          <Stat label={tx('Missing values')} value={v.missingValues} />
          <Stat label={tx('Duplicates')} value={v.duplicateRecords} tone={v.duplicateRecords ? 'orange' : undefined} />
          <Stat label={tx('Warnings')} value={v.warnings} tone={v.warnings ? 'orange' : undefined} />
          <Stat label={tx('Errors')} value={v.errors} tone={v.errors ? 'red' : undefined} />
        </div>
        <div className="mt-2 space-y-0.5 text-[11px] text-muted">{tn(storage)}</div>
      </Panel>
      <Panel title={tx('Issues ({0})', { 0: v.issues.length })} bodyClass="p-0">
        <DataTable caption={tx('Validation issues')} rows={v.issues} rowKey={i => `${i.check}${i.message}`} empty={tx('No issues found.')}
          columns={[
            { key: 's', label: tx('Severity'), render: i => <StatusBadge status={i.severity} />, sort: i => ({ error: 0, warning: 1, info: 2 })[i.severity] },
            { key: 'c', label: tx('Check'), render: i => i.check, sort: i => i.check },
            { key: 'm', label: tx('Explanation'), render: i => <span className="whitespace-normal">{tn(i.message)}</span>, className: 'min-w-[320px]' },
            { key: 'col', label: tx('Column'), render: i => <span className="num">{i.column ?? '—'}</span> },
            { key: 'r', label: tx('{0}{1}s', { 0: refLabel[0].toUpperCase(), 1: refLabel.slice(1) }), render: i => <span className="num whitespace-normal text-[11px]">{i.records.length ? `${i.records.slice(0, 12).join(', ')}${i.records.length > 12 ? ` … (+${i.records.length - 12})` : ''}` : '—'}</span>, className: 'min-w-[140px]' },
          ]} />
      </Panel>
      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title={tx('Detected columns and units')} bodyClass="p-0">
          <DataTable caption={tx('Columns')} rows={v.columns} rowKey={c => c.name}
            columns={[
              { key: 'n', label: tx('Column'), render: c => <span className="num">{tn(c.name)}</span> },
              { key: 't', label: tx('Type'), render: c => c.type },
              { key: 'u', label: tx('Unit'), render: c => c.unit },
              { key: 'm', label: tx('Missing'), render: c => c.missing, mono: true, align: 'right', sort: c => c.missing },
            ]} />
        </Panel>
        <Panel title={tx('Processed copy and blocked analyses')}>
          <div className="label mb-1">{tx('Corrections (processed copy only)')}</div>
          <ul className="list-disc space-y-0.5 pl-5 text-[12px]">{v.corrections.map(c => <li key={c}>{tn(c)}</li>)}</ul>
          <div className="label mb-1 mt-3">{tx('Blocked analyses')}</div>
          {v.blocks.length ? <ul className="list-disc pl-5 text-[12px] text-red">{v.blocks.map(b => <li key={b.analysis}>{b.analysis === 'all' ? tx('All analyses') : b.analysis}: {tn(b.reason)}</li>)}</ul> : <p className="text-[12px] text-muted">{tx('None.')}</p>}
        </Panel>
      </div>
    </>
  );
}
