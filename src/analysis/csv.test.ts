// Synthetic timing files in different structures (test data only; no genuine Al Kamel export is available).
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoMap, decodeBytes, detectDelimiter, mappingProblems, parseCsv, splitLine } from './csv.ts';
import { validateWecTiming } from './validation.ts';
import { parseTiming } from '../data/wec/timing.ts';

const rows3 = (d: string, h: string[]) => [h.join(d), ['8', '1', '1:40.000', 'Sébastien BUEMI', 'HYPERCAR'].join(d), ['8', '2', '1:39.500', 'Sébastien BUEMI', 'HYPERCAR'].join(d), ['51', '1', '1:41.000', 'A. PIER GUIDI', 'HYPERCAR'].join(d)].join('\n');
const STD = ['NUMBER', 'LAP_NUMBER', 'LAP_TIME', 'DRIVER_NAME', 'CLASS'];

test('delimiters: semicolon, comma, tab and pipe are detected', () => {
  for (const d of [';', ',', '\t', '|'] as const) {
    const p = parseCsv(rows3(d, STD));
    assert.equal(p.delimiter, d);
    assert.deepEqual(p.header, STD);
    assert.equal(parseTiming(rows3(d, STD), 'x').laps.length, 3);
  }
});

test('quoted fields keep delimiters and escaped quotes', () => {
  assert.deepEqual(splitLine('8,"Team, Racing","He said ""box""",1:40.0', ',').cells, ['8', 'Team, Racing', 'He said "box"', '1:40.0']);
  assert.equal(splitLine('8,"unterminated,1:40', ',').error, 'unterminated quoted field');
  assert.equal(detectDelimiter('"A;B",C,D'), ',');
  const text = ['NUMBER,LAP_NUMBER,LAP_TIME,DRIVER_NAME,TEAM', '8,1,1:40.000,S. BUEMI,"Toyota, Racing"', '8,2,"1:41.000,S. BUEMI,Toyota'].join('\n');
  const v = validateWecTiming(text);
  assert.ok(v.issues.some(i => /unterminated quoted field/.test(i.message) && i.records.includes(3)));
  assert.equal(parseTiming(text, 'x', new Set(v.excluded)).laps[0].team, 'Toyota, Racing');
});

test('encodings: UTF-8 BOM, UTF-16LE BOM and Windows-1252 decode correctly', () => {
  const text = rows3(';', STD);
  const bom8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]);
  assert.equal(decodeBytes(bom8).text, text);
  const u16 = new Uint8Array(2 + text.length * 2);
  u16.set([0xff, 0xfe]);
  for (let i = 0; i < text.length; i++) { u16[2 + i * 2] = text.charCodeAt(i) & 0xff; u16[3 + i * 2] = text.charCodeAt(i) >> 8; }
  const d16 = decodeBytes(u16);
  assert.equal(d16.encoding, 'utf-16le');
  assert.equal(d16.text, text);
  const cp1252 = new Uint8Array([...text].map(c => c.charCodeAt(0))); // é = 0xE9, invalid as UTF-8
  const d = decodeBytes(cp1252);
  assert.equal(d.encoding, 'windows-1252');
  assert.match(d.warning!, /not valid UTF-8/);
  assert.equal(parseTiming(d.text, 'x').laps[0].driver, 'Sébastien BUEMI');
});

test('custom column names need a manual mapping; required fields are enforced', () => {
  const header = ['CAR_ID', 'LAPNO', 'T_LAP', 'PILOT', 'CATEGORY'];
  const text = rows3(';', header);
  const auto = autoMap(header);
  assert.ok(mappingProblems(auto).includes('Car number is not mapped'));
  assert.equal(validateWecTiming(text).status, 'INVALID');
  const mapping = { car: 'CAR_ID', lap: 'LAPNO', time: 'T_LAP', driver: 'PILOT', cls: 'CATEGORY' };
  assert.deepEqual(mappingProblems(mapping), []);
  const v = validateWecTiming(text, null, { mapping });
  assert.equal(v.status, 'VALID');
  const laps = parseTiming(text, 'x', new Set(v.excluded), { mapping }).laps;
  assert.deepEqual(laps.map(l => [l.car, l.lap, l.cls]), [['8', 1, 'HYPERCAR'], ['8', 2, 'HYPERCAR'], ['51', 1, 'HYPERCAR']]); // cars sort numerically
  assert.ok(mappingProblems({ ...mapping, team: 'PILOT' }).includes('Column PILOT is mapped to more than one field'));
});

test('unexpected columns, reordered columns and lap times in seconds', () => {
  const text = ['WEATHER;LAP_TIME;FOO;NUMBER;LAP_NUMBER;DRIVER_NUMBER', 'DRY;100.5;x;8;1;1', 'DRY;99.9;y;8;2;1'].join('\n');
  const v = validateWecTiming(text);
  assert.ok(v.issues.some(i => i.check === 'Unexpected columns' && /WEATHER, FOO/.test(i.message)));
  assert.ok(v.issues.some(i => i.check === 'Incomplete driver records' && /No driver-name column/.test(i.message)));
  const laps = parseTiming(text, 'x').laps;
  assert.equal(laps[0].time, 100.5);
  assert.equal(laps[0].driver, 'Driver 1');
});

test('car numbers, class identifiers and incomplete driver records are checked', () => {
  const h = 'NUMBER;LAP_NUMBER;LAP_TIME;DRIVER_NAME;DRIVER_NUMBER;CLASS';
  const text = [h, '8;1;1:40.000;S. BUEMI;1;HYPERCAR', '#8 A;2;1:40.000;S. BUEMI;1;HYPERCAR', '8;3;1:40.000;;2;HYPERCAR', '8;4;1:40.000;S. BUEMI;1;GT5000'].join('\n');
  const v = validateWecTiming(text);
  assert.ok(v.issues.some(i => i.check === 'Invalid car numbers' && i.records.includes(3)));
  assert.ok(v.issues.some(i => i.check === 'Incomplete driver records' && i.records.includes(4)));
  assert.ok(v.issues.some(i => i.check === 'Unknown class identifiers' && /GT5000/.test(i.message)));
  assert.equal(parseTiming(text, 'x', new Set(v.excluded)).laps.find(l => l.lap === 3)!.driver, 'Driver 2');
});
