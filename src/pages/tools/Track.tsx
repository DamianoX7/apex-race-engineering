import { useMemo } from 'react';
import { setQuery } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { ChampionshipSwitch, DriverSelect, F1SessionPicker, LapSelect, ToolLayout, useParams, WecUnavailable } from '../../components/ToolKit.tsx';
import { Async, DataTable, PageHeader, Panel, Select, SourceNote, Stat, Tag, Unavailable } from '../../components/ui.tsx';
import { sessionBasics, type SessionBasics } from '../../data/f1/f1.ts';
import { byDriver, fastestLap } from '../../data/f1/laps.ts';
import { trackSource } from '../../data/sources/trackSource.ts';
import { lapWindow, openf1, type Lap } from '../../data/f1/openf1.ts';
import { delta, ms, num } from '../../lib/format.ts';
import { distUnit, distVal, fmtDist, fmtSpeed, speedUnit, speedVal } from '../../lib/units.ts';
import { compareLaps, distanceAt, interp, lapTrace, type LapTrace } from '../../lib/telemetry.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { ConfigBar, WorkflowStatus } from '../../components/Engineering.tsx';
import { ChartFigure } from '../../components/ChartFigure.tsx';
import { t as tx, tn } from '../../i18n/index.ts';

export default function Track() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Track Analysis')} subtitle={tx('Circuit layout from position data, with corners, sectors and telemetry overlays')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'validated', 'reviewed', 'compared']} />
      {p.c === 'wec' ? (
        <ToolLayout left={<ChampionshipSwitch />} center={<Panel title={tx('Track')}><WecUnavailable what={tx('car position or circuit coordinate data')} /></Panel>} />
      ) : p.s ? <F1Track session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Track')}><Unavailable>{tx('Select a season and session.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

type Pt = { t: number; x: number; y: number };
export type LapData = { lap: Lap; pts: Pt[]; trace: LapTrace };
export type MapData = { circuit: { rotation: number; corners: { number: number; letter?: string; angle: number; trackPosition: { x: number; y: number } }[] } | null; ref: LapData | null; cmp: LapData | null };

async function loadLap(session: number, lap: Lap): Promise<LapData | null> {
  const w = lapWindow(lap);
  if (!w) return null;
  const [loc, car] = await Promise.all([
    openf1.location(session, lap.driver_number, w[0] - 500, w[1] + 500),
    openf1.carData(session, lap.driver_number, w[0] - 1000, w[1] + 1000),
  ]);
  const trace = lapTrace(car.map(c => ({ t: ms(c.date), speed: c.speed, throttle: c.throttle, brake: c.brake, rpm: c.rpm, gear: c.n_gear, drs: c.drs })), w[0], w[1]);
  // Position samples at (0,0,0) are gaps in the feed, not a real location.
  const pts = loc.map(l => ({ t: ms(l.date) - w[0], x: l.x, y: l.y })).filter(p => p.t >= 0 && p.t <= w[1] - w[0] && (p.x || p.y));
  return trace && pts.length > 20 ? { lap, pts, trace } : null;
}

async function load(b: SessionBasics, ref: Lap | null, cmp: Lap | null) {
  const [circuit, r, c] = await Promise.all([
    trackSource(b.session.circuit_key, b.session.year).then(t => (t.corners ? { rotation: t.rotation ?? 0, corners: t.corners.map(c => ({ ...c, angle: c.angle ?? 0 })), year: t.layoutYear ?? b.session.year, status: t.status, warnings: t.warnings } : null)),
    ref ? loadLap(b.session.session_key, ref) : null,
    cmp ? loadLap(b.session.session_key, cmp) : null,
  ]);
  return { circuit, ref: r, cmp: c };
}

type Overlay = 'speed' | 'pedals' | 'gear' | 'delta' | 'corner';

function F1Track({ session }: { session: number }) {
  const basics = useAsync(sig => sessionBasics(session, sig), [session]);
  return <Async state={basics} label={tx('Loading session…')}>{b => <TrackWorkspace b={b} />}</Async>;
}

function TrackWorkspace({ b }: { b: SessionBasics }) {
  const p = useParams();
  const best = fastestLap(b.laps);
  const dRef = p.d ?? best?.driver_number ?? null;
  const refLaps = dRef !== null ? byDriver(b.laps, dRef) : [];
  const lRef = p.l ?? fastestLap(refLaps)?.lap_number ?? null;
  const refLap = refLaps.find(l => l.lap_number === lRef) ?? null;
  const cmpLap = p.d2 !== null ? fastestLap(byDriver(b.laps, p.d2)) : null;
  const overlay = (p.get('overlay') as Overlay) || 'speed';
  const corner = p.get('corner') ? Number(p.get('corner')) : null;
  const data = useAsync(() => load(b, refLap, cmpLap), [b.session.session_key, refLap?.driver_number, refLap?.lap_number, cmpLap?.driver_number, cmpLap?.lap_number]);
  const acr = (n?: number) => b.drivers.find(d => d.driver_number === n)?.name_acronym ?? String(n);

  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <div className="space-y-2 border-t border-line pt-3">
        <DriverSelect label={tx('Driver')} drivers={b.drivers} value={dRef} onChange={v => setQuery({ d: v, l: null, corner: null })} />
        <LapSelect label={tx('Lap')} laps={refLaps} value={lRef} onChange={v => setQuery({ l: v })} />
        <DriverSelect label={tx('Compare (best lap)')} drivers={b.drivers} value={p.d2} allowNone onChange={v => setQuery({ d2: v })} />
        <Select<Overlay> label={tx('Overlay')} value={overlay} onChange={v => setQuery({ overlay: v })}
          options={[{ value: 'speed', label: tx('Speed') }, { value: 'pedals', label: tx('Braking and full throttle') }, { value: 'gear', label: tx('Gear') }, ...(cmpLap ? [{ value: 'delta' as const, label: tx('Who is faster: {0} vs {1}', { 0: acr(dRef ?? undefined), 1: acr(p.d2 ?? undefined) }) }] : [])]} />
      </div>
      <ConfigBar type="track" params={{ season: String(b.session.year), s: String(b.session.session_key), d: dRef !== null ? String(dRef) : '', l: lRef !== null ? String(lRef) : '', d2: p.d2 !== null ? String(p.d2) : '', overlay, corner: corner !== null ? String(corner) : '' }} />
    </>
  );

  return (
    <Async state={data} label={tx('Loading position and car data…')}>
      {d => {
        if (!d.ref) return <ToolLayout left={left} center={<Panel title={tx('Track')}><Unavailable>{tx('OpenF1 has no usable position data for this lap.')}</Unavailable></Panel>} />;
        return (
          <ToolLayout left={left}
            center={<MapPanel b={b} d={d} overlay={overlay === 'delta' && !d.cmp ? 'speed' : overlay} corner={corner} refName={`${acr(d.ref.lap.driver_number)} L${d.ref.lap.lap_number}`} cmpName={d.cmp ? `${acr(d.cmp.lap.driver_number)} L${d.cmp.lap.lap_number}` : ''} />}
            right={<InfoPanels b={b} d={d} corner={corner} acr={acr} />} />
        );
      }}
    </Async>
  );
}

