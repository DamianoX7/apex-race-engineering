import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { setQuery } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { ReportButton } from '../../components/ReportButton.tsx';
import { ChampionshipSwitch, DriverSelect, F1SessionPicker, ToolLayout, useParams } from '../../components/ToolKit.tsx';
import { Async, DataTable, PageHeader, Panel, SourceNote, Tag, Unavailable } from '../../components/ui.tsx';
import { WecTyres } from '../../components/wec/WecTools.tsx';
import { sessionBasics, type SessionBasics } from '../../data/f1/f1.ts';
import { lapIssues } from '../../data/f1/laps.ts';
import { fitStints, predictAhead, type StintFit } from '../../analysis/tyres.ts';
import { MEASURED_UNCERTAINTY } from '../../analysis/models.ts';
import { selectModel } from '../../analysis/tyreModels.ts';
import { createReport } from '../../data/reproduce.ts';
import { ConfigBar, Limitations, ModelInfoButton, StatusBadge, Term, WorkflowStatus } from '../../components/Engineering.tsx';
import { ChartFigure } from '../../components/ChartFigure.tsx';
import { COMPOUND_COLOUR, openf1 } from '../../data/f1/openf1.ts';
import { delta, lapTime, num } from '../../lib/format.ts';
import { getUnits, tempUnit, toDisplay } from '../../lib/units.ts';
import { linearFit, median } from '../../lib/stats.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

// Colour shows the compound; the marker shape tells apart stints on the same compound.
const STINT_SHAPES = ['circle', 'triangle', 'square', 'diamond', 'star', 'cross', 'wye'] as const;

