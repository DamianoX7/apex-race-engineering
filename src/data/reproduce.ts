// Report creation with reproducibility metadata, reproduction, re-runs against the live source, and report comparison.
import { compareOutputs, RUNNERS, runAnalysis, type OutputDiff, type Params, type RunnerId } from '../analysis/runners.ts';
import { validateWecTiming } from '../analysis/validation.ts';
import { MODELS } from '../analysis/models.ts';
import { canonical, fingerprint } from '../lib/fingerprint.ts';
import { APP_VERSION } from '../version.ts';
import { displayValue } from '../lib/units.ts';
import { getOriginal, originalText, snapshotApi, type DatasetMeta } from './datasets.ts';
import { lapWindow, openf1, type Lap } from './f1/openf1.ts';
import { trackSource } from './sources/trackSource.ts';
import { sessionBasics } from './f1/f1.ts';
import { byDriver, fastestLap } from './f1/laps.ts';
import { cleanLaps, parseSlots, steadyRun, type CornerInputs, type SlotData, type SlotInputs } from '../analysis/engineering.ts';
import { reportSources, saveReport, type DatasetRef, type Report } from './reports.ts';
import { datasetStatus, type ProvenanceEntry } from './provenance.ts';
import { parseTiming } from './wec/timing.ts';

export type Presentation = Omit<Report, 'id' | 'createdAt' | 'updatedAt' | 'schema' | 'appVersion' | 'analysis' | 'config' | 'datasets' | 'methods' | 'outputs' | 'assumptions' | 'reproductions'>;
type SnapshotInfo = Omit<DatasetMeta, 'id' | 'kind' | 'version' | 'bytes' | 'storage' | 'retrievedAt'>;

const toRef = (m: DatasetMeta): DatasetRef => ({ id: m.id, label: m.name, source: m.source, kind: m.kind, retrievedAt: m.retrievedAt, endpoints: m.endpoints, storage: m.storage, importSettings: m.importSettings ?? null });

export async function createReport(r: {
  presentation: Presentation; analysis: RunnerId; params: Params; extra?: unknown; config?: { id: string; version: number } | null;
  inputs?: unknown; snapshot?: SnapshotInfo; dataset?: DatasetMeta | null; assumptions?: string[]; warnings?: string[];
}): Promise<string | null> {
  let metas: DatasetMeta[] = [];
  if (r.inputs !== undefined && r.snapshot) metas = [await snapshotApi({ ...r.snapshot, payload: r.inputs })];
  else if (r.dataset) metas = [r.dataset];
  const datasets: DatasetRef[] = metas.map(toRef);
  const warnings = r.warnings ?? [];
  const provenance: ProvenanceEntry[] = metas.map(m => ({ id: m.id, label: m.name, source: m.source, kind: m.kind, retrievedAt: m.retrievedAt, validation: m.validation?.status ?? null, status: datasetStatus(m.kind, m.validation?.status, warnings.length) }));
  const outputs = runAnalysis(r.analysis, r.inputs ?? null, r.params, r.extra ?? null);
  return saveReport({
    ...r.presentation, schema: 2, appVersion: APP_VERSION, analysis: r.analysis,
    config: { id: r.config?.id ?? null, version: r.config?.version ?? null, params: r.params, extra: r.extra ?? null },
    datasets, methods: [...RUNNERS[r.analysis].methods], outputs, assumptions: r.assumptions ?? [],
    textLocale: 'en', warnings, provenance,
  });
}

export type ReproResult = { status: 'identical' | 'different' | 'unavailable'; message: string; diffs: OutputDiff[]; datasetChanged: boolean | null; newDatasetId?: string };
const unavailable = (message: string): ReproResult => ({ status: 'unavailable', message, diffs: [], datasetChanged: null });

function methodChanges(r: Report): string[] {
  return (r.methods ?? []).filter(m => MODELS.find(x => x.id === m.id)?.version !== m.version).map(m => `${m.id} ${m.version} → ${MODELS.find(x => x.id === m.id)?.version ?? 'removed'}`);
}

function guard(r: Report): string | null {
  if (r.schema !== 2 || !r.analysis || !r.outputs || !r.config) return 'This report was created before reproducibility metadata was recorded (APEX 0.1), so it cannot be reproduced.';
  return null;
}

