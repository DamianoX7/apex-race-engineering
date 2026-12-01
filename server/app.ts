// Request handler of the optional APEX cloud server: accounts, versioned records for synchronisation, backups,
// usage and an audit log. Node built-ins only. Every user-data query is filtered by the authenticated user's id;
// another user's items answer 404, never 403, so their existence is not revealed.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { appendAudit, transaction, type Db } from './db.ts';
import { DUMMY_HASH, hashPassword, newToken, sha256hex, verifyPassword } from './auth.ts';

export const SERVER_VERSION = '1.0.0';
export const COOKIE = 'apex_session';
/** Content-Security-Policy for the app when this server also serves it (same origin, so cookies work everywhere). */
export const APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; " +
  "connect-src 'self' https://api.openf1.org https://api.jolpi.ca https://api.multiviewer.app; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
export const RECORD_TYPES = ['report', 'config', 'dataset'] as const;

export type Config = {
  db: Db;
  /** Browser origins allowed to call the API (CORS). Requests from any other origin are refused. */
  origins: string[];
  /** Refuse requests that did not arrive over HTTPS (set behind a TLS-terminating proxy, with trustProxy). */
  requireHttps?: boolean;
  /** Read the client address and protocol from X-Forwarded-For / X-Forwarded-Proto. Only behind your own proxy. */
  trustProxy?: boolean;
  maxAuthBody?: number; maxRecordBody?: number; maxBackupBody?: number;
  /** Cloud storage per user (records + backups), bytes. */
  userQuota?: number;
  sessionIdleMs?: number; sessionMaxMs?: number;
  /** [requests, window ms]: authentication endpoints per client address, and all API calls per client address. */
  authLimit?: [number, number]; apiLimit?: [number, number];
  now?: () => number;
  /** One line per request: method, route, status, duration. Never bodies, tokens or addresses. */
  log?: (line: string) => void;
  /** Serve the built app (dist/) from this origin, so session cookies are first-party for every browser. */
  staticDir?: string;
};

class HttpError extends Error {
  status: number; code: string; extra: Record<string, unknown>; retryAfter?: number;
  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}, retryAfter?: number) {
    super(message);
    this.status = status; this.code = code; this.extra = extra; this.retryAfter = retryAfter;
  }
}

type Header = { type: string; id: string; version: number; hash: string | null; schema: number; deleted: boolean; updatedAt: string; bytes: number };
type Row = { type: string; id: string; version: number; hash: string | null; schema: number; deleted: number; updated_at: string; bytes: number };
const header = (r: Row): Header => ({ type: r.type, id: r.id, version: r.version, hash: r.hash, schema: r.schema, deleted: !!r.deleted, updatedAt: r.updated_at, bytes: r.bytes });

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const HEX64 = /^[0-9a-f]{64}$/;

