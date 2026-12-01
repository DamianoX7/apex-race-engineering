import test from 'node:test';
import assert from 'node:assert/strict';
import { validateF1CarData, validateF1Laps, validateWecTiming } from './validation.ts';

// Synthetic timing rows (Al Kamel layout, not real data).
const H = 'NUMBER;DRIVER_NUMBER;LAP_NUMBER;LAP_TIME;S1;S2;S3;ELAPSED;DRIVER_NAME;CLASS;TOP_SPEED';
const row = (car: string, lap: string, time: string, elapsed: string, driver = 'A. ONE', speed = '305') => `${car};1;${lap};${time};33.0;33.0;34.0;${elapsed};${driver};HYPERCAR;${speed}`;
const clean = [H, row('8', '1', '1:40.000', '1:40.000'), row('8', '2', '1:40.000', '3:20.000'), row('8', '3', '1:40.000', '5:00.000')].join('\n');

test('a clean file is VALID with detected columns and units', () => {
  const r = validateWecTiming(clean);
  assert.equal(r.status, 'VALID');
  assert.equal(r.totalRecords, 3);
  assert.equal(r.validRecords, 3);
  assert.equal(r.columns.find(c => c.name === 'LAP_TIME → time')?.unit, 'time (m:ss.sss or s)');
  assert.equal(r.columns.find(c => c.name === 'LAP_TIME → time')?.type, 'time');
});

test('missing columns make the file INVALID and block everything', () => {
  const r = validateWecTiming('X;Y\n8;1:40.000');
  assert.equal(r.status, 'INVALID');
  assert.match(r.issues[0].message, /NUMBER, LAP_NUMBER, LAP_TIME, DRIVER_NAME or DRIVER_NUMBER/);
  assert.deepEqual(r.blocks, [{ analysis: 'all', reason: 'required columns missing' }]);
});

test('missing values, duplicates, bad numbers and lap jumps are reported with line numbers', () => {
  const text = [H, row('8', '1', '1:40.000', '1:40.000'), row('8', '1', '1:40.000', '1:40.000'), row('8', '2', '', '3:20.000', ''), row('8', '5', '0:00.000', '5:00.000'), row('8', 'x', '1:40.000', '6:40.000'), row('8', '6', '1:40.000', '4:00.000')].join('\n');
  const r = validateWecTiming(text);
  assert.equal(r.status, 'VALID WITH WARNINGS');
  assert.equal(r.duplicateRecords, 1);
  const by = (check: string) => r.issues.filter(i => i.check === check);
  assert.deepEqual(by('Duplicate records')[0].records, [2, 3]);
  assert.ok(by('Missing values').some(i => i.records.includes(4)));
  assert.ok(by('Invalid numerical values').some(i => i.records.includes(5)));
  assert.ok(by('Unexpected data types').some(i => i.records.includes(6)));
  assert.ok(by('Inconsistent lap numbers').length > 0);
  assert.ok(by('Invalid timestamps').some(i => i.records.includes(7)), 'ELAPSED goes backwards on line 7');
  assert.deepEqual(r.excluded, [3, 5, 6]);
  assert.equal(r.validRecords, 3);
});

test('units: mph-looking speeds and millisecond lap times are flagged, not converted', () => {
  const mph = [H, row('8', '1', '1:40.000', '1:40.000', 'A', '170'), row('8', '2', '1:40.000', '3:20.000', 'A', '172')].join('\n');
  assert.ok(validateWecTiming(mph).issues.some(i => i.check === 'Incorrect units' && /mph/.test(i.message)));
  const msFile = [H, '8;1;1;100000;33;33;34;100;A;HYPERCAR;300', '8;1;2;100500;33;33;34;200;A;HYPERCAR;300'].join('\n');
  const r = validateWecTiming(msFile);
  assert.ok(r.issues.some(i => i.check === 'Incorrect units' && /milliseconds/.test(i.message)));
  assert.equal(r.status, 'INVALID'); // every lap time is rejected, so nothing valid remains
});

test('session reference: no overlap with the event is an error that blocks source comparison only', () => {
  const r = validateWecTiming(clean, { label: 'R1 6 Hours of Imola 2026', cars: ['7', '51'], classes: ['Hypercar', 'LMGT3'] });
  assert.ok(r.issues.some(i => i.check === 'Incorrect session reference' && i.severity === 'error'));
  assert.deepEqual(r.blocks.map(b => b.analysis), ['source-comparison']);
  assert.equal(r.status, 'VALID WITH WARNINGS');
  const ok = validateWecTiming(clean, { label: 'R1', cars: ['8'], classes: ['Hypercar'] });
  assert.equal(ok.status, 'VALID');
});

