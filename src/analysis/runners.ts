// Analysis runners: the calculations behind each report, as pure functions of (inputs, configuration).
// Reports store their outputs; reproduction runs the same runner on the stored inputs and compares.
import type { DataKind } from '../components/ui.tsx';
import type { CarSample, Driver, Lap, RaceControl, Stint, Weather } from '../data/f1/openf1.ts';
import { lapIssues } from '../data/f1/laps.ts';
import { driverTotals, pitStops, stints as wecStints, type TimingLap } from '../data/wec/timing.ts';
import { median } from '../lib/stats.ts';
import { simulateF1, simulateWec, type F1Params, type F1Stint, type WecDriver, type WecParams } from '../lib/strategy.ts';
import { compareLaps } from '../lib/telemetry.ts';
import { classify, compareCorner, cornerConfig, speedLoss, type CornerOptions } from './corners.ts';
import { aggregate, sectionMetrics } from './driverStyle.ts';
import { cornerAnalysis, parseManual, slotContexts, slotFacts, slotInfo, slotName, slotSections, traceOf, type CornerInputs, type SlotInputs } from './engineering.ts';
import { compatibility as indexCompat, computeIndex, computeIndexV1, INDEXES, indexStatus, METRICS, metricsFor, parseWeights, validityV1, type IndexId } from './perfIndex.ts';
import { lapSettings, lapStats, summarise } from './laps.ts';
import { methodRefs, model } from './models.ts';
import { fitStints } from './tyres.ts';
import { rateAt, selectModel } from './tyreModels.ts';

export type OutputValue = { value: number | string | null; unit: string; kind: DataKind; ratio: boolean };
export type Outputs = Record<string, OutputValue>;
export type Params = Record<string, string>;
export type MethodRef = { id: string; version: string };
/** The version of a method a report recorded, or the current one for new analyses. */
/** Corner-analysis 1.0.0 had no estimated braking; reports created with it keep that behaviour. */
const cornerOpts = (methods?: MethodRef[] | null): CornerOptions => ({ estimateBraking: versionOf(methods, 'corner-analysis') !== '1.0.0' });
export const versionOf = (methods: MethodRef[] | null | undefined, id: string) => methods?.find(m => m.id === id)?.version ?? model(id)?.version ?? 'unknown';

const out = (value: number | string | null | undefined, unit: string, kind: DataKind, ratio = false): OutputValue =>
  ({ value: typeof value === 'number' ? +value.toFixed(6) : value ?? null, unit, kind, ratio });
const getter = (p: Params) => ({ get: (k: string) => p[k] ?? null });

export type TelemetryInputs = { ref: { lap: Lap; samples: CarSample[] }; cmp: { lap: Lap; samples: CarSample[] } | null };
export type LapInputs = { laps: Lap[]; raceControl: RaceControl[]; drivers: Driver[] };
export type TyreInputs = LapInputs & { stints: Stint[]; weather: Weather[] };
export type StintInputs = { laps: TimingLap[] };
export type F1StrategyExtra = { params: F1Params; scenarios: { name: string; stints: F1Stint[]; neutral?: boolean }[] };
export type WecStrategyExtra = { params: WecParams; drivers: WecDriver[]; scenarios: { name: string; rotation: string; stintLaps: number; tyreEvery: number; neutral?: boolean }[] };

export { traceOf };