function limiter(max: number, windowMs: number, now: () => number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string) => {
    const t = now();
    let h = hits.get(key);
    if (!h || h.reset <= t) {
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
      h = { n: 0, reset: t + windowMs };
      hits.set(key, h);
    }
    if (++h.n > max) throw new HttpError(429, 'rate-limited', 'Too many requests. Try again later.', {}, Math.ceil((h.reset - t) / 1000));
  };
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  if (Number(req.headers['content-length'] ?? 0) > limit) return Promise.reject(new HttpError(413, 'too-large', `The request is larger than the server accepts (${limit} bytes).`));
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) { req.removeAllListeners('data'); reject(new HttpError(413, 'too-large', `The request is larger than the server accepts (${limit} bytes).`)); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const json = (buf: Buffer): Record<string, unknown> => {
  try {
    const v = JSON.parse(buf.toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* fall through */ }
  throw new HttpError(400, 'invalid-json', 'The request body is not a JSON object.');
};
const str = (v: unknown, name: string, max = 1024) => {
  if (typeof v !== 'string' || !v.length || v.length > max) throw new HttpError(400, 'invalid-input', `Missing or invalid field: ${name}.`);
  return v;
};

export function createApp(cfg: Config) {
  const { db } = cfg;
  const now = cfg.now ?? Date.now;
  const maxAuth = cfg.maxAuthBody ?? 16 * 1024, maxRecord = cfg.maxRecordBody ?? 25 * 1024 * 1024, maxBackup = cfg.maxBackupBody ?? 100 * 1024 * 1024;
  const quota = cfg.userQuota ?? 500 * 1024 * 1024;
  const idleMs = cfg.sessionIdleMs ?? 7 * 86_400_000, maxMs = cfg.sessionMaxMs ?? 30 * 86_400_000;
  const authLimit = limiter(...(cfg.authLimit ?? [20, 15 * 60_000]), now), apiLimit = limiter(...(cfg.apiLimit ?? [600, 60_000]), now);
  const iso = () => new Date(now()).toISOString();
  const audit = (userId: string | null, action: string, detail: string | null = null) => appendAudit(db, userId, iso(), action, detail);

  function newSession(userId: string) {
    const token = newToken(), t = now(), expiresAt = t + idleMs;
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').run(userId, t);
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?)').run(sha256hex(token), userId, t, t, expiresAt);
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  type User = { id: string; email: string; tokenHash: string; expiresAt: number; via: 'bearer' | 'cookie' };
  const cookieToken = (req: IncomingMessage) => (req.headers.cookie ?? '').split(';').map(c => c.trim().split('=')).find(([k]) => k === COOKIE)?.[1] ?? null;
  function authenticate(req: IncomingMessage): User {
    const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(req.headers.authorization ?? ''), fromCookie = cookieToken(req);
    const token = m?.[1] ?? (fromCookie && /^[A-Za-z0-9_-]{20,200}$/.test(fromCookie) ? fromCookie : null);
    if (!token) throw new HttpError(401, 'unauthorized', 'Sign in to use cloud storage.');
    // CSRF: a cookie is sent automatically, so changes made with it need a header no other site can add without CORS approval.
    if (!m && !['GET', 'HEAD'].includes(req.method ?? '') && req.headers['x-apex-csrf'] !== '1') throw new HttpError(403, 'csrf', 'The request was refused (missing request header).');
    const th = sha256hex(token);
    const s = db.prepare('SELECT s.user_id, s.created_at, s.last_seen, s.expires_at, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').get(th) as
      { user_id: string; created_at: number; last_seen: number; expires_at: number; email: string } | undefined;
    if (!s) throw new HttpError(401, 'unauthorized', 'Sign in to use cloud storage.');
    const t = now();
    if (s.expires_at <= t) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(th);
      throw new HttpError(401, 'session-expired', 'Your session has expired. Sign in again.');
    }
    let expiresAt = s.expires_at;
    if (t - s.last_seen > 60_000) {
      expiresAt = Math.min(s.created_at + maxMs, t + idleMs);
      db.prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?').run(t, expiresAt, th);
    }
    return { id: s.user_id, email: s.email, tokenHash: th, expiresAt, via: m ? 'bearer' : 'cookie' };
  }

  const usage = (userId: string) => {
    const r = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM records WHERE user_id = ? AND deleted = 0').get(userId) as { n: number; b: number };
    const k = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM backups WHERE user_id = ?').get(userId) as { n: number; b: number };
    return { records: r.n, recordBytes: r.b, backups: k.n, backupBytes: k.b, quotaBytes: quota };
  };
  const requireRoom = (userId: string, adding: number, freeing = 0) => {
    const u = usage(userId);
    if (u.recordBytes + u.backupBytes - freeing + adding > quota) throw new HttpError(507, 'quota-exceeded', 'Your cloud storage quota is full. Delete cloud backups or synchronised items, then try again.', { usage: u });
  };
  const checkPassword = async (userId: string, password: unknown) => {
    const row = db.prepare('SELECT pw FROM users WHERE id = ?').get(userId) as { pw: string } | undefined;
    if (typeof password !== 'string' || !row || !(await verifyPassword(password, row.pw))) throw new HttpError(401, 'invalid-credentials', 'The password is incorrect.');
  };
  const recordType = (t: string) => { if (!(RECORD_TYPES as readonly string[]).includes(t)) throw new HttpError(400, 'invalid-input', 'Unknown record type.'); return t; };
  const recordId = (id: string) => { if (!ID.test(id)) throw new HttpError(400, 'invalid-input', 'Invalid record id.'); return id; };
  const getRow = (userId: string, type: string, id: string) =>
    db.prepare('SELECT type, id, version, hash, schema, deleted, updated_at, bytes FROM records WHERE user_id = ? AND type = ? AND id = ?').get(userId, type, id) as Row | undefined;
  const password = (v: unknown) => {
    if (typeof v !== 'string' || v.length < 12 || v.length > 256) throw new HttpError(400, 'weak-password', 'Use a password of 12 to 256 characters.');
    return v;
  };

  type Ctx = { req: IncomingMessage; ip: string; params: string[]; query: URLSearchParams; user: () => User; body: (limit?: number) => Promise<Buffer>; secure: boolean };
  // Bodies are only accepted as JSON: a cross-site form can't send that content type without CORS approval.
  const jsonBody = async (c: Ctx, limit = maxAuth) => {
    if (!/^application\/json\b/i.test(c.req.headers['content-type'] ?? '')) throw new HttpError(415, 'unsupported-media-type', 'Send the request body as JSON.');
    return json(await c.body(limit));
  };
  const cookie = (token: string | null, secure: boolean) => `${COOKIE}=${token ?? ''}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${token ? Math.floor(maxMs / 1000) : 0}${secure ? '; Secure' : ''}`;
  // Browsers reject a SameSite=Strict cookie on a cross-site response (Firefox logs an error), so none is sent; the
  // client keeps the token in page memory instead. Clients that send no Sec-Fetch-Site get the cookie as before.
  const setCookie = (c: Ctx, token: string | null): Record<string, string> => (c.req.headers['sec-fetch-site'] === 'cross-site' ? {} : { 'Set-Cookie': cookie(token, c.secure) });
  const sessionOut = (c: Ctx, userId: string, email: string, status = 200): Result => { const s = newSession(userId); return { status, json: { ...s, user: { id: userId, email } }, headers: setCookie(c, s.token) }; };
  type Result = { status?: number; json?: unknown; raw?: Buffer; headers?: Record<string, string> } | void;
  const routes: [string, RegExp, string, (c: Ctx) => Promise<Result> | Result][] = [
    // Limits are public so clients refuse oversized bodies before sending: a 413 sent mid-upload reaches them as a reset connection.
    ['GET', /^\/api\/health$/, 'health', () => ({ json: { ok: true, service: 'apex-cloud', version: SERVER_VERSION, limits: { recordBytes: maxRecord, backupBytes: maxBackup } } })],

    ['POST', /^\/api\/auth\/register$/, 'register', async c => {
      authLimit(`auth:${c.ip}`);
      const b = await jsonBody(c);
      const email = str(b.email, 'email', 254).trim().toLowerCase();
      if (!EMAIL.test(email)) throw new HttpError(400, 'invalid-input', 'Enter a valid email address.');
      const pw = await hashPassword(password(b.password));
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'email-taken', 'An account with this email already exists. Sign in instead.');
      const id = randomUUID();
      db.prepare('INSERT INTO users (id, email, pw, created_at) VALUES (?, ?, ?, ?)').run(id, email, pw, iso());
      audit(id, 'register');
      return sessionOut(c, id, email, 201);
    }],

    ['POST', /^\/api\/auth\/login$/, 'login', async c => {
      authLimit(`auth:${c.ip}`);
      const b = await jsonBody(c);
      const email = str(b.email, 'email', 254).trim().toLowerCase(), pw = str(b.password, 'password', 256);
      authLimit(`login:${email}`);
      const u = db.prepare('SELECT id, pw FROM users WHERE email = ?').get(email) as { id: string; pw: string } | undefined;
      const ok = await verifyPassword(pw, u?.pw ?? DUMMY_HASH);
      if (!u || !ok) {
        if (u) audit(u.id, 'login-failed');
        throw new HttpError(401, 'invalid-credentials', 'Email or password is incorrect.');
      }
      audit(u.id, 'login');
      return sessionOut(c, u.id, email);
    }],

    ['POST', /^\/api\/auth\/logout$/, 'logout', c => {
      const u = c.user();
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(u.tokenHash);
      audit(u.id, 'logout');
      return { status: 204, headers: setCookie(c, null) };
    }],

    ['POST', /^\/api\/auth\/password$/, 'change-password', async c => {
      const u = c.user();
      const b = await jsonBody(c);
      await checkPassword(u.id, b.current);
      const pw = await hashPassword(password(b.password));
      // Every session ends, this one included; the caller gets a new session (rotation).
      transaction(db, () => {
        db.prepare('UPDATE users SET pw = ? WHERE id = ?').run(pw, u.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
      });
      audit(u.id, 'password-changed');
      return sessionOut(c, u.id, u.email);
    }],

    ['GET', /^\/api\/auth\/session$/, 'session', c => {
      const u = c.user();
      return { json: { user: { id: u.id, email: u.email }, expiresAt: new Date(u.expiresAt).toISOString() } };
    }],

    ['POST', /^\/api\/auth\/reset$/, 'reset', async c => {
      authLimit(`auth:${c.ip}`);
      const b = await jsonBody(c);
      const email = str(b.email, 'email', 254).trim().toLowerCase(), code = str(b.code, 'code', 64), pw = await hashPassword(password(b.password));
      const u = db.prepare('SELECT u.id FROM users u JOIN reset_codes r ON r.user_id = u.id WHERE u.email = ? AND r.code_hash = ? AND r.expires_at > ?').get(email, sha256hex(code), now()) as { id: string } | undefined;
      if (!u) throw new HttpError(400, 'invalid-code', 'The reset code is invalid or has expired. Ask the server operator for a new one.');
      transaction(db, () => {
        db.prepare('UPDATE users SET pw = ? WHERE id = ?').run(pw, u.id);
        db.prepare('DELETE FROM reset_codes WHERE user_id = ?').run(u.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
      });
      audit(u.id, 'password-reset');
      return { status: 204 };
    }],

    ['DELETE', /^\/api\/account$/, 'delete-account', async c => {
      const u = c.user();
      await checkPassword(u.id, (await jsonBody(c)).password);
      transaction(db, () => {
        db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
        // Audit entries stay for the hash chain, without the user id or details (only their hashes remain).
        db.prepare('UPDATE audit SET user_id = NULL, detail = NULL WHERE user_id = ?').run(u.id);
      });
      audit(null, 'account-deleted');
      return { status: 204, headers: setCookie(c, null) };
    }],

    ['DELETE', /^\/api\/data$/, 'delete-cloud-data', async c => {
      const u = c.user();
      await checkPassword(u.id, (await jsonBody(c)).password);
      transaction(db, () => {
        db.prepare('DELETE FROM records WHERE user_id = ?').run(u.id);
        db.prepare('DELETE FROM backups WHERE user_id = ?').run(u.id);
      });
      audit(u.id, 'cloud-data-deleted');
      return { status: 204 };
    }],

    ['GET', /^\/api\/records$/, 'list-records', c => {
      const u = c.user();
      const rows = db.prepare('SELECT type, id, version, hash, schema, deleted, updated_at, bytes FROM records WHERE user_id = ? ORDER BY type, id').all(u.id) as Row[];
      return { json: { records: rows.map(header) } };
    }],

    ['GET', /^\/api\/records\/([a-z]+)\/([^/]+)$/, 'get-record', c => {
      const u = c.user(), type = recordType(c.params[0]), id = recordId(c.params[1]);
      const row = db.prepare('SELECT type, id, version, hash, schema, deleted, updated_at, bytes, body FROM records WHERE user_id = ? AND type = ? AND id = ?').get(u.id, type, id) as (Row & { body: string | null }) | undefined;
      if (!row) throw new HttpError(404, 'not-found', 'No such item in your cloud storage.');
      return { json: { record: header(row), body: row.body } };
    }],

    ['PUT', /^\/api\/records\/([a-z]+)\/([^/]+)$/, 'put-record', async c => {
      const u = c.user(), type = recordType(c.params[0]), id = recordId(c.params[1]);
      const b = await jsonBody(c, maxRecord);
      const body = str(b.body, 'body', maxRecord), hash = str(b.hash, 'hash', 64), baseVersion = b.baseVersion, schema = b.schema;
      if (!HEX64.test(hash) || !Number.isInteger(baseVersion) || (baseVersion as number) < 0 || !Number.isInteger(schema) || (schema as number) < 1 || (schema as number) > 1000) throw new HttpError(400, 'invalid-input', 'Invalid record header.');
      // The hash is checked against the bytes received, so storage and transfer errors can't go unnoticed.
      if (sha256hex(body) !== hash) throw new HttpError(400, 'hash-mismatch', 'The content does not match its hash; nothing was stored.');
      try { JSON.parse(body); } catch { throw new HttpError(400, 'invalid-json', 'The record content is not JSON; nothing was stored.'); }
      const bytes = Buffer.byteLength(body);
      const saved = transaction(db, () => {
        const cur = getRow(u.id, type, id);
        if ((cur?.version ?? 0) !== baseVersion) throw new HttpError(409, 'conflict', 'The cloud copy changed since your last synchronisation.', { current: cur ? header(cur) : null });
        requireRoom(u.id, bytes, cur && !cur.deleted ? cur.bytes : 0);
        if (cur) db.prepare('UPDATE records SET version = ?, hash = ?, schema = ?, deleted = 0, updated_at = ?, bytes = ?, body = ? WHERE user_id = ? AND type = ? AND id = ?').run(cur.version + 1, hash, schema as number, iso(), bytes, body, u.id, type, id);
        else db.prepare('INSERT INTO records (user_id, type, id, version, hash, schema, deleted, updated_at, bytes, body) VALUES (?, ?, ?, 1, ?, ?, 0, ?, ?, ?)').run(u.id, type, id, hash, schema as number, iso(), bytes, body);
        return getRow(u.id, type, id)!;
      });
      return { json: { record: header(saved) } };
    }],

    ['DELETE', /^\/api\/records\/([a-z]+)\/([^/]+)$/, 'delete-record', c => {
      const u = c.user(), type = recordType(c.params[0]), id = recordId(c.params[1]);
      const base = Number(c.query.get('baseVersion'));
      if (!Number.isInteger(base) || base < 1) throw new HttpError(400, 'invalid-input', 'baseVersion is required.');
      const saved = transaction(db, () => {
        const cur = getRow(u.id, type, id);
        if (!cur) throw new HttpError(404, 'not-found', 'No such item in your cloud storage.');
        if (cur.version !== base) throw new HttpError(409, 'conflict', 'The cloud copy changed since your last synchronisation.', { current: header(cur) });
        // A tombstone, so other devices learn about the deletion instead of uploading the item again.
        db.prepare('UPDATE records SET version = ?, hash = NULL, deleted = 1, updated_at = ?, bytes = 0, body = NULL WHERE user_id = ? AND type = ? AND id = ?').run(cur.version + 1, iso(), u.id, type, id);
        return getRow(u.id, type, id)!;
      });
      audit(u.id, 'record-deleted', `${type}:${id}`);
      return { json: { record: header(saved) } };
    }],

    ['GET', /^\/api\/backups$/, 'list-backups', c => {
      const u = c.user();
      const rows = db.prepare('SELECT id, created_at AS createdAt, label, bytes, sha256, format_version AS formatVersion, app_version AS appVersion FROM backups WHERE user_id = ? ORDER BY created_at DESC').all(u.id);
      return { json: { backups: rows } };
    }],

    ['POST', /^\/api\/backups$/, 'upload-backup', async c => {
      const u = c.user();
      if (!/^application\/(json|x-ndjson)\b/i.test(c.req.headers['content-type'] ?? '')) throw new HttpError(415, 'unsupported-media-type', 'Send the backup as JSON or NDJSON.');
      const raw = await c.body(maxBackup);
      // Format v3 is one JSON object per line, headed by the format line; v1/v2 are one JSON document.
      const nl = raw.indexOf(10);
      let b: Record<string, unknown>;
      try { b = JSON.parse(raw.subarray(0, nl < 0 ? raw.length : nl).toString('utf8')) as Record<string, unknown>; } catch { b = json(raw); }
      if (nl >= 0 && b.formatVersion === 3 && b.layout !== 'ndjson') throw new HttpError(400, 'not-a-backup', 'The file is not an APEX Engineering backup; nothing was stored.');
      if (b.format !== 'apex-engineering-backup') throw new HttpError(400, 'not-a-backup', 'The file is not an APEX Engineering backup; nothing was stored.');
      // Control characters are stripped from labels on purpose.
      // eslint-disable-next-line no-control-regex
      const label = (c.query.get('label') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || 'backup';
      requireRoom(u.id, raw.length);
      const id = randomUUID(), sha = sha256hex(raw), createdAt = iso();
      db.prepare('INSERT INTO backups (id, user_id, created_at, label, bytes, sha256, format_version, app_version, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, u.id, createdAt, label, raw.length, sha, typeof b.formatVersion === 'number' ? b.formatVersion : null, typeof b.appVersion === 'string' ? b.appVersion.slice(0, 32) : null, raw);
      audit(u.id, 'backup-uploaded', id);
      return { status: 201, json: { backup: { id, createdAt, label, bytes: raw.length, sha256: sha, formatVersion: b.formatVersion ?? null, appVersion: b.appVersion ?? null } } };
    }],

    ['GET', /^\/api\/backups\/([0-9a-f-]{36})$/, 'download-backup', c => {
      const u = c.user();
      const row = db.prepare('SELECT body, sha256 FROM backups WHERE id = ? AND user_id = ?').get(c.params[0], u.id) as { body: Uint8Array; sha256: string } | undefined;
      if (!row) throw new HttpError(404, 'not-found', 'No such backup in your cloud storage.');
      audit(u.id, 'backup-downloaded', c.params[0]);
      return { raw: Buffer.from(row.body), headers: { 'X-Content-SHA256': row.sha256 } };
    }],

    ['DELETE', /^\/api\/backups\/([0-9a-f-]{36})$/, 'delete-backup', c => {
      const u = c.user();
      if (!db.prepare('DELETE FROM backups WHERE id = ? AND user_id = ?').run(c.params[0], u.id).changes) throw new HttpError(404, 'not-found', 'No such backup in your cloud storage.');
      audit(u.id, 'backup-deleted', c.params[0]);
      return { status: 204 };
    }],

    ['GET', /^\/api\/usage$/, 'usage', c => ({ json: usage(c.user().id) })],

    ['GET', /^\/api\/audit$/, 'audit', c => {
      const rows = db.prepare('SELECT at, action, detail FROM audit WHERE user_id = ? ORDER BY seq DESC LIMIT 200').all(c.user().id);
      return { json: { entries: rows } };
    }],
  ];

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const started = now();
    let route = 'unknown';
    const send = (status: number, body?: unknown, raw?: Buffer, extra: Record<string, string> = {}) => {
      res.statusCode = status;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
      if (cfg.requireHttps) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
      if (raw) { res.setHeader('Content-Type', 'application/json'); res.end(raw); }
      else if (body !== undefined) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); }
      else res.end();
      cfg.log?.(`${req.method} ${route} ${status} ${now() - started}ms`);
    };
    try {
      const url = new URL(req.url ?? '/', 'http://apex.invalid');
      const fwd = (h: string) => (cfg.trustProxy ? String(req.headers[h] ?? '').split(',')[0].trim() : '');
      const ip = fwd('x-forwarded-for') || req.socket.remoteAddress || 'unknown';
      if (cfg.requireHttps && fwd('x-forwarded-proto') !== 'https' && !(req.socket as { encrypted?: boolean }).encrypted) throw new HttpError(403, 'https-required', 'This server only accepts HTTPS requests.');
      const encrypted = !!(req.socket as { encrypted?: boolean }).encrypted;
      const secure = cfg.requireHttps || encrypted || fwd('x-forwarded-proto') === 'https' || !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host ?? '');
      const self = `${encrypted || fwd('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${req.headers.host}`;
      const origin = req.headers.origin;
      if (origin && origin !== self) {
        if (!cfg.origins.includes(origin)) throw new HttpError(403, 'origin-not-allowed', 'This website is not allowed to use this server.');
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Expose-Headers', 'X-Content-SHA256, Retry-After');
      }
      if (cfg.staticDir && (req.method === 'GET' || req.method === 'HEAD') && !url.pathname.startsWith('/api/')) {
        route = 'static';
        let path: string;
        try { path = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname); } catch { throw new HttpError(404, 'not-found', 'Not found.'); }
        const root = resolve(cfg.staticDir), file = resolve(root, `.${path}`);
        if (file !== root && !file.startsWith(root + sep)) throw new HttpError(404, 'not-found', 'Not found.');
        let data: Buffer;
        try { data = await readFile(file); } catch { throw new HttpError(404, 'not-found', 'Not found.'); }
        const type = MIME[extname(file)] ?? 'application/octet-stream', html = type.startsWith('text/html');
        res.statusCode = 200;
        res.setHeader('Content-Type', type);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cache-Control', html ? 'no-cache' : /\/assets\//.test(url.pathname) ? 'public, max-age=31536000, immutable' : 'no-cache');
        if (html) { res.setHeader('Content-Security-Policy', APP_CSP); res.setHeader('X-Frame-Options', 'DENY'); }
        if (secure && cfg.requireHttps) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
        res.end(req.method === 'HEAD' ? undefined : data);
        cfg.log?.(`${req.method} static 200 ${now() - started}ms`);
        return;
      }
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-APEX-CSRF');
        res.setHeader('Access-Control-Max-Age', '600');
        route = 'preflight';
        return send(204);
      }
      apiLimit(`api:${ip}`);
      let found: (typeof routes)[number] | undefined, params: string[] = [], pathMatched = false;
      for (const r of routes) {
        const m = r[1].exec(url.pathname);
        if (!m) continue;
        pathMatched = true;
        if (r[0] === req.method) { found = r; params = m.slice(1).map(decodeURIComponent); break; }
      }
      if (!found) throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'method-not-allowed' : 'not-found', pathMatched ? 'Method not allowed.' : 'Not found.');
      route = found[2];
      let user: User | null = null;
      const out = await found[3]({ req, ip, params, query: url.searchParams, user: () => (user ??= authenticate(req)), body: (limit = maxAuth) => readBody(req, limit), secure });
      if (out?.raw) return send(out.status ?? 200, undefined, out.raw, out.headers);
      return send(out?.status ?? 200, out?.json, undefined, out?.headers);
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status === 413) res.setHeader('Connection', 'close');
        return send(e.status, { error: { code: e.code, message: e.message }, ...e.extra }, undefined, e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {});
      }
      // Details stay on the server; the client gets a generic message.
      cfg.log?.(`${req.method} ${route} error ${(e as Error).name}`);
      return send(500, { error: { code: 'server-error', message: 'The server could not complete the request. Try again later.' } });
    }
  };
}
