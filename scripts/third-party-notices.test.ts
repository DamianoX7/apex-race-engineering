// THIRD_PARTY_NOTICES.md must list what is installed: regenerate it with npm run docs:notices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOTICES_PATH, renderNotices } from './third-party-notices.ts';

test('THIRD_PARTY_NOTICES.md is up to date with package-lock.json', () => {
  assert.equal(readFileSync(NOTICES_PATH, 'utf8'), renderNotices(), 'run npm run docs:notices');
});

test('every direct production dependency is listed with its licence', () => {
  const deps = Object.keys(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).dependencies as Record<string, string>);
  const text = renderNotices();
  for (const d of deps) assert.match(text, new RegExp(`^\\| ${d.replace('/', '\\/')} \\| [^|]+ \\| (MIT|ISC|BSD-3-Clause|Apache-2.0)`, 'm'), d);
});
