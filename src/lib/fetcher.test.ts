// Request lifecycle (APEX 0.8): cancellation in the shared, rate-limited queue. A fake fetch stands in for the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, getStatus, isAbort, newRouteScope } from './fetcher.ts';

const calls: { url: string; signal: AbortSignal }[] = [];
let status = 200;
globalThis.fetch = ((url: string, init?: { signal?: AbortSignal }) => new Promise((resolve, reject) => {
  const signal = init!.signal!;
  calls.push({ url, signal });
  const t = setTimeout(() => resolve(new Response(JSON.stringify({ url }), { status })), 40);
  signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, { once: true });
})) as typeof fetch;
const client = () => createClient('multiviewer', 'http://test/', { spacing: 0, windows: [{ limit: 100, ms: 1000 }], maxInFlight: 1 });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

test('a queued request cancelled before its turn is never sent and is not recorded as a source failure', async () => {
  calls.length = 0;
  const get = client(), a = new AbortController(), b = new AbortController();
  const first = get('one', a.signal), second = get('two', b.signal);
  b.abort();
  await assert.rejects(second, isAbort);
  assert.deepEqual(await first, { url: 'http://test/one' });
  await sleep(80);
  assert.deepEqual(calls.map(c => c.url), ['http://test/one'], '“two” left the queue unsent');
  assert.notEqual(getStatus().multiviewer.state, 'error');
});

test('a shared request survives one caller leaving; it is aborted when the last one leaves, and asked again later', async () => {
  calls.length = 0;
  const get = client(), a = new AbortController(), b = new AbortController();
  const pa = get('shared', a.signal), pb = get('shared', b.signal);
  a.abort();
  await assert.rejects(pa, isAbort);
  assert.deepEqual(await pb, { url: 'http://test/shared' }, 'the other caller still gets the answer');
  assert.equal(calls.length, 1);
  const c = new AbortController(), d = new AbortController();
  const pc = get('again', c.signal), pd = get('again', d.signal);
  await sleep(5);
  c.abort(); d.abort();
  await assert.rejects(pc, isAbort); await assert.rejects(pd, isAbort);
  assert.equal(calls.at(-1)!.signal.aborted, true, 'in-flight fetch aborted');
  assert.deepEqual(await get('again'), { url: 'http://test/again' }, 'not cached as a failure');
});

test('leaving a page cancels what only it needed; a request the next page also asked for keeps running', async () => {
  calls.length = 0;
  const get = client();
  const oldOnly = get('old-only'), both = get('both'); // no signal: the current page's scope
  newRouteScope(20);
  const again = get('both'); // the next page asks for it within the grace period
  await assert.rejects(Promise.all([oldOnly, both]).then(() => undefined, e => { throw e; }), isAbort);
  assert.deepEqual(await again, { url: 'http://test/both' });
  await sleep(60);
  assert.ok(!calls.some(c => c.url.endsWith('old-only') && !c.signal.aborted), '“old-only” was dropped or aborted');
});

test('real failures are still failures', async () => {
  status = 500;
  const get = client();
  await assert.rejects(get('broken'), (e: unknown) => !isAbort(e) && /answered 500/.test((e as Error).message));
  assert.equal(getStatus().multiviewer.state, 'error');
  status = 200;
});

test('failures carry their source, the status and the provider’s own explanation (APEX 0.9)', async () => {
  const saved = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('{"detail":"Live F1 session in progress."}', { status: 401 })) as typeof fetch;
    const e = await createClient('openf1', 'http://test/', { spacing: 0, windows: [{ limit: 100, ms: 1000 }], maxInFlight: 1 })<never>('x').catch((err: unknown) => err as { status?: number; source?: string; detail: string; message: string });
    assert.equal(e.status, 401);
    assert.equal(e.source, 'openf1');
    assert.match(e.detail, /Live F1 session/);
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    const n = await createClient('openf1', 'http://test/', { spacing: 0, windows: [{ limit: 100, ms: 1000 }], maxInFlight: 1 })<never>('y').catch((err: unknown) => err as { status?: number; source?: string; detail: string; message: string });
    assert.equal(n.message, 'Failed to fetch', 'the browser’s message is kept for the technical details');
    assert.equal(n.source, 'openf1');
    assert.equal(n.status, undefined);
  } finally { globalThis.fetch = saved; }
});

test('a request the provider never answers fails after the client’s timeout, as a failure and not a cancellation', async () => {
  const saved = globalThis.fetch;
  const guard = setTimeout(() => undefined, 1000); // AbortSignal.timeout alone does not keep Node running
  try {
    globalThis.fetch = ((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))) as unknown as typeof fetch;
    const get = createClient('openwec', 'http://test/', { spacing: 0, windows: [{ limit: 100, ms: 1000 }], maxInFlight: 1 }, { timeoutMs: 30 });
    const outcome = (path: string) => Promise.race([get(path).then(() => null, (e: unknown) => e), sleep(500).then(() => 'still waiting')]);
    const first = await outcome('silent');
    assert.equal((first as Error).name, 'TimeoutError');
    assert.equal(isAbort(first), false);
    assert.equal(getStatus().openwec.state, 'error');
    assert.equal(((await outcome('next')) as Error).name, 'TimeoutError', 'the slot was released for the next request');
  } finally { clearTimeout(guard); globalThis.fetch = saved; }
});

test('an explained failure replaces the status text; a source that answered is left alone (APEX 1.0)', async () => {
  const { describeFailure, report } = await import('./fetcher.ts');
  report('openf1', false, 'network error');
  describeFailure('openf1', 'likely live-session restriction');
  assert.equal(getStatus().openf1.error, 'likely live-session restriction');
  report('openf1', true);
  describeFailure('openf1', 'not reachable');
  assert.equal(getStatus().openf1.state, 'ok');
  assert.equal(getStatus().openf1.error, undefined);
});
