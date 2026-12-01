// Backup and restore. A backup is one versioned JSON file. Original files keep their exact bytes (base64), so the
// SHA-256 dataset ids can be re-checked on restore. Restoring never overwrites anything without an explicit decision.
import { APP_VERSION } from '../version.ts';
import { model, MODELS, REPRODUCIBLE_VERSIONS } from '../analysis/models.ts';
import { canonical, fingerprint, sha256 } from '../lib/fingerprint.ts';
import type { AnalysisConfig } from './configs.ts';
import { storedPayloads, type DatasetMeta } from './datasets.ts';
import type { Report } from './reports.ts';
import type { TimingFile } from './wec/timing.ts';

export const BACKUP_FORMAT = 'apex-engineering-backup';
/** v2 (APEX 0.6) adds the manifest and covers it with the checksum. v1 files (APEX 0.3–0.5) are still restored. */
export const BACKUP_VERSION = 2;
const SECTIONS = ['datasets', 'configs', 'reports'];

export type BackupOriginal = { encoding: 'text' | 'json' | 'base64'; data: string };
export type BackupDataset = { meta: DatasetMeta; original: BackupOriginal | null; processed: TimingFile | null };
export type BackupContents = { datasets: BackupDataset[]; configs: AnalysisConfig[]; reports: Report[] };
/** What the file contains, readable without decoding it: identifiers, hashes and the model versions involved. */
export type Manifest = {
  /** sha256: SHA-256 of the stored original, computed when the backup was made (null without an original). */
  datasets: { id: string; sha256: string | null; name: string; kind: string; processed: boolean }[];
  reports: { id: string; title: string; type: string; appVersion: string | null; methods: { id: string; version: string }[] }[];
  configs: { id: string; name: string; type: string; version: number }[];
  /** Every model and method version of the app that made the backup. */
  models: Record<string, string>;
};
export type Backup = { format: typeof BACKUP_FORMAT; formatVersion: number; appVersion: string; createdAt: string; scope: 'complete' | 'selected'; manifest?: Manifest; contents: BackupContents; checksum: string };

export const toBase64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export function encodeOriginal(payload: unknown): BackupOriginal {
  if (payload instanceof Uint8Array) return { encoding: 'base64', data: toBase64(payload) };
  if (typeof payload === 'string') return { encoding: 'text', data: payload };
  return { encoding: 'json', data: JSON.stringify(payload) };
}
export function decodeOriginal(o: BackupOriginal): unknown {
  return o.encoding === 'base64' ? fromBase64(o.data) : o.encoding === 'text' ? o.data : JSON.parse(o.data);
}

export async function makeManifest(c: BackupContents): Promise<Manifest> {
  return {
    datasets: await Promise.all(c.datasets.map(async d => ({ id: d.meta.id, sha256: d.original ? await fingerprint(decodeOriginal(d.original)) : null, name: d.meta.name, kind: d.meta.kind, processed: !!d.processed }))),
    reports: c.reports.map(r => ({ id: r.id, title: r.title, type: r.type, appVersion: r.appVersion ?? null, methods: r.methods ?? [] })),
    configs: c.configs.map(x => ({ id: x.id, name: x.name, type: x.type, version: x.version })),
    models: Object.fromEntries(MODELS.map(m => [m.id, m.version])),
  };
}

const checksumOf = (formatVersion: number, contents: unknown, manifest: unknown) => sha256(canonical(formatVersion >= 2 ? { manifest, contents } : contents));

export async function makeBackup(contents: BackupContents, scope: Backup['scope'], createdAt = new Date().toISOString()): Promise<Backup> {
  const manifest = await makeManifest(contents);
  return { format: BACKUP_FORMAT, formatVersion: BACKUP_VERSION, appVersion: APP_VERSION, createdAt, scope, manifest, contents, checksum: await checksumOf(BACKUP_VERSION, contents, manifest) };
}

/**
 * A v2 backup of stored items, read from this browser (used for the pre-migration backup; files are written in v3).
 * Without originals it holds dataset metadata only, for steps that leave datasets alone: copying every original into
 * one in-memory backup could exhaust a tab with large datasets.
 */
export async function collectBackup(metas: DatasetMeta[], configs: AnalysisConfig[], reports: Report[], scope: Backup['scope'], originals = true) {
  const datasets = await Promise.all(metas.map(async m => {
    if (!originals) return { meta: m, original: null, processed: null };
    const { original, processed } = await storedPayloads(m.id);
    return { meta: m, original: original === undefined ? null : encodeOriginal(original), processed };
  }));
  return makeBackup({ datasets, configs, reports }, scope);
}

/** Datasets whose stored original no longer matches its fingerprint at backup time (damaged browser storage). */
export const damagedInBackup = (b: { manifest?: Manifest }) => (b.manifest?.datasets ?? []).filter(d => d.sha256 !== null && d.sha256 !== d.id);