/** Rotate into the circuit's display orientation (MultiViewer rotation, degrees) and flip y for SVG. */
function project(x: number, y: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: -(x * Math.sin(a) + y * Math.cos(a)) };
}

function ramp(v: number, stops: string[]) {
  const c = stops.map(s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)));
  const x = Math.max(0, Math.min(0.9999, v)) * (c.length - 1), i = Math.floor(x), f = x - i;
  return `rgb(${c[i].map((ch, k) => Math.round(ch + (c[i + 1][k] - ch) * f)).join(',')})`;
}

/** The circuit map. Corner Analysis passes `highlight` (a distance range on the reference lap) and its own corner selection. */
export function MapPanel({ b, d, overlay, corner, refName, cmpName, highlight = null, selected, onSelect }: { b: SessionBasics; d: MapData; overlay: Overlay; corner: number | null; refName: string; cmpName: string; highlight?: [number, number] | null; selected?: string | null; onSelect?: (id: string) => void }) {
  const C = usePalette();
  const rot = d.circuit?.rotation ?? 0;
  const ref = d.ref!;
  const geo = useMemo(() => {
    const pts = ref.pts.map(p => ({ ...p, ...project(p.x, p.y, rot) }));
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const pad = 900;
    return { pts, box: [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad] };
  }, [ref, rot]);
  const speeds = ref.trace.speed.filter(v => v !== null) as number[];
  const vmin = Math.min(...speeds), vmax = Math.max(...speeds);
  const cmpDelta = useMemo(() => (d.cmp ? compareLaps(ref.trace, d.cmp.trace, 5) : null), [ref, d.cmp]);

  const colorAt = (tSec: number): string => {
    const at = (ch: 'speed' | 'brake' | 'throttle' | 'gear') => interp(ref.trace.time, ref.trace[ch], tSec, ch === 'gear');
    if (overlay === 'speed') return ramp(((at('speed') ?? vmin) - vmin) / (vmax - vmin || 1), ['#24476B', '#4CC9E8', '#B6F36B']);
    if (overlay === 'pedals') return (at('brake') ?? 0) > 0 ? C.red : (at('throttle') ?? 0) >= 98 ? C.lime : C.muted;
    if (overlay === 'gear') return ramp(((at('gear') ?? 1) - 1) / 7, ['#24476B', '#4CC9E8', '#B6F36B']);
    if (overlay === 'corner') { const dd = distanceAt(ref.trace, tSec); return highlight && dd >= highlight[0] && dd <= highlight[1] ? C.lime : C.grid; }
    // Delta: whose lap gains time over the next 25 m at this point.
    const dist = distanceAt(ref.trace, tSec), i = Math.round(dist / 5), dl = cmpDelta?.delta;
    if (!dl) return C.muted;
    const a = dl[Math.max(0, i - 2)], z = dl[Math.min(dl.length - 1, i + 3)];
    return a === null || z === null || Math.abs(z - a) < 0.002 ? C.muted : z > a ? C.cyan : C.orange;
  };

  const lapLen = ref.trace.duration;
  const posAt = (tSec: number) => {
    const t = tSec * 1000;
    const i = geo.pts.findIndex(p => p.t >= t);
    return geo.pts[Math.max(0, i)] ?? geo.pts[0];
  };
  const sectorPts = [ref.lap.duration_sector_1, ref.lap.duration_sector_1 && ref.lap.duration_sector_2 ? ref.lap.duration_sector_1 + ref.lap.duration_sector_2 : null]
    .filter((s): s is number => !!s && s < lapLen).map(posAt);
  const start = geo.pts[0], ahead = geo.pts[Math.min(4, geo.pts.length - 1)];
  const arrow = Math.atan2(ahead.y - start.y, ahead.x - start.x);
  const scale = geo.box[2] / 900; // keeps markers a constant on-screen size whatever the circuit's extent

  return (
    <Panel title={tx('Circuit map · {0}{1}', { 0: refName, 1: cmpName ? ` vs ${cmpName}` : '' })} actions={<><Tag kind="measured" title={tx('Position data')} /><Tag kind="derived" title={tx('Overlay values interpolated by time')} /></>}>
      <ChartFigure title={tx('Track map of {0} coloured by {1}', { 0: b.session.circuit_short_name, 1: overlay })}
        rows={geo.pts.map(p => { const ts = p.t / 1000, at = (ch: 'speed' | 'brake' | 'throttle' | 'gear') => interp(ref.trace.time, ref.trace[ch], ts, ch === 'gear'); return { t: ts, d: distanceAt(ref.trace, ts), speed: at('speed'), throttle: at('throttle'), brake: at('brake'), gear: at('gear') }; })}
        columns={[{ key: 't', label: 'Time into lap', unit: 's', kind: 'measured', format: v => v.toFixed(2) }, { key: 'd', label: 'Distance', kind: 'derived', format: v => fmtDist(v) },
          { key: 'speed', label: 'Speed', unit: 'km/h', kind: 'derived', format: v => v.toFixed(0) }, { key: 'throttle', label: 'Throttle', unit: '%', kind: 'derived', format: v => v.toFixed(0) },
          { key: 'brake', label: 'Brake', unit: 'on/off', kind: 'derived', format: v => (v > 0 ? 'on' : 'off') }, { key: 'gear', label: 'Gear', kind: 'derived' }]}
        note="Values of the reference lap at each point of the map, interpolated from car data at the position timestamps.">
      <svg viewBox={geo.box.join(' ')} className="mx-auto block max-h-[620px] w-full" role="img" aria-label={tx('Track map of {0} coloured by {1}', { 0: b.session.circuit_short_name, 1: overlay })}>
        {geo.pts.slice(1).map((p, i) => (
          <line key={p.t} x1={geo.pts[i].x} y1={geo.pts[i].y} x2={p.x} y2={p.y} stroke={colorAt(p.t / 1000)} strokeWidth={9 * scale} strokeLinecap="round" />
        ))}
        {d.cmp && overlay !== 'delta' && (
          <polyline fill="none" stroke={C.orange} strokeWidth={2 * scale} strokeDasharray={`${6 * scale} ${5 * scale}`} opacity={0.8}
            points={d.cmp.pts.map(p => { const q = project(p.x, p.y, rot); return `${q.x},${q.y}`; }).join(' ')} />
        )}
        <g transform={`translate(${start.x} ${start.y}) rotate(${(arrow * 180) / Math.PI})`}>
          <rect x={-2 * scale} y={-16 * scale} width={4 * scale} height={32 * scale} fill={C.text} />
          <path d={`M ${12 * scale} ${-7 * scale} L ${26 * scale} 0 L ${12 * scale} ${7 * scale} Z`} fill={C.text} />
        </g>
        {sectorPts.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r={7 * scale} fill={C.panel} stroke={C.text} strokeWidth={2 * scale} />
            <text x={p.x + 12 * scale} y={p.y - 10 * scale} fontSize={13 * scale} fill={C.text} className="num">{tx('S')}{i + 1}{tx('|S')}{i + 2}</text>
          </g>
        ))}
        {d.circuit?.corners.map(c => {
          const q = project(c.trackPosition.x, c.trackPosition.y, rot);
          const off = project(Math.cos((c.angle * Math.PI) / 180) * 700, Math.sin((c.angle * Math.PI) / 180) * 700, rot);
          const lx = q.x + off.x, ly = q.y + off.y;
          const id = `${c.number}${c.letter ?? ''}`;
          const active = selected !== undefined ? selected === id : corner === c.number;
          const pick = () => (onSelect ? onSelect(id) : setQuery({ corner: active ? null : c.number }));
          return (
            <g key={`${c.number}${c.letter ?? ''}`} role="button" tabIndex={0} aria-label={tx('Corner {0}{1}', { 0: c.number, 1: c.letter ?? '' })} aria-pressed={active} className="cursor-pointer outline-none"
              onClick={pick} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}>
              <line x1={q.x} y1={q.y} x2={lx} y2={ly} stroke={C.muted} strokeWidth={1 * scale} />
              <circle cx={lx} cy={ly} r={11 * scale} fill={active ? C.lime : C.panel} stroke={active ? C.lime : C.muted} strokeWidth={1.5 * scale} />
              <text x={lx} y={ly} dy={4 * scale} textAnchor="middle" fontSize={11 * scale} fill={active ? '#0B0F14' : C.text} className="num">{c.number}{c.letter ?? ''}</text>
            </g>
          );
        })}
      </svg>
      </ChartFigure>
      <Legend overlay={overlay} vmin={vmin} vmax={vmax} refName={refName} cmpName={cmpName} />
    </Panel>
  );
}

