import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { href, setQuery, useRoute } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { ReportButton, thin } from '../../components/ReportButton.tsx';
import { ChampionshipSwitch, DriverSelect, F1SessionPicker, LapSelect, ToolLayout, useParams, WecUnavailable } from '../../components/ToolKit.tsx';
import { Async, btn, DataTable, PageHeader, Panel, Select, SourceNote, Tag, Unavailable } from '../../components/ui.tsx';
import { ConfigBar, Limitations, ModelInfoButton, WorkflowStatus } from '../../components/Engineering.tsx';
import { DataChecks, DistanceCharts, ManualSections, NotAvailable, sessionLabel, SLOT_COLOURS, ThresholdEditor, useCircuitSessions, type Row } from '../../components/EngineeringKit.tsx';
import { MapPanel } from './Track.tsx';
import { sessionBasics, type SessionBasics } from '../../data/f1/f1.ts';
import { byDriver, fastestLap } from '../../data/f1/laps.ts';
import { cornerInputs, createReport, defaultLap } from '../../data/reproduce.ts';
import { classify, compareCorner, CORNER_DEFAULTS, cornerConfig, cornerParams, speedLoss, type CornerConfig, type CornerMetrics, type Section } from '../../analysis/corners.ts';
import { cornerAnalysis, cornerSourceCheck, lapPoints, parseManual, telemetryChecks, type Check, type CornerInputs } from '../../analysis/engineering.ts';
import { MEASURED_UNCERTAINTY, model } from '../../analysis/models.ts';
import { delta, num } from '../../lib/format.ts';
import { distUnit, distVal, fmtDist, fmtSpeed, speedUnit, speedVal } from '../../lib/units.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

