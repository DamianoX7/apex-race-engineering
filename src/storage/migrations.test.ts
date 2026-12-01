// Synthetic test data only: invented reports and configurations stored the way APEX 0.5–0.7 stored them (localStorage).
// Node has no IndexedDB: datasets use the memory path, reports and configurations a Map standing in for IndexedDB, and
// each test passes its own vault for the pre-migration backup.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Backup } from '../data/backup.ts';
import { setRecordKv } from './records.ts';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
  key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
} });
const idb = new Map<string, unknown>();
let failWrites = false, failReads = false, corrupt = false;
setRecordKv({
  write: async (puts, dels) => {
    if (failWrites) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    for (const [k, v] of puts) idb.set(k, structuredClone(v));
    for (const k of dels) idb.delete(k);
  },
  entries: async <T,>(prefix: string) => {
    if (failReads) throw new Error('UnknownError: database unreadable');
    return [...idb].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, (corrupt ? { ...(v as object), title: 'changed on the way' } : structuredClone(v)) as T] as const);
  },
});

const report = { id: 'r1', type: 'stints', title: 'Le Mans stints', championship: 'wec', season: 2025, event: 'e', circuit: 'c', session: 'Race', createdAt: '2026-11-19T10:00:00.000Z', updatedAt: '2026-11-19T10:00:00.000Z', sources: [], link: '#/wec/timing', params: { car: '7' }, findings: [], tables: [], charts: [], notes: 'kept', schema: 2, appVersion: '0.5.0', methods: [{ id: 'wec-stints', version: '1.0.0' }] };
const config = { id: 'c1', name: 'Timing', type: 'wec-timing', championship: 'wec', version: 3, createdAt: '', updatedAt: '', params: { car: '7' }, extra: null, dataset: null, history: [] };
const vault = () => { const m = new Map<string, Backup>(); return { m, save: async (k: string, b: Backup) => { m.set(k, structuredClone(b)); return true; }, load: async (k: string) => m.get(k) }; };
const mod = async () => ({ ...(await import('./migrations.ts')), ...(await import('../data/reports.ts')), ...(await import('../data/configs.ts')) });

/** A browser as APEX 0.5 (no marker) or 0.6/0.7 (schema 2) left it. */
async function legacy(schema: number | null = null) {
  mem.clear(); idb.clear(); failWrites = failReads = corrupt = false;
  mem.set('apex.reports', JSON.stringify([report]));
  mem.set('apex.configs', JSON.stringify([config]));
  if (schema !== null) mem.set('apex.schema', String(schema));
  await (await mod()).loadRecords();
}
beforeEach(() => legacy());

test('0.5 data migrates to schema 3: records move to IndexedDB unchanged, localStorage copies go after the switch, backup kept', async () => {
  const { runMigrations, detectSchema, SCHEMA_KEY, MARKER, getReports, getConfigs, reportStore } = await mod();
  assert.equal(detectSchema(), 1);
  const v = vault();
  const r = await runMigrations({ vault: v });
  assert.equal(r?.status, 'migrated', r?.detail ?? 'no migration record');
  assert.equal(mem.get(SCHEMA_KEY), '3');
  assert.equal(mem.has(MARKER), false, 'marker cleared after success');
  assert.deepEqual(idb.get('report:r1'), report, 'identifiers, timestamps, results and model versions preserved');
  assert.deepEqual(idb.get('config:c1'), config);
  assert.equal(mem.has('apex.reports') || mem.has('apex.configs'), false, 'localStorage freed');
  assert.equal(reportStore.backend(), 'indexeddb');
  assert.deepEqual([getReports(), getConfigs()], [[report], [config]]);
  assert.deepEqual(v.m.get(r!.backupKey!)!.contents.reports, [report]);
  assert.equal(await runMigrations({ vault: v }), null, 'already current: nothing runs again');
});

test('0.7 data (schema 2) migrates; after a restart everything is read from IndexedDB, and later changes are stored there', async () => {
  await legacy(2);
  const { runMigrations, loadRecords, getReports, saveReport, deleteReport } = await mod();
  assert.equal((await runMigrations({ vault: vault() }))?.status, 'migrated');
  await loadRecords(); // next start
  assert.deepEqual(getReports(), [report]);
  const id = await saveReport({ ...report, title: 'new' } as never);
  assert.ok(id && idb.has(`report:${id}`), 'a new report goes to IndexedDB');
  assert.equal(mem.has('apex.reports'), false, 'not to localStorage');
  assert.equal(await deleteReport('r1'), true);
  assert.equal(idb.has('report:r1'), false);
});

test('IndexedDB refusing the write (quota) fails the migration: data stays in localStorage and works; a later start retries', async () => {
  failWrites = true;
  const { runMigrations, SCHEMA_KEY, getReports, reportStore, saveReport } = await mod();
  const r = await runMigrations({ vault: vault() });
  assert.equal(r?.status, 'failed');
  assert.match(r!.detail, /quota/i);
  assert.equal(mem.get(SCHEMA_KEY), undefined, 'schema unchanged');
  assert.deepEqual(JSON.parse(mem.get('apex.reports')!), [report], 'original data untouched');
  assert.equal(reportStore.backend(), 'localstorage');
  const id = await saveReport({ ...report, title: 'still works' } as never);
  assert.ok(id && JSON.parse(mem.get('apex.reports')!).some((x: { id: string }) => x.id === id));
  failWrites = false;
  assert.equal((await runMigrations({ vault: vault() }))?.status, 'migrated', 'retried at the next start');
  assert.equal(getReports().length, 2);
  assert.equal(idb.size, 3);
});

