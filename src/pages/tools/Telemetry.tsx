import { memo, useMemo, useSyncExternalStore } from 'react';
import { Brush, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { setQuery, useRoute } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { ReportButton, thin } from '../../components/ReportButton.tsx';
import { ChampionshipSwitch, DriverSelect, F1SessionPicker, LapSelect, ToolLayout, useParams, WecUnavailable } from '../../components/ToolKit.tsx';
import { Async, btn, PageHeader, Panel, Select, SourceNote, Stat, Tag, Unavailable } from '../../components/ui.tsx';
import { sessionBasics, type SessionBasics } from '../../data/f1/f1.ts';
import { byDriver, fastestLap } from '../../data/f1/laps.ts';
import { openf1, type Lap } from '../../data/f1/openf1.ts';
import { telemetryInputs, createReport } from '../../data/reproduce.ts';
import { traceOf } from '../../analysis/runners.ts';
import { ConfigBar, Limitations, ModelInfoButton, Term, WorkflowStatus } from '../../components/Engineering.tsx';
import { delta, lapTime, ms, num } from '../../lib/format.ts';
import { MEASURED_UNCERTAINTY } from '../../analysis/models.ts';
import { samplingStats } from '../../analysis/telemetryQuality.ts';
import { telemetryChecks } from '../../analysis/engineering.ts';
import { DataChecks } from '../../components/EngineeringKit.tsx';
import { ChartFigure } from '../../components/ChartFigure.tsx';
import type { ChartColumn } from '../../lib/chartData.ts';
import { fmtDist, fmtSpeed, getUnits, toDisplay, useUnits } from '../../lib/units.ts';
import { compareLaps, distanceAt, type Channel, type LapTrace } from '../../lib/telemetry.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';


// Cursor position shared by the readout without re-rendering the charts.
let cursor: number | null = null;
const cursorListeners = new Set<() => void>();
const setCursor = (d: number | null) => { if (d !== cursor) { cursor = d; cursorListeners.forEach(l => l()); } };
const useCursor = () => useSyncExternalStore(cb => { cursorListeners.add(cb); return () => { cursorListeners.delete(cb); }; }, () => cursor);

const CHANNEL_META: Record<Channel, { label: string; unit: string; domain: [number | 'auto', number | 'auto']; step?: boolean; height: number }> = {
  speed: { label: 'Speed', unit: 'km/h', domain: ['auto', 'auto'], height: 170 },
  throttle: { label: 'Throttle', unit: '%', domain: [0, 100], height: 90 },
  brake: { label: 'Brake', unit: '%', domain: [0, 100], step: true, height: 70 },
  rpm: { label: 'RPM', unit: 'rpm', domain: ['auto', 'auto'], height: 100 },
  gear: { label: 'Gear', unit: '', domain: [0, 8], step: true, height: 90 },
  drs: { label: 'DRS', unit: 'state', domain: [0, 14], step: true, height: 70 },
};
const ORDER: Channel[] = ['speed', 'throttle', 'brake', 'rpm', 'gear', 'drs'];
type Row = { d: number } & Record<string, number | null>;

export default function Telemetry() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Telemetry Analysis')} subtitle={tx('Distance-based channel traces and two-lap comparison')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'validated', 'reviewed', 'compared']} />
      {p.c === 'wec' ? (
        <ToolLayout left={<ChampionshipSwitch />} center={<Panel title={tx('Telemetry')}><WecUnavailable what={tx('car telemetry')}><p className="mt-1">{tx('Imported timing files carry lap, sector and speed-trap data, not channel telemetry.')}</p></WecUnavailable></Panel>} />
      ) : p.s ? <F1Telemetry session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Telemetry')}><Unavailable>{tx('Select a season and session to load telemetry.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

function F1Telemetry({ session }: { session: number }) {
  const basics = useAsync(sig => sessionBasics(session, sig), [session]);
  return (
    <Async state={basics} label={tx('Loading session laps…')}>
      {b => <Workspace b={b} />}
    </Async>
  );
}

function Workspace({ b }: { b: SessionBasics }) {
  const p = useParams();
  const { query } = useRoute();
  const C = usePalette();
  const best = fastestLap(b.laps);
  const dRef = p.d ?? best?.driver_number ?? null;
  const refLaps = dRef !== null ? byDriver(b.laps, dRef) : [];
  const lRef = p.l ?? fastestLap(refLaps)?.lap_number ?? null;
  const cmpLaps = p.d2 !== null ? byDriver(b.laps, p.d2) : [];
  const lCmp = p.d2 !== null ? p.l2 ?? fastestLap(cmpLaps)?.lap_number ?? null : null;
  const refLap = refLaps.find(l => l.lap_number === lRef) ?? null;
  const cmpLap = cmpLaps.find(l => l.lap_number === lCmp) ?? null;
  const hidden = new Set((query.get('hide') ?? '').split(',').filter(Boolean));

  // The same inputs feed the charts, the report and its later reproduction.
  const traces = useAsync(async () => {
    if (!refLap) return null;
    const inputs = await telemetryInputs(b.session.session_key, refLap.driver_number, refLap.lap_number, cmpLap?.driver_number ?? null, cmpLap?.lap_number ?? null);
    return { inputs, ref: traceOf(inputs.ref), cmp: inputs.cmp ? traceOf(inputs.cmp) : null };
  }, [b.session.session_key, refLap?.driver_number, refLap?.lap_number, cmpLap?.driver_number, cmpLap?.lap_number]);
  const prefs = useUnits();
  const unit: 'kmh' | 'mph' = query.get('unit') === 'mph' ? 'mph' : query.get('unit') === 'kmh' ? 'kmh' : prefs.speed;
  const effective = { season: String(b.session.year), s: String(b.session.session_key), d: dRef !== null ? String(dRef) : '', l: lRef !== null ? String(lRef) : '', d2: p.d2 !== null ? String(p.d2) : '', l2: lCmp !== null ? String(lCmp) : '', hide: query.get('hide') ?? '', from: query.get('from') ?? '', to: query.get('to') ?? '', unit };

  const acr = (n: number | null) => b.drivers.find(d => d.driver_number === n)?.name_acronym ?? String(n);
  const refStats = traces.data?.inputs.ref.lap.date_start && traces.data.inputs.ref.lap.lap_duration ? samplingStats(traces.data.inputs.ref.samples, ms(traces.data.inputs.ref.lap.date_start), ms(traces.data.inputs.ref.lap.date_start) + traces.data.inputs.ref.lap.lap_duration * 1000) : null;
  const refName = refLap ? `${acr(refLap.driver_number)} L${refLap.lap_number}` : '';
  const cmpName = cmpLap ? `${acr(cmpLap.driver_number)} L${cmpLap.lap_number}` : '';

  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <div className="border-t border-line pt-3">
        <div className="mb-2 flex items-center gap-2"><span className="inline-block h-0.5 w-4" style={{ background: C.cyan }} /><span className="label">{tx('Reference lap')}</span></div>
        <div className="space-y-2">
          <DriverSelect label={tx('Driver')} drivers={b.drivers} value={dRef} onChange={v => setQuery({ d: v, l: null })} />
          <LapSelect label={tx('Lap')} laps={refLaps} value={lRef} onChange={v => setQuery({ l: v })} />
        </div>
      </div>
      <div className="border-t border-line pt-3">
        <div className="mb-2 flex items-center gap-2"><span className="inline-block h-0.5 w-4" style={{ background: C.orange }} /><span className="label">{tx('Comparison lap')}</span></div>
        <div className="space-y-2">
          <DriverSelect label={tx('Driver')} drivers={b.drivers} value={p.d2} allowNone onChange={v => setQuery({ d2: v, l2: null })} />
          {p.d2 !== null && <LapSelect label={tx('Lap')} laps={cmpLaps} value={lCmp} onChange={v => setQuery({ l2: v })} />}
        </div>
      </div>
      <Select label={tx('Speed unit')} value={unit} options={[{ value: 'kmh', label: tx('km/h') }, { value: 'mph', label: tx('mph (converted, 1 mph = 1.609344 km/h)') }]}  onChange={v => setQuery({ unit: v === prefs.speed ? null : v })} />
      <fieldset className="border-t border-line pt-3">
        <legend className="label mb-1.5">{tx('Channels')}</legend>
        {ORDER.map(c => {
          const present = !!traces.data?.ref?.[c].some(v => v !== null);
          return (
            <label key={c} className={`flex items-center gap-2 py-0.5 ${present ? '' : 'text-muted'}`}>
              <input type="checkbox" disabled={!present} checked={present && !hidden.has(c)} className="accent-[var(--color-cyan)]"
                onChange={e => { const next = new Set(hidden); if (e.target.checked) next.delete(c); else next.add(c); setQuery({ hide: [...next].join(',') || null }); }} />
              {tn(CHANNEL_META[c].label)}{!present && traces.data?.ref && <span className="text-[11px]">{tx('· not in this dataset')}</span>}
            </label>
          );
        })}
      </fieldset>
      <ConfigBar type="telemetry" params={effective} />
    </>
  );

  const center = (
    <Async state={traces} label={tx('Loading car data…')}>
      {t => {
        if (!refLap) return <Panel title={tx('Telemetry')}><Unavailable>{tx('No timed laps in this session.')}</Unavailable></Panel>;
        if (!t?.ref) return <Panel title={tx('Telemetry')}><Unavailable>{tx('OpenF1 has too few car-data samples for')} {tn(refName)}.</Unavailable></Panel>;
        if (cmpLap && !t.cmp) return <Panel title={tx('Telemetry')}><Unavailable>{tx('OpenF1 has too few car-data samples for')} {tn(cmpName)}{tx('; pick another comparison lap.')}</Unavailable></Panel>;
        return <Charts refTrace={t.ref} cmpTrace={t.cmp} refLap={refLap} cmpLap={cmpLap} refName={refName} cmpName={cmpName} hidden={hidden} unit={unit} />;
      }}
    </Async>
  );

  const right = refLap && (
    <>
      <LapCard title={tx('Reference')} color={C.cyan} lap={refLap} b={b} trace={traces.data?.ref ?? null} />
      {cmpLap && <LapCard title={tx('Comparison')} color={C.orange} lap={cmpLap} b={b} trace={traces.data?.cmp ?? null} vs={refLap} />}
      <Panel title={tx('Session')}>
        <dl className="grid grid-cols-[90px_1fr] gap-y-1 text-[12px]">
          <dt className="label pt-0.5">{tx('Event')}</dt><dd>{tn(b.event)}</dd>
          <dt className="label pt-0.5">{tx('Session')}</dt><dd>{tn(b.session.session_name)} · {tn(b.session.year)}</dd>
          <dt className="label pt-0.5">{tx('Circuit')}</dt><dd>{tn(b.session.circuit_short_name)}</dd>
          <dt className="label pt-0.5">{tx('Lap length')}</dt><dd className="num">{traces.data?.ref ? fmtDist(traces.data.ref.length) : '—'} <Tag kind="derived" title={tx('Integrated from speed')} /></dd>
          <dt className="label pt-0.5">{tx('Samples')}</dt><dd className="num">{refStats ? tx('{0} · median {1} ms ({2} Hz)', { 0: refStats.samples, 1: refStats.medianMs?.toFixed(0) ?? '—', 2: refStats.hz?.toFixed(1) ?? '—' }) : '—'}</dd>
        </dl>
        <SourceNote source="openf1" detail={tx('car_data, laps, stints')} />
      </Panel>
      {traces.data?.ref && <DataChecks checks={telemetryChecks([{ name: refName, samples: traces.data.inputs.ref.samples, trace: traces.data.ref, lap: traces.data.inputs.ref.lap, session: b.session.session_key }, ...(traces.data.inputs.cmp && cmpLap ? [{ name: cmpName, samples: traces.data.inputs.cmp.samples, trace: traces.data.cmp, lap: traces.data.inputs.cmp.lap, session: b.session.session_key }] : [])])} params={effective} />}
      <Limitations ids={['telemetry-alignment', 'telemetry-quality']} />
      <ModelInfoButton id="telemetry-alignment" />
      <ReportButton disabled={!traces.data?.ref} create={() => createReport({
        presentation: canonicalReport(() => buildReport(b, refLap, cmpLap, refName, cmpName, traces.data!.ref!, traces.data!.cmp ?? null, C)), analysis: 'telemetry', params: effective,
        inputs: traces.data!.inputs, warnings: telemetryChecks([{ name: refName, samples: traces.data!.inputs.ref.samples, trace: traces.data!.ref, lap: traces.data!.inputs.ref.lap, session: b.session.session_key }, ...(traces.data!.inputs.cmp && cmpLap ? [{ name: cmpName, samples: traces.data!.inputs.cmp.samples, trace: traces.data!.cmp, lap: traces.data!.inputs.cmp.lap, session: b.session.session_key }] : [])]).filter(c => c.status !== 'pass').map(c => `${c.check}: ${c.detail}`),
        snapshot: { name: `${b.event} ${b.session.year} ${b.session.session_name} · ${refName}${cmpLap ? ` vs ${cmpName}` : ''}`, championship: 'f1', source: 'OpenF1 laps + car_data', season: b.session.year, event: b.event, session: b.session.session_name, endpoints: ['laps', 'car_data'], fields: ['lap', 'samples'], records: traces.data!.inputs.ref.samples.length + (traces.data!.inputs.cmp?.samples.length ?? 0) },
      })} />
    </>
  );

  return <ToolLayout left={left} center={center} right={right} />;
}

function LapCard({ title, color, lap, b, trace, vs }: { title: string; color: string; lap: Lap; b: SessionBasics; trace: LapTrace | null; vs?: Lap }) {
  const stints = useAsync(() => openf1.stints(b.session.session_key), [b.session.session_key]);
  const d = b.drivers.find(x => x.driver_number === lap.driver_number);
  const stint = stints.data?.filter(s => s.driver_number === lap.driver_number).find(s => s.lap_start <= lap.lap_number && (s.lap_end ?? 999) >= lap.lap_number);
  const sectors = [lap.duration_sector_1, lap.duration_sector_2, lap.duration_sector_3];
  const vsSectors = vs ? [vs.duration_sector_1, vs.duration_sector_2, vs.duration_sector_3] : null;
  return (
    <Panel title={<span className="flex items-center gap-2"><span className="inline-block h-0.5 w-4" style={{ background: color }} />{tn(title)} · {tn(d?.name_acronym)} {tx('lap')} {tn(lap.lap_number)}</span>}>
      <p className="mb-2 text-[12px] text-muted">{tn(d?.full_name)} · #{tn(lap.driver_number)} · {d?.team_name ?? '—'}</p>
      <div className="grid grid-cols-2 gap-2">
        <Stat label={tx('Lap time')} value={lapTime(lap.lap_duration)} hint={vs ? tx('{0} vs ref', { 0: delta((lap.lap_duration ?? 0) - (vs.lap_duration ?? 0)) }) : undefined} />
        <Stat label={tx('Tyre')} value={stint?.compound ?? '—'} hint={stint ? tx('age {0} laps', { 0: (stint.tyre_age_at_start ?? 0) + lap.lap_number - stint.lap_start }) : undefined} />
      </div>
      <table className="mt-2 w-full text-[12px]">
        <caption className="sr-only">{tx('Sector times')}</caption>
        <tbody>
          {sectors.map((s, i) => (
            <tr key={i} className="border-b border-line/50">
              <th scope="row" className="label py-1 text-left">{tx('Sector')} {i + 1}</th>
              <td className="num text-right">{lapTime(s)}</td>
              {vsSectors && <td className={`num w-16 text-right ${s !== null && vsSectors[i] !== null ? (s - vsSectors[i]! > 0 ? 'text-red' : 'text-lime') : ''}`}>{s !== null && vsSectors[i] !== null ? delta(s - vsSectors[i]!) : '—'}</td>}
            </tr>
          ))}
          <tr><th scope="row" className="label py-1 text-left">{tx('Speed trap')}</th><td className="num text-right">{fmtSpeed(lap.st_speed)}</td>{vsSectors && <td />}</tr>
          <tr><th scope="row" className="label py-1 text-left">{tx('Top speed')}</th><td className="num text-right">{trace ? fmtSpeed(Math.max(...(trace.speed.filter(v => v !== null) as number[]))) : '—'}</td>{vsSectors && <td />}</tr>
        </tbody>
      </table>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted"><Tag kind="measured" /> {tx('timing loops and car data')}</div>
    </Panel>
  );
}

function Charts({ refTrace, cmpTrace, refLap, refName, cmpName, hidden, unit }: { refTrace: LapTrace; cmpTrace: LapTrace | null; refLap: Lap; cmpLap: Lap | null; refName: string; cmpName: string; hidden: Set<string>; unit: 'kmh' | 'mph' }) {
  const C = usePalette();
  const { rows, sectors, channels } = useMemo(() => {
    const cmp = compareLaps(refTrace, cmpTrace, 5);
    const rows: Row[] = cmp.grid.map((d, i) => {
      const r: Row = { d };
      const k = (c: Channel, v: number | null) => (c === 'speed' && v !== null ? +toDisplay('speed', v, { ...getUnits(), speed: unit }).toFixed(1) : v);
      for (const c of ORDER) { r[c] = k(c, cmp.ref[c][i]); if (cmp.cmp) r[`${c}2`] = k(c, cmp.cmp[c][i]); }
      if (cmp.delta) r.delta = cmp.delta[i];
      return r;
    });
    const s1 = refLap.duration_sector_1, s2 = refLap.duration_sector_2;
    const sectors = s1 && s2 ? [distanceAt(refTrace, s1), distanceAt(refTrace, s1 + s2)] : [];
    const channels = ORDER.filter(c => refTrace[c].some(v => v !== null));
    return { rows, sectors, channels };
  }, [refTrace, cmpTrace, refLap, unit]);
  const { query } = useRoute();
  const from = query.get('from') ? Number(query.get('from')) : null, to = query.get('to') ? Number(query.get('to')) : null;
  const range = from !== null && to !== null ? [Math.max(0, rows.findIndex(r => r.d >= from)), Math.max(0, rows.findLastIndex(r => r.d <= to))] as [number, number] : null;
  const setRange = (r: [number, number] | null) => setQuery({ from: r ? rows[r[0]].d : null, to: r ? rows[r[1]].d : null });
  const [i0, i1] = range ?? [0, rows.length - 1];
  const view = rows.slice(i0, i1 + 1);
  const shown = channels.filter(c => !hidden.has(c));
  // The data table holds the rows the channel charts draw (the zoomed range), reference and comparison lap.
  const columns: ChartColumn[] = [
    { key: 'd', label: 'Distance', kind: 'derived', format: v => fmtDist(v) },
    ...shown.flatMap(c => {
      const u = c === 'speed' ? (unit === 'mph' ? 'mph' : 'km/h') : CHANNEL_META[c].unit || undefined;
      return [{ key: c, label: `${tx(CHANNEL_META[c].label)} · ${refName}`, unit: u, kind: 'measured' as const }, ...(cmpTrace ? [{ key: `${c}2`, label: `${tx(CHANNEL_META[c].label)} · ${cmpName}`, unit: u, kind: 'measured' as const }] : [])];
    }),
    ...(cmpTrace ? [{ key: 'delta', label: 'Time delta (above zero: behind)', unit: 's', kind: 'derived' as const, format: (v: number) => v.toFixed(3) }] : []),
  ];

  return (
    <Panel title={<span className="flex flex-wrap items-center gap-3">
      <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: C.cyan }} />{tx('REF')} {tn(refName)}</span>
      {cmpTrace && <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: C.orange }} />{tx('CMP')} {tn(cmpName)}</span>}
    </span>} actions={<>{range && <button className={btn} onClick={() => setRange(null)}>{tx('Reset zoom')}</button>}<Tag kind="measured" /><Tag kind="derived" title={tx('Distance axis and delta')} /></>}>
      <Readout rows={rows} channels={shown} hasCmp={!!cmpTrace} />
      <ChartFigure title={tx('Telemetry channels over distance')} rows={view} columns={columns}
        note={`${tx('Distance is integrated from speed; both laps are resampled every 5 m.')}${cmpTrace ? ` ${tx('Between laps of different cars, small delta differences are not resolved: this comparison failed its validation.')}` : ''}`}>
      <div onMouseLeave={() => setCursor(null)}>
        {shown.map((c, k) => (
          <ChannelChart key={c} channel={c} data={view} cmp={!!cmpTrace} sectors={sectors} showAxis={k === shown.length - 1 && !cmpTrace} unitLabel={c === 'speed' ? (unit === 'mph' ? 'mph' : 'km/h') : undefined} />
        ))}
        {cmpTrace && <DeltaChart data={view} sectors={sectors} cmpName={cmpName} refName={refName} />}
        {cmpTrace && <p className="text-[11px] text-muted">{tx('Delta uncertainty: between laps of different cars, small differences are not resolved, because this comparison failed its validation; laps with car-data gaps are less reliable still (official sector loops, Austin and Mexico City 2026, record {0}).', { 0: MEASURED_UNCERTAINTY.alignmentRecord })}</p>}
      </div>
      </ChartFigure>
      <div className="mt-1">
        <div className="label mb-0.5">{tx('Zoom · drag the handles or the window')}</div>
        <ResponsiveContainer width="100%" height={44}>
          <LineChart title={tx('Speed trace overview for zooming')} data={rows} margin={{ top: 2, right: 8, bottom: 0, left: 44 }}>
            <Line dataKey="speed" stroke={C.muted} dot={false} isAnimationActive={false} strokeWidth={1} />
            <Brush dataKey="d" height={22} travellerWidth={8} stroke={C.cyan} fill={C.panel} startIndex={i0} endIndex={i1} tickFormatter={() => ''}
              onChange={e => { if (e.startIndex !== undefined && e.endIndex !== undefined) setRange(e.startIndex === 0 && e.endIndex === rows.length - 1 ? null : [e.startIndex, e.endIndex]); }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-[11px] text-muted">
        {tx('Distance is integrated from speed; the comparison lap is scaled to the reference lap’s length (')}{fmtDist(refTrace.length)}{cmpTrace ? tx(' vs {0}', { 0: fmtDist(cmpTrace.length) }) : ''}{tx(') and both are resampled every 5 m. Dashed lines mark the reference lap’s sector boundaries.')}
      </p>
    </Panel>
  );
}

