// Cloud server tests against a real HTTP server on an ephemeral port with an in-memory database.
// Synthetic accounts and synthetic records only; no real user data.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, type Config } from './app.ts';
import { openDb, verifyAudit, type Db } from './db.ts';
import { issueResetCode, sha256hex } from './auth.ts';

const ORIGIN = 'http://app.test';
const servers: Server[] = [];
after(() => { for (const s of servers) s.close(); });

async function start(over: Partial<Config> = {}) {
  const db = openDb(':memory:');
  let clock = Date.parse('2026-11-19T12:00:00Z');
  const server = createServer(createApp({ db, origins: [ORIGIN], now: () => clock, ...over }));
  servers.push(server);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, opts: { token?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    // Like the real client: request bodies are declared JSON unless a test sets the header itself.
    if ((opts.body !== undefined || opts.raw !== undefined) && !Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)) });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, text, headers: res.headers };
  };
  const register = async (email: string, password = 'correct horse battery') => (await call('POST', '/api/auth/register', { body: { email, password } })).data.token as string;
  return { db, call, register, tick: (ms: number) => { clock += ms; } };
}

const rec = (body: object) => { const s = JSON.stringify(body); return { body: s, hash: sha256hex(s), schema: 2 }; };
const rows = (db: Db, sql: string, ...p: string[]) => (db.prepare(sql).get(...p) as { n: number }).n;

