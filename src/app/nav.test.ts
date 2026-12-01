import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAV, moduleFor } from './nav.ts';
import { championshipOf, parse } from './router.ts';

test('WEC Timing has its own sidebar entry next to the championships', () => {
  const champs = NAV.find(s => s.section === 'Championships')!.items.map(i => i.path);
  assert.deepEqual(champs, ['/f1', '/wec', '/wec/timing']);
});

test('the sidebar marks the page the path belongs to; WEC and F1 stay separate', () => {
  assert.equal(moduleFor('/wec/timing')?.label, 'WEC Timing');
  assert.equal(moduleFor('/wec')?.label, 'WEC');
  assert.equal(moduleFor('/wec/race/1')?.label, 'WEC');
  assert.equal(moduleFor('/f1')?.label, 'Formula 1');
  assert.equal(moduleFor('/f1/session/11408')?.label, 'Formula 1');
  assert.equal(championshipOf(parse('/wec/timing?ds=x&car=7')), 'wec');
  assert.equal(championshipOf(parse('/f1/session/11408')), 'f1');
});
