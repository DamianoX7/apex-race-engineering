// The generated model validation report (APEX 1.0) must say what the code says: regenerate it with npm run docs:models.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { AVAILABLE, evidence, FULL_REPORT_PATH, INDEX_PATH, readPrivateRecords, readRecords, renderIndex, renderReport, REPORT_PATH } from './model-report.ts';
import { MODELS, VALIDATION } from '../src/analysis/models.ts';
import { isOpenWecRecord } from '../src/data/validationRuns.ts';

test('docs/MODEL-VALIDATION-REPORT.md is up to date with models.ts and the recorded comparisons', () => {
  assert.equal(readFileSync(REPORT_PATH, 'utf8'), renderReport(readRecords()), 'run npm run docs:models');
});

test('every model has a section, and failed or unvalidated models are listed like the others', () => {
  const text = renderReport(readRecords());
  for (const m of MODELS) assert.ok(text.includes(`<a id="${m.id}"></a>`), m.id);
  assert.match(text, /VALIDATION FAILED/);
  assert.match(text, /NOT VALIDATED/);
});

test('the report states what models.ts and the records say: statuses, versions, dates, counts, evidence and references', () => {
  const records = readRecords(), text = renderReport(records);
  const rows = text.split('\n');
  for (const m of MODELS) {
    const v = VALIDATION[m.id];
    const row = rows.find(l => l.startsWith(`| [${m.name.replace(/\|/g, '\\|')}](#${m.id}) | ${m.version} |`));
    assert.ok(row, `summary row of ${m.id}`);
    assert.ok(row!.includes(`| ${v.status} | ${v.date} | ${evidence(m.id, records)} |`), `${m.id}: ${row}`);
    assert.ok(text.includes(`**${v.status}** (${v.date})`), `${m.id} section status and date`);
    assert.ok(rows.some(l => l.startsWith(`| [${m.name.replace(/\|/g, '\\|')}](#${m.id}) | ${v.status} |`) && l.endsWith(`| ${AVAILABLE[v.status]} |`)), `${m.id} reference row`);
    // Evidence is "real race data" exactly when comparisons are recorded; otherwise synthetic tests only.
    assert.equal(evidence(m.id, records).startsWith('Real race data'), records.some(r => r.model === m.id), m.id);
  }
  for (const status of new Set(MODELS.map(m => VALIDATION[m.id].status))) {
    const n = MODELS.filter(m => VALIDATION[m.id].status === status).length;
    assert.ok(rows.some(l => l.startsWith(`| ${status} |`) && l.endsWith(`| ${n} |`)), `count of ${status}`);
  }
  for (const r of records) assert.ok(text.includes(`${r.result} (${r.id})`) && text.includes(`<code>${r.id}</code>: ${r.result}`), r.id);
  for (const m of MODELS.filter(x => VALIDATION[x.id].status === 'DATA NOT AVAILABLE')) assert.ok(text.includes(VALIDATION[m.id].reference.replace(/\|/g, '\\|')), `missing reference of ${m.id}`);
  assert.match(text, /Implementation tests are not validation/);
});


// Public copy: the index carries only APEX's own fields, the public report no commits or OpenF1-derived record fields.
const full = readPrivateRecords();
test('the public index is the private records reduced to their public fields', { skip: !full && 'private records are not in the public export' }, () => {
  assert.equal(readFileSync(INDEX_PATH, 'utf8'), renderIndex(full!), 'run npm run docs:models');
  assert.ok(existsSync(FULL_REPORT_PATH) && readFileSync(FULL_REPORT_PATH, 'utf8') === renderReport(full!, true), 'run npm run docs:models');
});

// Records made from OpenWEC data keep their dataset, scope, metrics and limitations (OpenWEC's written terms of 2026-12-01).
test('the public report and index hold no commit, and no dataset, scope, metric or limitation of an OpenF1 record', () => {
  const text = renderReport(readRecords());
  for (const r of readRecords()) assert.deepEqual(Object.keys(r).filter(k => [...(isOpenWecRecord(r) ? [] : ['dataset', 'scope', 'metrics', 'limitations']), 'commit'].includes(k)), [], r.id);
  assert.equal(readRecords().filter(isOpenWecRecord).length, 6);
  assert.doesNotMatch(text, /commit/);
  if (full) for (const r of full.filter(x => !isOpenWecRecord(x))) { assert.ok(!text.includes(r.scope), r.id); assert.ok(!text.includes(r.dataset.sha256.slice(0, 16)), r.id); }
});
