// Synthetic test data only: invented race-control messages and timing laps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countDeployments, frequency, wecObserved, wilson, type RaceRecord } from './eventFrequency.ts';
import type { TimingLap } from '../data/wec/timing.ts';

test('deployments are counted from race-control messages; endings and in-lap messages are not deployments', () => {
  const m = countDeployments([
    { session_key: 1, message: 'SAFETY CAR DEPLOYED' }, { session_key: 1, message: 'SAFETY CAR IN THIS LAP' }, { session_key: 1, message: 'VIRTUAL SAFETY CAR DEPLOYED' },
    { session_key: 1, message: 'VIRTUAL SAFETY CAR ENDING' }, { session_key: 2, message: 'VSC DEPLOYED' }, { session_key: 2, message: 'VSC ENDING' },
  ]);
  assert.deepEqual(m.get(1), { sc: 1, vsc: 1 });
  assert.deepEqual(m.get(2), { sc: 0, vsc: 1 });
});

test('frequency: counts only below 5 races, share from 5, Wilson interval from 10', () => {
  const race = (i: number, sc: number): RaceRecord => ({ session: i, circuit: 1, circuitName: 'X', year: 2024, date: `2024-0${(i % 9) + 1}-01`, name: 'Race', sc, vsc: 0, rain: false });
  const three = frequency([race(1, 1), race(2, 0), race(3, 2)]);
  assert.equal(three.status, 'counts only');
  assert.equal(three.withSc, 2);
  assert.equal(three.pSc, null);
  const six = frequency([1, 0, 1, 0, 0, 1].map((s, i) => race(i, s)));
  assert.equal(six.pSc, 0.5);
  assert.equal(six.ciSc, null);
  const twelve = frequency(Array.from({ length: 12 }, (_, i) => race(i, i % 3 === 0 ? 1 : 0)));
  assert.equal(twelve.withSc, 4);
  assert.ok(twelve.ciSc![0] < 4 / 12 && twelve.ciSc![1] > 4 / 12);
  assert.equal(frequency([]).status, 'insufficient');
  const [lo, hi] = wilson(5, 10);
  assert.ok(Math.abs(lo - 0.2366) < 1e-3 && Math.abs(hi - 0.7634) < 1e-3);
});

test('WEC: neutralisation periods from finish-line flags of the car with most laps', () => {
  const l = (car: string, lap: number, flag: string | null) => ({ car, lap, flag }) as TimingLap;
  const laps = [l('7', 1, 'GF'), l('7', 2, 'FCY'), l('7', 3, 'FCY'), l('7', 4, 'GF'), l('7', 5, 'SC'), l('7', 6, 'GF'), l('50', 1, 'FCY')];
  assert.deepEqual(wecObserved(laps), { hasFlags: true, laps: 6, fcy: 1, sc: 1 });
  assert.equal(wecObserved([l('7', 1, null)]).hasFlags, false);
});
