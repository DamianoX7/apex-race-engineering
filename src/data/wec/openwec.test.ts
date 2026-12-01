// OpenWEC adapter and WEC race analysis on SYNTHETIC responses shaped like OpenWEC's documented schema: the tests never
// call OpenWEC, and no OpenWEC response is kept in the repository (docs/OPENWEC-PROVIDER.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, MIN_PIT_TIME_S, normaliseCarLaps, statusOf, toTimingFile, validateOpenWec, type OWLap, type OWResult } from './openwec.ts';
import { driverTotals } from './timing.ts';
import { cautionImpact, pitLosses, stintDistribution, stints } from './timing.ts';

const lap = (car: string, n: number, t: number | null, o: Partial<OWLap> = {}): OWLap => ({ car_number: car, driver_name: n <= 5 ? 'A. ONE' : 'B. TWO', lap_number: n, lap_time_s: t, s1_s: t && t / 3, s2_s: t && t / 3, s3_s: t && t / 3, kph: 200, top_speed_kph: 300, lap_improvement: false, crossing_finish_in_pit: false, flag_at_fl: 'GF', pit_time_s: null, elapsed_raw: null, hour_raw: null, ...o });
// Car 7: 10 laps of 100 s, a stop on lap 5 (in-lap 110, out-lap 150 with OpenWEC's pit_time_s of 1.0), a caution on laps 8–9.
const car7 = Array.from({ length: 10 }, (_, i) => i + 1).map(n => lap('7', n, n === 5 ? 110 : n === 6 ? 150 : n >= 8 && n <= 9 ? 130 : 100, n === 5 ? { crossing_finish_in_pit: true } : n === 6 ? { pit_time_s: 1.0 } : n >= 8 && n <= 9 ? { flag_at_fl: 'Other' } : {}));
const result = (car: string, o: Partial<OWResult> = {}): OWResult => ({ position: 1, car_number: car, car_class: 'HYPERCAR', vehicle: 'Maker X', team: 'Team Seven', status: 'Classified', laps_completed: 10, total_time_s: 1120, gap_to_first_s: null, fl_lap_number: 1, fl_time_s: 100, fl_kph: 200, drivers: [], ...o });

test('OpenWEC laps become APEX WEC laps: values copied, class and team from the classification, implausible pit times dropped', () => {
  const f = toTimingFile('OpenWEC · test', [result('7')], { 7: car7 });
  assert.equal(f.laps.length, 10);
  assert.deepEqual([f.cars, f.classes], [['7'], ['HYPERCAR']]);
  const l6 = f.laps[5];
  assert.deepEqual([l6.time, l6.pitTime, l6.team, l6.manufacturer], [150, null, 'Team Seven', 'Maker X'], `pit_time_s below ${MIN_PIT_TIME_S} s is not kept`);
  assert.equal(f.laps[4].pitIn, true);
  assert.equal(f.laps[7].flag, 'Other');
});

test('data-quality report: clean session VALID; lap count, total time, duplicates, missing cars and pit times flagged', () => {
  const clean = validateOpenWec([result('7', { total_time_s: 1120 })], { 7: car7.map(l => ({ ...l, pit_time_s: null })) });
  assert.equal(clean.status, 'VALID', JSON.stringify(clean.issues));
  assert.deepEqual(clean.validator, { id: 'openwec-session', version: '1.1.0' });
  const bad = validateOpenWec([result('7', { laps_completed: 11, total_time_s: 999 }), result('8')], { 7: [...car7, car7[2]] }, ['8']);
  const checks = bad.issues.map(i => i.check);
  for (const c of ['Classification consistency', 'Duplicate records', 'Missing cars', 'Invalid pit-stop records']) assert.ok(checks.includes(c), c);
  assert.equal(bad.status, 'VALID WITH WARNINGS');
  assert.equal(validateOpenWec([result('7')], { 7: [] }).status, 'INVALID', 'no laps at all');
});

test('availability: key, rate-limit, missing-data and outage answers are told apart; cancellation is not a status', () => {
  const err = (status: number) => Object.assign(new Error('x'), { status });
  assert.deepEqual([401, 403, 429, 404, 503].map(s => statusOf(err(s))), ['API KEY REQUIRED', 'API KEY REQUIRED', 'RATE LIMITED', 'DATA NOT AVAILABLE', 'TEMPORARILY UNAVAILABLE']);
  assert.equal(statusOf(new TypeError('Failed to fetch')), 'TEMPORARILY UNAVAILABLE');
  assert.equal(statusOf(new DOMException('x', 'AbortError')), null);
  assert.deepEqual(FEATURES.filter(f => f.key).map(f => f.id), ['laps', 'allLaps', 'stints', 'pits', 'pitWindow', 'pace', 'cautions'], 'OpenWEC keeps these for the key holder’s own analysis');
});

