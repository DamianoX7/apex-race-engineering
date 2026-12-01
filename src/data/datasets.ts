// Dataset registry. Originals are content-addressed (id = SHA-256 of the content) and never modified; processed copies
// and validation results are stored separately. Persisted in this browser's IndexedDB, with an in-memory fallback.
import { useSyncExternalStore } from 'react';
import { validateWecTiming, type ValidationReport, type WecContext } from '../analysis/validation.ts';
import { decodeBytes, type ImportSettings } from '../analysis/csv.ts';
import { fingerprint } from '../lib/fingerprint.ts';
import { idbGet, idbKeys, idbWrite } from '../lib/idb.ts';
import { parseTiming, type TimingFile } from './wec/timing.ts';
import type { Championship } from '../app/router.ts';

export type Association = { season: number; round: number; label: string };
export type DatasetMeta = {
  id: string; kind: 'imported-file' | 'api-snapshot'; name: string; championship: Championship; source: string;
  season: number | null; event: string | null; session: string | null; retrievedAt: string; version: string;
  fields: string[]; records: number; bytes: number; endpoints?: string[];
  association?: Association | null; validation?: ValidationReport | null; processedBy?: string | null;
  /** Encoding, delimiter and column mapping used to read an imported file; needed to reproduce its processed copy. */
  importSettings?: ImportSettings | null;
  storage: 'indexeddb' | 'memory';
  /** Saved historical datasets (APEX 0.6): schema of the payload, source reference, and the earlier revision of the same reference. */
  category?: 'historical'; schema?: number; sourceRef?: string; revisionOf?: string | null;
};

const memory = new Map<string, unknown>();

/** Chromium refuses IndexedDB values above about 127 MiB, so originals larger than this are stored in parts. */
export const PART_BYTES = 64 * 1024 * 1024;
export type Parts = { apexParts: number; bytes: number };
const isParts = (v: unknown): v is Parts => !!v && typeof v === 'object' && typeof (v as Parts).apexParts === 'number';
/** Entries with large byte originals replaced by a small parts record and key#0…key#n-1, produced one at a time. */
export function* splitParts(entries: Iterable<[string, unknown]>, size = PART_BYTES): Generator<[string, unknown]> {
  for (const [k, v] of entries) {
    if (!(v instanceof Uint8Array) || v.length <= size) { yield [k, v]; continue; }
    const n = Math.ceil(v.length / size);
    yield [k, { apexParts: n, bytes: v.length } satisfies Parts];
    // slice() copies: storing a view would clone its whole underlying buffer each time.
    for (let i = 0; i < n; i++) yield [`${k}#${i}`, v.slice(i * size, (i + 1) * size)];
  }
}
/** The original rebuilt from its parts, allocated once at its exact size. */
export async function joinParts(key: string, p: Parts, read: (k: string) => Promise<Uint8Array | undefined>): Promise<Uint8Array> {
  const out = new Uint8Array(p.bytes);
  let at = 0;
  for (let i = 0; i < p.apexParts; i++) {
    const part = await read(`${key}#${i}`);
    if (!part || at + part.length > p.bytes) throw new Error(`Part ${i} of ${key} is missing or too long.`);
    out.set(part, at);
    at += part.length;
  }
  if (at !== p.bytes) throw new Error(`${key} is shorter than recorded.`);
  return out;
}
let state = { metas: [] as DatasetMeta[], loaded: false, error: null as string | null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const set = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; emit(); };

/** Writes the entries and the metadata in one transaction (all or nothing); without IndexedDB everything goes to memory. */
async function store(meta: DatasetMeta, entries: [string, unknown][], deletes: string[] = []): Promise<DatasetMeta> {
  try {
    const m: DatasetMeta = { ...meta, storage: 'indexeddb' };
    await idbWrite(splitParts([...entries, [`meta:${m.id}`, m]]), deletes);
    return m;
  } catch (e) {
    const m: DatasetMeta = { ...meta, storage: 'memory' };
    for (const [k, v] of entries) memory.set(k, v);
    for (const k of deletes) memory.delete(k);
    memory.set(`meta:${m.id}`, m);
    set({ error: (e as Error).message });
    return m;
  }
}
async function get<T>(key: string): Promise<T | undefined> {
  try {
    const v = await idbGet<unknown>(key);
    if (v !== undefined) return (isParts(v) ? await joinParts(key, v, k => idbGet<Uint8Array>(k)) : v) as T;
  } catch { /* fall through to memory */ }
  return memory.get(key) as T | undefined;
}

const ready: Promise<void> = typeof window === 'undefined' ? Promise.resolve() : idbKeys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('meta:')).map(k => idbGet<DatasetMeta>(k))))
  .then(list => set({ metas: (list.filter(Boolean) as DatasetMeta[]).sort((a, b) => b.retrievedAt.localeCompare(a.retrievedAt)), loaded: true }))
  .catch(e => set({ loaded: true, error: (e as Error).message }));
/** Resolves once the stored dataset list has been read (or failed to read). */
export const datasetsReady = () => ready;
export const getDatasets = () => state.metas;

export const useDatasets = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
const upsert = (m: DatasetMeta) => set({ metas: [m, ...state.metas.filter(x => x.id !== m.id)] });