export const RUNNERS = {
  telemetry: {
    methods: methodRefs('telemetry-alignment'),
    run(i: TelemetryInputs): Outputs {
      const ref = traceOf(i.ref), cmp = i.cmp ? traceOf(i.cmp) : null;
      const o: Outputs = { 'Reference lap time': out(i.ref.lap.lap_duration, 's', 'measured', true), 'Reference lap length': out(ref?.length, 'm', 'derived', true) };
      if (ref) o['Reference top speed'] = out(Math.max(...(ref.speed.filter(v => v !== null) as number[])), 'km/h', 'measured', true);
      if (i.cmp && cmp && ref) {
        const c = compareLaps(ref, cmp, 5);
        const d = c.delta!.filter((v): v is number => v !== null);
        Object.assign(o, {
          'Comparison lap time': out(i.cmp.lap.lap_duration, 's', 'measured', true),
          'Lap time difference': out((i.cmp.lap.lap_duration ?? 0) - (i.ref.lap.lap_duration ?? 0), 's', 'measured'),
          'Comparison lap length': out(cmp.length, 'm', 'derived', true),
          'Comparison top speed': out(Math.max(...(cmp.speed.filter(v => v !== null) as number[])), 'km/h', 'measured', true),
          'Final integrated delta': out(d.at(-1), 's', 'derived'),
          'Largest deficit': out(Math.max(...d), 's', 'derived'),
          'Largest advantage': out(Math.min(...d), 's', 'derived'),
        });
      }
      return o;
    },
  },
  laps: {
    methods: methodRefs('clean-laps-f1', 'lap-statistics'),
    run(i: LapInputs, p: Params): Outputs {
      const s = lapSettings(getter(p)), issues = lapIssues(i.laps, i.raceControl), o: Outputs = {};
      for (const n of [p.d, p.d2].filter(Boolean).map(Number)) {
        const x = summarise(i.laps, i.drivers, i.raceControl, n, s, issues), st = lapStats(x);
        Object.assign(o, {
          [`${x.acr} best lap`]: out(st.best, 's', 'measured', true), [`${x.acr} median clean lap`]: out(st.median, 's', 'statistical', true),
          [`${x.acr} mean clean lap`]: out(st.mean, 's', 'statistical', true), [`${x.acr} SD`]: out(st.sd, 's', 'statistical', true),
          [`${x.acr} MAD`]: out(st.mad, 's', 'statistical', true), [`${x.acr} trend`]: out(st.trend, 's/lap', 'statistical'),
          [`${x.acr} clean laps`]: out(st.clean, 'laps', 'derived', true), [`${x.acr} outliers`]: out(st.outliers, 'laps', 'statistical', true),
        });
      }
      return o;
    },
  },
  tyres: {
    methods: methodRefs('clean-laps-f1', 'tyre-degradation'),
    run(i: TyreInputs, p: Params, _e: unknown, methods?: MethodRef[]): Outputs {
      const fits = fitStints(i, lapIssues(i.laps, i.raceControl), i.stints, i.weather, Number(p.fuel ?? 0) || 0);
      const o: Outputs = { 'Stints fitted': out(fits.filter(f => f.slope !== null).length, 'stints', 'derived', true), 'Stints total': out(fits.length, 'stints', 'measured', true) };
      for (const f of fits) if (f.slope !== null) o[`${f.acr} stint ${f.stint.stint_number} (${f.stint.compound}) degradation`] = out(f.slope, 's/lap', 'statistical');
      // Model 2.0: model comparison per stint. Reports created with 1.0.0 keep only the linear slopes above.
      if (versionOf(methods, 'tyre-degradation') !== '1.0.0') for (const f of fits) {
        const sel = selectModel(f.used.map(u => u.age), f.used.map(u => u.time));
        const key = `${f.acr} stint ${f.stint.stint_number} (${f.stint.compound})`;
        o[`${key} selected model`] = out(sel.selected?.model ?? 'INSUFFICIENT DATA', '', 'statistical');
        if (sel.selected) o[`${key} end-of-stint rate`] = out(rateAt(sel.selected, f.used.at(-1)!.age), 's/lap', 'statistical');
      }
      return o;
    },
  },
  stints: {
    methods: methodRefs('wec-timing-parser', 'wec-stints'),
    run(i: StintInputs, p: Params): Outputs {
      const laps = i.laps.filter(l => l.car === p.car);
      const st = wecStints(laps), stops = pitStops(laps);
      const o: Outputs = {
        Laps: out(laps.length, 'laps', 'measured', true), Stints: out(st.length, 'stints', 'derived', true), 'Pit stops': out(stops.length, 'stops', 'derived', true),
        'Driver changes': out(stops.filter(s => s.driverChange).length, 'changes', 'derived', true),
        'Median pit-lane time': out(median(stops.map(s => s.duration).filter((d): d is number => d !== null)), 's', 'statistical', true),
      };
      for (const d of driverTotals(laps, st)) o[`${d.driver} driving time`] = out(d.drivingTime, 's', 'derived', true);
      return o;
    },
  },
  'strategy-f1': {
    methods: methodRefs('f1-strategy'),
    run(_i: unknown, _p: Params, extra: F1StrategyExtra): Outputs {
      const o: Outputs = {};
      for (const s of extra.scenarios) {
        const r = simulateF1(extra.params, s.stints, s.neutral !== false);
        o[`${s.name} estimated race time`] = out(r.issues.length ? null : r.total, 's', 'simulated', true);
        o[`${s.name} stops`] = out(r.stops, 'stops', 'simulated', true);
        o[`${s.name} issues`] = out(r.issues.join(' ') || 'none', '', 'simulated');
      }
      return o;
    },
  },
  'strategy-wec': {
    methods: methodRefs('wec-strategy'),
    run(_i: unknown, _p: Params, extra: WecStrategyExtra): Outputs {
      const o: Outputs = {};
      for (const s of extra.scenarios) {
        const rotation = s.rotation.split(/[,\s]+/).map(x => Number(x) - 1).filter(Number.isInteger);
        const r = simulateWec(extra.params, extra.drivers, { rotation, stintLaps: s.stintLaps, tyreEvery: s.tyreEvery, neutral: s.neutral !== false });
        o[`${s.name} laps`] = out(r.laps, 'laps', 'simulated', true);
        o[`${s.name} stops`] = out(r.stops, 'stops', 'simulated', true);
        o[`${s.name} tyre sets`] = out(r.tyreSets, 'sets', 'simulated', true);
      }
      return o;
    },
  },
  corners: {
    methods: methodRefs('telemetry-alignment', 'corner-analysis'),
    run(i: CornerInputs, p: Params, _e: unknown, methods?: MethodRef[]): Outputs {
      const c = cornerConfig(k => p[k]);
      const a = cornerAnalysis(i, c, parseManual(p.man), cornerOpts(methods));
      if (!a) return { 'Corners identified': out(0, 'corners', 'derived', true) };
      const o: Outputs = { 'Corners identified': out(a.sections.length, 'corners', 'derived', true), 'Reference lap length': out(a.ref.length, 'm', 'derived', true) };
      a.sections.forEach((sec, k) => {
        const r = a.refMetrics[k], m = a.cmpMetrics?.[k];
        o[`${sec.label} reference time`] = out(r.time, 's', 'derived', true);
        if (m) { o[`${sec.label} comparison time`] = out(m.time, 's', 'derived', true); o[`${sec.label} time delta`] = out(compareCorner(r, m).time, 's', 'derived'); }
        if (sec.id !== p.corner) return;
        const put = (who: string, x: typeof r) => {
          const b = typeof x.brake === 'object' ? x.brake : null, t = typeof x.throttle === 'object' ? x.throttle : null;
          Object.assign(o, {
            [`${sec.label} ${who} entry speed`]: out(x.entrySpeed, 'km/h', 'measured', true), [`${sec.label} ${who} minimum speed`]: out(x.minSpeed, 'km/h', 'measured', true),
            [`${sec.label} ${who} exit speed`]: out(x.exitSpeed, 'km/h', 'measured', true), [`${sec.label} ${who} apex`]: out(x.apex, 'm', 'derived', true),
            // A braking point from the speed trace is an estimate, not a derived measurement (1.0).
            [`${sec.label} ${who} braking start`]: out(b?.start ?? (typeof x.brake === 'string' ? x.brake : null), b ? 'm' : '', b?.source === 'estimated' ? 'estimated' : 'derived', !!b),
            [`${sec.label} ${who} braking duration`]: out(b?.duration ?? null, 's', b?.source === 'estimated' ? 'estimated' : 'derived', true),
            [`${sec.label} ${who} throttle application`]: out(t?.on ?? (typeof x.throttle === 'string' ? x.throttle : null), t ? 'm' : '', 'derived', !!t),
            [`${sec.label} ${who} time to full throttle`]: out(t?.timeToFull ?? null, 's', 'derived', true),
          });
        };
        put('reference', r);
        o[`${sec.label} classes`] = out(classify(r, c).join(', ') || 'none', '', 'derived');
        if (m) {
          put('comparison', m);
          const loss = speedLoss(a.grid.grid, a.grid.ref.speed, a.grid.cmp?.speed ?? [], sec);
          o[`${sec.label} mean speed difference`] = out(loss?.mean ?? null, 'km/h', 'derived');
        }
      });
      return o;
    },
  },
  'driver-style': {
    methods: methodRefs('telemetry-alignment', 'corner-analysis', 'clean-laps-f1', 'driver-style'),
    run(i: SlotInputs, p: Params, _e: unknown, methods?: MethodRef[]): Outputs {
      const c = cornerConfig(k => p[k]), opts = cornerOpts(methods);
      const { traces, ref, sections } = slotSections(i, c, parseManual(p.man));
      const o: Outputs = { 'Corners compared': out(sections.length, 'corners', 'derived', true) };
      const facts = slotFacts(i, c, parseManual(p.man), opts), values = metricsFor(facts);
      i.slots.forEach((s, k) => {
        const n = slotName(s);
        o[`${n} lap time`] = out(s.lap.lap_duration, 's', 'measured', true);
        o[`${n} lap-time SD`] = out(values[k]['consistency.lapSD'].value, 's', 'statistical', true);
        o[`${n} braking-point SD`] = out(values[k]['consistency.pattern'].value, 'm', 'statistical', true);
      });
      if (ref && traces.every(Boolean) && sections.length) {
        for (const a of aggregate(sectionMetrics(traces as NonNullable<typeof ref>[], sections, c, ref.length, opts))) {
          i.slots.forEach((s, k) => { o[`${slotName(s)} ${a.def.label.toLowerCase()}`] = out(a.values[k], a.def.unit, 'derived', a.def.id !== 'release' && a.def.id !== 'throttleAfterApex'); });
        }
      }
      return o;
    },
  },
  'performance-index': {
    methods: methodRefs('telemetry-alignment', 'corner-analysis', 'clean-laps-f1', 'performance-index'),
    run(i: SlotInputs, p: Params, _e: unknown, methods?: MethodRef[]): Outputs {
      const c = cornerConfig(k => p[k]);
      const values = metricsFor(slotFacts(i, c, parseManual(p.man), cornerOpts(methods))), info = slotInfo(i);
      const base = Math.min(Math.max(0, Number(p.base) || 0), i.slots.length - 1);
      const o: Outputs = {};
      if (versionOf(methods, 'performance-index') === '1.0.0') {
        // Model 1.0.0 (percent differences): reports created with it reproduce with it.
        for (const id of Object.keys(INDEXES) as IndexId[]) {
          const val = validityV1(id, info), r = computeIndexV1(values, base, parseWeights(id, p[`w.${id}`]));
          info.forEach((e, k) => {
            o[`${INDEXES[id].name} · ${e.name}`] = !val.valid ? out('NOT VALID', '', 'derived') : r.status === 'ok' ? out(r.scores[k].index, '% vs baseline', 'derived') : out(r.status === 'insufficient' ? 'INSUFFICIENT DATA' : 'WEIGHTS DO NOT TOTAL 100 %', '', 'derived');
          });
        }
      } else {
        const ctx = slotContexts(i);
        for (const id of Object.keys(INDEXES) as IndexId[]) {
          const r = computeIndex(values, base, parseWeights(id, p[`w.${id}`])), st = indexStatus(indexCompat(id, ctx), r);
          o[`${INDEXES[id].name} status`] = out(st === 'invalid-weights' ? 'WEIGHTS DO NOT TOTAL 100 %' : st, '', 'derived');
          info.forEach((e, k) => {
            o[`${INDEXES[id].name} · ${e.name}`] = r.status === 'ok' && st !== 'NOT COMPARABLE' ? out(r.scores[k].ratio, 'ratio to baseline', 'derived', true) : out(st === 'invalid-weights' ? 'WEIGHTS DO NOT TOTAL 100 %' : st, '', 'derived');
          });
        }
      }
      info.forEach((e, k) => { for (const m of METRICS) o[`${e.name} · ${m.name}`] = out(values[k][m.id].value, m.unit, m.kind, true); });
      return o;
    },
  },
} as const;

