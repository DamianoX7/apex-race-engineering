// Synchronisation engine. Records are compared by content hash against the last state both sides agreed on (the
// "base": hash + cloud version per record), never by timestamps. Changes on one side only are applied; changes on
// both sides, deletions against edits, remote deletions and newer schemas become decisions for the user. Nothing
// that differs is ever overwritten without one. Pending uploads are derived from the base, so there is no queue to
// lose: a sync interrupted at any point resumes from the stored base, and an upload whose answer was lost is
// recognised on the next run (same hash on both sides).
import { CloudError, transient, type CloudProvider, type RecordHeader, type RecordType } from './provider.ts';
import { canonical, sha256 } from '../lib/fingerprint.ts';

export type Key = string;
export const keyOf = (type: RecordType, id: string): Key => `${type}:${id}`;
const split = (k: Key) => { const i = k.indexOf(':'); return { type: k.slice(0, i) as RecordType, id: k.slice(i + 1) }; };

/** Body schema of each record type that this app writes and can read. A newer cloud schema is never pulled. */
export const SCHEMAS: Record<RecordType, number> = { report: 2, config: 1, dataset: 1 };

export type Base = { hash: string; version: number; schema: number };
export type LocalInfo = { hash: string; schema: number } | null;
export type ConflictReason = 'both-changed' | 'first-sync-differs' | 'deleted-locally-changed-remotely' | 'changed-locally-deleted-remotely' | 'deleted-remotely' | 'newer-schema';
export type Action = 'in-sync' | 'push' | 'pull' | 'adopt' | 'push-delete' | 'forget' | 'skip' | { conflict: ConflictReason };

/** Deterministic decision for one record from its local state, the base and the cloud header. */
export function classify(local: LocalInfo, base: Base | null, remote: RecordHeader | null, supportedSchema: number): Action {
  const live = remote && !remote.deleted ? remote : null;
  if (live && live.schema > supportedSchema && (!base || live.version !== base.version)) return { conflict: 'newer-schema' };
  if (!base) {
    if (local && !live) return 'push';
    if (!local && live) return 'pull';
    if (local && live) return local.hash === live.hash ? 'adopt' : { conflict: 'first-sync-differs' };
    return 'skip';
  }
  const remoteChanged = (remote?.version ?? 0) !== base.version;
  if (!remoteChanged) return !local ? 'push-delete' : local.hash === base.hash ? 'in-sync' : 'push';
  if (!live) return !local ? 'forget' : local.hash === base.hash ? { conflict: 'deleted-remotely' } : { conflict: 'changed-locally-deleted-remotely' };
  if (!local) return { conflict: 'deleted-locally-changed-remotely' };
  if (local.hash === base.hash) return 'pull';
  return local.hash === live.hash ? 'adopt' : { conflict: 'both-changed' };
}

export type Choice = 'keep-local' | 'keep-cloud' | 'keep-both';
const ENGINEERING = ['analysis', 'params', 'config', 'datasets', 'methods', 'outputs', 'tables', 'charts', 'appVersion', 'type'];
/** True when two versions of a report differ in calculation inputs or outputs (not only title, notes or findings). */
export function reportCalculationDiffers(a: string, b: string): boolean {
  const pick = (s: string) => { const r = JSON.parse(s) as Record<string, unknown>; return canonical(Object.fromEntries(ENGINEERING.map(k => [k, r[k]]))); };
  return pick(a) !== pick(b);
}
/**
 * Safe choices for a conflict. Reports whose calculation inputs or outputs differ are always kept as both versions.
 * Datasets are content-addressed: two versions with one id can't coexist, so "keep both" is not offered for them.
 */
export function choicesFor(type: RecordType, reason: ConflictReason, localBody: string | null, remoteBody: string | null): Choice[] {
  if (reason === 'newer-schema') return [];
  if (reason !== 'both-changed' && reason !== 'first-sync-differs') return ['keep-local', 'keep-cloud'];
  if (type === 'dataset') return ['keep-local', 'keep-cloud'];
  if (type === 'report' && localBody && remoteBody && reportCalculationDiffers(localBody, remoteBody)) return ['keep-both'];
  return ['keep-local', 'keep-cloud', 'keep-both'];
}

/** Exponential backoff after transient failures: 30 s, 1, 2, 4 … minutes, at most 15. */
export const backoffMs = (failures: number) => Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, failures - 1));

