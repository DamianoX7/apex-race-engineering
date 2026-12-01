// The dev server's OpenWEC proxy with a made-up key and a fake OpenWEC: no request leaves this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openwecProxy } from './openwec-proxy.ts';

type Sent = { url: string; init: RequestInit };
const fake = (sent: Sent[], answer = () => new Response('[{"id":1}]', { status: 200 })) =>
  (async (url: URL, init: RequestInit) => { sent.push({ url: url.href, init }); return answer(); }) as unknown as typeof fetch;

/** Runs the handler behind a real server on 127.0.0.1. */
async function serve(handler: ReturnType<typeof openwecProxy>, run: (base: string) => Promise<void>) {
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { server.close(); }
}

test('a request is sent on with the key only: no cookie or other browser header, and no redirect is followed', async () => {
  const sent: Sent[] = [];
  await serve(openwecProxy('test-key', fake(sent)), async base => {
    const r = await fetch(`${base}/sessions/900/laps/007?page=1`, { headers: { Cookie: 'apex_session=secret', 'Sec-Fetch-Site': 'same-origin' } });
    assert.deepEqual([r.status, await r.json()], [200, [{ id: 1 }]]);
    assert.equal(r.headers.get('x-api-key'), null);
  });
  assert.equal(sent[0].url, 'https://api.openwec.com/api/v1/sessions/900/laps/007?page=1');
  assert.deepEqual([sent[0].init.headers, sent[0].init.redirect], [{ 'X-API-Key': 'test-key' }, 'error']);
});

test('OpenWEC errors keep their status, and a failed request never shows the key', async () => {
  await serve(openwecProxy('test-key', fake([], () => new Response('{"detail":"slow down"}', { status: 429 }))), async base => {
    const r = await fetch(`${base}/series`);
    assert.deepEqual([r.status, await r.json()], [429, { detail: 'slow down' }]);
  });
  await serve(openwecProxy('test-key', fake([], () => { throw new Error('invalid header test-key'); })), async base => {
    const r = await fetch(`${base}/series`);
    assert.equal(r.status, 502);
    assert.doesNotMatch(await r.text(), /test-key/);
  });
});

test('other websites, other methods and paths outside the API are refused, and nothing is sent', async () => {
  const sent: Sent[] = [];
  await serve(openwecProxy('test-key', fake(sent)), async base => {
    for (const site of ['cross-site', 'same-site', 'none']) assert.equal((await fetch(`${base}/series`, { headers: { 'Sec-Fetch-Site': site } })).status, 403, site);
    assert.equal((await fetch(`${base}/series`, { method: 'POST' })).status, 404);
  });
  // fetch() resolves ".." itself, so a raw path and another computer's address need a request made by hand.
  const call = async (url: string, remoteAddress: string) => {
    let status = 0;
    const res = { writeHead(s: number) { status = s; return this; }, end() { return this; }, on() { return this; } };
    await openwecProxy('test-key', fake(sent))({ method: 'GET', url, headers: {}, socket: { remoteAddress } } as unknown as IncomingMessage, res as unknown as ServerResponse);
    return status;
  };
  assert.equal(await call('/../admin/keys', '127.0.0.1'), 404);
  assert.equal(await call('/%2e%2e/admin/keys', '127.0.0.1'), 404);
  for (const address of ['192.168.0.12', '::ffff:192.168.0.12', '10.127.0.1', 'fe80::1']) assert.equal(await call('/series', address), 403, address);
  assert.deepEqual(sent, []);
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(await call('/series', address), 200, address);
});

test('without a usable key nothing is sent: OpenWEC is never called anonymously', async () => {
  const sent: Sent[] = [];
  for (const key of [undefined, '', 'abc\u001b[D']) {
    await serve(openwecProxy(key, fake(sent)), async base => assert.equal((await fetch(`${base}/series`)).status, 401));
  }
  assert.deepEqual(sent, []);
});
