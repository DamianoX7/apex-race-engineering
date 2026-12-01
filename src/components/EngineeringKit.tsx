// Building blocks shared by Corner Analysis, Driver Comparison and the Performance Index.
import { useEffect, useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus, Trash2 } from 'lucide-react';
import { setQuery, useRoute } from '../app/router.ts';
import { DARK_SERIES, usePalette } from '../app/theme.ts';
import { btn, Panel, Select } from './ui.tsx';
import { DriverSelect, LapSelect } from './ToolKit.tsx';
import { StatusBadge } from './Engineering.tsx';
import { ChartFigure } from './ChartFigure.tsx';
import type { ChartColumn } from '../lib/chartData.ts';
import { sessionBasics } from '../data/f1/f1.ts';
import { byDriver, fastestLap } from '../data/f1/laps.ts';
import { finished, openf1, type Session } from '../data/f1/openf1.ts';
import { CORNER_DEFAULTS, CORNER_KEYS, cornerConfig, type CornerConfig } from '../analysis/corners.ts';
import { parseSlots, slotsParam, type Check } from '../analysis/engineering.ts';
import { ms } from '../lib/format.ts';
import { fmtDist, getUnits, speedUnit, toDisplay } from '../lib/units.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

export const SLOT_COLOURS = DARK_SERIES.slice(0, 4);

/** DATA NOT AVAILABLE with the reason; nothing is drawn in its place. */
export function NotAvailable({ reason }: { reason: string }) {
  return <div className="flex flex-wrap items-center gap-2 p-3 text-[12px] text-muted"><StatusBadge status="DATA NOT AVAILABLE" /><span>{tn(reason)}</span></div>;
}

/** Finished sessions at a circuit (every season OpenF1 covers), newest first. */
export function useCircuitSessions(circuitKey: number | null) {
  const r = useAsync(() => (circuitKey ? openf1.sessions({ circuit_key: circuitKey }) : Promise.resolve([] as Session[])), [circuitKey]);
  return useMemo(() => (r.data ?? []).filter(finished).sort((a, b) => ms(b.date_start) - ms(a.date_start)), [r.data]);
}
export const sessionLabel = (s: Session) => `${s.year} · ${s.session_name}`;

export type Slot = { s: number; d: number; l: number };