function Legend({ overlay, vmin, vmax, refName, cmpName }: { overlay: Overlay; vmin: number; vmax: number; refName: string; cmpName: string }) {
  const C = usePalette();
  const sw = (color: string, label: string) => <span className="flex items-center gap-1.5"><span className="inline-block h-1.5 w-4" style={{ background: color }} />{tn(label)}</span>;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-muted">
      {overlay === 'speed' && <span className="flex items-center gap-2"><span className="num">{fmtSpeed(vmin)}</span><span className="inline-block h-1.5 w-28" style={{ background: 'linear-gradient(90deg,#24476B,#4CC9E8,#B6F36B)' }} /><span className="num">{fmtSpeed(vmax)}</span></span>}
      {overlay === 'pedals' && <>{sw(C.red, 'Braking')}{sw(C.lime, 'Full throttle (≥98 %)')}{sw(C.muted, 'Partial throttle / coasting')}</>}
      {overlay === 'gear' && <span className="flex items-center gap-2">1<span className="inline-block h-1.5 w-28" style={{ background: 'linear-gradient(90deg,#24476B,#4CC9E8,#B6F36B)' }} />8</span>}
      {overlay === 'corner' && <>{sw(C.lime, 'Selected corner section (entry to exit)')}{sw(C.grid, 'Rest of the lap')}</>}
      {overlay === 'delta' && <>{sw(C.cyan, `${refName} gaining`)}{sw(C.orange, `${cmpName} gaining`)}{sw(C.muted, 'Within 2 ms per 25 m')}</>}
      {cmpName && overlay !== 'delta' && sw(C.orange, `${cmpName} racing line (dashed)`)}
      <span>{tx('Arrow: start line and direction · numbered circles: corners (click to inspect)')}</span>
    </div>
  );
}

