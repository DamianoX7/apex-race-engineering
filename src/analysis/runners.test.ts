// Synthetic test data only: two invented drivers with generated lap times, no car data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAnalysis, versionOf } from './runners.ts';
import type { SlotInputs } from './engineering.ts';

const lap = (d: number, n: number, t: number) => ({ driver_number: d, lap_number: n, lap_duration: t, date_start: new Date(Date.UTC(2026, 0, 1, 12, 0, n * 2)).toISOString(), duration_sector_1: t / 3, duration_sector_2: t / 3, duration_sector_3: t / 3, st_speed: 300 + n, is_pit_out_lap: false });
const slot = (d: number, team: string, base: number) => ({
  lap: lap(d, 5, base), samples: [], session: 1, sessionType: 'Race', year: 2026, circuit: 7, event: 'Synthetic GP', driver: { name_acronym: `D${d}`, team_name: team },
  laps: Array.from({ length: 12 }, (_, i) => lap(d, i + 1, base + (i % 3) * 0.2)), raceControl: [], stints: [], weather: [], run: null,
});
const inputs = { loc: [], corners: null, layoutYear: null, slots: [slot(1, 'A', 90), slot(2, 'A', 91)] } as unknown as SlotInputs;

test('reports keep the model version they were created with: index model 1.0.0 vs 2.0.0', () => {
  const v1 = runAnalysis('performance-index', inputs, { base: '0' }, null, [{ id: 'performance-index', version: '1.0.0' }]);
  const v2 = runAnalysis('performance-index', inputs, { base: '0' }, null);
  assert.equal(v1['Lap Consistency · D2 L5']?.unit, '% vs baseline');
  assert.equal(Object.keys(v1).some(k => k.endsWith(' status')), false, 'model 1.0.0 outputs are unchanged');
  assert.equal(v2['Lap Consistency · D2 L5']?.unit, 'ratio to baseline');
  assert.equal(typeof v2['Lap Consistency status']?.value, 'string');
  assert.equal(versionOf([{ id: 'performance-index', version: '1.0.0' }], 'performance-index'), '1.0.0');
  assert.equal(versionOf(undefined, 'performance-index'), '2.0.0');
});
