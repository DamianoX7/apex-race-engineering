import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_UNITS, displayValue, fmtDist, fmtSpeed, fmtTemp, fromSource, toDisplay, type UnitPrefs } from './units.ts';

const imperial: UnitPrefs = { speed: 'mph', distance: 'ft', temperature: 'f', time: 'seconds' };

test('conversions use exact definitions', () => {
  assert.ok(Math.abs(toDisplay('speed', 160.9344, imperial) - 100) < 1e-9);
  assert.ok(Math.abs(toDisplay('distance', 0.3048, imperial) - 1) < 1e-12);
  assert.equal(toDisplay('temperature', 100, imperial), 212);
  assert.equal(toDisplay('temperature', 10, imperial, true), 18, 'a 10 °C difference is 18 °F, not 50 °F');
  assert.equal(toDisplay('speed', 300, DEFAULT_UNITS), 300, 'metric preference leaves canonical values untouched');
});

test('formatting labels the unit and shows missing values as a dash', () => {
  assert.equal(fmtSpeed(321.869, 0, imperial), '200 mph');
  assert.equal(fmtDist(4309, 0, DEFAULT_UNITS), '4309 m');
  assert.equal(fmtTemp(25, 1, imperial), '77.0 °F');
  assert.equal(fmtSpeed(null, 0, imperial), '—');
  assert.deepEqual(displayValue(90.1, 's', imperial), { value: 90.1, unit: 's' }, 'non-canonical units are not converted');
});

test('source units: known units convert, unknown units pass through labelled', () => {
  const mph = fromSource(186.411, 'mph', DEFAULT_UNITS);
  assert.ok(mph.converted && Math.abs(mph.value - 300) < 1e-3 && mph.unit === 'km/h');
  assert.deepEqual(fromSource(305, 'furlongs/fortnight', imperial), { value: 305, unit: 'furlongs/fortnight (unknown unit)', converted: false });
  assert.deepEqual(fromSource(305, null, imperial), { value: 305, unit: 'unknown unit', converted: false });
});
