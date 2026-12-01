// Integration: two simulated devices synchronise through a real APEX cloud server (in-memory database, ephemeral port)
// with the real HTTP adapter. Isolated synthetic test accounts and synthetic records only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../server/app.ts';
import { openDb } from '../../server/db.ts';
import { apexServer, CloudError, type RecordType } from './provider.ts';
import { emptyState, pending, resolve, SCHEMAS, syncOnce, type HistoryEntry, type LocalStore, type StateStore } from './sync.ts';
import { canonical } from '../lib/fingerprint.ts';

const servers: Server[] = [];
after(() => { for (const s of servers) s.close(); });
let clock = Date.parse('2026-11-19T12:00:00Z');

async function server() {
  const s = createServer(createApp({ db: openDb(':memory:'), origins: [], now: () => clock, sessionIdleMs: 3_600_000 }));
  servers.push(s);
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, server: s };
}

function device(url: string, fetchImpl?: typeof fetch) {
  const data = new Map<string, { schema: number; body: string }>(), excluded = new Set<string>();
  let state = emptyState(), token: string | null = null, refuseWrites = false;
  const history: HistoryEntry[] = [];
  const store: LocalStore = {
    list: async () => [...data.keys()].map(k => ({ type: k.split(':')[0] as RecordType, id: k.slice(k.indexOf(':') + 1), eligible: !excluded.has(k) })),
    read: async (t, id) => data.get(`${t}:${id}`) ?? null,
    write: async (t, id, body) => { if (refuseWrites) throw new Error('Browser storage refused the write.'); data.set(`${t}:${id}`, { schema: SCHEMAS[t], body }); },
    remove: async (t, id) => { data.delete(`${t}:${id}`); },
    copy: async (t, id, body) => { const nid = `${id}-copy`; data.set(`${t}:${nid}`, { schema: SCHEMAS[t], body: canonical({ ...JSON.parse(body), id: nid }) }); return nid; },
    label: (_t, id) => id,
  };
  const states: StateStore = { load: async () => structuredClone(state), save: async s => { state = structuredClone(s); }, log: async e => { history.push(e); } };
  const provider = apexServer(url, () => token, fetchImpl ? { fetch: fetchImpl } : {});
  return {
    data, excluded, store, states, history, provider, state: () => state,
    put: (type: RecordType, id: string, obj: object) => data.set(`${type}:${id}`, { schema: SCHEMAS[type], body: canonical({ id, ...obj }) }),
    get: (type: RecordType, id: string) => (data.has(`${type}:${id}`) ? JSON.parse(data.get(`${type}:${id}`)!.body) : null),
    sync: () => syncOnce(provider, store, states),
    resolve: (key: string, choice: 'keep-local' | 'keep-cloud' | 'keep-both') => resolve(provider, store, states, key, choice),
    signIn: async (email: string, password = 'synthetic test password', create = false) => { token = (await (create ? provider.register(email, password) : provider.login(email, password))).token; },
    setToken: (t: string | null) => { token = t; }, token: () => token,
    refuse: (v: boolean) => { refuseWrites = v; },
  };
}

const report = (title: string, outputs: object = { laps: 30 }) => ({ type: 'stints', title, notes: '', schema: 2, appVersion: '0.6.0', methods: [{ id: 'wec-stints', version: '1.0.0' }], datasets: [{ id: 'a'.repeat(64), label: 'file.csv' }], params: { car: '7' }, outputs });

