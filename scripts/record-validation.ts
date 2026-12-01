// Runs the test suite and appends one validation run to src/data/validation-runs.json: per model its version, the
// test files that cover it (VALIDATION in src/analysis/models.ts), passed/failed/skipped counts and failed checks.
// Earlier runs are never changed. Usage: npm run validation:record
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { MODELS, VALIDATION } from '../src/analysis/models.ts';
import { APP_VERSION } from '../src/version.ts';
import { appendRun, type ValidationRun } from '../src/data/validationRuns.ts';

const FILE = new URL('../src/data/validation-runs.json', import.meta.url);
const root = new URL('..', import.meta.url).pathname;
const globs = ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'server/**/*.test.ts'];
const command = `node --test --test-reporter=./scripts/test-reporter.mjs ${globs.map(g => `"${g}"`).join(' ')}`;
const run = spawnSync(process.execPath, ['--test', '--test-reporter=./scripts/test-reporter.mjs', ...globs], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const line = run.stdout.trim().split('\n').filter(l => l.startsWith('[')).at(-1);
if (!line) { console.error('No test results were produced.', run.stderr.slice(0, 2000)); process.exit(1); }
const results = (JSON.parse(line) as { file: string | null; name: string; status: string; error?: string }[]).map(r => ({ ...r, file: r.file ? relative(root, r.file.replace(/^file:\/\//, '')) : null }));

const git = (...a: string[]) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const dirty = git('status', '--porcelain').length > 0;
const count = (rs: typeof results) => ({ passed: rs.filter(r => r.status === 'passed').length, failed: rs.filter(r => r.status === 'failed').length, skipped: rs.filter(r => r.status === 'skipped' || r.status === 'todo').length });
const date = new Date().toISOString();
const entry: ValidationRun = {
  id: `run-${date.replace(/[-:.TZ]/g, '').slice(0, 14)}`, date, commit: `${git('rev-parse', '--short', 'HEAD')}${dirty ? '+uncommitted' : ''}`, appVersion: APP_VERSION,
  kind: 'implementation-tests', command, environment: `Node ${process.version} on ${process.platform}`,
  dataset: 'Synthetic fixtures defined in the test files at this commit; no real data',
  totals: count(results),
  models: Object.fromEntries(MODELS.map(m => {
    const files = VALIDATION[m.id]?.tests ?? [];
    const rs = results.filter(r => r.file && files.includes(r.file));
    return [m.id, { version: m.version, files, ...count(rs), failedChecks: rs.filter(r => r.status === 'failed').map(r => `${r.file}: ${r.name}${r.error ? ` (${r.error})` : ''}`) }];
  })),
};
const runs = JSON.parse(readFileSync(FILE, 'utf8')) as ValidationRun[];
writeFileSync(FILE, `${JSON.stringify(appendRun(runs, entry), null, 1)}\n`);
console.log(`Recorded ${entry.id}: ${entry.totals.passed} passed, ${entry.totals.failed} failed, ${entry.totals.skipped} skipped (commit ${entry.commit}).`);
if (run.status !== 0) process.exitCode = 1;
