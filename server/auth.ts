// Password hashing (scrypt), session tokens and reset codes. Only hashes are stored: a database copy reveals no
// password, session token or reset code.
import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { Db } from './db.ts';

const N = 2 ** 15, R = 8, P = 1, KEYLEN = 32;
const derive = (pw: string, salt: Buffer, len: number, o: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scrypt(pw.normalize('NFKC'), salt, len, { ...o, maxmem: 256 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${(await derive(pw, salt, KEYLEN, { N, r: R, p: P })).toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, key] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const got = await derive(pw, Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(got, expected);
}

/** Verified against when the email is unknown, so a failed login takes as long either way. */
export const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'));

export const newToken = () => randomBytes(32).toString('base64url');
export const sha256hex = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

export const RESET_CODE_MS = 30 * 60_000;
/** One-time password-reset code for an account, delivered by the operator out of band (no email service is built in). */
export function issueResetCode(db: Db, email: string, now = Date.now()): string | null {
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim().toLowerCase()) as { id: string } | undefined;
  if (!user) return null;
  const code = randomBytes(9).toString('base64url');
  db.prepare('DELETE FROM reset_codes WHERE user_id = ?').run(user.id);
  db.prepare('INSERT INTO reset_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256hex(code), user.id, now + RESET_CODE_MS);
  return code;
}