/** Speeds and gear around a corner, located by the nearest position sample to MultiViewer's corner point. */
function cornerMetrics(lap: LapData, cx: number, cy: number) {
  let nearest = lap.pts[0], best = Infinity;
  for (const p of lap.pts) { const dd = (p.x - cx) ** 2 + (p.y - cy) ** 2; if (dd < best) { best = dd; nearest = p; } }
  const apex = distanceAt(lap.trace, nearest.t / 1000);
  const tr = lap.trace;
  let minV = Infinity, minD = apex, gear: number | null = null, brakeFrom: number | null = null;
  for (let i = 0; i < tr.dist.length; i++) {
    const dd = tr.dist[i];
    if (dd >= apex - 150 && dd <= apex + 100 && tr.speed[i] !== null && tr.speed[i]! < minV) { minV = tr.speed[i]!; minD = dd; gear = tr.gear[i]; }
  }
  for (let i = 0; i < tr.dist.length; i++) {
    if (tr.dist[i] >= minD - 350 && tr.dist[i] <= minD && (tr.brake[i] ?? 0) > 0) { brakeFrom = tr.dist[i]; break; }
  }
  return {
    entry: interp(tr.dist, tr.speed, minD - 150), min: Number.isFinite(minV) ? minV : null, exit: interp(tr.dist, tr.speed, minD + 150),
    gear, brakeBefore: brakeFrom === null ? null : minD - brakeFrom, at: minD,
  };
}

