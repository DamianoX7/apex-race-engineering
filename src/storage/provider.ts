// Cloud provider adapter. The app and the sync engine use the CloudProvider interface only; apexServer() is the
// adapter for the APEX cloud server in server/. Moving to another provider means writing another adapter with the
// same interface, without touching analysis tools, reports or the sync engine (docs/STORAGE-ARCHITECTURE.md).
export type RecordType = 'report' | 'config' | 'dataset';
export type RecordHeader = { type: RecordType; id: string; version: number; hash: string | null; schema: number; deleted: boolean; updatedAt: string; bytes: number };
export type BackupHeader = { id: string; createdAt: string; label: string; bytes: number; sha256: string; formatVersion: number | null; appVersion: string | null };
export type CloudUsage = { records: number; recordBytes: number; backups: number; backupBytes: number; quotaBytes: number };
export type Session = { token: string; expiresAt: string; user: { id: string; email: string } };
export type CloudErrorCode = 'offline' | 'timeout' | 'unauthorized' | 'session-expired' | 'conflict' | 'quota-exceeded' | 'rate-limited' | 'too-large'
  | 'invalid' | 'not-found' | 'server' | 'insecure-url' | 'integrity';

export class CloudError extends Error {
  code: CloudErrorCode; current: RecordHeader | null;
  constructor(code: CloudErrorCode, message: string, current: RecordHeader | null = null) { super(message); this.code = code; this.current = current; }
}
/** Errors after which a later retry can succeed without the user doing anything. */
export const transient = (e: unknown) => e instanceof CloudError && ['offline', 'timeout', 'server', 'rate-limited'].includes(e.code);

export interface CloudProvider {
  readonly url: string;
  health(): Promise<{ ok: boolean; version: string }>;
  register(email: string, password: string): Promise<Session>;
  login(email: string, password: string): Promise<Session>;
  logout(): Promise<void>;
  /** Confirms the stored session with the server; the only basis for showing "connected". */
  session(): Promise<{ email: string; expiresAt: string }>;
  /** Ends every session of the account and returns a new one for this client. */
  changePassword(current: string, password: string): Promise<Session>;
  resetPassword(email: string, code: string, password: string): Promise<void>;
  deleteAccount(password: string): Promise<void>;
  deleteCloudData(password: string): Promise<void>;
  listRecords(): Promise<RecordHeader[]>;
  getRecord(type: RecordType, id: string): Promise<{ record: RecordHeader; body: string | null }>;
  putRecord(type: RecordType, id: string, r: { baseVersion: number; hash: string; schema: number; body: string }): Promise<RecordHeader>;
  deleteRecord(type: RecordType, id: string, baseVersion: number): Promise<RecordHeader>;
  listBackups(): Promise<BackupHeader[]>;
  /** A Blob is sent as is (format v3, one JSON object per line); a string as JSON (v1/v2). */
  uploadBackup(body: string | Blob, label: string): Promise<BackupHeader>;
  downloadBackup(id: string): Promise<{ blob: Blob; sha256: string | null }>;
  deleteBackup(id: string): Promise<void>;
  usage(): Promise<CloudUsage>;
  audit(): Promise<{ at: string; action: string; detail: string | null }[]>;
}

/** Credentials and data only go to HTTPS servers; plain HTTP is accepted for a server on this computer. */
export function isSafeServerUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
  } catch { return false; }
}

const CODES: Record<string, CloudErrorCode> = {
  unauthorized: 'unauthorized', 'session-expired': 'session-expired', conflict: 'conflict', 'quota-exceeded': 'quota-exceeded', 'rate-limited': 'rate-limited',
  'too-large': 'too-large', 'not-found': 'not-found', 'invalid-credentials': 'unauthorized', csrf: 'unauthorized',
};

const LIMITS = new Map<string, { recordBytes: number; backupBytes: number }>();

