// Backup format v3 (streamed, one JSON object per line) on SYNTHETIC data: round trip, tampering, truncation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStreamBackup, readBackupV3, readDataset, writeBackupV3, CHUNK_CHARS, type DatasetSource } from './backupStream.ts';
import { makeBackup } from './backup.ts';
import { fingerprint } from '../lib/fingerprint.ts';
import type { DatasetMeta } from './datasets.ts';

const bytes = new Uint8Array(5 * 1024 * 1024 + 7);
for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24; // includes bytes that are not valid UTF-8
const meta = async (o: unknown, name: string, id?: string): Promise<DatasetMeta> => ({ id: id ?? (await fingerprint(o)), kind: 'imported-file', name, championship: 'wec', source: 'synthetic', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: '', fields: [], records: 1, bytes: 1, storage: 'indexeddb' });
const report = { id: 'r1', type: 'stints', title: 'Synthetic', championship: 'wec', season: null, event: 'e', circuit: 'c', session: 's', createdAt: '', updatedAt: '', sources: [], link: '', params: {}, findings: [], tables: [], charts: [], notes: 'ünïcødé ✓', schema: 2 } as never;
const config = { id: 'c1', name: 'C', type: 'wec-timing', championship: 'wec', version: 1, createdAt: '', updatedAt: '', params: {}, extra: null, dataset: null, history: [] } as never;
const processed = { name: 'p', laps: [], cars: [], classes: [], columns: [], hasElapsed: false };
const sources = async (): Promise<DatasetSource[]> => [
  { meta: await meta(bytes, 'big.bin'), load: async () => ({ original: bytes, processed: null }) },
  { meta: await meta('A;B\n1;2\n', 'small.csv'), load: async () => ({ original: 'A;B\n1;2\n', processed }) },
  { meta: await meta({ laps: [1, 2] }, 'api.json'), load: async () => ({ original: { laps: [1, 2] }, processed: null }) },
];

test('v3 round trip: records, metadata and every original come back identical, read one dataset at a time', async () => {
  const src = await sources();
  const { blob, manifest } = await writeBackupV3(src, [config], [report], 'complete');
  assert.equal(await isStreamBackup(blob), true);
  const chk = await readBackupV3(blob);
  assert.equal(chk.ok, true, chk.errors.join(' '));
  assert.deepEqual(chk.backup!.contents.reports, [report]);
  assert.deepEqual(chk.backup!.contents.configs, [config]);
  assert.deepEqual(chk.backup!.contents.datasets.map(d => [d.meta.name, d.original]), [['big.bin', null], ['small.csv', null], ['api.json', null]], 'originals stay in the file');
  assert.equal(manifest.datasets[0].sha256, src[0].meta.id);
  const big = await readDataset(blob, src[0].meta.id);
  assert.ok(big.original instanceof Uint8Array && big.original.length === bytes.length);
  assert.deepEqual(big.original, bytes);
  assert.deepEqual(await readDataset(blob, src[1].meta.id), { original: 'A;B\n1;2\n', processed });
  assert.deepEqual((await readDataset(blob, src[2].meta.id)).original, { laps: [1, 2] });
  assert.ok(Math.ceil(bytes.length / (CHUNK_CHARS * 0.75)) >= 2, 'the big original spans several chunks');
});

test('a changed character, a missing chunk and a cut-off file are refused; v2 JSON is not mistaken for v3', async () => {
  const { blob } = await writeBackupV3(await sources(), [config], [report], 'complete');
  const text = await blob.text();
  const lines = text.trimEnd().split('\n');
  const chunkLine = lines.findIndex(l => l.startsWith('{"t":"chunk"'));
  const tampered = [...lines]; tampered[chunkLine] = tampered[chunkLine].replace(/"data":"(.)/, (_, c) => `"data":"${c === 'A' ? 'B' : 'A'}`);
  assert.match((await readBackupV3(new Blob([tampered.join('\n') + '\n']))).errors.join(' '), /Checksum mismatch/);
  const missing = lines.filter((_, i) => i !== chunkLine);
  assert.match((await readBackupV3(new Blob([missing.join('\n') + '\n']))).errors.join(' '), /out of order|chunks|lines/);
  assert.match((await readBackupV3(blob.slice(0, blob.size - 200))).errors.join(' '), /ends early|not valid JSON/);
  const v2 = await makeBackup({ datasets: [], reports: [report], configs: [config] }, 'complete');
  assert.equal(await isStreamBackup(new Blob([JSON.stringify(v2)])), false);
});

test('an original that no longer matches its fingerprint is refused when restored', async () => {
  const { blob } = await writeBackupV3([{ meta: await meta(bytes, 'damaged', 'f'.repeat(64)), load: async () => ({ original: bytes, processed: null }) }], [], [], 'selected');
  assert.equal((await readBackupV3(blob)).ok, true, 'the file itself is intact');
  await assert.rejects(readDataset(blob, 'f'.repeat(64)), /does not match its fingerprint/);
});
