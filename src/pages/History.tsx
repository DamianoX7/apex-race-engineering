import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { setQuery, useRoute } from '../app/router.ts';
import { usePalette } from '../app/theme.ts';
import { Async, btn, DataTable, PageHeader, Panel, Select, Tabs, Tag, Unavailable } from '../components/ui.tsx';
import { ChartFigure } from '../components/ChartFigure.tsx';
import { Limitations, StatusBadge } from '../components/Engineering.tsx';
import { NotAvailable } from '../components/EngineeringKit.tsx';
import { F1EventFrequency, WecEventFrequency } from '../components/EventFrequency.tsx';
import { jolpica, driverName } from '../data/f1/jolpica.ts';
import { currentYear, OPENF1_FIRST_SEASON } from '../data/f1/f1.ts';
import { finished, openf1 } from '../data/f1/openf1.ts';
import { wec } from '../data/wec/dataset.ts';
import { LAP_ANALYSIS_LIMIT, LAP_TIMES_FROM, loadConditions, loadHistory, loadTyreHistory, OPENF1_FROM, PIT_STOPS_FROM, saveHistorical, type Coverage, type HistoryQuery, type Provenance } from '../data/history.ts';
import { classified, comparability, eraOf, seasonSummary, type RaceRow } from '../analysis/history.ts';
import { useDatasets } from '../data/datasets.ts';
import { datasetStatus } from '../data/provenance.ts';
import { median } from '../lib/stats.ts';
import { lapTime } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

