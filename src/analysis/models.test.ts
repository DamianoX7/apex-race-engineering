import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { MODELS, VALIDATION, VALIDATION_CRITERIA } from './models.ts';
import { appendRecords, appendRun, changesSince, type PublicRecord, type RealRecord, type ValidationRun } from '../data/validationRuns.ts';

// Complete records are private (not in the public export); the public index carries each record's result and rule.
const PRIVATE = new URL('../../private/data/real-validation.json', import.meta.url);
const fullRecords = existsSync(PRIVATE) ? JSON.parse(readFileSync(PRIVATE, 'utf8')) as RealRecord[] : undefined;
import { runAnalysis } from './runners.ts';

test('every model documents version, assumptions, limitations and requirements', () => {
  for (const m of MODELS) {
    assert.match(m.version, /^\d+\.\d+\.\d+$/, m.id);
    for (const k of ['assumptions', 'limitations', 'unsupported', 'dataRequirements', 'inputs'] as const) assert.ok(m[k].length > 0, `${m.id}.${k}`);
    assert.doesNotMatch(m.uncertainty, /\d+\s*%/, `${m.id} must not claim a confidence percentage`);
  }
  for (const m of MODELS.filter(x => x.kind === 'simulation')) {
    assert.ok(m.variables?.some(v => v.status === 'not modelled'), `${m.id} lists unsupported variables`);
  }
  const wec = MODELS.find(m => m.id === 'wec-strategy')!;
  for (const name of ['Minimum / maximum driving time', 'Safety Car / Full Course Yellow', 'Traffic and multiclass interactions', 'Class-specific regulations']) assert.ok(wec.variables!.some(v => v.name === name), name);
});

test('simulation outputs are labelled simulated, never measured', () => {
  const f1 = runAnalysis('strategy-f1', null, {}, { params: { laps: 10, basePace: 90, pitLoss: 20, fuelGain: 0, compounds: { SOFT: { offset: 0, deg: 0.1 }, HARD: { offset: 0.5, deg: 0 } } }, scenarios: [{ name: 'A', stints: [{ compound: 'SOFT', laps: 5 }, { compound: 'HARD', laps: 5 }] }] });
  const wec = runAnalysis('strategy-wec', null, {}, { params: { durationH: 1, pitTime: 60, driverChange: 10, tyreChange: 15, maxStintLaps: 30, minDriveH: null, maxDriveH: null }, drivers: [{ name: 'A', lapTime: 100 }], scenarios: [{ name: 'A', rotation: '1', stintLaps: 20, tyreEvery: 2 }] });
  for (const o of [...Object.values(f1), ...Object.values(wec)]) assert.equal(o.kind, 'simulated');
  assert.equal(f1['A estimated race time'].value, 923.5);
});

test('every model has an explicit validation status with criteria, a reason and existing test files; none is VERIFIED on tests alone', () => {
  for (const m of MODELS) {
    const v = VALIDATION[m.id];
    assert.ok(v, `${m.id} has a validation entry`);
    assert.ok(v.status in VALIDATION_CRITERIA, `${m.id}: ${v.status}`);
    assert.ok(v.reason.length > 40 && v.reference.length > 0, `${m.id} explains its status`);
    assert.ok(v.tests.length > 0, `${m.id} names its tests`);
    for (const f of v.tests) assert.ok(existsSync(new URL(`../../${f}`, import.meta.url)), `${m.id}: ${f} exists`);
    if (v.status === 'VERIFIED' || v.status === 'VALIDATED WITH LIMITATIONS') assert.ok(v.realData.length > 0, `${m.id} needs real-data evidence for ${v.status}`);
  }
});

