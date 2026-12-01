// The WEC file recorder on the SYNTHETIC e2e timing file: a software check, never real-data evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateFile } from './validate-wec-file.ts';

test('WEC file record: hash, source, import settings, processing versions, checks and parser results', () => {
  const bytes = new Uint8Array(readFileSync(new URL('../e2e/fixtures/synthetic-timing.csv', import.meta.url)));
  const r = validateFile(bytes, 'synthetic-timing.csv', 'Synthetic test file from the APEX repository', false, {}, 'abc1234');
  assert.equal(r.genuine, false);
  assert.match(r.file.sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.file.bytes, bytes.length);
  assert.equal(r.importSettings.delimiter, ';');
  assert.equal(r.importSettings.mapping.car, 'NUMBER');
  assert.match(r.processing.validator, /^wec-timing@/);
  assert.match(r.processing.parser, /^wec-timing-parser@/);
  assert.ok(r.results.laps > 0 && r.results.cars > 0 && r.results.stints >= r.results.cars, JSON.stringify(r.results));
  assert.ok(r.results.pitStops >= r.results.driverChanges);
  assert.equal(r.results.parseError, null);
  assert.equal(r.results.totalRecords, r.results.validRecords + r.results.invalidRecords);
});

test('a file the parser cannot read is still recorded, with the reason', () => {
  const r = validateFile(new TextEncoder().encode('just one line\n'), 'empty.csv', 'test', false);
  assert.equal(r.results.status, 'INVALID');
  assert.match(r.results.parseError ?? '', /no data rows/);
});
