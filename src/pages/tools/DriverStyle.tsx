import { useMemo } from 'react';
import { setQuery, useRoute } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { ReportButton, thin } from '../../components/ReportButton.tsx';
import { ChampionshipSwitch, F1SessionPicker, ToolLayout, useParams, WecUnavailable } from '../../components/ToolKit.tsx';
import { Async, DataTable, PageHeader, Panel, Select, SourceNote, Tag, Unavailable } from '../../components/ui.tsx';
import { ConfigBar, Limitations, ModelInfoButton, StatusBadge, Term, WorkflowStatus } from '../../components/Engineering.tsx';
import { DataChecks, DistanceCharts, ManualSections, NotAvailable, SLOT_COLOURS, SlotPicker, ThresholdEditor, useSlots, type Row } from '../../components/EngineeringKit.tsx';
import { sessionBasics } from '../../data/f1/f1.ts';
import { createReport, slotInputs } from '../../data/reproduce.ts';
import { compareCorner, cornerConfig, cornerParams, type CornerConfig } from '../../analysis/corners.ts';
import { aggregate, patternConsistency, sectionMetrics, STYLE_THRESHOLDS, styleSummary } from '../../analysis/driverStyle.ts';
import { cleanLaps, compatibility, cornerSourceCheck, gridRows, parseManual, slotName, slotSections, slotsParam, telemetryChecks, traceOf, type Check, type SlotInputs } from '../../analysis/engineering.ts';
import { model } from '../../analysis/models.ts';
import { delta, lapTime, num } from '../../lib/format.ts';
import { sd } from '../../lib/stats.ts';
import type { LapTrace } from '../../lib/telemetry.ts';
import { distUnit, distVal, fmtDist, fmtSpeed, speedUnit, speedVal } from '../../lib/units.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

export default function DriverStyle() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Driver Comparison')} subtitle={tx('Measured differences in braking, throttle and cornering between drivers. A data comparison, not a ranking.')} />
      <WorkflowStatus current="ran" mark={p.s ? ['selected', 'ran'] : ['selected']} optional={['imported', 'validated', 'reviewed', 'compared']} />
      {p.c === 'wec' ? (
        <ToolLayout left={<ChampionshipSwitch />} center={<Panel title={tx('Driver comparison')}><NotAvailable reason="WEC publishes no car telemetry; driving style cannot be measured." /><WecUnavailable what={tx('car telemetry')} /></Panel>} />
      ) : p.s ? <F1Style session={p.s} /> : (
        <ToolLayout left={<><ChampionshipSwitch /><F1SessionPicker /></>} center={<Panel title={tx('Driver comparison')}><Unavailable>{tx('Select a season and session.')}</Unavailable></Panel>} />
      )}
    </div>
  );
}

function F1Style({ session }: { session: number }) {
  const { query } = useRoute();
  const basics = useAsync(sig => sessionBasics(session, sig), [session]);
  const slots = useSlots(session);
  const cfg = cornerConfig(k => query.get(k));
  const man = query.get('man') ?? '';
  const key = slotsParam(slots);
  const data = useAsync(() => (slots.length >= 2 ? slotInputs(slots) : Promise.resolve(null)), [key]);
  const effective = { season: basics.data ? String(basics.data.session.year) : '', slots: key, man, ...cornerParams(cfg) };
  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker />
      <SlotPicker slots={slots} circuitKey={basics.data?.session.circuit_key ?? null} />
      <ManualSections />
      <ThresholdEditor />
      <ConfigBar type="driver-style" params={effective} />
    </>
  );
  if (slots.length < 2) return <ToolLayout left={left} center={<Panel title={tx('Driver comparison')}>{basics.loading || !slots.length ? <Unavailable>{tx('Choosing the two fastest drivers of the session…')}</Unavailable> : <Unavailable>{tx('Add a second driver to compare.')}</Unavailable>}</Panel>} />;
  return (
    <Async state={data} label={tx('Loading car data for every driver (about 5 OpenF1 requests per driver)…')}>
      {inp => (inp ? <Workspace inp={inp} cfg={cfg} man={man} left={left} effective={effective} /> : <ToolLayout left={left} center={null} />)}
    </Async>
  );
}

