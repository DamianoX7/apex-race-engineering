// Backup format v3 (APEX 0.8): one JSON object per line, so neither writing nor reading needs the whole backup in
// memory. Originals are split into chunks of at most CHUNK_CHARS characters; each line is hashed into a chain
// (h = SHA-256(previous h + "\n" + line)) whose last value and the manifest sit on the final line. Writing keeps one
// dataset's original in memory at a time and turns every line into a Blob at once; reading streams the file twice:
// once to check the chain and list what is inside, then once per restored dataset to rebuild its original.
// v1/v2 (single JSON) files are still read by backup.ts.
import { APP_VERSION } from '../version.ts';
import { MODELS } from '../analysis/models.ts';
import { fingerprint, sha256 } from '../lib/fingerprint.ts';
import { BACKUP_FORMAT, newer, toBase64, type Backup, type BackupOriginal, type Manifest } from './backup.ts';
import type { AnalysisConfig } from './configs.ts';
import type { DatasetMeta } from './datasets.ts';
import type { Report } from './reports.ts';
import type { TimingFile } from './wec/timing.ts';

export const STREAM_VERSION = 3, LAYOUT = 'ndjson';
/** 3 MiB of base64 per line (2.25 MiB of original bytes): small enough to hash and hold briefly. */
export const CHUNK_CHARS = 3 * 1024 * 1024;
const CHUNK_BYTES = (CHUNK_CHARS / 4) * 3; // a multiple of 3, so every chunk but the last encodes without padding

/** The original as chunks, encoded one at a time (raw bytes never become one long base64 string). */
function chunker(original: unknown): { encoding: BackupOriginal['encoding']; count: number; bytes: number; chunk: (i: number) => string } {
  if (original instanceof Uint8Array) return { encoding: 'base64', bytes: original.length, count: Math.max(1, Math.ceil(original.length / CHUNK_BYTES)), chunk: i => toBase64(original.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES)) };
  const text = typeof original === 'string' ? original : JSON.stringify(original);
  return { encoding: typeof original === 'string' ? 'text' : 'json', bytes: text.length, count: Math.max(1, Math.ceil(text.length / CHUNK_CHARS)), chunk: i => text.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS) };
}
export type Header = { format: typeof BACKUP_FORMAT; formatVersion: 3; layout: 'ndjson'; appVersion: string; createdAt: string; scope: Backup['scope']; chunkChars: number };
type Line =
  | { t: 'report'; v: Report } | { t: 'config'; v: AnalysisConfig }
  | { t: 'dataset'; v: DatasetMeta; encoding: BackupOriginal['encoding'] | null; chunks: number; bytes: number; processed: boolean }
  | { t: 'chunk'; id: string; i: number; data: string } | { t: 'processed'; id: string; v: TimingFile }
  | { t: 'end'; lines: number; checksum: string; manifest: Manifest };
export type Progress = { done: number; total: number; label: string };
export type DatasetSource = { meta: DatasetMeta; load: () => Promise<{ original: unknown | undefined; processed: TimingFile | null }> };