export const newer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false; };

/** Structure, version, checksum and every dataset fingerprint. Errors block the restore; warnings don't. */
export async function checkBackup(raw: unknown): Promise<{ ok: boolean; errors: string[]; warnings: string[]; backup?: Backup }> {
  const errors: string[] = [], warnings: string[] = [];
  const b = raw as Partial<Backup> | null;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) return { ok: false, errors: ['This file is not an APEX Engineering backup.'], warnings };
  if (typeof b.formatVersion !== 'number' || b.formatVersion < 1) errors.push('The backup has no valid format version.');
  else if (b.formatVersion > BACKUP_VERSION) errors.push(`Backup format v${b.formatVersion} is newer than this app supports (v${BACKUP_VERSION}). Update APEX to restore it.`);
  if (typeof b.appVersion === 'string' && newer(b.appVersion, APP_VERSION)) warnings.push(`Created by APEX ${b.appVersion}, newer than this app (${APP_VERSION}); some fields may be ignored.`);
  const c = b.contents;
  if (!c || !Array.isArray(c.datasets) || !Array.isArray(c.configs) || !Array.isArray(c.reports)) return { ok: false, errors: [...errors, 'The backup contents are incomplete.'], warnings };
  if (typeof b.checksum !== 'string' || (await checksumOf(b.formatVersion ?? 1, c, b.manifest)) !== b.checksum) errors.push('Checksum mismatch: the backup was changed or damaged after it was created.');
  if ((b.formatVersion ?? 1) >= 2) {
    const m = b.manifest;
    const same = (a: { id: string }[] | undefined, x: { id?: string; meta?: { id: string } }[]) => !!a && a.length === x.length && a.every((e, i) => e.id === (x[i].meta?.id ?? x[i].id));
    if (!m || !same(m.datasets, c.datasets) || !same(m.reports, c.reports) || !same(m.configs, c.configs)) errors.push('The manifest does not match the backup contents.');
  }
  // Never drop data silently: sections this version cannot restore are named, and stay in the file.
  for (const k of Object.keys(c)) if (!SECTIONS.includes(k)) warnings.push(`Section “${k}” is not supported by APEX ${APP_VERSION} and will not be restored; it stays in the backup file.`);
  for (const d of c.datasets) {
    if (!d?.meta?.id) { errors.push('A dataset entry has no identifier.'); continue; }
    if (!d.original) { warnings.push(`Dataset ${d.meta.name} (${d.meta.id.slice(0, 12)}) has metadata only; reports using it stay NOT REPRODUCIBLE.`); continue; }
    try {
      if ((await fingerprint(decodeOriginal(d.original))) !== d.meta.id) errors.push(`Dataset ${d.meta.name} (${d.meta.id.slice(0, 12)}): content does not match its fingerprint.`);
    } catch { errors.push(`Dataset ${d.meta.name}: the stored original can’t be decoded.`); }
  }
  for (const r of c.reports) if (typeof r?.id !== 'string' || typeof r?.title !== 'string') errors.push('A report entry is malformed.');
  for (const x of c.configs) if (typeof x?.id !== 'string' || typeof x?.type !== 'string') errors.push('A configuration entry is malformed.');
  return { ok: !errors.length, errors, warnings, backup: errors.length ? undefined : (b as Backup) };
}

export type PlanItem = { key: string; kind: 'dataset' | 'report' | 'config'; id: string; label: string; status: 'new' | 'identical' | 'conflict'; detail: string };
export type Decision = 'skip' | 'add' | 'replace' | 'copy';

const metaCore = (m: DatasetMeta) => canonical({ ...m, storage: undefined });

/** Compare backup items with what is stored. Datasets are content-addressed, so a shared id means identical content. */
export function planRestore(b: Backup, existing: { datasets: DatasetMeta[]; reports: Report[]; configs: AnalysisConfig[] }): PlanItem[] {
  const items: PlanItem[] = [];
  for (const d of b.contents.datasets) {
    const cur = existing.datasets.find(m => m.id === d.meta.id);
    items.push({ key: `dataset:${d.meta.id}`, kind: 'dataset', id: d.meta.id, label: d.meta.name, status: !cur ? 'new' : metaCore(cur) === metaCore(d.meta) ? 'identical' : 'conflict',
      detail: !cur ? 'not in this browser' : metaCore(cur) === metaCore(d.meta) ? 'already stored' : 'same content, different metadata (validation or event)' });
  }
  for (const [kind, list, cur] of [['report', b.contents.reports, existing.reports], ['config', b.contents.configs, existing.configs]] as const) {
    for (const x of list as (Report | AnalysisConfig)[]) {
      const e = (cur as (Report | AnalysisConfig)[]).find(y => y.id === x.id);
      const label = 'title' in x ? x.title : x.name;
      items.push({ key: `${kind}:${x.id}`, kind, id: x.id, label, status: !e ? 'new' : canonical(e) === canonical(x) ? 'identical' : 'conflict',
        detail: !e ? 'not in this browser' : canonical(e) === canonical(x) ? 'already stored' : 'an item with this id exists with different content' });
    }
  }
  return items;
}

