// Validation run history (src/data/validation-runs.json, written by scripts/record-validation.ts). Append-only:
// a new run never replaces an earlier one, so a model's validation history can't be rewritten.
export type ModelRun = { version: string; files: string[]; passed: number; failed: number; skipped: number; failedChecks: string[] };
export type ValidationRun = {
  id: string; date: string; commit: string; appVersion: string; kind: 'implementation-tests' | 'real-data';
  command: string; environment: string; dataset: string;
  totals: { passed: number; failed: number; skipped: number };
  models: Record<string, ModelRun>;
};

export function appendRun(runs: ValidationRun[], run: ValidationRun): ValidationRun[] {
  if (runs.some(r => r.id === run.id)) throw new Error(`Run ${run.id} is already recorded; runs are never replaced.`);
  if (runs.length && runs.at(-1)!.date > run.date) throw new Error('A run older than the last recorded one cannot be appended.');
  return [...runs, run];
}

/** What changed for one model between its last two recorded runs. */
export function changesSince(runs: ValidationRun[], model: string): string[] {
  const own = runs.filter(r => r.models[model]);
  const [prev, last] = [own.at(-2), own.at(-1)];
  if (!last) return [];
  if (!prev) return ['First recorded run.'];
  const a = prev.models[model], b = last.models[model], out: string[] = [];
  if (a.version !== b.version) out.push(`Model version ${a.version} → ${b.version}.`);
  if (a.passed + a.failed !== b.passed + b.failed) out.push(`Tests ${a.passed + a.failed} → ${b.passed + b.failed}.`);
  for (const f of b.failedChecks) if (!a.failedChecks.includes(f)) out.push(`Newly failing: ${f}`);
  for (const f of a.failedChecks) if (!b.failedChecks.includes(f)) out.push(`Fixed: ${f}`);
  return out.length ? out : ['No change in version or results.'];
}

/**
 * Real-data validation records (private/data/real-validation.json, written by scripts/validate-real.ts). Each states the
 * question, the independent reference, the dataset (with the SHA-256 of every response used), the pass rule fixed before
 * the run and its justification, the metrics and the result. Append-only, like the run history.
 */
export type RealRecord = {
  id: string; date: string; commit: string; appVersion: string;
  model: string; modelVersion: string; component: string; question: string; reference: string;
  dataset: { description: string; sessions: { key: number; label: string }[]; responses: number; sha256: string };
  method: string; rule: string; justification: string;
  metrics: Record<string, unknown>; result: 'PASSED' | 'FAILED';
  scope: string; limitations: string[]; command: string;
};
/**
 * The fields of a record that the public copy carries (src/data/real-validation-public.json): APEX's own question, rule,
 * method and result. Datasets, scopes, metrics, limitations and commits stay in the private file, because they are
 * derived from OpenF1 data whose redistribution terms are not confirmed. Records made from OpenWEC data also keep their
 * dataset, scope, metrics and limitations: OpenWEC's written terms (2026-12-01) allow computed results with its attribution.
 */
export const PUBLIC_RECORD_FIELDS = ['id', 'date', 'appVersion', 'command', 'model', 'modelVersion', 'component', 'question', 'reference', 'method', 'rule', 'justification', 'result'] as const;
export type PublicRecord = Pick<RealRecord, typeof PUBLIC_RECORD_FIELDS[number]> & Partial<Pick<RealRecord, 'dataset' | 'scope' | 'metrics' | 'limitations'>>;
export const isOpenWecRecord = (r: Pick<RealRecord, 'dataset'> | Partial<Pick<RealRecord, 'dataset'>>) => !!r.dataset?.description.includes('OpenWEC');
export const publicRecord = (r: RealRecord): PublicRecord => ({
  ...Object.fromEntries(PUBLIC_RECORD_FIELDS.map(k => [k, r[k]])) as Pick<RealRecord, typeof PUBLIC_RECORD_FIELDS[number]>,
  component: r.component.replace(/ [\d.]+ m\/s² (?=\(calibrated)/, ' '), // a threshold fitted to OpenF1 data; its result stays
  ...(isOpenWecRecord(r) && { dataset: r.dataset, scope: r.scope, metrics: r.metrics, limitations: r.limitations }),
});
export function appendRecords(list: RealRecord[], add: RealRecord[]): RealRecord[] {
  for (const r of add) if (list.some(x => x.id === r.id)) throw new Error(`Record ${r.id} already exists; records are never replaced.`);
  return [...list, ...add];
}