test('register, session, generic login failure, login and logout', async () => {
  const s = await start();
  const reg = await s.call('POST', '/api/auth/register', { body: { email: 'Driver@Example.test', password: 'correct horse battery' } });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.email, 'driver@example.test');
  assert.equal((await s.call('GET', '/api/auth/session', { token: reg.data.token })).data.user.email, 'driver@example.test');
  const dup = await s.call('POST', '/api/auth/register', { body: { email: 'driver@example.test', password: 'another long password' } });
  assert.equal(dup.status, 409);
  const wrong = await s.call('POST', '/api/auth/login', { body: { email: 'driver@example.test', password: 'wrong password 123' } });
  const unknown = await s.call('POST', '/api/auth/login', { body: { email: 'nobody@example.test', password: 'wrong password 123' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.data, unknown.data, 'same answer for a wrong password and an unknown account');
  const login = await s.call('POST', '/api/auth/login', { body: { email: 'driver@example.test', password: 'correct horse battery' } });
  assert.equal(login.status, 200);
  assert.equal((await s.call('POST', '/api/auth/logout', { token: login.data.token })).status, 204);
  assert.equal((await s.call('GET', '/api/auth/session', { token: login.data.token })).status, 401);
  assert.equal((await s.call('GET', '/api/auth/session', { token: reg.data.token })).status, 200, 'other sessions stay valid');
  assert.equal((await s.call('GET', '/api/records')).status, 401, 'no token, no data');
  assert.equal((await s.call('POST', '/api/auth/register', { body: { email: 'x@example.test', password: 'short' } })).data.error.code, 'weak-password');
  assert.equal((await s.call('POST', '/api/auth/register', { body: { email: 'not-an-email', password: 'long enough password' } })).status, 400);
  assert.equal((await s.call('POST', '/api/auth/register', { raw: '{bad json', headers: { 'Content-Type': 'application/json' } })).data.error.code, 'invalid-json');
});

test('sessions expire after the idle period and never outlive the absolute limit', async () => {
  const s = await start({ sessionIdleMs: 60 * 60_000, sessionMaxMs: 3 * 60 * 60_000 });
  const token = await s.register('idle@example.test');
  s.tick(59 * 60_000);
  assert.equal((await s.call('GET', '/api/auth/session', { token })).status, 200, 'used within the idle period: extended');
  s.tick(59 * 60_000);
  assert.equal((await s.call('GET', '/api/auth/session', { token })).status, 200);
  s.tick(59 * 60_000);
  const late = await s.call('GET', '/api/auth/session', { token });
  assert.equal(late.status, 200);
  assert.ok(Date.parse(late.data.expiresAt) <= Date.parse('2026-11-19T15:00:00Z'), 'capped at the absolute limit');
  s.tick(61 * 60_000);
  const expired = await s.call('GET', '/api/auth/session', { token });
  assert.equal(expired.status, 401);
  assert.equal(expired.data.error.code, 'session-expired');
});

test('users only ever see their own records and backups', async () => {
  const s = await start();
  const a = await s.register('a@example.test'), b = await s.register('b@example.test');
  assert.equal((await s.call('PUT', '/api/records/report/r1', { token: a, body: { baseVersion: 0, ...rec({ title: 'A' }) } })).status, 200);
  const backup = await s.call('POST', '/api/backups?label=mine', { token: a, raw: JSON.stringify({ format: 'apex-engineering-backup', formatVersion: 2 }) });
  assert.equal(backup.status, 201);
  const id = backup.data.backup.id;
  assert.equal((await s.call('GET', '/api/records/report/r1', { token: b })).status, 404);
  assert.equal((await s.call('PUT', '/api/records/report/r1', { token: b, body: { baseVersion: 1, ...rec({ title: 'B' }) } })).status, 409, 'B has no r1: version 1 does not exist for B');
  assert.equal((await s.call('DELETE', '/api/records/report/r1?baseVersion=1', { token: b })).status, 404);
  assert.equal((await s.call('GET', `/api/backups/${id}`, { token: b })).status, 404);
  assert.equal((await s.call('DELETE', `/api/backups/${id}`, { token: b })).status, 404);
  assert.deepEqual((await s.call('GET', '/api/records', { token: b })).data.records, []);
  assert.deepEqual((await s.call('GET', '/api/backups', { token: b })).data.backups, []);
  // Same id, separate namespace.
  assert.equal((await s.call('PUT', '/api/records/report/r1', { token: b, body: { baseVersion: 0, ...rec({ title: 'B' }) } })).status, 200);
  assert.equal(JSON.parse((await s.call('GET', '/api/records/report/r1', { token: a })).data.body).title, 'A');
});

test('versioned records: conflicts, tombstones, resurrection and content hashes', async () => {
  const s = await start();
  const t = await s.register('v@example.test');
  const v1 = await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 0, ...rec({ n: 1 }) } });
  assert.equal(v1.data.record.version, 1);
  const stale = await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 0, ...rec({ n: 2 }) } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.current.version, 1, 'the conflict answer carries the current cloud header');
  assert.equal((await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 1, ...rec({ n: 2 }) } })).data.record.version, 2);
  assert.equal((await s.call('DELETE', '/api/records/config/c1?baseVersion=1', { token: t })).status, 409);
  const del = await s.call('DELETE', '/api/records/config/c1?baseVersion=2', { token: t });
  assert.deepEqual([del.data.record.version, del.data.record.deleted, del.data.record.hash], [3, true, null]);
  const gone = await s.call('GET', '/api/records/config/c1', { token: t });
  assert.deepEqual([gone.data.record.deleted, gone.data.body], [true, null]);
  assert.equal((await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 3, ...rec({ n: 3 }) } })).data.record.version, 4);
  const bad = rec({ n: 4 });
  assert.equal((await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 4, ...bad, hash: sha256hex('other') } })).data.error.code, 'hash-mismatch');
  assert.equal((await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 4, body: 'not json', hash: sha256hex('not json'), schema: 2 } })).data.error.code, 'invalid-json');
  assert.equal((await s.call('PUT', '/api/records/secret/x', { token: t, body: { baseVersion: 0, ...rec({}) } })).status, 400, 'unknown record types refused');
  assert.equal((await s.call('PUT', '/api/records/config/c1', { token: t, body: { baseVersion: 4, ...rec({ n: 1 }), schema: 0 } })).status, 400);
});

test('request size limit, per-user quota and rate limiting', async () => {
  const s = await start({ maxRecordBody: 2048, userQuota: 3000, authLimit: [3, 60_000] });
  const t = await s.register('q@example.test');
  const big = rec({ pad: 'x'.repeat(4000) });
  assert.equal((await s.call('PUT', '/api/records/report/big', { token: t, body: { baseVersion: 0, ...big } })).status, 413);
  for (let i = 0; i < 2; i++) assert.equal((await s.call('PUT', `/api/records/report/r${i}`, { token: t, body: { baseVersion: 0, ...rec({ pad: 'y'.repeat(1200) }) } })).status, 200);
  const full = await s.call('PUT', '/api/records/report/r9', { token: t, body: { baseVersion: 0, ...rec({ pad: 'z'.repeat(1200) }) } });
  assert.equal(full.status, 507);
  assert.equal(full.data.error.code, 'quota-exceeded');
  // Replacing a record only counts the difference.
  assert.equal((await s.call('PUT', '/api/records/report/r0', { token: t, body: { baseVersion: 1, ...rec({ pad: 'w'.repeat(1200) }) } })).status, 200);
  const usage = (await s.call('GET', '/api/usage', { token: t })).data;
  assert.deepEqual([usage.records, usage.quotaBytes], [2, 3000]);
  // register used one auth request; two more are allowed, then 429.
  for (let i = 0; i < 2; i++) await s.call('POST', '/api/auth/login', { body: { email: 'q@example.test', password: 'wrong password 123' } });
  const limited = await s.call('POST', '/api/auth/login', { body: { email: 'q@example.test', password: 'correct horse battery' } });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});

