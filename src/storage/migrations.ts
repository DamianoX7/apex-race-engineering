// Versioned migrations of the data kept in this browser. APEX 0.5 and earlier wrote no schema marker (schema 1).
// Before a migration changes anything, a complete backup of the local data is verified and kept (IndexedDB, or memory
// when IndexedDB is unavailable). A failure, or an interruption found at the next start, restores that backup and
// leaves the previous schema in place, so the app keeps working with the data it had.
import { checkBackup, collectBackup, decodeOriginal, type Backup } from '../data/backup.ts';
import { commitConfigs, configStore, getConfigs } from '../data/configs.ts';
import { datasetsReady, getDatasets, restoreDataset } from '../data/datasets.ts';
import { getReports, replaceReports, reportStore } from '../data/reports.ts';
import { canonical } from '../lib/fingerprint.ts';
import { idbGet, idbSet } from '../lib/idb.ts';
import { readJSON, writeJSON } from '../lib/storage.ts';
import { recordKv, type RecordStore } from './records.ts';

export const SCHEMA_KEY = 'apex.schema', MARKER = 'apex.migration.inProgress', LAST = 'apex.migration.last';
export const CURRENT_SCHEMA = 3;

/** touchesDatasets: the pre-migration backup must then hold dataset originals too (large). */
export type Migration = { to: number; describe: string; run: () => Promise<void>; touchesDatasets?: boolean };
export type MigrationRecord = { from: number; to: number; at: string; status: 'migrated' | 'failed' | 'recovered'; backupKey: string | null; detail: string };
export type Vault = { save: (key: string, b: Backup) => Promise<boolean>; load: (key: string) => Promise<Backup | undefined> };

/** APEX 0.6.0 changes no existing record: the step records the schema version. The pre-migration backup is still made and kept. */
export const MIGRATIONS: Migration[] = [
  { to: 2, describe: 'APEX 0.6.0: storage schema marker. Reports, configurations and datasets are not changed.', run: async () => undefined },
  { to: 3, describe: 'APEX 0.8.0: reports and configurations moved from localStorage to IndexedDB; every record was read back and compared before the switch.', run: moveRecordsToIdb },
];

const STORES = [reportStore, configStore] as RecordStore<{ id: string }>[];
const recordKeys = async () => [...(await recordKv().entries('report:')), ...(await recordKv().entries('config:'))];

/**
 * Schema 3. Writes every report and configuration to IndexedDB, removes leftovers of an interrupted earlier attempt,
 * reads everything back and compares it before the app switches over. localStorage is not touched here: its copy is
 * removed only after the new schema marker is stored, so a failure or a closed tab at any point leaves it intact.
 */
async function moveRecordsToIdb() {
  const want = new Map<string, unknown>([...getReports().map(r => [`report:${r.id}`, r] as const), ...getConfigs().map(c => [`config:${c.id}`, c] as const)]);
  const leftovers = (await recordKeys()).map(([k]) => k).filter(k => !want.has(k));
  await recordKv().write([...want], leftovers);
  const back = new Map(await recordKeys());
  if (back.size !== want.size) throw new Error(`IndexedDB holds ${back.size} records after the move, expected ${want.size}`);
  for (const [k, v] of want) if (canonical(back.get(k)) !== canonical(v)) throw new Error(`${k} did not read back identically from IndexedDB`);
  reportStore.adopt(getReports());
  configStore.adopt(getConfigs());
}

