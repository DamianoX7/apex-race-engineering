// FastF1 import and OpenF1-vs-FastF1 comparison on SYNTHETIC data only (e2e/fixtures/synthetic-fastf1-export.json is
// written by scripts/fastf1/test_export.py from a fake session). No real FastF1 data was available (F1TV required).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFastF1Export, type FastF1Export } from '../data/f1/fastf1.ts';
import { compareProviders, compareTelemetry, matchSession } from './providerCompare.ts';
import type { CarSample, Lap, RaceControl, Session, Stint, Weather } from '../data/f1/openf1.ts';

const text = readFileSync(new URL('../../e2e/fixtures/synthetic-fastf1-export.json', import.meta.url), 'utf8');
const fixture = () => { const r = parseFastF1Export(text); assert.ok(r.ok); return r.data; };

test('FastF1 export: the synthetic fixture is read; malformed, foreign and newer files are refused with reasons', () => {
  const x = fixture();
  assert.equal(x.synthetic, true);
  assert.equal(x.laps.length, 6);
  const bad = (o: object) => parseFastF1Export(JSON.stringify({ ...JSON.parse(text), ...o }));
  assert.deepEqual(parseFastF1Export('{').ok, false);
  assert.deepEqual(parseFastF1Export('{"format":"other"}'), { ok: false, errors: ['Not an APEX FastF1 export (format apex-fastf1-export).'] });
  assert.match((bad({ formatVersion: 2 }) as { errors: string[] }).errors[0], /version 2 is not supported/);
  const laps = JSON.parse(text).laps;
  laps[0].lapTime = '90.0';
  assert.deepEqual((bad({ laps }) as { errors: string[] }).errors, ['laps[0].lapTime: expected n?, got "90.0"']);
  assert.match((bad({ provider: { name: 'FastF1', version: '3.9.2', official: true } }) as { errors: string[] }).errors[0], /not official/);
  assert.match((bad({ retrievedAt: 'yesterday' }) as { errors: string[] }).errors[0], /retrievedAt/);
});

const iso = (hms: string) => `2026-11-08T${hms}+00:00`;
const lap = (n: number, l: number, start: string, t: number | null, s: [number | null, number | null, number | null], i1: number): Lap =>
  ({ driver_number: n, lap_number: l, date_start: iso(start), lap_duration: t, duration_sector_1: s[0], duration_sector_2: s[1], duration_sector_3: s[2], i1_speed: i1, i2_speed: 280, st_speed: 320 - l, is_pit_out_lap: l === 1 });
const openf1 = {
  laps: [
    lap(1, 1, '17:00:00.000', 90.0, [30, 30, 30], 301), lap(1, 2, '17:01:30.000', 89.501, [29.8, 29.9, 29.8], 302), lap(1, 3, '17:02:59.500', null, [30.1, null, null], 303),
    lap(4, 1, '17:00:00.500', 90.4, [30.1, 30.2, 30.1], 301), lap(4, 2, '17:01:30.900', 89.7, [29.9, 29.9, 29.9], 302),
  ],
  stints: [
    { driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 3, compound: 'SOFT', tyre_age_at_start: 0 },
    { driver_number: 4, stint_number: 1, lap_start: 1, lap_end: 3, compound: 'MEDIUM', tyre_age_at_start: 3 },
  ] as Stint[],
  weather: [{ date: iso('17:00:10'), air_temperature: 25.0, track_temperature: 40.0 }, { date: iso('17:01:40'), air_temperature: 25.1, track_temperature: 41.0 }]
    .map(w => ({ ...w, humidity: 50, pressure: 1010, rainfall: 0, wind_speed: 1.5, wind_direction: 180 })) as Weather[],
  raceControl: [
    { date: iso('17:02:20'), category: 'SafetyCar', message: 'SAFETY CAR DEPLOYED', flag: null },
    { date: iso('17:10:00'), category: 'SafetyCar', message: 'VIRTUAL SAFETY CAR DEPLOYED', flag: null },
  ].map(m => ({ ...m, lap_number: null, scope: null, sector: null, driver_number: null })) as RaceControl[],
};