/** Slots from the URL; when missing or from another session, the two fastest drivers of the session are chosen. */
export function useSlots(session: number | null) {
  const { query } = useRoute();
  const slots = parseSlots(query.get('slots'));
  const stale = !!session && (!slots.length || slots[0].s !== session);
  useEffect(() => {
    if (!stale || !session) return;
    let live = true;
    sessionBasics(session).then(b => {
      const best = new Map<number, number>();
      for (const l of b.laps) if (l.lap_duration && (!best.has(l.driver_number) || l.lap_duration < best.get(l.driver_number)!)) best.set(l.driver_number, l.lap_duration);
      const two = [...best.entries()].sort((a, b) => a[1] - b[1]).slice(0, 2);
      const next = two.map(([d]) => ({ s: session, d, l: fastestLap(byDriver(b.laps, d))!.lap_number }));
      if (live && next.length) setQuery({ slots: slotsParam(next), base: null });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [stale, session]);
  return stale ? [] : slots;
}

function SlotRow({ k, slot, slots, sessions }: { k: number; slot: Slot; slots: Slot[]; sessions: Session[] }) {
  const C = usePalette();
  const b = useAsync(sig => sessionBasics(slot.s, sig), [slot.s]);
  const set = (next: Slot | null) => setQuery({ slots: slotsParam(next ? slots.map((x, i) => (i === k ? next : x)) : slots.filter((_, i) => i !== k)), base: null });
  const laps = b.data ? byDriver(b.data.laps, slot.d) : [];
  return (
    <div className="space-y-1.5 border-t border-line pt-2">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2"><span className="inline-block h-0.5 w-4" style={{ background: C.map(SLOT_COLOURS[k]) }} /><span className="label">{k === 0 ? tx('Reference') : tx('Driver {0}', { 0: k + 1 })}</span></span>
        {k > 0 && <button className="text-muted hover:text-red" aria-label={tx('Remove driver {0}', { 0: k + 1 })} onClick={() => set(null)}><Trash2 size={13} /></button>}
      </div>
      {k > 0 && (
        <Select label={tx('Session (same circuit)')} value={slot.s} options={sessions.map(s => ({ value: s.session_key, label: sessionLabel(s) }))}
          onChange={async v => { const nb = await sessionBasics(v); const d = nb.drivers.some(x => x.driver_number === slot.d) ? slot.d : nb.drivers[0]?.driver_number; const l = d !== undefined ? fastestLap(byDriver(nb.laps, d))?.lap_number : undefined; if (d !== undefined && l !== undefined) set({ s: v, d, l }); }} />
      )}
      {b.data && <DriverSelect label={tx('Driver')} drivers={b.data.drivers} value={slot.d} onChange={d => { if (d === null) return; const l = fastestLap(byDriver(b.data!.laps, d))?.lap_number; if (l !== undefined) set({ ...slot, d, l }); }} />}
      {b.data && <LapSelect label={tx('Lap')} laps={laps} value={slot.l} onChange={l => set({ ...slot, l })} />}
    </div>
  );
}

/** Two to four driver/lap slots; the first follows the session picker, the others may come from any session at the same circuit. */
export function SlotPicker({ slots, circuitKey }: { slots: Slot[]; circuitKey: number | null }) {
  const sessions = useCircuitSessions(circuitKey);
  return (
    <div className="space-y-2">
      {slots.map((s, k) => <SlotRow key={k} k={k} slot={s} slots={slots} sessions={sessions} />)}
      {slots.length > 0 && slots.length < 4 && <button className={btn} onClick={() => setQuery({ slots: slotsParam([...slots, { ...slots[slots.length - 1] }]) })}><Plus size={13} /> {tx('Driver')}</button>}
    </div>
  );
}

/** Corner-analysis thresholds, editable and saved in the URL (and so in configurations and reports). */
export function ThresholdEditor() {
  const { query } = useRoute();
  const c = cornerConfig(k => query.get(k));
  const rows: [keyof CornerConfig, string, string][] = [
    ['searchBefore', 'Apex search before', 'm'], ['searchAfter', 'Apex search after', 'm'], ['entry', 'Entry before apex', 'm'], ['exit', 'Exit after apex', 'm'],
    ['brakeWindow', 'Brake window', 'm'], ['throttleOn', 'Throttle on', '%'], ['fullThrottle', 'Full throttle', '%'], ['fullSearch', 'Full-throttle search', 'm'],
    ['slowMax', 'Slow corner below', 'km/h'], ['fastMin', 'High-speed corner from', 'km/h'], ['heavyBrake', 'Heavy braking from', 'km/h'], ['accelGain', 'Acceleration zone from', 'km/h'],
  ];
  return (
    <details className="border-t border-line pt-2">
      <summary className="label cursor-pointer">{tx('Metric and classification thresholds')}</summary>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {rows.map(([k, label, unit]) => (
          <label key={k} className="flex min-w-0 flex-col gap-1">
            <span className="label">{tx(label)} · {unit}</span>
            <input type="number" min={0} value={c[k]} onChange={e => setQuery({ [CORNER_KEYS[k]]: e.target.value === '' || Number(e.target.value) === CORNER_DEFAULTS[k] ? null : e.target.value })}
              className={`num h-8 border bg-panel-2 px-2 ${c[k] !== CORNER_DEFAULTS[k] ? 'border-cyan/60' : 'border-line'}`} />
          </label>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted">{tx('Distances are canonical metres on the reference lap; speeds km/h. Changed values are outlined and saved with configurations and reports.')}</p>
    </details>
  );
}

/** Manual corner sections as distance ranges, used when published corner positions are missing or not wanted. */
export function ManualSections() {
  const { query } = useRoute();
  return (
    <label className="flex flex-col gap-1 border-t border-line pt-2">
      <span className="label">{tx('Manual corner sections · m')}</span>
      <input defaultValue={query.get('man') ?? ''} placeholder={tx('e.g. 1200-1450; 3010-3300')} className="num h-8 border border-line bg-panel-2 px-2"
        onBlur={e => setQuery({ man: e.target.value.trim() || null })} onKeyDown={e => { if (e.key === 'Enter') setQuery({ man: (e.target as HTMLInputElement).value.trim() || null }); }} />
      <span className="text-[11px] text-muted">{tx('Distance ranges on the reference lap (from-to, separated by ;). Used in addition to published corners, or alone when none are published.')}</span>
    </label>
  );
}

export function DataChecks({ checks, params }: { checks: Check[]; params: Record<string, string> }) {
  return (
    <Panel title={tx('Data checks')} bodyClass="p-0">
      <ul className="divide-y divide-line/60 text-[12px]">
        {checks.map((c, i) => (
          <li key={i} className="flex items-start gap-2 px-3 py-1.5"><StatusBadge status={c.status} /><span><span className="font-medium">{tn(c.check)}</span> <span className="text-muted">{tn(c.detail)}</span></span></li>
        ))}
        <li className="flex items-start gap-2 px-3 py-1.5"><StatusBadge status="pass" /><span><span className="font-medium">{tx('Analysis parameters recorded')}</span> <span className="num text-muted">{Object.entries(params).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${v}`).join(' · ')}</span></span></li>
      </ul>
    </Panel>
  );
}

export type ChartSeries = { key: string; name: string; color: string };
export type Row = { d: number } & Record<string, number | null>;
const CH: Record<string, { label: string; unit: string; domain: [number | 'auto', number | 'auto']; step?: boolean; height: number }> = {
  speed: { label: 'Speed', unit: 'km/h', domain: ['auto', 'auto'], height: 150 },
  throttle: { label: 'Throttle', unit: '%', domain: [0, 100], height: 80 },
  brake: { label: 'Brake', unit: 'on/off', domain: [0, 100], step: true, height: 60 },
  gear: { label: 'Gear', unit: '', domain: [0, 8], step: true, height: 70 },
};

/**
 * Channel charts over distance, one per channel, sharing a cursor (syncId) and markers; optional time delta.
 * Speeds are converted to the display unit here; rows hold canonical km/h.
 */
export function DistanceCharts({ rows, series, channels, lines = [], areas = [], delta = [], syncId }: {
  rows: Row[]; series: ChartSeries[]; channels: ('speed' | 'throttle' | 'brake' | 'gear')[];
  lines?: { x: number; color: string; label?: string }[]; areas?: { x1: number; x2: number; color: string }[]; delta?: ChartSeries[]; syncId: string;
}) {
  const C = usePalette();
  const units = getUnits();
  const view = useMemo(() => rows.map(r => {
    const o: Row = { ...r };
    for (const s of series) { const v = r[`speed_${s.key}`]; o[`speed_${s.key}`] = v == null ? null : +toDisplay('speed', v, units).toFixed(1); }
    return o;
  }), [rows, series, units]);
  // The table holds the same rows the charts draw: distance, every channel of every series, and the delta.
  const columns: ChartColumn[] = [
    { key: 'd', label: 'Distance', kind: 'derived', format: v => fmtDist(v) },
    ...channels.flatMap(c => series.filter(s => view.some(r => r[`${c}_${s.key}`] != null))
      .map(s => ({ key: `${c}_${s.key}`, label: `${tx(CH[c].label)} · ${s.name}`, unit: c === 'speed' ? speedUnit() : CH[c].unit || undefined, kind: 'measured' as const }))),
    ...delta.map(s => ({ key: `delta_${s.key}`, label: `${tx('Time delta')} · ${s.name}`, unit: 's', kind: 'derived' as const })),
  ];
  const axis = (last: boolean) => <XAxis dataKey="d" type="number" domain={['dataMin', 'dataMax']} hide={!last} tick={{ fill: C.muted }} stroke={C.grid} tickFormatter={v => fmtDist(v)} />;
  const common = (
    <>
      <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
      {areas.map((a, i) => <ReferenceArea key={`a${i}`} x1={a.x1} x2={a.x2} fill={C.map(a.color)} fillOpacity={0.12} strokeOpacity={0} />)}
      {lines.map((l, i) => <ReferenceLine key={`l${i}`} x={l.x} stroke={C.map(l.color)} strokeDasharray="3 3" label={l.label ? { value: l.label, position: 'insideTopRight', fill: C.map(l.color), fontSize: 9 } : undefined} />)}
      <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}`, fontSize: 11 }} labelFormatter={v => fmtDist(Number(v))} formatter={v => (v == null ? '—' : Number(v).toFixed(2))} isAnimationActive={false} />
    </>
  );
  return (
    <ChartFigure title={tx('Channels over distance')} rows={view} columns={columns} note="Distance is integrated from speed.">
    <div>
      {channels.map((c, k) => {
        const m = CH[c], last = k === channels.length - 1 && !delta.length;
        if (!series.some(s => view.some(r => r[`${c}_${s.key}`] != null))) return <NotAvailable key={c} reason={`${m.label}: channel not present in the selected data.`} />;
        return (
          <div key={c} className="border-b border-line/60 last:border-0">
            <div className="label mt-1.5">{tn(m.label)} · {c === 'speed' ? speedUnit() : m.unit}</div>
            <ResponsiveContainer width="100%" height={m.height}>
              <LineChart title={`${tx(m.label)} ${tx('over distance')}`} data={view} syncId={syncId} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                {axis(last)}
                <YAxis width={44} domain={m.domain} tick={{ fill: C.muted }} stroke={C.grid} allowDecimals={false} />
                {common}
                {series.map(s => <Line key={s.key} dataKey={`${c}_${s.key}`} name={s.name} stroke={C.map(s.color)} dot={false} isAnimationActive={false} strokeWidth={1.3} type={m.step ? 'stepAfter' : 'linear'} connectNulls />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
        );
      })}
      {delta.length > 0 && (
        <div>
          <div className="label mt-1.5">{tx('Time delta to the reference · s (above zero: behind)')}</div>
          <ResponsiveContainer width="100%" height={110}>
            <LineChart title={tx('Time delta to the reference over distance')} data={view} syncId={syncId} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              {axis(true)}
              <YAxis width={44} tick={{ fill: C.muted }} stroke={C.grid} tickFormatter={v => Number(v).toFixed(2)} />
              {common}
              <ReferenceLine y={0} stroke={C.muted} />
              {delta.map(s => <Line key={s.key} dataKey={`delta_${s.key}`} name={s.name} stroke={C.map(s.color)} dot={false} isAnimationActive={false} strokeWidth={1.3} connectNulls />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
    </ChartFigure>
  );
}
