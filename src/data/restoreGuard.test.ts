// Synthetic test data only: invented reports and configurations; no IndexedDB in Node, so the memory path is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k), key: () => null, length: 0 }, configurable: true });

test('a failed restore rolls back reports and configurations to the state saved before it began', async () => {
  const { replaceReports, getReports } = await import('./reports.ts');
  const { commitConfigs, getConfigs } = await import('./configs.ts');
  const { beginRestore, rollbackRestore, pendingRestore } = await import('./restoreGuard.ts');
  const report = { id: 'r1', title: 'Before', tables: [], charts: [], findings: [] } as never;
  assert.equal(await replaceReports([report]), true);
  assert.equal(await commitConfigs([]), true);
  const snap = await beginRestore([], ['added-dataset']);
  assert.equal(pendingRestore(), null, 'without IndexedDB no marker is written that could not be honoured after a reload');
  // The restore starts writing, then fails part-way.
  await replaceReports([{ ...(report as object), id: 'r2', title: 'Half restored' } as never]);
  await rollbackRestore(snap);
  assert.deepEqual(getReports().map(r => r.title), ['Before']);
  assert.deepEqual(getConfigs(), []);
});
