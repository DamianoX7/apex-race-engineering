import test from 'node:test';
import assert from 'node:assert/strict';
import { createConfig, deleteConfig, diffConfigs, duplicateConfig, renameConfig, saveVersion } from './configs.ts';

const T = '2026-11-19T00:00:00.000Z', T2 = '2026-11-19T01:00:00.000Z';

test('create, save versions, duplicate, rename, delete, compare', () => {
  let [list, c] = createConfig([], { name: 'Quali RUS vs VER', type: 'telemetry', params: { season: '2026', s: '11408', d: '63', l: '18' } }, T);
  assert.equal(c.version, 1);
  assert.equal(c.championship, 'f1');
  assert.equal(c.history.length, 1);

  list = saveVersion(list, c.id, { ...c.params }, null, null, T2);
  assert.equal(list[0].version, 1, 'saving identical values does not create a version');

  list = saveVersion(list, c.id, { ...c.params, d2: '3', l2: '8' }, null, null, T2);
  assert.equal(list[0].version, 2);
  assert.equal(list[0].history.length, 2);
  assert.deepEqual(list[0].history[0].params, { season: '2026', s: '11408', d: '63', l: '18' }, 'earlier versions are kept unchanged');
  assert.equal(list[0].updatedAt, T2);
  assert.equal(list[0].createdAt, T);

  list = duplicateConfig(list, c.id, T2);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'Quali RUS vs VER (copy)');
  assert.equal(list[0].version, 1);
  assert.notEqual(list[0].id, c.id);

  list = renameConfig(list, c.id, 'Quali reference', T2);
  const renamed = list.find(x => x.id === c.id)!;
  assert.equal(renamed.name, 'Quali reference');
  assert.equal(renamed.version, 3);

  const diff = diffConfigs({ ...renamed, params: renamed.history[0].params }, renamed); // version 1 vs current
  assert.deepEqual(diff.filter(d => d.changed).map(d => d.key), ['d2', 'l2']);

  list = deleteConfig(list, list[0].id);
  assert.deepEqual(list.map(x => x.id), [c.id]);
});