test('validation history is append-only and reports changes between runs', () => {
  const run = (id: string, date: string, version: string, failed: string[] = []): ValidationRun => ({ id, date, commit: 'abc', appVersion: '0.6.0', kind: 'implementation-tests', command: 'node --test', environment: 'Node', dataset: 'synthetic',
    totals: { passed: 1, failed: failed.length, skipped: 0 }, models: { m: { version, files: ['a.test.ts'], passed: 2, failed: failed.length, skipped: 0, failedChecks: failed } } });
  const one = appendRun([], run('r1', '2026-11-19T10:00:00Z', '1.0.0'));
  assert.throws(() => appendRun(one, run('r1', '2026-11-19T11:00:00Z', '1.0.0')), /never replaced/);
  assert.throws(() => appendRun(one, run('r0', '2026-11-18T11:00:00Z', '1.0.0')), /older/);
  const two = appendRun(one, run('r2', '2026-11-19T12:00:00Z', '1.1.0', ['a.test.ts: x']));
  assert.deepEqual(changesSince(two, 'm'), ['Model version 1.0.0 → 1.1.0.', 'Tests 2 → 3.', 'Newly failing: a.test.ts: x']);
  assert.deepEqual(changesSince(one, 'm'), ['First recorded run.']);
  // The committed history: unique ids, in order, every run lists model versions.
  const recorded = JSON.parse(readFileSync(new URL('../data/validation-runs.json', import.meta.url), 'utf8')) as ValidationRun[];
  assert.equal(new Set(recorded.map(r => r.id)).size, recorded.length);
  recorded.forEach((r, i) => { if (i) assert.ok(r.date >= recorded[i - 1].date); for (const x of Object.values(r.models)) assert.match(x.version, /^\d+\.\d+\.\d+$/); });
});

test('statuses that claim a real-data result point to a recorded comparison with that result', () => {
  const records = JSON.parse(readFileSync(new URL('../data/real-validation-public.json', import.meta.url), 'utf8')) as PublicRecord[];
  for (const m of MODELS) {
    const v = VALIDATION[m.id], own = records.filter(r => r.model === m.id);
    const claims = [v.status, ...(v.components ?? []).map(c => c.status)];
    if (claims.some(s => s === 'VERIFIED' || s === 'VALIDATED WITH LIMITATIONS')) assert.ok(own.some(r => r.result === 'PASSED'), `${m.id}: a passing record is required`);
    if (claims.includes('VALIDATION FAILED')) assert.ok(own.some(r => r.result === 'FAILED'), `${m.id}: a failing record is required`);
    for (const k of ['intendedUse', 'calibration', 'validationData', 'methodology'] as const) assert.ok(v[k].length > 3, `${m.id}.${k}`);
    assert.ok(v.outputs.length > 0, `${m.id}.outputs`);
  }
  for (const r of records) {
    assert.ok(MODELS.some(m => m.id === r.model), r.id);
    for (const k of ['question', 'reference', 'rule', 'justification', 'command'] as const) assert.ok(r[k].length > 5, `${r.id}.${k}`);
  }
  for (const r of fullRecords ?? []) { assert.ok(r.scope.length > 5, `${r.id}.scope`); assert.match(r.dataset.sha256, /^[0-9a-f]{64}$/); }
  assert.equal(new Set(records.map(r => r.id)).size, records.length);
  if (fullRecords) assert.throws(() => appendRecords(fullRecords, [fullRecords[0]]), /never replaced/);
});

test('0.8: the failures the app mentions are failed records', async () => {
  const { MEASURED_UNCERTAINTY: U } = await import('./models.ts');
  const records = JSON.parse(readFileSync(new URL('../data/real-validation-public.json', import.meta.url), 'utf8')) as PublicRecord[];
  for (const id of [U.alignmentRecord, U.brakingRecord]) assert.equal(records.find(r => r.id === id)?.result, 'FAILED', id);
});

test('0.8: the tyre prediction range matches the record it cites', { skip: !fullRecords && 'record metrics are not in the public export' }, async () => {
  const { MEASURED_UNCERTAINTY: U } = await import('./models.ts');
  assert.equal(U.tyreSupportedAhead, (fullRecords!.find(r => r.id === U.tyreRecord)!.metrics as Record<string, unknown>).supportedLaps);
});