function Workspace({ inp, cfg, man, left, effective }: { inp: SlotInputs; cfg: CornerConfig; man: string; left: React.ReactNode; effective: Record<string, string> }) {
  const C = usePalette();
  const { query } = useRoute();
  const cfgKey = JSON.stringify(cfg);
  const m = useMemo(() => {
    const { traces, ref, sections } = slotSections(inp, cfg, parseManual(man));
    const ok = ref && traces.every(Boolean);
    const all = ok && sections.length ? sectionMetrics(traces as LapTrace[], sections, cfg, ref.length) : null;
    const clean = inp.slots.map(s => cleanLaps(s.laps, s.raceControl));
    const lapSD = clean.map(c => ({ sd: c.length >= 2 ? sd(c.map(l => l.lap_duration!)) : null, n: c.length }));
    const trapSD = clean.map(c => { const xs = c.map(l => l.st_speed).filter((x): x is number => x !== null); return { sd: xs.length >= 5 ? sd(xs) : null, n: xs.length }; });
    const pattern = inp.slots.map(s => {
      const runs = s.run ? s.run.laps.map(lap => traceOf({ lap, samples: s.run!.samples })).filter((t): t is LapTrace => !!t) : [];
      return ref && sections.length && runs.length >= 3 ? patternConsistency(runs, sections, cfg, ref.length) : null;
    });
    return { traces, ref, sections, all, agg: all ? aggregate(all) : null, lapSD, trapSD, pattern, grid: ok ? gridRows(traces as LapTrace[]) : null };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inp, man, cfgKey]);
  const names = inp.slots.map(slotName);
  const compat = compatibility(inp);
  const statements = m.all && !compat.blocking.length ? styleSummary(names, m.sections, m.all, m.lapSD, { dist: fmtDist, speed: fmtSpeed }) : [];
  const corner = query.get('corner');
  const sec = m.sections.find(x => x.id === corner) ?? null;
  const series = inp.slots.map((_, k) => ({ key: String(k), name: names[k], color: SLOT_COLOURS[k] }));
  const rows: Row[] = m.grid ? m.grid.grid.map((d, i) => {
    const r: Row = { d };
    m.grid!.laps.forEach((l, k) => { r[`speed_${k}`] = l.speed[i]; r[`throttle_${k}`] = l.throttle[i]; r[`brake_${k}`] = l.brake[i]; r[`gear_${k}`] = l.gear[i]; if (k) r[`delta_${k}`] = m.grid!.delta[k][i]; });
    return r;
  }).filter(r => !sec || (r.d >= sec.entry - 100 && r.d <= sec.exit + 100)) : [];
  // Overlay: corners where the first comparison driver gains or loses at least 0.05 s against the reference.
  const areas = m.all ? m.sections.map((s, k) => ({ s, d: compareCorner(m.all![0][k], m.all![1][k]).time })).filter(x => x.d !== null && Math.abs(x.d) >= STYLE_THRESHOLDS.time).map(x => ({ x1: x.s.entry, x2: x.s.exit, color: x.d! > 0 ? C.red : C.lime })) : [];

  const checks: Check[] = [
    ...telemetryChecks(inp.slots.map((s, k) => ({ name: names[k], samples: s.samples, lap: s.lap, session: s.session, trace: m.traces[k] }))),
    ...compat.blocking.map(x => ({ check: 'Session compatibility', status: 'fail' as const, detail: x })),
    ...compat.warnings.map(x => ({ check: 'Session compatibility', status: 'warn' as const, detail: x })),
    ...(compat.blocking.length || compat.warnings.length ? [] : [{ check: 'Session compatibility', status: 'pass' as const, detail: 'Same circuit, season and session type; no weather difference above the thresholds.' }]),
    ...cornerSourceCheck(inp, m.sections),
  ];

  const center = (
    <>
      {(compat.blocking.length > 0 || compat.warnings.length > 0) && (
        <Panel title={tx('Compatibility')}>
          <ul className="space-y-1 text-[12px]">
            {compat.blocking.map(x => <li key={x} className="flex gap-2"><StatusBadge status="NOT VALID" /><span>{tn(x)}</span></li>)}
            {compat.warnings.map(x => <li key={x} className="flex gap-2"><StatusBadge status="UNRELIABLE" /><span>{tn(x)}</span></li>)}
          </ul>
        </Panel>
      )}
      <Panel title={tx('Driving style summary')} actions={<Tag kind="derived" />}>
        {compat.blocking.length ? <NotAvailable reason="The selected laps cannot be aligned (see Compatibility)." />
          : !statements.length ? <p className="text-[12px] text-muted">{tx('No differences above the stated thresholds in the selected data.')}</p>
            : <ul className="list-disc space-y-1 pl-5 text-[12px]">{statements.map(x => <li key={x.text}>{tn(x.text)} <Tag kind={x.kind} /></li>)}</ul>}
        <p className="mt-2 text-[11px] text-muted">{tx('Statements are made only for differences of at least {0} m (and both laps’ sample spacing) for distances, {1} km/h for speeds and {2} s for times, compared with the reference ({3}). No subjective labels are used.', { 0: STYLE_THRESHOLDS.distance, 1: STYLE_THRESHOLDS.speed, 2: STYLE_THRESHOLDS.time, 3: names[0] })}</p>
      </Panel>
      <MetricTable inp={inp} names={names} m={m} />
      <Panel title={<span className="flex flex-wrap items-center gap-3">{series.map(s => <span key={s.key} className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: C.map(s.color) }} />{tn(s.name)}</span>)}</span>}
        actions={<><Select label={tx('View')} value={sec?.id ?? 'lap'} options={[{ value: 'lap', label: tx('Full lap') }, ...m.sections.map(x => ({ value: x.id, label: x.label }))]} onChange={v => setQuery({ corner: v === 'lap' ? null : v })} /><Tag kind="measured" /><Tag kind="derived" title={tx('Distance axis and delta')} /></>}>
        {m.grid ? <DistanceCharts syncId="style" rows={rows} series={series} channels={['speed', 'throttle', 'brake', 'gear']} areas={areas}
          lines={sec ? [{ x: sec.entry, color: C.muted }, { x: sec.apex, color: C.muted, label: tx('apex') }, { x: sec.exit, color: C.muted }] : []}
          delta={series.slice(1).map(s => ({ ...s, name: `${s.name} − ${names[0]}` }))} /> : <NotAvailable reason="Car data is missing for at least one selected lap." />}
        <p className="mt-2 text-[11px] text-muted">{tx('All laps are scaled to the reference lap’s length and resampled every 5 m; the cursor is shared by every chart. Shaded corners: {0} gains (green) or loses (red) at least {1} s against {2}.', { 0: names[1], 1: STYLE_THRESHOLDS.time, 2: names[0] })}</p>
      </Panel>
      {m.all && <CornerDiffs names={names} m={m} />}
    </>
  );
  const right = (
    <>
      <DataChecks checks={checks} params={effective} />
      <Panel title={tx('Sources')}><p className="text-[12px] text-muted">{inp.slots.map(s => `${slotName(s)}: ${s.event} ${s.year} ${s.sessionType}`).join(' · ')}</p><SourceNote source="openf1" detail={tx('car_data, laps, race_control, stints, weather, location')} /></Panel>
      <Limitations ids={['driver-style', 'corner-analysis']} />
      <ModelInfoButton id="driver-style" />
      <ReportButton disabled={!m.ref || compat.blocking.length > 0} create={() => createReport({
        analysis: 'driver-style', params: effective, inputs: inp, assumptions: model('driver-style')!.assumptions, warnings: checks.filter(c => c.status !== 'pass').map(c => `${c.check}: ${c.detail}`),
        snapshot: { name: `Driver comparison · ${names.join(' vs ')}`, championship: 'f1', source: 'OpenF1 laps + car_data + race_control + stints + weather + location', season: inp.slots[0].year, event: inp.slots[0].event, session: inp.slots[0].sessionType, endpoints: ['laps', 'car_data', 'race_control', 'stints', 'weather', 'location'], fields: ['slots'], records: inp.slots.reduce((a, s) => a + s.samples.length + (s.run?.samples.length ?? 0), 0) },
        presentation: canonicalReport(() => reportOf(inp, names, m, C, compat)),
      })} />
    </>
  );
  return <ToolLayout left={left} center={center} right={right} />;
}

