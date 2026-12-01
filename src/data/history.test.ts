// Synthetic metadata only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupHistorical, sourceRef } from './history.ts';

test('historical datasets: identical content is never saved twice; changed source data becomes a named revision', () => {
  const ref = sourceRef({ entity: 'drivers', id: 'hamilton', circuit: 'interlagos', laps: true });
  assert.equal(ref, 'jolpica:drivers/hamilton/circuits/interlagos+laps');
  assert.equal(sourceRef({ entity: 'constructors', id: 'ferrari', seasons: [2023, 2024], laps: false }), 'jolpica:constructors/ferrari/seasons/2023,2024');
  const saved = [{ id: 'h1', category: 'historical' as const, sourceRef: ref, retrievedAt: '2026-11-01T00:00:00Z' }, { id: 'h2', category: 'historical' as const, sourceRef: ref, retrievedAt: '2026-11-10T00:00:00Z' }];
  assert.deepEqual(dedupHistorical(saved, ref, 'h1'), { status: 'identical', previous: saved[0] });
  assert.deepEqual(dedupHistorical(saved, ref, 'h3'), { status: 'revision', previous: saved[1] }, 'the latest earlier copy of the same reference');
  assert.deepEqual(dedupHistorical(saved, 'jolpica:other', 'h4'), { status: 'new', previous: null });
});
