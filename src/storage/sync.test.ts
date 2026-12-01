// Conflict detection is a pure function of (local hash, base, cloud header); these cases are the ones listed in the
// 0.6.0 specification (§5.2). Synthetic hashes only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backoffMs, choicesFor, classify, reportCalculationDiffers, type Base } from './sync.ts';
import type { RecordHeader } from './provider.ts';

const H = (hash: string | null, version: number, extra: Partial<RecordHeader> = {}): RecordHeader => ({ type: 'report', id: 'r', version, hash, schema: 2, deleted: hash === null, updatedAt: '', bytes: 1, ...extra });
const base: Base = { hash: 'h1', version: 3, schema: 2 };
const L = (hash: string) => ({ hash, schema: 2 });

test('one side changed: push or pull; nothing changed: in sync', () => {
  assert.equal(classify(L('h1'), base, H('h1', 3), 2), 'in-sync');
  assert.equal(classify(L('h2'), base, H('h1', 3), 2), 'push', 'local changed, cloud unchanged');
  assert.equal(classify(L('h1'), base, H('h9', 4), 2), 'pull', 'cloud changed, local unchanged');
});

test('both changed: a conflict, unless both now hold identical content', () => {
  assert.deepEqual(classify(L('h2'), base, H('h9', 4), 2), { conflict: 'both-changed' });
  assert.equal(classify(L('h9'), base, H('h9', 4), 2), 'adopt');
});

test('deletions: local, remote, both, and deletions against edits', () => {
  assert.equal(classify(null, base, H('h1', 3), 2), 'push-delete', 'deleted locally, cloud unchanged');
  assert.deepEqual(classify(null, base, H('h9', 4), 2), { conflict: 'deleted-locally-changed-remotely' });
  assert.deepEqual(classify(L('h1'), base, H(null, 4), 2), { conflict: 'deleted-remotely' }, 'remote deletion is never applied silently');
  assert.deepEqual(classify(L('h2'), base, H(null, 4), 2), { conflict: 'changed-locally-deleted-remotely' });
  assert.equal(classify(null, base, H(null, 4), 2), 'forget');
  assert.deepEqual(classify(L('h1'), base, null, 2), { conflict: 'deleted-remotely' }, 'cloud data removed');
});

test('first synchronisation: new on one side, identical, or different', () => {
  assert.equal(classify(L('h1'), null, null, 2), 'push');
  assert.equal(classify(L('h1'), null, H(null, 2), 2), 'push', 'over a tombstone');
  assert.equal(classify(null, null, H('h1', 1), 2), 'pull');
  assert.equal(classify(L('h1'), null, H('h1', 1), 2), 'adopt');
  assert.deepEqual(classify(L('h1'), null, H('h2', 1), 2), { conflict: 'first-sync-differs' });
  assert.equal(classify(null, null, null, 2), 'skip');
});

test('a cloud record with a newer schema is never pulled or overwritten', () => {
  assert.deepEqual(classify(L('h1'), base, H('h9', 4, { schema: 3 }), 2), { conflict: 'newer-schema' });
  assert.deepEqual(classify(null, null, H('h9', 1, { schema: 3 }), 2), { conflict: 'newer-schema' });
  assert.equal(classify(L('h1'), base, H('h1', 3), 2), 'in-sync');
});

test('timestamps play no part: same headers with different times give the same decision', () => {
  assert.equal(classify(L('h2'), base, H('h1', 3, { updatedAt: '2030-01-01T00:00:00Z' }), 2), 'push');
  assert.equal(classify(L('h1'), base, H('h9', 4, { updatedAt: '2000-01-01T00:00:00Z' }), 2), 'pull');
});

test('choices: reports with different calculations are always kept twice; datasets never duplicated', () => {
  const r = (o: object) => JSON.stringify({ id: 'r', title: 'T', notes: '', outputs: { a: 1 }, params: { d: '1' }, ...o });
  assert.equal(reportCalculationDiffers(r({ title: 'A', notes: 'x' }), r({ title: 'B' })), false);
  assert.equal(reportCalculationDiffers(r({}), r({ outputs: { a: 2 } })), true);
  assert.equal(reportCalculationDiffers(r({}), r({ params: { d: '2' } })), true);
  assert.deepEqual(choicesFor('report', 'both-changed', r({}), r({ outputs: { a: 2 } })), ['keep-both']);
  assert.deepEqual(choicesFor('report', 'both-changed', r({ title: 'A' }), r({ title: 'B' })), ['keep-local', 'keep-cloud', 'keep-both']);
  assert.deepEqual(choicesFor('dataset', 'both-changed', '{}', '{}'), ['keep-local', 'keep-cloud']);
  assert.deepEqual(choicesFor('config', 'deleted-remotely', '{}', null), ['keep-local', 'keep-cloud']);
  assert.deepEqual(choicesFor('report', 'newer-schema', '{}', '{}'), []);
});

test('retry backoff grows and is capped', () => {
  assert.deepEqual([1, 2, 3, 4, 10].map(backoffMs), [30_000, 60_000, 120_000, 240_000, 900_000]);
});