test('a report and a configuration move between devices unchanged, with model versions and dataset references', async () => {
  const { url } = await server();
  const A = device(url), B = device(url);
  await A.signIn('pair@example.test', undefined, true);
  await B.signIn('pair@example.test');
  A.put('report', 'r1', report('Stints #7'));
  A.put('config', 'c1', { name: 'Timing', version: 2 });
  assert.deepEqual(await A.sync(), { uploaded: 2, downloaded: 0, deletedCloud: 0, matched: 0, conflicts: 0, failed: 0 });
  assert.equal((await B.sync()).downloaded, 2);
  assert.equal(B.data.get('report:r1')!.body, A.data.get('report:r1')!.body, 'byte-identical body');
  assert.deepEqual(B.get('report', 'r1').methods, [{ id: 'wec-stints', version: '1.0.0' }]);
  assert.deepEqual(B.get('report', 'r1').datasets, [{ id: 'a'.repeat(64), label: 'file.csv' }]);
  // An edit on A only: B pulls it, nothing else moves.
  A.put('report', 'r1', { ...report('Stints #7'), notes: 'checked' });
  assert.equal((await A.sync()).uploaded, 1);
  assert.equal((await B.sync()).downloaded, 1);
  assert.equal(B.get('report', 'r1').notes, 'checked');
  assert.deepEqual(await B.sync(), { uploaded: 0, downloaded: 0, deletedCloud: 0, matched: 0, conflicts: 0, failed: 0 });
});

test('conflicting edits: detected on the second device, both versions kept when calculations differ', async () => {
  const { url } = await server();
  const A = device(url), B = device(url);
  await A.signIn('conflict@example.test', undefined, true);
  await B.signIn('conflict@example.test');
  A.put('report', 'r1', report('Base'));
  await A.sync(); await B.sync();
  A.put('report', 'r1', report('Base', { laps: 31 }));
  B.put('report', 'r1', report('Base', { laps: 29 }));
  await A.sync();
  const s = await B.sync();
  assert.equal(s.conflicts, 1);
  assert.equal(B.state().conflicts[0].reason, 'both-changed');
  assert.equal(B.get('report', 'r1').outputs.laps, 29, 'nothing overwritten before the decision');
  assert.equal((await B.sync()).conflicts, 1);
  assert.equal(B.history.filter(h => h.op === 'conflict').length, 1, 'logged once while waiting');
  await B.resolve('report:r1', 'keep-both');
  assert.equal(B.get('report', 'r1').outputs.laps, 31, 'cloud version under the original id');
  assert.equal(B.get('report', 'r1-copy').outputs.laps, 29, 'this device’s version kept as a new item');
  assert.equal((await B.sync()).uploaded, 1);
  assert.equal((await A.sync()).downloaded, 1);
  assert.equal(A.get('report', 'r1-copy').outputs.laps, 29);
  assert.equal(B.state().conflicts.length, 0);
});

test('keep local / keep cloud resolutions, and remote deletions waiting for a decision', async () => {
  const { url } = await server();
  const A = device(url), B = device(url);
  await A.signIn('del@example.test', undefined, true);
  await B.signIn('del@example.test');
  A.put('config', 'c1', { name: 'One' });
  A.put('config', 'c2', { name: 'Two' });
  await A.sync(); await B.sync();
  A.put('config', 'c1', { name: 'One (A)' });
  B.put('config', 'c1', { name: 'One (B)' });
  await A.sync(); await B.sync();
  await B.resolve('config:c1', 'keep-local');
  await A.sync();
  assert.equal(A.get('config', 'c1').name, 'One (B)', 'B’s choice reached A');
  // Deleted on A: B is asked, never deleted silently.
  A.data.delete('config:c2');
  assert.equal((await A.sync()).deletedCloud, 1);
  await B.sync();
  assert.equal(B.state().conflicts[0].reason, 'deleted-remotely');
  assert.ok(B.get('config', 'c2'), 'still on B until B decides');
  await B.resolve('config:c2', 'keep-cloud');
  assert.equal(B.get('config', 'c2'), null);
  // Deleted on B while edited on A.
  A.put('config', 'c1', { name: 'One again' });
  B.data.delete('config:c1');
  await A.sync();
  await B.sync();
  assert.equal(B.state().conflicts[0].reason, 'deleted-locally-changed-remotely');
  await B.resolve('config:c1', 'keep-cloud');
  assert.equal(B.get('config', 'c1').name, 'One again', 'restored from the cloud');
});

