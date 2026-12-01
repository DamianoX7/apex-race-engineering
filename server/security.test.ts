// Cloud Security 2.0 tests (APEX 0.7) against a real HTTP server with in-memory or temporary databases.
// Synthetic accounts and data only. Local tests: they do not show production security.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APP_CSP, createApp, type Config } from './app.ts';
import { backupDatabase, openDb, verifyAudit } from './db.ts';
import { sha256hex } from './auth.ts';

const servers: Server[] = [];
after(() => { for (const s of servers) s.close(); });
const PW = 'correct horse battery';

async function start(over: Partial<Config> = {}, dbPath = ':memory:') {
  const db = openDb(dbPath);
  const server = createServer(createApp({ db, origins: ['http://app.test'], ...over }));
  servers.push(server);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, o: { token?: string; cookie?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { ...o.headers };
    if (o.token) headers.Authorization = `Bearer ${o.token}`;
    if (o.cookie) headers.Cookie = o.cookie;
    if ((o.body !== undefined || o.raw !== undefined) && !Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, text, headers: res.headers };
  };
  const register = async (email: string) => {
    const r = await call('POST', '/api/auth/register', { body: { email, password: PW } });
    return { token: r.data.token as string, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0], setCookie: r.headers.get('set-cookie') ?? '' };
  };
  return { db, base, call, register };
}
const rec = (o: object) => { const body = JSON.stringify(o); return { body, hash: sha256hex(body), schema: 2 }; };

test('session cookie: HttpOnly, SameSite=Strict, path /api; Secure except for loopback HTTP; works without a token', async () => {
  const s = await start();
  const u = await s.register('cookie@example.test');
  assert.match(u.setCookie, /^apex_session=[A-Za-z0-9_-]+; Path=\/api; HttpOnly; SameSite=Strict; Max-Age=\d+$/, 'no Secure flag on http://127.0.0.1 (development)');
  assert.equal((await s.call('GET', '/api/auth/session', { cookie: u.cookie })).status, 200);
  const prox = await start({ trustProxy: true });
  const r = await prox.call('POST', '/api/auth/register', { body: { email: 'p@example.test', password: PW }, headers: { 'X-Forwarded-Proto': 'https' } });
  assert.match(r.headers.get('set-cookie') ?? '', /; Secure$/);
});

