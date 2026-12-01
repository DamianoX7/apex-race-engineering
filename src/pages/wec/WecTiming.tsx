import { lazy, Suspense, useMemo } from 'react';
import { ClassProgress, ConsistencyTable, DriverTable, PitTable, StintTable, StintTrend, TimingImport, TimingPickers, useTimingSelection, WecLapChart } from '../../components/wec/Timing.tsx';
import { DataTable, PageHeader, Panel, Stat, Tag, Unavailable } from '../../components/ui.tsx';
import { pitStops, stints } from '../../data/wec/timing.ts';
import { date, lapTime, raceTime } from '../../lib/format.ts';
import { median } from '../../lib/stats.ts';
import { ReportButton } from '../../components/ReportButton.tsx';
import { OPENWEC_ENABLED, staleAdapterNote } from '../../data/wec/openwecInfo.ts';
import { WecRacePanels } from '../../components/wec/WecRace.tsx';
import { ConfigBar, Limitations, ModelInfoButton, StatusBadge, Term, WorkflowStatus } from '../../components/Engineering.tsx';
import { useDatasets, type DatasetMeta } from '../../data/datasets.ts';
import { datasetStatus, PROVENANCE_CRITERIA } from '../../data/provenance.ts';
import type { TimingFile } from '../../data/wec/timing.ts';
import { createReport } from '../../data/reproduce.ts';
import { href } from '../../app/router.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

// The OpenWEC panel and client load only in builds made with VITE_OPENWEC=1. The build-time constant is used here rather
// than OPENWEC_ENABLED: the bundler drops the import only when the condition is a literal false at this spot (an imported
// constant left a never-loaded OpenWec chunk in the default build). Checked by e2e/cancellation.spec.ts.
const OpenWecPanel = __APEX_OPENWEC__ ? lazy(() => import('../../components/wec/OpenWec.tsx').then(m => ({ default: m.OpenWecPanel }))) : null;