export default function Tyres() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Tyre Performance')} subtitle={tx('Stints, tyre age and lap-time trend')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'reviewed', 'compared']} />
      {p.c === 'wec' ? <WecTyres /> : p.s ? <F1Tyres session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Tyres')}><Unavailable>{tx('Select a season and session. Race sessions give the most meaningful stints.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

async function load(session: number, signal?: AbortSignal) {
  const [b, rc, stints, weather] = await Promise.all([sessionBasics(session, signal), openf1.raceControl(session, signal), openf1.stints(session, signal), openf1.weather(session, signal)]);
  return { b, rc, issues: lapIssues(b.laps, rc), stints, weather };
}


function F1Tyres({ session }: { session: number }) {
  const data = useAsync(sig => load(session, sig), [session]);
  return <Async state={data} label={tx('Loading stints, laps and weather…')}>{d => <TyreWorkspace {...d} />}</Async>;
}

function TyreWorkspace({ b, rc, issues, stints, weather }: Awaited<ReturnType<typeof load>>) {
  const p = useParams();
  const C = usePalette();
  const fuel = Number(p.get('fuel') ?? 0) || 0;
  const fits = useMemo(() => fitStints(b, issues, stints, weather, fuel), [b, issues, stints, weather, fuel]);
  const driver = p.d ?? fits[0]?.driver ?? null;
  const mine = fits.filter(f => f.driver === driver);
  const compounds = [...new Set(fits.map(f => f.stint.compound ?? 'UNKNOWN'))];
  const byCompound = compounds.map(c => {
    const slopes = fits.filter(f => (f.stint.compound ?? 'UNKNOWN') === c && f.slope !== null).map(f => f.slope!);
    return { compound: c, median: slopes.length ? +median(slopes)!.toFixed(4) : 0, stints: slopes.length };
  }).filter(r => r.stints);

  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <div className="space-y-2 border-t border-line pt-3">
        <DriverSelect label={tx('Driver (chart)')} drivers={b.drivers} value={driver} onChange={v => setQuery({ d: v })} />
        <label className="flex flex-col gap-1">
          <span className="label"><Term k="fuel" c="f1">{tx('Fuel')}</Term> {tx('correction · s per lap')}</span>
          <input type="number" step="0.01" min="0" max="0.2" value={fuel} onChange={e => setQuery({ fuel: e.target.value === '0' ? null : e.target.value })}
            className="h-8 border border-line bg-panel-2 px-2 num" />
          <span className="text-[11px] text-muted">{tx('0 = uncorrected. A typical assumption is 0.03–0.06 s/lap; enter your own.')}</span>
        </label>
      </div>
      <ModelInfoButton id="tyre-degradation" />
      <ConfigBar type="tyres" params={{ season: String(b.session.year), s: String(b.session.session_key), d: driver !== null ? String(driver) : '', fuel: String(fuel) }} />
      <ReportButton disabled={!fits.length} create={() => createReport({
        presentation: canonicalReport(() => report(b, fits, fuel)), analysis: 'tyres', params: { season: String(b.session.year), s: String(b.session.session_key), d: driver !== null ? String(driver) : '', fuel: String(fuel) },
        inputs: { laps: b.laps, raceControl: rc, drivers: b.drivers, stints, weather },
        snapshot: { name: `${b.event} ${b.session.year} ${b.session.session_name} · stints`, championship: 'f1', source: 'OpenF1 laps + stints + race_control + weather', season: b.session.year, event: b.event, session: b.session.session_name, endpoints: ['laps', 'stints', 'race_control', 'weather', 'drivers'], fields: ['laps', 'raceControl', 'drivers', 'stints', 'weather'], records: b.laps.length },
      })} />
    </>
  );

  if (!stints.length) return <ToolLayout left={left} center={<Panel title={tx('Tyres')}><Unavailable>{tx('OpenF1 has no stint data for this session.')}</Unavailable></Panel>} />;

  const center = (
    <>
      <Panel title={<>{tx('Lap time vs tyre age (')}<Term k="degradation" c="f1">{tx('degradation')}</Term>) · {mine[0]?.acr ?? ''}</>} actions={<><Tag kind="measured" /><Tag kind="statistical" title={tx('Fitted slopes')} /></>}>
        {mine.some(f => f.used.length) ? (
          <ChartFigure title={tx('Lap time against tyre age, with fitted slopes')}
            rows={mine.flatMap(f => f.used.map(u => ({ stint: f.stint.stint_number, compound: f.stint.compound ?? '?', age: u.age, lap: u.lap, time: u.time })))}
            columns={[{ key: 'stint', label: 'Stint' }, { key: 'compound', label: 'Compound' }, { key: 'age', label: 'Tyre age', unit: 'laps' }, { key: 'lap', label: 'Lap' },
              { key: 'time', label: fuel ? 'Lap time, fuel-corrected' : 'Lap time', unit: 'min:s', kind: fuel ? 'derived' : 'measured', format: lapTime }]}
            note="Fitted slopes per stint are in the degradation model comparison table. The trend is not tyre wear alone: it includes fuel burn (unless corrected above) and track evolution.">
          <ResponsiveContainer width="100%" height={280}>
            <ScatterChart title={tx('Lap time against tyre age, with fitted slopes')} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
              <XAxis dataKey="age" type="number" name="Tyre age" unit=" laps" tick={{ fill: C.muted }} stroke={C.grid} allowDecimals={false} />
              <YAxis dataKey="time" type="number" name="Lap time" domain={['auto', 'auto']} tick={{ fill: C.muted }} stroke={C.grid} width={60} tickFormatter={v => lapTime(v)} />
              <ZAxis range={[30, 30]} />
              <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={(v, n) => (n === 'Lap time' ? lapTime(Number(v)) : v)} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {mine.map(f => (
                <Scatter key={f.stint.stint_number} name={`Stint ${f.stint.stint_number} · ${f.stint.compound ?? '?'}`} data={f.used} fill={C.map(COMPOUND_COLOUR[f.stint.compound ?? ''] ?? C.muted)} shape={STINT_SHAPES[(f.stint.stint_number - 1) % STINT_SHAPES.length]} legendType={STINT_SHAPES[(f.stint.stint_number - 1) % STINT_SHAPES.length]} isAnimationActive={false} />
              ))}
              {mine.filter(f => f.slope !== null).map(f => {
                const fit = linearFit(f.used.map(u => u.age), f.used.map(u => u.time))!;
                const a0 = Math.min(...f.used.map(u => u.age)), a1 = Math.max(...f.used.map(u => u.age));
                return <Scatter key={`fit${f.stint.stint_number}`} legendType="none" data={[{ age: a0, time: fit.intercept + fit.slope * a0 }, { age: a1, time: fit.intercept + fit.slope * a1 }]}
                  line={{ stroke: C.map(COMPOUND_COLOUR[f.stint.compound ?? ''] ?? C.muted), strokeDasharray: '4 3' }} shape={() => <g />} isAnimationActive={false} />;
              })}
            </ScatterChart>
          </ResponsiveContainer>
          </ChartFigure>
        ) : <Unavailable>{tx('No clean laps for this driver.')}</Unavailable>}
        <p className="mt-1 text-[11px] text-muted">{tx('Points are clean, non-outlier laps')}{fuel ? tx(', fuel-corrected by +{0} s per lap since the stint start', { 0: fuel }) : ''}{tx('. Dashed lines are least-squares fits.')}</p>
      </Panel>
      <ModelComparison fits={mine} fuel={fuel} />
      <Limitations ids={['tyre-degradation', 'clean-laps-f1']} />
      <Panel title={tx('Stints · all drivers')} bodyClass="p-0">
        <DataTable<StintFit>
          caption={tx('Stint summary')}
          rows={fits}
          rowKey={f => `${f.driver}-${f.stint.stint_number}`}
          initialSort={{ key: 'd', dir: 1 }}
          onRowClick={f => setQuery({ d: f.driver })}
          selected={f => f.driver === driver}
          columns={[
            { key: 'd', label: tx('Driver'), render: f => <span className="num font-semibold">{tn(f.acr)}</span>, sort: f => `${f.acr}${String(f.stint.stint_number).padStart(2, '0')}` },
            { key: 's', label: tx('Stint'), render: f => f.stint.stint_number, mono: true, align: 'right' },
            { key: 'c', label: tx('Compound'), render: f => <span style={{ color: COMPOUND_COLOUR[f.stint.compound ?? ''] && C.map(COMPOUND_COLOUR[f.stint.compound ?? '']) }}>{f.stint.compound ?? '—'}</span>, sort: f => f.stint.compound },
            { key: 'l', label: tx('Laps'), render: f => `${f.stint.lap_start}–${f.stint.lap_end}`, mono: true },
            { key: 'n', label: tx('Length'), render: f => f.stint.lap_end! - f.stint.lap_start + 1, sort: f => f.stint.lap_end! - f.stint.lap_start + 1, mono: true, align: 'right' },
            { key: 'a', label: tx('Age at start'), render: f => f.stint.tyre_age_at_start ?? '—', mono: true, align: 'right' },
            { key: 'm', label: tx('Median lap'), render: f => lapTime(f.medianLap), sort: f => f.medianLap, mono: true, align: 'right' },
            { key: 'k', label: tx('Deg s/lap'), render: f => (f.slope === null ? <span className="text-muted">{tn(f.used.length)} {tx('laps')}</span> : delta(f.slope)), sort: f => f.slope, mono: true, align: 'right' },
            { key: 'r', label: tx('R²'), render: f => num(f.r2, 2), mono: true, align: 'right' },
            { key: 't', label: tx('Track {0}', { 0: tempUnit() }), render: f => (f.trackTemp ? `${toDisplay('temperature', f.trackTemp[0], getUnits()).toFixed(0)}–${toDisplay('temperature', f.trackTemp[1], getUnits()).toFixed(0)}` : '—'), mono: true },
          ]}
        />
      </Panel>
      <Panel title={tx('Median degradation by compound')}>
        {byCompound.length ? (
          <ResponsiveContainer width="100%" height={180}>
            <BarChart title={tx('Median degradation by compound')} data={byCompound} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
              <XAxis dataKey="compound" tick={{ fill: C.muted }} stroke={C.grid} />
              <YAxis tick={{ fill: C.muted }} stroke={C.grid} width={50} tickFormatter={v => Number(v).toFixed(3)} />
              <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={(v, _n, item) => [`${delta(Number(v))} s/lap (${(item.payload as { stints: number }).stints} stints)`, 'Median slope']} />
              <Bar dataKey="median" isAnimationActive={false} fill={C.cyan} />
            </BarChart>
          </ResponsiveContainer>
        ) : <Unavailable>{tx('No stint had four clean laps.')}</Unavailable>}
      </Panel>
      <Panel title={tx('Read before using these slopes')}>
        <ul className="list-disc space-y-1 pl-5 text-[12px] text-muted">
          <li>{tx('A slope mixes tyre wear with fuel burn (laps get faster as fuel burns) and track evolution. Use the fuel correction to remove an assumed fuel effect.')}</li>
          <li>{tx('Traffic, dirty air, lift-and-coast, and driver management are not in the data and are not modelled.')}</li>
          <li>{tx('Car damage is not in the data: a sudden step in lap times within a stint can be damage, not tyre wear.')}</li>
          <li>{tx('Laps under Safety Car or VSC, in/out-laps, lap 1 and outliers are excluded; short stints may have too few laps for a fit.')}</li>
          <li>{tx('Track temperature range per stint is shown because it changes grip independently of wear.')}</li>
        </ul>
        <SourceNote source="openf1" detail={tx('stints, laps, race control, weather')} />
      </Panel>
    </>
  );
  return <ToolLayout left={left} center={center} />;
}