export function apexServer(baseUrl: string, getToken: () => string | null, opts: { timeoutMs?: number; fetch?: typeof fetch } = {}): CloudProvider {
  const url = baseUrl.replace(/\/+$/, '');
  const f = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function call(method: string, path: string, o: { json?: unknown; raw?: string | Blob; type?: string; timeoutMs?: number; text?: boolean; blob?: boolean } = {}) {
    if (!isSafeServerUrl(url)) throw new CloudError('insecure-url', 'The server address must start with https:// (http:// only for a server on this computer).');
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    // Cookie sessions: the server refuses cookie-authenticated changes without this header (CSRF protection).
    if (method !== 'GET') headers['X-APEX-CSRF'] = '1';
    if (o.json !== undefined || o.raw !== undefined) headers['Content-Type'] = o.type ?? 'application/json';
    let res: Response;
    try {
      res = await f(url + path, { method, headers, credentials: 'include', body: o.raw ?? (o.json === undefined ? undefined : JSON.stringify(o.json)), signal: AbortSignal.timeout(o.timeoutMs ?? opts.timeoutMs ?? 30_000) });
    } catch (e) {
      if ((e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError') throw new CloudError('timeout', 'The cloud server did not answer in time.');
      throw new CloudError('offline', 'The cloud server can’t be reached (offline, server down, or this website is not allowed by the server).');
    }
    if (res.ok && o.blob) return { text: '', blob: await res.blob(), headers: res.headers, data: null };
    const text = await res.text().catch(() => '');
    if (res.ok) return { text, blob: null, headers: res.headers, data: o.text || !text ? null : JSON.parse(text) };
    let err: { error?: { code?: string; message?: string }; current?: RecordHeader | null } = {};
    try { err = JSON.parse(text); } catch { /* not JSON */ }
    const code = res.status >= 500 && res.status !== 507 ? 'server' : res.status === 507 ? 'quota-exceeded' : CODES[err.error?.code ?? ''] ?? 'invalid';
    // 4xx messages are written by the APEX server for users; anything else gets a generic text.
    const message = code === 'server' ? 'The cloud server had a problem. Try again later.' : err.error?.message ?? `The cloud server refused the request (HTTP ${res.status}).`;
    throw new CloudError(code, message, err.current ?? null);
  }
  /** Refuses a body the server would reject: its 413 arrives mid-upload as a dropped connection, which looks like being offline. */
  async function fits<B extends string | Blob>(body: B, kind: 'recordBytes' | 'backupBytes'): Promise<B> {
    if (!LIMITS.has(url)) { const l = (await call('GET', '/api/health').catch(() => null))?.data?.limits; if (l) LIMITS.set(url, l); }
    const max = LIMITS.get(url)?.[kind];
    if (max && (body instanceof Blob ? body : new Blob([body])).size > max) throw new CloudError('too-large', `This item is larger than the server accepts (${Math.round(max / 1048576)} MB).`);
    return body;
  }
  const enc = encodeURIComponent;
  return {
    url,
    health: async () => (await call('GET', '/api/health')).data,
    register: async (email, password) => (await call('POST', '/api/auth/register', { json: { email, password } })).data,
    login: async (email, password) => (await call('POST', '/api/auth/login', { json: { email, password } })).data,
    logout: async () => { await call('POST', '/api/auth/logout'); },
    session: async () => { const d = (await call('GET', '/api/auth/session')).data; return { email: d.user.email, expiresAt: d.expiresAt }; },
    resetPassword: async (email, code, password) => { await call('POST', '/api/auth/reset', { json: { email, code, password } }); },
    changePassword: async (current, password) => (await call('POST', '/api/auth/password', { json: { current, password } })).data,
    deleteAccount: async password => { await call('DELETE', '/api/account', { json: { password } }); },
    deleteCloudData: async password => { await call('DELETE', '/api/data', { json: { password } }); },
    listRecords: async () => (await call('GET', '/api/records')).data.records,
    getRecord: async (type, id) => (await call('GET', `/api/records/${type}/${enc(id)}`, { timeoutMs: 120_000 })).data,
    putRecord: async (type, id, r) => (await call('PUT', `/api/records/${type}/${enc(id)}`, { raw: await fits(JSON.stringify(r), 'recordBytes'), timeoutMs: 120_000 })).data.record,
    deleteRecord: async (type, id, baseVersion) => (await call('DELETE', `/api/records/${type}/${enc(id)}?baseVersion=${baseVersion}`)).data.record,
    listBackups: async () => (await call('GET', '/api/backups')).data.backups,
    uploadBackup: async (body, label) => (await call('POST', `/api/backups?label=${enc(label)}`, { raw: await fits(body, 'backupBytes'), type: body instanceof Blob ? 'application/x-ndjson' : 'application/json', timeoutMs: 300_000 })).data.backup,
    downloadBackup: async id => { const r = await call('GET', `/api/backups/${enc(id)}`, { blob: true, timeoutMs: 300_000 }); return { blob: r.blob!, sha256: r.headers.get('X-Content-SHA256') }; },
    deleteBackup: async id => { await call('DELETE', `/api/backups/${enc(id)}`); },
    usage: async () => (await call('GET', '/api/usage')).data,
    audit: async () => (await call('GET', '/api/audit')).data.entries,
  };
}
