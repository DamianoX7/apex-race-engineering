import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedDecisions, applyPlan, BACKUP_VERSION, checkBackup, damagedInBackup, decodeOriginal, defaultDecision, dependentsOf, encodeOriginal, makeBackup, planRestore, reproducibility } from './backup.ts';
import { canonical, fingerprint, sha256 } from '../lib/fingerprint.ts';
import { MODELS } from '../analysis/models.ts';
import type { Report } from './reports.ts';
import type { AnalysisConfig } from './configs.ts';
import type { DatasetMeta } from './datasets.ts';

const bytes = new Uint8Array([0x4e, 0x55, 0x4d, 0x42, 0x45, 0x52, 0x3b, 0xe9, 0x0a]); // includes a non-UTF-8 byte
const meta = async (payload: unknown, name: string): Promise<DatasetMeta> => ({ id: await fingerprint(payload), kind: 'imported-file', name, championship: 'wec', source: 'test', season: null, event: null, session: null, retrievedAt: '2026-11-19T00:00:00.000Z', version: '', fields: [], records: 1, bytes: 9, storage: 'indexeddb' });
const report = (id: string, ds: string[], title = 'R'): Report => ({ id, type: 'stints', title, championship: 'wec', season: null, event: 'e', circuit: 'c', session: 's', createdAt: '', updatedAt: '', sources: [], link: '', params: {}, findings: [], tables: [], charts: [], notes: '', schema: 2,
  datasets: ds.map(d => ({ id: d, label: 'x', source: 's', kind: 'imported-file', retrievedAt: '', storage: 'indexeddb' })) });
const config = (id: string, ds: string | null): AnalysisConfig => ({ id, name: `C${id}`, type: 'wec-timing', championship: 'wec', version: 1, createdAt: '', updatedAt: '', params: {}, extra: null, dataset: ds ? { id: ds, label: 'x', source: 's' } : null, history: [] });

test('originals round-trip exactly, including raw bytes', async () => {
  for (const p of [bytes, 'plain text', { laps: [1, 2] }]) assert.deepEqual(decodeOriginal(encodeOriginal(p)), p);
  assert.equal(await fingerprint(decodeOriginal(encodeOriginal(bytes))), await fingerprint(bytes));
});

test('a backup validates, restores into a plan and keeps existing data safe', async () => {
  const m = await meta(bytes, 'a.csv');
  const b = await makeBackup({ datasets: [{ meta: m, original: encodeOriginal(bytes), processed: null }], configs: [config('c1', m.id)], reports: [report('r1', [m.id]), report('r2', [], 'Changed')] }, 'complete');
  const chk = await checkBackup(JSON.parse(JSON.stringify(b)));
  assert.equal(chk.ok, true, chk.errors.join(' '));
  const existing = { datasets: [m], reports: [report('r2', [], 'Original')], configs: [] as AnalysisConfig[] };
  const plan = planRestore(chk.backup!, existing);
  assert.deepEqual(plan.map(p => [p.key, p.status]), [[`dataset:${m.id}`, 'identical'], ['report:r1', 'new'], ['report:r2', 'conflict'], ['config:c1', 'new']]);
  const decisions = Object.fromEntries(plan.map(p => [p.key, defaultDecision(p)]));
  assert.equal(decisions['report:r2'], 'skip', 'conflicts are never overwritten by default');
  assert.deepEqual(allowedDecisions(plan[2]), ['skip', 'copy', 'replace']);
  const res = applyPlan(chk.backup!, decisions, existing, () => 'new-id');
  assert.deepEqual(res.reports.map(r => [r.id, r.title]), [['r1', 'R'], ['r2', 'Original']]);
  assert.equal(res.datasets.length, 0, 'identical dataset is not rewritten');
  const copied = applyPlan(chk.backup!, { ...decisions, 'report:r2': 'copy' }, existing, () => 'new-id');
  assert.deepEqual(copied.reports.map(r => r.id).sort(), ['new-id', 'r1', 'r2']);
});

