import { useMemo } from 'react';
import { usePalette } from '../../app/theme.ts';
import { setQuery, useRoute } from '../../app/router.ts';
import { ReportButton } from '../../components/ReportButton.tsx';
import { ChampionshipSwitch, F1SessionPicker, ToolLayout, useParams, WecUnavailable } from '../../components/ToolKit.tsx';
import { Async, btn, DataTable, PageHeader, Panel, Select, SourceNote, Tag, Unavailable } from '../../components/ui.tsx';
import { ConfigBar, Limitations, ModelInfoButton, StatusBadge, WorkflowStatus } from '../../components/Engineering.tsx';
import { DataChecks, ManualSections, NotAvailable, SLOT_COLOURS, SlotPicker, ThresholdEditor, useSlots } from '../../components/EngineeringKit.tsx';
import { sessionBasics } from '../../data/f1/f1.ts';
import { useReports } from '../../data/reports.ts';
import { createReport, slotInputs } from '../../data/reproduce.ts';
import { cornerConfig, cornerParams, type CornerConfig } from '../../analysis/corners.ts';
import { compatibility, cornerSourceCheck, parseManual, slotContexts, slotFacts, slotInfo, slotName, slotSections, slotsParam, telemetryChecks, type Check, type SlotInputs } from '../../analysis/engineering.ts';
import { asPercent, CATEGORIES, compatibility as indexCompat, computeIndex, indexStatus, INDEXES, METRIC_RANGES, METRICS, metricDef, metricsFor, MIN_COVERAGE, parseWeights, weightsParam, type CompatStatus, type IndexId, type IndexResult, type MetricId, type MetricValue } from '../../analysis/perfIndex.ts';
import { model } from '../../analysis/models.ts';
import { date } from '../../lib/format.ts';
import { distUnit, distVal, speedUnit, speedVal } from '../../lib/units.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

const IDS = Object.keys(INDEXES) as IndexId[];

export default function PerfIndex() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Performance Index')} subtitle={tx('Separate, weighted indexes of measurable performance against a chosen baseline. Every number below shows how it was obtained.')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'validated', 'reviewed', 'compared']} />
      {p.c === 'wec' ? (
        <ToolLayout left={<ChampionshipSwitch />} center={<Panel title={tx('Performance index')}><NotAvailable reason="WEC publishes no car telemetry; only timing-based metrics would be possible and they are covered by WEC timing analysis." /><WecUnavailable what={tx('car telemetry')} /></Panel>} />
      ) : p.s ? <F1Index session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Performance index')}><Unavailable>{tx('Select a season and session.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

function F1Index({ session }: { session: number }) {
  const { query } = useRoute();
  const basics = useAsync(sig => sessionBasics(session, sig), [session]);
  const slots = useSlots(session);
  const cfg = cornerConfig(k => query.get(k));
  const man = query.get('man') ?? '';
  const key = slotsParam(slots);
  const base = Math.min(Math.max(0, Number(query.get('base')) || 0), Math.max(0, slots.length - 1));
  const weights = Object.fromEntries(IDS.map(id => [id, parseWeights(id, query.get(`w.${id}`))])) as Record<IndexId, Partial<Record<MetricId, number>>>;
  const data = useAsync(() => (slots.length >= 2 ? slotInputs(slots) : Promise.resolve(null)), [key]);
  const effective: Record<string, string> = { season: basics.data ? String(basics.data.session.year) : '', slots: key, base: String(base), man, ...cornerParams(cfg), ...Object.fromEntries(IDS.map(id => [`w.${id}`, weightsParam(id, weights[id])])) };
  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <SlotPicker slots={slots} circuitKey={basics.data?.session.circuit_key ?? null} />
      {data.data && <Select label={tx('Baseline')} value={base} options={data.data.slots.map((s, k) => ({ value: k, label: slotName(s) }))} onChange={v => setQuery({ base: v || null })} />}
      <ManualSections />
      <ThresholdEditor />
      <ConfigBar type="performance-index" params={effective} />
    </>
  );
  if (slots.length < 2) return <ToolLayout left={left} center={<Panel title={tx('Performance index')}><Unavailable>{basics.loading || !slots.length ? tx('Choosing the two fastest drivers of the session…') : tx('Add a second entity to compare.')}</Unavailable></Panel>} />;
  return (
    <Async state={data} label={tx('Loading car data for every driver (about 5 OpenF1 requests per driver)…')}>
      {inp => (inp ? <Workspace inp={inp} cfg={cfg} man={man} base={base} weights={weights} left={left} effective={effective} /> : <ToolLayout left={left} center={null} />)}
    </Async>
  );
}