/** Imported files are reproduced from the original text through the same validation and parser. */
function inputsFromOriginal(ref: DatasetRef, payload: unknown) {
  if (ref.kind !== 'imported-file') return payload;
  const settings = ref.importSettings ?? {};
  const text = originalText(payload, ref.importSettings);
  return { laps: parseTiming(text, ref.label, new Set(validateWecTiming(text, null, settings).excluded), settings).laps };
}

/** Same stored data, same configuration, current methods: a deterministic analysis must give identical outputs. */
export async function reproduce(r: Report): Promise<ReproResult> {
  const g = guard(r);
  if (g) return unavailable(g);
  const ref = r.datasets?.[0];
  let inputs: unknown = null;
  if (ref) {
    const payload = await getOriginal(ref.id);
    if (payload === undefined) return unavailable(`The original dataset ${ref.id.slice(0, 12)} (${ref.label}) is not stored in this browser, so the report cannot be fully reproduced. No other dataset is substituted.`);
    if ((await fingerprint(payload)) !== ref.id) return unavailable(`The stored copy of dataset ${ref.id.slice(0, 12)} no longer matches its fingerprint; reproduction stopped.`);
    inputs = inputsFromOriginal(ref, payload);
  }
  const diffs = compareOutputs(r.outputs!, runAnalysis(r.analysis!, inputs, r.config!.params, r.config!.extra, r.methods));
  const same = diffs.every(d => d.same), changed = methodChanges(r);
  return {
    status: same ? 'identical' : 'different', diffs, datasetChanged: ref ? false : null,
    message: same ? `Identical outputs from the stored ${ref ? 'dataset' : 'parameters'}, configuration and methods.`
      : changed.length ? `Outputs differ because calculation methods changed: ${changed.join(', ')}.`
        : 'Outputs differ although data, configuration and method versions are unchanged. Deterministic methods should not do this; treat the report with caution.',
  };
}

const FETCH: Partial<Record<RunnerId, (p: Params) => Promise<unknown>>> = {
  laps: async p => { const s = +p.s; const [laps, raceControl, drivers] = await Promise.all([openf1.laps(s), openf1.raceControl(s), openf1.drivers(s)]); return { laps, raceControl, drivers }; },
  tyres: async p => { const s = +p.s; const [laps, raceControl, drivers, stints, weather] = await Promise.all([openf1.laps(s), openf1.raceControl(s), openf1.drivers(s), openf1.stints(s), openf1.weather(s)]); return { laps, raceControl, drivers, stints, weather }; },
  telemetry: async p => telemetryInputs(+p.s, +p.d, +p.l, p.d2 ? +p.d2 : null, p.l2 ? +p.l2 : null),
  corners: async p => cornerInputs(+p.s, +p.d, +p.l, p.d2 ? +p.d2 : null, p.l2 ? +p.l2 : null, p.s2 ? +p.s2 : null),
  'driver-style': async p => slotInputs(parseSlots(p.slots)),
  'performance-index': async p => slotInputs(parseSlots(p.slots)),
};

/** The exact inputs the telemetry tool and its reports use: two laps and their car data (lap window ± 1 s). */
export async function telemetryInputs(s: number, d: number, l: number, d2: number | null, l2: number | null) {
  const laps = await openf1.laps(s);
  const pick = async (dn: number, ln: number) => {
    const lap = laps.find(x => x.driver_number === dn && x.lap_number === ln);
    const w = lap && lapWindow(lap);
    if (!lap || !w) return null;
    return { lap, samples: await openf1.carData(s, dn, w[0] - 1000, w[1] + 1000) };
  };
  const ref = await pick(d, l);
  if (!ref) throw new Error(`Lap ${l} of driver #${d} has no timing in session ${s}`);
  return { ref, cmp: d2 !== null && l2 !== null ? await pick(d2, l2) : null };
}

const carDataOf = (s: number, lap: Lap) => { const w = lapWindow(lap)!; return openf1.carData(s, lap.driver_number, w[0] - 1000, w[1] + 1000); };
/** MultiViewer corners for a session's circuit and season, reduced to what corner analysis uses. */
async function cornersFor(circuitKey: number, year: number) {
  const t = await trackSource(circuitKey, year);
  return { corners: t.corners, layoutYear: t.layoutYear, rotation: t.rotation, trackStatus: { status: t.status, retrievedAt: t.retrievedAt, warnings: t.warnings } };
}

