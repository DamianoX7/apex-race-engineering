import test from 'node:test';
import assert from 'node:assert/strict';
import { compareOutputs, RUNNERS, runAnalysis } from '../analysis/runners.ts';
import { snapshotApi } from './datasets.ts';
import { compareReports, reportCsv, reproduce } from './reproduce.ts';
import type { Report } from './reports.ts';

// Synthetic session (not real data): driver 1 laps 90.0 … with lap 1 untimed.
const lap = (n: number, d: number | null) => ({ driver_number: 1, lap_number: n, date_start: new Date(Date.UTC(2026, 0, 1, 0, 0, n * 90)).toISOString(), lap_duration: d, duration_sector_1: null, duration_sector_2: null, duration_sector_3: null, i1_speed: null, i2_speed: null, st_speed: null, is_pit_out_lap: false });
const inputs = { laps: [lap(1, null), lap(2, 90.1), lap(3, 90.3), lap(4, 90.2), lap(5, 90.4), lap(6, 90.25)], raceControl: [], drivers: [{ driver_number: 1, name_acronym: 'AAA' }] };
const params = { season: '2026', s: '1', d: '1', k: '3' };

const base = (over: Partial<Report>): Report => ({
  id: 'r1', type: 'session', title: 't', championship: 'f1', season: 2026, event: 'e', circuit: 'c', session: 'Race', createdAt: '', updatedAt: '',
  sources: [], link: '', params: {}, findings: [], tables: [], charts: [], notes: '', schema: 2, appVersion: '0.2.0', ...over,
});

test('re-running identical inputs gives identical outputs (deterministic)', async () => {
  const meta = await snapshotApi({ name: 'test laps', championship: 'f1', source: 'test', season: 2026, event: 'e', session: 'Race', fields: ['laps'], records: 6, payload: inputs });
  const outputs = runAnalysis('laps', inputs, params, null);
  assert.equal(outputs['AAA clean laps'].value, 5);
  const r = base({ analysis: 'laps', config: { id: null, version: null, params, extra: null }, outputs, methods: [...RUNNERS.laps.methods],
    datasets: [{ id: meta.id, label: meta.name, source: 'test', kind: 'api-snapshot', retrievedAt: meta.retrievedAt, storage: meta.storage }] });
  const res = await reproduce(r);
  assert.equal(res.status, 'identical', res.message);
  assert.ok(res.diffs.every(d => d.same));
});

test('changed data produces identifiable differences', () => {
  const before = runAnalysis('laps', inputs, params, null);
  const changed = { ...inputs, laps: inputs.laps.map(l => (l.lap_number === 3 ? { ...l, lap_duration: 89.0 } : l)) };
  const diffs = compareOutputs(before, runAnalysis('laps', changed, params, null)).filter(d => !d.same);
  const best = diffs.find(d => d.key === 'AAA best lap')!;
  assert.equal(best.abs, -1.1);
  assert.ok(best.pct !== null && Math.abs(best.pct + 1.2209) < 1e-3);
  assert.equal(diffs.find(d => d.key === 'AAA trend')?.pct ?? null, null, 'no percentage for a signed slope');
});

test('missing original dataset, legacy reports and changed methods are reported, never substituted', async () => {
  const outputs = runAnalysis('laps', inputs, params, null);
  const missing = await reproduce(base({ analysis: 'laps', config: { id: null, version: null, params, extra: null }, outputs, methods: [...RUNNERS.laps.methods],
    datasets: [{ id: 'f'.repeat(64), label: 'gone', source: 'test', kind: 'api-snapshot', retrievedAt: '', storage: 'memory' }] }));
  assert.equal(missing.status, 'unavailable');
  assert.match(missing.message, /not stored in this browser.*No other dataset is substituted/);
  const legacy = await reproduce(base({ schema: undefined }));
  assert.match(legacy.message, /before reproducibility metadata/);
  const extra = { params: { laps: 10, basePace: 90, pitLoss: 20, fuelGain: 0, compounds: { SOFT: { offset: 0, deg: 0.1 }, HARD: { offset: 0.5, deg: 0 } } }, scenarios: [{ name: 'A', stints: [{ compound: 'SOFT', laps: 5 }, { compound: 'HARD', laps: 5 }] }] };
  const sim = base({ analysis: 'strategy-f1', config: { id: null, version: null, params: {}, extra }, outputs: runAnalysis('strategy-f1', null, {}, extra), methods: [{ id: 'f1-strategy', version: '1.0.0' }], datasets: [] });
  assert.equal((await reproduce(sim)).status, 'identical');
  const old = await reproduce({ ...sim, methods: [{ id: 'f1-strategy', version: '0.9.0' }], outputs: { ...sim.outputs!, 'A stops': { value: 2, unit: 'stops', kind: 'simulated', ratio: true } } });
  assert.equal(old.status, 'different');
  assert.match(old.message, /methods changed: f1-strategy 0\.9\.0 → 2\.1\.0/);
});