function InfoPanels({ b, d, corner, acr }: { b: SessionBasics; d: Awaited<ReturnType<typeof load>>; corner: number | null; acr: (n?: number) => string }) {
  const ci = d.circuit as (NonNullable<MapData['circuit']> & { year: number; status: string; warnings: string[] }) | null;
  const ref = d.ref!;
  const drsZones = useMemo(() => {
    const out: [number, number][] = [];
    let from: number | null = null;
    ref.trace.drs.forEach((v, i) => {
      const open = (v ?? 0) >= 10;
      if (open && from === null) from = ref.trace.dist[i];
      if (!open && from !== null) { out.push([from, ref.trace.dist[i]]); from = null; }
    });
    return out.filter(([a, z]) => z - a > 100);
  }, [ref]);
  const hasDrs = ref.trace.drs.some(v => v !== null);
  const c = ci?.corners.find(x => x.number === corner);
  const rows = c ? [ref, d.cmp].filter((x): x is LapData => !!x).map(lap => ({ name: `${acr(lap.lap.driver_number)} L${lap.lap.lap_number}`, m: cornerMetrics(lap, c.trackPosition.x, c.trackPosition.y) })) : [];
  return (
    <>
      <Panel title={tx('Circuit')}>
        <div className="grid grid-cols-2 gap-2">
          <Stat label={tx('Lap distance')} value={distVal(ref.trace.length)?.toFixed(0) ?? '—'} unit={distUnit()} hint={tx('integrated from speed')} />
          <Stat label={tx('Corners')} value={ci ? ci.corners.length : '—'} hint={ci ? `${tx('MultiViewer, {0} layout', { 0: ci.year })}${ci.status === 'cached' ? ` · ${tx('cached copy')}` : ''}` : tx('no corner data')} />
        </div>
        <div className="mt-2 text-[12px]">
          <div className="label mb-1">{tx('DRS activation observed')}</div>
          {!hasDrs ? <p className="text-muted">{tx('No DRS channel in this session’s data')}{b.session.year >= 2026 ? tx(' (DRS is not part of the 2026 regulations)') : ''}.</p>
            : drsZones.length ? <ul className="num space-y-0.5">{drsZones.map(([a, z], i) => <li key={i}>{tx('Zone')} {i + 1}: {distVal(a)!.toFixed(0)}–{fmtDist(z)}</li>)}</ul>
              : <p className="text-muted">{tx('DRS not opened on this lap.')}</p>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted"><Tag kind="derived" /> {tx('distance and DRS zones from this lap’s telemetry')}</div>
        <SourceNote source="openf1" detail={ci ? tx('location, car_data · corners from MultiViewer') : tx('location, car_data')} />
      </Panel>
      <Panel title={c ? tx('Corner {0}{1}', { 0: c.number, 1: c.letter ?? '' }) : tx('Corner inspector')}>
        {!ci ? <Unavailable>{tx('No corner data for this circuit.')}</Unavailable> : !c ? <p className="text-[12px] text-muted">{tx('Click a numbered corner on the map.')}</p> : (
          <>
            <DataTable
              caption={tx('Corner metrics')}
              rows={rows}
              rowKey={r => r.name}
              columns={[
                { key: 'n', label: tx('Lap'), render: r => r.name },
                { key: 'e', label: tx('Entry {0}', { 0: speedUnit() }), render: r => num(speedVal(r.m.entry), 0), mono: true, align: 'right' },
                { key: 'm', label: tx('Min {0}', { 0: speedUnit() }), render: r => num(speedVal(r.m.min), 0), mono: true, align: 'right' },
                { key: 'x', label: tx('Exit {0}', { 0: speedUnit() }), render: r => num(speedVal(r.m.exit), 0), mono: true, align: 'right' },
                { key: 'g', label: tx('Gear'), render: r => r.m.gear ?? '—', mono: true, align: 'right' },
                { key: 'b', label: tx('Brake'), render: r => (r.m.brakeBefore === null ? 'none' : fmtDist(r.m.brakeBefore)), mono: true, align: 'right' },
              ]}
            />
            {rows.length === 2 && rows[0].m.min !== null && rows[1].m.min !== null && (
              <p className="mt-2 text-[12px]">{tx('Minimum speed difference:')} <span className="num">{delta(speedVal(rows[1].m.min - rows[0].m.min), 0)} {speedUnit()}</span> ({tn(rows[1].name)} {tx('vs')} {tn(rows[0].name)})</p>
            )}
            <p className="mt-2 text-[11px] text-muted">{tx('Speeds in')} {speedUnit()}{tx('. Entry/exit are 150 m (canonical distance) before/after the minimum-speed point; brake is the distance from the first brake application (within 350 m) to that point.')} <Tag kind="derived" /></p>
          </>
        )}
      </Panel>
    </>
  );
}