/** Safe defaults: add new items, skip identical ones, never overwrite a conflict until the user decides. */
export const defaultDecision = (i: PlanItem): Decision => (i.status === 'new' ? 'add' : 'skip');
export const allowedDecisions = (i: PlanItem): Decision[] =>
  i.status === 'new' ? ['add', 'skip'] : i.status === 'identical' ? ['skip'] : i.kind === 'dataset' ? ['skip', 'replace'] : ['skip', 'copy', 'replace'];

/** New report and configuration lists plus the datasets to write, from the user's decisions. Pure. */
export function applyPlan(b: Backup, decisions: Record<string, Decision>, existing: { reports: Report[]; configs: AnalysisConfig[] }, newId: () => string) {
  const datasets = b.contents.datasets.filter(d => ['add', 'replace'].includes(decisions[`dataset:${d.meta.id}`] ?? 'skip'));
  let reports = [...existing.reports], configs = [...existing.configs];
  const counts = { added: datasets.length, replaced: 0, copied: 0, skipped: 0 };
  const merge = <T extends { id: string }>(list: T[], kind: string, items: T[]) => {
    for (const x of items) {
      const d = decisions[`${kind}:${x.id}`] ?? 'skip';
      if (d === 'add') { list = [x, ...list]; counts.added++; }
      else if (d === 'replace') { list = list.map(y => (y.id === x.id ? x : y)); counts.replaced++; }
      else if (d === 'copy') { list = [{ ...x, id: newId() }, ...list]; counts.copied++; }
      else counts.skipped++;
    }
    return list;
  };
  reports = merge(reports, 'report', b.contents.reports);
  configs = merge(configs, 'config', b.contents.configs);
  return { datasets, reports, configs, counts };
}

/** Reports and configurations that reference any of the given datasets. */
export function dependentsOf(ids: string[], reports: Report[], configs: AnalysisConfig[]) {
  const set = new Set(ids);
  return {
    reports: reports.filter(r => (r.datasets ?? []).some(d => set.has(d.id))),
    configs: configs.filter(c => !!c.dataset?.id && set.has(c.dataset.id)),
  };
}

/** A report is reproducible only with metadata (schema 2) and every referenced dataset stored. */
export type ReproClass = 'REPRODUCIBLE' | 'REPRODUCIBLE WITH WARNINGS' | 'NOT REPRODUCIBLE' | 'SOURCE DATA UNAVAILABLE';
/**
 * Whether a report can be reproduced here: NOT REPRODUCIBLE without reproducibility metadata (APEX 0.1); SOURCE DATA
 * UNAVAILABLE when a dataset it used is not stored; WITH WARNINGS when a method changed version and no legacy
 * implementation exists, or data warnings were recorded at creation; otherwise REPRODUCIBLE.
 */
/** `datasetNotes`: reasons a stored dataset's processed copy is out of date (dataset id → text), e.g. an older adapter. */
export function reproducibility(r: Report, storedIds: Set<string>, datasetNotes: Map<string, string> = new Map()): { status: ReproClass; reasons: string[] } {
  if (r.schema !== 2) return { status: 'NOT REPRODUCIBLE', reasons: ['Created before reproducibility metadata existed (APEX 0.1).'] };
  const missing = (r.datasets ?? []).filter(d => !storedIds.has(d.id));
  if (missing.length) return { status: 'SOURCE DATA UNAVAILABLE', reasons: missing.map(d => `Dataset ${d.id.slice(0, 12)} (${d.label}) is not stored in this browser.`) };
  const reasons: string[] = [];
  for (const m of r.methods ?? []) {
    const cur = model(m.id)?.version;
    if (cur !== m.version && !(REPRODUCIBLE_VERSIONS[m.id] ?? []).includes(m.version)) reasons.push(`Method ${m.id} ${m.version} is now ${cur ?? 'removed'}; outputs may differ.`);
  }
  if (r.warnings?.length) reasons.push(`${r.warnings.length} data warning(s) were recorded when the report was created.`);
  for (const d of r.datasets ?? []) { const note = datasetNotes.get(d.id); if (note) reasons.push(`Dataset ${d.id.slice(0, 12)}: ${note}`); }
  return { status: reasons.length ? 'REPRODUCIBLE WITH WARNINGS' : 'REPRODUCIBLE', reasons };
}
