// Model Validation dashboard: validation status of every model with its criteria and evidence, the recorded
// validation runs, reproducibility of the reports stored here, data coverage and the source registry.
import { setQuery, useRoute, href } from '../app/router.ts';
import { MODELS, VALIDATION, VALIDATION_CRITERIA, type ValidationStatus } from '../analysis/models.ts';
import { StatusBadge } from '../components/Engineering.tsx';
import { Async, DataTable, PageHeader, Panel, Stat, Tabs } from '../components/ui.tsx';
import { reproducibility } from '../data/backup.ts';
import { useDatasets } from '../data/datasets.ts';
import { datasetStatus } from '../data/provenance.ts';
import { useReports } from '../data/reports.ts';
import { CHANNELS, SOURCE_REGISTRY, VEHICLE_DYNAMICS_INPUTS } from '../data/sources/registry.ts';
import runsJson from '../data/validation-runs.json';
import publicJson from '../data/real-validation-public.json';
import { changesSince, isOpenWecRecord, type PublicRecord, type RealRecord, type ValidationRun } from '../data/validationRuns.ts';
import { OPENWEC_ATTRIBUTION } from '../data/wec/openwecInfo.ts';
import { wec } from '../data/wec/dataset.ts';
import { date } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

const RUNS = runsJson as ValidationRun[];
// The complete records are private (left out of the public export); without them only the public index is shown.
const FULL = Object.values(import.meta.glob('../../private/data/real-validation.json', { eager: true, import: 'default' }))[0] as RealRecord[] | undefined;
const RECORDS: (PublicRecord & Partial<RealRecord>)[] = FULL ?? (publicJson as PublicRecord[]);
const WITHHELD = 'Withheld from the public copy: derived from OpenF1 data whose licence for redistribution is not confirmed.';
const f = (x: unknown, d = 3) => (typeof x === 'number' ? (Math.abs(x) < 1e-6 && x !== 0 ? x.toExponential(1) : x.toFixed(d)) : '—');
type M = Record<string, unknown> & { mae?: number; rmse?: number; max?: number };
/** One line per record with the numbers the pass rule is about. */
function recordSummary(r: PublicRecord & Partial<RealRecord>): string {
  if (!r.metrics) return tx(WITHHELD);
  const m = r.metrics as Record<string, unknown>;
  // 0.8 records have their own shapes: alignment per method (the scaled one is what the chart uses), the braking
  // candidate under `validation`, the tyre study per horizon.
  if (r.model === 'telemetry-alignment') return (m.perSession as { session: number; s1: M; s2: M; methods?: { scaled: { s1: M; s2: M } } }[]).map(p => { const x = p.methods?.scaled ?? p; return tx('session {0}: RMSE S1 {1} s, S2 {2} s', { 0: p.session, 1: f(x.s1.rmse), 2: f(x.s2.rmse) }); }).join(' · ');
  if (r.model === 'corner-analysis') { const c = (m.validation ?? m) as M; return tx('{0}/{1} zones detected ({2} %), {3} % within two spacings; MAE {4} m, max {5} m', { 0: c.detected, 1: c.zones, 2: f((c.detection as number) * 100, 0), 3: f((c.withinShare as number) * 100, 0), 4: f((c.metersError as M).mae, 1), 5: f((c.metersError as M).max, 0) }); }
  if (r.model === 'tyre-degradation' && m.horizons) return tx('model better than constant pace, by laps ahead: {0}', { 0: (m.horizons as { horizon: string; winRate: number }[]).map(h => `${h.horizon}: ${f(h.winRate * 100, 0)} %`).join(', ') });
  if (r.model === 'tyre-degradation') { const s = (m.models as Record<string, { medianMae: number; winRate: number }>); return s.selected ? tx('selected model median MAE {0} s vs constant pace {1} s; better in {2} % of stints', { 0: f(s.selected.medianMae), 1: f(s.baseline.medianMae), 2: f(s.selected.winRate * 100, 0) }) : ''; }
  if (r.model === 'source-comparison' && 'identical' in m) return tx('{0} of {1} lap rows identical to the independent implementation', { 0: m.identical, 1: m.rows });
  if (r.model === 'source-comparison' && 'bothTimed' in m) return tx('{0} of {1} laps timed by both providers agree within 0.0005 s ({2} %)', { 0: m.agree, 1: m.bothTimed, 2: f((m.share as number) * 100, 1) });
  if (r.model === 'pit-stops-f1') return tx('{0} matched stops, {1} % within 0.1 s, largest {2} s', { 0: m.matched, 1: f((m.withinShare as number) * 100, 0), 2: f((m.difference as M).max) });
  if (r.model === 'openwec-adapter' && 'matching' in m) return tx('{0} of {1} cars have the classified lap count ({2} %)', { 0: m.matching, 1: m.cars, 2: f((m.share as number) * 100, 1) });
  if (r.model === 'openwec-adapter' && 'within' in m) return tx('{0} of {1} cars within 1 s of the classified race time ({2} %)', { 0: m.within, 1: m.cars, 2: f((m.share as number) * 100, 1) });
  if (r.model === 'wec-stints') return tx('{0} of {1} OpenWEC stints matched exactly ({2} %)', { 0: m.matched, 1: m.stints, 2: f((m.share as number) * 100, 1) });
  if (r.model === 'lap-statistics') return tx('{0} values on {1} lap sets; largest difference {2}', { 0: m.values, 1: m.sets, 2: f(m.maxAbsDifference) });
  return JSON.stringify(m).slice(0, 200);
}
const REQUIRED = ['performance-index', 'corner-analysis', 'driver-style', 'f1-strategy', 'wec-strategy', 'tyre-degradation', 'historical-performance', 'race-event-frequency', 'telemetry-quality'];
const ORDERED = [...REQUIRED.map(id => MODELS.find(m => m.id === id)!), ...MODELS.filter(m => !REQUIRED.includes(m.id))];
type Tab = 'models' | 'real' | 'history' | 'coverage' | 'sources';
const lastRun = (id: string) => [...RUNS].reverse().find(r => r.models[id]);