/** Set when IndexedDB could not be read at startup; reports and configurations then last for this visit only. */
export let recordsError: string | null = null;
/** Loads reports and configurations from where the stored schema keeps them. */
export async function loadRecords() {
  const schema = readJSON<number | null>(SCHEMA_KEY, null);
  if (typeof schema !== 'number' || schema < 3) { for (const s of STORES) s.loadLegacy(); recordsError = null; return; }
  const errors: string[] = [];
  for (const s of STORES) { const e = await s.loadIdb(readJSON<{ id: string }[]>(s.legacyKey, [])); if (e) errors.push(e); }
  recordsError = errors.length ? `IndexedDB could not be read (${errors[0]}). Reports and configurations are shown as last stored in localStorage, if any; changes are kept for this visit only.` : null;
  if (!errors.length) removeLegacy();
}
/** The old localStorage copies, once IndexedDB holds every record they contain (left behind only if a tab closed right after the switch). */
function removeLegacy() {
  for (const s of STORES) {
    const old = readJSON<{ id: string }[] | null>(s.legacyKey, null);
    if (old && old.every(o => s.get().some(x => x.id === o.id))) { try { localStorage.removeItem(s.legacyKey); } catch { /* blocked: kept */ } }
  }
}

const memoryVault = new Map<string, Backup>();
/** IndexedDB first; memory when it is unavailable (then the backup cannot survive a reload, and save() says so). */
export const browserVault: Vault = {
  save: async (key, b) => { try { await idbSet(key, b); return true; } catch { memoryVault.set(key, b); return false; } },
  load: async key => (await idbGet<Backup>(key).catch(() => undefined)) ?? memoryVault.get(key),
};

function hasLocalData() {
  if (getDatasets().length) return true;
  try { for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith('apex.')) return true; } catch { /* blocked */ }
  return false;
}
/** The stored schema; 1 for data written by APEX 0.5 or earlier (no marker); current for a browser with no APEX data. */
export function detectSchema(): number {
  const v = readJSON<number | null>(SCHEMA_KEY, null);
  // Nothing stored yet: schema 2, so the move to IndexedDB still runs and proves IndexedDB works (or keeps localStorage).
  return typeof v === 'number' ? v : hasLocalData() ? 1 : 2;
}

/** Identifiers and fields before a migration; afterwards nothing may be missing. */
function shape() {
  const fields = (x: object) => Object.keys(x).filter(k => (x as Record<string, unknown>)[k] !== undefined).sort().join(',');
  return {
    reports: new Map(getReports().map(r => [r.id, fields(r)])), configs: new Map(getConfigs().map(c => [c.id, fields(c)])),
    datasets: new Set(getDatasets().map(d => d.id)), canon: canonical({ r: getReports(), c: getConfigs(), d: getDatasets().map(d => ({ ...d, storage: undefined })) }),
  };
}
function missing(before: ReturnType<typeof shape>) {
  const after = shape(), out: string[] = [];
  for (const [kind, a, b] of [['report', before.reports, after.reports], ['configuration', before.configs, after.configs]] as const)
    for (const [id, f] of a) {
      if (!b.has(id)) out.push(`${kind} ${id} is missing after the migration`);
      else for (const k of f.split(',').filter(Boolean)) if (!b.get(id)!.split(',').includes(k)) out.push(`${kind} ${id} lost the field “${k}”`);
    }
  for (const id of before.datasets) if (!after.datasets.has(id)) out.push(`dataset ${id.slice(0, 12)} is missing after the migration`);
  return out;
}

async function restoreFrom(b: Backup) {
  if (!(await replaceReports(b.contents.reports)) || !(await commitConfigs(b.contents.configs))) throw new Error('browser storage refused the rollback write');
  for (const d of b.contents.datasets) await restoreDataset(d.meta, d.original ? decodeOriginal(d.original) : null, d.processed);
}

const record = (r: MigrationRecord) => { writeJSON(LAST, r); return r; };
export const lastMigration = () => readJSON<MigrationRecord | null>(LAST, null);
export const migrationInProgress = () => readJSON<{ from: number; to: number; startedAt: string; backupKey: string } | null>(MARKER, null);