/** Inputs of corner analysis: two laps' car data (the comparison may come from another session) and the reference lap's positions. */
export async function cornerInputs(s: number, d: number, l: number, d2: number | null, l2: number | null, s2: number | null): Promise<CornerInputs> {
  const b = await sessionBasics(s);
  const lap = b.laps.find(x => x.driver_number === d && x.lap_number === l);
  const w = lap && lapWindow(lap);
  if (!lap || !w) throw new Error(`Lap ${l} of driver #${d} has no timing in session ${s}`);
  const [samples, loc, cc] = await Promise.all([carDataOf(s, lap), openf1.location(s, d, w[0] - 500, w[1] + 500), cornersFor(b.session.circuit_key, b.session.year)]);
  let cmp: CornerInputs['cmp'] = null;
  if (d2 !== null && l2 !== null) {
    const cs = s2 ?? s, laps2 = cs === s ? b.laps : await openf1.laps(cs);
    const c = laps2.find(x => x.driver_number === d2 && x.lap_number === l2);
    if (c && lapWindow(c)) cmp = { lap: c, samples: await carDataOf(cs, c), session: cs };
  }
  return { ref: { lap, samples, loc, session: s }, cmp, ...cc };
}

/** Inputs of driver comparison and the performance index: per slot the lap's car data, the driver's laps, race context and a steady run. */
export async function slotInputs(slots: { s: number; d: number; l: number }[]): Promise<SlotInputs> {
  if (!slots.length) throw new Error('No drivers selected.');
  const out: SlotData[] = [];
  for (const x of slots) {
    const b = await sessionBasics(x.s);
    const own = byDriver(b.laps, x.d);
    const lap = own.find(l => l.lap_number === x.l) ?? null;
    if (!lap || !lapWindow(lap)) throw new Error(`Lap ${x.l} of driver #${x.d} has no timing in session ${x.s}`);
    const [samples, raceControl, stints, weather] = await Promise.all([carDataOf(x.s, lap), openf1.raceControl(x.s), openf1.stints(x.s), openf1.weather(x.s)]);
    const run = steadyRun(cleanLaps(own, raceControl));
    const rw = run && [lapWindow(run[0]), lapWindow(run.at(-1)!)];
    const runSamples = rw && rw[0] && rw[1] ? await openf1.carData(x.s, x.d, rw[0][0] - 1000, rw[1][1] + 1000) : null;
    out.push({
      lap, samples, session: x.s, sessionType: b.session.session_type, year: b.session.year, circuit: b.session.circuit_key, event: b.event,
      driver: b.drivers.find(dr => dr.driver_number === x.d) ?? null, laps: own, raceControl, stints, weather,
      run: run && runSamples ? { laps: run, samples: runSamples } : null,
    });
  }
  const r = out[0], w = lapWindow(r.lap)!;
  const [loc, cc] = await Promise.all([openf1.location(r.session, r.lap.driver_number, w[0] - 500, w[1] + 500), cornersFor(r.circuit, r.year)]);
  return { loc, ...cc, slots: out };
}

/** The fastest timed lap of a driver in a session, for default selections. */
export const defaultLap = (laps: Lap[], d: number) => fastestLap(byDriver(laps, d))?.lap_number ?? null;

/** Fetch the data again from the original source and run the same configuration. */
export async function rerun(r: Report): Promise<ReproResult> {
  const g = guard(r);
  if (g) return unavailable(g);
  const fetcher = FETCH[r.analysis!];
  if (!fetcher) {
    const res = await reproduce(r);
    return { ...res, message: `${r.datasets?.length ? 'An imported file has no external source to fetch again' : 'This simulation has no source data'}; re-run used the stored ${r.datasets?.length ? 'dataset' : 'parameters'}. ${res.message}` };
  }
  const fresh = await fetcher(r.config!.params);
  const id = await fingerprint(fresh), ref = r.datasets?.[0];
  const diffs = compareOutputs(r.outputs!, runAnalysis(r.analysis!, fresh, r.config!.params, r.config!.extra, r.methods));
  const changed = ref ? id !== ref.id : null, same = diffs.every(d => d.same);
  return {
    status: same ? 'identical' : 'different', diffs, datasetChanged: changed, newDatasetId: id,
    message: changed ? `The source returned different data than when the report was created (fingerprint ${ref!.id.slice(0, 12)} → ${id.slice(0, 12)}). Differences come from the changed data${methodChanges(r).length ? ' and changed methods' : ''}.`
      : `The source returned identical data (fingerprint ${id.slice(0, 12)}).${same ? ' Outputs are identical.' : ' Outputs differ, so the methods changed.'}`,
  };
}