/** Writes a backup as a Blob, one dataset original in memory at a time. */
export async function writeBackupV3(datasets: DatasetSource[], configs: AnalysisConfig[], reports: Report[], scope: Backup['scope'], onProgress?: (p: Progress) => void, createdAt = new Date().toISOString()) {
  const parts: Blob[] = [];
  let chain = '', lines = 0;
  const put = async (obj: unknown) => {
    const line = JSON.stringify(obj);
    chain = await sha256(chain ? `${chain}\n${line}` : line);
    parts.push(new Blob([line, '\n']));
    lines++;
  };
  const header: Header = { format: BACKUP_FORMAT, formatVersion: STREAM_VERSION, layout: LAYOUT, appVersion: APP_VERSION, createdAt, scope, chunkChars: CHUNK_CHARS };
  await put(header);
  for (const c of configs) await put({ t: 'config', v: c });
  for (const r of reports) await put({ t: 'report', v: r });
  const mDatasets: Manifest['datasets'] = [];
  for (const [n, d] of datasets.entries()) {
    onProgress?.({ done: n, total: datasets.length, label: d.meta.name });
    const { original, processed } = await d.load();
    const c = original === undefined ? null : chunker(original);
    await put({ t: 'dataset', v: d.meta, encoding: c?.encoding ?? null, chunks: c?.count ?? 0, bytes: c?.bytes ?? 0, processed: !!processed });
    for (let i = 0; i < (c?.count ?? 0); i++) await put({ t: 'chunk', id: d.meta.id, i, data: c!.chunk(i) });
    if (processed) await put({ t: 'processed', id: d.meta.id, v: processed });
    mDatasets.push({ id: d.meta.id, sha256: original === undefined ? null : await fingerprint(original), name: d.meta.name, kind: d.meta.kind, processed: !!processed });
  }
  const manifest: Manifest = {
    datasets: mDatasets,
    reports: reports.map(r => ({ id: r.id, title: r.title, type: r.type, appVersion: r.appVersion ?? null, methods: r.methods ?? [] })),
    configs: configs.map(x => ({ id: x.id, name: x.name, type: x.type, version: x.version })),
    models: Object.fromEntries(MODELS.map(m => [m.id, m.version])),
  };
  parts.push(new Blob([JSON.stringify({ t: 'end', lines, checksum: chain, manifest }), '\n']));
  onProgress?.({ done: datasets.length, total: datasets.length, label: 'Done' });
  return { blob: new Blob(parts, { type: 'application/x-ndjson' }), manifest, createdAt };
}

/** Lines of a Blob, decoded as UTF-8 and read as a stream. */
async function* readLines(file: Blob): AsyncGenerator<string> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i); buf = buf.slice(i + 1); }
  }
  if (buf) yield buf;
}

/** True when the first line is a v3 header; v1/v2 backups are single JSON documents. */
export async function isStreamBackup(file: Blob): Promise<boolean> {
  const head = await file.slice(0, 4096).text();
  const first = head.split('\n', 1)[0];
  try { const h = JSON.parse(first) as Partial<Header>; return h.format === BACKUP_FORMAT && h.layout === LAYOUT; } catch { return false; }
}

export type StreamCheck = { ok: boolean; errors: string[]; warnings: string[]; backup?: Backup; header?: Header };
/**
 * Streams the file once: checks the chain and line count, and returns a Backup whose datasets carry metadata only
 * (originals stay in the file; readDataset fetches one when it is restored). Nothing is held but small records.
 */