export default function Corners() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Corner Analysis')} subtitle={tx('Entry, apex and exit metrics through each corner, and corner-by-corner comparison of two laps')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'validated', 'reviewed', 'compared']} />
      {p.c === 'wec' ? (
        <ToolLayout left={<ChampionshipSwitch />} center={<Panel title={tx('Corner analysis')}><NotAvailable reason="WEC publishes no car telemetry or position data." /><WecUnavailable what={tx('car telemetry')} /></Panel>} />
      ) : p.s ? <F1Corners session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Corner analysis')}><Unavailable>{tx('Select a season and session.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

function F1Corners({ session }: { session: number }) {
  const basics = useAsync(sig => sessionBasics(session, sig), [session]);
  return <Async state={basics} label={tx('Loading session laps…')}>{b => <Workspace b={b} />}</Async>;
}

type Metric = { key: string; label: string; unit: 'speed' | 'dist' | 's' | 'm/s²' | ''; kind: 'measured' | 'derived'; def: string; get: (m: CornerMetrics) => number | string | null };
const B = (m: CornerMetrics) => (typeof m.brake === 'object' ? m.brake : null);
const T = (m: CornerMetrics) => (typeof m.throttle === 'object' ? m.throttle : null);
const brakeState = (m: CornerMetrics) => (m.brake === 'no channel' ? 'DATA UNAVAILABLE' : 'no braking');
const thrState = (m: CornerMetrics) => (m.throttle === 'no channel' ? 'DATA NOT AVAILABLE' : m.throttle === 'no lift' ? 'no lift' : 'not reached');
const METRICS: Metric[] = [
  { key: 'entry', label: 'Entry speed', unit: 'speed', kind: 'measured', def: 'Speed interpolated at the section entry (apex minus the entry offset).', get: m => m.entrySpeed },
  { key: 'min', label: 'Minimum speed', unit: 'speed', kind: 'measured', def: 'Lowest speed sample between entry and exit.', get: m => m.minSpeed },
  { key: 'apex', label: 'Apex position', unit: 'dist', kind: 'derived', def: 'Distance of the lowest-speed sample on the reference distance axis.', get: m => m.apex },
  { key: 'exit', label: 'Exit speed', unit: 'speed', kind: 'measured', def: 'Speed interpolated at the section exit (apex plus the exit offset).', get: m => m.exitSpeed },
  { key: 'gear', label: 'Lowest gear', unit: '', kind: 'measured', def: 'Lowest gear sample in the section.', get: m => m.gear },
  { key: 'bsrc', label: 'Braking data', unit: '', kind: 'derived', def: 'MEASURED BRAKE INPUT: from the validated on/off brake channel. ESTIMATED BRAKING: from the speed trace (deceleration of at least 8 m/s² over two or more sample intervals) when no usable brake channel exists. DATA UNAVAILABLE: neither.', get: m => (B(m)?.source === 'measured' ? 'MEASURED BRAKE INPUT' : B(m)?.source === 'estimated' ? 'ESTIMATED BRAKING' : brakeState(m)) },
  { key: 'bstart', label: 'Braking start', unit: 'dist', kind: 'derived', def: 'First sample of the last braking run (brake-on, or estimated from deceleration) that starts before the apex and reaches into the brake window.', get: m => B(m)?.start ?? brakeState(m) },
  { key: 'bbefore', label: 'Braking start before apex', unit: 'dist', kind: 'derived', def: 'Apex position minus braking start.', get: m => B(m)?.beforeApex ?? brakeState(m) },
  { key: 'bdur', label: 'Braking duration', unit: 's', kind: 'derived', def: 'Time from the first to the last brake-on sample of that run.', get: m => B(m)?.duration ?? brakeState(m) },
  { key: 'decel', label: 'Mean deceleration (estimated braking)', unit: 'm/s²', kind: 'derived', def: 'ESTIMATED BRAKING: speed drop over the braking run / 3.6 / its duration, when it lasts at least 0.3 s. Never a brake-pressure measurement (OpenF1 has none).', get: m => B(m)?.decel ?? brakeState(m) },
  { key: 'bres', label: 'Braking point resolution', unit: 'dist', kind: 'derived', def: 'Distance between the braking-start sample and the sample before it: the braking point is known to about this precision.', get: m => B(m)?.resolution ?? brakeState(m) },
  { key: 'ton', label: 'Throttle application point', unit: 'dist', kind: 'derived', def: 'First crossing of the throttle-on level after the lowest throttle in the corner.', get: m => T(m)?.on ?? thrState(m) },
  { key: 'tfull', label: 'Full throttle point', unit: 'dist', kind: 'derived', def: 'First crossing of the full-throttle level after the application point, searched past the exit.', get: m => T(m)?.full ?? thrState(m) },
  { key: 'ttf', label: 'Time to full throttle', unit: 's', kind: 'derived', def: 'Time from the throttle application point to the full-throttle point.', get: m => T(m)?.timeToFull ?? thrState(m) },
  { key: 'time', label: 'Time through corner', unit: 's', kind: 'derived', def: 'Elapsed time at the exit minus at the entry.', get: m => m.time },
  { key: 'len', label: 'Distance through corner', unit: 'dist', kind: 'derived', def: 'Exit minus entry distance (the same section for both laps).', get: m => m.length },
  { key: 'accel', label: 'Acceleration, apex to exit', unit: 'm/s²', kind: 'derived', def: '(exit speed − minimum speed) / 3.6 / time from apex to exit.', get: m => m.accel },
];
/** How each value was obtained (0.7). Minimum speed and gear are sample values; braking intensity is never a pressure measurement. */
export type MetricClass = 'DIRECTLY MEASURED' | 'DERIVED FROM MEASURED DATA' | 'ESTIMATED' | 'UNAVAILABLE';
function classOf(metric: Metric, m: CornerMetrics): MetricClass {
  const v = metric.get(m);
  if (v === null || v === 'DATA UNAVAILABLE' || v === 'DATA NOT AVAILABLE') return 'UNAVAILABLE';
  if (metric.key === 'min' || metric.key === 'gear') return 'DIRECTLY MEASURED';
  if (metric.key === 'decel') return 'ESTIMATED';
  if (['bsrc', 'bstart', 'bbefore', 'bdur', 'bres'].includes(metric.key) && B(m)?.source === 'estimated') return 'ESTIMATED';
  return 'DERIVED FROM MEASURED DATA';
}
const fmt = (v: number | string | null, unit: Metric['unit']) => (v === null ? '—' : typeof v === 'string' ? tx(v) : unit === 'speed' ? fmtSpeed(v) : unit === 'dist' ? fmtDist(v) : unit === 's' ? `${v.toFixed(3)} s` : unit === 'm/s²' ? `${v.toFixed(1)} m/s²` : String(v));
const unitLabel = (u: Metric['unit']) => (u === 'speed' ? speedUnit() : u === 'dist' ? distUnit() : u);
const fmtNum = (v: number | string | null, unit: Metric['unit']) => (v === null ? '—' : typeof v === 'string' ? tx(v) : unit === 'speed' ? num(speedVal(v), 0) : unit === 'dist' ? num(distVal(v), 0) : unit === 's' ? v.toFixed(3) : unit === 'm/s²' ? v.toFixed(1) : String(v));
const fmtDelta = (a: number | string | null, b: number | string | null, unit: Metric['unit']) =>
  typeof a !== 'number' || typeof b !== 'number' ? '—' : unit === 'speed' ? `${delta(speedVal(b - a), 1)} ${speedUnit()}` : unit === 'dist' ? `${delta(distVal(b - a), 1)} ${distUnit()}` : unit === 's' ? `${delta(b - a)} s` : unit === 'm/s²' ? `${delta(b - a, 1)} m/s²` : delta(b - a, 0);

function Workspace({ b }: { b: SessionBasics }) {
  const p = useParams();
  const { query } = useRoute();
  const C = usePalette();
  const s = b.session.session_key;
  const best = fastestLap(b.laps)?.driver_number ?? null;
  const d = p.d ?? best;
  const l = d !== null ? p.l ?? defaultLap(b.laps, d) : null;
  const s2 = Number(query.get('s2')) || s;
  const sessions = useCircuitSessions(b.session.circuit_key);
  const b2 = useAsync(sig => (s2 !== s ? sessionBasics(s2, sig) : Promise.resolve(b)), [s2]);
  const laps2 = b2.data?.laps ?? [];
  const d2 = p.d2, l2 = d2 !== null ? p.l2 ?? defaultLap(laps2, d2) : null;
  const cfg = cornerConfig(k => query.get(k));
  const man = query.get('man') ?? '';
  const data = useAsync(() => (d !== null && l !== null && (d2 === null || b2.data) ? cornerInputs(s, d, l, d2, l2, s2 !== s ? s2 : null) : Promise.resolve(null)), [s, d, l, d2, l2, s2, !!b2.data]);
  const cfgKey = JSON.stringify(cfg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const a = useMemo(() => (data.data ? cornerAnalysis(data.data, cfg, parseManual(man)) : null), [data.data, man, cfgKey]);
  const acr = (bb: SessionBasics | undefined, n: number | null) => bb?.drivers.find(x => x.driver_number === n)?.name_acronym ?? String(n);
  const refName = l !== null ? `${acr(b, d)} L${l}` : '';
  const other = b2.data && s2 !== s ? ` (${b2.data.session.year} ${b2.data.session.session_name})` : '';
  const cmpName = d2 !== null && l2 !== null ? `${acr(b2.data, d2)} L${l2}${other}` : '';
  const sections = a?.sections ?? [];
  const k = Math.max(0, sections.findIndex(x => x.id === query.get('corner')));
  const sec = sections[k] ?? null;
  const effective = { season: String(b.session.year), s: String(s), d: d !== null ? String(d) : '', l: l !== null ? String(l) : '', d2: d2 !== null ? String(d2) : '', l2: l2 !== null ? String(l2) : '', s2: s2 !== s ? String(s2) : '', corner: sec?.id ?? '', man, ...cornerParams(cfg) };

  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center gap-2"><span className="inline-block h-0.5 w-4" style={{ background: C.map(SLOT_COLOURS[0]) }} /><span className="label">{tx('Reference lap')}</span></div>
        <DriverSelect label={tx('Driver')} drivers={b.drivers} value={d} onChange={v => setQuery({ d: v, l: null })} />
        {d !== null && <LapSelect label={tx('Lap')} laps={byDriver(b.laps, d)} value={l} onChange={v => setQuery({ l: v })} />}
      </div>
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center gap-2"><span className="inline-block h-0.5 w-4" style={{ background: C.map(SLOT_COLOURS[1]) }} /><span className="label">{tx('Comparison lap')}</span></div>
        <Select label={tx('Session (same circuit)')} value={s2} options={sessions.map(x => ({ value: x.session_key, label: sessionLabel(x) }))} onChange={v => setQuery({ s2: v === s ? null : v, d2: null, l2: null })} />
        {b2.data && <DriverSelect label={tx('Driver')} drivers={b2.data.drivers} value={d2} allowNone onChange={v => setQuery({ d2: v, l2: null })} />}
        {b2.data && d2 !== null && <LapSelect label={tx('Lap')} laps={byDriver(laps2, d2)} value={l2} onChange={v => setQuery({ l2: v })} />}
      </div>
      <ManualSections />
      <ThresholdEditor />
      <ConfigBar type="corners" params={effective} />
    </>
  );

  const center = (
    <Async state={data} label={tx('Loading position and car data…')}>
      {inp => {
        if (!inp || !a) return <Panel title={tx('Corner analysis')}><NotAvailable reason={d === null ? 'No timed laps in this session.' : 'OpenF1 has too few car-data samples for the reference lap.'} /></Panel>;
        return <Center b={b} inp={inp} a={a} sec={sec} k={k} refName={refName} cmpName={cmpName} cfg={cfg} C={C} sameSession={s2 === s} />;
      }}
    </Async>
  );

  const right = data.data && a && (
    <Right b={b} inp={data.data} a={a} sec={sec} refName={refName} cmpName={cmpName} cfg={cfg} effective={effective} C={C} other={b2.data && s2 !== s ? b2.data : null} />
  );
  return <ToolLayout left={left} center={center} right={right || undefined} />;
}

type Analysis = NonNullable<ReturnType<typeof cornerAnalysis>>;

function windowRows(a: Analysis, sec: Section | null): Row[] {
  const g = a.grid, lo = sec ? sec.entry - 100 : 0, hi = sec ? sec.exit + 100 : Infinity;
  return g.grid.map((x, i) => ({ x, i })).filter(({ x }) => x >= lo && x <= hi).map(({ x, i }) => ({
    d: x,
    speed_0: g.ref.speed[i], throttle_0: g.ref.throttle[i], brake_0: g.ref.brake[i], gear_0: g.ref.gear[i],
    ...(g.cmp ? { speed_1: g.cmp.speed[i], throttle_1: g.cmp.throttle[i], brake_1: g.cmp.brake[i], gear_1: g.cmp.gear[i], delta_1: g.delta![i] } : {}),
  }));
}

function Center({ b, inp, a, sec, k, refName, cmpName, cfg, C, sameSession }: { b: SessionBasics; inp: CornerInputs; a: Analysis; sec: Section | null; k: number; refName: string; cmpName: string; cfg: CornerConfig; C: ReturnType<typeof usePalette>; sameSession: boolean }) {
  const pts = lapPoints(inp.ref.lap, inp.ref.loc);
  const go = (i: number) => setQuery({ corner: a.sections[(i + a.sections.length) % a.sections.length].id });
  const rm = sec ? a.refMetrics[k] : null, cm = sec ? a.cmpMetrics?.[k] ?? null : null;
  const series = [{ key: '0', name: refName, color: SLOT_COLOURS[0] }, ...(a.cmp ? [{ key: '1', name: cmpName, color: SLOT_COLOURS[1] }] : [])];
  const tele = sec ? href('/tools/telemetry', { c: 'f1', season: b.session.year, s: b.session.session_key, d: inp.ref.lap.driver_number, l: inp.ref.lap.lap_number, ...(inp.cmp && sameSession ? { d2: inp.cmp.lap.driver_number, l2: inp.cmp.lap.lap_number } : {}), from: Math.max(0, Math.round(sec.entry - 100)), to: Math.round(sec.exit + 100) }) : null;
  return (
    <>
      {pts.length > 20 ? (
        <MapPanel b={b} d={{ circuit: inp.corners ? { rotation: inp.rotation ?? 0, corners: inp.corners.map(c => ({ ...c, angle: c.angle ?? 0 })) } : null, ref: { lap: inp.ref.lap, pts, trace: a.ref }, cmp: null }}
          overlay="corner" corner={null} refName={refName} cmpName="" highlight={sec ? [sec.entry, sec.exit] : null} selected={sec?.id ?? null} onSelect={id => setQuery({ corner: id })} />
      ) : <Panel title={tx('Circuit map')}><NotAvailable reason="OpenF1 has no usable position data for this lap, so the map and published corners cannot be shown. Manual sections still work." /></Panel>}
      {!a.sections.length ? (
        <Panel title={tx('Corners')}><NotAvailable reason={inp.corners ? 'Published corners could not be placed on this lap (no position data).' : 'No published corner positions for this circuit (MultiViewer). Enter manual sections on the left.'} /></Panel>
      ) : sec && rm && (
        <Panel title={<span className="flex flex-wrap items-center gap-2">{tx('Corner')} <span className="num">{sec.label}</span>{classify(rm, cfg).map(c => <span key={c} className="num border border-line px-1 text-[10px] normal-case">{tx(c)}</span>)}</span>}
          actions={<>
            <button className={btn} aria-label={tx('Previous corner')} onClick={() => go(k - 1)}><ChevronLeft size={14} /></button>
            <Select label={tx('Corner')} value={sec.id} options={a.sections.map(x => ({ value: x.id, label: `${x.label}${x.source === 'manual' ? ' (manual)' : ''}` }))} onChange={v => setQuery({ corner: v })} />
            <button className={btn} aria-label={tx('Next corner')} onClick={() => go(k + 1)}><ChevronRight size={14} /></button>
            <Tag kind="measured" /><Tag kind="derived" title={tx('Distance axis, markers and delta')} />
          </>}>
          <p className="num mb-1 text-[11px] text-muted">{tx('Entry {0} · apex {1} · exit {2} (reference lap)', { 0: fmtDist(sec.entry), 1: fmtDist(sec.apex), 2: fmtDist(sec.exit) })}{cm?.apex != null ? tx(' · comparison apex {0}', { 0: fmtDist(cm.apex) }) : ''}</p>
          <DistanceCharts syncId="corner" rows={windowRows(a, sec)} series={series} channels={['speed', 'throttle', 'brake', 'gear']}
            lines={[{ x: sec.entry, color: C.muted, label: tx('entry') }, { x: sec.apex, color: SLOT_COLOURS[0], label: tx('apex') }, ...(cm?.apex != null ? [{ x: cm.apex, color: SLOT_COLOURS[1] }] : []), { x: sec.exit, color: C.muted, label: tx('exit') }]}
            delta={a.cmp ? [{ key: '1', name: `${cmpName} − ${refName}`, color: C.text }] : []} />
          {tele && <p className="mt-2 text-[12px]"><a className="text-cyan underline" href={tele}>{tx('Open this corner in Telemetry Analysis')}</a>{inp.cmp && !sameSession ? tx(' (reference lap only: the telemetry tool compares laps of one session)') : ''}</p>}
        </Panel>
      )}
      {a.sections.length > 0 && <CornerTable a={a} cfg={cfg} selected={sec?.id ?? null} />}
    </>
  );
}

function CornerTable({ a, cfg, selected }: { a: Analysis; cfg: CornerConfig; selected: string | null }) {
  const rows = a.sections.map((s, k) => ({ s, r: a.refMetrics[k], c: a.cmpMetrics?.[k] ?? null }));
  const cmp = !!a.cmpMetrics;
  return (
    <Panel title={tx('Corner by corner')} actions={<Tag kind="derived" />} bodyClass="p-0">
      <DataTable caption={tx('Corner by corner')} rows={rows} rowKey={x => x.s.id}
        columns={[
          { key: 'n', label: tx('Corner'), render: x => <button className={`num underline-offset-2 hover:underline ${x.s.id === selected ? 'text-lime' : ''}`} onClick={() => setQuery({ corner: x.s.id })}>{x.s.label}</button>, sort: x => x.s.apex },
          { key: 'cls', label: tx('Classes'), render: x => classify(x.r, cfg).map(c => tx(c)).join(', ') || '—', className: 'whitespace-normal min-w-[150px]' },
          { key: 'min', label: tx('Min {0}', { 0: speedUnit() }), render: x => num(speedVal(x.r.minSpeed), 0), sort: x => x.r.minSpeed, mono: true, align: 'right' },
          ...(cmp ? [{ key: 'min2', label: tx('Cmp min {0}', { 0: speedUnit() }), render: (x: typeof rows[number]) => num(speedVal(x.c?.minSpeed ?? null), 0), mono: true, align: 'right' as const }] : []),
          { key: 't', label: tx('Time s'), render: x => num(x.r.time, 3), sort: x => x.r.time, mono: true, align: 'right' },
          ...(cmp ? [
            { key: 't2', label: tx('Cmp time s'), render: (x: typeof rows[number]) => num(x.c?.time ?? null, 3), mono: true, align: 'right' as const },
            { key: 'dt', label: tx('Δ s'), render: (x: typeof rows[number]) => { const v = x.c ? compareCorner(x.r, x.c).time : null; return v === null ? '—' : <span className={v > 0 ? 'text-red' : 'text-lime'}>{delta(v)}</span>; }, sort: (x: typeof rows[number]) => (x.c ? compareCorner(x.r, x.c).time : null), mono: true, align: 'right' as const },
            { key: 'bl', label: tx('Brakes later'), render: (x: typeof rows[number]) => { const v = x.c ? compareCorner(x.r, x.c).brakeLater : null; return v === null ? '—' : `${delta(distVal(v), 0)} ${distUnit()}`; }, mono: true, align: 'right' as const },
          ] : []),
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Δ = comparison − reference over the same section; positive time = comparison slower; "brakes later" positive = comparison starts braking later. Click a corner to inspect it.')}</p>
    </Panel>
  );
}

function Right({ b, inp, a, sec, refName, cmpName, cfg, effective, C, other }: { b: SessionBasics; inp: CornerInputs; a: Analysis; sec: Section | null; refName: string; cmpName: string; cfg: CornerConfig; effective: Record<string, string>; C: ReturnType<typeof usePalette>; other: SessionBasics | null }) {
  const k = sec ? a.sections.indexOf(sec) : -1;
  const rm = k >= 0 ? a.refMetrics[k] : null, cm = k >= 0 ? a.cmpMetrics?.[k] ?? null : null;
  const loss = sec && a.cmp ? speedLoss(a.grid.grid, a.grid.ref.speed, a.grid.cmp!.speed, sec) : null;
  const checks: Check[] = [
    ...telemetryChecks([{ name: refName, samples: inp.ref.samples, trace: a.ref, lap: inp.ref.lap, session: inp.ref.session }, ...(inp.cmp ? [{ name: cmpName, samples: inp.cmp.samples, trace: a.cmpRaw, lap: inp.cmp.lap, session: inp.cmp.session }] : [])]),
    other ? (other.session.circuit_key !== b.session.circuit_key ? { check: 'Session compatibility', status: 'fail' as const, detail: 'Different circuits.' }
      : { check: 'Session compatibility', status: 'warn' as const, detail: `Comparison from ${other.session.year} ${other.session.session_name}: same circuit${other.session.year !== b.session.year ? ', different season (layout, cars and tyres may differ)' : ''}${other.session.session_type !== b.session.session_type ? ', different session type (fuel and tyres differ)' : ''}.` })
      : { check: 'Session compatibility', status: 'pass' as const, detail: 'Both laps from the same session.' },
    ...cornerSourceCheck(inp, a.sections),
  ];
  const statements = sec && rm ? findings(sec, rm, cm, refName, cmpName) : [];
  return (
    <>
      {sec && rm && (
        <Panel title={tx('Corner {0} metrics', { 0: sec.label })} bodyClass="p-0">
          <div className="overflow-x-auto"><table className="w-full text-[12px] [overflow-wrap:anywhere]">
            <caption className="sr-only">{tx('Corner metrics')}</caption>
            <thead><tr className="border-b border-line"><th className="label px-2 py-1 text-left">{tx('Metric')}</th><th className="label px-2 text-right" style={{ color: C.map(SLOT_COLOURS[0]) }}>{tx('REF')}</th>{cm && <th className="label px-2 text-right" style={{ color: C.map(SLOT_COLOURS[1]) }}>{tx('CMP')}</th>}{cm && <th className="label px-2 text-right">{tx('Δ')}</th>}</tr></thead>
            <tbody>
              {METRICS.map(m => (
                <tr key={m.key} className="border-b border-line/50" title={tx(m.def)}>
                  <th scope="row" className="px-2 py-1 text-left font-normal">{tx(m.label)}{m.unit && <span className="text-muted"> · {unitLabel(m.unit)}</span>}
                    <span className="block text-[10px] text-muted">{tx(classOf(m, rm))}{cm && classOf(m, cm) !== classOf(m, rm) ? ` / ${tx(classOf(m, cm))}` : ''}</span></th>
                  <td className="num px-2 text-right">{fmtNum(m.get(rm), m.unit)}</td>
                  {cm && <td className="num px-2 text-right">{fmtNum(m.get(cm), m.unit)}</td>}
                  {cm && <td className="num px-2 text-right">{fmtDelta(m.get(rm), m.get(cm), m.unit).replace(/ [^ ]+$/, '')}</td>}
                </tr>
              ))}
              {loss && <tr><th scope="row" className="px-2 py-1 text-left font-normal">{tx('Speed difference (mean / largest loss)')}</th><td className="num px-2 text-right" colSpan={3}>{delta(speedVal(loss.mean), 1)} / {delta(speedVal(loss.worst), 1)} {speedUnit()}</td></tr>}
            </tbody>
          </table></div>
          <details className="px-3 py-2 text-[11px] text-muted">
            <summary className="cursor-pointer">{tx('How each metric is calculated')}</summary>
            <p className="mt-1">{tx('Under each metric: DIRECTLY MEASURED (a sample value of a measured channel), DERIVED FROM MEASURED DATA (calculated from measured channels, e.g. interpolated or located on the integrated distance axis), ESTIMATED (inferred where no measurement exists; braking intensity is never a brake-pressure measurement), UNAVAILABLE (the channel is missing). The speed-derived braking estimate failed its real-data validation (Model Validation).')}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">{METRICS.map(m => <li key={m.key}><span className="text-text">{tx(m.label)}</span>: {tx(m.def)}</li>)}<li><span className="text-text">{tx('Speed difference')}</span>: {tx('comparison minus reference speed on the 5 m grid inside the section.')}</li></ul>
          </details>
        </Panel>
      )}
      <DataChecks checks={checks} params={effective} />
      <Panel title={tx('Classification method')}>
        <p className="text-[12px]">{tx('Minimum speed below {0} km/h: slow; below {1} km/h: medium-speed; otherwise high-speed. Heavy braking zone: at least {2} km/h scrubbed from braking start to apex. Acceleration zone: at least {3} km/h gained from apex to exit.', { 0: cfg.slowMax, 1: cfg.fastMin, 2: cfg.heavyBrake, 3: cfg.accelGain })}</p>
        <p className="mt-1 text-[11px] text-muted">{JSON.stringify(cfg) === JSON.stringify(CORNER_DEFAULTS) ? tx('Default thresholds.') : tx('Custom thresholds (see the left panel).')} {tx('Classes come from the reference lap.')}</p>
        <SourceNote source="openf1" detail={inp.corners ? tx('car_data, location · corners from MultiViewer ({0} layout)', { 0: inp.layoutYear ?? '—' }) : tx('car_data, location')} />
      </Panel>
      <Limitations ids={['corner-analysis', 'telemetry-quality']} />
      <ModelInfoButton id="corner-analysis" />
      <ReportButton disabled={!sec} create={() => createReport({
        analysis: 'corners', params: effective, inputs: inp, assumptions: model('corner-analysis')!.assumptions, warnings: checks.filter(c => c.status !== 'pass').map(c => `${c.check}: ${c.detail}`),
        snapshot: { name: `${b.event} ${b.session.year} ${b.session.session_name} · corners · ${refName}${cmpName ? ` vs ${cmpName}` : ''}`, championship: 'f1', source: 'OpenF1 laps + car_data + location, MultiViewer corners', season: b.session.year, event: b.event, session: b.session.session_name, endpoints: ['laps', 'car_data', 'location'], fields: ['lap', 'samples', 'loc', 'corners'], records: inp.ref.samples.length + (inp.cmp?.samples.length ?? 0) + inp.ref.loc.length },
        presentation: canonicalReport(() => reportOf(b, a, sec!, refName, cmpName, cfg, statements.length ? findings(sec!, rm!, cm, refName, cmpName) : [], inp, C)),
      })} />
    </>
  );
}

function findings(sec: Section, r: CornerMetrics, c: CornerMetrics | null, refName: string, cmpName: string): { text: string; kind: 'measured' | 'derived' | 'estimated' }[] {
  const out: { text: string; kind: 'measured' | 'derived' | 'estimated' }[] = [];
  const line = (n: string, m: CornerMetrics) => `${n} at ${sec.label}: entry ${fmtSpeed(m.entrySpeed)}, minimum ${fmtSpeed(m.minSpeed)}${m.apex !== null ? ` at ${fmtDist(m.apex)}` : ''}, exit ${fmtSpeed(m.exitSpeed)}.`;
  out.push({ text: line(refName, r), kind: 'measured' });
  if (c) {
    out.push({ text: line(cmpName, c), kind: 'measured' });
    const x = compareCorner(r, c);
    if (x.time !== null) out.push({ text: `${cmpName} is ${Math.abs(x.time).toFixed(3)} s ${x.time > 0 ? 'slower' : 'faster'} than ${refName} through ${sec.label} (${fmtDist(sec.exit - sec.entry)} section).`, kind: 'derived' });
    if (x.brakeLater !== null) out.push({ text: `${cmpName} starts braking ${fmtDist(Math.abs(x.brakeLater))} ${x.brakeLater > 0 ? 'later' : 'earlier'} than ${refName} (braking points are known to about one sample spacing).`, kind: 'derived' });
  }
  if (r.brake === 'no channel') out.push({ text: 'Braking metrics: DATA UNAVAILABLE (no brake channel).', kind: 'derived' });
  else if (typeof r.brake === 'object' && r.brake.source === 'estimated') out.push({ text: `Braking at ${sec.label} is ESTIMATED BRAKING from the speed trace (no validated brake channel). This estimate failed its validation: too few starts were close to the measured braking point, and the large errors were mostly early starts where the driver lifts or coasts (record ${MEASURED_UNCERTAINTY.brakingRecord}).`, kind: 'estimated' });
  return out;
}

function reportOf(b: SessionBasics, a: Analysis, sec: Section, refName: string, cmpName: string, cfg: CornerConfig, find: { text: string; kind: 'measured' | 'derived' | 'estimated' }[], inp: CornerInputs, C: { cyan: string; orange: string; text: string }) {
  const k = a.sections.indexOf(sec), r = a.refMetrics[k], c = a.cmpMetrics?.[k] ?? null;
  const rows = windowRows(a, sec);
  const channels = (x: { samples: { speed: number | null; throttle: number | null; brake: number | null; n_gear: number | null; rpm: number | null; drs: number | null }[] }) =>
    (['speed', 'throttle', 'brake', 'n_gear', 'rpm', 'drs'] as const).filter(ch => x.samples.some(sm => sm[ch] !== null)).join(', ') || 'none';
  return {
    type: 'corners' as const, title: `Corner analysis · ${sec.label} · ${refName}${cmpName ? ` vs ${cmpName}` : ''}`, championship: 'f1' as const,
    season: b.session.year, event: b.event, circuit: b.session.circuit_short_name, session: b.session.session_name,
    sources: ['OpenF1 car_data, laps, location', inp.corners ? `MultiViewer corners (${inp.layoutYear} layout)` : 'Manual sections'], link: window.location.hash,
    params: { Reference: refName, Comparison: cmpName || 'none', Corner: sec.label, Section: `${fmtDist(sec.entry)}–${fmtDist(sec.exit)}`, 'Corner source': sec.source === 'map' ? 'published (MultiViewer)' : 'manual', Thresholds: Object.entries(cfg).map(([kk, v]) => `${kk} ${v}`).join(', ') },
    findings: find,
    tables: [
      { title: `Corner ${sec.label} metrics`, kind: 'derived' as const, columns: ['Metric', refName, ...(c ? [cmpName, 'Δ'] : [])], rows: METRICS.map(m => [m.label, fmt(m.get(r), m.unit), ...(c ? [fmt(m.get(c), m.unit), fmtDelta(m.get(r), m.get(c), m.unit)] : [])]) },
      { title: 'Corner by corner', kind: 'derived' as const, columns: ['Corner', 'Classes', 'Ref min (km/h)', 'Ref time (s)', ...(a.cmpMetrics ? ['Cmp time (s)', 'Δ (s)'] : [])],
        rows: a.sections.map((x, i) => [x.label, classify(a.refMetrics[i], cfg).join(', ') || '—', num(a.refMetrics[i].minSpeed, 0), num(a.refMetrics[i].time, 3), ...(a.cmpMetrics ? [num(a.cmpMetrics[i].time, 3), num(compareCorner(a.refMetrics[i], a.cmpMetrics[i]).time, 3)] : [])]) },
      { title: 'Available telemetry channels', kind: 'measured' as const, columns: ['Lap', 'Channels'], rows: [[refName, channels(inp.ref)], ...(inp.cmp ? [[cmpName, channels(inp.cmp)]] : [])] },
      { title: 'Data limitations', kind: 'note' as const, columns: ['Limitation'], rows: [...model('corner-analysis')!.limitations.map(x => [x]), ...(r.brake === 'no channel' ? [['No brake channel: braking metrics are not available.']] : [])] },
    ],
    charts: [
      { title: `Speed through ${sec.label}`, kind: 'measured' as const, x: 'Distance (m)', unit: 'km/h', series: [
        { name: refName, color: C.cyan, points: thin(rows.map(x => [x.d, x.speed_0 ?? 0] as [number, number])) },
        ...(c ? [{ name: cmpName, color: C.orange, points: thin(rows.map(x => [x.d, x.speed_1 ?? 0] as [number, number])) }] : []),
      ] },
      ...(c ? [{ title: `Time delta through ${sec.label}`, kind: 'derived' as const, x: 'Distance (m)', unit: 's', series: [{ name: `${cmpName} − ${refName}`, color: C.text, points: thin(rows.map(x => [x.d, x.delta_1 ?? 0] as [number, number])) }] }] : []),
    ],
    notes: '',
  };
}