export type RunnerId = keyof typeof RUNNERS;
/** Runs an analysis; `methods` (a report's recorded versions) selects the legacy implementation where one exists. */
export function runAnalysis(id: RunnerId, inputs: unknown, params: Params, extra: unknown, methods?: MethodRef[]): Outputs {
  return (RUNNERS[id].run as (i: unknown, p: Params, e: unknown, m?: MethodRef[]) => Outputs)(inputs, params, extra, methods);
}

export type OutputDiff = { key: string; before: OutputValue | null; after: OutputValue | null; abs: number | null; pct: number | null; same: boolean };

/** Value-by-value comparison. Percentages only for ratio-scale values with a non-zero base and the same unit. */
export function compareOutputs(before: Outputs, after: Outputs): OutputDiff[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].map(key => {
    const a = before[key] ?? null, b = after[key] ?? null;
    const num = typeof a?.value === 'number' && typeof b?.value === 'number' && a.unit === b.unit;
    const abs = num ? +((b!.value as number) - (a!.value as number)).toFixed(6) : null;
    const pct = num && a!.ratio && b!.ratio && a!.value !== 0 ? +((abs! / Math.abs(a!.value as number)) * 100).toFixed(4) : null;
    return { key, before: a, after: b, abs, pct, same: !!a && !!b && a.value === b.value && a.unit === b.unit };
  });
}