test('CSRF: cookie-authenticated changes need the X-APEX-CSRF header; bearer tokens do not; JSON bodies only', async () => {
  const s = await start();
  const u = await s.register('csrf@example.test');
  const put = (o: object) => s.call('PUT', '/api/records/report/r1', { body: { baseVersion: 0, ...rec({ a: 1 }) }, ...o });
  const refused = await put({ cookie: u.cookie });
  assert.equal(refused.status, 403);
  assert.equal(refused.data.error.code, 'csrf');
  assert.equal((await put({ cookie: u.cookie, headers: { 'X-APEX-CSRF': '1' } })).status, 200);
  assert.equal((await s.call('GET', '/api/records', { cookie: u.cookie })).status, 200, 'reads need no header');
  assert.equal((await s.call('PUT', '/api/records/report/r2', { token: u.token, body: { baseVersion: 0, ...rec({ b: 1 }) } })).status, 200);
  const form = await s.call('POST', '/api/auth/login', { raw: `email=csrf@example.test&password=${PW}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.status, 415, 'a cross-site form post is refused');
  assert.equal((await s.call('POST', '/api/backups', { token: u.token, raw: '{"format":"apex-engineering-backup"}', headers: { 'Content-Type': 'text/plain' } })).status, 415);
  const pre = await s.call('OPTIONS', '/api/records/report/r1', { headers: { Origin: 'http://app.test', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'x-apex-csrf' } });
  assert.match(pre.headers.get('access-control-allow-headers') ?? '', /X-APEX-CSRF/);
  assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');
});

test('logout clears the cookie and the session can’t be reused; another user’s cookie never reaches your data', async () => {
  const s = await start();
  const a = await s.register('a@example.test'), b = await s.register('b@example.test');
  await s.call('PUT', '/api/records/config/c1', { token: a.token, body: { baseVersion: 0, ...rec({ a: 1 }) } });
  assert.equal((await s.call('GET', '/api/records/config/c1', { cookie: b.cookie })).status, 404);
  const out = await s.call('POST', '/api/auth/logout', { cookie: a.cookie, headers: { 'X-APEX-CSRF': '1' } });
  assert.equal(out.status, 204);
  assert.match(out.headers.get('set-cookie') ?? '', /apex_session=; .*Max-Age=0/);
  assert.equal((await s.call('GET', '/api/records', { cookie: a.cookie })).status, 401, 'old cookie refused');
  assert.equal((await s.call('GET', '/api/records', { token: a.token })).status, 401, 'same session as a token: refused too');
});

test('password change: current password required, every session ends, the caller gets a new one (rotation)', async () => {
  const s = await start();
  const u = await s.register('rot@example.test');
  const other = (await s.call('POST', '/api/auth/login', { body: { email: 'rot@example.test', password: PW } })).data.token as string;
  assert.equal((await s.call('POST', '/api/auth/password', { token: u.token, body: { current: 'wrong password 123', password: 'a new long password' } })).status, 401);
  const r = await s.call('POST', '/api/auth/password', { token: u.token, body: { current: PW, password: 'a new long password' } });
  assert.equal(r.status, 200);
  assert.notEqual(r.data.token, u.token);
  assert.match(r.headers.get('set-cookie') ?? '', /^apex_session=/);
  for (const t of [u.token, other]) assert.equal((await s.call('GET', '/api/auth/session', { token: t })).status, 401);
  assert.equal((await s.call('GET', '/api/auth/session', { token: r.data.token })).status, 200);
  assert.equal((await s.call('POST', '/api/auth/login', { body: { email: 'rot@example.test', password: PW } })).status, 401);
  const audit = (await s.call('GET', '/api/audit', { token: r.data.token })).data.entries.map((e: { action: string }) => e.action);
  assert.ok(audit.includes('password-changed'));
});

test('malformed and oversized requests are refused without side effects; the API rate limit applies', async () => {
  const s = await start({ maxBackupBody: 1000, apiLimit: [40, 60_000] });
  const u = await s.register('bad@example.test');
  for (const body of [[], 'text', { email: 5, password: PW }, { email: 'x@example.test', password: 12345678901234 }]) assert.equal((await s.call('POST', '/api/auth/register', { body })).status, 400, JSON.stringify(body));
  assert.equal((await s.call('PUT', '/api/records/report/r1', { token: u.token, body: { baseVersion: 0, body: { not: 'a string' }, hash: 'x', schema: 2 } })).status, 400);
  assert.equal((await s.call('PUT', '/api/records/report/a%2Fb', { token: u.token, body: { baseVersion: 0, ...rec({}) } })).status, 400);
  assert.equal((await s.call('POST', '/api/backups', { token: u.token, raw: JSON.stringify({ format: 'apex-engineering-backup', pad: 'x'.repeat(2000) }) })).status, 413);
  assert.deepEqual((await s.call('GET', '/api/records', { token: u.token })).data.records, []);
  let limited = 0;
  for (let i = 0; i < 40; i++) if ((await s.call('GET', '/api/health')).status === 429) limited++;
  assert.ok(limited > 0, 'requests beyond the per-address limit get 429');
});

test('concurrent writes with the same base version: exactly one wins, the others get a conflict', async () => {
  const s = await start();
  const u = await s.register('race@example.test');
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => s.call('PUT', '/api/records/report/r1', { token: u.token, body: { baseVersion: 0, ...rec({ device: i }) } })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, ...Array(9).fill(409)]);
  const rows = s.db.prepare('SELECT version FROM records').all() as { version: number }[];
  assert.deepEqual(rows.map(r => r.version), [1]);
});

test('audit log hash chain: verifies, survives account deletion, detects edits and removed entries', async () => {
  const s = await start();
  const u = await s.register('chain@example.test');
  await s.call('POST', '/api/auth/login', { body: { email: 'chain@example.test', password: 'wrong password 123' } });
  await s.call('DELETE', '/api/account', { token: u.token, body: { password: PW } });
  assert.deepEqual(verifyAudit(s.db), { ok: true, entries: 3, firstBad: null });
  s.db.exec("UPDATE audit SET action = 'login' WHERE seq = 2");
  assert.deepEqual(verifyAudit(s.db).firstBad, 2);
  s.db.exec("UPDATE audit SET action = 'login-failed' WHERE seq = 2");
  assert.equal(verifyAudit(s.db).ok, true);
  s.db.exec('DELETE FROM audit WHERE seq = 2');
  assert.equal(verifyAudit(s.db).ok, false);
});

test('database backup (online) and restore keep accounts, sessions, records and the audit chain', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apex-db-'));
  const s = await start({}, join(dir, 'live.db'));
  const u = await s.register('bk@example.test');
  await s.call('PUT', '/api/records/report/r1', { token: u.token, body: { baseVersion: 0, ...rec({ kept: true }) } });
  const pages = await backupDatabase(s.db, join(dir, 'copy.db'));
  assert.ok(pages > 0);
  const restored = await start({}, join(dir, 'copy.db'));
  const login = await restored.call('POST', '/api/auth/login', { body: { email: 'bk@example.test', password: PW } });
  assert.equal(login.status, 200);
  assert.equal(JSON.parse((await restored.call('GET', '/api/records/report/r1', { token: login.data.token })).data.body).kept, true);
  assert.equal(verifyAudit(restored.db).ok, true);
});

test('a 0.6 database is upgraded: audit hash columns added and existing entries chained', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apex-06-'));
  const old = new DatabaseSync(join(dir, 'old.db'));
  old.exec("CREATE TABLE audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, at TEXT NOT NULL, action TEXT NOT NULL, detail TEXT); INSERT INTO audit (user_id, at, action, detail) VALUES ('u1', '2026-11-19T00:00:00Z', 'register', NULL), ('u1', '2026-11-19T00:01:00Z', 'backup-uploaded', 'b1');");
  old.close();
  const db = openDb(join(dir, 'old.db'));
  assert.deepEqual(verifyAudit(db), { ok: true, entries: 2, firstBad: null });
});

test('serving the app from the same origin: CSP and frame headers on HTML, immutable assets, no path traversal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apex-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>APEX</title>');
  writeFileSync(join(dir, 'assets', 'app-1234.js'), 'console.log(1)');
  const s = await start({ staticDir: dir });
  const html = await s.call('GET', '/');
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('content-security-policy'), APP_CSP);
  assert.equal(html.headers.get('x-frame-options'), 'DENY');
  assert.match(html.headers.get('content-type') ?? '', /text\/html/);
  const js = await s.call('GET', '/assets/app-1234.js');
  assert.match(js.headers.get('cache-control') ?? '', /immutable/);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  for (const p of ['/..%2Fserver%2Fdb.ts', '/%2e%2e/%2e%2e/etc/passwd', '/%E0%A4%A', '/missing.js']) assert.equal((await s.call('GET', p)).status, 404, p);
  assert.equal((await s.call('GET', '/api/health')).data.ok, true, 'the API still answers');
  const same = await s.call('POST', '/api/auth/register', { body: { email: 'same@example.test', password: PW }, headers: { Origin: s.base } });
  assert.equal(same.status, 201, 'requests from the server’s own origin need no allow-list entry');
});

test('0.7: no cookie on cross-site requests (Sec-Fetch-Site), which browsers reject; same-site and non-browser clients get it', async () => {
  const s = await start();
  const cross = { 'Sec-Fetch-Site': 'cross-site' };
  const r = await s.call('POST', '/api/auth/register', { body: { email: 'cross@example.test', password: PW }, headers: cross });
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal((await s.call('GET', '/api/auth/session', { token: r.data.token })).status, 200, 'the token works without the cookie');
  assert.equal((await s.call('POST', '/api/auth/logout', { token: r.data.token, headers: cross })).headers.get('set-cookie'), null);
  const same = await s.call('POST', '/api/auth/login', { body: { email: 'cross@example.test', password: PW }, headers: { 'Sec-Fetch-Site': 'same-origin' } });
  assert.match(same.headers.get('set-cookie') ?? '', /^apex_session=[A-Za-z0-9_-]+;/);
  assert.match((await s.call('POST', '/api/auth/login', { body: { email: 'cross@example.test', password: PW } })).headers.get('set-cookie') ?? '', /^apex_session=/, 'no header: cookie as before');
});

test('0.8 NDJSON backups: a v3 file is stored byte for byte; damaged or foreign NDJSON is refused and nothing is stored', async () => {
  const s = await start();
  const u = await s.register('ndjson@example.test');
  const nd = { 'Content-Type': 'application/x-ndjson' };
  const header = { format: 'apex-engineering-backup', formatVersion: 3, layout: 'ndjson', appVersion: '0.8.0', createdAt: '2026-11-20T00:00:00.000Z', scope: 'complete', chunkChars: 3145728 };
  const good = `${JSON.stringify(header)}\n{"t":"end","lines":1,"checksum":"x","manifest":{}}\n`;
  for (const raw of ['not json\n{"t":"end"}\n', `${JSON.stringify({ ...header, layout: undefined })}\n{"t":"end"}\n`, '{"hello":1}\n{"t":"end"}\n'])
    assert.equal((await s.call('POST', '/api/backups', { token: u.token, raw, headers: nd })).status, 400, raw.slice(0, 40));
  assert.deepEqual((await s.call('GET', '/api/backups', { token: u.token })).data.backups, []);
  const up = await s.call('POST', '/api/backups', { token: u.token, raw: good, headers: nd });
  assert.equal(up.status, 201);
  assert.equal(up.data.backup.formatVersion, 3);
  assert.equal((await s.call('GET', `/api/backups/${up.data.backup.id}`, { token: u.token })).text, good);
  const other = await s.register('other-ndjson@example.test');
  assert.equal((await s.call('GET', `/api/backups/${up.data.backup.id}`, { token: other.token })).status, 404, 'another account cannot read it');
});