test('report comparison attributes differences to configuration and data', () => {
  const a = base({ analysis: 'laps', config: { id: null, version: null, params, extra: null }, outputs: runAnalysis('laps', inputs, params, null), datasets: [{ id: 'a'.repeat(64), label: 'x', source: 's', kind: 'api-snapshot', retrievedAt: '', storage: 'memory' }] });
  const b = { ...a, id: 'r2', config: { ...a.config!, params: { ...params, k: '2' } }, datasets: [{ ...a.datasets![0], id: 'b'.repeat(64) }] };
  const c = compareReports(a, b);
  assert.deepEqual(c.params, [{ key: 'k', a: '3', b: '2' }]);
  assert.equal(c.datasets.changed, true);
  assert.ok(c.causes.some(x => /Different datasets/.test(x)) && c.causes.some(x => /Different configuration/.test(x)));
  assert.match(reportCsv(a), /"output","AAA best lap","90.1","s","measured"/);
});

test('a report using OpenWEC shows and exports its attribution once, even if it was saved without it; other reports are unchanged', async () => {
  const { reportSources } = await import('./reports.ts');
  const { OPENWEC_ATTRIBUTION } = await import('./wec/openwecInfo.ts');
  const stints = 'OpenWEC (api.openwec.com), openwec:wec/2025/104/900 (openwec-adapter@1.1.0)', strategy = 'Imported timing OpenWEC · WEC 2025 TEST · Race';
  for (const s of [stints, strategy]) assert.deepEqual(reportSources({ sources: [s] }), [s, OPENWEC_ATTRIBUTION]);
  assert.deepEqual(reportSources({ sources: [stints, OPENWEC_ATTRIBUTION] }), [stints, OPENWEC_ATTRIBUTION]);
  assert.deepEqual(reportSources({ sources: ['OpenF1 laps'] }), ['OpenF1 laps']);
  assert.ok(reportCsv(base({ sources: [stints] })).includes(`"Sources","${stints}; ${OPENWEC_ATTRIBUTION}"`));
});

test('imported files reproduce from their original bytes with the stored encoding and mapping', async () => {
  const { importWecFile } = await import('./datasets.ts');
  const text = ['CAR_ID;LAPNO;T_LAP;PILOT;CATEGORY', '8;1;1:40.000;Sébastien BUEMI;HYPERCAR', '8;2;1:39.000;Sébastien BUEMI;HYPERCAR'].join('\n');
  const bytes = new Uint8Array([...text].map(c => c.charCodeAt(0))); // Windows-1252 bytes
  const settings = { encoding: 'windows-1252', delimiter: ';' as const, mapping: { car: 'CAR_ID', lap: 'LAPNO', time: 'T_LAP', driver: 'PILOT', cls: 'CATEGORY' } };
  const meta = await importWecFile(bytes, 'mapped.csv', null, null, settings);
  assert.equal(meta.validation?.status, 'VALID');
  const { parseTiming } = await import('./wec/timing.ts');
  const laps = parseTiming(new TextDecoder('windows-1252').decode(bytes), 'mapped.csv', new Set(), settings).laps;
  const outputs = runAnalysis('stints', { laps }, { car: '8' }, null);
  const r = base({ analysis: 'stints', config: { id: null, version: null, params: { car: '8' }, extra: null }, outputs, methods: [...RUNNERS.stints.methods],
    datasets: [{ id: meta.id, label: meta.name, source: meta.source, kind: 'imported-file', retrievedAt: meta.retrievedAt, storage: meta.storage, importSettings: settings }] });
  const res = await reproduce(r);
  assert.equal(res.status, 'identical', res.message);
  assert.equal(outputs['Sébastien BUEMI driving time'].value, 199);
});