export const PARSER = 'wec-timing-parser@1.1.0';

function processedCopy(text: string, name: string, v: ValidationReport, settings: Partial<ImportSettings> = {}): TimingFile | null {
  if (v.status === 'INVALID') return null;
  try { return parseTiming(text, name, new Set(v.excluded), settings); } catch { return null; }
}

/** Text of a stored original: raw bytes decode with the encoding chosen at import; older text originals pass through. */
export function originalText(payload: unknown, settings?: ImportSettings | null): string {
  if (payload instanceof Uint8Array) return decodeBytes(payload, settings?.encoding).text;
  return payload as string;
}

/**
 * Store an imported WEC timing file: the original exactly as uploaded (bytes when available), the validation report,
 * and a processed copy for analysis. The id is the SHA-256 of the original.
 */
export async function importWecFile(original: Uint8Array | string, name: string, association: Association | null, context: WecContext, settings: ImportSettings | null = null): Promise<DatasetMeta> {
  const id = await fingerprint(original);
  const text = originalText(original, settings);
  const validation = validateWecTiming(text, context, settings ?? {});
  const processed = processedCopy(text, name, validation, settings ?? {});
  const draft: DatasetMeta = {
    id, kind: 'imported-file', name, championship: 'wec', source: 'Imported file (Al Kamel Analysis CSV)',
    season: association?.season ?? null, event: association?.label ?? null, session: association ? 'Race' : null,
    retrievedAt: new Date().toISOString(), version: id.slice(0, 12), fields: validation.columns.map(c => c.name),
    records: validation.totalRecords, bytes: typeof original === 'string' ? original.length : original.byteLength, association, validation, processedBy: processed ? PARSER : null, storage: 'indexeddb', importSettings: settings,
  };
  const meta = await store(draft, [[`orig:${id}`, original], ...(processed ? [[`proc:${id}`, processed] as [string, unknown]] : [])]);
  upsert(meta);
  return meta;
}

/** Re-check an imported file against another event. The original is untouched; validation and processed copy are replaced. */
export async function revalidate(id: string, association: Association | null, context: WecContext): Promise<DatasetMeta | null> {
  const meta = state.metas.find(m => m.id === id), payload = await get<unknown>(`orig:${id}`);
  if (!meta || payload === undefined) return null;
  const text = originalText(payload, meta.importSettings);
  const validation = validateWecTiming(text, context, meta.importSettings ?? {}), processed = processedCopy(text, meta.name, validation, meta.importSettings ?? {});
  const next = await store({ ...meta, association, season: association?.season ?? null, event: association?.label ?? null, session: association ? 'Race' : null, validation, processedBy: processed ? PARSER : null },
    processed ? [[`proc:${id}`, processed]] : [], processed ? [] : [`proc:${id}`]);
  upsert(next);
  return next;
}

/** Snapshot of API data used by an analysis, so a report can be reproduced from exactly the same inputs. */
export async function snapshotApi(s: Omit<DatasetMeta, 'id' | 'kind' | 'version' | 'records' | 'bytes' | 'storage' | 'retrievedAt'> & { payload: unknown; records: number }): Promise<DatasetMeta> {
  const id = await fingerprint(s.payload);
  const existing = state.metas.find(m => m.id === id);
  if (existing) return existing;
  const { payload, ...rest } = s;
  const meta = await store({ ...rest, id, kind: 'api-snapshot', version: id.slice(0, 12), bytes: JSON.stringify(payload).length, retrievedAt: new Date().toISOString(), storage: 'indexeddb' }, [[`orig:${id}`, payload]]);
  upsert(meta);
  return meta;
}

export const getOriginal = <T>(id: string) => get<T>(`orig:${id}`);
export const getProcessed = (id: string) => get<TimingFile>(`proc:${id}`);
export const datasetMeta = (id: string) => state.metas.find(m => m.id === id) ?? null;
/** WEC lap data the WEC tools may analyse: imported WEC files and OpenWEC sessions (if any are stored), never F1 data or invalid files. */
export const wecTimingDatasets = (metas: DatasetMeta[]) =>
  metas.filter(m => m.championship === 'wec' && (m.kind === 'imported-file' || !!m.processedBy?.startsWith('openwec-adapter')) && m.validation?.status !== 'INVALID');

export async function deleteDataset(id: string) {
  const keys = [`orig:${id}`, `proc:${id}`, `meta:${id}`];
  await idbWrite([], keys, [`orig:${id}#`]).catch(() => undefined);
  for (const k of keys) memory.delete(k);
  set({ metas: state.metas.filter(m => m.id !== id) });
}

/** Original and processed copy of a stored dataset, for backups. */
export async function storedPayloads(id: string) {
  return { original: await get<unknown>(`orig:${id}`), processed: (await get<TimingFile>(`proc:${id}`)) ?? null };
}

/** Write a dataset from a verified backup. The original is content-addressed, so an existing copy is identical. */
export async function restoreDataset(meta: DatasetMeta, original: unknown | null, processed: TimingFile | null) {
  const entries: [string, unknown][] = [...(original !== null ? [[`orig:${meta.id}`, original] as [string, unknown]] : []), ...(processed ? [[`proc:${meta.id}`, processed] as [string, unknown]] : [])];
  upsert(await store(meta, entries));
}