type M = {
  sections: ReturnType<typeof slotSections>['sections']; all: ReturnType<typeof sectionMetrics> | null; agg: ReturnType<typeof aggregate> | null;
  lapSD: { sd: number | null; n: number }[]; trapSD: { sd: number | null; n: number }[]; pattern: (ReturnType<typeof patternConsistency>)[];
};
const unitOf = (u: string) => (u === 'km/h' ? speedUnit() : u === 'm' ? distUnit() : u);
const show = (v: number | null, u: string) => (v === null ? '—' : u === 'km/h' ? num(speedVal(v), 1) : u === 'm' ? num(distVal(v), 1) : u === 's' ? v.toFixed(3) : v.toFixed(2));

function generalRows(inp: SlotInputs, m: M) {
  const secs = (k: number, i: 1 | 2 | 3) => inp.slots[k].lap[`duration_sector_${i}`];
  return [
    { group: 'General performance', label: 'Lap time', unit: 's', kind: 'measured' as const, values: inp.slots.map(s => s.lap.lap_duration), n: '1 lap' },
    ...([1, 2, 3] as const).map(i => ({ group: 'General performance', label: `Sector ${i} time`, unit: 's', kind: 'measured' as const, values: inp.slots.map((_, k) => secs(k, i)), n: '1 lap' })),
    { group: 'General performance', label: 'Speed trap', unit: 'km/h', kind: 'measured' as const, values: inp.slots.map(s => s.lap.st_speed), n: '1 lap' },
    { group: 'General performance', label: 'Lap-to-lap variation (lap-time SD)', unit: 's', kind: 'statistical' as const, values: m.lapSD.map(x => (x.n >= STYLE_THRESHOLDS.minLaps ? x.sd : null)), n: tx('clean laps: {0}', { 0: m.lapSD.map(x => x.n).join(' / ') }) },
    { group: 'General performance', label: 'Speed consistency (speed-trap SD)', unit: 'km/h', kind: 'statistical' as const, values: m.trapSD.map(x => x.sd), n: tx('clean laps: {0}', { 0: m.trapSD.map(x => x.n).join(' / ') }) },
    { group: 'General performance', label: 'Driving-pattern consistency (braking-point SD)', unit: 'm', kind: 'statistical' as const, values: m.pattern.map(p => p?.brakeSD ?? null), n: m.pattern.map(p => (p ? tx('{0} laps × {1} corners', { 0: p.laps, 1: p.brakeCorners }) : tx('no 5-lap run'))) },
    { group: 'General performance', label: 'Driving-pattern consistency (minimum-speed SD)', unit: 'km/h', kind: 'statistical' as const, values: m.pattern.map(p => p?.minSpeedSD ?? null), n: m.pattern.map(p => (p ? tx('{0} laps × {1} corners', { 0: p.laps, 1: p.minCorners }) : tx('no 5-lap run'))) },
  ];
}

