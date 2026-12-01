import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { href, setQuery } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { ReportButton } from '../../components/ReportButton.tsx';
import { ChampionshipSwitch, DriverSelect, F1SessionPicker, ToolLayout, useParams } from '../../components/ToolKit.tsx';
import { Async, DataTable, PageHeader, Panel, SourceNote, Stat, Tag, Unavailable } from '../../components/ui.tsx';
import { WecLapAnalysis } from '../../components/wec/WecTools.tsx';
import { sessionBasics, type SessionBasics } from '../../data/f1/f1.ts';
import { fastestLap, lapIssues, type LapIssue } from '../../data/f1/laps.ts';
import { EXCLUSIONS, lapSettings, lapStats, summarise, type DriverLaps as PureDriverLaps, type LapSettings } from '../../analysis/laps.ts';
import { validateF1Laps } from '../../analysis/validation.ts';
import { createReport } from '../../data/reproduce.ts';
import { ConfigBar, ModelInfoButton, StatusBadge, Term, WorkflowStatus } from '../../components/Engineering.tsx';
import { ChartFigure } from '../../components/ChartFigure.tsx';
import { lapWindow, openf1, teamColour, type Lap, type RaceControl } from '../../data/f1/openf1.ts';
import { delta, lapTime, ms, num } from '../../lib/format.ts';
import { fmtSpeed } from '../../lib/units.ts';
import { finite, histogram, median } from '../../lib/stats.ts';
import { drivingStyle, lapTrace } from '../../lib/telemetry.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