function report(b: SessionBasics, fits: StintFit[], fuel: number) {
  return {
    type: 'tyres' as const, title: tx('Tyre performance · {0} {1}', { 0: b.event, 1: b.session.session_name }), championship: 'f1' as const,
    season: b.session.year, event: b.event, circuit: b.session.circuit_short_name, session: b.session.session_name,
    sources: ['OpenF1 stints, laps, race_control, weather'], link: window.location.hash,
    params: { 'Fuel correction': fuel ? `${fuel} s/lap` : 'none', 'Minimum laps for a fit': '4', 'Excluded laps': 'lap 1, in/out, SC/VSC, outliers' },
    findings: [
      { text: `${fits.filter(f => f.slope !== null).length} of ${fits.length} stints had enough clean laps for a degradation fit.`, kind: 'statistical' as const },
      { text: 'Slopes include fuel burn and track evolution unless corrected; traffic is not modelled.', kind: 'note' as const },
    ],
    tables: [{
      title: tx('Stints'), kind: 'statistical' as const, columns: ['Driver', 'Stint', 'Compound', 'Laps', 'Age at start', 'Median lap', 'Deg (s/lap)', 'R²'],
      rows: fits.map(f => [f.acr, f.stint.stint_number, f.stint.compound ?? '—', `${f.stint.lap_start}–${f.stint.lap_end}`, f.stint.tyre_age_at_start ?? '—', lapTime(f.medianLap), f.slope === null ? '—' : delta(f.slope), num(f.r2, 2)]),
    }],
    charts: [],
    notes: '',
  };
}

