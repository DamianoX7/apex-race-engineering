import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ConfigBar, Limitations, SimulationNotice, Term, WorkflowStatus, type InputSource } from '../../components/Engineering.tsx';
import { useConfigs } from '../../data/configs.ts';
import { createReport } from '../../data/reproduce.ts';
import { MEASURED_UNCERTAINTY, model } from '../../analysis/models.ts';
import { canonical } from '../../lib/fingerprint.ts';
import type { F1StrategyExtra, WecStrategyExtra } from '../../analysis/runners.ts';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus, Trash2 } from 'lucide-react';
import { setQuery, useRoute } from '../../app/router.ts';
import { DARK_SERIES, usePalette } from '../../app/theme.ts';
import { ReportButton } from '../../components/ReportButton.tsx';
import { F1EventFrequency, WecEventFrequency } from '../../components/EventFrequency.tsx';
import { ChampionshipSwitch, F1SessionPicker, ToolLayout, useParams } from '../../components/ToolKit.tsx';
import { ChartFigure } from '../../components/ChartFigure.tsx';
import { btn, DataTable, PageHeader, Panel, Select, Tag, Unavailable } from '../../components/ui.tsx';
import { useTimingSelection } from '../../components/wec/Timing.tsx';
import { sessionBasics } from '../../data/f1/f1.ts';
import { lapIssues } from '../../data/f1/laps.ts';
import { circuitInfo } from '../../data/f1/multiviewer.ts';
import { COMPOUND_COLOUR, openf1 } from '../../data/f1/openf1.ts';
import { durationLabel, wec } from '../../data/wec/dataset.ts';
import { pitStops, stints as wecStints } from '../../data/wec/timing.ts';
import { delta, lapTime, raceTime } from '../../lib/format.ts';
import { mean, median } from '../../lib/stats.ts';
import { F1_RANGES, f1Sensitivity, simulateF1, simulateWec, stopTemplates, timeAtLap, WEC_RANGES, wecSensitivity, type F1Neutral, type F1Params, type F1Ranges, type F1Stint, type WecDriver, type WecNeutral, type WecParams, type WecRanges, type WecScenario } from '../../lib/strategy.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { fitStints } from '../../analysis/tyres.ts';
import { t as tx, tn } from '../../i18n/index.ts';
import { canonicalReport } from '../../data/reportText.ts';

const SCEN_COLOURS = DARK_SERIES.slice(0, 6);
const MAX_SCEN = 6;

function NumField({ label, value, onChange, step = 0.1, unit }: { label: React.ReactNode; value: number | null; onChange: (v: number | null) => void; step?: number; unit?: string }) {
  // Explicit for/id: a glossary button inside the label must not become the labelled control.
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="label">{tn(label)}{unit ? ` · ${unit}` : ''}</label>
      <input id={id} type="number" step={step} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className={`num h-8 border bg-panel-2 px-2 ${value === null ? 'border-orange/60' : 'border-line'}`} />
    </div>
  );
}

export default function Strategy() {
  const p = useParams();
  return (
    <div>
      <PageHeader title={tx('Advanced Strategy')} subtitle={tx('Scenario planning. Outputs are simulated estimates from the parameters shown, never race results.')} />
      <WorkflowStatus current="ran" mark={['selected']} optional={['imported', 'validated', 'reviewed', 'compared']} />
      {p.c === 'wec' ? <WecStrategy /> : <F1Strategy />}
    </div>
  );
}

/* ---------- Formula 1 ---------- */

/** 25th and 75th percentiles (linear interpolation between order statistics). */
function quartiles(xs: number[]): [number, number] {
  const v = [...xs].sort((a, c) => a - c), q = (p: number) => { const i = (v.length - 1) * p, lo = Math.floor(i); return v[lo] + (v[Math.ceil(i)] - v[lo]) * (i - lo); };
  return [q(0.25), q(0.75)];
}

async function deriveF1(session: number, signal?: AbortSignal) {
  const [b, rc, st, weather] = await Promise.all([sessionBasics(session, signal), openf1.raceControl(session, signal), openf1.stints(session, signal), openf1.weather(session, signal)]);
  const fits = fitStints(b, lapIssues(b.laps, rc), st, weather, 0).filter(f => f.slope !== null && f.stint.compound);
  const byCompound: Record<string, { pace0: number; deg: number; n: number; spread: [number, number] | null }> = {};
  for (const c of new Set(fits.map(f => f.stint.compound!))) {
    const own = fits.filter(f => f.stint.compound === c);
    const intercepts = own.map(f => mean(f.used.map(u => u.time))! - f.slope! * mean(f.used.map(u => u.age))!);
    byCompound[c] = { pace0: median(intercepts)!, deg: median(own.map(f => f.slope!))!, n: own.length, spread: own.length >= 4 ? quartiles(own.map(f => f.slope!)) : null };
  }
  const base = Math.min(...Object.values(byCompound).map(x => x.pace0));
  const ci = await circuitInfo(b.session.circuit_key, b.session.year).catch(() => null);
  const pitLoss = ci && !Array.isArray(ci) && ci.pitLoss?.normal ? Number(ci.pitLoss.normal) : null;
  const scLoss = ci && !Array.isArray(ci) && ci.pitLoss?.sc ? Number(ci.pitLoss.sc) : null, vscLoss = ci && !Array.isArray(ci) && ci.pitLoss?.vsc ? Number(ci.pitLoss.vsc) : null;
  const params: F1Params = {
    laps: Math.max(...b.laps.map(l => l.lap_number)), basePace: +base.toFixed(3), pitLoss: pitLoss ?? 0, fuelGain: 0, stopTime: 0, scPitLoss: scLoss, vscPitLoss: vscLoss, scLapTime: null, vscLapTime: null, neutral: [], traffic: null, weather: null, regSource: '',
    compounds: Object.fromEntries(Object.entries(byCompound).map(([c, x]) => [c, { offset: +(x.pace0 - base).toFixed(3), deg: +x.deg.toFixed(4) }])),
  };
  const degSpread = Object.fromEntries(Object.entries(byCompound).filter(([, x]) => x.spread).map(([c, x]) => [c, x.spread!]));
  return { b, params, degSpread, pitLossKnown: pitLoss !== null, scKnown: scLoss !== null, vscKnown: vscLoss !== null, counts: Object.fromEntries(Object.entries(byCompound).map(([c, x]) => [c, x.n])), layoutYear: ci && !Array.isArray(ci) ? ci.year : null };
}

type Scenario = { name: string; stints: F1Stint[]; neutral?: boolean };

function defaultScenarios(params: F1Params): Scenario[] {
  const dry = ['SOFT', 'MEDIUM', 'HARD'].filter(c => params.compounds[c]);
  const cs = dry.length >= 2 ? dry : Object.keys(params.compounds);
  if (!cs.length) return [];
  const L = params.laps, a = Math.round(L * 0.45), b = Math.round(L * 0.3), c = Math.round(L * 0.35);
  return [
    { name: 'A · one stop', stints: [{ compound: cs[cs.length > 2 ? 1 : 0], laps: a }, { compound: cs[cs.length - 1], laps: L - a }] },
    { name: 'B · two stops', stints: [{ compound: cs[0], laps: b }, { compound: cs[Math.min(1, cs.length - 1)], laps: c }, { compound: cs[cs.length - 1], laps: L - b - c }] },
  ];
}