test('F1 laps and car data validation', () => {
  const lap = (n: number, lapNo: number, dur: number | null) => ({ driver_number: n, lap_number: lapNo, date_start: '2026-01-01T00:00:00.000000+00:00', lap_duration: dur, duration_sector_1: null, duration_sector_2: null, duration_sector_3: null, i1_speed: null, i2_speed: null, st_speed: null, is_pit_out_lap: false });
  const drivers = [{ driver_number: 1 }] as never[];
  const r = validateF1Laps([lap(1, 1, null), lap(1, 2, 90), lap(1, 2, 90), lap(1, 4, -1)], drivers, null);
  assert.equal(r.duplicateRecords, 1);
  assert.ok(r.issues.some(i => i.check === 'Invalid numerical values' && i.records.includes(3)));
  assert.ok(r.issues.some(i => i.check === 'Missing values' && i.severity === 'info'));
  const car = validateF1CarData([{ date: '2026-01-01T00:00:00.000Z', speed: 100, throttle: 50, brake: 0, rpm: 9000, n_gear: 4, drs: null }, { date: '2026-01-01T00:00:03.000Z', speed: 110, throttle: 60, brake: 0, rpm: 9100, n_gear: 4, drs: null }]);
  assert.ok(car.issues.some(i => /drs is not present/.test(i.message)));
  assert.ok(car.issues.some(i => /gaps over 2 s/.test(i.message)));
});

test('F1 session consistency: missing sessions and drivers, identity conflicts, other sessions, sequences, pits, stints', async () => {
  const { validateF1Session } = await import('./validation.ts');
  const d = (n: number, acr: string, team = 'Team') => ({ driver_number: n, name_acronym: acr, team_name: team, broadcast_name: '', full_name: '', team_colour: null, first_name: '', last_name: '', session_key: 9 });
  const lap = (n: number, k: number, startS: number, dur = 90, s = [30, 30, 30] as (number | null)[]) => ({ driver_number: n, lap_number: k, date_start: new Date(Date.UTC(2026, 10, 8, 17, 0, startS)).toISOString(), lap_duration: dur, duration_sector_1: s[0], duration_sector_2: s[1], duration_sector_3: s[2], i1_speed: 250, i2_speed: 260, st_speed: 300, is_pit_out_lap: false, session_key: 9 });
  const clean = {
    session: { session_key: 9, session_name: 'Race' }, meeting: ['Practice 1', 'Practice 2', 'Practice 3', 'Qualifying', 'Race'].map(session_name => ({ session_name })),
    drivers: [d(1, 'VER'), d(4, 'NOR')], laps: [lap(1, 1, 0), lap(1, 2, 90), lap(4, 1, 1), lap(4, 2, 91)],
    results: [{ position: 1, driver_number: 1, number_of_laps: 2, dnf: false, dns: false, dsq: false, duration: null, gap_to_leader: null }, { position: 2, driver_number: 4, number_of_laps: 2, dnf: false, dns: false, dsq: false, duration: null, gap_to_leader: null }],
    pits: [{ date: '', driver_number: 1, lap_number: 1, pit_duration: 22, lane_duration: 22, stop_duration: 2.4 }],
    stints: [{ driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 1, compound: 'SOFT', tyre_age_at_start: 0 }, { driver_number: 1, stint_number: 2, lap_start: 2, lap_end: 2, compound: 'HARD', tyre_age_at_start: 0 }],
  };
  const ok = validateF1Session(clean as never);
  assert.equal(ok.status, 'VALID', JSON.stringify(ok.issues));
  assert.deepEqual(ok.validator, { id: 'f1-session', version: '1.0.0' });
  const bad = validateF1Session({
    ...clean, meeting: clean.meeting.filter(s => s.session_name !== 'Practice 3'),
    drivers: [...clean.drivers, d(4, 'NOR', 'Other team'), d(16, 'LEC'), { ...d(44, 'VER') }],
    laps: [lap(1, 1, 0), lap(1, 2, 95), lap(4, 1, 1, 90, [30, -1, 30]), { ...lap(4, 2, 0), session_key: 8 }],
    pits: [...clean.pits, { date: '', driver_number: 1, lap_number: 1, pit_duration: 90, lane_duration: 90, stop_duration: 45 }, { date: '', driver_number: 1, lap_number: 9, pit_duration: 22, lane_duration: 22, stop_duration: 2 }],
    stints: [clean.stints[0], { ...clean.stints[1], lap_start: 1 }],
    results: [clean.results[0], { ...clean.results[1], position: 1, number_of_laps: 5 }],
  } as never);
  const checks = new Set(bad.issues.map(i => i.check));
  for (const c of ['Missing sessions', 'Session and event identity', 'Driver and constructor identity', 'Missing drivers', 'Invalid lap sequence', 'Timestamp discontinuities', 'Sector-time inconsistencies', 'Invalid pit-stop records', 'Stint ranges', 'Classification']) assert.ok(checks.has(c), c);
  assert.equal(bad.status, 'VALID WITH WARNINGS', 'consistency problems are reported, never silently corrected');
  assert.equal(validateF1Session({ ...clean, laps: [] } as never).status, 'INVALID');
});