export default function WecTiming() {
  const { file, cls, carsInClass, car } = useTimingSelection();
  const { metas } = useDatasets();
  const meta = metas.find(m => m.id === file?.datasetId) ?? null;
  const v = meta?.validation ?? null;
  const params = { ds: file?.datasetId ?? '', class: cls, car: car ?? '' };
  const summary = useMemo(() => {
    if (!file || !car) return null;
    const laps = file.laps.filter(l => l.car === car);
    const st = stints(laps), stops = pitStops(laps);
    const changes = stops.filter(s => s.driverChange);
    return { laps, st, stops, changes, team: laps[0]?.team, maker: laps[0]?.manufacturer, elapsed: Math.max(...file.laps.map(l => l.elapsed ?? 0)) || null };
  }, [file, car]);
  return (
    <div className="space-y-3">
      <PageHeader title={tx('WEC timing analysis')} subtitle={OPENWEC_ENABLED ? tx('Driver management, stints, pit stops and race progress from timing files you import or sessions loaded from OpenWEC') : tx('Driver management, stints, pit stops and race progress from timing files you import')} />
      <WorkflowStatus current="ran" mark={file ? ['selected', 'ran'] : ['selected']} optional={['compared']} />
      {v && v.status !== 'VALID' && (
        <div role="status" className="flex flex-wrap items-center gap-2 border border-orange/50 bg-panel px-3 py-2 text-[12px]">
          <StatusBadge status={v.status} /> {tn(v.warnings)} {tx('warning(s) and')} {tn(v.errors)} {tx('error(s) in')} {tn(file?.name)}{tx('; the analysis uses the processed copy (')}{tn(v.validRecords)} {tx('of')} {tn(v.totalRecords)} {tx('records).')}
          <a className="text-cyan underline" href={href('/validation', { ds: meta!.id })}>{tx('Review issues')}</a>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-3">
          <TimingImport />
          {OpenWecPanel ? <Suspense fallback={<Panel title={tx('OpenWEC (API data)')}><p className="text-[11px] text-muted">{tx('Loading…')}</p></Panel>}><OpenWecPanel /></Suspense> : <OpenWecNotIncluded />}
          {meta && <ImportProvenance meta={meta} />}
          {file && <Panel title={tx('Selection')}><TimingPickers /><ConfigBar type="wec-timing" params={params} dataset={meta ? { id: meta.id, label: meta.name, source: meta.source } : null} /><div className="mt-2"><ModelInfoButton id="wec-stints" /></div></Panel>}
          {file && car && summary && (
            <ReportButton create={() => createReport({ analysis: 'stints', params, inputs: { laps: file.laps }, dataset: meta, presentation: canonicalReport(() => ({
              type: 'stints', title: `Stint analysis · #${car} ${summary.team ?? ''}`.trim(), championship: 'wec', season: null,
              event: file.name.replace(/\.csv$/i, ''), circuit: '—', session: meta?.session ?? 'Imported timing', sources: [meta?.kind === 'api-snapshot' ? `${meta.source}, ${meta.sourceRef} (${meta.processedBy})` : `Imported file ${file.name}`], link: window.location.hash,
              params: { Car: `#${car}`, Class: cls || '—', 'Stint split': 'pit-lane crossing or driver change', 'Clean laps': 'exclude out/in-laps and caution flags' },
              findings: [
                { text: `${summary.laps.length} laps in ${summary.st.length} stints with ${summary.stops.length} pit stops (${summary.changes.length} driver changes).`, kind: 'derived' },
                { text: `Median pit-lane time ${lapTime(median(summary.stops.map(s => s.duration).filter((d): d is number => d !== null)))}.`, kind: 'statistical' },
              ],
              tables: [{
                title: tx('Stints'), kind: 'derived', columns: ['Stint', 'Driver', 'Laps', 'Start', 'End', 'Best'],
                rows: summary.st.map(s => [s.n, s.driver, s.laps.length, raceTime(s.start), raceTime(s.end), lapTime(s.best)]),
              }],
              charts: [], notes: '',
            })) })} />
          )}
          <Limitations ids={meta?.kind === 'api-snapshot' ? ['openwec-adapter', 'wec-stints', 'wec-race-analysis'] : ['wec-timing-parser', 'wec-stints', 'wec-race-analysis']} />
        </div>
        <div className="min-w-0 space-y-3">
          {!file || !car || !summary ? (
            <Panel title={tx('Analysis')}><Unavailable>{tx('Import an official timing CSV or load a session from OpenWEC to analyse WEC stints, drivers and pit stops. No WEC lap data is shown without one.')}</Unavailable></Panel>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
                <Stat label={tx('Car')} value={`#${car}`} hint={[summary.team, summary.maker].filter(Boolean).join(' · ') || undefined} />
                <Stat label={tx('Class')} value={cls || '—'} />
                <Stat label={tx('Laps')} value={summary.laps.length} />
                <Stat label={tx('Pit stops')} value={summary.stops.length} hint={tx('{0} driver changes', { 0: summary.changes.length })} />
                <Stat label={tx('Race elapsed')} value={raceTime(summary.elapsed)} hint={tx('end of the last lap in the file')} />
              </div>
              <Panel title={tx('Driver management')} actions={<><Tag kind="measured" /><Tag kind="derived" title={tx('Driving time, share, stints')} /></>} bodyClass="p-0"><DriverTable file={file} car={car} /></Panel>
              <Panel title={<><Term k="stint" c="wec">{tx('Stint')}</Term> {tx('analysis')}</>} actions={<Tag kind="derived" />} bodyClass="p-0"><StintTable file={file} car={car} /></Panel>
              <div className="grid gap-3 xl:grid-cols-2">
                <Panel title={tx('Pit stops and driver changes')} actions={<Tag kind="measured" />} bodyClass="p-0"><PitTable file={file} car={car} /></Panel>
                <Panel title={tx('Driver comparison · clean laps')} actions={<Tag kind="statistical" />} bodyClass="p-0"><ConsistencyTable file={file} car={car} /></Panel>
              </div>
              <WecRacePanels file={file} car={car} />
              <Panel title={tx('Lap times')} actions={<Tag kind="measured" />}><WecLapChart file={file} car={car} /></Panel>
              <Panel title={tx('Long-run pace by stint')}><StintTrend file={file} car={car} /></Panel>
              <Panel title={tx('Race progress · position in {0}', { 0: cls || 'class' })} actions={<Tag kind="derived" />}><ClassProgress file={file} cls={cls} cars={carsInClass} /></Panel>
              <ClassComparison file={file} cls={cls} cars={carsInClass} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** What APEX keeps about an imported file: hash, import date, encoding, delimiter, mapping, validation, version, status. */
function ImportProvenance({ meta }: { meta: DatasetMeta }) {
  if (meta.kind === 'api-snapshot') return <ApiProvenance meta={meta} />;
  const st = datasetStatus('imported-file', meta.validation?.status, 0);
  const map = meta.importSettings?.mapping ? Object.entries(meta.importSettings.mapping).filter(([, v]) => v).map(([k, v]) => `${k}←${v}`).join(', ') : tx('automatic');
  return (
    <Panel title={tx('Data provenance')} actions={<span title={tn(PROVENANCE_CRITERIA[st])}><StatusBadge status={st} /></span>}>
      <dl className="grid grid-cols-[92px_1fr] gap-y-1 text-[11px]">
        <dt className="label pt-0.5">{tx('File')}</dt><dd className="break-all">{meta.name}</dd>
        <dt className="label pt-0.5">{tx('SHA-256')}</dt><dd className="num break-all">{meta.id}</dd>
        <dt className="label pt-0.5">{tx('Imported')}</dt><dd className="num">{date(meta.retrievedAt, true)}</dd>
        <dt className="label pt-0.5">{tx('Encoding')}</dt><dd className="num">{meta.importSettings?.encoding ?? tx('auto')}</dd>
        <dt className="label pt-0.5">{tx('Delimiter')}</dt><dd className="num">{meta.importSettings?.delimiter ? JSON.stringify(meta.importSettings.delimiter) : tx('auto')}</dd>
        <dt className="label pt-0.5">{tx('Column mapping')}</dt><dd className="num break-all">{map}</dd>
        <dt className="label pt-0.5">{tx('Validation')}</dt><dd>{tn(meta.validation?.status ?? '—')}</dd>
        <dt className="label pt-0.5">{tx('Version')}</dt><dd className="num">{meta.version}</dd>
      </dl>
      <p className="mt-2 text-[11px] text-muted">{tx('User-imported data: its origin is not verified by APEX, so it is never labelled official. The original bytes are stored unchanged.')}</p>
    </Panel>
  );
}

/** Why there is no OpenWEC panel: its terms allow most of the panel's data for the key holder's own analysis only. */
function OpenWecNotIncluded() {
  return (
    <Panel title={tx('OpenWEC (not included)')}>
      <p className="text-[11px] text-muted">{tx('OpenWEC, an unofficial endurance-racing API, is not included in this build. Its written terms (2026-12-01) keep laps, stints and race control for the API key holder’s own analysis, so a public build does not offer them. WEC analysis here uses timing files you import and the Wikipedia classifications of the WEC pages.')}</p>
    </Panel>
  );
}

/** An OpenWEC session: provider, original identifiers and resources, retrieval time, hashes and versions. */
function ApiProvenance({ meta }: { meta: DatasetMeta }) {
  const stale = staleAdapterNote(meta);
  return (
    <Panel title={tx('Data provenance')} actions={<StatusBadge status={meta.validation?.status ?? 'NOT VERIFIED'} />}>
      {stale && <p role={stale.severe ? 'alert' : 'status'} className={`mb-2 border px-2 py-1.5 text-[11px] ${stale.severe ? 'border-orange/60 text-orange' : 'border-line text-muted'}`}>{tn(stale.text)}</p>}
      <dl className="grid grid-cols-[92px_1fr] gap-y-1 text-[11px]">
        <dt className="label pt-0.5">{tx('Provider')}</dt><dd>{meta.source}</dd>
        <dt className="label pt-0.5">{tx('Identifiers')}</dt><dd className="num break-all">{meta.sourceRef}</dd>
        <dt className="label pt-0.5">{tx('Retrieved')}</dt><dd className="num">{date(meta.retrievedAt, true)}</dd>
        <dt className="label pt-0.5">{tx('Resources')}</dt><dd className="num">{tx('{0} API responses kept unchanged', { 0: meta.endpoints?.length ?? 0 })}</dd>
        <dt className="label pt-0.5">{tx('SHA-256')}</dt><dd className="num break-all">{meta.id}</dd>
        <dt className="label pt-0.5">{tx('API')}</dt><dd className="num">{meta.version}</dd>
        <dt className="label pt-0.5">{tx('Transformation')}</dt><dd className="num">{meta.processedBy}</dd>
        <dt className="label pt-0.5">{tx('Validation')}</dt><dd>{meta.validation ? `${tx(meta.validation.status)} (${meta.validation.validator.id} ${meta.validation.validator.version})` : '—'}</dd>
      </dl>
      <p className="mt-2 text-[11px] text-muted">{tx('API data from an unofficial provider: never labelled official. Not a timing file, so it does not count as the timing-file validation.')}</p>
      {meta.validation && meta.validation.issues.length > 0 && <ul className="mt-2 list-disc pl-4 text-[11px]">{meta.validation.issues.map(i => <li key={i.check + i.message}><span className="text-orange">{tx(i.check)}</span>: {tn(i.message)}</li>)}</ul>}
    </Panel>
  );
}

/** Class comparison from imported timing: Hypercar and LMGT3 are only ever compared within their own class. */
function ClassComparison({ file, cls, cars }: { file: TimingFile; cls: string; cars: string[] }) {
  const rows = cars.map(car => {
    const laps = file.laps.filter(l => l.car === car), st = stints(laps);
    const clean = st.flatMap(x => x.clean).map(l => l.time!).filter(t => t > 0);
    return { car, team: laps[0]?.team ?? '—', laps: laps.length, best: Math.min(...laps.map(l => l.time ?? Infinity)), median: median(clean), n: clean.length, stints: st.length, stops: pitStops(laps).length };
  });
  const ref = Math.min(...rows.map(r => r.median ?? Infinity));
  return (
    <Panel title={tx('Class comparison · {0}', { 0: cls || '—' })} actions={<Tag kind="statistical" />} bodyClass="p-0">
      <DataTable caption={tx('Class comparison')} rows={rows} rowKey={r => r.car} initialSort={{ key: 'm', dir: 1 }}
        columns={[
          { key: 'c', label: tx('Car'), render: r => `#${r.car}`, mono: true },
          { key: 't', label: tx('Team'), render: r => r.team },
          { key: 'l', label: tx('Laps'), render: r => r.laps, mono: true, align: 'right' },
          { key: 'b', label: tx('Best lap'), render: r => (Number.isFinite(r.best) ? lapTime(r.best) : '—'), mono: true, align: 'right' },
          { key: 'm', label: tx('Median clean lap'), render: r => (r.median ? lapTime(r.median) : '—'), sort: r => r.median, mono: true, align: 'right' },
          { key: 'g', label: tx('Gap to class best median'), render: r => (r.median && Number.isFinite(ref) ? `${(((r.median / ref) - 1) * 100).toFixed(2)} %` : '—'), mono: true, align: 'right' },
          { key: 'n', label: tx('Clean laps'), render: r => r.n, mono: true, align: 'right' },
          { key: 's', label: tx('Stints'), render: r => r.stints, mono: true, align: 'right' },
          { key: 'p', label: tx('Pit stops'), render: r => r.stops, mono: true, align: 'right' },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Clean laps exclude out- and in-laps and laps with a caution flag. Pace includes drivers, traffic, fuel and Balance of Performance; it is not car performance alone.')}</p>
    </Panel>
  );
}