test('provider comparison: per-field coverage and differences, lap-time alignment, weather and track status; nothing merged', () => {
  const c = compareProviders(openf1, fixture());
  const f = Object.fromEntries(c.fields.map(x => [x.key, x]));
  assert.deepEqual([f.lapTime.openf1, f.lapTime.fastf1, f.lapTime.both, f.lapTime.match, f.lapTime.differ], [4, 5, 4, 3, 1], '1 ms on VER lap 2 is a difference');
  assert.ok(Math.abs(f.lapTime.diff!.max! - 0.001) < 1e-9);
  assert.deepEqual([f.s2.both, f.s2.differ], [4, 0], 'missing sectors are not compared');
  assert.equal(f.compound.match, 5);
  assert.deepEqual([f.tyreAge.differ, f.tyreAge.diff!.bias], [5, 1], 'tyre age definitions differ by one lap');
  assert.deepEqual([f.i1.differ, f.st.differ], [0, 0]);
  assert.deepEqual(c.laps.onlyB.map(r => r.key), ['4:3']);
  assert.deepEqual([c.lapStartOffset.n, c.lapStartOffset.max], [5, 0]);
  assert.deepEqual([c.weather.paired, c.weather.rainfallAgree], [3, 1]);
  assert.ok(Math.abs(c.weather.air.max! - 0.1) < 1e-9 && Math.abs(c.weather.track.mae! - 0.5 / 3) < 1e-9);
  assert.deepEqual(c.events.map(e => [e.kind, e.openf1.length, e.fastf1.length, e.matched]), [['Safety Car', 1, 1, 1], ['Virtual Safety Car', 1, 0, 0], ['Red flag', 0, 0, 0]]);
  assert.match(c.warnings[0], /SYNTHETIC/);
  assert.ok(c.warnings.some(w => /0 OpenF1, 1 FastF1/.test(w)));
  const row = c.laps.rows.find(r => r.key === '1:2')!.cells.find(x => x.field === 'lapTime')!;
  assert.deepEqual([row.a, row.b], [89.501, 89.5], 'both values kept side by side');
});

test('telemetry: compared only at identical timestamps, with sampling rates, offsets and on/off brake agreement', () => {
  const ff = fixture().telemetry[0].samples;
  const of: CarSample[] = ff.flatMap((s, i) => {
    if (i % 9 === 4) return [];
    const shift = i % 30 === 7 ? 100 : 0;
    return [{ date: new Date(Date.parse(s.date) + shift).toISOString().replace('Z', '+00:00'), speed: s.speed! + 1, throttle: s.throttle, n_gear: s.gear, rpm: s.rpm, brake: s.brake ? 100 : 0, drs: s.drs }];
  });
  const t = compareTelemetry(of, ff);
  assert.equal(t.fastf1.samples, 90);
  assert.equal(t.openf1.samples, 80);
  assert.equal(t.sameTime, 78, "10 samples dropped, 2 of the 3 shifted ones still present");
  assert.equal(t.fastf1.hz, 1);
  const speed = t.channels.find(c => c.channel === 'Speed')!.diff;
  assert.deepEqual([speed.n, speed.bias], [78, -1]);
  assert.equal(t.channels.find(c => c.channel === 'Gear')!.diff.max, 0);
  assert.deepEqual([t.brakeAgree, t.drsAgree], [1, 1]);
  assert.ok(t.warnings.some(w => /Only 78 of 90/.test(w)));
  assert.equal(compareTelemetry([], ff).sameTime, 0);
});

test('the OpenF1 session is matched by year, name and date', () => {
  const s = (k: number, name: string, date: string) => ({ session_key: k, session_name: name, date_start: date, year: 2026 }) as Session;
  const x: FastF1Export['session'] = { year: 2026, event: 'E', round: 1, name: 'Race', date: '2026-11-08T17:00:00.000Z', location: null, country: null };
  assert.equal(matchSession([s(1, 'Qualifying', '2026-11-07T18:00:00+00:00'), s(2, 'Race', '2026-11-08T17:00:00+00:00')], x)?.session_key, 2);
  assert.equal(matchSession([s(3, 'Race', '2026-11-15T17:00:00+00:00')], x), null);
});