export default function LapAnalysis() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Lap Time Analysis')} subtitle={tx('Pace, distribution, sectors and consistency from timed laps')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'reviewed', 'compared']} />
      {p.c === 'wec' ? <WecLapAnalysis /> : p.s ? <F1Laps session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Lap times')}><Unavailable>{tx('Select a season and session.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

async function load(session: number, signal?: AbortSignal) {
  const [b, rc] = await Promise.all([sessionBasics(session, signal), openf1.raceControl(session, signal)]);
  return { b, rc, issues: lapIssues(b.laps, rc) };
}

type DriverLaps = PureDriverLaps & { color: string; times: number[] };

/** Shared lap statistics (src/analysis/laps.ts) plus display colour. */
function summariseC(b: SessionBasics, rc: RaceControl[], issues: Map<Lap, LapIssue | null>, n: number, color: string, s: LapSettings): DriverLaps {
  const x = summarise(b.laps, b.drivers, rc, n, s, issues);
  return { ...x, color, times: x.clean.map(l => l.lap_duration!) };
}
const stats = lapStats;

function F1Laps({ session }: { session: number }) {
  const data = useAsync(sig => load(session, sig), [session]);
  return <Async state={data} label={tx('Loading laps and race control…')}>{d => <LapWorkspace b={d.b} rc={d.rc} issues={d.issues} />}</Async>;
}

function LapWorkspace({ b, rc, issues }: { b: SessionBasics; rc: RaceControl[]; issues: Map<Lap, LapIssue | null> }) {
  const p = useParams();
  const C = usePalette();
  const settings = lapSettings(p);
  const best = fastestLap(b.laps);
  const nA = p.d ?? best?.driver_number ?? null;
  const A = nA !== null ? summariseC(b, rc, issues, nA, C.cyan, settings) : null;
  const B = p.d2 !== null ? summariseC(b, rc, issues, p.d2, C.orange, settings) : null;
  const sA = A && stats(A), sB = B && stats(B);
  const sessionBest = best?.lap_duration ?? null;
  const validation = useMemo(() => validateF1Laps(b.laps, b.drivers, [ms(b.session.date_start), ms(b.session.date_end)]), [b]);
  const effective = { season: String(b.session.year), s: String(b.session.session_key), d: nA !== null ? String(nA) : '', d2: p.d2 !== null ? String(p.d2) : '', k: String(settings.k), excl: [...settings.exclude].join(','), lapFrom: settings.from !== null ? String(settings.from) : '', lapTo: settings.to !== null ? String(settings.to) : '' };

  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <a href={href('/validation', { src: 'f1', season: b.session.year, s: b.session.session_key })} className="flex items-center justify-between gap-2 text-[11px] text-muted hover:text-text">
        {tx('Data validation')} <StatusBadge status={validation.status} />
      </a>
      <div className="space-y-2 border-t border-line pt-3">
        <DriverSelect label={tx('Driver')} drivers={b.drivers} value={nA} onChange={v => setQuery({ d: v })} />
        <DriverSelect label={tx('Compare with')} drivers={b.drivers} value={p.d2} allowNone onChange={v => setQuery({ d2: v })} />
      </div>
      <fieldset className="space-y-1.5 border-t border-line pt-3">
        <legend className="label mb-1">{tx('Filtering')}</legend>
        {EXCLUSIONS.map(e => (
          <label key={e.key} className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={settings.exclude.has(e.key)} className="accent-[var(--color-cyan)]"
              onChange={ev => { const next = new Set(settings.exclude); if (ev.target.checked) next.add(e.key); else next.delete(e.key); setQuery({ excl: [...next].join(',') }); }} />
            {tx('Exclude')} {e.key === 'sc' ? <><Term k="sc" c="f1">{tx('Safety Car')}</Term> {tx('/ VSC laps')}</> : e.label.toLowerCase()}
          </label>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1"><span className="label">{tx('From lap')}</span><input type="number" min={1} value={settings.from ?? ''} onChange={e => setQuery({ lapFrom: e.target.value || null })} className="num h-8 border border-line bg-panel-2 px-2" /></label>
          <label className="flex flex-col gap-1"><span className="label">{tx('To lap')}</span><input type="number" min={1} value={settings.to ?? ''} onChange={e => setQuery({ lapTo: e.target.value || null })} className="num h-8 border border-line bg-panel-2 px-2" /></label>
        </div>
        <label className="flex flex-col gap-1"><span className="label"><Term k="z">{tx('Outlier threshold')}</Term> {tx('(modified z)')}</span>
          <input type="number" min={1} step={0.5} value={settings.k} onChange={e => setQuery({ k: e.target.value || null })} className="num h-8 border border-line bg-panel-2 px-2" /></label>
      </fieldset>
      <div className="space-y-1 border-t border-line pt-3 text-[11px] text-muted">
        <p><Tag kind="measured" /> {tx('lap and sector times')}</p>
        <p><Tag kind="statistical" /> {tx('untimed laps are always excluded; the other exclusions and the outlier threshold (')}{tn(settings.k)}{tx(') are configurable above.')}</p>
      </div>
      <ModelInfoButton id="lap-statistics" />
      <ConfigBar type="laps" params={effective} />
      {A && sA && <ReportButton create={() => createReport({
        presentation: canonicalReport(() => report(b, A, sA, B, sB)), analysis: 'laps', params: effective, inputs: { laps: b.laps, raceControl: rc, drivers: b.drivers },
        snapshot: { name: `${b.event} ${b.session.year} ${b.session.session_name} · laps`, championship: 'f1', source: 'OpenF1 laps + race_control + drivers', season: b.session.year, event: b.event, session: b.session.session_name, endpoints: ['laps', 'race_control', 'drivers'], fields: ['laps', 'raceControl', 'drivers'], records: b.laps.length },
      })} />}
    </>
  );

  if (!A || !sA) return <ToolLayout left={left} center={<Panel title={tx('Lap times')}><Unavailable>{tx('No timed laps in this session.')}</Unavailable></Panel>} />;

  const tiles = (x: DriverLaps, s: ReturnType<typeof stats>) => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Stat label={tx('{0} best', { 0: x.acr })} value={lapTime(s.best)} tone={s.best === sessionBest ? 'lime' : undefined} hint={sessionBest && s.best !== null ? tx('{0} vs session best', { 0: delta(s.best - sessionBest) }) : undefined} />
      <Stat label={tx('Median (clean)')} value={lapTime(s.median)} hint={tx('mean {0}', { 0: lapTime(s.mean) })} />
      <Stat label={<>{tx('Spread ·')} <Term k="sd">{tx('SD')}</Term> / <Term k="mad">{tx('MAD')}</Term></>} value={s.sd !== null ? `σ ${s.sd.toFixed(3)}` : '—'} hint={tx('MAD {0} s', { 0: num(s.mad, 3) })} />
      <Stat label={<Term k="trend">{tx('Trend')}</Term>} value={s.trend !== null ? `${delta(s.trend)} s/lap` : '—'} hint={tx('{0} clean of {1} timed · {2} outlier{3}', { 0: s.clean, 1: s.timed, 2: s.outliers, 3: s.outliers === 1 ? '' : 's' })} />
    </div>
  );

  const center = (
    <>
      <Panel title={tx('Summary')} actions={<a className="text-[12px] text-cyan hover:underline" href={href('/tools/telemetry', { c: 'f1', season: b.session.year, s: b.session.session_key, d: A.n, d2: B?.n })}>{tx('Overlay best laps in telemetry')}</a>}>
        <div className="space-y-2">
          {tiles(A, sA)}
          {B && sB && tiles(B, sB)}
        </div>
        <p className="mt-2 text-[11px] text-muted">{tx('Session best')} {lapTime(sessionBest)} ({tn(b.drivers.find(d => d.driver_number === best?.driver_number)?.name_acronym)}{tx(', lap')} {tn(best?.lap_number)}{tx('). Trend is the least-squares slope over clean, non-outlier laps; it includes fuel burn and track evolution.')}</p>
      </Panel>
      <LapChart series={[A, B].filter((x): x is DriverLaps => !!x)} />
      <Distribution series={[A, B].filter((x): x is DriverLaps => !!x)} />
      <Sectors b={b} series={[A, B].filter((x): x is DriverLaps => !!x)} reference={best} />
      {B && <Comparison b={b} A={A} B={B} />}
      <SourceNote source="openf1" detail={tx('laps and race control')} />
    </>
  );
  return <ToolLayout left={left} center={center} />;
}

function LapChart({ series }: { series: DriverLaps[] }) {
  const C = usePalette();
  const all = series.flatMap(s => s.times);
  const med = median(all) ?? 0;
  const lo = Math.floor((Math.min(...all) - 0.5) * 2) / 2, hi = Math.ceil((med + 5) * 2) / 2;
  return (
    <Panel title={tx('Lap times by lap')} actions={<span className="text-[11px] text-muted">{tx('Y axis clipped at median + 5 s · hollow = excluded · red = outlier')}</span>}>
      <ChartFigure title={tx('Lap times by lap')}
        rows={series.flatMap(s => s.laps.filter(l => l.lap_duration).map(l => ({ driver: s.acr, lap: l.lap_number, time: l.lap_duration, status: s.outlier.has(l) ? 'outlier' : s.clean.includes(l) ? 'clean' : 'excluded' })))}
        columns={[{ key: 'driver', label: 'Driver' }, { key: 'lap', label: 'Lap' }, { key: 'time', label: 'Lap time', unit: 'min:s', kind: 'measured', format: lapTime }, { key: 'status', label: 'Lap status', kind: 'derived' }]}>
      <ResponsiveContainer width="100%" height={260}>
        <ScatterChart title={tx('Lap times by lap')} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
          <XAxis dataKey="lap" type="number" name="Lap" tick={{ fill: C.muted }} stroke={C.grid} allowDecimals={false} domain={['dataMin', 'dataMax']} />
          <YAxis dataKey="time" type="number" name="Lap time" domain={[lo, hi]} allowDataOverflow tick={{ fill: C.muted }} stroke={C.grid} width={56} tickFormatter={v => lapTime(v)} />
          <ZAxis range={[28, 28]} />
          <Tooltip cursor={{ stroke: C.muted }} contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }}
            formatter={(v, name) => (name === 'Lap time' ? lapTime(Number(v)) : v)} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {series.map(s => (
            <Scatter key={`${s.n}c`} name={`${s.acr} clean`} fill={s.color} data={s.clean.filter(l => !s.outlier.has(l)).map(l => ({ lap: l.lap_number, time: l.lap_duration }))} isAnimationActive={false} />
          ))}
          {series.map(s => (
            <Scatter key={`${s.n}x`} name={`${s.acr} excluded`} fill="none" stroke={s.color} data={s.laps.filter(l => l.lap_duration && s.issues.get(l) !== null).map(l => ({ lap: l.lap_number, time: l.lap_duration }))} isAnimationActive={false} />
          ))}
          {series.map(s => (
            <Scatter key={`${s.n}o`} name={`${s.acr} outlier`} fill={C.red} data={[...s.outlier].map(l => ({ lap: l.lap_number, time: l.lap_duration }))} isAnimationActive={false} legendType="none" />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
      </ChartFigure>
    </Panel>
  );
}

function Distribution({ series }: { series: DriverLaps[] }) {
  const C = usePalette();
  const rows = useMemo(() => {
    const all = series.flatMap(s => s.clean.filter(l => !s.outlier.has(l)).map(l => l.lap_duration!));
    if (!all.length) return [];
    const bins = histogram(all, 0.2);
    return bins.map(b => {
      const row: Record<string, number | string> = { bin: lapTime(b.from) };
      for (const s of series) row[s.acr] = s.clean.filter(l => !s.outlier.has(l) && l.lap_duration! >= b.from && l.lap_duration! < b.to).length;
      return row;
    });
  }, [series]);
  return (
    <Panel title={tx('Distribution of clean laps · 0.2 s bins')}>
      {rows.length ? (
        <ChartFigure title={tx('Distribution of clean laps')} rows={rows}
          columns={[{ key: 'bin', label: 'Bin from', unit: 'min:s' }, ...series.map(s => ({ key: s.acr, label: `${s.acr} · ${tx('clean laps')}`, unit: 'count', kind: 'statistical' as const }))]}>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart title={tx('Distribution of clean laps')} data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="bin" tick={{ fill: C.muted }} stroke={C.grid} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tick={{ fill: C.muted }} stroke={C.grid} width={30} />
            <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} />
            {series.map(s => <Bar key={s.n} dataKey={s.acr} fill={s.color} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
        </ChartFigure>
      ) : <Unavailable>{tx('No clean laps to distribute.')}</Unavailable>}
    </Panel>
  );
}

const SECTORS = ['duration_sector_1', 'duration_sector_2', 'duration_sector_3'] as const;

function Sectors({ b, series, reference }: { b: SessionBasics; series: DriverLaps[]; reference: Lap | null }) {
  const C = usePalette();
  const sessionBest = SECTORS.map(k => Math.min(...finite(b.laps.map(l => l[k]))));
  const refName = reference ? `${b.drivers.find(d => d.driver_number === reference.driver_number)?.name_acronym} L${reference.lap_number}` : '';
  const rows = series.map(s => {
    const bestLap = fastestLap(s.laps);
    const bests = SECTORS.map(k => Math.min(...finite(s.laps.map(l => l[k]))));
    return { s, bestLap, bests, ideal: bests.every(Number.isFinite) ? bests.reduce((a, x) => a + x, 0) : null };
  });
  const chart = SECTORS.map((k, i) => {
    const row: Record<string, number | string | null> = { sector: `S${i + 1}` };
    for (const r of rows) row[r.s.acr] = r.bestLap?.[k] != null && reference?.[k] != null ? +(r.bestLap[k]! - reference[k]!).toFixed(3) : null;
    return row;
  });
  return (
    <Panel title={<><Term k="sector" c="f1">{tx('Sector')}</Term> {tx('analysis')}</>}>
      <div className="grid gap-3 lg:grid-cols-2">
        <DataTable
          caption={tx('Sector bests')}
          rows={[...rows.map(r => ({ key: r.s.acr, name: `${r.s.acr} personal best`, vals: r.bests, ideal: r.ideal })), { key: 'session', name: 'Session best', vals: sessionBest, ideal: sessionBest.reduce((a, x) => a + x, 0) }]}
          rowKey={r => r.key}
          columns={[
            { key: 'n', label: tx('Sectors'), render: r => r.name },
            ...SECTORS.map((_, i) => ({ key: `s${i}`, label: tx('S{0}', { 0: i + 1 }), mono: true, align: 'right' as const, render: (r: { vals: number[] }) => <span className={r.vals[i] === sessionBest[i] ? 'text-lime' : ''}>{Number.isFinite(r.vals[i]) ? r.vals[i].toFixed(3) : '—'}</span> })),
            { key: 'i', label: tx('Ideal lap'), render: r => lapTime(r.ideal), mono: true, align: 'right' },
          ]}
        />
        <div>
          <div className="label mb-1">{tx('Best-lap sectors vs reference')} {tn(refName)} {tx('· s')}</div>
          <ChartFigure title={tx('Best-lap sectors against the reference')} rows={chart}
            columns={[{ key: 'sector', label: 'Sector' }, ...rows.map(r => ({ key: r.s.acr, label: `${r.s.acr} ${tx('best lap')} − ${refName}`, unit: 's', kind: 'derived' as const, format: (v: number) => v.toFixed(3) }))]}>
          <ResponsiveContainer width="100%" height={170}>
            <BarChart title={tx('Best-lap sectors against the reference')} data={chart} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
              <XAxis dataKey="sector" tick={{ fill: C.muted }} stroke={C.grid} />
              <YAxis tick={{ fill: C.muted }} stroke={C.grid} width={44} tickFormatter={v => Number(v).toFixed(2)} />
              <ReferenceLine y={0} stroke={C.muted} />
              <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={v => delta(Number(v))} />
              {rows.map(r => <Bar key={r.s.n} dataKey={r.s.acr} fill={r.s.color} isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer>
          </ChartFigure>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-muted"><Tag kind="measured" /> {tx('sector times from timing loops · ideal lap = sum of personal best sectors')} <Tag kind="derived" /></p>
    </Panel>
  );
}

async function bestLapStyle(session: number, lap: Lap | null) {
  const w = lap && lapWindow(lap);
  if (!lap || !w) return null;
  const raw = await openf1.carData(session, lap.driver_number, w[0] - 1000, w[1] + 1000);
  const trace = lapTrace(raw.map(c => ({ t: ms(c.date), speed: c.speed, throttle: c.throttle, brake: c.brake })), w[0], w[1]);
  return trace ? drivingStyle(trace) : null;
}

function Comparison({ b, A, B }: { b: SessionBasics; A: DriverLaps; B: DriverLaps }) {
  const bestA = fastestLap(A.laps), bestB = fastestLap(B.laps);
  const style = useAsync(() => Promise.all([bestLapStyle(b.session.session_key, bestA), bestLapStyle(b.session.session_key, bestB)]), [b.session.session_key, bestA?.lap_number, bestB?.lap_number, A.n, B.n]);
  const sa = stats(A), sb = stats(B);
  const trap = (x: DriverLaps) => Math.max(...finite(x.laps.map(l => l.st_speed)));
  type R = { k: string; label: string; a: string; b: string; kind: 'measured' | 'statistical' | 'derived'; better?: 'a' | 'b' | null };
  const cmp = (x: number | null, y: number | null, lowerIsBetter = true): 'a' | 'b' | null => (x === null || y === null || x === y ? null : (x < y) === lowerIsBetter ? 'a' : 'b');
  const rows: R[] = [
    { k: 'best', label: tx('Best lap'), a: lapTime(sa.best), b: lapTime(sb.best), kind: 'measured', better: cmp(sa.best, sb.best) },
    ...SECTORS.map((k, i) => {
      const x = Math.min(...finite(A.laps.map(l => l[k]))), y = Math.min(...finite(B.laps.map(l => l[k])));
      return { k, label: tx('Best sector {0}', { 0: i + 1 }), a: num(x, 3), b: num(y, 3), kind: 'measured' as const, better: cmp(x, y) };
    }),
    { k: 'med', label: tx('Median clean lap'), a: lapTime(sa.median), b: lapTime(sb.median), kind: 'statistical', better: cmp(sa.median, sb.median) },
    { k: 'sd', label: tx('Consistency (SD)'), a: num(sa.sd, 3, ' s'), b: num(sb.sd, 3, ' s'), kind: 'statistical', better: cmp(sa.sd, sb.sd) },
    { k: 'mad', label: tx('Consistency (MAD)'), a: num(sa.mad, 3, ' s'), b: num(sb.mad, 3, ' s'), kind: 'statistical', better: cmp(sa.mad, sb.mad) },
    { k: 'trap', label: tx('Top speed-trap'), a: fmtSpeed(trap(A)), b: fmtSpeed(trap(B)), kind: 'measured', better: cmp(trap(A), trap(B), false) },
  ];
  const [ya, yb] = style.data ?? [null, null];
  if (ya && yb) rows.push(
    { k: 'ft', label: tx('Full throttle (best lap)'), a: num(ya.fullThrottlePct, 1, ' %'), b: num(yb.fullThrottlePct, 1, ' %'), kind: 'derived' },
    { k: 'br', label: tx('Braking time (best lap)'), a: num(ya.brakePct, 1, ' %'), b: num(yb.brakePct, 1, ' %'), kind: 'derived' },
    { k: 'bz', label: tx('Braking zones'), a: String(ya.brakingZones), b: String(yb.brakingZones), kind: 'derived' },
    { k: 'dc', label: tx('Mean deceleration'), a: num(ya.meanDecelG, 2, ' g'), b: num(yb.meanDecelG, 2, ' g'), kind: 'derived' },
  );
  return (
    <Panel title={tx('Driver comparison · {0} vs {1}', { 0: A.acr, 1: B.acr })}>
      <DataTable<R>
        caption={tx('Driver comparison')}
        rows={rows}
        rowKey={r => r.k}
        columns={[
          { key: 'l', label: tx('Metric'), render: r => r.label },
          { key: 'a', label: A.acr, render: r => <span className={r.better === 'a' ? 'text-lime' : ''}>{tn(r.a)}</span>, mono: true, align: 'right' },
          { key: 'b', label: B.acr, render: r => <span className={r.better === 'b' ? 'text-lime' : ''}>{tn(r.b)}</span>, mono: true, align: 'right' },
          { key: 'k', label: tx('Type'), render: r => <Tag kind={r.kind} /> },
        ]}
      />
      <p className="mt-2 text-[11px] text-muted">
        {tx('Same session, so track and weather conditions match as closely as the data allows. Braking and throttle figures come from each driver’s best-lap telemetry: braking zones scrub at least 20 km/h over at least 0.3 s; deceleration is the mean over those zones.')}
        {style.loading && tx(' Loading best-lap telemetry…')}{style.error && tx(' Telemetry unavailable ({0}).', { 0: style.error.message })}
      </p>
    </Panel>
  );
}

function report(b: SessionBasics, A: DriverLaps, sA: ReturnType<typeof stats>, B: DriverLaps | null, sB: ReturnType<typeof stats> | null) {
  const row = (x: DriverLaps, s: ReturnType<typeof stats>) => [x.acr, lapTime(s.best), lapTime(s.median), lapTime(s.mean), num(s.sd, 3), num(s.mad, 3), s.trend === null ? '—' : delta(s.trend), `${s.clean}/${s.timed}`];
  return {
    type: (B ? 'comparison' : 'session') as 'comparison' | 'session',
    title: B ? `Driver comparison · ${A.acr} vs ${B.acr}` : `Lap time analysis · ${A.acr}`,
    championship: 'f1' as const, season: b.session.year, event: b.event, circuit: b.session.circuit_short_name, session: b.session.session_name,
    sources: ['OpenF1 laps', 'OpenF1 race_control'], link: window.location.hash,
    params: { Drivers: B ? `${A.acr}, ${B.acr}` : A.acr, 'Clean laps': 'exclude lap 1, in/out-laps, untimed, SC/VSC', Outliers: 'modified z-score > 3' },
    findings: [
      { text: `${A.acr} best ${lapTime(sA.best)}, median clean ${lapTime(sA.median)}, SD ${num(sA.sd, 3)} s over ${sA.clean} laps.`, kind: 'statistical' as const },
      ...(B && sB ? [{ text: `${B.acr} best ${lapTime(sB.best)}, median clean ${lapTime(sB.median)}, SD ${num(sB.sd, 3)} s over ${sB.clean} laps.`, kind: 'statistical' as const },
        { text: `Median pace difference ${B.acr} − ${A.acr}: ${sA.median !== null && sB.median !== null ? delta(sB.median - sA.median) : '—'} s.`, kind: 'statistical' as const }] : []),
    ],
    tables: [{ title: tx('Pace and consistency'), kind: 'statistical' as const, columns: ['Driver', 'Best', 'Median', 'Mean', 'SD (s)', 'MAD (s)', 'Trend (s/lap)', 'Clean/timed'], rows: [row(A, sA), ...(B && sB ? [row(B, sB)] : [])] }],
    charts: [{ title: tx('Clean lap times'), kind: 'measured' as const, x: 'Lap', unit: 's', series: [A, B].filter((x): x is DriverLaps => !!x).map(x => ({ name: x.acr, color: teamColour(b.drivers.find(d => d.driver_number === x.n)), points: x.clean.map(l => [l.lap_number, l.lap_duration!] as [number, number]) })) }],
    notes: '',
  };
}