function useRepro() {
  const reports = useReports(), { metas } = useDatasets();
  const stored = new Set(metas.map(m => m.id));
  return (id: string) => {
    const own = reports.filter(r => (r.methods ?? []).some(x => x.id === id));
    const classes = new Map<string, number>();
    for (const r of own) { const c = reproducibility(r, stored).status; classes.set(c, (classes.get(c) ?? 0) + 1); }
    const identical = own.filter(r => r.reproductions?.at(-1)?.status === 'IDENTICAL').length;
    return { n: own.length, classes, identical };
  };
}

export default function ModelValidation() {
  const { query } = useRoute();
  const tab = (['models', 'real', 'history', 'coverage', 'sources'].includes(query.get('tab') ?? '') ? query.get('tab') : 'models') as Tab;
  const counts = new Map<ValidationStatus, number>();
  for (const m of MODELS) counts.set(VALIDATION[m.id].status, (counts.get(VALIDATION[m.id].status) ?? 0) + 1);
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Model Validation')} subtitle={tx('How far each engineering model has been validated against independent references, including the ones that failed. Passing automated tests never makes a model VERIFIED.')} />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        {(Object.keys(VALIDATION_CRITERIA) as ValidationStatus[]).map(s => <Stat key={s} small label={tx(s)} value={counts.get(s) ?? 0} hint={tx('of {0} models', { 0: MODELS.length })} />)}
      </div>
      <Tabs<Tab> label={tx('Model validation views')} value={tab} onChange={v => setQuery({ tab: v === 'models' ? null : v })}
        tabs={[{ value: 'models', label: 'Models' }, { value: 'real', label: 'Real-data validation' }, { value: 'history', label: 'Automated test runs' }, { value: 'coverage', label: 'Data coverage' }, { value: 'sources', label: 'Data sources' }]} />
      {SITE && (tab === 'coverage' || tab === 'sources') && <p className="border border-line bg-panel px-3 py-2 text-[12px]">{tx('This describes APEX as a whole. This website loads no F1 data.')}</p>}
      {tab === 'models' && <Models selected={query.get('m')} />}
      {tab === 'real' && <Real selected={query.get('r')} />}
      {tab === 'history' && <History selected={query.get('m')} />}
      {tab === 'coverage' && <Coverage />}
      {tab === 'sources' && <Sources />}
    </div>
  );
}

