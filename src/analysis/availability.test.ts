import test from 'node:test';
import assert from 'node:assert/strict';
import { availability, probeStatus } from './availability.ts';

const p = (source: string, records: number, ok = true, error?: string) => ({ source, records, ok, error, retrievedAt: '' });

test('availability states', () => {
  assert.equal(availability('f1-laps', 'Sprint', null, null).status, 'NOT AVAILABLE');
  assert.match(availability('f1-pits', 'Practice', null, null).reasons[0], /Supported: Race/);
  assert.equal(availability('f1-laps', 'Race', p('OpenF1', 70), p('Jolpica', 0, false, 'HTTP 503')).status, 'REQUEST FAILED');
  assert.match(availability('f1-laps', 'Race', p('OpenF1', 70), p('Jolpica', 0, false, 'HTTP 503')).reasons[0], /not missing data/);
  assert.equal(availability('f1-pits', 'Race', p('OpenF1', 40), p('Jolpica', 0)).status, 'NOT AVAILABLE');
  assert.equal(availability('f1-laps', 'Race', p('OpenF1', 50), p('Jolpica', 71)).status, 'PARTIALLY AVAILABLE');
  assert.equal(availability('f1-classification', 'Qualifying', p('OpenF1', 22), p('Jolpica', 22)).status, 'AVAILABLE');
  assert.deepEqual([probeStatus(null), probeStatus(p('x', 0)), probeStatus(p('x', 3)), probeStatus(p('x', 0, false))], ['NOT AVAILABLE', 'NOT AVAILABLE', 'AVAILABLE', 'REQUEST FAILED']);
});