type Tab = 'driver' | 'team' | 'circuit' | 'tyres' | 'events' | 'wec' | 'coverage';
const years = (from: number) => Array.from({ length: currentYear() - from + 1 }, (_, i) => currentYear() - i);
const pct = (v: number | null, d = 2) => (v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)} %`);

const TABS = ([{ value: 'driver', label: 'Driver (F1)' }, { value: 'team', label: 'Team and car (F1)' }, { value: 'circuit', label: 'Circuit (F1)' }, { value: 'tyres', label: 'Long-term tyres (F1)' }, { value: 'events', label: 'Race events' }, { value: 'wec', label: 'WEC classes' }, { value: 'coverage', label: 'Data availability' }] satisfies { value: Tab; label: string }[])
  .filter(t => !SITE || t.value === 'wec' || t.value === 'events');

export default function History() {
  const { query } = useRoute();
  const tab = TABS.find(t => t.value === query.get('tab'))?.value ?? (SITE ? 'wec' : 'driver');
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Historical Analysis')} subtitle={tx('Performance across seasons, events and circuits from the data that actually exists. Missing periods stay empty.')} />
      <Tabs<Tab> label={tx('Historical modules')} value={tab} onChange={v => setQuery({ tab: v })}
        tabs={TABS} />
      {tab === 'driver' && <EntityHistory entity="drivers" />}
      {tab === 'team' && <EntityHistory entity="constructors" />}
      {tab === 'circuit' && <CircuitHistory />}
      {tab === 'tyres' && <TyreHistory />}
      {tab === 'events' && <div className="space-y-3">{!SITE && <F1EventFrequency />}<WecEventFrequency /></div>}
      {tab === 'wec' && <WecHistory />}
      {tab === 'coverage' && <div className="space-y-3"><CoverageDoc /><SavedHistory /></div>}
      <Limitations ids={tab === 'events' ? ['race-event-frequency'] : tab === 'tyres' ? ['tyre-degradation'] : ['historical-performance']} />
    </div>
  );
}

function Grid({ left, children }: { left: React.ReactNode; children: React.ReactNode }) {
  return <div className="grid gap-3 lg:grid-cols-[250px_minmax(0,1fr)]"><aside className="min-w-0 space-y-3 border border-line bg-panel p-3" aria-label={tx('Selection')}>{left}</aside><div className="min-w-0 space-y-3">{children}</div></div>;
}

/* ---------- Driver and team ---------- */

function EntityHistory({ entity }: { entity: 'drivers' | 'constructors' }) {
  const { query } = useRoute();
  const to = Number(query.get('hto')) || currentYear(), from = Math.max(1950, Math.min(to, Number(query.get('hfrom')) || to - 2));
  const list = useAsync(() => (entity === 'drivers' ? jolpica.seasonDrivers(to).then(ds => ds.map(d => ({ value: d.driverId, label: `${driverName(d)}${d.code ? ` (${d.code})` : ''}` }))) : jolpica.seasonConstructors(to).then(cs => cs.map(c => ({ value: c.constructorId, label: c.name })))), [entity, to]);
  const id = query.get('hid') ?? list.data?.[0]?.value ?? null;
  const laps = query.get('hlaps') === '1';
  const seasons = Array.from({ length: to - from + 1 }, (_, i) => from + i).slice(-5);
  const left = (
    <>
      <Select label={tx('To season')} value={to} options={years(1950).map(y => ({ value: y, label: String(y) }))} onChange={v => setQuery({ hto: v, hid: null })} />
      <Select label={tx('From season')} value={from} options={years(1950).filter(y => y <= to && y >= to - 4).map(y => ({ value: y, label: String(y) }))} onChange={v => setQuery({ hfrom: v })} />
      <Select label={entity === 'drivers' ? tx('Driver') : tx('Constructor')} value={id} disabled={list.loading} options={list.data ?? []} onChange={v => setQuery({ hid: v })} />
      <label className="flex items-start gap-2 text-[12px]"><input type="checkbox" checked={laps} onChange={e => setQuery({ hlaps: e.target.checked ? '1' : null })} className="mt-0.5" />
        <span>{tx('Include race-pace analysis from lap times (2–4 extra requests per race, at most {0} races; lap times exist from {1})', { 0: LAP_ANALYSIS_LIMIT, 1: LAP_TIMES_FROM })}</span></label>
      <p className="text-[11px] text-muted">{tx('Up to 5 seasons per query. The {0} list comes from the “to” season.', { 0: entity === 'drivers' ? tx('driver') : tx('constructor') })}</p>
    </>
  );
  return <Grid left={left}>{id ? <HistoryResult entity={entity} id={id} seasons={seasons} laps={laps} /> : <Panel title={tx('History')}><Unavailable>{tx('Choose a season range and an entry.')}</Unavailable></Panel>}</Grid>;
}

function HistoryResult({ entity, id, seasons, laps }: { entity: 'drivers' | 'constructors'; id: string; seasons: number[]; laps: boolean }) {
  const data = useAsync(() => loadHistory({ entity, id, seasons, laps }), [entity, id, seasons.join(), laps]);
  return (
    <Async state={data} label={tx('Loading history from Jolpica (several requests; lap analysis takes longer)…')}>
      {d => !d.rows.length ? <Panel title={tx('History')}><NotAvailable reason="Jolpica has no results for this selection." /></Panel> : (
        <>
          <Comparability warnings={comparability([...new Set(d.rows.map(r => r.season))])} />
          <TrendChart rows={d.rows} team={entity === 'constructors'} />
          <SeasonTable rows={d.rows} />
          <RaceTable rows={d.rows} team={entity === 'constructors'} />
          <CoverageTable coverage={d.coverage} provenance={d.provenance} truncated={d.truncated} query={{ entity, id, seasons, laps }} data={d} label={`${entity === 'drivers' ? 'driver' : 'constructor'} ${id}, ${Math.min(...seasons)}–${Math.max(...seasons)}`} />
        </>
      )}
    </Async>
  );
}

/** One point per race; for a team the best car in each race. */
function perRace(rows: RaceRow[], team: boolean) {
  const by = new Map<string, RaceRow[]>();
  for (const r of rows) by.set(`${r.season}-${r.round}`, [...(by.get(`${r.season}-${r.round}`) ?? []), r]);
  return [...by.values()].map(rs => {
    const best = (f: (r: RaceRow) => number | null) => { const v = rs.map(f).filter((x): x is number => x !== null); return v.length ? Math.min(...v) : null; };
    return { label: `${String(rs[0].season).slice(2)} R${rs[0].round}`, race: rs[0].race, season: rs[0].season, qualiGap: best(r => r.qualiGap), paceDelta: best(r => r.paceDelta), finish: best(r => r.finish), team };
  });
}

function TrendChart({ rows, team }: { rows: RaceRow[]; team: boolean }) {
  const C = usePalette();
  const pts = useMemo(() => perRace(rows, team), [rows, team]);
  return (
    <Panel title={tx('Trends · relative measures comparable across circuits')} actions={<><Tag kind="measured" /><Tag kind="derived" /></>}>
      <ChartFigure title={tx('Trends of relative measures by race')} rows={pts}
        columns={[{ key: 'race', label: 'Race' }, { key: 'season', label: 'Season' }, { key: 'qualiGap', label: 'Qualifying gap to pole', unit: '%', kind: 'derived', format: v => v.toFixed(2) }, { key: 'paceDelta', label: 'Race pace vs winner', unit: '%', kind: 'derived', format: v => v.toFixed(2) }]}>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart title={tx('Trends of relative measures by race')} data={pts} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
          <XAxis dataKey="label" tick={{ fill: C.muted, fontSize: 10 }} stroke={C.grid} interval="preserveStartEnd" />
          <YAxis tick={{ fill: C.muted }} stroke={C.grid} width={44} />
          <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}`, fontSize: 11 }} formatter={v => (v == null ? '—' : `${Number(v).toFixed(2)} %`)} labelFormatter={(_, p) => (p?.[0]?.payload?.race ?? '')} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Line dataKey="qualiGap" name={tx('Qualifying gap to pole %')} stroke={C.cyan} dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />
          <Line dataKey="paceDelta" name={tx('Race pace vs winner %')} stroke={C.orange} dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
      </ChartFigure>
      <p className="text-[11px] text-muted">{tx('Gaps in the lines are races without data, never zeros. Qualifying gap = best Q time / pole time − 1. Race pace = median of approximate clean laps / the winner’s − 1 (lap 1, pit laps and laps over 107 % of the median removed; no Safety Car flags exist in this source).')}{team ? ` ${tx('Team values are the better of the two cars in each race.')}` : ''}</p>
    </Panel>
  );
}