export type LocalItem = { type: RecordType; id: string; eligible: boolean };
export interface LocalStore {
  /** Every local record of the synchronised types; eligible = selected for synchronisation on this device. */
  list(): Promise<LocalItem[]>;
  read(type: RecordType, id: string): Promise<{ schema: number; body: string } | null>;
  /** Stores a downloaded body; throws (and changes nothing) when it fails validation or the browser refuses it. */
  write(type: RecordType, id: string, body: string): Promise<void>;
  remove(type: RecordType, id: string): Promise<void>;
  /** "Keep both": stores the local body under a new id and returns it. */
  copy(type: RecordType, id: string, body: string): Promise<string>;
  label(type: RecordType, id: string): string;
}
export type Conflict = { key: Key; type: RecordType; id: string; label: string; reason: ConflictReason; local: LocalInfo; remote: RecordHeader | null; detectedAt: string };
export type SyncState = { base: Record<Key, Base>; conflicts: Conflict[]; lastSync: string | null; lastError: string | null; failures: number; nextAttempt: number | null };
export const emptyState = (): SyncState => ({ base: {}, conflicts: [], lastSync: null, lastError: null, failures: 0, nextAttempt: null });
export type HistoryOp = 'upload' | 'download' | 'delete-cloud' | 'delete-local' | 'match' | 'conflict' | 'resolve' | 'sync';
/** Sync diagnostics (0.7): a resolution entry keeps the conflict it settled, with both revisions as they were when it was found. */
export type ConflictRecord = { reason: ConflictReason; localVersion: string | null; cloudVersion: number | null; detectedAt: string };
export type HistoryEntry = { at: string; type: RecordType | null; id: string | null; label: string; op: HistoryOp; localVersion: string | null; cloudVersion: number | null; result: 'ok' | 'failed' | 'conflict'; reason?: string; recovery?: string; conflict?: ConflictRecord; choice?: Choice };
export interface StateStore { load(): Promise<SyncState>; save(s: SyncState): Promise<void>; log(e: HistoryEntry): Promise<void> }
export type Summary = { uploaded: number; downloaded: number; deletedCloud: number; matched: number; conflicts: number; failed: number };

type Opts = { now?: () => Date; types?: RecordType[] };
const RECOVERY: Partial<Record<string, string>> = {
  'quota-exceeded': 'Delete cloud backups or stop synchronising large datasets, then synchronise again.',
  'too-large': 'This item is larger than the server accepts; keep it local or back it up as a file.',
  integrity: 'Nothing was stored. Synchronise again; if it repeats, the cloud copy is damaged: choose “Keep local” to replace it.',
  local: 'Free browser storage (Storage & Backup), then synchronise again.',
};

async function info(local: LocalStore, type: RecordType, id: string) {
  const r = await local.read(type, id);
  return r ? { ...r, hash: await sha256(r.body) } : null;
}

/** Downloads, verifies and stores the cloud version; returns the new base. */
async function pull(p: CloudProvider, local: LocalStore, type: RecordType, id: string, expectLocal: string | null): Promise<Base> {
  const { record, body } = await p.getRecord(type, id);
  if (record.deleted || body === null) throw new CloudError('conflict', 'The cloud copy was deleted meanwhile.', record);
  if (record.schema > SCHEMAS[type]) throw new CloudError('conflict', 'The cloud copy needs a newer APEX version.', record);
  if ((await sha256(body)) !== record.hash) throw new CloudError('integrity', 'The downloaded content does not match its hash.');
  // The local copy must still be what the decision was based on; an edit made meanwhile is never overwritten.
  const now = await info(local, type, id);
  if ((now?.hash ?? null) !== expectLocal) throw new CloudError('conflict', 'The local copy changed during synchronisation.', record);
  try { await local.write(type, id, body); } catch (e) { throw Object.assign(new CloudError('integrity', (e as Error).message), { local: true }); }
  return { hash: record.hash!, version: record.version, schema: record.schema };
}

/**
 * One synchronisation run. Throws a CloudError when the server can't be used at all (offline, signed out); the state
 * saved up to that point stays valid. Per-record failures are logged and retried on the next run.
 */