function MetricTable({ inp, names, m }: { inp: SlotInputs; names: string[]; m: M }) {
  const rows = [
    ...(m.agg ?? []).map(a => ({ group: a.def.group, label: a.def.label, unit: a.def.unit, kind: 'derived' as const, values: a.values, n: tx('{0} of {1} corners', { 0: a.common.length, 1: m.sections.length }) })),
    ...generalRows(inp, m),
  ];
  return (
    <Panel title={tx('Metric comparison')} actions={<><Tag kind="measured" /><Tag kind="derived" /><Tag kind="statistical" /></>} bodyClass="p-0">
      {!m.agg && <NotAvailable reason="Corner metrics need car data for every lap and at least one corner section." />}
      <DataTable caption={tx('Metric comparison')} rows={rows} rowKey={r => r.label}
        columns={[
          { key: 'g', label: tx('Group'), render: r => tx(r.group) },
          { key: 'm', label: tx('Metric'), render: r => <span>{tx(r.label)} <span className="text-muted">· {unitOf(r.unit)}</span></span>, className: 'whitespace-normal min-w-[180px]' },
          ...names.map((n, k) => ({ key: `v${k}`, label: n, render: (r: typeof rows[number]) => (r.values[k] === null || r.values[k] === undefined ? <span className="text-muted">{tx('n/a')}</span> : r.unit === 's' && r.label === 'Lap time' ? lapTime(r.values[k]) : show(r.values[k]!, r.unit)), mono: true, align: 'right' as const })),
          { key: 'n', label: tx('Observations'), render: r => (Array.isArray(r.n) ? r.n.map(x => tx(x)).join(' / ') : tx(r.n)), className: 'whitespace-normal text-muted text-[11px] min-w-[120px]' },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Corner metrics are averaged (time: summed) over the corners where every driver has a value; n/a means the data needed is missing for that driver. The OpenF1 brake channel is on/off, so braking intensity is the deceleration from the speed trace, and the brake release is located to one sample.')} <Term k="sd">{tx('SD')}</Term></p>
    </Panel>
  );
}

function CornerDiffs({ names, m }: { names: string[]; m: M }) {
  const all = m.all!;
  const rows = m.sections.map((s, k) => ({ s, k }));
  return (
    <Panel title={tx('Corner-by-corner differences')} actions={<Tag kind="derived" />} bodyClass="p-0">
      <DataTable caption={tx('Corner-by-corner differences')} rows={rows} rowKey={r => r.s.id}
        columns={[
          { key: 'c', label: tx('Corner'), render: r => <button className="num hover:underline" onClick={() => setQuery({ corner: r.s.id })}>{r.s.label}</button>, sort: r => r.s.apex },
          { key: 'm0', label: tx('{0} min {1}', { 0: names[0], 1: speedUnit() }), render: r => num(speedVal(all[0][r.k].minSpeed), 0), mono: true, align: 'right' },
          ...names.slice(1).flatMap((n, j) => [
            { key: `t${j}`, label: tx('{0} Δ time s', { 0: n }), render: (r: typeof rows[number]) => { const v = compareCorner(all[0][r.k], all[j + 1][r.k]).time; return v === null ? '—' : <span className={v > 0 ? 'text-red' : 'text-lime'}>{delta(v)}</span>; }, mono: true, align: 'right' as const },
            { key: `b${j}`, label: tx('{0} brakes later {1}', { 0: n, 1: distUnit() }), render: (r: typeof rows[number]) => { const v = compareCorner(all[0][r.k], all[j + 1][r.k]).brakeLater; return v === null ? '—' : delta(distVal(v), 0); }, mono: true, align: 'right' as const },
            { key: `v${j}`, label: tx('{0} Δ min {1}', { 0: n, 1: speedUnit() }), render: (r: typeof rows[number]) => { const v = compareCorner(all[0][r.k], all[j + 1][r.k]).min; return v === null ? '—' : delta(speedVal(v), 0); }, mono: true, align: 'right' as const },
          ]),
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Differences are driver minus {0} over the same section: positive time = slower, positive braking = starts braking later, positive speed = faster at the apex.', { 0: names[0] })}</p>
    </Panel>
  );
}

function reportOf(inp: SlotInputs, names: string[], m: M & { grid: ReturnType<typeof gridRows> | null }, C: { cyan: string; orange: string; text: string; lime: string }, compat: { blocking: string[]; warnings: string[] }) {
  const statements = m.all ? styleSummary(names, m.sections, m.all, m.lapSD, { dist: fmtDist, speed: fmtSpeed }) : [];
  const r0 = inp.slots[0];
  const general = generalRows(inp, m);
  return {
    type: 'style' as const, title: `Driver comparison · ${names.join(' vs ')}`, championship: 'f1' as const,
    season: r0.year, event: r0.event, circuit: String(r0.circuit), session: [...new Set(inp.slots.map(s => `${s.year} ${s.sessionType}`))].join(' / '),
    sources: ['OpenF1 car_data, laps, race_control, stints, weather, location', inp.corners ? `MultiViewer corners (${inp.layoutYear} layout)` : 'Manual sections'], link: window.location.hash,
    params: Object.fromEntries(inp.slots.map((s, k) => [`Driver ${k + 1}`, `${names[k]} · ${s.driver?.full_name ?? '—'} · ${s.driver?.team_name ?? '—'} · session ${s.session}`])),
    findings: [...statements, ...compat.warnings.map(text => ({ text: `Compatibility: ${text}`, kind: 'note' as const }))],
    tables: [
      { title: 'Metric comparison', kind: 'derived' as const, columns: ['Metric', 'Unit', ...names, 'Observations'],
        rows: [...(m.agg ?? []).map(a => [a.def.label, a.def.unit, ...a.values.map(v => (v === null ? 'n/a' : +v.toFixed(3))), `${a.common.length} corners`]), ...general.map(g => [g.label, g.unit, ...g.values.map(v => (v === null || v === undefined ? 'n/a' : +v.toFixed(3))), Array.isArray(g.n) ? g.n.join(' / ') : g.n])] },
      ...(m.all ? [{ title: 'Corner-by-corner differences (vs ' + names[0] + ')', kind: 'derived' as const, columns: ['Corner', ...names.slice(1).flatMap(n => [`${n} Δ time (s)`, `${n} brakes later (m)`, `${n} Δ min (km/h)`])],
        rows: m.sections.map((s, k) => [s.label, ...names.slice(1).flatMap((_, j) => { const c = compareCorner(m.all![0][k], m.all![j + 1][k]); return [num(c.time, 3), num(c.brakeLater, 0), num(c.min, 0)]; })]) }] : []),
      { title: 'Analysis limitations', kind: 'note' as const, columns: ['Limitation'], rows: model('driver-style')!.limitations.concat(model('corner-analysis')!.limitations).map(x => [x]) },
    ],
    charts: m.grid ? [
      { title: 'Speed', kind: 'measured' as const, x: 'Distance (m)', unit: 'km/h', series: m.grid.laps.map((l, k) => ({ name: names[k], color: [C.cyan, C.orange, C.lime, '#C792EA'][k], points: thin(m.grid!.grid.map((d, i) => [d, l.speed[i] ?? 0] as [number, number])) })) },
      { title: 'Time delta to ' + names[0], kind: 'derived' as const, x: 'Distance (m)', unit: 's', series: m.grid.delta.slice(1).map((dl, j) => ({ name: `${names[j + 1]} − ${names[0]}`, color: [C.orange, C.lime, '#C792EA'][j], points: thin(m.grid!.grid.map((d, i) => [d, dl[i] ?? 0] as [number, number])) })) },
    ] : [],
    notes: '',
  };
}