function Models({ selected }: { selected: string | null }) {
  const repro = useRepro();
  const m = ORDERED.find(x => x.id === selected) ?? ORDERED[0];
  const v = VALIDATION[m.id], run = lastRun(m.id), r = repro(m.id);
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Panel title={tx('Models')} bodyClass="p-0">
        <DataTable caption={tx('Models')} rows={ORDERED} rowKey={x => x.id} onRowClick={x => setQuery({ m: x.id })} selected={x => x.id === m.id}
          columns={[
            { key: 'n', label: tx('Model'), render: x => <button className="text-left hover:underline" onClick={() => setQuery({ m: x.id })} aria-pressed={x.id === m.id}>{tn(x.name)}{REQUIRED.includes(x.id) ? '' : <span className="ml-1 text-[10px] text-muted">{tx('(method)')}</span>}</button>, className: 'whitespace-normal min-w-[160px]' },
            { key: 'c', label: tx('Championship'), render: x => (x.championship === 'shared' ? tx('F1 and WEC') : x.championship.toUpperCase()) },
            { key: 'v', label: tx('Version'), render: x => x.version, mono: true },
            { key: 's', label: tx('Status'), render: x => <StatusBadge status={VALIDATION[x.id].status} /> },
            { key: 't', label: tx('Last test run'), render: x => { const lr = lastRun(x.id)?.models[x.id]; return lr ? `${lr.passed}/${lr.passed + lr.failed}` : '—'; }, mono: true, align: 'right' },
          ]} />
      </Panel>
      <Panel title={tx('{0} · v{1}', { 0: tx(m.name), 1: m.version })}>
        <div className="space-y-3 text-[12px]">
          <p><StatusBadge status={v.status} /> <span className="text-muted">{tx(VALIDATION_CRITERIA[v.status])}</span></p>
          <p>{tn(v.reason)}</p>
          <dl className="grid gap-x-3 gap-y-1.5 sm:grid-cols-[150px_minmax(0,1fr)]">
            <dt className="label">{tx('Intended use')}</dt><dd>{tn(v.intendedUse)}</dd>
            <dt className="label">{tx('Outputs')}</dt><dd><ul className="list-disc pl-4">{v.outputs.map(o => <li key={o}>{tn(o)}</li>)}</ul></dd>
            <dt className="label">{tx('Calibration data')}</dt><dd>{tn(v.calibration)}</dd>
            <dt className="label">{tx('Independent validation data')}</dt><dd>{tn(v.validationData)}</dd>
            <dt className="label">{tx('Methodology')}</dt><dd>{tn(v.methodology)}</dd>
            <dt className="label">{tx('Independent reference')}</dt><dd>{tn(v.reference)}</dd>
            {v.components && <><dt className="label">{tx('Outputs validated separately')}</dt><dd>{v.components.map(c => <div key={c.name} className="mb-1"><StatusBadge status={c.status} /> <span className="font-medium">{tn(c.name)}</span> <span className="text-muted">— {tn(c.note)}</span></div>)}</dd></>}
            <dt className="label">{tx('Real-data records')}</dt><dd>{RECORDS.filter(r => r.model === m.id).map(r => <div key={r.id}><StatusBadge status={r.result} /> <a className="text-cyan underline" href={href('/validation/models', { tab: 'real', r: r.id })}>{tn(r.component)}</a> <span className="num text-muted">{r.date.slice(0, 10)}</span><div className="text-muted">{recordSummary(r)}</div></div>)}{!RECORDS.some(r => r.model === m.id) && tx('None recorded.')}</dd>
            <dt className="label">{tx('Required inputs')}</dt><dd><ul className="list-disc pl-4">{m.dataRequirements.map(d => <li key={d}>{tn(d)}</li>)}</ul></dd>
            <dt className="label">{tx('Test coverage')}</dt><dd>{v.tests.map(f => <span key={f} className="num mr-2 inline-block">{f}</span>)}
              <div className="text-muted">{run ? tx('Last recorded run {0} (commit {1}): {2} passed, {3} failed, {4} skipped; model version {5}.', { 0: date(run.date, true), 1: run.commit, 2: run.models[m.id].passed, 3: run.models[m.id].failed, 4: run.models[m.id].skipped, 5: run.models[m.id].version }) : tx('No recorded run yet.')}</div>
              {run && run.models[m.id].version !== m.version && <div className="text-orange">{tx('The last recorded run tested version {0}; version {1} has no recorded run.', { 0: run.models[m.id].version, 1: m.version })}</div>}
              {run?.models[m.id].failedChecks.map(f => <div key={f} className="text-red">{tn(f)}</div>)}</dd>
            <dt className="label">{tx('Dataset coverage')}</dt><dd>{v.realData.length ? <ul className="list-disc pl-4">{v.realData.map(d => <li key={d}>{tn(d)}</li>)}</ul> : tx('Synthetic test data only.')}</dd>
            <dt className="label">{tx('Last review')}</dt><dd className="num">{v.date}</dd>
            <dt className="label">{tx('Known limitations')}</dt><dd><ul className="list-disc pl-4">{m.limitations.map(l => <li key={l}>{tn(l)}</li>)}</ul></dd>
            <dt className="label">{tx('Formula documentation')}</dt><dd><a className="text-cyan underline" href={href('/documentation/models', { m: m.id })}>{tx('Model Documentation: {0}', { 0: tx(m.name) })}</a></dd>
            <dt className="label">{tx('Reproducibility here')}</dt><dd>{r.n ? <>{tx('{0} stored report(s) use this model:', { 0: r.n })} {[...r.classes].map(([k, n]) => <span key={k} className="mr-2 inline-flex items-center gap-1"><StatusBadge status={k} /> {n}</span>)} <span className="text-muted">{tx('· last reproduction IDENTICAL for {0}', { 0: r.identical })}</span></> : tx('No stored report uses this model in this browser.')}</dd>
            <dt className="label">{tx('Changes since previous run')}</dt><dd>{changesSince(RUNS, m.id).map(c => <div key={c}>{tn(c)}</div>)}{!RUNS.length && tx('No recorded run yet.')}</dd>
          </dl>
        </div>
      </Panel>
    </div>
  );
}