function F1Strategy() {
  const p = useParams();
  const { query } = useRoute();
  const cfg = useConfigs().find(c => c.id === query.get('cfg') && c.type === 'strategy-f1');
  const derived = useAsync(sig => (p.s ? deriveF1(p.s, sig) : Promise.resolve(null)), [p.s]);
  const [params, setParams] = useState<F1Params | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const [fromConfig, setFromConfig] = useState(false);
  useEffect(() => {
    const ex = cfg?.extra as F1StrategyExtra | null | undefined;
    setEdited(new Set());
    if (ex?.params) { setParams(ex.params); setScenarios(ex.scenarios); setFromConfig(true); return; }
    const d = derived.data;
    const next: F1Params = d?.params ?? { laps: 57, basePace: 0, pitLoss: 0, fuelGain: 0, compounds: { SOFT: { offset: 0, deg: 0 }, MEDIUM: { offset: 0, deg: 0 }, HARD: { offset: 0, deg: 0 } } };
    setParams(next);
    setScenarios(defaultScenarios(next));
    setFromConfig(false);
    // Re-applied only when the loaded configuration (id or version) changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [derived.data, cfg?.id, cfg?.version]);
  // Provenance of every input: derived from the race, loaded from a configuration, edited by hand, or a default.
  const change = (next: F1Params) => {
    if (params) {
      const keys = new Set(edited);
      for (const k of new Set([...Object.keys(next), ...Object.keys(params)]) as Set<keyof F1Params>) if (k !== 'compounds' && canonical(next[k] ?? null) !== canonical(params[k] ?? null)) keys.add(k);
      for (const c of Object.keys(next.compounds)) if (canonical(next.compounds[c]) !== canonical(params.compounds[c])) keys.add(c);
      setEdited(keys);
    }
    setParams(next);
  };
  const src = (k: string): InputSource => (edited.has(k) ? 'manual' : fromConfig ? 'config' : ['fuelGain', 'stopTime', 'traffic', 'weather', 'neutral'].includes(k) ? 'default' : ['scLapTime', 'vscLapTime', 'regSource'].includes(k) ? 'manual'
    : derived.data && !(k === 'pitLoss' && !derived.data.pitLossKnown) && !(k === 'scPitLoss' && !derived.data.scKnown) && !(k === 'vscPitLoss' && !derived.data.vscKnown) ? 'derived' : 'manual');
  const scope = { season: String(p.season), s: p.s !== null ? String(p.s) : '' };

  const left = (
    <>
      <ChampionshipSwitch />
      <F1SessionPicker filter={t => t === 'Race'} />
      <p className="text-[11px] text-muted">{p.s ? (derived.loading ? tx('Deriving parameters from this race…') : derived.error ? tx('Could not derive: {0}', { 0: derived.error.message }) : tx('Parameters below were derived from this race; edit any of them.')) : tx('Pick a race to derive parameters, or enter them by hand.')}</p>
      {params && <F1ParamEditor params={params} onChange={change} counts={derived.data?.counts} pitLossKnown={!!derived.data?.pitLossKnown} />}
      {derived.data && <p className="text-[11px] text-orange">{tx('Degradation slopes derived from stints are applied over whole stints here: beyond {0} laps after the fitted laps, stint fits did not beat constant pace in the 0.8 validation (record {1}), so this is an assumption, not a validated prediction.', { 0: MEASURED_UNCERTAINTY.tyreSupportedAhead, 1: MEASURED_UNCERTAINTY.tyreRecord })}</p>}
      {params && <ConfigBar type="strategy-f1" params={scope} extra={{ params, scenarios }} />}
    </>
  );
  if (!params) return <ToolLayout left={left} center={null} />;
  const missing = !params.basePace || !params.pitLoss;
  return <ToolLayout left={left} center={missing
    ? <Panel title={tx('Scenarios')}><Unavailable>{tx('Enter a base pace and pit-loss time (orange fields) before simulating')}{p.s && derived.data && !derived.data.pitLossKnown ? tx(': no pit-loss estimate is published for this circuit') : ''}.</Unavailable></Panel>
    : <F1Scenarios params={params} scenarios={scenarios} setScenarios={setScenarios} source={fromConfig ? `configuration “${cfg?.name}” v${cfg?.version}` : derived.data ? `${derived.data.b.event} ${derived.data.b.session.year}` : 'manual entry'} b={derived.data?.b ?? null} layoutYear={derived.data?.layoutYear ?? null} src={src} scope={scope} degSpread={fromConfig ? undefined : derived.data?.degSpread} />} />;
}

function F1ParamEditor({ params, onChange, counts, pitLossKnown }: { params: F1Params; onChange: (p: F1Params) => void; counts?: Record<string, number>; pitLossKnown: boolean }) {
  const C = usePalette();
  const set = (patch: Partial<F1Params>) => onChange({ ...params, ...patch });
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <div className="label">{tx('Parameters')}</div>
      <div className="grid grid-cols-2 gap-2">
        <NumField label={tx('Race laps')} step={1} value={params.laps} onChange={v => set({ laps: v ?? 0 })} />
        <NumField label={tx('Base pace')} unit="s" value={params.basePace || null} onChange={v => set({ basePace: v ?? 0 })} />
        <NumField label={<Term k="pitloss" c="f1">{tx('Pit loss')}</Term>} unit="s" value={params.pitLoss || null} onChange={v => set({ pitLoss: v ?? 0 })} />
        <NumField label={tx('Fuel gain')} unit="s/lap" step={0.01} value={params.fuelGain} onChange={v => set({ fuelGain: v ?? 0 })} />
        <NumField label={tx('Stationary time')} unit="s" value={params.stopTime ?? 0} onChange={v => set({ stopTime: v ?? 0 })} />
      </div>
      <table className="w-full text-[12px]">
        <caption className="sr-only">{tx('Compound models')}</caption>
        <thead><tr><th className="label text-left">{tx('Compound')}</th><th className="label text-left">{tx('Offset s')}</th><th className="label text-left">{tx('Deg s/lap')}</th></tr></thead>
        <tbody>
          {Object.entries(params.compounds).map(([c, m]) => (
            <tr key={c}>
              <td className="py-1" style={{ color: COMPOUND_COLOUR[c] && C.map(COMPOUND_COLOUR[c]) }}>{tn(c)}{counts?.[c] ? <span className="text-muted"> ({tn(counts[c])})</span> : ''}{m.deg < 0 && <span className="block text-[10px] text-orange">{tx('negative: laps got faster')}</span>}</td>
              {(['offset', 'deg'] as const).map(k => (
                <td key={k} className="pr-1"><input type="number" step={k === 'deg' ? 0.005 : 0.05} value={m[k]} aria-label={`${c} ${k}`}
                  onChange={e => set({ compounds: { ...params.compounds, [c]: { ...m, [k]: Number(e.target.value) } } })} className="num h-7 w-full border border-line bg-panel-2 px-1.5" /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-muted">
        {tx('Offsets and degradation: medians of stint fits on clean laps (count in brackets), not fuel-corrected. A negative slope means fuel burn or an improving (drying, rubbering-in) track outweighed tyre wear in that race. Pit loss:')} {pitLossKnown ? tx('MultiViewer estimate for this circuit') : tx('enter your own')}{tx('. Fuel gain 0 means fuel burn is not modelled separately.')} {tx('Stationary time is added to the pit-lane loss; leave 0 when the pit-loss value already includes the stop.')}
      </p>
      <details className="border-t border-line pt-2">
        <summary className="label cursor-pointer">{tx('Tyre cliff (optional)')}</summary>
        <table className="mt-1 w-full text-[12px]">
          <caption className="sr-only">{tx('Tyre cliff')}</caption>
          <thead><tr><th className="label text-left">{tx('Compound')}</th><th className="label text-left">{tx('After age')}</th><th className="label text-left">{tx('Extra s/lap')}</th></tr></thead>
          <tbody>{Object.entries(params.compounds).map(([c, m]) => (
            <tr key={c}><td className="py-1" style={{ color: COMPOUND_COLOUR[c] && C.map(COMPOUND_COLOUR[c]) }}>{tn(c)}</td>
              <td className="pr-1"><input type="number" step={1} value={m.cliffAge ?? ''} aria-label={tx('{0} cliff age', { 0: c })} onChange={e => set({ compounds: { ...params.compounds, [c]: { ...m, cliffAge: e.target.value === '' ? null : Number(e.target.value) } } })} className="num h-7 w-full border border-line bg-panel-2 px-1.5" /></td>
              <td className="pr-1"><input type="number" step={0.05} value={m.cliffDeg ?? ''} aria-label={tx('{0} cliff degradation', { 0: c })} onChange={e => set({ compounds: { ...params.compounds, [c]: { ...m, cliffDeg: e.target.value === '' ? null : Number(e.target.value) } } })} className="num h-7 w-full border border-line bg-panel-2 px-1.5" /></td></tr>
          ))}</tbody>
        </table>
        <p className="text-[11px] text-muted">{tx('After the cliff age, lap time grows by the extra amount per lap on top of the linear degradation. Empty = no cliff. Use a piecewise fit from Tyre Performance as evidence where one was selected.')}</p>
      </details>
      <F1Advanced params={params} set={set} />
    </div>
  );
}

function F1Advanced({ params, set }: { params: F1Params; set: (p: Partial<F1Params>) => void }) {
  const ev = params.neutral ?? [];
  const setEv = (i: number, patch: Partial<F1Neutral>) => set({ neutral: ev.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  return (
    <>
      <div className="space-y-1.5 border-t border-line pt-2">
        <div className="flex items-center justify-between"><span className="label"><Term k="sc" c="f1">{tx('Safety Car / VSC periods')}</Term></span>
          <button className={btn} onClick={() => set({ neutral: [...ev, { kind: 'SC', lap: Math.max(1, Math.round(params.laps / 2)), laps: 4 }] })}><Plus size={13} /> {tx('Period')}</button></div>
        {!ev.length && <p className="text-[11px] text-muted">{tx('None: no neutralisation is simulated. Add a period to compare strategies under a Safety Car or VSC scenario; no probability is estimated.')}</p>}
        {ev.map((n, i) => (
          <div key={i} className="grid grid-cols-[72px_1fr_1fr_auto] items-end gap-1.5">
            <Select label={tx('Type')} value={n.kind} options={[{ value: 'SC', label: 'SC' }, { value: 'VSC', label: 'VSC' }]} onChange={v => setEv(i, { kind: v })} />
            <NumField label={tx('From lap')} step={1} value={n.lap} onChange={v => setEv(i, { lap: v ?? 1 })} />
            <NumField label={tx('Laps')} step={1} value={n.laps} onChange={v => setEv(i, { laps: v ?? 1 })} />
            <button className="mb-1.5 text-muted hover:text-red" aria-label={tx('Remove period {0}', { 0: i + 1 })} onClick={() => set({ neutral: ev.filter((_, k) => k !== i) })}><Trash2 size={13} /></button>
          </div>
        ))}
        {ev.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {ev.some(n => n.kind === 'SC') && <><NumField label={tx('SC lap time')} unit="s" value={params.scLapTime ?? null} onChange={v => set({ scLapTime: v })} /><NumField label={tx('Stop under SC')} unit="s" value={params.scPitLoss ?? null} onChange={v => set({ scPitLoss: v })} /></>}
            {ev.some(n => n.kind === 'VSC') && <><NumField label={tx('VSC lap time')} unit="s" value={params.vscLapTime ?? null} onChange={v => set({ vscLapTime: v })} /><NumField label={tx('Stop under VSC')} unit="s" value={params.vscPitLoss ?? null} onChange={v => set({ vscPitLoss: v })} /></>}
          </div>
        )}
      </div>
      <div className="space-y-1.5 border-t border-line pt-2">
        <div className="label">{tx('Traffic and weather assumptions')}</div>
        <div className="grid grid-cols-2 gap-2">
          <NumField label={tx('Traffic laps after a stop')} step={1} value={params.traffic?.laps ?? 0} onChange={v => set({ traffic: v ? { laps: v, loss: params.traffic?.loss ?? 0 } : null })} />
          <NumField label={tx('Traffic loss')} unit="s/lap" step={0.05} value={params.traffic?.loss ?? 0} onChange={v => set({ traffic: v ? { laps: params.traffic?.laps ?? 1, loss: v } : null })} />
          <NumField label={tx('Weather from lap')} step={1} value={params.weather?.from ?? null} onChange={v => set({ weather: v ? { from: v, to: params.weather?.to ?? v, delta: params.weather?.delta ?? 0 } : null })} />
          <NumField label={tx('Weather to lap')} step={1} value={params.weather?.to ?? null} onChange={v => set({ weather: params.weather && v ? { ...params.weather, to: v } : params.weather ?? null })} />
          <NumField label={tx('Weather lap-time change')} unit="s/lap" step={0.1} value={params.weather?.delta ?? 0} onChange={v => set({ weather: params.weather ? { ...params.weather, delta: v ?? 0 } : null })} />
        </div>
        <p className="text-[11px] text-muted">{tx('0 or empty = not modelled. Traffic adds a fixed loss to the first laps after each stop; weather adds a fixed lap-time change to a lap range on the same tyres (no switch to wet tyres).')}</p>
      </div>
      <label className="flex flex-col gap-1 border-t border-line pt-2">
        <span className="label">{tx('Regulation source')}</span>
        <input value={params.regSource ?? ''} onChange={e => set({ regSource: e.target.value })} placeholder={tx('e.g. FIA F1 Sporting Regulations 2026, Art. …')} className="h-8 border border-line bg-panel-2 px-2" />
      </label>
    </>
  );
}

function F1Scenarios({ params, scenarios, setScenarios, source, b, layoutYear, src, scope, degSpread }: { params: F1Params; scenarios: Scenario[]; setScenarios: (s: Scenario[]) => void; source: string; b: Awaited<ReturnType<typeof sessionBasics>> | null; layoutYear: number | null; src: (k: string) => InputSource; scope: Record<string, string>; degSpread?: Record<string, [number, number]> }) {
  const C = usePalette();
  const compounds = Object.keys(params.compounds);
  const results = useMemo(() => scenarios.map(s => ({ s, r: simulateF1(params, s.stints, s.neutral !== false) })), [params, scenarios]);
  const hasNeutral = !!params.neutral?.length;
  const withoutSc = useMemo(() => scenarios.map(s => simulateF1(params, s.stints, false).total), [params, scenarios]);
  const valid = results.filter(x => !x.r.issues.length);
  const best = valid.length ? Math.min(...valid.map(x => x.r.total)) : null;
  const bestRun = valid.find(x => x.r.total === best);
  const chart = useMemo(() => {
    if (!bestRun) return [];
    const cum = (xs: number[]) => xs.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], []);
    const ref = cum(bestRun.r.lapTimes);
    const series = results.map(x => cum(x.r.lapTimes));
    return ref.map((_, i) => Object.fromEntries([['lap', i + 1], ...results.map((x, k) => [x.s.name, series[k][i] !== undefined ? +(series[k][i] - ref[i]).toFixed(3) : null])]));
  }, [results, bestRun]);
  const update = (i: number, s: Scenario) => setScenarios(scenarios.map((x, k) => (k === i ? s : x)));

  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        {scenarios.map((s, i) => {
          const r = results[i].r;
          return (
            <Panel key={i} title={<span style={{ color: C.map(SCEN_COLOURS[i]) }}>{tn(s.name)}</span>} actions={<button className="text-muted hover:text-red" aria-label={tx('Remove {0}', { 0: s.name })} onClick={() => setScenarios(scenarios.filter((_, k) => k !== i))}><Trash2 size={14} /></button>}>
              <ol className="space-y-1.5">
                {s.stints.map((st, j) => (
                  <li key={j} className="flex items-end gap-2">
                    <Select className="flex-1" label={tx('Stint {0}', { 0: j + 1 })} value={st.compound} options={compounds.map(c => ({ value: c, label: c }))}
                      onChange={v => update(i, { ...s, stints: s.stints.map((x, k) => (k === j ? { ...x, compound: v } : x)) })} />
                    <NumField label={tx('Laps')} step={1} value={st.laps} onChange={v => update(i, { ...s, stints: s.stints.map((x, k) => (k === j ? { ...x, laps: v ?? 0 } : x)) })} />
                    <button className="mb-1.5 text-muted hover:text-red disabled:opacity-30" disabled={s.stints.length < 2} aria-label={tx('Remove stint {0}', { 0: j + 1 })} onClick={() => update(i, { ...s, stints: s.stints.filter((_, k) => k !== j) })}><Trash2 size={13} /></button>
                  </li>
                ))}
              </ol>
              <button className={`${btn} mt-2`} onClick={() => update(i, { ...s, stints: [...s.stints, { compound: compounds[0], laps: 1 }] })}><Plus size={13} /> {tx('Stint')}</button>
              {hasNeutral && <label className="mt-2 flex items-center gap-2 text-[12px]"><input type="checkbox" checked={s.neutral !== false} onChange={e => update(i, { ...s, neutral: e.target.checked })} /> {tx('Apply the Safety Car / VSC periods')}</label>}
              {r.issues.map(m => <p key={m} className="mt-2 text-[12px] text-orange">{tn(m)}</p>)}
            </Panel>
          );
        })}
      </div>
      {scenarios.length < MAX_SCEN && (
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => setScenarios([...scenarios, { name: `${'ABCDEF'[scenarios.length]} · custom`, stints: [{ compound: compounds[0], laps: Math.round(params.laps / 2) }, { compound: compounds[compounds.length - 1], laps: params.laps - Math.round(params.laps / 2) }] }])}><Plus size={13} /> {tx('Custom scenario')}</button>
          {stopTemplates(params.laps, compounds).map(t => <button key={t.name} className={btn} onClick={() => setScenarios([...scenarios, { name: `${'ABCDEF'[scenarios.length]} · ${t.name.toLowerCase()}`, stints: t.stints }])}><Plus size={13} /> {tx(t.name)}</button>)}
        </div>
      )}
      <p className="text-[11px] text-muted">{tx('Templates split the race evenly; edit the stints. No plan is assumed optimal: the table ranks only the scenarios you enter, under the inputs shown.')}</p>

      <Panel title={tx('Scenario comparison')} actions={<Tag kind="simulated" />} bodyClass="p-0">
        <DataTable
          caption={tx('Scenario comparison')}
          rows={results}
          rowKey={x => x.s.name}
          columns={[
            { key: 'n', label: tx('Scenario'), render: x => <span style={{ color: C.map(SCEN_COLOURS[results.indexOf(x)]) }}>{tn(x.s.name)}</span> },
            { key: 'st', label: tx('Stops'), render: x => x.r.stops, mono: true, align: 'right' },
            { key: 'len', label: tx('Stint lengths'), render: x => x.s.stints.map(s => s.laps).join(' · '), mono: true },
            { key: 'ty', label: tx('Tyres'), render: x => x.s.stints.map(s => s.compound[0]).join(' → '), mono: true },
            { key: 't', label: tx('Est. race time'), render: x => (x.r.issues.length ? <span className="text-orange">{tx('invalid')}</span> : raceTime(x.r.total)), mono: true, align: 'right' },
            { key: 'd', label: tx('Δ to best'), render: x => (x.r.issues.length || best === null ? '—' : x.r.total === best ? <span className="text-lime">{tx('FASTEST AMONG ENTERED SCENARIOS')}</span> : delta(x.r.total - best)), mono: true, align: 'right' },
            { key: 'pl', label: tx('Est. pit loss s'), render: x => x.r.pitLossTotal.toFixed(1), mono: true, align: 'right' },
            { key: 'tr', label: tx('Traffic impact s'), render: x => (params.traffic ? x.r.trafficTotal.toFixed(1) : tx('not modelled')), mono: true, align: 'right' },
            ...(hasNeutral ? [
              { key: 'nl', label: tx('SC/VSC laps · cheaper stops'), render: (x: typeof results[number]) => `${x.r.neutralLaps} · ${x.r.cheapStops}`, mono: true, align: 'right' as const },
              { key: 'si', label: tx('SC scenario impact s'), render: (x: typeof results[number]) => (x.r.issues.length || x.s.neutral === false ? '—' : delta(x.r.total - withoutSc[results.indexOf(x)])), mono: true, align: 'right' as const },
            ] : []),
          ]}
        />
      </Panel>
      <Panel title={tx('Estimated tyre performance per stint')} actions={<Tag kind="simulated" />} bodyClass="p-0">
        <DataTable caption={tx('Estimated tyre performance per stint')} rows={results.flatMap(x => x.r.stints.map((st, j) => ({ x, st, j })))} rowKey={y => `${y.x.s.name}${y.j}`}
          columns={[
            { key: 'n', label: tx('Scenario'), render: y => tn(y.x.s.name) },
            { key: 'k', label: tx('Stint'), render: y => y.j + 1, mono: true },
            { key: 'c', label: tx('Compound'), render: y => <span style={{ color: COMPOUND_COLOUR[y.st.compound] && C.map(COMPOUND_COLOUR[y.st.compound]) }}>{tn(y.st.compound)}</span> },
            { key: 'l', label: tx('Laps'), render: y => `${y.st.startLap}–${y.st.startLap + y.st.laps - 1}`, mono: true },
            { key: 'f', label: tx('First lap'), render: y => lapTime(y.st.first), mono: true, align: 'right' },
            { key: 'z', label: tx('Last lap'), render: y => lapTime(y.st.last), mono: true, align: 'right' },
            { key: 'm', label: tx('Mean lap'), render: y => lapTime(y.st.mean), mono: true, align: 'right' },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Modelled lap times without stop losses: base + offset + degradation × age − fuel gain, plus traffic, weather and SC/VSC laps where set.')}</p>
      </Panel>
      {chart.length > 0 && (
        <Panel title={tx('Cumulative gap to {0} · s', { 0: bestRun?.s.name })} actions={<Tag kind="simulated" />}>
          <ChartFigure title={tx('Cumulative gap to the best scenario by lap')} rows={chart}
            columns={[{ key: 'lap', label: 'Lap' }, ...results.map(x => ({ key: x.s.name, label: `${x.s.name} · ${tx('gap to {0}', { 0: bestRun?.s.name ?? '' })}`, unit: 's', kind: 'simulated' as const, format: (v: number) => v.toFixed(3) }))]}>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart title={tx('Cumulative gap to the best scenario by lap')} data={chart} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
              <XAxis dataKey="lap" tick={{ fill: C.muted }} stroke={C.grid} />
              <YAxis tick={{ fill: C.muted }} stroke={C.grid} width={44} />
              <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={v => delta(Number(v))} labelFormatter={v => `Lap ${v}`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {results.map((x, i) => <Line key={x.s.name} dataKey={x.s.name} stroke={C.map(SCEN_COLOURS[i])} dot={false} isAnimationActive={false} strokeWidth={1.4} />)}
            </LineChart>
          </ResponsiveContainer>
          </ChartFigure>
          <p className="text-[11px] text-muted">{tx('Above zero: behind the best scenario at that lap. Pit stops show as steps.')}</p>
        </Panel>
      )}
      <F1SensitivityPanel params={params} scenarios={scenarios} degSpread={degSpread} />
      <F1EventFrequency circuitKey={b?.session.circuit_key ?? null} compact />
      <Limitations ids={['f1-strategy']} />
      <SimulationNotice modelId="f1-strategy" inputs={[
        ['Race laps', String(params.laps), src('laps')], ['Base pace', lapTime(params.basePace), src('basePace')], ['Pit loss', `${params.pitLoss} s`, src('pitLoss')], ['Stationary time', `${params.stopTime ?? 0} s`, src('stopTime')], ['Fuel gain', `${params.fuelGain} s/lap`, src('fuelGain')],
        ['SC/VSC periods', params.neutral?.length ? params.neutral.map(n => `${n.kind} L${n.lap}+${n.laps}`).join(', ') : 'none', src('neutral')],
        ...(params.neutral?.some(n => n.kind === 'SC') ? [['SC lap time / stop', `${params.scLapTime ?? '—'} s / ${params.scPitLoss ?? '—'} s`, src('scPitLoss')] as [string, string, InputSource]] : []),
        ...(params.neutral?.some(n => n.kind === 'VSC') ? [['VSC lap time / stop', `${params.vscLapTime ?? '—'} s / ${params.vscPitLoss ?? '—'} s`, src('vscPitLoss')] as [string, string, InputSource]] : []),
        ['Traffic', params.traffic ? `${params.traffic.loss} s/lap × ${params.traffic.laps} laps after stops` : 'not modelled', src('traffic')], ['Weather', params.weather ? `${params.weather.delta} s/lap, laps ${params.weather.from}–${params.weather.to}` : 'not modelled', src('weather')],
        ...Object.entries(params.compounds).map(([c, m]) => [c, `+${m.offset} s · ${m.deg} s/lap${m.cliffAge != null && m.cliffDeg ? ` · cliff after ${m.cliffAge} laps +${m.cliffDeg} s/lap` : ''}`, src(c)] as [string, string, InputSource]),
      ]} />
      <Panel title={tx('Applicable regulations')}>
        <ul className="list-disc space-y-0.5 pl-5 text-[12px]">
          <li>{tx('Two different dry compounds in a dry race: checked automatically for every scenario. Source: FIA Formula One Sporting Regulations of the selected season ({0}); verify the rule applies to that season.', { 0: b?.session.year ?? '—' })}</li>
          <li>{tx('Pit-lane loss and SC/VSC stop losses: MultiViewer estimates where published ({0} layout), otherwise your input. Not regulatory values.', { 0: layoutYear ?? '—' })}</li>
          <li>{tx('Regulation source you entered:')} {params.regSource ? tn(params.regSource) : <span className="text-orange">{tx('not given')}</span>}</li>
          <li>{tx('No other sporting regulation (tyre allocation, penalties, red flags) is checked.')}</li>
        </ul>
      </Panel>
      <p className="text-[11px] text-muted">{tx('Parameter source:')} {tn(source)}{layoutYear ? tx('; pit loss from MultiViewer ({0} layout)', { 0: layoutYear }) : ''}.</p>
      <ReportButton disabled={!results.length} create={() => createReport({ analysis: 'strategy-f1', params: scope, extra: { params, scenarios }, assumptions: model('f1-strategy')!.assumptions, presentation: canonicalReport(() => ({
        type: 'strategy', title: tx('Strategy scenarios · {0}', { 0: source }), championship: 'f1', season: b?.session.year ?? null, event: b?.event ?? '—', circuit: b?.session.circuit_short_name ?? '—', session: b?.session.session_name ?? 'Manual parameters',
        sources: b ? ['OpenF1 laps, stints, race_control, weather', 'MultiViewer pit loss'] : ['Manually entered parameters'], link: window.location.hash,
        params: { 'Race laps': String(params.laps), 'Base pace': `${params.basePace} s`, 'Pit loss': `${params.pitLoss} s`, 'Stationary time': `${params.stopTime ?? 0} s`, 'Fuel gain': `${params.fuelGain} s/lap`, 'SC/VSC periods': params.neutral?.length ? params.neutral.map(n => `${n.kind} lap ${n.lap} for ${n.laps}`).join(', ') : 'none', Traffic: params.traffic ? `${params.traffic.loss} s/lap × ${params.traffic.laps} laps` : 'not modelled', Weather: params.weather ? `${params.weather.delta} s/lap, laps ${params.weather.from}–${params.weather.to}` : 'not modelled', 'Regulation source': params.regSource || 'not given', ...Object.fromEntries(Object.entries(params.compounds).map(([c, m]) => [c, `offset ${m.offset} s, deg ${m.deg} s/lap`])) },
        findings: results.map(x => ({ text: `${x.s.name}: ${x.r.issues.length ? `invalid (${x.r.issues.join(' ')})` : `${raceTime(x.r.total)} with ${x.r.stops} stop(s)${best !== null && x.r.total !== best ? `, ${delta(x.r.total - best)} s behind the fastest entered scenario` : ', FASTEST AMONG ENTERED SCENARIOS'}`}.`, kind: 'simulated' as const })),
        tables: [{ title: tx('Scenarios'), kind: 'simulated', columns: ['Scenario', 'Stints', 'Stops', 'Estimated time', 'SC/VSC applied'], rows: results.map(x => [x.s.name, x.s.stints.map(s => `${s.compound} ${s.laps}`).join(' → '), x.r.stops, x.r.issues.length ? 'invalid' : raceTime(x.r.total), hasNeutral && x.s.neutral !== false ? 'yes' : 'no']) },
          { title: 'Estimated tyre performance per stint', kind: 'simulated', columns: ['Scenario', 'Stint', 'Compound', 'Laps', 'First lap (s)', 'Last lap (s)', 'Mean lap (s)'], rows: results.flatMap(x => x.r.stints.map((st, j) => [x.s.name, j + 1, st.compound, `${st.startLap}–${st.startLap + st.laps - 1}`, +st.first.toFixed(3), +st.last.toFixed(3), +st.mean.toFixed(3)])) },
          (() => { const sens = f1Sensitivity(params, scenarios, F1_RANGES, degSpread); return { title: 'Sensitivity (default ranges)', kind: 'simulated' as const, columns: ['Input', 'Change', 'Basis', ...scenarios.map(x => `${x.name} Δ (s)`), 'Fastest entered', 'Ranking'], rows: sens.rows.map(x => [x.input, x.change, x.basis, ...x.totals.map((t, k) => (t === null || sens.base[k] === null ? '—' : +(t - sens.base[k]!).toFixed(3))), x.fastest === null ? '—' : scenarios[x.fastest].name, x.rankingChanges ? 'changes' : 'unchanged']) }; })(),
          { title: 'Model limitations', kind: 'note', columns: ['Limitation'], rows: model('f1-strategy')!.limitations.map(x => [x]) }],
        charts: [], notes: '',
      })) })} />
    </>
  );
}

/* ---------- WEC ---------- */

function WecNeutralEditor({ params, set }: { params: WecParams; set: (p: Partial<WecParams>) => void }) {
  const ev = params.neutral ?? [];
  const setEv = (i: number, patch: Partial<WecNeutral>) => set({ neutral: ev.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-1.5 border-t border-line pt-2">
      <div className="flex items-center justify-between"><span className="label"><Term k="sc" c="wec">{tx('Safety Car / FCY periods')}</Term></span>
        <button className={btn} onClick={() => set({ neutral: [...ev, { kind: 'FCY', startH: +(params.durationH / 2).toFixed(1), minutes: 10 }] })}><Plus size={13} /> {tx('Period')}</button></div>
      {!ev.length && <p className="text-[11px] text-muted">{tx('None: no neutralisation is simulated.')}</p>}
      {ev.map((n, i) => (
        <div key={i} className="grid grid-cols-[72px_1fr_1fr_auto] items-end gap-1.5">
          <Select label={tx('Type')} value={n.kind} options={[{ value: 'SC', label: 'SC' }, { value: 'FCY', label: 'FCY' }]} onChange={v => setEv(i, { kind: v })} />
          <NumField label={tx('Start')} unit="h" value={n.startH} onChange={v => setEv(i, { startH: v ?? 0 })} />
          <NumField label={tx('Length')} unit="min" step={1} value={n.minutes} onChange={v => setEv(i, { minutes: v ?? 0 })} />
          <button className="mb-1.5 text-muted hover:text-red" aria-label={tx('Remove period {0}', { 0: i + 1 })} onClick={() => set({ neutral: ev.filter((_, k) => k !== i) })}><Trash2 size={13} /></button>
        </div>
      ))}
      {ev.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {ev.some(n => n.kind === 'SC') && <NumField label={tx('SC lap time')} unit="s" value={params.scLapTime ?? null} onChange={v => set({ scLapTime: v })} />}
          {ev.some(n => n.kind === 'FCY') && <NumField label={tx('FCY lap time')} unit="s" value={params.fcyLapTime ?? null} onChange={v => set({ fcyLapTime: v })} />}
          <NumField label={tx('Stop saving when neutralised')} unit="s" value={params.neutralStopSaving ?? 0} onChange={v => set({ neutralStopSaving: v })} />
        </div>
      )}
    </div>
  );
}

type WScenario = { name: string; rotation: string; stintLaps: number; tyreEvery: number; neutral?: boolean };

function WecStrategy() {
  const { query } = useRoute();
  const index = useAsync(() => wec.index(), []);
  const seasonNo = Number(query.get('season')) || index.data?.seasons.at(-1)?.season || null;
  const season = useAsync(() => (seasonNo ? wec.season(seasonNo) : Promise.resolve(null)), [seasonNo]);
  const round = season.data?.rounds.find(r => r.round === Number(query.get('round'))) ?? season.data?.rounds[0] ?? null;
  const timing = useTimingSelection();
  const [params, setParams] = useState<WecParams>({ durationH: 6, pitTime: 0, driverChange: 0, tyreChange: 0, maxStintLaps: 0, minDriveH: null, maxDriveH: null, cls: 'Hypercar', refuelPerLap: 0, trafficLoss: 0, neutral: [], scLapTime: null, fcyLapTime: null, neutralStopSaving: null, regSource: '' });
  const [drivers, setDrivers] = useState<WecDriver[]>([{ name: 'Driver 1', lapTime: 0 }, { name: 'Driver 2', lapTime: 0 }, { name: 'Driver 3', lapTime: 0 }]);
  const [scen, setScen] = useState<WScenario[]>([{ name: 'A', rotation: '1,2,3', stintLaps: 30, tyreEvery: 2 }, { name: 'B', rotation: '1,1,2,2,3,3', stintLaps: 30, tyreEvery: 2 }]);
  const [srcs, setSrcs] = useState<Record<string, InputSource>>({});
  const cfg = useConfigs().find(c => c.id === query.get('cfg') && c.type === 'strategy-wec');
  // The event's duration fills the field when its data arrives or another event is chosen, but never overwrites a
  // duration typed while the event data was still loading.
  const appliedRound = useRef<number | null>(null);
  useEffect(() => {
    if (!round?.duration.hours || cfg) return;
    const otherEvent = appliedRound.current !== null && appliedRound.current !== round.round;
    appliedRound.current = round.round;
    if (srcs.durationH === 'manual' && !otherEvent) return;
    setParams(p => ({ ...p, durationH: round.duration.hours! }));
    setSrcs(s => ({ ...s, durationH: 'dataset' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round?.round, round?.duration.hours, cfg]);
  useEffect(() => {
    const ex = cfg?.extra as WecStrategyExtra | null | undefined;
    if (!ex?.params) return;
    setParams(ex.params); setDrivers(ex.drivers); setScen(ex.scenarios);
    setSrcs(Object.fromEntries(['durationH', 'pitTime', 'driverChange', 'tyreChange', 'maxStintLaps', 'drivers'].map(k => [k, 'config' as InputSource])));
    // Re-applied only when the loaded configuration (id or version) changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.id, cfg?.version]);
  const srcOf = (k: string): InputSource => srcs[k] ?? (['refuelPerLap', 'trafficLoss', 'neutral'].includes(k) ? 'default' : 'manual');

  const fromTiming = () => {
    if (!timing.file || !timing.car) return;
    const laps = timing.file.laps.filter(l => l.car === timing.car);
    const st = wecStints(laps);
    const names = [...new Set(st.map(s => s.driver))];
    setDrivers(names.map(n => ({ name: n, lapTime: +(median(st.filter(s => s.driver === n).flatMap(s => s.clean).map(l => l.time!)) ?? 0).toFixed(3) })));
    const stops = pitStops(laps).map(s => s.duration).filter((d): d is number => d !== null);
    setParams(p => ({ ...p, pitTime: +(median(stops) ?? 0).toFixed(1), maxStintLaps: Math.max(...st.map(s => s.laps.length)) }));
    setSrcs(s => ({ ...s, pitTime: 'from timing', maxStintLaps: 'from timing', drivers: 'from timing' }));
  };
  const ready = drivers.every(d => d.lapTime > 0) && params.durationH > 0 && params.maxStintLaps > 0;
  const results = scen.map(s => {
    const rotation = s.rotation.split(/[,\s]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x));
    return { s, r: ready ? simulateWec(params, drivers, { rotation, stintLaps: s.stintLaps, tyreEvery: s.tyreEvery, neutral: s.neutral !== false }) : null };
  });
  const best = Math.max(0, ...results.map(x => x.r?.laps ?? 0));
  // Equal-distance comparison: time each scenario needs for the laps every scenario completes.
  const common = Math.min(...results.map(x => x.r?.laps ?? 0));
  const atCommon = results.map(x => (x.r ? timeAtLap(x.r, common) : null));
  const bestAt = Math.min(...atCommon.filter((v): v is number => v !== null));
  const hasNeutral = !!params.neutral?.length;
  const set = (patch: Partial<WecParams>) => { setParams(p => ({ ...p, ...patch })); setSrcs(s => ({ ...s, ...Object.fromEntries(Object.keys(patch).map(k => [k, 'manual' as InputSource])) })); };
  const scope = { season: seasonNo ? String(seasonNo) : '', round: round ? String(round.round) : '' };

  const left = (
    <>
      <ChampionshipSwitch />
      <Select label={tx('Season')} value={seasonNo} options={(index.data?.seasons ?? []).map(s => ({ value: s.season, label: String(s.season) })).reverse()} onChange={v => setQuery({ season: v, round: null })} />
      <Select label={tx('Event')} value={round?.round ?? null} options={(season.data?.rounds ?? []).map(r => ({ value: r.round, label: tx('R{0} · {1}', { 0: r.round, 1: r.name }) }))} onChange={v => setQuery({ round: v })} />
      {round && <p className="text-[11px] text-muted">{tx('Duration')} {durationLabel(round.duration)}{round.duration.km ? tx(' (distance race: enter the expected duration in hours)') : ''}.</p>}
      <div className="space-y-2 border-t border-line pt-3">
        <div className="label">{tx('Parameters')}</div>
        <div className="grid grid-cols-2 gap-2">
          <NumField label={tx('Duration')} unit="h" value={params.durationH} onChange={v => set({ durationH: v ?? 0 })} />
          <NumField label={<>{tx('Max')} <Term k="stint" c="wec">{tx('stint')}</Term></>} unit="laps" step={1} value={params.maxStintLaps || null} onChange={v => set({ maxStintLaps: v ?? 0 })} />
          <NumField label={<>{tx('Stop (')}<Term k="fuel" c="wec">{tx('refuel')}</Term>)</>} unit="s" value={params.pitTime} onChange={v => set({ pitTime: v ?? 0 })} />
          <NumField label={tx('Driver change')} unit="s" value={params.driverChange} onChange={v => set({ driverChange: v ?? 0 })} />
          <NumField label={tx('Tyre change')} unit="s" value={params.tyreChange} onChange={v => set({ tyreChange: v ?? 0 })} />
          <span />
          <NumField label={tx('Min drive')} unit="h" value={params.minDriveH} onChange={v => set({ minDriveH: v })} />
          <NumField label={tx('Max drive')} unit="h" value={params.maxDriveH} onChange={v => set({ maxDriveH: v })} />
          <NumField label={tx('Fuel service')} unit="s/lap" step={0.05} value={params.refuelPerLap ?? 0} onChange={v => set({ refuelPerLap: v ?? 0 })} />
          <NumField label={tx('Traffic loss')} unit="s/lap" step={0.05} value={params.trafficLoss ?? 0} onChange={v => set({ trafficLoss: v ?? 0 })} />
        </div>
        <Select label={tx('Class')} value={params.cls ?? 'Hypercar'} options={[{ value: 'Hypercar', label: 'Hypercar' }, { value: 'LMGT3', label: 'LMGT3' }]} onChange={v => set({ cls: v })} />
        <p className="text-[11px] text-muted">{tx('Fuel service: seconds per lap of fuel added at each stop (0 = included in the stop time). Traffic: seconds lost per green lap to multiclass traffic (0 = not modelled). The class is a label; no class rules are built in.')}</p>
        <WecNeutralEditor params={params} set={set} />
        <label className="flex flex-col gap-1"><span className="label">{tx('Regulation source')}</span><input value={params.regSource ?? ''} onChange={e => set({ regSource: e.target.value })} placeholder={tx('e.g. FIA WEC Sporting Regulations 2026, Art. …')} className="h-8 border border-line bg-panel-2 px-2" /></label>
        <p className="text-[11px] text-muted">{tx('Stint limits (fuel or energy per stint), drive-time limits and tyre allocation come from the event’s regulations; enter them, they are not assumed. Leave a limit empty to skip that check.')}</p>
      </div>
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center justify-between"><span className="label">{tx('Drivers · lap time s')}</span>
          {timing.file && timing.car && <button className={btn} onClick={fromTiming}>{tx('From #')}{tn(timing.car)} {tx('timing')}</button>}</div>
        {drivers.map((d, i) => (
          <div key={i} className="grid grid-cols-[1fr_90px] gap-2">
            <input aria-label={tx('Driver {0} name', { 0: i + 1 })} value={d.name} onChange={e => setDrivers(drivers.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} className="h-8 border border-line bg-panel-2 px-2" />
            <input aria-label={tx('Driver {0} lap time', { 0: i + 1 })} type="number" step={0.1} value={d.lapTime || ''} onChange={e => { setDrivers(drivers.map((x, k) => (k === i ? { ...x, lapTime: Number(e.target.value) } : x))); setSrcs(s => ({ ...s, drivers: 'manual' })); }} className={`num h-8 border bg-panel-2 px-2 ${d.lapTime ? 'border-line' : 'border-orange/60'}`} />
          </div>
        ))}
      </div>
      <ConfigBar type="strategy-wec" params={scope} extra={{ params, drivers, scenarios: scen }} />
    </>
  );

  const center = !ready ? (
    <Panel title={tx('Scenarios')}><Unavailable>{tx('Enter every driver’s lap time and a maximum stint length (orange fields)')}{timing.file ? tx(', or fill them from the imported timing') : ''}{tx('. Nothing is simulated from invented values.')}</Unavailable></Panel>
  ) : (
    <>
      <Panel title={tx('Scenarios')} actions={<Tag kind="simulated" />} bodyClass="p-0">
        <DataTable
          caption={tx('WEC scenarios')}
          rows={results}
          rowKey={x => x.s.name}
          columns={[
            { key: 'n', label: tx('Scenario'), render: x => x.s.name, mono: true },
            { key: 'rot', label: tx('Driver rotation'), render: x => <input aria-label={tx('Rotation {0}', { 0: x.s.name })} value={x.s.rotation} className="num h-7 w-36 border border-line bg-panel-2 px-1.5" onChange={e => setScen(scen.map(s => (s === x.s ? { ...s, rotation: e.target.value } : s)))} /> },
            { key: 'sl', label: tx('Stint laps'), render: x => <input aria-label={tx('Stint laps {0}', { 0: x.s.name })} type="number" value={x.s.stintLaps} className="num h-7 w-16 border border-line bg-panel-2 px-1.5" onChange={e => setScen(scen.map(s => (s === x.s ? { ...s, stintLaps: Number(e.target.value) } : s)))} /> },
            { key: 'te', label: tx('Tyres every'), render: x => <input aria-label={tx('Tyre change interval {0}', { 0: x.s.name })} type="number" min={1} value={x.s.tyreEvery} className="num h-7 w-14 border border-line bg-panel-2 px-1.5" onChange={e => setScen(scen.map(s => (s === x.s ? { ...s, tyreEvery: Number(e.target.value) } : s)))} /> },
            ...(hasNeutral ? [{ key: 'nt', label: tx('SC/FCY'), render: (x: typeof results[number]) => <input type="checkbox" aria-label={tx('Apply SC/FCY periods to {0}', { 0: x.s.name })} checked={x.s.neutral !== false} onChange={e => setScen(scen.map(s => (s === x.s ? { ...s, neutral: e.target.checked } : s)))} /> }] : []),
            { key: 'l', label: tx('Laps'), render: x => x.r?.laps ?? '—', mono: true, align: 'right' },
            { key: 'd', label: tx('Δ laps'), render: x => (x.r ? (x.r.laps === best ? 'most laps' : x.r.laps - best) : '—'), mono: true, align: 'right' },
            { key: 'st', label: tx('Stops'), render: x => x.r?.stops ?? '—', mono: true, align: 'right' },
            { key: 'ty', label: tx('Tyre sets'), render: x => x.r?.tyreSets ?? '—', mono: true, align: 'right' },
            { key: 'fin', label: tx('Finish (est. race time)'), render: x => (x.r ? raceTime(x.r.finish) : '—'), mono: true, align: 'right' },
            { key: 'eq', label: tx('Time at lap {0}', { 0: common }), render: (x: typeof results[number]) => { const v = atCommon[results.indexOf(x)]; return v === null ? '—' : v === bestAt ? <span className="text-lime">{tx('FASTEST AMONG ENTERED SCENARIOS')}</span> : delta(v - bestAt); }, mono: true, align: 'right' },
            { key: 'stt', label: tx('Total stop time'), render: x => (x.r ? raceTime(x.r.stopTime) : '—'), mono: true, align: 'right' },
            { key: 'dr', label: tx('Drive time per driver'), render: x => (x.r ? Object.entries(x.r.drive).map(([n, s]) => `${n} ${raceTime(s)}`).join(' · ') : '—'), className: 'whitespace-normal min-w-[220px] num' },
          ]}
        />
        <p className="px-3 pt-1 text-[11px] text-muted">{tx('Δ laps compares distance at the flag; “time at lap {0}” compares the time every scenario needs for the same distance (positive = later than the fastest scenario).', { 0: common })}</p>
        {results.flatMap(x => (x.r?.issues ?? []).map(m => <p key={`${x.s.name}${m}`} className="px-3 pt-1 text-[12px] text-orange">{tn(x.s.name)}: {tn(m)}</p>))}
        <div className="flex gap-2 p-3">
          {scen.length < 4 && <button className={btn} onClick={() => setScen([...scen, { name: 'ABCD'[scen.length], rotation: drivers.map((_, i) => i + 1).join(','), stintLaps: params.maxStintLaps, tyreEvery: 2 }])}><Plus size={13} /> {tx('Scenario')}</button>}
          {scen.length > 1 && <button className={btn} onClick={() => setScen(scen.slice(0, -1))}><Trash2 size={13} /> {tx('Remove last')}</button>}
        </div>
      </Panel>
      <WecEventFrequency />
      <Limitations ids={['wec-strategy']} />
      {ready && <WecSensitivityPanel params={params} drivers={drivers} scenarios={results.map(x => ({ rotation: x.s.rotation.split(/[,\s]+/).map(v => Number(v) - 1).filter(v => Number.isInteger(v)), stintLaps: x.s.stintLaps, tyreEvery: x.s.tyreEvery, neutral: x.s.neutral !== false }))} names={scen.map(x => x.name)} />}
      <SimulationNotice modelId="wec-strategy" inputs={[
        ['Duration', `${params.durationH} h`, srcOf('durationH')], ['Max stint', `${params.maxStintLaps} laps`, srcOf('maxStintLaps')], ['Stop (refuel)', `${params.pitTime} s`, srcOf('pitTime')],
        ['Driver change', `${params.driverChange} s`, srcOf('driverChange')], ['Tyre change', `${params.tyreChange} s`, srcOf('tyreChange')],
        ['Min drive time', params.minDriveH === null ? 'not checked' : `${params.minDriveH} h`, 'manual'], ['Max drive time', params.maxDriveH === null ? 'not checked' : `${params.maxDriveH} h`, 'manual'],
        ['Class', params.cls ?? 'Hypercar', 'manual'], ['Fuel service', `${params.refuelPerLap ?? 0} s/lap`, srcOf('refuelPerLap')], ['Traffic loss', params.trafficLoss ? `${params.trafficLoss} s/lap` : 'not modelled', srcOf('trafficLoss')],
        ['SC/FCY periods', params.neutral?.length ? params.neutral.map(n => `${n.kind} ${n.startH} h +${n.minutes} min`).join(', ') : 'none', srcOf('neutral')],
        ...drivers.map(d => [d.name, lapTime(d.lapTime), srcOf('drivers')] as [string, string, InputSource]),
      ]} />
      <Panel title={tx('Applicable regulations')}>
        <ul className="list-disc space-y-0.5 pl-5 text-[12px]">
          <li>{tx('Stint limit, minimum/maximum drive times and stop times come from the FIA WEC Sporting Regulations and the event’s supplementary regulations for {0} ({1}); none is built in.', { 0: seasonNo ?? '—', 1: params.cls ?? 'Hypercar' })}</li>
          <li>{tx('Regulation source you entered:')} {params.regSource ? tn(params.regSource) : <span className="text-orange">{tx('not given')}</span>}</li>
        </ul>
      </Panel>
      <p className="text-[11px] text-muted">{tx('Regulatory values (stint limit, drive-time limits) are entered by hand and marked MANUAL; check them against the event’s regulations. Rotation lists driver numbers per stint and repeats. WEC rules only; no F1 rules are applied.')}</p>
      <ReportButton create={() => createReport({ analysis: 'strategy-wec', params: scope, extra: { params, drivers, scenarios: scen }, assumptions: model('wec-strategy')!.assumptions, presentation: canonicalReport(() => ({
        type: 'strategy', title: tx('WEC strategy scenarios · {0}', { 0: round?.name ?? 'manual' }), championship: 'wec', season: seasonNo, event: round?.name ?? '—', circuit: round?.circuit ?? '—', session: 'Race plan',
        sources: [timing.file ? `Imported timing ${timing.file.name}` : 'Manually entered lap times', 'WEC dataset (duration)'], link: window.location.hash,
        params: { Class: params.cls ?? 'Hypercar', Duration: `${params.durationH} h`, 'Max stint': `${params.maxStintLaps} laps`, Stop: `${params.pitTime} s`, 'Fuel service': `${params.refuelPerLap ?? 0} s/lap`, 'Driver change': `${params.driverChange} s`, 'Tyre change': `${params.tyreChange} s`, 'Traffic loss': `${params.trafficLoss ?? 0} s/lap`, 'SC/FCY periods': params.neutral?.length ? params.neutral.map(n => `${n.kind} ${n.startH} h for ${n.minutes} min`).join(', ') : 'none', 'Regulation source': params.regSource || 'not given', Drivers: drivers.map(d => `${d.name} ${lapTime(d.lapTime)}`).join(', ') },
        findings: results.map(x => ({ text: `${x.s.name} (rotation ${x.s.rotation}, ${x.s.stintLaps}-lap stints): ${x.r?.laps ?? 0} laps, ${x.r?.stops ?? 0} stops, ${x.r?.tyreSets ?? 0} tyre sets.`, kind: 'simulated' as const })),
        tables: [{ title: tx('Scenarios'), kind: 'simulated', columns: ['Scenario', 'Rotation', 'Stint laps', 'Laps', 'Stops', 'Tyre sets', 'Finish', `Time at lap ${common}`, 'SC/FCY applied'], rows: results.map((x, i) => [x.s.name, x.s.rotation, x.s.stintLaps, x.r?.laps ?? 0, x.r?.stops ?? 0, x.r?.tyreSets ?? 0, x.r ? raceTime(x.r.finish) : '—', atCommon[i] === null ? '—' : raceTime(atCommon[i]!), hasNeutral && x.s.neutral !== false ? 'yes' : 'no']) },
          { title: 'Model limitations', kind: 'note', columns: ['Limitation'], rows: model('wec-strategy')!.limitations.map(x => [x]) }],
        charts: [], notes: '',
      })) })} />
    </>
  );
  return <ToolLayout left={left} center={center} />;
}

/** One-at-a-time sensitivity of the entered F1 scenarios; ranges are user-defined unless marked observed. */
function F1SensitivityPanel({ params, scenarios, degSpread }: { params: F1Params; scenarios: Scenario[]; degSpread?: Record<string, [number, number]> }) {
  const [r, setR] = useState<F1Ranges>(F1_RANGES);
  const s = useMemo(() => f1Sensitivity(params, scenarios, r, degSpread), [params, scenarios, r, degSpread]);
  const name = (i: number | null) => (i === null ? '—' : tn(scenarios[i].name));
  return (
    <Panel title={tx('Sensitivity analysis')} actions={<Tag kind="simulated" />} bodyClass="p-0">
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
        <NumField label={tx('Pit-lane loss ±')} unit="s" value={r.pit} onChange={v => setR({ ...r, pit: v ?? 0 })} />
        <NumField label={tx('Degradation ±')} unit="%" step={5} value={r.degPct} onChange={v => setR({ ...r, degPct: v ?? 0 })} />
        <NumField label={tx('Traffic ±')} unit="s/lap" value={r.traffic} onChange={v => setR({ ...r, traffic: v ?? 0 })} />
        <NumField label={tx('Weather ±')} unit="s/lap" value={r.weather} onChange={v => setR({ ...r, weather: v ?? 0 })} />
        <NumField label={tx('SC timing ±')} unit="laps" step={1} value={r.scShift} onChange={v => setR({ ...r, scShift: v ?? 0 })} />
      </div>
      <DataTable caption={tx('Sensitivity analysis')} rows={s.rows} rowKey={x => `${x.input}${x.change}`}
        columns={[
          { key: 'i', label: tx('Input changed'), render: x => tx(x.input) },
          { key: 'c', label: tx('Change'), render: x => tn(x.change), mono: true },
          { key: 'b', label: tx('Basis'), render: x => <span className={x.basis === 'observed spread' ? 'text-cyan' : 'text-muted'}>{tx(x.basis)}</span> },
          ...scenarios.map((sc, k) => ({ key: `s${k}`, label: tn(sc.name), render: (x: typeof s.rows[number]) => (x.totals[k] === null || s.base[k] === null ? '—' : delta(x.totals[k]! - s.base[k]!)), mono: true, align: 'right' as const })),
          { key: 'f', label: tx('Fastest entered'), render: x => name(x.fastest) },
          { key: 'r', label: tx('Ranking'), render: x => (x.rankingChanges ? <span className="text-orange">{tx('changes')}</span> : tx('unchanged')) },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Each row changes one input and re-runs every scenario; values are seconds relative to that scenario’s base estimate. Ranges are user-defined explorations, not measured uncertainty; only “observed spread” rows use evidence (25th and 75th percentile of the degradation slopes of this race’s stints, 4 or more per compound). No confidence percentage is given: the model’s error against real races is not known.')}</p>
    </Panel>
  );
}

function WecSensitivityPanel({ params, drivers, scenarios, names }: { params: WecParams; drivers: WecDriver[]; scenarios: WecScenario[]; names: string[] }) {
  const [r, setR] = useState<WecRanges>(WEC_RANGES);
  const s = useMemo(() => wecSensitivity(params, drivers, scenarios, r), [params, drivers, scenarios, r]);
  const rows = [s.base, ...s.rows];
  return (
    <Panel title={tx('Sensitivity analysis')} actions={<Tag kind="simulated" />} bodyClass="p-0">
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
        <NumField label={tx('Stop time ±')} unit="s" value={r.pit} onChange={v => setR({ ...r, pit: v ?? 0 })} />
        <NumField label={tx('Lap times ±')} unit="s" value={r.lap} onChange={v => setR({ ...r, lap: v ?? 0 })} />
        <NumField label={tx('Traffic ±')} unit="s/lap" value={r.traffic} onChange={v => setR({ ...r, traffic: v ?? 0 })} />
        <NumField label={tx('SC/FCY timing ±')} unit="h" value={r.neutralH} onChange={v => setR({ ...r, neutralH: v ?? 0 })} />
      </div>
      <DataTable caption={tx('Sensitivity analysis')} rows={rows} rowKey={x => `${x.input}${x.change}`}
        columns={[
          { key: 'i', label: tx('Input changed'), render: x => tx(x.input) },
          { key: 'c', label: tx('Change'), render: x => tn(x.change), mono: true },
          ...names.map((n, k) => ({ key: `s${k}`, label: tn(n), render: (x: typeof rows[number]) => `${x.laps[k] ?? '—'} ${tx('laps')}`, mono: true, align: 'right' as const })),
          { key: 'f', label: tx('Most laps / fastest'), render: x => (x.fastest === null ? '—' : tn(names[x.fastest])) },
          { key: 'r', label: tx('Ranking'), render: x => (x.input === 'Base' ? '—' : x.rankingChanges ? <span className="text-orange">{tx('changes')}</span> : tx('unchanged')) },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Each row changes one input for every scenario. Ranges are user-defined explorations, not measured uncertainty; no confidence percentage is given.')}</p>
    </Panel>
  );
}
