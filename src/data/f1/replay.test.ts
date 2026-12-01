import test from 'node:test';
import assert from 'node:assert/strict';
import { idx, buildRace, stateAt, trackStatus, neutralisedPeriods } from './replay.ts';
import type { Feeds } from './replay.ts';

const T0 = Date.UTC(2026, 0, 1);
// OpenF1-style timestamp (microseconds, +00:00) at `s` seconds after T0.
const at = (s: number) => new Date(T0 + s * 1000).toISOString().replace('Z', '000+00:00');
const lap = (driver_number: number, lap_number: number, s: number, lap_duration: number | null) => ({
  driver_number, lap_number, date_start: at(s), lap_duration, duration_sector_1: null, duration_sector_2: null, duration_sector_3: null,
  i1_speed: null, i2_speed: null, st_speed: null, is_pit_out_lap: false,
});
const drv = (n: number) => ({ driver_number: n, name_acronym: 'ABC'[n - 1], broadcast_name: '', full_name: '', team_name: null, team_colour: null, first_name: '', last_name: '' });

test('idx finds the last item at or before t', () => {
  const list = [{ t: 10 }, { t: 20 }, { t: 30 }];
  assert.equal(idx(list, 5), -1);
  assert.equal(idx(list, 20), 1);
  assert.equal(idx(list, 25), 1);
  assert.equal(idx(list, 99), 2);
});

// A wins, B pits after lap 1 (in the lane from 90 s to 110 s), C stops on lap 1.
const feeds: Feeds = {
  drivers: [1, 2, 3].map(drv),
  laps: [lap(1, 1, 0, 100), lap(1, 2, 100, 100), lap(1, 3, 200, 100), lap(2, 1, 0, 102), lap(2, 2, 102, 103), lap(2, 3, 205, 99), lap(3, 1, 0, null)],
  position: [1, 2, 3].map(n => ({ driver_number: n, date: at(-60), position: n })),
  intervals: [{ driver_number: 2, date: at(50), gap_to_leader: 2.5, interval: 2.5 }],
  stints: [
    { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 3, compound: 'SOFT', tyre_age_at_start: 2 },
    { driver_number: 2, stint_number: 1, lap_start: 1, lap_end: 1, compound: 'MEDIUM', tyre_age_at_start: 0 },
    { driver_number: 2, stint_number: 2, lap_start: 2, lap_end: 3, compound: 'HARD', tyre_age_at_start: 0 },
  ],
  pit: [{ driver_number: 2, date: at(110), lap_number: 1, pit_duration: 20 }],
  race_control: [{ date: at(0), message: 'SESSION STARTED', category: 'SessionStatus', flag: null, scope: null, sector: null, lap_number: 1, driver_number: null }],
  weather: [{ date: at(-60), air_temperature: 20, track_temperature: 30, humidity: 50, pressure: 1000, rainfall: 0, wind_speed: 1, wind_direction: 0 }],
};
const race = buildRace(feeds);
const row = (s: ReturnType<typeof stateAt>, n: number) => s.rows.find(r => r.d.driver_number === n)!;

test('race window comes from the laps', () => {
  assert.equal(race.totalLaps, 3);
  assert.equal(race.lightsOut, T0);
  assert.equal(race.finish, T0 + 300e3);
});

test('grid, pit lane, retirement and the stop', () => {
  const grid = stateAt(race, T0 - 5e3);
  assert.equal(grid.lap, 0);
  assert.deepEqual(grid.rows.map(r => r.d.driver_number), [1, 2, 3]);
  const inLane = stateAt(race, T0 + 95e3);
  assert.equal(row(inLane, 2).inPit, true);
  assert.equal(row(inLane, 2).tyre, 'MEDIUM');
  assert.equal(row(inLane, 3).out, true);
  assert.equal(inLane.rows.at(-1)!.d.driver_number, 3);
  const after = stateAt(race, T0 + 150e3);
  assert.equal(after.lap, 2);
  assert.equal(row(after, 2).stops, 1);
  assert.equal(row(after, 2).tyre, 'HARD');
  assert.equal(row(after, 1).age, 3);
  assert.equal(row(after, 1).last, 100);
});

test('track status and neutralised periods follow race control', () => {
  const msgs = [
    [10, 'YELLOW', 'Sector', 'YELLOW IN TRACK SECTOR 4'], [20, 'CLEAR', 'Sector', 'CLEAR IN TRACK SECTOR 4'],
    [30, null, null, 'SAFETY CAR DEPLOYED'], [40, null, null, 'SAFETY CAR IN THIS LAP'], [50, 'CLEAR', 'Track', 'TRACK CLEAR'],
    [60, null, null, 'VIRTUAL SAFETY CAR DEPLOYED'], [70, null, null, 'VIRTUAL SAFETY CAR ENDING'], [80, 'CLEAR', 'Track', 'TRACK CLEAR'],
    [90, 'RED', 'Track', 'RED FLAG'], [99, 'CHEQUERED', 'Track', 'CHEQUERED FLAG'],
  ] as const;
  const rc = msgs.map(([t, flag, scope, message]) => ({ t, flag, scope, message, sector: 4 }));
  const expect: Record<number, string> = { 5: 'GREEN', 15: 'YELLOW', 25: 'GREEN', 35: 'SC', 45: 'SC IN THIS LAP', 55: 'GREEN', 65: 'VSC', 75: 'VSC ENDING', 85: 'GREEN', 95: 'RED FLAG', 100: 'CHEQUERED' };
  for (const [t, status] of Object.entries(expect)) assert.equal(trackStatus(rc, +t), status, `t=${t}`);
  const periods = neutralisedPeriods(msgs.map(([t, flag, scope, message]) => ({ date: at(t), flag, scope, message, sector: 4, category: '', lap_number: null, driver_number: null })));
  assert.deepEqual(periods.map(([a, b]) => [(a - T0) / 1000, (b - T0) / 1000]), [[30, 50], [60, 80], [90, Infinity]]);
});
