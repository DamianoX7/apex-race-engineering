// Public-repository checks (APEX 1.0): run with npm test, in CI, and in the exported public repository.
// No secrets, credentials or personal e-mail addresses in tracked files; from OpenWEC only computed results, with its
// attribution (its written terms of 2026-12-01; published by the owner's decision of 2026-12-02), never its raw data;
// every relative link in the Markdown documentation resolves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean).filter(f => existsSync(join(root, f)));
const text = (f: string) => readFileSync(join(root, f), 'utf8');
const textFiles = tracked.filter(f => /\.(ts|tsx|js|mjs|json|md|yml|yaml|html|css|py|txt|csv)$/.test(f) && f !== 'package-lock.json');
// private/ is tracked in the development repository but marked export-ignore, so git archive leaves it out.
const isPublic = (f: string) => !f.startsWith('private/') && f !== '.gitattributes';
const publicText = textFiles.filter(isPublic);
const PRIVATE_RECORDS = 'private/data/real-validation.json';
const WITHHELD_FIGURES = 'private/data/withheld-figures.json';
const EXCLUDED_IMAGES = ['telemetry.png', 'laps.png', 'tyres.png', 'report.png', 'f1-dashboard.png'];

test('no secret files or credentials are tracked', () => {
  assert.deepEqual(tracked.filter(f => /(^|\/)\.env(\.|$)|\.pem$|\.p12$|\.key$|(^|\/)id_(rsa|ed25519)|credentials/i.test(f)), []);
  const patterns = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bghp_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{30,}/, /\bsk-ant-[A-Za-z0-9-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bxox[bp]-[A-Za-z0-9-]{20,}/];
  const hits = textFiles.flatMap(f => patterns.filter(p => p.test(text(f))).map(p => `${f}: ${p}`));
  assert.deepEqual(hits, []);
});

// THIRD_PARTY_NOTICES.md reproduces third-party copyright notices as their licences require; it is generated from the
// installed packages, so an author's address there is published by that author, not personal data of this project.
test('no personal e-mail addresses (only GitHub noreply and synthetic example addresses)', () => {
  const hits = textFiles.filter(f => f !== 'THIRD_PARTY_NOTICES.md').flatMap(f => [...text(f).matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map(m => m[0])
    .filter(a => !/@users\.noreply\.github\.com$|@example\.(test|com|org)$/i.test(a)).map(a => `${f}: ${a}`));
  assert.deepEqual(hits, []);
});

test('from OpenWEC only computed results, with the attribution, and none of its raw data', () => {
  // The 0.9 investigation file repeats OpenWEC's values per car, and the cache holds its responses: neither is published.
  assert.equal(existsSync(join(root, 'src/data/openwec-totaltime-investigation.json')), false);
  assert.deepEqual(tracked.filter(f => f.startsWith('scripts/.cache/') || /openwec.*\.(json|ndjson)$/i.test(f) && f !== 'src/data/real-validation-public.json'), []);
  const attribution = 'Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.';
  const records = JSON.parse(text('src/data/real-validation-public.json')) as { id: string; dataset?: { description: string } }[];
  assert.equal(records.filter(r => r.dataset?.description.includes('OpenWEC')).length, 6);
  for (const f of ['docs/MODEL-VALIDATION-REPORT.md', 'docs/OPENWEC-RACE-TIME-INVESTIGATION.md']) assert.ok(text(f).includes(attribution), f);
  // Raw values the investigation once quoted: lap sums, classified times and times of day.
  assert.deepEqual(publicText.filter(f => /25,410\.734|36,110\.175|21,772\.832|86,662\.255|16:58:09\.936/.test(text(f))), []);
});

// Hosting the normal build would show F1 data to visitors (DEPLOYMENT.md), so only the website build may be deployed.
test('the only deployment is the website build, started by hand, in the public repository', () => {
  const deploying = tracked.filter(f => f.startsWith('.github/workflows/') && /pages/i.test(text(f)));
  assert.deepEqual(deploying, ['.github/workflows/site.yml']);
  const site = text('.github/workflows/site.yml');
  assert.match(site, /^on: workflow_dispatch$/m);
  assert.deepEqual([...site.matchAll(/^ +path: (.+)$/gm)].map(m => m[1]), ['dist-site']);
  assert.match(site, /if: github\.repository == 'DamianoX7\/apex-race-engineering' && github\.ref == 'refs\/heads\/main'/);
  assert.ok(site.indexOf('playwright test --project=site-chromium') < site.indexOf('upload-pages-artifact'), 'the tests run before the files are uploaded');
  assert.match(text('package.json'), /"build:site": "tsc && VITE_SITE=1 vite build --outDir dist-site"/);
});

test('every relative link in the Markdown documentation resolves', () => {
  const broken = tracked.filter(f => f.endsWith('.md') && isPublic(f)).flatMap(f => [...text(f).matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)]
    .map(m => m[1]).filter(t => !/^(https?:|mailto:)/.test(t)).filter(t => !existsSync(resolve(dirname(join(root, f)), t))).map(t => `${f} -> ${t}`));
  assert.deepEqual(broken, []);
});