export async function syncOnce(p: CloudProvider, local: LocalStore, store: StateStore, opts: Opts = {}): Promise<Summary> {
  const now = () => (opts.now?.() ?? new Date()).toISOString();
  const types = new Set(opts.types ?? ['report', 'config', 'dataset']);
  const state = await store.load();
  const remote = new Map((await p.listRecords()).map(h => [keyOf(h.type, h.id), h]));
  const items = new Map((await local.list()).filter(i => types.has(i.type)).map(i => [keyOf(i.type, i.id), i]));
  const keys = [...new Set([...items.keys(), ...remote.keys(), ...Object.keys(state.base)])].filter(k => types.has(split(k).type)).sort();
  const sum: Summary = { uploaded: 0, downloaded: 0, deletedCloud: 0, matched: 0, conflicts: 0, failed: 0 };
  const conflicts: Conflict[] = [];
  const log = (e: Omit<HistoryEntry, 'at'>) => store.log({ at: now(), ...e });

  for (const key of keys) {
    const { type, id } = split(key);
    const item = items.get(key);
    if (item && !item.eligible) continue; // stored here but not selected on this device: left alone in both directions
    const L = item ? await info(local, type, id) : null, B = state.base[key] ?? null, R = remote.get(key) ?? null;
    const action = classify(L && { hash: L.hash, schema: L.schema }, B, R, SCHEMAS[type]);
    const label = local.label(type, id) || id;
    const entry = { type, id, label, localVersion: L?.hash.slice(0, 12) ?? null, cloudVersion: R?.version ?? null };
    const conflict = (reason: ConflictReason, current: RecordHeader | null = R) => {
      const known = state.conflicts.find(c => c.key === key && c.reason === reason && c.remote?.version === current?.version && c.local?.hash === L?.hash);
      conflicts.push(known ?? { key, type, id, label, reason, local: L && { hash: L.hash, schema: L.schema }, remote: current, detectedAt: now() });
      sum.conflicts++;
      // Logged once when found, not again on every run while it waits for a decision.
      return known ? undefined : log({ ...entry, op: 'conflict', result: 'conflict', reason, recovery: 'Choose a version under Synchronisation › Decisions needed.' });
    };
    try {
      if (action === 'push') {
        const h = await p.putRecord(type, id, { baseVersion: R?.version ?? 0, hash: L!.hash, schema: L!.schema, body: L!.body });
        state.base[key] = { hash: L!.hash, version: h.version, schema: h.schema };
        sum.uploaded++;
        await log({ ...entry, op: 'upload', cloudVersion: h.version, result: 'ok' });
      } else if (action === 'pull') {
        state.base[key] = await pull(p, local, type, id, L?.hash ?? null);
        sum.downloaded++;
        await log({ ...entry, op: 'download', cloudVersion: state.base[key].version, result: 'ok' });
      } else if (action === 'adopt') {
        state.base[key] = { hash: L!.hash, version: R!.version, schema: R!.schema };
        sum.matched++;
        await log({ ...entry, op: 'match', result: 'ok', reason: 'Identical on both sides.' });
      } else if (action === 'push-delete') {
        try { await p.deleteRecord(type, id, B!.version); } catch (e) { if (!(e instanceof CloudError && e.code === 'not-found')) throw e; }
        delete state.base[key];
        sum.deletedCloud++;
        await log({ ...entry, op: 'delete-cloud', result: 'ok' });
      } else if (action === 'forget') delete state.base[key];
      else if (typeof action === 'object') await conflict(action.conflict);
      else continue;
      await store.save(state);
    } catch (e) {
      if (!(e instanceof CloudError) || transient(e) || e.code === 'unauthorized' || e.code === 'session-expired') {
        state.conflicts = mergeConflicts(state.conflicts, conflicts);
        await store.save(state);
        throw e;
      }
      // A duplicate run (another tab, a retried request) stored this exact content first: an agreement, not a conflict.
      if (e.code === 'conflict' && action === 'push' && e.current && !e.current.deleted && e.current.hash === L!.hash) {
        state.base[key] = { hash: L!.hash, version: e.current.version, schema: e.current.schema };
        sum.matched++;
        await log({ ...entry, op: 'match', cloudVersion: e.current.version, result: 'ok', reason: 'Identical on both sides.' });
        await store.save(state);
        continue;
      }
      if (e.code === 'conflict') { await conflict(action === 'push-delete' ? 'deleted-locally-changed-remotely' : 'both-changed', e.current ?? R); continue; }
      sum.failed++;
      const isLocal = (e as { local?: boolean }).local;
      await log({ ...entry, op: action === 'pull' ? 'download' : action === 'push-delete' ? 'delete-cloud' : 'upload', result: 'failed', reason: e.message, recovery: RECOVERY[isLocal ? 'local' : e.code] ?? 'Synchronise again later.' });
    }
  }
  Object.assign(state, { conflicts, lastSync: now(), lastError: null, failures: 0, nextAttempt: null });
  await store.save(state);
  if (sum.uploaded + sum.downloaded + sum.deletedCloud + sum.failed > 0) await log({ type: null, id: null, label: 'Synchronisation', op: 'sync', localVersion: null, cloudVersion: null, result: sum.failed ? 'failed' : 'ok',
    reason: `${sum.uploaded} uploaded, ${sum.downloaded} downloaded, ${sum.deletedCloud} deleted in the cloud, ${sum.conflicts} need a decision, ${sum.failed} failed.` });
  return sum;
}
const mergeConflicts = (old: Conflict[], found: Conflict[]) => [...found, ...old.filter(o => !found.some(f => f.key === o.key))];