/** Model comparison for the selected driver's stints: every fit, its parameters and AICc, and the data used. */
function ModelComparison({ fits, fuel }: { fits: StintFit[]; fuel: number }) {
  const C = usePalette();
  const rows = fits.map(f => ({ f, sel: selectModel(f.used.map(u => u.age), f.used.map(u => u.time)) }));
  const fmt = (x: number | undefined, d = 4) => (x === undefined ? '—' : x.toFixed(d));
  const label = fuel ? tx('Fuel-corrected estimate (fuel gain {0} s/lap assumed); still includes traffic and track evolution.', { 0: fuel }) : tx('Observed lap-time trend (not fuel-corrected): not attributable to tyres alone.');
  return (
    <Panel title={tx('Degradation model comparison · {0}', { 0: fits[0]?.acr ?? '' })} actions={<Tag kind="statistical" />} bodyClass="p-0">
      <p className="px-3 pt-2 text-[12px] text-muted">{label}</p>
      <DataTable caption={tx('Degradation model comparison')} rows={rows} rowKey={r => String(r.f.stint.stint_number)}
        columns={[
          { key: 's', label: tx('Stint'), render: r => <span style={{ color: COMPOUND_COLOUR[r.f.stint.compound ?? ''] && C.map(COMPOUND_COLOUR[r.f.stint.compound ?? '']) }}>{r.f.stint.stint_number} · {r.f.stint.compound ?? '—'}</span> },
          { key: 'n', label: tx('Clean laps'), render: r => r.f.used.length, mono: true, align: 'right' },
          { key: 'l', label: tx('Linear slope ± SE'), render: r => { const l = r.sel.fits.find(x => x.model === 'linear'); return l ? `${fmt(l.params.slope)} ± ${fmt(l.params.slopeSE)}` : '—'; }, mono: true, align: 'right' },
          { key: 'p', label: tx('Piecewise (break · s₁ → s₂)'), render: r => { const x = r.sel.fits.find(f => f.model === 'piecewise'); return x ? `${x.params.break} · ${fmt(x.params.slope1)} → ${fmt(x.params.slope2)}` : tx('not fitted'); }, mono: true },
          { key: 'e', label: tx('Exponential (rate)'), render: r => { const x = r.sel.fits.find(f => f.model === 'exponential'); return x ? fmt(x.params.rate, 3) : tx('not fitted'); }, mono: true },
          { key: 'a', label: tx('AICc (lin / pw / exp)'), render: r => ['linear', 'piecewise', 'exponential'].map(m => { const x = r.sel.fits.find(f => f.model === m); return x?.aicc != null ? x.aicc.toFixed(1) : '—'; }).join(' / '), mono: true },
          { key: 'sel', label: tx('Selected'), render: r => (r.sel.status === 'insufficient' ? <StatusBadge status="INSUFFICIENT DATA" /> : <span title={tx(r.sel.reason)}>{tx(r.sel.selected!.model)}</span>) },
          { key: 'q', label: tx('R² · residual SD'), render: r => (r.sel.selected ? `${r.sel.selected.r2.toFixed(2)} · ${fmt(r.sel.residualSd ?? undefined, 3)} s` : '—'), mono: true },
          { key: 'o', label: tx('Outliers'), render: r => r.sel.outliers.length, mono: true, align: 'right' },
          { key: 'x', label: tx('Next laps (ESTIMATED)'), render: r => { const last = r.f.used.at(-1)?.age ?? 0; const p = [1, 2, 3].map(k => predictAhead(r.sel.selected, last, k)); return p[0].status === 'INSUFFICIENT DATA' ? <StatusBadge status="INSUFFICIENT DATA" /> : p.map(x => lapTime(x.value)).join(' · '); }, mono: true },
        ]} />
      <p className="px-3 pt-2 text-[11px] text-muted">{tx('Next laps: lap times predicted for the {0} laps after the last fitted one, the range in which the selected model beat constant pace in most stints (record {1}). Further ahead: NOT SUPPORTED, so no number is given.', { 0: MEASURED_UNCERTAINTY.tyreSupportedAhead, 1: MEASURED_UNCERTAINTY.tyreRecord })}</p>
      <details className="px-3 py-2 text-[11px] text-muted">
        <summary className="cursor-pointer">{tx('Data used for each fit')}</summary>
        {rows.map(r => (
          <p key={r.f.stint.stint_number} className="num mt-1">{tx('Stint')} {r.f.stint.stint_number}: {r.f.used.map((u, i) => `${u.age}:${u.time.toFixed(3)}${r.sel.outliers.includes(i) ? '*' : ''}`).join('  ')} {r.sel.status === 'insufficient' ? `· ${tx(r.sel.reason)}` : `· ${tx(r.sel.reason)}`}</p>
        ))}
        <p className="mt-1">{tx('age:lap time (s); * = flagged outlier of the selected fit. A more complex model is chosen only when it lowers AICc by at least 2; better-looking curves alone are not enough.')}</p>
      </details>
    </Panel>
  );
}