test('offline: analysis data stays intact, changes are reported as pending and go up when the server is back', async () => {
  const { url } = await server();
  const A = device(url);
  await A.signIn('offline@example.test', undefined, true);
  A.put('report', 'r1', report('Before'));
  await A.sync();
  A.put('report', 'r1', report('Edited offline'));
  A.put('report', 'r2', report('New offline'));
  const offline = apexServer('http://127.0.0.1:1', () => A.token());
  await assert.rejects(syncOnce(offline, A.store, A.states), (e: CloudError) => e.code === 'offline');
  assert.equal(A.get('report', 'r1').title, 'Edited offline', 'local data untouched by the failure');
  assert.deepEqual((await pending(A.store, A.state())).map(p => [p.key, p.op]), [['report:r1', 'upload'], ['report:r2', 'upload']]);
  assert.equal((await A.sync()).uploaded, 2, 'resumes once the server answers');
  assert.deepEqual(await pending(A.store, A.state()), []);
});

test('interrupted upload (answer lost) and interrupted download recover without duplicates or data loss', async () => {
  const { url } = await server();
  let dropNextPutAnswer = false, failNextGet = false;
  const flaky: typeof fetch = async (input, init) => {
    const u = String(input);
    if (failNextGet && init?.method === 'GET' && /\/api\/records\//.test(u)) { failNextGet = false; throw new TypeError('network connection lost'); }
    const res = await fetch(input, init);
    if (dropNextPutAnswer && init?.method === 'PUT') { dropNextPutAnswer = false; throw new TypeError('network connection lost'); }
    return res;
  };
  const A = device(url, flaky), B = device(url, flaky);
  await A.signIn('flaky@example.test', undefined, true);
  await B.signIn('flaky@example.test');
  A.put('report', 'r1', report('Upload'));
  dropNextPutAnswer = true;
  await assert.rejects(A.sync(), (e: CloudError) => e.code === 'offline');
  const s = await A.sync();
  assert.deepEqual([s.uploaded, s.matched, s.conflicts], [0, 1, 0], 'the server had stored it: recognised as identical, no conflict');
  failNextGet = true;
  await assert.rejects(B.sync(), (e: CloudError) => e.code === 'offline');
  assert.equal(B.get('report', 'r1'), null, 'nothing half-written');
  assert.equal((await B.sync()).downloaded, 1);
  assert.equal(B.data.get('report:r1')!.body, A.data.get('report:r1')!.body);
});

test('a damaged download and a refused local write change nothing and are logged with a recovery action', async () => {
  const { url } = await server();
  let tamper = false;
  const evil: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    if (!tamper || init?.method !== 'GET' || !/\/api\/records\/report\//.test(String(input))) return res;
    const d = await res.json();
    return new Response(JSON.stringify({ ...d, body: d.body.replace('Original', 'Tampered') }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const A = device(url), B = device(url, evil);
  await A.signIn('integrity@example.test', undefined, true);
  await B.signIn('integrity@example.test');
  A.put('report', 'r1', report('Original'));
  await A.sync();
  tamper = true;
  const s = await B.sync();
  assert.equal(s.failed, 1);
  assert.equal(B.get('report', 'r1'), null);
  assert.match(B.history.find(h => h.result === 'failed')!.reason!, /does not match its hash/);
  tamper = false;
  B.refuse(true);
  assert.equal((await B.sync()).failed, 1);
  assert.match(B.history.filter(h => h.result === 'failed' && h.op !== 'sync').at(-1)!.recovery!, /Free browser storage/);
  B.refuse(false);
  assert.equal((await B.sync()).downloaded, 1);
});

test('expired session, logout, newer schema and items not selected on a device', async () => {
  const { url } = await server();
  const A = device(url), B = device(url);
  await A.signIn('auth@example.test', undefined, true);
  await B.signIn('auth@example.test');
  A.put('report', 'r1', report('One'));
  A.put('dataset', 'd'.repeat(64), { meta: { name: 'big.csv' } });
  A.excluded.add(`dataset:${'d'.repeat(64)}`);
  assert.equal((await A.sync()).uploaded, 1, 'the dataset was not selected for synchronisation: not uploaded');
  await A.provider.putRecord('config', 'future', { baseVersion: 0, schema: 99, body: '{"id":"future"}', hash: await (await import('../lib/fingerprint.ts')).sha256('{"id":"future"}') });
  await B.sync();
  assert.deepEqual(B.state().conflicts.map(c => [c.key, c.reason]), [['config:future', 'newer-schema']]);
  assert.equal(B.get('config', 'future'), null, 'never pulled');
  clock += 2 * 3_600_000;
  await assert.rejects(A.sync(), (e: CloudError) => e.code === 'session-expired');
  assert.equal(A.get('report', 'r1').title, 'One');
  await A.signIn('auth@example.test');
  await A.provider.logout();
  await assert.rejects(A.sync(), (e: CloudError) => e.code === 'unauthorized');
  assert.equal(A.data.size, 2, 'local data intact after logout');
});

test('deleting the account leaves every local item in place', async () => {
  const { url } = await server();
  const A = device(url);
  await A.signIn('gone@example.test', undefined, true);
  A.put('report', 'r1', report('Kept'));
  await A.sync();
  await A.provider.deleteAccount('synthetic test password');
  assert.equal(A.get('report', 'r1').title, 'Kept');
  await assert.rejects(A.provider.listRecords(), (e: CloudError) => e.code === 'unauthorized');
  await assert.rejects(apexServer('http://example.test', () => null).health(), (e: CloudError) => e.code === 'insecure-url');
});

test('0.7: duplicate synchronisation requests (two runs at once) upload once and leave no conflict', async () => {
  const { url } = await server();
  const A = device(url), B = device(url);
  await A.signIn('dup@example.test', undefined, true);
  await B.signIn('dup@example.test');
  A.put('report', 'r1', report('Twice'));
  A.put('config', 'c1', { name: 'Twice' });
  const [s1, s2] = await Promise.all([A.sync(), A.sync()]);
  assert.equal(s1.conflicts + s2.conflicts, 0, 'the run that lost the race records the agreement');
  assert.equal(s1.uploaded + s2.uploaded + s1.matched + s2.matched, 4);
  assert.equal(s1.failed + s2.failed, 0);
  const records = await A.provider.listRecords();
  assert.deepEqual(records.map(r => [r.id, r.version]).sort(), [['c1', 1], ['r1', 1]], 'one cloud version each, no duplicate');
  assert.deepEqual(await A.sync(), { uploaded: 0, downloaded: 0, deletedCloud: 0, matched: 0, conflicts: 0, failed: 0 });
  assert.equal((await B.sync()).downloaded, 2);
  assert.deepEqual(B.get('report', 'r1'), A.get('report', 'r1'));
});

test('0.7 diagnostics: every resolved conflict keeps both revisions, its type, the choice and the time', async () => {
  const { url } = await server();
  const A = device(url), B = device(url);
  await A.signIn('diag@example.test', undefined, true);
  await B.signIn('diag@example.test');
  A.put('config', 'c1', { name: 'Base' });
  await A.sync(); await B.sync();
  A.put('config', 'c1', { name: 'A' });
  B.put('config', 'c1', { name: 'B' });
  await A.sync(); await B.sync();
  const open = B.state().conflicts[0];
  await B.resolve('config:c1', 'keep-cloud');
  const r = B.history.find(h => h.op === 'resolve')!;
  assert.equal(r.choice, 'keep-cloud');
  assert.deepEqual(r.conflict, { reason: 'both-changed', localVersion: open.local!.hash.slice(0, 12), cloudVersion: 2, detectedAt: open.detectedAt });
  assert.ok(Date.parse(r.at) >= Date.parse(open.detectedAt), 'resolution time recorded');
  assert.equal(B.get('config', 'c1').name, 'A');
});

test('0.7: a large backup (about 40 MB) uploads, downloads byte-for-byte and still validates; an oversized one is refused and nothing is stored', async () => {
  const { makeBackup, encodeOriginal, checkBackup } = await import('../data/backup.ts');
  const { fingerprint, sha256 } = await import('../lib/fingerprint.ts');
  const original = new Uint8Array(30 * 1024 * 1024);
  for (let i = 0; i < original.length; i++) original[i] = (i * 2654435761) >>> 24; // synthetic bytes, not compressible to nothing
  const id = await fingerprint(original);
  const meta = { id, kind: 'imported-file' as const, name: 'large-synthetic.bin', championship: 'wec' as const, source: 'synthetic test data', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: '', fields: [], records: 1, bytes: original.length, storage: 'indexeddb' as const };
  const text = JSON.stringify(await makeBackup({ datasets: [{ meta, original: encodeOriginal(original), processed: null }], reports: [], configs: [] }, 'complete'));
  assert.ok(text.length > 40e6, `${text.length} bytes`);
  const { url } = await server();
  const A = device(url);
  await A.signIn('large@example.test', undefined, true);
  const h = await A.provider.uploadBackup(text, 'large');
  assert.equal(h.sha256, await sha256(text), 'stored bytes match what was sent');
  const back = await (await A.provider.downloadBackup(h.id)).blob.text();
  assert.equal(back, text);
  const chk = await checkBackup(JSON.parse(back));
  assert.equal(chk.ok, true, chk.errors.join(' '));

  const small = createServer(createApp({ db: openDb(':memory:'), origins: [], now: () => clock, maxBackupBody: 1024 * 1024, maxRecordBody: 1024 * 1024 }));
  servers.push(small);
  await new Promise<void>(r => small.listen(0, '127.0.0.1', r));
  const B = device(`http://127.0.0.1:${(small.address() as AddressInfo).port}`);
  await B.signIn('large2@example.test', undefined, true);
  await assert.rejects(B.provider.uploadBackup(text, 'too large'), (e: unknown) => e instanceof CloudError && e.code === 'too-large');
  assert.deepEqual(await B.provider.listBackups(), [], 'nothing stored');
  // A synchronised item over the record limit fails on its own; the run goes on with the others.
  B.put('report', 'big', report('Big', { blob: 'x'.repeat(2 * 1024 * 1024) }));
  B.put('report', 'small', report('Small'));
  const s = await B.sync();
  assert.deepEqual([s.uploaded, s.failed], [1, 1]);
  const f = B.history.find(h => h.result === 'failed')!;
  assert.equal(f.id, 'big');
  assert.match(f.recovery ?? '', /larger than the server accepts/);
});

test('0.8: a format v3 backup uploads as NDJSON, comes back byte for byte and still verifies; other NDJSON is refused', async () => {
  const { writeBackupV3, readBackupV3, readDataset } = await import('../data/backupStream.ts');
  const { fingerprint } = await import('../lib/fingerprint.ts');
  const original = new Uint8Array(4 * 1024 * 1024).map((_, i) => (i * 7) & 255);
  const id = await fingerprint(original);
  const meta = { id, kind: 'imported-file' as const, name: 'v3-synthetic.bin', championship: 'wec' as const, source: 'synthetic test data', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: '', fields: [], records: 1, bytes: original.length, storage: 'indexeddb' as const };
  const { blob } = await writeBackupV3([{ meta, load: async () => ({ original, processed: null }) }], [], [], 'complete');
  const { url } = await server();
  const A = device(url);
  await A.signIn('v3@example.test', undefined, true);
  const h = await A.provider.uploadBackup(blob, 'v3');
  assert.equal(h.formatVersion, 3);
  const back = (await A.provider.downloadBackup(h.id)).blob;
  assert.equal(back.size, blob.size);
  assert.equal((await readBackupV3(back)).ok, true);
  assert.deepEqual((await readDataset(back, id)).original, original);
  await assert.rejects(A.provider.uploadBackup(new Blob(['{"hello":1}\n{"t":"x"}\n']), 'junk'), (e: unknown) => e instanceof CloudError && /not an APEX Engineering backup/.test(e.message));
});
