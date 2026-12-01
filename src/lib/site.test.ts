// The public website build switch, set before the modules load (each test file runs in its own process).
import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as { __APEX_SITE__?: boolean }).__APEX_SITE__ = true;

test('the public website build sends no provider request, from any page or stored report, and lists only the WEC snapshot', async () => {
  let sent = 0;
  globalThis.fetch = (async () => { sent++; return new Response('[]'); }) as typeof fetch;
  const { createClient, SOURCE_IDS, SOURCES } = await import('./fetcher.ts');
  const limits = { spacing: 0, windows: [{ limit: 10, ms: 1000 }], maxInFlight: 1 };
  for (const id of Object.keys(SOURCES) as (keyof typeof SOURCES)[]) await assert.rejects(createClient(id, 'https://provider.example/', limits)('data'), /loads no data from other providers/, id);
  const { openf1 } = await import('../data/f1/openf1.ts');
  const { jolpica } = await import('../data/f1/jolpica.ts');
  await assert.rejects(openf1.sessions({ year: 2026 }));
  await assert.rejects(jolpica.seasons());
  // The connection check asks OpenF1 without going through a client.
  const { openf1Evidence } = await import('./providerFailure.ts');
  assert.equal((await openf1Evidence()).hostAnswered, false);
  assert.equal(sent, 0);
  assert.deepEqual(SOURCE_IDS, ['wec']);
});

test('on the public website shared pages show WEC, whatever the address asks for', async () => {
  const { championshipOf, selectedChampionship } = await import('../app/router.ts');
  const route = (path: string, query = '') => ({ path, query: new URLSearchParams(query) }) as Parameters<typeof championshipOf>[0];
  assert.equal(selectedChampionship(new URLSearchParams('c=f1')), 'wec');
  assert.deepEqual([route('/tools/laps', 'c=f1'), route('/library/archive'), route('/compare', 'kind=f1-laps'), route('/f1')].map(championshipOf), ['wec', 'wec', 'wec', null]);
});