test('damaged, tampered, foreign and newer backups are rejected', async () => {
  const m = await meta(bytes, 'a.csv');
  const b = await makeBackup({ datasets: [{ meta: m, original: encodeOriginal(bytes), processed: null }], configs: [], reports: [] }, 'selected');
  assert.match((await checkBackup({ ...b, checksum: 'x' })).errors.join(), /Checksum mismatch/);
  const tampered = structuredClone(b);
  tampered.contents.datasets[0].original = encodeOriginal(new Uint8Array([1, 2, 3]));
  tampered.checksum = (await makeBackup(tampered.contents, 'selected')).checksum;
  assert.match((await checkBackup(tampered)).errors.join(), /does not match its fingerprint/);
  assert.match((await checkBackup({ hello: 1 })).errors.join(), /not an APEX Engineering backup/);
  assert.match((await checkBackup({ ...b, formatVersion: BACKUP_VERSION + 1 })).errors.join(), /newer than this app supports/);
  // Format v2: the checksum covers the manifest too, so a rebuilt file carries its rebuilt manifest.
  const metaOnly = await makeBackup({ ...b.contents, datasets: [{ meta: m, original: null, processed: null }] }, 'selected');
  const meta2 = await checkBackup({ ...b, contents: metaOnly.contents, manifest: metaOnly.manifest, checksum: metaOnly.checksum });
  assert.equal(meta2.ok, true);
  assert.match(meta2.warnings.join(), /metadata only/);
});

test('deletion dependencies and reproducibility labels', () => {
  const reports = [report('r1', ['d1']), report('r2', ['d2']), { ...report('r3', []), schema: undefined }];
  const configs = [config('c1', 'd1'), config('c2', null)];
  const dep = dependentsOf(['d1'], reports, configs);
  assert.deepEqual(dep.reports.map(r => r.id), ['r1']);
  assert.deepEqual(dep.configs.map(c => c.id), ['c1']);
  assert.equal(reproducibility(reports[0], new Set(['d2'])).status, 'SOURCE DATA UNAVAILABLE');
  assert.equal(reproducibility(reports[1], new Set(['d2'])).status, 'REPRODUCIBLE');
  assert.equal(reproducibility(reports[2], new Set()).status, 'NOT REPRODUCIBLE');
  // Recorded warnings, or a changed method version without a legacy implementation, give a warning class.
  assert.equal(reproducibility({ ...reports[1], warnings: ['gap'] }, new Set(['d2'])).status, 'REPRODUCIBLE WITH WARNINGS');
  assert.equal(reproducibility({ ...reports[1], methods: [{ id: 'wec-stints', version: '0.1.0' }] }, new Set(['d2'])).status, 'REPRODUCIBLE WITH WARNINGS');
  assert.equal(reproducibility({ ...reports[1], methods: [{ id: 'performance-index', version: '1.0.0' }] }, new Set(['d2'])).status, 'REPRODUCIBLE', 'legacy implementation exists');
  // 1.0: a stored dataset whose processed copy is out of date (e.g. an OpenWEC session processed by adapter 1.0.0).
  const stale = reproducibility(reports[1], new Set(['d2']), new Map([['d2', 'Processed by openwec-adapter@1.0.0.']]));
  assert.equal(stale.status, 'REPRODUCIBLE WITH WARNINGS');
  assert.ok(stale.reasons.some(x => x.startsWith('Dataset d2: Processed by openwec-adapter@1.0.0.')));
});

