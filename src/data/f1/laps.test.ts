import test from 'node:test';
import assert from 'node:assert/strict';
import { lapIssues } from './laps.ts';
import type { Lap, RaceControl } from './openf1.ts';

const T0 = Date.UTC(2026, 0, 1);
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const lap = (n: number, s: number, dur: number | null, out = false): Lap => ({
  driver_number: 1, lap_number: n, date_start: at(s), lap_duration: dur, is_pit_out_lap: out,
  duration_sector_1: null, duration_sector_2: null, duration_sector_3: null, i1_speed: null, i2_speed: null, st_speed: null,
});
const rc = (s: number, message: string, flag: string | null = null, scope: string | null = null): RaceControl =>
  ({ date: at(s), message, flag, scope, category: '', sector: null, lap_number: null, driver_number: null });

test('laps are flagged for lap 1, pit in/out, missing times and neutralisation', () => {
  const laps = [lap(1, 0, 95), lap(2, 95, 90), lap(3, 185, 110), lap(4, 295, 100, true), lap(5, 395, 90), lap(6, 485, 120), lap(7, 605, null)];
  const issues = lapIssues(laps, [rc(500, 'SAFETY CAR DEPLOYED'), rc(600, 'TRACK CLEAR', 'CLEAR', 'Track')]);
  assert.deepEqual(laps.map(l => issues.get(l)), ['lap 1', null, 'in-lap', 'out-lap', null, 'SC/VSC', 'no time']);
});