const ChannelChart = memo(function ChannelChart({ channel, data, cmp, sectors, showAxis, unitLabel }: { channel: Channel; data: Row[]; cmp: boolean; sectors: number[]; showAxis: boolean; unitLabel?: string }) {
  const C = usePalette();
  const m = CHANNEL_META[channel];
  return (
    <div className="border-b border-line/60 last:border-0">
      <div className="label mt-1.5">{tn(m.label)}{(unitLabel ?? m.unit) ? ` · ${unitLabel ?? m.unit}` : ''}</div>
      <ResponsiveContainer width="100%" height={m.height}>
        <LineChart title={`${tx(m.label)} ${tx('over distance')}`} data={data} syncId="telemetry" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
          onMouseMove={s => setCursor(s.activeLabel != null ? Number(s.activeLabel) : null)}>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} hide={!showAxis} tick={{ fill: C.muted }} stroke={C.grid} tickFormatter={v => fmtDist(v)} />
          <YAxis width={44} domain={m.domain} tick={{ fill: C.muted }} stroke={C.grid} allowDecimals={false} />
          <Tooltip content={() => null} cursor={{ stroke: C.muted, strokeWidth: 1 }} isAnimationActive={false} />
          {sectors.map(x => <ReferenceLine key={x} x={x} stroke={C.muted} strokeDasharray="3 3" />)}
          <Line dataKey={channel} stroke={C.cyan} dot={false} isAnimationActive={false} strokeWidth={1.4} type={m.step ? 'stepAfter' : 'linear'} connectNulls />
          {cmp && <Line dataKey={`${channel}2`} stroke={C.orange} dot={false} isAnimationActive={false} strokeWidth={1.2} type={m.step ? 'stepAfter' : 'linear'} connectNulls />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
});

const DeltaChart = memo(function DeltaChart({ data, sectors, cmpName, refName }: { data: Row[]; sectors: number[]; cmpName: string; refName: string }) {
  const C = usePalette();
  return (
    <div>
      <div className="label mt-1.5"><Term k="delta">{tx('Time delta')}</Term> {tx('· s · above zero:')} {tn(cmpName)} {tx('behind')} {tn(refName)}</div>
      <ResponsiveContainer width="100%" height={110}>
        <LineChart title={tx('Time delta over distance')} data={data} syncId="telemetry" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
          onMouseMove={s => setCursor(s.activeLabel != null ? Number(s.activeLabel) : null)}>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} tick={{ fill: C.muted }} stroke={C.grid} tickFormatter={v => fmtDist(v)} />
          <YAxis width={44} tick={{ fill: C.muted }} stroke={C.grid} tickFormatter={v => Number(v).toFixed(2)} />
          <Tooltip content={() => null} cursor={{ stroke: C.muted, strokeWidth: 1 }} isAnimationActive={false} />
          <ReferenceLine y={0} stroke={C.muted} />
          {sectors.map(x => <ReferenceLine key={x} x={x} stroke={C.muted} strokeDasharray="3 3" />)}
          <Line dataKey="delta" stroke={C.text} dot={false} isAnimationActive={false} strokeWidth={1.4} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
});

/** One readout for every channel at the cursor, so the charts themselves never re-render on hover. */
function Readout({ rows, channels, hasCmp }: { rows: Row[]; channels: Channel[]; hasCmp: boolean }) {
  const C = usePalette();
  const d = useCursor();
  const r = d === null ? null : rows[Math.min(rows.length - 1, Math.round(d / 5))];
  const fmt = (c: Channel, v: number | null | undefined) => (v == null ? '—' : c === 'gear' || c === 'drs' ? String(v) : v.toFixed(c === 'speed' || c === 'rpm' ? 0 : 0));
  return (
    <div className="num mb-1 flex min-h-12 flex-wrap gap-x-5 gap-y-1 border border-line bg-panel-2 px-3 py-1.5 text-[11px]" aria-live="off">
      <div><div className="label">{tx('Distance')}</div>{r ? fmtDist(r.d) : tx('hover a chart')}</div>
      {r && channels.map(c => (
        <div key={c}>
          <div className="label">{tn(CHANNEL_META[c].label)}</div>
          <span style={{ color: C.cyan }}>{fmt(c, r[c])}</span>{hasCmp && <> / <span style={{ color: C.orange }}>{fmt(c, r[`${c}2`])}</span></>}
        </div>
      ))}
      {r && hasCmp && <div><div className="label">{tx('Delta')}</div>{r.delta == null ? '—' : delta(r.delta)}</div>}
    </div>
  );
}

function buildReport(b: SessionBasics, refLap: Lap, cmpLap: Lap | null, refName: string, cmpName: string, ref: LapTrace, cmp: LapTrace | null, C: { cyan: string; orange: string; text: string }) {
  const c = compareLaps(ref, cmp, 5);
  const sectors = (l: Lap) => [l.duration_sector_1, l.duration_sector_2, l.duration_sector_3];
  const findings: { text: string; kind: 'measured' | 'derived' }[] = [
    { text: `${refName} lap time ${lapTime(refLap.lap_duration)}.`, kind: 'measured' },
    { text: `Reference lap length ${num(ref.length, 0)} m (integrated from speed).`, kind: 'derived' },
  ];
  if (cmpLap && c.delta) {
    findings.push({ text: `${cmpName} lap time ${lapTime(cmpLap.lap_duration)} (${delta((cmpLap.lap_duration ?? 0) - (refLap.lap_duration ?? 0))} vs reference).`, kind: 'measured' });
    const dmax = Math.max(...(c.delta.filter(v => v !== null) as number[])), dmin = Math.min(...(c.delta.filter(v => v !== null) as number[]));
    findings.push({ text: dmin < 0
      ? `Along the lap ${cmpName} was at most ${delta(dmax)} s behind and at most ${delta(-dmin)} s ahead.`
      : `${cmpName} was behind at every point of the lap, by up to ${delta(dmax)} s.`, kind: 'derived' });
  }
  return {
    type: 'telemetry' as const, title: tx('Telemetry · {0}{1}', { 0: refName, 1: cmpLap ? ` vs ${cmpName}` : '' }), championship: 'f1' as const,
    season: b.session.year, event: b.event, circuit: b.session.circuit_short_name, session: b.session.session_name,
    sources: ['OpenF1 car_data, laps'], link: window.location.hash,
    params: { Reference: refName, Comparison: cmpLap ? cmpName : 'none', Grid: '5 m', Alignment: 'comparison scaled to reference length' },
    findings,
    tables: [{
      title: tx('Lap and sector times'), kind: 'measured' as const, columns: ['Lap', 'Lap time', 'S1', 'S2', 'S3', 'Speed trap'],
      rows: [refLap, cmpLap].filter((l): l is Lap => !!l).map((l, i) => [i ? cmpName : refName, lapTime(l.lap_duration), ...sectors(l).map(lapTime), l.st_speed ?? '—']),
    }],
    charts: [
      { title: tx('Speed'), kind: 'measured' as const, x: 'Distance (m)', unit: 'km/h', series: [
        { name: refName, color: C.cyan, points: thin(c.grid.map((d, i) => [d, c.ref.speed[i] ?? 0] as [number, number])) },
        ...(c.cmp ? [{ name: cmpName, color: C.orange, points: thin(c.grid.map((d, i) => [d, c.cmp!.speed[i] ?? 0] as [number, number])) }] : []),
      ] },
      ...(c.delta ? [{ title: tx('Time delta'), kind: 'derived' as const, x: 'Distance (m)', unit: 's', series: [{ name: `${cmpName} − ${refName}`, color: C.text, points: thin(c.grid.map((d, i) => [d, c.delta![i] ?? 0] as [number, number])) }] }] : []),
    ],
    notes: '',
  };
}
