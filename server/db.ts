// SQLite storage for the optional APEX cloud server (Node's built-in node:sqlite; no external dependency).
// Every user-data table is keyed by user_id and cascades on account deletion.
import { createHash } from 'node:crypto';
import { backup, DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, pw TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL, id TEXT NOT NULL,
  version INTEGER NOT NULL, hash TEXT, schema INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL, bytes INTEGER NOT NULL DEFAULT 0, body TEXT, PRIMARY KEY (user_id, type, id));
CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL,
  label TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, format_version INTEGER, app_version TEXT, body BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS backups_user ON backups(user_id, created_at);
CREATE TABLE IF NOT EXISTS reset_codes (code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, at TEXT NOT NULL, action TEXT NOT NULL, detail TEXT,
  user_hash TEXT, detail_hash TEXT, prev_hash TEXT, hash TEXT);
CREATE INDEX IF NOT EXISTS audit_user ON audit(user_id, seq);
`;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  // 0.6 databases: add the hash-chain columns and chain the existing audit rows once.
  const cols = (db.prepare('PRAGMA table_info(audit)').all() as { name: string }[]).map(c => c.name);
  for (const c of ['user_hash', 'detail_hash', 'prev_hash', 'hash']) if (!cols.includes(c)) db.exec(`ALTER TABLE audit ADD COLUMN ${c} TEXT`);
  const unchained = db.prepare('SELECT seq, user_id, at, action, detail FROM audit WHERE hash IS NULL ORDER BY seq').all() as AuditRow[];
  if (unchained.length) transaction(db, () => { for (const r of unchained) chain(db, r); });
  return db;
}

/* ---------- Audit log: append-only hash chain ---------- */
// Each entry's hash covers the previous hash, its sequence number, time, action and the SHA-256 of the user id and of
// the detail. Account deletion clears user_id and detail but keeps their hashes, so the chain still verifies and no
// entry links to the deleted account. Editing, inserting or deleting an entry breaks verification.
type AuditRow = { seq: number; user_id: string | null; at: string; action: string; detail: string | null };
const h = (s: string) => createHash('sha256').update(s).digest('hex');
const linkHash = (prev: string, seq: number, at: string, action: string, userHash: string | null, detailHash: string | null) => h(`${prev}|${seq}|${at}|${action}|${userHash ?? ''}|${detailHash ?? ''}`);
function chain(db: Db, r: AuditRow) {
  const prev = (db.prepare('SELECT hash FROM audit WHERE seq < ? AND hash IS NOT NULL ORDER BY seq DESC LIMIT 1').get(r.seq) as { hash: string } | undefined)?.hash ?? 'genesis';
  const uh = r.user_id ? h(r.user_id) : null, dh = r.detail ? h(r.detail) : null;
  db.prepare('UPDATE audit SET user_hash = ?, detail_hash = ?, prev_hash = ?, hash = ? WHERE seq = ?').run(uh, dh, prev, linkHash(prev, r.seq, r.at, r.action, uh, dh), r.seq);
}
export function appendAudit(db: Db, userId: string | null, at: string, action: string, detail: string | null) {
  const seq = Number(db.prepare('INSERT INTO audit (user_id, at, action, detail) VALUES (?, ?, ?, ?)').run(userId, at, action, detail).lastInsertRowid);
  chain(db, { seq, user_id: userId, at, action, detail });
}
/** Recomputes the whole chain; returns the first entry that doesn't match. */
export function verifyAudit(db: Db): { ok: boolean; entries: number; firstBad: number | null } {
  const rows = db.prepare('SELECT seq, user_id, at, action, detail, user_hash, detail_hash, prev_hash, hash FROM audit ORDER BY seq').all() as (AuditRow & { user_hash: string | null; detail_hash: string | null; prev_hash: string; hash: string })[];
  let prev = 'genesis';
  for (const r of rows) {
    const bad = r.prev_hash !== prev || (r.user_id !== null && h(r.user_id) !== r.user_hash) || (r.detail !== null && h(r.detail) !== r.detail_hash) || linkHash(prev, r.seq, r.at, r.action, r.user_hash, r.detail_hash) !== r.hash;
    if (bad) return { ok: false, entries: rows.length, firstBad: r.seq };
    prev = r.hash;
  }
  return { ok: true, entries: rows.length, firstBad: null };
}

/** Consistent online copy of the database (SQLite backup API); restore = stop the server and put the copy in place. */
export const backupDatabase = (db: Db, path: string) => backup(db, path);

/** Runs fn in one write transaction; any throw rolls everything back. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