/** Applies the user's choice for one conflict, re-reading both sides first. */
export async function resolve(p: CloudProvider, local: LocalStore, store: StateStore, key: Key, choice: Choice, opts: Opts = {}) {
  const now = () => (opts.now?.() ?? new Date()).toISOString();
  const { type, id } = split(key);
  const state = await store.load();
  const remote = (await p.listRecords()).find(h => h.type === type && h.id === id) ?? null;
  const live = remote && !remote.deleted ? remote : null;
  const L = await info(local, type, id);
  const label = local.label(type, id) || id;
  let detail = '';
  if (choice === 'keep-local') {
    if (L) {
      const h = await p.putRecord(type, id, { baseVersion: remote?.version ?? 0, hash: L.hash, schema: L.schema, body: L.body });
      state.base[key] = { hash: L.hash, version: h.version, schema: h.schema };
      detail = 'Local version uploaded.';
    } else {
      if (live) await p.deleteRecord(type, id, live.version);
      delete state.base[key];
      detail = 'Deleted in the cloud as well.';
    }
  } else if (choice === 'keep-cloud') {
    if (live) { state.base[key] = await pull(p, local, type, id, L?.hash ?? null); detail = 'Cloud version stored on this device.'; }
    else { if (L) await local.remove(type, id); delete state.base[key]; detail = 'Deleted on this device as well.'; }
  } else {
    if (!L || !live || type === 'dataset') throw new CloudError('invalid', 'Both versions can only be kept when both exist.');
    const copyId = await local.copy(type, id, L.body);
    state.base[key] = await pull(p, local, type, id, L.hash);
    detail = `Cloud version kept under the original id; this device’s version saved as a new item (${copyId}), uploaded at the next synchronisation.`;
  }
  const found = state.conflicts.find(c => c.key === key);
  state.conflicts = state.conflicts.filter(c => c.key !== key);
  await store.save(state);
  await store.log({ at: now(), type, id, label, op: 'resolve', localVersion: L?.hash.slice(0, 12) ?? null, cloudVersion: state.base[key]?.version ?? remote?.version ?? null, result: 'ok', reason: `${choice}: ${detail}`, choice,
    conflict: found && { reason: found.reason, localVersion: found.local?.hash.slice(0, 12) ?? null, cloudVersion: found.remote?.version ?? null, detectedAt: found.detectedAt } });
}

/** Local changes not yet in the cloud, computed without the network (what an offline device has queued). */
export async function pending(local: LocalStore, state: SyncState, types: RecordType[] = ['report', 'config', 'dataset']) {
  const out: { key: Key; label: string; op: 'upload' | 'delete-cloud' }[] = [];
  const items = (await local.list()).filter(i => types.includes(i.type));
  const present = new Set(items.map(i => keyOf(i.type, i.id)));
  for (const i of items) {
    if (!i.eligible) continue;
    const L = await info(local, i.type, i.id), B = state.base[keyOf(i.type, i.id)];
    if (L && (!B || B.hash !== L.hash)) out.push({ key: keyOf(i.type, i.id), label: local.label(i.type, i.id), op: 'upload' });
  }
  for (const k of Object.keys(state.base)) if (!present.has(k) && types.includes(split(k).type)) out.push({ key: k, label: split(k).id, op: 'delete-cloud' });
  return out;
}