test('WEC race analysis: estimated pit loss, stint spread and caution impact on known laps', () => {
  const f = toTimingFile('t', [result('7')], { 7: car7 });
  const [p] = pitLosses(f.laps);
  assert.deepEqual([p.lap, p.inLap, p.outLap, p.reference, p.loss, p.driverChange, p.underCaution], [5, 110, 150, 100, 60, true, false], 'loss = 110 + 150 − 2 × 100');
  const st = stints(f.laps);
  assert.equal(st.length, 2);
  const spread = stintDistribution(st);
  assert.deepEqual([spread[0].laps, spread[0].median, spread[0].iqr], [3, 100, 0]);
  const c = cautionImpact(f.laps, '7');
  assert.deepEqual([c.green.laps, c.green.median, c.caution.laps, c.caution.median, c.stops, c.stopsUnderCaution], [6, 100, 2, 130, 1, 0]);
});

test('no API key reaches the browser app: nothing under src/ reads OPENWEC_API_KEY or sends X-API-Key', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('../../', import.meta.url).pathname;
  const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !f.endsWith('.test.ts') ? [p] : []; });
  const hits = files(root).filter(f => /OPENWEC_API_KEY|['"]X-API-Key['"]/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(hits, []);
});

test('OpenWEC sessions carry its attribution, imported files do not, and the public notice quotes it exactly', async () => {
  const { OPENWEC_ATTRIBUTION, sessionCredit } = await import('./openwecInfo.ts');
  const { readFileSync } = await import('node:fs');
  assert.equal(sessionCredit({ processedBy: 'openwec-adapter@1.0.0' }), OPENWEC_ATTRIBUTION);
  assert.equal(sessionCredit({ processedBy: 'wec-timing-parser@1.1.0' }), undefined);
  assert.ok(readFileSync(new URL('../../../DATA_ATTRIBUTION.md', import.meta.url), 'utf8').includes(OPENWEC_ATTRIBUTION));
});

// 0.9 (adapter 1.1.0): OpenWEC sent every lap of some cars with three-digit numbers twice, identical or with the driver's name in another case; APEX counted those laps twice and split the driver in two.
test('a lap repeated with identical timing is one lap; driver names that differ only in case are one driver', () => {
  const shout = (l: OWLap) => ({ ...l, driver_name: l.driver_name === 'B. TWO' ? 'b. two' : l.driver_name });
  const doubled = car7.flatMap(l => [l, l.lap_number > 5 ? shout(l) : { ...l }]);
  const n = normaliseCarLaps(doubled);
  assert.equal(n.laps.length, 10);
  assert.equal(n.dropped.length, 10);
  const f = toTimingFile('t', [result('7')], { 7: doubled });
  assert.equal(f.laps.length, 10, 'each lap once');
  assert.deepEqual([...new Set(f.laps.map(l => l.driver))], ['A. ONE', 'B. TWO']);
  const totals = driverTotals(f.laps, stints(f.laps));
  assert.deepEqual(totals.map(d => [d.driver, d.laps]), [['A. ONE', 5], ['B. TWO', 5]]);
  // A name that differs only in case on a lap of its own is written as first seen.
  const mixed = normaliseCarLaps(car7.map(l => (l.lap_number === 9 ? { ...l, driver_name: 'b. two' } : l)));
  assert.equal(mixed.renamed, 1);
  assert.equal(mixed.laps[8].driver_name, 'B. TWO');
  // Two rows of one lap with different timing are both kept and stay an error.
  const conflict = [...car7, { ...car7[2], lap_time_s: 101 }];
  assert.equal(normaliseCarLaps(conflict).laps.length, 11);
  const v = validateOpenWec([result('7')], { 7: conflict });
  assert.equal(v.issues.find(i => i.check === 'Duplicate records')?.severity, 'error');
});

test('the data-quality report counts the raw duplicates and says what the processed copy leaves out', () => {
  const doubled = car7.flatMap(l => [l, { ...l }]);
  const v = validateOpenWec([result('7')], { 7: doubled });
  assert.equal(v.duplicateRecords, 10);
  assert.deepEqual([v.totalRecords, v.validRecords, v.excluded.length], [20, 10, 10]);
  assert.equal(v.issues.find(i => i.check === 'Duplicate records')?.severity, 'warning', 'all of them left out');
  assert.ok(v.corrections.some(c => /10 lap row\(s\) repeating a lap with identical timing/.test(c)));
});

// 1.0: stored processed copies are never rebuilt silently, so a session loaded before 0.9 must say it is out of date.
test('a session processed by an older adapter says so; laps counted twice make it a severe note', async () => {
  const { staleAdapterNote, OPENWEC_TRANSFORM } = await import('./openwec.ts');
  assert.equal(staleAdapterNote({ processedBy: OPENWEC_TRANSFORM, validation: { duplicateRecords: 10 } }), null, 'current version');
  assert.equal(staleAdapterNote({ processedBy: 'wec-timing-parser@1.1.0' }), null, 'not an OpenWEC session');
  const severe = staleAdapterNote({ processedBy: 'openwec-adapter@1.0.0', validation: { duplicateRecords: 236 } });
  assert.equal(severe?.severe, true);
  assert.match(severe!.text, /counted 236 lap rows that OpenWEC sends twice.*Load the session from OpenWEC again/);
  const mild = staleAdapterNote({ processedBy: 'openwec-adapter@1.0.0', validation: { duplicateRecords: 0 } });
  assert.equal(mild?.severe, false);
  assert.match(mild!.text, /current adapter is openwec-adapter@1\.1\.0/);
});
