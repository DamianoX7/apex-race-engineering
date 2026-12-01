// The IndexedDB-backed record store (APEX 0.8) with a Map standing in for IndexedDB. Synthetic records only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordStore, setRecordKv } from './records.ts';

const idb = new Map<string, unknown>(), writes: { puts: string[]; dels: string[] }[] = [];
let fail = false, delay = 0;
setRecordKv({
  write: async (puts, dels) => {
    await new Promise(r => setTimeout(r, delay));
    if (fail) throw new DOMException('quota', 'QuotaExceededError');
    writes.push({ puts: puts.map(([k]) => k), dels });
    for (const [k, v] of puts) idb.set(k, structuredClone(v));
    for (const k of dels) idb.delete(k);
  },
  entries: async <T,>(p: string) => [...idb].filter(([k]) => k.startsWith(p)).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, structuredClone(v) as T] as const),
});
type R = { id: string; createdAt: string; v?: number };
const store = () => recordStore<R>('report', 'test.reports', (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
const rec = (i: number): R => ({ id: `r${i}`, createdAt: `2026-11-20T00:00:${String(i).padStart(2, '0')}Z` });

test('loads IndexedDB records newest first; a change shows at once and only changed records are written', async () => {
  idb.clear(); writes.length = 0;
  for (const i of [3, 1, 2]) idb.set(`report:r${i}`, rec(i));
  const s = store();
  assert.equal(await s.loadIdb(), null);
  assert.deepEqual(s.get().map(r => r.id), ['r3', 'r2', 'r1']);
  const p = s.commit(s.get().map(r => (r.id === 'r2' ? { ...r, v: 1 } : r)));
  assert.equal(s.get().find(r => r.id === 'r2')!.v, 1, 'visible before the write completes');
  assert.equal(await p, true);
  assert.deepEqual(writes.at(-1), { puts: ['report:r2'], dels: [] }, 'one record written, not the whole list');
});

test('quick successive changes (a loop of deletes, no awaiting) all reach IndexedDB in order', async () => {
  idb.clear(); writes.length = 0; delay = 5;
  for (let i = 1; i <= 6; i++) idb.set(`report:r${i}`, rec(i));
  const s = store();
  await s.loadIdb();
  const done = ['r1', 'r2', 'r3', 'r4'].map(id => s.commit(s.get().filter(r => r.id !== id)));
  assert.deepEqual(await Promise.all(done), [true, true, true, true]);
  assert.deepEqual([...idb.keys()].sort(), ['report:r5', 'report:r6'], 'no lost update');
  delay = 0;
});

test('a refused write resolves false and the list goes back to what is stored; a reload shows the same', async () => {
  idb.clear();
  idb.set('report:r1', rec(1));
  const s = store();
  await s.loadIdb();
  fail = true;
  assert.equal(await s.commit([...s.get(), rec(2)]), false);
  fail = false;
  assert.deepEqual(s.get().map(r => r.id), ['r1']);
  const again = store();
  await again.loadIdb();
  assert.deepEqual(again.get().map(r => r.id), ['r1']);
});

test('before schema 3 the list lives in localStorage, written as a whole, as in 0.7', async () => {
  const mem = new Map<string, string>();
  let full = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new DOMException('full', 'QuotaExceededError'); mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, key: () => null, length: 0 } });
  mem.set('test.reports', JSON.stringify([rec(1)]));
  const s = store();
  assert.deepEqual(s.get(), [rec(1)], 'read at creation');
  assert.equal(s.backend(), 'localstorage');
  assert.equal(await s.commit([rec(2), rec(1)]), true);
  assert.deepEqual(JSON.parse(mem.get('test.reports')!), [rec(2), rec(1)]);
  full = true;
  assert.equal(await s.commit([]), false);
  assert.equal(s.get().length, 2, 'unchanged when refused');
  Reflect.deleteProperty(globalThis, 'localStorage');
});