function Real({ selected }: { selected: string | null }) {
  const rows = [...RECORDS].reverse();
  const r = rows.find(x => x.id === selected) ?? rows[0];
  return (
    <div className="space-y-3">
      <Panel title={tx('Real-data validation records')} bodyClass="p-0">
        <DataTable caption={tx('Real-data validation records')} rows={rows} rowKey={x => x.id} onRowClick={x => setQuery({ r: x.id })} selected={x => x.id === r?.id} empty={tx('No real-data validation recorded yet (npm run validation:real).')}
          columns={[
            { key: 'd', label: tx('Date'), render: x => date(x.date, true), mono: true },
            { key: 'm', label: tx('Model'), render: x => <button className="text-left hover:underline" onClick={() => setQuery({ r: x.id })}>{tx(MODELS.find(mm => mm.id === x.model)?.name ?? x.model)} <span className="num text-muted">v{x.modelVersion}</span></button>, className: 'whitespace-normal min-w-[140px]' },
            { key: 'c', label: tx('Output checked'), render: x => <span className="whitespace-normal">{tn(x.component)}</span>, className: 'min-w-[160px]' },
            { key: 'r', label: tx('Result'), render: x => <StatusBadge status={x.result} /> },
            { key: 's', label: tx('Error metrics'), render: x => <span className="whitespace-normal">{recordSummary(x)}</span>, className: 'min-w-[220px]' },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Each record compares a model with an independent reference on real data, under a pass rule fixed before the run. Records are appended by scripts/validate-real.ts and never rewritten; the raw data stays in the local cache, identified by its SHA-256.')}</p>
        {rows.some(isOpenWecRecord) && <p className="px-3 pb-2 text-[11px] text-muted">{tx('Records made from OpenWEC data:')} {OPENWEC_ATTRIBUTION}</p>}
      </Panel>
      {r && (
        <Panel title={`${tx(r.component)} · ${r.result}`}>
          <dl className="grid gap-x-3 gap-y-1.5 text-[12px] sm:grid-cols-[150px_minmax(0,1fr)]">
            {([['Question', r.question], ['Independent reference', r.reference], ['Method', r.method], ['Pass rule (fixed before the run)', r.rule], ['Justification', r.justification], ...(r.scope ? [['Scope', r.scope]] as const : [])] as const).map(([k, val]) => <div key={k} className="contents"><dt className="label">{tx(k)}</dt><dd>{tn(val)}</dd></div>)}
            <dt className="label">{tx('Result')}</dt><dd><StatusBadge status={r.result} /> {recordSummary(r)}</dd>
            {r.limitations && r.dataset && r.metrics ? <>
              <dt className="label">{tx('Limitations')}</dt><dd><ul className="list-disc pl-4">{r.limitations.map(l => <li key={l}>{tn(l)}</li>)}</ul></dd>
              <dt className="label">{tx('Dataset')}</dt><dd>{tn(r.dataset.description)}<div className="text-muted">{r.dataset.sessions.map(s => s.label).join(' · ')}</div><div className="num break-all text-[11px] text-muted">{tx('{0} responses · SHA-256 {1}', { 0: r.dataset.responses, 1: r.dataset.sha256 })}</div></dd>
              <dt className="label">{tx('Reproduce')}</dt><dd className="num">{r.command}{r.commit && ` · ${tx('commit {0}', { 0: r.commit })}`} · APEX {r.appVersion}</dd>
              <dt className="label">{tx('All metrics')}</dt><dd><details><summary className="cursor-pointer text-cyan">{tx('Show')}</summary><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all text-[10px]">{JSON.stringify(r.metrics, null, 1)}</pre></details></dd>
              {isOpenWecRecord(r) && <><dt className="label">{tx('Source')}</dt><dd>{OPENWEC_ATTRIBUTION}</dd></>}
            </> : <>
              <dt className="label">{tx('Dataset, scope and metrics')}</dt><dd>{tx(WITHHELD)}</dd>
              <dt className="label">{tx('Reproduce')}</dt><dd className="num">{r.command} · APEX {r.appVersion}</dd>
            </>}
          </dl>
        </Panel>
      )}
    </div>
  );
}

function History({ selected }: { selected: string | null }) {
  const id = MODELS.some(m => m.id === selected) ? selected! : ORDERED[0].id;
  const rows = [...RUNS].reverse();
  return (
    <div className="space-y-3">
      <Panel title={tx('Recorded validation runs')} bodyClass="p-0">
        <DataTable caption={tx('Recorded validation runs')} rows={rows} rowKey={r => r.id} empty={tx('No validation run recorded yet (npm run validation:record).')}
          columns={[
            { key: 'd', label: tx('Test date'), render: r => date(r.date, true), mono: true },
            { key: 'k', label: tx('Kind'), render: r => tx(r.kind) },
            { key: 'c', label: tx('Commit · APEX'), render: r => `${r.commit} · ${r.appVersion}`, mono: true },
            { key: 'e', label: tx('Test configuration'), render: r => <span className="whitespace-normal">{r.environment}</span>, className: 'min-w-[140px]' },
            { key: 's', label: tx('Dataset version'), render: r => <span className="whitespace-normal text-muted">{tn(r.dataset)}</span>, className: 'min-w-[180px]' },
            { key: 't', label: tx('Result'), render: r => tx('{0} passed · {1} failed · {2} skipped', { 0: r.totals.passed, 1: r.totals.failed, 2: r.totals.skipped }) },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Runs are appended by scripts/record-validation.ts and never rewritten. Implementation tests check that code computes the documented formulas on synthetic data; they are not real-data validation.')}</p>
      </Panel>
      <Panel title={tx('Per model')} actions={<select aria-label={tx('Model')} className="h-7 border border-line bg-panel-2 px-1 text-[12px]" value={id} onChange={e => setQuery({ m: e.target.value })}>{ORDERED.map(m => <option key={m.id} value={m.id}>{tx(m.name)}</option>)}</select>} bodyClass="p-0">
        <DataTable caption={tx('Per model')} rows={rows.filter(r => r.models[id])} rowKey={r => r.id} empty={tx('No recorded run for this model.')}
          columns={[
            { key: 'd', label: tx('Test date'), render: r => date(r.date, true), mono: true },
            { key: 'v', label: tx('Model version'), render: r => r.models[id].version, mono: true },
            { key: 'p', label: tx('Passed'), render: r => r.models[id].passed, mono: true, align: 'right' },
            { key: 'f', label: tx('Failed'), render: r => r.models[id].failed, mono: true, align: 'right' },
            { key: 'x', label: tx('Failed checks'), render: r => <span className="whitespace-normal">{r.models[id].failedChecks.join('; ') || '—'}</span>, className: 'min-w-[200px]' },
          ]} />
      </Panel>
    </div>
  );
}

function Coverage() {
  const { metas } = useDatasets();
  const snap = useAsync(async () => {
    const idx = await wec.index();
    return Promise.all(idx.seasons.map(async s => { const d = await wec.season(s.season); return { season: s.season, rounds: d.rounds.length, classified: d.rounds.filter(r => r.results?.length).length, entries: d.entries.length, built: d.generatedAt }; }));
  }, []);
  const statusOf = (m: (typeof metas)[number]) => datasetStatus(m.kind, m.validation?.status ?? null, m.validation?.issues.filter(i => i.severity === 'warning').length ?? 0);
  const unverified = metas.filter(m => statusOf(m) !== 'VERIFIED');
  const missing = CHANNELS.filter(c => c.f1 === 'DATA NOT AVAILABLE' || c.wec === 'DATA NOT AVAILABLE');
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-muted">{tx('What the sources offer and what is stored in this browser. A few stored datasets are a sample, not complete coverage of a season or championship.')}</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title={tx('Formula 1')}>
          <ul className="list-disc space-y-0.5 pl-5 text-[12px]">
            <li>{tx('Sessions, laps, car data, positions, stints, pit stops, race control, weather: OpenF1, 2023 onwards (every weekend session).')}</li>
            <li>{tx('Results and qualifying 1950 onwards, lap times 1996 onwards, pit stops 2012 onwards: Jolpica.')}</li>
            <li>{tx('Corner positions and pit-loss estimates: MultiViewer, per circuit layout.')}</li>
          </ul>
        </Panel>
        <Panel title={tx('WEC')}>
          <Async state={snap} label={tx('Reading the bundled WEC snapshot…')}>
            {rows => <DataTable caption={tx('Bundled WEC snapshot')} rows={rows} rowKey={r => r.season}
              columns={[{ key: 's', label: tx('Season'), render: r => r.season, mono: true }, { key: 'r', label: tx('Rounds'), render: r => r.rounds, mono: true, align: 'right' }, { key: 'c', label: tx('Classified'), render: r => r.classified, mono: true, align: 'right' }, { key: 'e', label: tx('Entries'), render: r => r.entries, mono: true, align: 'right' }, { key: 'b', label: tx('Built'), render: r => date(r.built), mono: true }]} />}
          </Async>
          <p className="mt-2 text-[12px]">{tx('Lap timing, stints and pit stops: only from timing files you import ({0} stored here).', { 0: metas.filter(m => m.kind === 'imported-file').length })}</p>
        </Panel>
      </div>
      <Panel title={tx('Datasets stored in this browser ({0})', { 0: metas.length })} bodyClass="p-0">
        <DataTable caption={tx('Datasets stored in this browser')} rows={metas} rowKey={m => m.id} empty={tx('None stored. Reports snapshot the data they use; imported files are stored when imported.')}
          columns={[
            { key: 'c', label: tx('Championship'), render: m => m.championship.toUpperCase() },
            { key: 's', label: tx('Season'), render: m => m.season ?? '—', mono: true },
            { key: 'e', label: tx('Event'), render: m => <span className="whitespace-normal">{tn(m.event ?? '—')}</span>, className: 'min-w-[140px]' },
            { key: 'x', label: tx('Session'), render: m => tn(m.session ?? '—') },
            { key: 'k', label: tx('Kind'), render: m => tn(m.kind) },
            { key: 'n', label: tx('Records'), render: m => m.records, mono: true, align: 'right' },
            { key: 'p', label: tx('Status'), render: m => <StatusBadge status={statusOf(m)} /> },
          ]} />
        <p className="px-3 py-2 text-[12px]">{tx('Not verified by an independent source: {0} of {1}.', { 0: unverified.length, 1: metas.length })}</p>
      </Panel>
      <Panel title={tx('Telemetry and timing channels')} bodyClass="p-0">
        <DataTable caption={tx('Telemetry and timing channels')} rows={CHANNELS} rowKey={c => c.channel}
          columns={[
            { key: 'c', label: tx('Channel'), render: c => tx(c.channel), className: 'whitespace-normal min-w-[140px]' },
            { key: 'f', label: tx('F1'), render: c => <StatusBadge status={c.f1} /> },
            { key: 'w', label: tx('WEC'), render: c => <StatusBadge status={c.wec} /> },
            { key: 'n', label: tx('Note'), render: c => <span className="whitespace-normal text-muted">{tx(c.note)}</span>, className: 'min-w-[220px]' },
          ]} />
      </Panel>
      <Panel title={tx('Missing data categories')}>
        <ul className="list-disc space-y-0.5 pl-5 text-[12px]">
          {missing.map(c => <li key={c.channel}>{tx(c.channel)}: {[c.f1 === 'DATA NOT AVAILABLE' && 'F1', c.wec === 'DATA NOT AVAILABLE' && 'WEC'].filter(Boolean).join(', ')}</li>)}
          <li>{tx('WEC lap timing without an imported file; F1 car data before 2023.')}</li>
        </ul>
        <p className="mt-2 text-[11px] text-muted">{tx('No module estimates these: suspension, vehicle-dynamics and tyre-temperature analyses do not exist in APEX because no reliable public input exists.')}</p>
      </Panel>
      <Panel title={tx('Suspension and vehicle dynamics: required data')} bodyClass="p-0">
        <DataTable caption={tx('Suspension and vehicle dynamics: required data')} rows={VEHICLE_DYNAMICS_INPUTS} rowKey={c => c.channel}
          columns={[
            { key: 'c', label: tx('Channel'), render: c => tx(c.channel), className: 'whitespace-normal min-w-[160px]' },
            { key: 'u', label: tx('Unit'), render: c => c.unit, mono: true },
            { key: 'h', label: tx('Minimum sampling'), render: c => (c.minHz ? `${c.minHz} Hz` : '—'), mono: true },
            { key: 'w', label: tx('Why'), render: c => <span className="whitespace-normal text-muted">{tx(c.why)}</span>, className: 'min-w-[200px]' },
            { key: 's', label: tx('F1 / WEC public data'), render: () => <StatusBadge status="DATA NOT AVAILABLE" /> },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Expected format: one time-stamped table per session on a single clock (milliseconds), one column per channel with its unit in the header, and the car’s setup sheet. Suspension travel, damper velocity, ride height and aerodynamic load are never derived from speed, position or other unsupported assumptions.')}</p>
      </Panel>
    </div>
  );
}

function Sources() {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {SOURCE_REGISTRY.map(s => (
        <Panel key={s.id} title={`${tx(s.name)} · ${s.championship.toUpperCase()}`}>
          <dl className="grid gap-x-3 gap-y-1 text-[12px] sm:grid-cols-[120px_minmax(0,1fr)]">
            {([['Data categories', s.categories.join(', ')], ['Seasons', s.seasons], ['Events', s.events], ['Access method', s.access], ['Authentication', s.auth], ['Format', s.format], ['Retrieval', s.retrieval], ['Licence and terms', s.licence]] as const).map(([k, val]) => <div key={k} className="contents"><dt className="label">{tx(k)}</dt><dd>{tn(val)}</dd></div>)}
            <dt className="label">{tx('Limitations')}</dt><dd><ul className="list-disc pl-4">{s.limitations.map(l => <li key={l}>{tn(l)}</li>)}</ul></dd>
          </dl>
        </Panel>
      ))}
    </div>
  );
}
