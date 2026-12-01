// Synthetic pit records only (values chosen by hand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pitAnalysis } from './pitStops.ts';

const d = (n: number, team: string) => ({ driver_number: n, name_acronym: `D${n}`, team_name: team, broadcast_name: '', full_name: '', team_colour: null, first_name: '', last_name: '' });
const p = (n: number, at: number, lap: number, lane: number | null, stop?: number | null) => ({ date: `2026-11-08T17:${String(at).padStart(2, '0')}:00Z`, driver_number: n, lap_number: lap, pit_duration: lane, lane_duration: lane, stop_duration: stop });

test('stops are numbered per driver; stationary time is used only where published; outliers are shown but not counted', () => {
  const r = pitAnalysis([p(1, 10, 20, 22.1, 2.4), p(2, 11, 21, 22.9, 3.0), p(1, 30, 40, 21.9, 2.2), p(2, 31, 41, 23.5, null), p(1, 50, 52, 95, 2.3), p(3, 12, 22, 24.0, 2.8)],
    [d(1, 'A'), d(2, 'A'), d(3, 'B')]);
  assert.deepEqual(r.rows.filter(x => x.driver === 1).map(x => x.stop), [1, 2, 3]);
  assert.equal(r.rows.find(x => x.driver === 2 && x.stop === 2)!.stationary, null, 'no stationary time published: stays null, never estimated');
  assert.match(r.rows.find(x => x.lane === 95)!.flag!, /outside/);
  const a = r.teams.find(t => t.team === 'A')!;
  assert.deepEqual([a.stops, a.usedN, a.stationaryN], [5, 4, 3]);
  assert.ok(Math.abs(a.laneMedian! - 22.5) < 1e-9, 'median of 21.9, 22.1, 22.9, 23.5 (the 95 s stop is excluded)');
  assert.equal(a.stationaryMedian, 2.4);
  assert.ok(a.laneSd !== null && a.stationarySd !== null);
  const b = r.teams.find(t => t.team === 'B')!;
  assert.equal(b.laneSd, null, 'no spread from fewer than 3 stops');
  assert.deepEqual(r.coverage, { stops: 6, lane: 6, stationary: 5, flagged: 1 });
});