test('a record that does not read back identically stops the switch; nothing is lost', async () => {
  corrupt = true;
  const { runMigrations, getReports, reportStore } = await mod();
  const r = await runMigrations({ vault: vault() });
  assert.equal(r?.status, 'failed');
  assert.match(r!.detail, /did not read back identically/);
  assert.deepEqual(getReports(), [report]);
  assert.equal(reportStore.backend(), 'localstorage');
  assert.ok(mem.has('apex.reports'));
});

test('a tab closed after IndexedDB was written but before the switch: rolled back at the next start and retried; leftovers replaced', async () => {
  const { runMigrations, MARKER, SCHEMA_KEY, getReports } = await mod();
  const { collectBackup } = await import('../data/backup.ts');
  const v = vault();
  await v.save('migration:backup:1:t', await collectBackup([], [config as never], [report as never], 'complete'));
  mem.set(MARKER, JSON.stringify({ from: 1, to: 3, startedAt: 't', backupKey: 'migration:backup:1:t' }));
  idb.set('report:r1', { ...report, title: 'half-written' });
  idb.set('report:ghost', { id: 'ghost' });
  const r = await runMigrations({ vault: v });
  assert.equal(r?.status, 'migrated');
  assert.equal(mem.get(SCHEMA_KEY), '3');
  assert.deepEqual(getReports(), [report]);
  assert.deepEqual([...idb.keys()].sort(), ['config:c1', 'report:r1'], 'exactly the records, no leftovers');
  assert.deepEqual(idb.get('report:r1'), report);
});

test('a tab closed after the switch but before localStorage was freed: freed at the next start once IndexedDB holds every record', async () => {
  mem.set('apex.schema', '3');
  idb.set('report:r1', report); idb.set('config:c1', config);
  const { loadRecords, getReports } = await mod();
  await loadRecords();
  assert.deepEqual(getReports(), [report]);
  assert.equal(mem.has('apex.reports'), false);
  // A legacy record IndexedDB does not hold: the old copy is kept.
  mem.set('apex.reports', JSON.stringify([report, { ...report, id: 'r9' }]));
  await loadRecords();
  assert.ok(mem.has('apex.reports'));
});

test('schema 3 but IndexedDB unreadable: shown read-only from what localStorage still holds, changes kept for this visit only', async () => {
  mem.set('apex.schema', '3');
  failReads = true;
  const { loadRecords, getReports, reportStore, saveReport, recordsError } = await mod();
  await loadRecords();
  const m = await import('./migrations.ts');
  assert.equal(reportStore.backend(), 'memory');
  assert.match(m.recordsError ?? recordsError ?? '', /could not be read/);
  assert.deepEqual(getReports(), [report]);
  await saveReport({ ...report, title: 'visit only' } as never);
  assert.equal(idb.size, 0);
  assert.deepEqual(JSON.parse(mem.get('apex.reports')!), [report], 'nothing overwritten');
});

test('a failing step restores the previous state and keeps the old schema; a lossy step is rejected by the verification', async () => {
  const { runMigrations, SCHEMA_KEY, getReports, replaceReports } = await mod();
  const fail = await runMigrations({ vault: vault(), target: 3, steps: [{ to: 3, describe: 'test', run: async () => { await replaceReports([]); throw new Error('disk error'); } }] });
  assert.equal(fail?.status, 'failed');
  assert.match(fail!.detail, /disk error.*restored/);
  assert.deepEqual(getReports(), [report]);
  assert.equal(mem.get(SCHEMA_KEY), undefined);
  const lossy = await runMigrations({ vault: vault(), target: 3, steps: [{ to: 3, describe: 'lossy', run: async () => { await replaceReports(getReports().map(({ notes: _n, ...x }) => x as never)); } }] });
  assert.equal(lossy?.status, 'failed');
  assert.match(lossy!.detail, /lost the field “notes”/);
  assert.deepEqual(getReports(), [report]);
});

test('an interrupted migration whose backup is gone changes nothing; a backup that could not be stored is not offered later', async () => {
  const { runMigrations, MARKER } = await mod();
  mem.set(MARKER, JSON.stringify({ from: 1, to: 3, startedAt: 't', backupKey: 'gone' }));
  const lost = await runMigrations({ vault: vault() });
  assert.equal(lost?.status, 'failed');
  assert.match(lost!.detail, /can’t be read. Nothing was changed/);
  mem.delete(MARKER);
  const r = await runMigrations({ vault: { save: async () => false, load: async () => undefined } });
  assert.equal(r?.status, 'migrated');
  assert.equal(r?.backupKey, null);
  assert.match(r!.detail, /could not be stored/);
});

test('a browser without APEX data: the move still runs (proving IndexedDB works), without a backup', async () => {
  mem.clear(); idb.clear();
  const { detectSchema, runMigrations, loadRecords, SCHEMA_KEY, reportStore } = await mod();
  await loadRecords();
  assert.equal(detectSchema(), 2);
  const r = await runMigrations({ vault: vault() });
  assert.equal(r?.status, 'migrated');
  assert.equal(r?.backupKey, null);
  assert.equal(mem.get(SCHEMA_KEY), '3');
  assert.equal(reportStore.backend(), 'indexeddb');
});