function SeasonTable({ rows }: { rows: RaceRow[] }) {
  const s = seasonSummary(rows);
  return (
    <Panel title={tx('Season summary')} actions={<Tag kind="statistical" />} bodyClass="p-0">
      <DataTable caption={tx('Season summary')} rows={s} rowKey={r => String(r.season)}
        columns={[
          { key: 's', label: tx('Season'), render: r => r.season, mono: true },
          { key: 'st', label: tx('Starts'), render: r => r.starts, mono: true, align: 'right' },
          { key: 'c', label: tx('Classified'), render: r => `${r.classified} (${r.completion === null ? '—' : `${(r.completion * 100).toFixed(0)} %`})`, mono: true, align: 'right' },
          { key: 'm', label: tx('Mechanical DNF'), render: r => r.mechanical, mono: true, align: 'right' },
          { key: 'i', label: tx('Incident DNF'), render: r => r.incident, mono: true, align: 'right' },
          { key: 'o', label: tx('Other'), render: r => r.other, mono: true, align: 'right' },
          { key: 'g', label: tx('Mean positions gained'), render: r => (r.meanGained === null ? '—' : r.meanGained.toFixed(1)), mono: true, align: 'right' },
          { key: 'q', label: tx('Median qualifying gap'), render: r => pct(r.medianQualiGap), mono: true, align: 'right' },
          { key: 'p', label: tx('Median race pace vs winner'), render: r => pct(r.medianPaceDelta), mono: true, align: 'right' },
          { key: 'b', label: tx('Best finish'), render: r => (Number.isFinite(r.bestFinish) ? r.bestFinish : '—'), mono: true, align: 'right' },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Finishing positions reflect driver, car, strategy, incidents and reliability together; they are not a measure of vehicle performance alone. DNF classes come from the status text (documented keyword rules); “Other” includes disqualifications and non-starts.')}</p>
    </Panel>
  );
}

function RaceTable({ rows, team }: { rows: RaceRow[]; team: boolean }) {
  return (
    <Panel title={tx('Race by race')} actions={<><Tag kind="measured" /><Tag kind="derived" /></>} bodyClass="p-0">
      <DataTable caption={tx('Race by race')} rows={rows} rowKey={r => `${r.season}-${r.round}-${r.driver}`} initialSort={{ key: 'r', dir: 1 }}
        columns={[
          { key: 'r', label: tx('Race'), render: r => `${r.season} R${r.round} · ${r.race}`, sort: r => r.season * 100 + r.round, className: 'whitespace-normal min-w-[170px]' },
          ...(team ? [{ key: 'd', label: tx('Driver'), render: (r: RaceRow) => r.driver }] : []),
          { key: 'q', label: tx('Quali'), render: r => r.qualiPos ?? '—', mono: true, align: 'right' },
          { key: 'qg', label: tx('Gap to pole'), render: r => pct(r.qualiGap, 3), mono: true, align: 'right' },
          { key: 'g', label: tx('Grid'), render: r => r.grid ?? tx('pit lane / n/a'), mono: true, align: 'right' },
          { key: 'f', label: tx('Finish'), render: r => r.positionText, mono: true, align: 'right' },
          { key: 'pg', label: tx('Δ positions'), render: r => (r.gained === null ? '—' : `${r.gained > 0 ? '+' : ''}${r.gained}`), mono: true, align: 'right' },
          { key: 's', label: tx('Status'), render: r => <span className={classified(r.statusClass) ? '' : 'text-orange'}>{tn(r.status)}</span> },
          { key: 'm', label: tx('Median clean lap'), render: r => (r.pace?.median ? lapTime(r.pace.median) : '—'), mono: true, align: 'right' },
          { key: 'b', label: tx('Best lap'), render: r => (r.pace?.best ? lapTime(r.pace.best) : '—'), mono: true, align: 'right' },
          { key: 'cv', label: tx('Consistency (CV)'), render: r => (r.pace?.cv != null ? `${r.pace.cv.toFixed(2)} %` : '—'), mono: true, align: 'right' },
          { key: 'pd', label: tx('Pace vs winner'), render: r => pct(r.paceDelta, 3), mono: true, align: 'right' },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Absolute lap times are shown per race and are not comparable between circuits; use the relative columns for trends. CV = SD / median of the approximate clean laps. Sector and tyre data are not in this source; see Long-term tyres (OpenF1, 2023 onwards).')}</p>
    </Panel>
  );
}

function Comparability({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return <Panel title={tx('Comparability')}><ul className="space-y-1 text-[12px]">{warnings.map(w => <li key={w} className="flex gap-2"><StatusBadge status="warn" /><span>{tn(w)}</span></li>)}</ul></Panel>;
}

function CoverageTable({ coverage, provenance, truncated, query, data, label }: { coverage: Coverage[]; provenance: Provenance; truncated?: boolean; query: HistoryQuery; data: { payload: unknown; rows: RaceRow[]; coverage: Coverage[] }; label: string }) {
  const mark = (v: boolean | string) => (v === true || v === 'yes' ? '✓' : v === false ? '✗' : tx(v));
  const [saved, setSaved] = useState<string | null>(null);
  const save = async () => {
    try {
      const r = await saveHistorical(query, data, label);
      setSaved(r.status === 'identical' ? tx('Already saved with identical content (dataset {0}); nothing duplicated.', { 0: r.id.slice(0, 12) })
        : r.status === 'revision' ? tx('Saved as dataset {0}, a new revision: the source returned different data than the copy saved earlier ({1}). Both are kept.', { 0: r.id.slice(0, 12), 1: r.previous!.slice(0, 12) })
        : tx('Saved as historical dataset {0} (UNVERIFIED, schema 1).', { 0: r.id.slice(0, 12) }));
    } catch (e) { setSaved(tx('Could not save: {0}', { 0: (e as Error).message })); }
  };
  return (
    <Panel title={tx('Data coverage and provenance')} actions={<><StatusBadge status="UNVERIFIED" /><button className={btn} onClick={() => void save()}>{tx('Save as historical dataset')}</button></>} bodyClass="p-0">
      {saved && <p role="status" className="px-3 pt-2 text-[12px]">{saved}</p>}
      <p className="px-3 pt-2 text-[12px] text-muted">{provenance.sources.map(s => tn(s)).join(' · ')} · {tx('dataset {0}', { 0: provenance.dataset })} · {tx('retrieved {0}', { 0: provenance.retrievedAt.slice(0, 16).replace('T', ' ') })}</p>
      <p className="px-3 pt-1 text-[11px] text-muted">{tn(provenance.note)}{truncated ? ` ${tx('Lap analysis covers only the latest {0} races of this selection.', { 0: LAP_ANALYSIS_LIMIT })}` : ''}</p>
      <DataTable caption={tx('Data coverage')} rows={coverage} rowKey={c => c.key}
        columns={[
          { key: 'r', label: tx('Race'), render: c => `${c.season} R${c.round} · ${c.race}`, className: 'whitespace-normal min-w-[170px]' },
          { key: 'res', label: tx('Results'), render: c => mark(c.results), align: 'right' },
          { key: 'q', label: tx('Qualifying'), render: c => mark(c.qualifying), align: 'right' },
          { key: 'l', label: tx('Lap times'), render: c => mark(c.laps), align: 'right' },
          { key: 'p', label: tx('Pit stops'), render: c => mark(c.pitstops), align: 'right' },
          ...(coverage.some(c => c.conditions) ? [{ key: 'c', label: tx('Conditions (OpenF1)'), render: (c: Coverage) => mark(c.conditions ?? 'not in source'), align: 'right' as const }] : []),
        ]} />
    </Panel>
  );
}

/* ---------- Circuit ---------- */

function CircuitHistory() {
  const { query } = useRoute();
  const circuits = useAsync(() => jolpica.allCircuits(), []);
  const kind = query.get('hk') === 'constructors' ? 'constructors' : 'drivers';
  const pick = Number(query.get('hpick')) || currentYear();
  const list = useAsync(() => (kind === 'drivers' ? jolpica.seasonDrivers(pick).then(ds => ds.map(d => ({ value: d.driverId, label: driverName(d), code: d.code ?? null }))) : jolpica.seasonConstructors(pick).then(cs => cs.map(c => ({ value: c.constructorId, label: c.name, code: null })))), [kind, pick]);
  const cid = query.get('hc') ?? circuits.data?.find(c => c.circuitId === 'interlagos')?.circuitId ?? circuits.data?.[0]?.circuitId ?? null;
  const id = query.get('hid') ?? list.data?.[0]?.value ?? null;
  const laps = query.get('hlaps') === '1';
  const code = list.data?.find(x => x.value === id)?.code ?? null;
  const left = (
    <>
      <Select label={tx('Circuit')} value={cid} disabled={circuits.loading} options={(circuits.data ?? []).map(c => ({ value: c.circuitId, label: `${c.circuitName} (${c.Location.country})` }))} onChange={v => setQuery({ hc: v })} />
      <Select label={tx('Compare')} value={kind} options={[{ value: 'drivers', label: tx('Driver') }, { value: 'constructors', label: tx('Team') }]} onChange={v => setQuery({ hk: v, hid: null })} />
      <Select label={tx('Pick from season')} value={pick} options={years(1950).map(y => ({ value: y, label: String(y) }))} onChange={v => setQuery({ hpick: v, hid: null })} />
      <Select label={kind === 'drivers' ? tx('Driver') : tx('Team')} value={id} disabled={list.loading} options={list.data ?? []} onChange={v => setQuery({ hid: v })} />
      <label className="flex items-start gap-2 text-[12px]"><input type="checkbox" checked={laps} onChange={e => setQuery({ hlaps: e.target.checked ? '1' : null })} className="mt-0.5" /><span>{tx('Include race-pace analysis from lap times')}</span></label>
    </>
  );
  return <Grid left={left}>{cid && id ? <CircuitResult cid={cid} kind={kind} id={id} laps={laps} code={kind === 'drivers' ? code : null} /> : <Panel title={tx('Circuit')}><Unavailable>{tx('Choose a circuit and an entry.')}</Unavailable></Panel>}</Grid>;
}

function CircuitResult({ cid, kind, id, laps, code }: { cid: string; kind: 'drivers' | 'constructors'; id: string; laps: boolean; code: string | null }) {
  const data = useAsync(async () => {
    const h = await loadHistory({ entity: kind, id, circuit: cid, laps });
    const cond = await loadConditions([...new Map(h.rows.map(r => [`${r.season}`, { season: r.season, date: r.date }])).values()], code).catch(() => new Map());
    return { ...h, cond };
  }, [cid, kind, id, laps, code]);
  return (
    <Async state={data} label={tx('Loading circuit history…')}>
      {d => {
        if (!d.rows.length) return <Panel title={tx('Circuit')}><NotAvailable reason="No results for this entry at this circuit in Jolpica." /></Panel>;
        const condOf = (r: RaceRow) => d.cond.get(`${r.season}-${r.date}`);
        const temps = d.rows.map(r => condOf(r)?.track).filter((x): x is number => typeof x === 'number');
        const warnings = [
          ...comparability([...new Set(d.rows.map(r => r.season))]),
          'Circuit layout changes are not recorded in the source; comparisons assume the same configuration, which may be wrong.',
          ...(d.cond.size ? ['Conditions come from OpenF1 and results from Jolpica: two independent sources matched by race date.'] : []),
          ...(temps.length > 1 && Math.max(...temps) - Math.min(...temps) > 5 ? [`Track temperature varies by ${(Math.max(...temps) - Math.min(...temps)).toFixed(1)} °C between the races with OpenF1 data.`] : []),
          ...(d.rows.some(r => condOf(r)?.rain) ? ['Rain was recorded in at least one race with OpenF1 data.'] : []),
          `Weather, track temperature and tyre compounds are known only from ${OPENF1_FROM} (OpenF1); earlier races cannot be normalised for conditions.`,
        ];
        d.coverage.forEach(c => { c.conditions = c.season >= OPENF1_FROM && [...d.cond.keys()].some(k => k.startsWith(`${c.season}-`)) ? 'yes' : 'not in source'; });
        return (
          <>
            <Comparability warnings={warnings} />
            <TrendChart rows={d.rows} team={kind === 'constructors'} />
            <Panel title={tx('Races at this circuit')} bodyClass="p-0">
              <DataTable caption={tx('Races at this circuit')} rows={d.rows} rowKey={r => `${r.season}-${r.driver}`}
                columns={[
                  { key: 's', label: tx('Season'), render: r => r.season, sort: r => r.season, mono: true },
                  { key: 'e', label: tx('Regulation era'), render: r => tx(eraOf(r.season)), className: 'whitespace-normal min-w-[140px]' },
                  ...(kind === 'constructors' ? [{ key: 'd', label: tx('Driver'), render: (r: RaceRow) => r.driver }] : []),
                  { key: 'q', label: tx('Gap to pole'), render: r => pct(r.qualiGap, 3), mono: true, align: 'right' },
                  { key: 'f', label: tx('Finish'), render: r => r.positionText, mono: true, align: 'right' },
                  { key: 'st', label: tx('Status'), render: r => tn(r.status) },
                  { key: 'p', label: tx('Pace vs winner'), render: r => pct(r.paceDelta, 3), mono: true, align: 'right' },
                  { key: 't', label: tx('Track °C (mean)'), render: r => { const c = condOf(r); return c?.track != null ? c.track.toFixed(1) : '—'; }, mono: true, align: 'right' },
                  { key: 'w', label: tx('Rain'), render: r => { const c = condOf(r); return c ? (c.rain ? tx('yes') : tx('no')) : '—'; } },
                  { key: 'c', label: tx('Compounds'), render: r => condOf(r)?.compounds?.join(', ') ?? '—' },
                ]} />
            </Panel>
            <CoverageTable coverage={d.coverage} provenance={{ ...d.provenance, sources: [...d.provenance.sources, 'OpenF1 sessions, weather, stints (2023 onwards)'] }} truncated={d.truncated} query={{ entity: kind, id, circuit: cid, laps }} data={d} label={`${kind === 'drivers' ? 'driver' : 'constructor'} ${id} at ${cid}`} />
          </>
        );
      }}
    </Async>
  );
}

/* ---------- Long-term tyres (OpenF1) ---------- */

function TyreHistory() {
  const { query } = useRoute();
  const season = Number(query.get('hts')) || currentYear();
  const sessions = useAsync(() => openf1.sessions({ year: season }).then(xs => xs.filter(s => s.session_name === 'Race' && finished(s)).sort((a, b) => a.date_start.localeCompare(b.date_start))), [season]);
  const picked = (query.get('htr') ?? '').split(',').map(Number).filter(Boolean);
  const chosen = picked.length ? picked : (sessions.data ?? []).slice(-3).map(s => s.session_key);
  const drivers = useAsync(() => (chosen[0] ? openf1.drivers(chosen[0]) : Promise.resolve([])), [chosen[0]]);
  const acr = query.get('htd') ?? drivers.data?.[0]?.name_acronym ?? null;
  const fuel = Number(query.get('htf') ?? 0) || 0;
  const toggle = (k: number) => { const next = chosen.includes(k) ? chosen.filter(x => x !== k) : [...chosen, k].slice(-6); setQuery({ htr: next.join(',') || null }); };
  const left = (
    <>
      <Select label={tx('Season')} value={season} options={years(OPENF1_FIRST_SEASON).map(y => ({ value: y, label: String(y) }))} onChange={v => setQuery({ hts: v, htr: null, htd: null })} />
      <fieldset className="space-y-0.5 text-[12px]"><legend className="label mb-1">{tx('Races (up to 6, about 6 requests each)')}</legend>
        {(sessions.data ?? []).map(s => <label key={s.session_key} className="flex items-center gap-2"><input type="checkbox" checked={chosen.includes(s.session_key)} onChange={() => toggle(s.session_key)} />{tn(s.location)} · {s.date_start.slice(5, 10)}</label>)}
      </fieldset>
      <Select label={tx('Driver')} value={acr} options={(drivers.data ?? []).map(d => ({ value: d.name_acronym, label: `${d.name_acronym} · ${d.full_name}` }))} onChange={v => setQuery({ htd: v })} />
      <label className="flex flex-col gap-1"><span className="label">{tx('Fuel correction · s/lap')}</span><input type="number" step={0.01} value={fuel} onChange={e => setQuery({ htf: e.target.value === '0' || !e.target.value ? null : e.target.value })} className="num h-8 border border-line bg-panel-2 px-2" /></label>
    </>
  );
  return <Grid left={left}>{acr && chosen.length ? <TyreResult keys={chosen} acr={acr} fuel={fuel} /> : <Panel title={tx('Long-term tyres')}><Unavailable>{tx('Choose races and a driver.')}</Unavailable></Panel>}</Grid>;
}

function TyreResult({ keys, acr, fuel }: { keys: number[]; acr: string; fuel: number }) {
  const data = useAsync(() => loadTyreHistory(keys, acr, fuel), [keys.join(), acr, fuel]);
  return (
    <Async state={data} label={tx('Loading laps, stints and race control for each race…')}>
      {d => {
        if (!d.rows.length) return <Panel title={tx('Long-term tyres')}><NotAvailable reason="No stints for this driver in the selected races." /></Panel>;
        const compounds = [...new Set(d.rows.map(r => r.compound))];
        const summary = compounds.map(c => { const rs = d.rows.filter(r => r.compound === c); const slopes = rs.map(r => r.observed).filter((x): x is number => x !== null); return { c, stints: rs.length, fitted: slopes.length, slope: median(slopes), length: median(rs.map(r => r.laps)) }; });
        return (
          <>
            <Panel title={tx('By compound · {0}', { 0: acr })} actions={<Tag kind="statistical" />} bodyClass="p-0">
              <p className="px-3 pt-2 text-[12px] text-muted">{fuel ? tx('Slopes are fuel-corrected with your assumption of {0} s/lap: a model-based estimate that still includes traffic and track evolution.', { 0: fuel }) : tx('Slopes are observed lap-time trends (not fuel-corrected): they are not tyre degradation alone.')}</p>
              <DataTable caption={tx('By compound')} rows={summary} rowKey={r => r.c}
                columns={[
                  { key: 'c', label: tx('Compound'), render: r => r.c },
                  { key: 's', label: tx('Stints'), render: r => r.stints, mono: true, align: 'right' },
                  { key: 'f', label: tx('With a fit'), render: r => r.fitted, mono: true, align: 'right' },
                  { key: 'm', label: tx('Median slope s/lap'), render: r => (r.slope === null ? <StatusBadge status="INSUFFICIENT DATA" /> : r.slope.toFixed(4)), mono: true, align: 'right' },
                  { key: 'l', label: tx('Median stint length'), render: r => r.length ?? '—', mono: true, align: 'right' },
                ]} />
            </Panel>
            <Panel title={tx('Stints')} bodyClass="p-0">
              <DataTable caption={tx('Stints')} rows={d.rows} rowKey={r => `${r.session}-${r.stint}`}
                columns={[
                  { key: 'e', label: tx('Race'), render: r => `${r.year} ${tn(r.event)}` },
                  { key: 's', label: tx('Stint'), render: r => r.stint, mono: true },
                  { key: 'c', label: tx('Compound'), render: r => r.compound },
                  { key: 'l', label: tx('Laps'), render: r => r.laps, mono: true, align: 'right' },
                  { key: 'n', label: tx('Clean laps'), render: r => r.n, mono: true, align: 'right' },
                  { key: 'o', label: tx('Observed slope s/lap'), render: r => (r.observed === null ? '—' : r.observed.toFixed(4)), mono: true, align: 'right' },
                  { key: 'm', label: tx('Selected model'), render: r => (r.model === 'INSUFFICIENT DATA' ? <StatusBadge status="INSUFFICIENT DATA" /> : tx(r.model)) },
                  { key: 'r', label: tx('End-of-stint rate s/lap'), render: r => (r.endRate === null ? '—' : r.endRate.toFixed(4)), mono: true, align: 'right' },
                ]} />
              <p className="px-3 py-2 text-[11px] text-muted">{tx('Clean laps exclude lap 1, in/out-laps, Safety Car / VSC laps and outliers. Traffic, fuel load, weather, damage, track evolution and driver behaviour all change lap times; none of these is attributed to the tyres. Source: OpenF1 laps, stints, race control · dataset {0} · retrieved {1}.', { 0: d.dataset, 1: d.retrievedAt.slice(0, 16).replace('T', ' ') })}</p>
            </Panel>
          </>
        );
      }}
    </Async>
  );
}

/* ---------- WEC (separate data and classes) ---------- */

function WecHistory() {
  const { query } = useRoute();
  const index = useAsync(() => wec.index(), []);
  const cls = query.get('hwc') === 'LMGT3' ? 'LMGT3' : 'Hypercar';
  const seasons = useAsync(async () => (index.data ? Promise.all(index.data.seasons.map(s => wec.season(s.season))) : []), [index.data?.generatedAt]);
  const numbers = [...new Set((seasons.data ?? []).flatMap(s => s.entries.filter(e => e.class === cls).map(e => e.number)))].sort((a, b) => Number(a) - Number(b));
  const car = query.get('hwn') ?? numbers[0] ?? null;
  const rows = (seasons.data ?? []).flatMap(s => s.rounds.map(r => {
    const res = (r.results ?? []).filter(x => x.class === cls);
    const me = res.find(x => x.number === car), win = res.find(x => x.classPosition === 1);
    return { key: `${s.season}-${r.round}`, season: s.season, round: r.round, name: r.name, has: !!r.results, me, distance: me?.laps != null && win?.laps ? (me.laps / win.laps) * 100 : null };
  }));
  const left = (
    <>
      <Select label={tx('Class')} value={cls} options={[{ value: 'Hypercar', label: 'Hypercar' }, { value: 'LMGT3', label: 'LMGT3' }]} onChange={v => setQuery({ hwc: v, hwn: null })} />
      <Select label={tx('Car number')} value={car} options={numbers.map(n => ({ value: n, label: `#${n}` }))} onChange={v => setQuery({ hwn: v })} />
      <p className="text-[11px] text-muted">{tx('Hypercar and LMGT3 are separate championships and are never mixed here.')}</p>
    </>
  );
  return (
    <Grid left={left}>
      <Async state={seasons} label={tx('Loading WEC dataset…')}>
        {() => (
          <Panel title={tx('Class results by round · #{0} ({1})', { 0: car ?? '—', 1: cls })} actions={<Tag kind="measured" />} bodyClass="p-0">
            <DataTable caption={tx('Class results by round')} rows={rows} rowKey={r => r.key}
              columns={[
                { key: 'r', label: tx('Round'), render: r => `${r.season} R${r.round} · ${r.name}`, className: 'whitespace-normal min-w-[180px]' },
                { key: 't', label: tx('Team'), render: r => r.me?.team ?? '—' },
                { key: 'p', label: tx('Class pos'), render: r => (!r.has ? <span className="text-muted">{tx('not published')}</span> : r.me?.classPosition ?? (r.me ? r.me.status ?? '—' : tx('not entered'))), mono: true, align: 'right' },
                { key: 'l', label: tx('Laps'), render: r => r.me?.laps ?? '—', mono: true, align: 'right' },
                { key: 'd', label: tx('Distance vs class winner'), render: r => (r.distance === null ? '—' : `${r.distance.toFixed(1)} %`), mono: true, align: 'right' },
              ]} />
            <p className="px-3 py-2 text-[11px] text-muted">{tx('From the bundled Wikipedia snapshot (CC BY-SA 4.0). Distance vs class winner = laps / the class winner’s laps. Finishing order depends on drivers, strategy, Balance of Performance and incidents, not the car alone. Rounds without published results stay empty.')}</p>
          </Panel>
        )}
      </Async>
    </Grid>
  );
}

/* ---------- Coverage ---------- */

function CoverageDoc() {
  const rows = [
    { d: 'F1 race results, grid, status', s: 'Jolpica F1 (Ergast-compatible)', from: '1950', note: 'Community-maintained; provisional penalties may be missing.' },
    { d: 'F1 qualifying positions and times', s: 'Jolpica F1', from: 'varies by season', note: 'Coverage is checked per race in each query (Qualifying column).' },
    { d: 'F1 lap times', s: 'Jolpica F1', from: String(LAP_TIMES_FROM), note: 'Documented by the API; checked per race.' },
    { d: 'F1 pit stops', s: 'Jolpica F1', from: String(PIT_STOPS_FROM), note: 'Documented by the API; checked per race.' },
    { d: 'F1 sectors, stints, weather, race control, car data', s: 'OpenF1', from: String(OPENF1_FROM), note: 'Historical sessions only on the free tier.' },
    { d: 'F1 Safety Car / VSC messages', s: 'OpenF1 race control', from: String(OPENF1_FROM), note: 'Used for the race-event frequency.' },
    { d: 'WEC calendars, entries, classifications, standings', s: 'Wikipedia snapshot (bundled)', from: '2024', note: 'Rebuilt with npm run data:wec.' },
    { d: 'WEC laps, sectors, stints, flags', s: 'Timing files you import', from: '—', note: 'User data; origin not verified.' },
    { d: 'WEC car telemetry, positions', s: '—', from: '—', note: 'DATA NOT AVAILABLE: no public source.' },
  ];
  return (
    <Panel title={tx('Historical data availability')} bodyClass="p-0">
      <DataTable caption={tx('Historical data availability')} rows={rows} rowKey={r => r.d}
        columns={[
          { key: 'd', label: tx('Data'), render: r => tx(r.d), className: 'whitespace-normal min-w-[200px]' },
          { key: 's', label: tx('Source'), render: r => tx(r.s) },
          { key: 'f', label: tx('From'), render: r => tx(r.from), mono: true },
          { key: 'n', label: tx('Note'), render: r => tx(r.note), className: 'whitespace-normal min-w-[200px] text-muted' },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Every query lists, race by race, what was actually returned (results, qualifying, lap times, pit stops, conditions), with the dataset fingerprint and retrieval time. Missing periods are shown as missing; nothing is interpolated or invented.')}</p>
      <div className="px-3 pb-3"><button className={btn} onClick={() => setQuery({ tab: 'driver' })}>{tx('Start with a driver history')}</button></div>
    </Panel>
  );
}

function SavedHistory() {
  const { metas } = useDatasets();
  const saved = metas.filter(m => m.category === 'historical');
  return (
    <Panel title={tx('Saved historical datasets ({0})', { 0: saved.length })} bodyClass="p-0">
      <DataTable caption={tx('Saved historical datasets')} rows={saved} rowKey={m => m.id} empty={tx('None saved. Use “Save as historical dataset” under a driver, team or circuit history.')}
        columns={[
          { key: 'n', label: tx('Dataset'), render: m => <span className="whitespace-normal">{tn(m.name)}<span className="num block text-[10px] text-muted">{m.id.slice(0, 12)}</span></span>, className: 'min-w-[180px]' },
          { key: 'r', label: tx('Source reference'), render: m => <span className="num whitespace-normal text-[11px]">{m.sourceRef}</span>, className: 'min-w-[200px]' },
          { key: 'c', label: tx('Championship · season · event'), render: m => `${m.championship.toUpperCase()} · ${m.season ?? tx('several')} · ${m.event ?? '—'}` },
          { key: 's', label: tx('Schema'), render: m => m.schema ?? '—', mono: true, align: 'right' },
          { key: 't', label: tx('Retrieved'), render: m => m.retrievedAt.slice(0, 16).replace('T', ' '), mono: true },
          { key: 'v', label: tx('Status'), render: m => <StatusBadge status={datasetStatus(m.kind, m.validation?.status ?? null, 0)} /> },
          { key: 'p', label: tx('Revision of'), render: m => m.revisionOf?.slice(0, 12) ?? '—', mono: true },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Each saved dataset keeps the exact source responses, their SHA-256 (the dataset id), the source reference and the retrieval time. Identical content is stored once; when the source returns different data for the same reference, the new copy is kept as a revision next to the earlier one.')}</p>
    </Panel>
  );
}
