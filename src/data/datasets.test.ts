// Large originals in parts (APEX 0.8): Chromium refuses IndexedDB values above about 127 MiB. Synthetic bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinParts, splitParts, type Parts } from './datasets.ts';

test('large byte originals are split into copied parts and rebuilt exactly; small values pass through', async () => {
  const big = Uint8Array.from({ length: 25 }, (_, i) => i), small = new Uint8Array([1, 2]);
  const out = [...splitParts([['orig:a', big], ['orig:b', small], ['meta:a', { id: 'a' }]], 10)];
  assert.deepEqual(out.map(([k]) => k), ['orig:a', 'orig:a#0', 'orig:a#1', 'orig:a#2', 'orig:b', 'meta:a']);
  assert.deepEqual(out[0][1], { apexParts: 3, bytes: 25 });
  const parts = new Map(out.slice(1, 4) as [string, Uint8Array][]);
  for (const p of parts.values()) assert.equal(p.buffer.byteLength, p.length, 'a copy, not a view of the whole buffer');
  assert.deepEqual(await joinParts('orig:a', out[0][1] as Parts, async k => parts.get(k)), big);
  parts.delete('orig:a#1');
  await assert.rejects(joinParts('orig:a', out[0][1] as Parts, async k => parts.get(k)), /missing/);
});

test('F1 and WEC stay apart: only WEC files and OpenWEC sessions reach the WEC tools; F1 snapshots and invalid files never do', async () => {
  const { wecTimingDatasets } = await import('./datasets.ts');
  const m = (id: string, o: object) => ({ id, kind: 'imported-file', name: id, championship: 'wec', source: 's', season: null, event: null, session: null, retrievedAt: '', version: '', fields: [], records: 1, bytes: 1, storage: 'indexeddb', ...o }) as never;
  const list = [
    m('wec-file', {}), m('openwec', { kind: 'api-snapshot', processedBy: 'openwec-adapter@1.0.0' }),
    m('f1-snapshot', { kind: 'api-snapshot', championship: 'f1' }), m('f1-tagged-file', { championship: 'f1' }),
    m('other-wec-snapshot', { kind: 'api-snapshot' }), m('invalid', { validation: { status: 'INVALID' } }),
  ];
  assert.deepEqual(wecTimingDatasets(list).map((x: { id: string }) => x.id), ['wec-file', 'openwec']);
});