export type ReportComparison = {
  outputs: OutputDiff[]; params: { key: string; a: string | null; b: string | null }[]; extraChanged: boolean;
  datasets: { a: string[]; b: string[]; changed: boolean }; methods: { id: string; a: string | null; b: string | null }[];
  causes: string[];
};

/** Which inputs differ between two reports, so value differences can be attributed to data, configuration or methods. */
export function compareReports(a: Report, b: Report): ReportComparison {
  const pa = a.config?.params ?? {}, pb = b.config?.params ?? {};
  const params = [...new Set([...Object.keys(pa), ...Object.keys(pb)])].filter(k => (pa[k] ?? null) !== (pb[k] ?? null)).map(k => ({ key: k, a: pa[k] ?? null, b: pb[k] ?? null }));
  const ia = (a.datasets ?? []).map(d => d.id), ib = (b.datasets ?? []).map(d => d.id);
  const ids = [...new Set([...(a.methods ?? []).map(m => m.id), ...(b.methods ?? []).map(m => m.id)])];
  const methods = ids.map(id => ({ id, a: a.methods?.find(m => m.id === id)?.version ?? null, b: b.methods?.find(m => m.id === id)?.version ?? null })).filter(m => m.a !== m.b);
  const extraChanged = canonical(a.config?.extra ?? null) !== canonical(b.config?.extra ?? null);
  const datasetsChanged = canonical(ia) !== canonical(ib);
  const outputs = compareOutputs(a.outputs ?? {}, b.outputs ?? {});
  const causes: string[] = [];
  if (a.analysis !== b.analysis) causes.push('Different analysis types: values are not comparable.');
  if (datasetsChanged) causes.push('Different datasets: differences may reflect different data (another session, or the source changed), not a performance change.');
  if (params.length || extraChanged) causes.push('Different configuration: differences may come from the changed parameters.');
  if (methods.length) causes.push('Different calculation method versions: differences may come from the methods.');
  if (!causes.length) causes.push(outputs.every(o => o.same) ? 'Same data, configuration and methods: outputs are identical.' : 'Same data, configuration and methods but different outputs: unexpected for deterministic methods.');
  return { outputs, params, extraChanged, datasets: { a: ia, b: ib, changed: datasetsChanged }, methods, causes };
}

export function reportCsv(r: Report): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['section', 'name', 'value', 'unit', 'kind', 'display_value', 'display_unit'].join(',')];
  const meta: [string, unknown][] = [['Report ID', r.id], ['Title', r.title], ['Championship', r.championship], ['Season', r.season], ['Event', r.event], ['Circuit', r.circuit], ['Session', r.session], ['Generated', r.createdAt], ['Sources', reportSources(r).join('; ')], ['Application version', r.appVersion ?? '0.1 (no reproducibility metadata)']];
  for (const [k, v] of meta) lines.push(['metadata', k, v, '', ''].map(esc).join(','));
  for (const d of r.datasets ?? []) lines.push(['dataset', d.label, d.id, '', d.kind].map(esc).join(','));
  for (const m of r.methods ?? []) lines.push(['method', m.id, m.version, '', ''].map(esc).join(','));
  for (const [k, v] of Object.entries(r.config?.params ?? {})) lines.push(['parameter', k, v, '', ''].map(esc).join(','));
  for (const [k, v] of Object.entries(r.outputs ?? {})) {
    const d = typeof v.value === 'number' ? displayValue(v.value, v.unit) : null;
    lines.push(['output', k, v.value, v.unit, v.kind, d ? +d.value.toFixed(6) : '', d ? d.unit : ''].map(esc).join(','));
  }
  for (const t of r.tables) { lines.push(['table', t.title, t.columns.join(' | '), '', t.kind].map(esc).join(',')); for (const row of t.rows) lines.push(['table-row', t.title, row.join(' | '), '', t.kind].map(esc).join(',')); }
  return lines.join('\n');
}

export function download(name: string, content: string | Blob, type: string) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