// Withheld (DATA_ATTRIBUTION.md): the screenshots showing OpenF1 or Jolpica data and the complete
// validation records (datasets, scopes, metrics) stay in private/, outside the public export.
// Code that reads private/ must work without it: npm test and the build are run in the exported tree.
test('the public export leaves private/ out and no public document links into it', () => {
  if (existsSync(join(root, '.gitattributes'))) assert.match(text('.gitattributes'), /^\/private export-ignore$/m);
  for (const f of EXCLUDED_IMAGES) assert.equal(existsSync(join(root, 'docs/images', f)), false, f);
  const links = publicText.filter(f => /\.(md|html)$/.test(f)).flatMap(f => [...text(f).matchAll(/(?:\]\(|src=")([^)"\s]+)/g)].map(m => m[1])
    .filter(t => /(^|\/)private\/|images\/(telemetry|laps|tyres|report|f1-dashboard)\.png$/.test(t)).map(t => `${f} -> ${t}`));
  assert.deepEqual(links, []);
});

// Each pattern is a figure made from OpenF1 or OpenWEC data that was once in a public file, in some cases only in an
// unused translation or a comment.
test('no public file holds a withheld figure', { skip: !existsSync(join(root, WITHHELD_FIGURES)) && 'the list is not in the public export' }, () => {
  const figures = (JSON.parse(text(WITHHELD_FIGURES)) as string[]).map(p => new RegExp(p));
  assert.ok(figures.length > 0);
  assert.deepEqual(publicText.flatMap(f => { const t = text(f); return figures.filter(p => p.test(t)).map(p => `${f}: ${p}`); }), []);
});

test('no public file holds a record scope or dataset fingerprint', { skip: !existsSync(join(root, PRIVATE_RECORDS)) && 'private records are not in the public export' }, () => {
  // Records made from OpenWEC data are public in full (computed results; OpenWEC's written terms of 2026-12-01).
  const records = (JSON.parse(text(PRIVATE_RECORDS)) as { id: string; scope: string; dataset: { description: string; sha256: string } }[]).filter(r => !r.dataset.description.includes('OpenWEC'));
  // Scopes are written by APEX; only those with counts (a number other than a year) carry OpenF1-derived figures.
  const counted = (s: string) => /\b\d/.test(s.replace(/\b20\d\d\b/g, ''));
  const hits = publicText.flatMap(f => { const t = text(f); return records.filter(r => (counted(r.scope) && t.includes(r.scope)) || t.includes(r.dataset.sha256.slice(0, 16))).map(r => `${f}: ${r.id}`); });
  assert.deepEqual(hits, []);
});