test('CORS: only configured origins; HTTPS can be required behind a proxy', async () => {
  const s = await start();
  const pre = await s.call('OPTIONS', '/api/records', { headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'PUT' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
  const evil = await s.call('GET', '/api/health', { headers: { Origin: 'https://evil.test' } });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  assert.equal((await s.call('GET', '/api/health')).data.ok, true);
  const h = await start({ requireHttps: true, trustProxy: true });
  assert.equal((await h.call('GET', '/api/health')).status, 403);
  const ok = await h.call('GET', '/api/health', { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('strict-transport-security') ?? '', /max-age/);
});

test('backups: only APEX backups accepted, stored byte-for-byte with their hash, deletable', async () => {
  const s = await start();
  const t = await s.register('bk@example.test');
  assert.equal((await s.call('POST', '/api/backups', { token: t, raw: JSON.stringify({ hello: 1 }) })).data.error.code, 'not-a-backup');
  const text = JSON.stringify({ format: 'apex-engineering-backup', formatVersion: 2, appVersion: '0.6.0', contents: { reports: [{ id: 'r', title: 'Ünïcode ✓' }] } });
  const up = await s.call('POST', '/api/backups?label=%E2%9C%93%20weekly', { token: t, raw: text });
  assert.equal(up.status, 201);
  assert.equal(up.data.backup.sha256, sha256hex(Buffer.from(text)));
  assert.equal(up.data.backup.label, '✓ weekly');
  const list = (await s.call('GET', '/api/backups', { token: t })).data.backups;
  assert.deepEqual(list.map((b: { appVersion: string; formatVersion: number }) => [b.appVersion, b.formatVersion]), [['0.6.0', 2]]);
  const down = await s.call('GET', `/api/backups/${up.data.backup.id}`, { token: t });
  assert.equal(down.text, text);
  assert.equal(down.headers.get('x-content-sha256'), up.data.backup.sha256);
  assert.equal((await s.call('DELETE', `/api/backups/${up.data.backup.id}`, { token: t })).status, 204);
  assert.equal((await s.call('GET', `/api/backups/${up.data.backup.id}`, { token: t })).status, 404);
});

test('account deletion removes every row of the user; deleting cloud data keeps the account', async () => {
  const s = await start();
  const t = await s.register('del@example.test');
  await s.call('PUT', '/api/records/report/r1', { token: t, body: { baseVersion: 0, ...rec({ a: 1 }) } });
  await s.call('POST', '/api/backups', { token: t, raw: JSON.stringify({ format: 'apex-engineering-backup' }) });
  assert.equal((await s.call('DELETE', '/api/data', { token: t, body: { password: 'wrong password 123' } })).status, 401);
  assert.equal((await s.call('DELETE', '/api/data', { token: t, body: { password: 'correct horse battery' } })).status, 204);
  assert.deepEqual((await s.call('GET', '/api/records', { token: t })).data.records, []);
  assert.equal((await s.call('GET', '/api/auth/session', { token: t })).status, 200, 'account and session kept');
  await s.call('PUT', '/api/records/report/r2', { token: t, body: { baseVersion: 0, ...rec({ a: 2 }) } });
  assert.equal((await s.call('DELETE', '/api/account', { token: t, body: { password: 'wrong password 123' } })).status, 401);
  assert.equal((await s.call('DELETE', '/api/account', { token: t, body: { password: 'correct horse battery' } })).status, 204);
  assert.equal((await s.call('GET', '/api/auth/session', { token: t })).status, 401);
  assert.equal((await s.call('POST', '/api/auth/login', { body: { email: 'del@example.test', password: 'correct horse battery' } })).status, 401);
  for (const table of ['users', 'sessions', 'records', 'backups', 'reset_codes']) assert.equal(rows(s.db, `SELECT COUNT(*) AS n FROM ${table}`), 0, table);
  // 0.7: audit entries stay for the hash chain but no longer name the account or carry details.
  assert.equal(rows(s.db, 'SELECT COUNT(*) AS n FROM audit WHERE user_id IS NOT NULL OR detail IS NOT NULL'), 0);
  assert.equal((s.db.prepare('SELECT action FROM audit ORDER BY seq DESC LIMIT 1').get() as { action: string }).action, 'account-deleted');
  assert.equal(verifyAudit(s.db).ok, true);
});

test('password reset: one-time operator code, expiry, all sessions revoked', async () => {
  const s = await start();
  const t = await s.register('reset@example.test');
  const code = issueResetCode(s.db, 'reset@example.test', Date.parse('2026-11-19T12:00:00Z'))!;
  assert.equal(issueResetCode(s.db, 'nobody@example.test'), null);
  assert.equal((await s.call('POST', '/api/auth/reset', { body: { email: 'reset@example.test', code: 'wrong', password: 'a brand new password' } })).status, 400);
  assert.equal((await s.call('POST', '/api/auth/reset', { body: { email: 'reset@example.test', code, password: 'a brand new password' } })).status, 204);
  assert.equal((await s.call('GET', '/api/auth/session', { token: t })).status, 401, 'old sessions revoked');
  assert.equal((await s.call('POST', '/api/auth/login', { body: { email: 'reset@example.test', password: 'correct horse battery' } })).status, 401);
  assert.equal((await s.call('POST', '/api/auth/login', { body: { email: 'reset@example.test', password: 'a brand new password' } })).status, 200);
  assert.equal((await s.call('POST', '/api/auth/reset', { body: { email: 'reset@example.test', code, password: 'yet another password' } })).status, 400, 'codes work once');
  const late = issueResetCode(s.db, 'reset@example.test', Date.parse('2026-11-19T12:00:00Z'))!;
  s.tick(31 * 60_000);
  assert.equal((await s.call('POST', '/api/auth/reset', { body: { email: 'reset@example.test', code: late, password: 'yet another password' } })).status, 400, 'codes expire after 30 minutes');
});

test('audit log records sensitive operations without secrets; the database stores only hashes', async () => {
  const s = await start();
  const t = await s.register('audit@example.test');
  await s.call('POST', '/api/auth/login', { body: { email: 'audit@example.test', password: 'wrong password 123' } });
  await s.call('PUT', '/api/records/report/r1', { token: t, body: { baseVersion: 0, ...rec({ a: 1 }) } });
  await s.call('DELETE', '/api/records/report/r1?baseVersion=1', { token: t });
  const entries = (await s.call('GET', '/api/audit', { token: t })).data.entries;
  assert.deepEqual(entries.map((e: { action: string }) => e.action), ['record-deleted', 'login-failed', 'register']);
  const dump = JSON.stringify([s.db.prepare('SELECT * FROM audit').all(), s.db.prepare('SELECT * FROM sessions').all(), s.db.prepare('SELECT * FROM users').all()]);
  assert.ok(!dump.includes(t), 'no session token stored');
  assert.ok(!dump.includes('correct horse battery') && !dump.includes('wrong password'), 'no password stored or logged');
  assert.match(dump, /scrypt\$32768\$8\$1\$/);
});

test('request log lines carry no tokens, bodies or addresses; server errors stay generic', async () => {
  const lines: string[] = [];
  const s = await start({ log: l => lines.push(l) });
  const t = await s.register('log@example.test');
  await s.call('PUT', '/api/records/report/r1', { token: t, body: { baseVersion: 0, ...rec({ secretNote: 'do-not-log' }) } });
  s.db.close();
  const broken = await s.call('GET', '/api/records', { token: t });
  assert.equal(broken.status, 500);
  assert.equal(broken.data.error.code, 'server-error');
  const all = lines.join('\n');
  assert.ok(!all.includes(t) && !all.includes('do-not-log') && !all.includes('127.0.0.1') && !all.includes('log@example.test'));
  assert.match(all, /PUT put-record 200/);
});