export async function readBackupV3(file: Blob, onProgress?: (p: Progress) => void): Promise<StreamCheck> {
  const errors: string[] = [], warnings: string[] = [];
  let chain = '', n = 0, header: Header | null = null, end: Extract<Line, { t: 'end' }> | null = null, read = 0;
  const reports: Report[] = [], configs: AnalysisConfig[] = [], datasets: Backup['contents']['datasets'] = [];
  const seen = new Map<string, { chunks: number; got: number }>();
  for await (const line of readLines(file)) {
    read += line.length + 1;
    if (end) { errors.push('Data after the end of the backup.'); break; }
    let obj: Header | Line;
    try { obj = JSON.parse(line); } catch { errors.push(`Line ${n + 1} is not valid JSON: the file is damaged.`); break; }
    if (!header) {
      const h = obj as Partial<Header>;
      if (h.format !== BACKUP_FORMAT || h.layout !== LAYOUT) return { ok: false, errors: ['This file is not an APEX Engineering backup.'], warnings };
      if ((h.formatVersion ?? 0) > STREAM_VERSION) return { ok: false, errors: [`Backup format v${h.formatVersion} is newer than this app supports (v${STREAM_VERSION}). Update APEX to restore it.`], warnings };
      header = h as Header;
    }
    const o = obj as Line;
    if (o.t === 'end') { end = o; continue; }
    chain = await sha256(chain ? `${chain}\n${line}` : line);
    n++;
    if (o.t === 'report') reports.push(o.v);
    else if (o.t === 'config') configs.push(o.v);
    else if (o.t === 'dataset') { datasets.push({ meta: o.v, original: null, processed: null }); seen.set(o.v.id, { chunks: o.chunks, got: 0 }); }
    else if (o.t === 'chunk') { const s = seen.get(o.id); if (!s || o.i !== s.got) errors.push(`Chunk ${o.i} of dataset ${o.id.slice(0, 12)} is out of order or unknown.`); else s.got++; }
    if (n % 50 === 0) onProgress?.({ done: read, total: file.size, label: 'Checking' });
  }
  if (!header) return { ok: false, errors: ['The file is empty.'], warnings };
  if (!end) errors.push('The backup ends early (no end line): the file was cut off while being written or copied.');
  else {
    if (end.lines !== n) errors.push(`The backup should have ${end.lines} lines and has ${n}.`);
    if (end.checksum !== chain) errors.push('Checksum mismatch: the backup was changed or damaged after it was created.');
  }
  for (const [id, s] of seen) if (s.got !== s.chunks) errors.push(`Dataset ${id.slice(0, 12)} has ${s.got} of ${s.chunks} chunks.`);
  for (const d of datasets) if (!seen.get(d.meta.id)?.chunks) warnings.push(`Dataset ${d.meta.name} (${d.meta.id.slice(0, 12)}) has metadata only; reports using it stay NOT REPRODUCIBLE.`);
  if (header.appVersion && newer(header.appVersion, APP_VERSION)) warnings.push(`Created by APEX ${header.appVersion}, newer than this app (${APP_VERSION}); some fields may be ignored.`);
  const backup: Backup = { format: BACKUP_FORMAT, formatVersion: STREAM_VERSION, appVersion: header.appVersion, createdAt: header.createdAt, scope: header.scope, manifest: end?.manifest, contents: { datasets, configs, reports }, checksum: end?.checksum ?? '' };
  return { ok: !errors.length, errors, warnings, backup: errors.length ? undefined : backup, header };
}

/** One dataset's original and processed copy, read from the file and checked against its fingerprint. */
export async function readDataset(file: Blob, id: string): Promise<{ original: unknown | null; processed: TimingFile | null }> {
  let encoding: BackupOriginal['encoding'] | null = null, processed: TimingFile | null = null, found = false;
  let bytes: Uint8Array | null = null, at = 0;
  const text: string[] = [];
  for await (const line of readLines(file)) {
    if (!line.includes(id)) continue; // cheap skip: every line of this dataset contains its id
    const o = JSON.parse(line) as Line;
    if (o.t === 'dataset' && o.v.id === id) { found = true; encoding = o.encoding; if (encoding === 'base64') bytes = new Uint8Array(o.bytes); }
    else if (o.t === 'chunk' && o.id === id) {
      if (!bytes) { text.push(o.data); continue; }
      // Decoded in place: the original is allocated once, at its exact size.
      const bin = atob(o.data);
      if (at + bin.length > bytes.length) throw new Error(`Dataset ${id.slice(0, 12)} is longer than recorded; nothing was restored.`);
      for (let k = 0; k < bin.length; k++) bytes[at++] = bin.charCodeAt(k);
    }
    else if (o.t === 'processed' && o.id === id) processed = o.v;
  }
  if (!found) throw new Error(`Dataset ${id.slice(0, 12)} is not in this backup.`);
  if (!encoding) return { original: null, processed };
  if (bytes && at !== bytes.length) throw new Error(`Dataset ${id.slice(0, 12)} is shorter than recorded; nothing was restored.`);
  const original = bytes ?? (encoding === 'json' ? JSON.parse(text.join('')) : text.join(''));
  if ((await fingerprint(original)) !== id) throw new Error(`Dataset ${id.slice(0, 12)}: content does not match its fingerprint; nothing was restored.`);
  return { original, processed };
}
