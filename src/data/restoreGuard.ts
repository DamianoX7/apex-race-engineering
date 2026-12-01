// Interrupted-restore protection. Before a restore writes anything, the state it can change is saved (reports,
// configurations, datasets it replaces, ids it adds) together with a marker. A failure rolls back at once; if the
// tab closes mid-restore, the marker survives and the Storage page offers the same rollback on the next visit.
import { idbDelete, idbGet, idbSet } from '../lib/idb.ts';
import { readJSON, writeJSON } from '../lib/storage.ts';
import { commitConfigs, getConfigs, type AnalysisConfig } from './configs.ts';
import { deleteDataset, restoreDataset, storedPayloads, type DatasetMeta } from './datasets.ts';
import { getReports, replaceReports, type Report } from './reports.ts';
import type { TimingFile } from './wec/timing.ts';

const MARK = 'apex.restore.inProgress', SNAP = 'restore:snapshot';
export type RestoreSnapshot = { startedAt: string; reports: Report[]; configs: AnalysisConfig[]; replaced: { meta: DatasetMeta; original: unknown | null; processed: TimingFile | null }[]; added: string[] };

let memorySnap: RestoreSnapshot | null = null;
export const pendingRestore = () => readJSON<{ startedAt: string } | null>(MARK, null);

/** Saves the pre-restore state of everything the restore will touch, then sets the marker. */
export async function beginRestore(replace: DatasetMeta[], addIds: string[]): Promise<RestoreSnapshot> {
  const replaced = await Promise.all(replace.map(async meta => { const p = await storedPayloads(meta.id); return { meta, original: p.original ?? null, processed: (p.processed as TimingFile | null) ?? null }; }));
  const snap: RestoreSnapshot = { startedAt: new Date().toISOString(), reports: structuredClone(getReports()), configs: structuredClone(getConfigs()), replaced, added: addIds };
  try {
    await idbSet(SNAP, snap);
    writeJSON(MARK, { startedAt: snap.startedAt });
  } catch {
    // No IndexedDB: keep the snapshot for an immediate rollback only; no marker, since it could not survive a reload.
    memorySnap = snap;
  }
  return snap;
}

export async function finishRestore() {
  try { localStorage.removeItem(MARK); } catch { /* marker could not be removed */ }
  memorySnap = null;
  await idbDelete(SNAP).catch(() => undefined);
}

/** Puts back the saved state: reports, configurations, replaced datasets, and removes datasets the restore added. */
export async function rollbackRestore(snap?: RestoreSnapshot | null) {
  const s = snap ?? (await idbGet<RestoreSnapshot>(SNAP).catch(() => undefined)) ?? memorySnap;
  if (!s) { await finishRestore(); return false; }
  await replaceReports(s.reports);
  await commitConfigs(s.configs);
  for (const d of s.replaced) await restoreDataset(d.meta, d.original, d.processed);
  const kept = new Set(s.replaced.map(d => d.meta.id));
  for (const id of s.added) if (!kept.has(id)) await deleteDataset(id);
  await finishRestore();
  return true;
}