export async function runMigrations({ steps = MIGRATIONS, target = CURRENT_SCHEMA, vault = browserVault, now = () => new Date().toISOString() } = {}): Promise<MigrationRecord | null> {
  await datasetsReady();
  await loadRecords();
  // Interrupted earlier (tab closed, crash): put back the state saved before it, then try again below.
  const pending = migrationInProgress();
  let recovered: MigrationRecord | null = null;
  if (pending) {
    const saved = await vault.load(pending.backupKey);
    if (!saved) return record({ from: pending.from, to: pending.from, at: now(), status: 'failed', backupKey: pending.backupKey, detail: 'An earlier migration was interrupted and its pre-migration backup can’t be read. Nothing was changed; export your data from Storage & Backup.' });
    await restoreFrom(saved);
    try { localStorage.removeItem(MARKER); } catch { /* blocked */ }
    recovered = record({ from: pending.from, to: pending.from, at: now(), status: 'recovered', backupKey: pending.backupKey, detail: 'An interrupted migration was rolled back to the pre-migration backup.' });
  }

  const from = detectSchema();
  if (from >= target) { if (readJSON(SCHEMA_KEY, null) === null) writeJSON(SCHEMA_KEY, from); return recovered; }
  const todo = steps.filter(s => s.to > from && s.to <= target).sort((a, b) => a.to - b.to);
  const to = todo.at(-1)?.to;
  if (to === undefined) return recovered;

  const empty = !hasLocalData();
  const withOriginals = todo.some(s => s.touchesDatasets);
  const backup = await collectBackup(getDatasets(), getConfigs(), getReports(), 'complete', withOriginals);
  const check = await checkBackup(JSON.parse(JSON.stringify(backup)));
  if (!check.ok) return record({ from, to: from, at: now(), status: 'failed', backupKey: null, detail: `The pre-migration backup failed verification (${check.errors.join(' ')}); nothing was changed.` });
  const key = `migration:backup:${from}:${backup.createdAt}`;
  // A browser with no APEX data has nothing to protect: no backup is kept.
  const kept = !empty && (await vault.save(key, backup));
  if (kept) writeJSON(MARKER, { from, to, startedAt: now(), backupKey: key });
  // A backup held only in memory can't be offered after a reload, so the record doesn't point to it.
  const backupKey = kept ? key : null;
  const note = kept || empty ? '' : ' The pre-migration backup could not be stored in this browser (IndexedDB unavailable or full); it was kept only while the migration ran.';

  const before = shape();
  try {
    for (const s of todo) await s.run();
    const problems = missing(before);
    if (problems.length) throw new Error(problems.slice(0, 5).join('; '));
    if (!writeJSON(SCHEMA_KEY, to)) throw new Error('browser storage refused the schema marker');
    try { localStorage.removeItem(MARKER); } catch { /* blocked */ }
    if (to >= 3) removeLegacy();
    return record({ from, to, at: now(), status: 'migrated', backupKey, detail: todo.map(s => s.describe).join(' ') + note + (withOriginals || empty ? '' : ' The pre-migration backup holds reports, configurations and dataset metadata; dataset originals are not changed by this migration and were not copied.') });
  } catch (e) {
    let detail = `Migration from schema ${from} to ${to} failed (${(e as Error).message}). The data from before the migration was restored and APEX keeps using schema ${from}.`;
    detail += note;
    // The schema stays where it was, so the lists go back to where that schema keeps them before the rollback writes.
    if (from < 3) for (const s of STORES) s.loadLegacy();
    try { await restoreFrom(backup); } catch (r) { detail = `Migration failed (${(e as Error).message}) and the automatic rollback also failed (${(r as Error).message}). Restore the pre-migration backup from Storage & Backup.`; }
    if (before.canon !== shape().canon) detail += ' Warning: the restored data differs from the state before the migration.';
    try { localStorage.removeItem(MARKER); } catch { /* blocked */ }
    return record({ from, to: from, at: now(), status: 'failed', backupKey, detail });
  }
}

/** Pre-migration backups kept in this browser, for download or explicit deletion on the Storage page. */
export const preMigrationBackup = (key: string) => browserVault.load(key);
