import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSources, compatibility, toSeconds, type Field } from './compare.ts';

const fields: Field[] = [{ key: 'pos', label: 'Position', kind: 'ordinal' }, { key: 'laps', label: 'Laps', kind: 'number', ratio: true }, { key: 'time', label: 'Lap time', kind: 'number', unit: 's', ratio: true, tolerance: 0.0005 }];
const rec = (key: string, pos: number | null, laps: number | null, time: number | null) => ({ key, label: `#${key}`, values: { pos, laps, time } });

test('matching, differing and missing records with differences', () => {
  const a = [rec('1', 1, 71, 72.689), rec('3', 2, 71, 73.1), rec('18', null, 30, null)];
  const b = [rec('1', 1, 71, 72.6894), rec('3', 3, 70, 73.5), rec('98', 20, 10, 80)];
  const r = compareSources(a, b, fields);
  assert.deepEqual(r.summary, { MATCH: 1, DIFFERENCE: 1, MISSING: 2 });
  const row3 = r.rows.find(x => x.key === '3')!;
  assert.equal(row3.cells.find(c => c.field === 'laps')!.abs, -1);
  assert.equal(row3.cells.find(c => c.field === 'laps')!.pct, -1.4085);
  assert.equal(row3.cells.find(c => c.field === 'pos')!.pct, null, 'no percentage for positions');
  assert.deepEqual(r.onlyA.map(x => x.key), ['18']);
  assert.deepEqual(r.onlyB.map(x => x.key), ['98']);
});

test('unit normalisation and incompatible sessions', () => {
  assert.ok(Math.abs(toSeconds('1:12.689')! - 72.689) < 1e-9);
  assert.equal(toSeconds('+1 LAP'), null);
  const base = { championship: 'f1', event: 'São Paulo Grand Prix 2026', session: 'Race', fields: ['pos', 'laps'] };
  assert.equal(compatibility(base, { ...base }, fields).ok, true);
  const bad = compatibility(base, { ...base, session: 'Qualifying' }, fields);
  assert.equal(bad.ok, false);
  assert.match(bad.reasons[0], /Different sessions/);
  assert.equal(compatibility(base, { ...base, championship: 'wec' }, fields).ok, false);
});