test('format v2 manifest: dataset hashes, report model versions, configurations and the model registry', async () => {
  const m = await meta(bytes, 'a.csv');
  const r = { ...report('r1', [m.id]), appVersion: '0.5.0', methods: [{ id: 'wec-stints', version: '1.0.0' }] };
  const b = await makeBackup({ datasets: [{ meta: m, original: encodeOriginal(bytes), processed: null }], configs: [config('c1', m.id)], reports: [r] }, 'complete');
  assert.equal(b.formatVersion, 2);
  assert.deepEqual(b.manifest!.datasets, [{ id: m.id, sha256: m.id, name: 'a.csv', kind: 'imported-file', processed: false }]);
  assert.deepEqual(b.manifest!.reports, [{ id: 'r1', title: 'R', type: 'stints', appVersion: '0.5.0', methods: [{ id: 'wec-stints', version: '1.0.0' }] }]);
  assert.deepEqual(b.manifest!.configs, [{ id: 'c1', name: 'Cc1', type: 'wec-timing', version: 1 }]);
  assert.equal(Object.keys(b.manifest!.models).length, MODELS.length);
  assert.deepEqual(damagedInBackup(b), []);
  // A manifest that no longer describes the contents is refused even with a recomputed checksum.
  const edited = structuredClone(b);
  edited.manifest!.reports = [];
  edited.checksum = await sha256(canonical({ manifest: edited.manifest, contents: edited.contents }));
  const chk = await checkBackup(edited);
  assert.equal(chk.ok, false);
  assert.match(chk.errors.join(), /manifest does not match/);
});

test('format v1 backups from APEX 0.3–0.5 still restore; unknown sections are named, not dropped silently', async () => {
  const m = await meta(bytes, 'a.csv');
  const contents = { datasets: [{ meta: m, original: encodeOriginal(bytes), processed: null }], configs: [], reports: [report('r1', [m.id])] };
  const v1 = { format: 'apex-engineering-backup', formatVersion: 1, appVersion: '0.5.0', createdAt: '2026-11-19T00:00:00.000Z', scope: 'complete', contents, checksum: await sha256(canonical(contents)) };
  const chk = await checkBackup(v1);
  assert.equal(chk.ok, true, chk.errors.join(' '));
  assert.equal(planRestore(chk.backup!, { datasets: [], reports: [], configs: [] }).length, 2);
  const future = { ...contents, validationRuns: [{ id: 'x' }] };
  const withExtra = await checkBackup({ ...v1, contents: future, checksum: await sha256(canonical(future)) });
  assert.equal(withExtra.ok, true);
  assert.match(withExtra.warnings.join(), /Section “validationRuns” is not supported/);
});

test('a dataset damaged in browser storage is flagged when the backup is made, and refused on restore', async () => {
  const m = await meta(bytes, 'a.csv');
  const b = await makeBackup({ datasets: [{ meta: m, original: encodeOriginal(new Uint8Array([9, 9])), processed: null }], configs: [], reports: [] }, 'complete');
  assert.deepEqual(damagedInBackup(b).map(d => d.id), [m.id]);
  assert.match((await checkBackup(b)).errors.join(), /does not match its fingerprint/);
});

test('0.7: a backup written by APEX 0.6.0 itself still validates and restores (synthetic content)', async () => {
  // e2e/fixtures/apex-0.6.0-backup.json was produced by makeBackup at release-0.6.0 (d4c8501) from synthetic data.
  const { readFileSync } = await import('node:fs');
  const raw = JSON.parse(readFileSync(new URL('../../e2e/fixtures/apex-0.6.0-backup.json', import.meta.url), 'utf8'));
  assert.equal(raw.appVersion, '0.6.0');
  const chk = await checkBackup(raw);
  assert.equal(chk.ok, true, chk.errors.join(' '));
  const plan = planRestore(chk.backup!, { datasets: [], reports: [], configs: [] });
  assert.deepEqual(plan.map(p => p.status), ['new', 'new', 'new']);
  const res = applyPlan(chk.backup!, Object.fromEntries(plan.map(p => [p.key, defaultDecision(p)])), { reports: [], configs: [] }, () => 'x');
  assert.deepEqual([res.datasets.length, res.reports.map(r => r.id), res.configs.map(c => c.id)], [1, ['r060'], ['c060']]);
  assert.equal(await fingerprint(decodeOriginal(res.datasets[0].original!)), res.datasets[0].meta.id, 'original bytes intact');
});