function Workspace({ inp, cfg, man, base, weights, left, effective }: { inp: SlotInputs; cfg: CornerConfig; man: string; base: number; weights: Record<IndexId, Partial<Record<MetricId, number>>>; left: React.ReactNode; effective: Record<string, string> }) {
  const cfgKey = JSON.stringify(cfg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const values = useMemo(() => metricsFor(slotFacts(inp, cfg, parseManual(man))), [inp, man, cfgKey]);
  const info = slotInfo(inp), names = info.map(e => e.name);
  const compat = compatibility(inp);
  const ctx = slotContexts(inp);
  const results: Result[] = IDS.map(id => { const c = indexCompat(id, ctx), r = computeIndex(values, base, weights[id]); return { id, c, r, st: indexStatus(c, r) }; });
  const { traces } = slotSections(inp, cfg, parseManual(man));
  const checks: Check[] = [
    ...telemetryChecks(inp.slots.map((s, k) => ({ name: names[k], samples: s.samples, lap: s.lap, session: s.session, trace: traces[k] }))),
    ...compat.blocking.map(x => ({ check: 'Session compatibility', status: 'fail' as const, detail: x })),
    ...compat.warnings.map(x => ({ check: 'Session compatibility', status: 'warn' as const, detail: x })),
    ...cornerSourceCheck(inp, slotSections(inp, cfg, parseManual(man)).sections),
  ];
  const center = (
    <>
      <Panel title={tx('Indexes')} actions={<Tag kind="derived" />} bodyClass="p-0">
        <DataTable caption={tx('Indexes')} rows={results} rowKey={x => x.id}
          columns={[
            { key: 'n', label: tx('Index'), render: x => <a className="hover:underline" href={`#idx-${x.id}`}>{tx(INDEXES[x.id].name)}</a> },
            ...names.map((n, k) => ({ key: `e${k}`, label: `${n}${k === base ? ` (${tx('baseline')})` : ''}`, render: (x: typeof results[number]) => cell(x, k), mono: true, align: 'right' as const })),
            { key: 'cov', label: tx('Coverage'), render: x => (x.r.status === 'invalid-weights' ? '—' : `${Math.round(x.r.coverage * 100)} %`), mono: true, align: 'right' },
            { key: 'rel', label: tx('Status'), render: x => <StatusBadge status={x.st === 'invalid-weights' ? 'fail' : x.st} /> },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Index = weighted geometric mean of performance ratios Rᵢ (baseline ÷ value when lower is better, value ÷ baseline when higher is better) over components valid for every entity. 1.000× is the baseline; the percent shown is (R − 1) × 100 and cannot fall below −100 %. Below {0} % weight coverage: INSUFFICIENT DATA. Unrelated categories are never merged into one overall score.', { 0: MIN_COVERAGE * 100 })}</p>
      </Panel>
      {results.map(x => <IndexCard key={x.id} x={x} names={names} values={values} base={base} weights={weights[x.id]} />)}
      <Definitions names={names} values={values} />
      <History names={names} />
    </>
  );
  const right = (
    <>
      <DataChecks checks={checks} params={effective} />
      <Panel title={tx('Sources')}><p className="text-[12px] text-muted">{inp.slots.map(s => `${slotName(s)}: ${s.event} ${s.year} ${s.sessionType} · ${s.driver?.team_name ?? '—'}`).join(' · ')}</p><SourceNote source="openf1" detail={tx('car_data, laps, race_control, stints, weather, location')} /></Panel>
      <Limitations ids={['performance-index']} />
      <ModelInfoButton id="performance-index" />
      <ReportButton disabled={compat.blocking.length > 0} create={() => createReport({
        analysis: 'performance-index', params: effective, inputs: inp, assumptions: model('performance-index')!.assumptions, warnings: [...checks.filter(c => c.status !== 'pass').map(c => `${c.check}: ${c.detail}`), ...results.flatMap(x => x.c.reasons.map(rr => `${INDEXES[x.id].name}: ${rr.text}`))],
        snapshot: { name: `Performance index · ${names.join(', ')}`, championship: 'f1', source: 'OpenF1 laps + car_data + race_control + stints + weather + location', season: inp.slots[0].year, event: inp.slots[0].event, session: inp.slots[0].sessionType, endpoints: ['laps', 'car_data', 'race_control', 'stints', 'weather', 'location'], fields: ['slots'], records: inp.slots.reduce((a, s) => a + s.samples.length + (s.run?.samples.length ?? 0), 0) },
        presentation: canonicalReport(() => reportOf(inp, names, values, base, weights, results)),
      })} />
    </>
  );
  return <ToolLayout left={left} center={center} right={right} />;
}

type Result = { id: IndexId; c: { status: CompatStatus; reasons: { level: 'block' | 'warn'; text: string }[] }; r: IndexResult; st: ReturnType<typeof indexStatus> };
const pct = (r: number) => { const v = asPercent(r); return `${v > 0 ? '+' : ''}${v.toFixed(2)} %`; };

function cell(x: Result, k: number) {
  if (x.st === 'NOT COMPARABLE') return <StatusBadge status="NOT COMPARABLE" />;
  if (x.r.status === 'invalid-weights') return <span className="text-orange">{tx('weights ≠ 100 %')}</span>;
  if (x.r.status === 'insufficient') return <StatusBadge status="INSUFFICIENT DATA" />;
  const v = x.r.scores[k].ratio;
  return <span className={v > 1 ? 'text-lime' : v < 1 ? 'text-red' : ''}>{v.toFixed(3)}× <span className="text-[10px]">({pct(v)})</span></span>;
}

const showValue = (v: MetricValue, id: MetricId) => {
  if (v.value === null) return null;
  const u = metricDef(id).unit;
  return u === 'km/h' ? `${speedVal(v.value)!.toFixed(1)} ${speedUnit()}` : u === 'm' ? `${distVal(v.value)!.toFixed(1)} ${distUnit()}` : u === 'ratio' ? v.value.toFixed(4) : `${v.value.toFixed(3)} ${u}`;
};

function IndexCard({ x, names, values, base, weights }: { x: Result; names: string[]; values: Record<MetricId, MetricValue>[]; base: number; weights: Partial<Record<MetricId, number>> }) {
  const C = usePalette();
  const { id, r, c: compat } = x;
  const comps = Object.keys(INDEXES[id].components) as MetricId[];
  const total = comps.reduce((a, c) => a + (weights[c] ?? 0), 0);
  const setW = (c: MetricId, w: number) => setQuery({ [`w.${id}`]: weightsParam(id, { ...weights, [c]: w }) });
  return (
    <section id={`idx-${id}`}>
      <Panel title={tx(INDEXES[id].name)} actions={<><button className={btn} onClick={() => setQuery({ [`w.${id}`]: null })}>{tx('Default weights')}</button><Tag kind="derived" /></>} bodyClass="p-0">
        <p className="px-3 pt-2 text-[12px] text-muted">{tx(INDEXES[id].note)}</p>
        <div className="flex flex-wrap items-center gap-2 px-3 pt-1 text-[12px]"><StatusBadge status={x.st === 'invalid-weights' ? 'fail' : x.st} /><span className="num text-muted">{tx('Index = exp(Σ wᵢ·ln Rᵢ / Σ wᵢ) · baseline: {0} · coverage {1}', { 0: names[base], 1: r.status === 'invalid-weights' ? '—' : `${Math.round(r.coverage * 100)} %` })}</span></div>
        {r.status !== 'invalid-weights' && <p className="px-3 pt-1 text-[11px] text-muted">{tx('Included')}: {r.common.map(c => tx(metricDef(c).name)).join(', ') || '—'} · {tx('Excluded')}: {r.excluded.map(e => tx(metricDef(e.id).name)).join(', ') || tx('none')}</p>}
        {compat.reasons.length > 0 && <ul className="px-3 pt-1 text-[12px]">{compat.reasons.map(rr => <li key={rr.text} className="flex gap-2"><StatusBadge status={rr.level === 'block' ? 'NOT COMPARABLE' : 'warn'} /><span>{tn(rr.text)}</span></li>)}</ul>}
        <table className="mt-2 w-full text-[12px]">
          <caption className="sr-only">{tx('Components of {0}', { 0: tx(INDEXES[id].name) })}</caption>
          <thead><tr className="border-b border-line"><th className="label px-3 py-1 text-left">{tx('Component')}</th><th className="label px-2 text-right">{tx('Weight %')}</th>{names.map((n, k) => <th key={k} className="label px-2 text-right" style={{ color: C.map(SLOT_COLOURS[k]) }}>{n}</th>)}</tr></thead>
          <tbody>
            {comps.map(c => {
              const used = r.status === 'ok' && r.common.includes(c), ex = r.status !== 'invalid-weights' ? r.excluded.find(x => x.id === c) : undefined;
              return (
                <tr key={c} className="border-b border-line/50">
                  <th scope="row" className="px-3 py-1 text-left font-normal">{tx(metricDef(c).name)} <span className="text-muted">({tx(metricDef(c).better === 'lower' ? 'lower is better' : 'higher is better')})</span><span className="num block text-[10px] text-muted">{tx('valid range {0}', { 0: `${METRIC_RANGES[c][0]}–${METRIC_RANGES[c][1]} ${metricDef(c).unit}` })} · R = {metricDef(c).better === 'lower' ? tx('baseline ÷ value') : tx('value ÷ baseline')}</span>{ex && <span className="block text-[11px] text-orange">{tx('excluded for every entity: {0}', { 0: tx(ex.reason) })}</span>}</th>
                  <td className="px-2 text-right"><input type="number" min={0} max={100} value={weights[c] ?? 0} aria-label={tx('Weight of {0}', { 0: tx(metricDef(c).name) })} onChange={e => setW(c, Number(e.target.value) || 0)} className="num h-7 w-16 border border-line bg-panel-2 px-1.5 text-right" /></td>
                  {names.map((_, k) => {
                    const v = values[k][c], s = used && r.status === 'ok' ? r.scores[k].components[c] : undefined;
                    return <td key={k} className="num px-2 text-right">{showValue(v, c) ?? <span className="text-muted">{tx('n/a')}</span>}{s !== undefined && <span className={`block text-[10px] ${s > 1 ? 'text-lime' : s < 1 ? 'text-red' : 'text-muted'}`}>{k === base ? tx('baseline') : `${s.toFixed(3)}× (${pct(s)})`}</span>}</td>;
                  })}
                </tr>
              );
            })}
            <tr><th scope="row" className="px-3 py-1 text-left font-normal">{tx('Total weight')}</th><td className={`num px-2 text-right ${Math.abs(total - 100) > 1e-6 ? 'text-orange' : ''}`}>{total} %</td><td colSpan={names.length} className="px-2 text-[11px] text-muted">{Math.abs(total - 100) > 1e-6 ? tx('Weights must total 100 %; no index is computed until they do.') : r.status === 'ok' ? tx('Used: {0} of the weight; excluded components are rescaled away, never counted as zero.', { 0: `${Math.round(r.coverage * 100)} %` }) : r.status === 'insufficient' ? tx('INSUFFICIENT DATA: the available components carry {0} of the weight (minimum {1} %).', { 0: `${Math.round(r.coverage * 100)} %`, 1: MIN_COVERAGE * 100 }) : ''}</td></tr>
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

function Definitions({ names, values }: { names: string[]; values: Record<MetricId, MetricValue>[] }) {
  return (
    <Panel title={tx('Metric definitions and data coverage')} bodyClass="p-0">
      {CATEGORIES.map(cat => {
        const ms = METRICS.filter(m => m.category === cat);
        const enabled = ms.some(m => values.every(v => v[m.id].value !== null));
        return (
          <div key={cat} className="border-b border-line/60">
            <div className="flex items-center gap-2 px-3 pt-2"><span className="label">{tx(cat)}</span>{!enabled && <StatusBadge status="DATA NOT AVAILABLE" />}</div>
            <DataTable caption={tx(cat)} rows={ms} rowKey={m => m.id}
              columns={[
                { key: 'n', label: tx('Metric'), render: m => <span>{tx(m.name)} <Tag kind={m.kind} /></span>, className: 'whitespace-normal min-w-[160px]' },
                { key: 'f', label: tx('Formula'), render: m => tx(m.formula), className: 'whitespace-normal min-w-[220px] text-muted' },
                { key: 'i', label: tx('Input data'), render: m => tx(m.inputs), className: 'whitespace-normal min-w-[140px] text-muted' },
                { key: 'u', label: tx('Unit'), render: m => (m.unit === 'km/h' ? speedUnit() : m.unit === 'm' ? distUnit() : m.unit), mono: true },
                ...names.map((n, k) => ({ key: `e${k}`, label: n, render: (m: typeof ms[number]) => { const v = values[k][m.id]; return v.value === null ? <span className="text-[11px] text-orange">{tx(v.missing ?? 'missing')}</span> : <span>{showValue(v, m.id)} <span className="text-[10px] text-muted">n={v.n}</span></span>; }, className: 'whitespace-normal min-w-[120px] num' })),
              ]} />
          </div>
        );
      })}
      <p className="px-3 py-2 text-[11px] text-muted">{tx('n = number of observations behind each value. Missing values are listed with the reason and are never treated as zero.')}</p>
    </Panel>
  );
}

/** Earlier saved index reports with values for any of the current entity names. */
function History({ names }: { names: string[] }) {
  const reports = useReports().filter(r => r.analysis === 'performance-index');
  const rows = reports.flatMap(r => Object.entries(r.outputs ?? {}).filter(([k]) => names.some(n => k.endsWith(` · ${n}`)) && IDS.some(id => k.startsWith(INDEXES[id].name))).map(([k, v]) => ({ id: `${r.id}${k}`, r, k, v })));
  return (
    <Panel title={tx('Historical changes')} bodyClass="p-0">
      {!rows.length ? <p className="p-3 text-[12px] text-muted">{tx('No saved Performance Index reports for these drivers yet. Create a report to start a history; values from different sessions are comparable only when conditions match.')}</p> : (
        <DataTable caption={tx('Historical changes')} rows={rows} rowKey={x => x.id}
          columns={[
            { key: 'd', label: tx('Saved'), render: x => date(x.r.createdAt), mono: true },
            { key: 's', label: tx('Session'), render: x => `${x.r.event} ${x.r.season ?? ''} ${x.r.session}` },
            { key: 'k', label: tx('Index · entity'), render: x => x.k },
            { key: 'v', label: tx('Value'), render: x => (typeof x.v.value === 'number' ? `${x.v.value > 0 ? '+' : ''}${x.v.value.toFixed(2)} %` : String(x.v.value)), mono: true, align: 'right' },
          ]} />
      )}
    </Panel>
  );
}

function reportOf(inp: SlotInputs, names: string[], values: Record<MetricId, MetricValue>[], base: number, weights: Record<IndexId, Partial<Record<MetricId, number>>>, results: Result[]) {
  const r0 = inp.slots[0];
  const status = (x: Result, k: number) => (x.st === 'NOT COMPARABLE' ? 'NOT COMPARABLE' : x.r.status === 'ok' ? `${x.r.scores[k].ratio.toFixed(3)}× (${pct(x.r.scores[k].ratio)})` : x.r.status === 'insufficient' ? 'INSUFFICIENT DATA' : 'WEIGHTS DO NOT TOTAL 100 %');
  return {
    type: 'index' as const, title: `Performance index · ${names.join(', ')}`, championship: 'f1' as const,
    season: r0.year, event: r0.event, circuit: String(r0.circuit), session: [...new Set(inp.slots.map(s => `${s.year} ${s.sessionType}`))].join(' / '),
    sources: ['OpenF1 car_data, laps, race_control, stints, weather, location'], link: window.location.hash,
    params: { Baseline: names[base], ...Object.fromEntries(results.map(x => [`${INDEXES[x.id].name} weights`, Object.entries(weights[x.id]).map(([m, w]) => `${metricDef(m as MetricId).name} ${w} %`).join(', ')])) },
    findings: results.flatMap(x => (x.st !== 'NOT COMPARABLE' && x.r.status === 'ok' ? names.map((n, k) => ({ text: `${INDEXES[x.id].name}: ${n} ${status(x, k)} relative to ${names[base]} (coverage ${x.r.status === 'ok' ? Math.round(x.r.coverage * 100) : 0} %, ${x.st}).`, kind: 'derived' as const })) : [{ text: `${INDEXES[x.id].name}: ${status(x, 0)}${x.c.reasons.length ? ` (${x.c.reasons.map(rr => rr.text).join(' ')})` : ''}.`, kind: 'derived' as const }])),
    tables: [
      { title: 'Indexes (performance ratio to baseline)', kind: 'derived' as const, columns: ['Index', ...names, 'Coverage', 'Status', 'Included', 'Excluded'], rows: results.map(x => [INDEXES[x.id].name, ...names.map((_, k) => status(x, k)), x.r.status === 'invalid-weights' ? '—' : `${Math.round(x.r.coverage * 100)} %`, x.st === 'invalid-weights' ? 'WEIGHTS DO NOT TOTAL 100 %' : x.st, x.r.status === 'invalid-weights' ? '—' : x.r.common.join(', '), x.r.status === 'invalid-weights' ? '—' : x.r.excluded.map(e => `${e.id}: ${e.reason}`).join('; ') || 'none']) },
      { title: 'Compatibility', kind: 'note' as const, columns: ['Index', 'Level', 'Reason'], rows: results.flatMap(x => x.c.reasons.map(rr => [INDEXES[x.id].name, rr.level === 'block' ? 'NOT COMPARABLE' : 'warning', rr.text])) },
      { title: 'Metric values', kind: 'derived' as const, columns: ['Category', 'Metric', 'Unit', ...names], rows: METRICS.map(m => [m.category, m.name, m.unit, ...values.map(v => (v[m.id].value === null ? `missing: ${v[m.id].missing}` : `${+v[m.id].value!.toFixed(4)} (n=${v[m.id].n})`))]) },
      { title: 'Metric definitions', kind: 'note' as const, columns: ['Metric', 'Formula', 'Inputs', 'Better', 'Valid range'], rows: METRICS.map(m => [m.name, m.formula, m.inputs, m.better, `${METRIC_RANGES[m.id][0]}–${METRIC_RANGES[m.id][1]} ${m.unit}`]) },
      { title: 'Limitations', kind: 'note' as const, columns: ['Limitation'], rows: model('performance-index')!.limitations.map(x => [x]) },
    ],
    charts: [],
    notes: '',
  };
}
