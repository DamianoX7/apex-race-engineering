// Storage mode, cloud account, cloud backups and synchronisation for the browser. LOCAL ONLY is the default and
// needs no account; nothing here runs, uploads or connects until the user picks a cloud mode, signs in and agrees to
// the upload terms. "Connected" is only shown after the server has confirmed the session. Failures never touch
// local data: they set a status, and automatic retries back off.
import { useSyncExternalStore } from 'react';
import type { Manifest } from '../data/backup.ts';
import { sha256 } from '../lib/fingerprint.ts';
import { idbEntries, idbGet, idbSet } from '../lib/idb.ts';
import { readJSON, writeJSON } from '../lib/storage.ts';
import { browserLocalStore } from './localStore.ts';
import { apexServer, CloudError, isSafeServerUrl, transient, type BackupHeader, type CloudProvider, type RecordType } from './provider.ts';
import { backoffMs, emptyState, pending, resolve, syncOnce, type Choice, type HistoryEntry, type StateStore, type SyncState } from './sync.ts';

export type StorageMode = 'local' | 'backup' | 'sync';
export const CONSENT_VERSION = 1;
export type Consent = { at: string; serverUrl: string; version: number };
export type CloudSettings = { mode: StorageMode; serverUrl: string; consent: Consent | null; sync: { reports: boolean; configs: boolean; datasets: string[]; paused: boolean }; lastCloudBackup: { at: string; id: string; sha256: string } | null };
/**
 * What is kept about a session (0.7): never the token. Cookie mode: the server's HttpOnly cookie carries the session
 * (same-site deployments). Memory mode: the token lives only in this page's memory (cross-site servers), so a reload
 * signs out.
 */
type StoredSession = { email: string; userId: string; expiresAt: string; serverUrl: string; mode: 'cookie' | 'memory' };
let memoryToken: string | null = null;
export type Phase = 'off' | 'signed-out' | 'checking' | 'connected' | 'offline' | 'expired' | 'error';
export type CloudStatus = { phase: Phase; message: string | null; checkedAt: string | null; syncing: boolean };
export const PHASE_TEXT: Record<Phase, string> = {
  off: 'Off (LOCAL ONLY)', 'signed-out': 'Not signed in', checking: 'Checking the server…', connected: 'Connected (session confirmed by the server)',
  offline: 'Server unreachable', expired: 'Session expired', error: 'Error',
};

const SETTINGS = 'apex.cloud.settings', SESSION = 'apex.cloud.session', STATE = 'sync:state', AUTO_MS = 5 * 60_000;
const DEFAULTS: CloudSettings = { mode: 'local', serverUrl: '', consent: null, sync: { reports: false, configs: false, datasets: [], paused: false }, lastCloudBackup: null };

let settings: CloudSettings = { ...DEFAULTS, ...readJSON<Partial<CloudSettings>>(SETTINGS, {}) };
let session = readJSON<(StoredSession & { token?: string }) | null>(SESSION, null);
// 0.6 kept the bearer token in localStorage, readable by page scripts: remove it; the user signs in again.
if (session && ('token' in session || !session.mode)) { session = null; writeJSON(SESSION, null); }
let status: CloudStatus = { phase: settings.mode === 'local' ? 'off' : session ? 'checking' : 'signed-out', message: null, checkedAt: null, syncing: false };
let syncState: SyncState = emptyState();
let snapshot = { settings, email: session?.email ?? null, status, syncState };
const listeners = new Set<() => void>();
const emit = () => { snapshot = { settings, email: session?.email ?? null, status, syncState }; listeners.forEach(l => l()); };
export const useCloud = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => snapshot);

function saveSettings(patch: Partial<CloudSettings>) {
  settings = { ...settings, ...patch };
  writeJSON(SETTINGS, settings);
  emit();
}
const setStatus = (patch: Partial<CloudStatus>) => { status = { ...status, ...patch }; emit(); };
export const getCloudSettings = () => settings;
export const hasConsent = () => !!settings.consent && settings.consent.serverUrl === settings.serverUrl && settings.consent.version === CONSENT_VERSION;

// Sync state and history: IndexedDB, with a memory fallback for this visit when it is unavailable.
let memState: SyncState | null = null;
const memLog: [string, HistoryEntry][] = [];
const stateStore: StateStore = {
  load: async () => structuredClone((await idbGet<SyncState>(STATE).catch(() => undefined)) ?? memState ?? emptyState()),
  save: async s => { syncState = structuredClone(s); emit(); try { await idbSet(STATE, s); } catch { memState = structuredClone(s); } },
  log: async e => { const k = `synclog:${e.at}:${Math.random().toString(36).slice(2, 8)}`; try { await idbSet(k, e); } catch { memLog.push([k, e]); } },
};
if (typeof window !== 'undefined') void stateStore.load().then(s => { syncState = s; emit(); });
export async function syncHistory(): Promise<HistoryEntry[]> {
  const stored = await idbEntries<HistoryEntry>('synclog:').catch(() => [] as (readonly [string, HistoryEntry])[]);
  return [...stored, ...memLog].sort((a, b) => b[0].localeCompare(a[0])).map(([, e]) => e);
}
const logLocal = (e: Omit<HistoryEntry, 'at'>) => stateStore.log({ at: new Date().toISOString(), ...e });

const provider = (): CloudProvider => apexServer(settings.serverUrl, () => (session?.mode === 'memory' && session.serverUrl === settings.serverUrl ? memoryToken : null));
const local = browserLocalStore(() => settings.sync.datasets, id => { if (!settings.sync.datasets.includes(id)) saveSettings({ sync: { ...settings.sync, datasets: [...settings.sync.datasets, id] } }); });
const types = (): RecordType[] => [...(settings.sync.reports ? ['report' as const] : []), ...(settings.sync.configs ? ['config' as const] : []), 'dataset'];

/** Maps a failure to a status the user can act on; never claims a connection. */
function failed(e: unknown): never {
  const c = e instanceof CloudError ? e : new CloudError('server', (e as Error).message);
  // Cloud is off (LOCAL ONLY): a late answer from an earlier request must not change the status.
  if (settings.mode === 'local') throw c;
  if (c.code === 'session-expired' || c.code === 'unauthorized') {
    session = null;
    memoryToken = null;
    writeJSON(SESSION, null);
    setStatus({ phase: c.code === 'session-expired' ? 'expired' : 'signed-out', message: c.message });
  } else setStatus({ phase: transient(c) ? 'offline' : 'error', message: c.message });
  throw c;
}

export function setMode(mode: StorageMode) {
  saveSettings({ mode });
  setStatus({ phase: mode === 'local' ? 'off' : session ? 'checking' : 'signed-out', message: null });
  if (mode !== 'local' && session) void verify();
}

/** Changing the server signs out and asks for consent again; the sync base belongs to the old server. */
export async function setServerUrl(url: string) {
  const u = url.trim().replace(/\/+$/, '');
  if (u && !isSafeServerUrl(u)) throw new CloudError('insecure-url', 'The server address must start with https:// (http:// only for a server on this computer).');
  if (u === settings.serverUrl) return;
  session = null;
  memoryToken = null;
  writeJSON(SESSION, null);
  await stateStore.save(emptyState());
  saveSettings({ serverUrl: u, lastCloudBackup: null });
  setStatus({ phase: settings.mode === 'local' ? 'off' : 'signed-out', message: null });
}

export async function verify() {
  if (!session || !settings.serverUrl) return setStatus({ phase: settings.mode === 'local' ? 'off' : 'signed-out' });
  if (session.mode === 'memory' && !memoryToken) {
    session = null;
    writeJSON(SESSION, null);
    return setStatus({ phase: 'signed-out', message: 'Signed out after the page was reloaded: this server is on another site, so the session was kept in page memory only.' });
  }
  setStatus({ phase: 'checking', message: null });
  try {
    const s = await provider().session();
    session = { ...session, expiresAt: s.expiresAt };
    writeJSON(SESSION, session);
    setStatus({ phase: 'connected', message: null, checkedAt: new Date().toISOString() });
  } catch (e) { try { failed(e); } catch { /* status set */ } }
}

/** Keeps a new session: cookie mode when the server's HttpOnly cookie works here, otherwise the token in memory only. */
async function adopt(s: { token: string; expiresAt: string; user: { id: string; email: string } }) {
  let cookie = false;
  try { await apexServer(settings.serverUrl, () => null).session(); cookie = true; } catch { /* cookie blocked (cross-site) */ }
  memoryToken = cookie ? null : s.token;
  session = { email: s.user.email, userId: s.user.id, expiresAt: s.expiresAt, serverUrl: settings.serverUrl, mode: cookie ? 'cookie' : 'memory' };
  writeJSON(SESSION, session);
}

async function startSession(create: boolean, email: string, password: string) {
  try {
    const s = await (create ? provider().register(email, password) : provider().login(email, password));
    // The sync base belongs to one account; another account starts from scratch (local data is not touched).
    if (session?.userId !== s.user.id) await stateStore.save(emptyState());
    await adopt(s);
    setStatus({ phase: 'connected', message: null, checkedAt: new Date().toISOString() });
  } catch (e) { failed(e); }
}
export const register = (email: string, password: string) => startSession(true, email, password);
export const signIn = (email: string, password: string) => startSession(false, email, password);
export async function signOut() {
  try { await provider().logout(); } catch { /* offline: the session is forgotten here and expires on the server */ }
  session = null;
  memoryToken = null;
  writeJSON(SESSION, null);
  setStatus({ phase: settings.mode === 'local' ? 'off' : 'signed-out', message: null });
}
/** Every other session of the account ends; this client continues with a new one. */
export async function changePassword(current: string, next: string) {
  try { await adopt(await provider().changePassword(current, next)); setStatus({ phase: 'connected', message: null, checkedAt: new Date().toISOString() }); } catch (e) { failed(e); }
}
export const sessionMode = () => session?.mode ?? null;
export const giveConsent = () => saveSettings({ consent: { at: new Date().toISOString(), serverUrl: settings.serverUrl, version: CONSENT_VERSION } });

function requireUpload() {
  if (settings.mode === 'local') throw new CloudError('invalid', 'Cloud features are off (LOCAL ONLY).');
  if (!session) throw new CloudError('unauthorized', 'Sign in to use cloud storage.');
  if (!hasConsent()) throw new CloudError('invalid', 'Agree to the upload terms first.');
}

/** Uploads a backup file (format v3) and checks that the server stored exactly its bytes. */
export async function uploadBackup(b: { blob: Blob; manifest: Manifest }, label: string): Promise<BackupHeader> {
  requireUpload();
  try {
    const h = await provider().uploadBackup(b.blob, label);
    if (h.sha256 !== (await sha256(new Uint8Array(await b.blob.arrayBuffer())))) throw new CloudError('integrity', 'The server stored different bytes than were sent; delete that cloud backup and upload again.');
    saveSettings({ lastCloudBackup: { at: h.createdAt, id: h.id, sha256: h.sha256 } });
    await logLocal({ type: null, id: h.id, label: `Cloud backup “${label}”`, op: 'upload', localVersion: h.sha256.slice(0, 12), cloudVersion: null, result: 'ok', reason: `${b.manifest.datasets.length} datasets, ${b.manifest.reports.length} reports, ${b.manifest.configs.length} configurations` });
    setStatus({ phase: 'connected', message: null });
    return h;
  } catch (e) {
    await logLocal({ type: null, id: null, label: `Cloud backup “${label}”`, op: 'upload', localVersion: null, cloudVersion: null, result: 'failed', reason: (e as Error).message, recovery: 'Your local data is unchanged. Retry, or download a backup file instead.' });
    failed(e);
  }
}
export async function listBackups() { try { return await provider().listBackups(); } catch (e) { failed(e); } }
/** Downloads and checks the bytes against the hash the server recorded at upload; the caller inspects the file before restoring. */
export async function downloadBackup(h: BackupHeader): Promise<Blob | undefined> {
  try {
    const { blob } = await provider().downloadBackup(h.id);
    if ((await sha256(new Uint8Array(await blob.arrayBuffer()))) !== h.sha256) throw new CloudError('integrity', 'The downloaded backup does not match the hash recorded at upload; it was not opened.');
    return blob;
  } catch (e) { failed(e); }
}
export async function deleteBackup(id: string) { try { await provider().deleteBackup(id); } catch (e) { failed(e); } }
export async function cloudUsage() { if (!session) return null; try { return await provider().usage(); } catch (e) { failed(e); } }
export async function cloudAudit() { try { return await provider().audit(); } catch (e) { failed(e); } }

let nextAuto = Date.now() + AUTO_MS;
export async function syncNow() {
  if (status.syncing) return null;
  requireUpload();
  if (settings.mode !== 'sync') throw new CloudError('invalid', 'Synchronisation is off.');
  setStatus({ syncing: true });
  try {
    const sum = await syncOnce(provider(), local, stateStore, { types: types() });
    nextAuto = Date.now() + AUTO_MS;
    setStatus({ phase: 'connected', message: null, checkedAt: new Date().toISOString(), syncing: false });
    return sum;
  } catch (e) {
    const s = await stateStore.load();
    const failures = s.failures + 1;
    nextAuto = Date.now() + backoffMs(failures);
    await stateStore.save({ ...s, failures, nextAttempt: nextAuto, lastError: (e as Error).message });
    await logLocal({ type: null, id: null, label: 'Synchronisation', op: 'sync', localVersion: null, cloudVersion: null, result: 'failed', reason: (e as Error).message,
      recovery: transient(e) ? `Local data is unchanged. Next automatic attempt in ${Math.round(backoffMs(failures) / 60_000) || 1} min.` : 'Sign in again or check the settings, then synchronise.' });
    setStatus({ syncing: false });
    failed(e);
  }
}
export async function resolveConflict(key: string, choice: Choice) {
  requireUpload();
  try { await resolve(provider(), local, stateStore, key, choice); } catch (e) { failed(e); }
}
export const pendingChanges = async () => pending(local, await stateStore.load(), types());
export const readLocalBody = (key: string) => { const i = key.indexOf(':'); return local.read(key.slice(0, i) as RecordType, key.slice(i + 1)).then(r => r?.body ?? null); };
export async function readCloudBody(key: string) {
  const i = key.indexOf(':');
  try { return (await provider().getRecord(key.slice(0, i) as RecordType, key.slice(i + 1))).body; } catch { return null; }
}

export async function setSelection(patch: Partial<CloudSettings['sync']>) {
  const removed = patch.datasets ? settings.sync.datasets.filter(id => !patch.datasets!.includes(id)) : [];
  saveSettings({ sync: { ...settings.sync, ...patch } });
  if (removed.length) {
    // Deselected: this device stops synchronising it; a later local deletion is not sent to the cloud.
    const s = await stateStore.load();
    for (const id of removed) delete s.base[`dataset:${id}`];
    await stateStore.save(s);
  }
}

export async function deleteCloudData(password: string) {
  try {
    await provider().deleteCloudData(password);
    await stateStore.save(emptyState());
    saveSettings({ sync: { ...settings.sync, paused: true }, lastCloudBackup: null });
    await logLocal({ type: null, id: null, label: 'Cloud data', op: 'delete-cloud', localVersion: null, cloudVersion: null, result: 'ok', reason: 'All synchronised items and cloud backups deleted on the server. Local data unchanged; synchronisation paused.' });
  } catch (e) { failed(e); }
}
export async function deleteAccount(password: string) {
  try {
    await provider().deleteAccount(password);
    session = null;
    memoryToken = null;
    writeJSON(SESSION, null);
    await stateStore.save(emptyState());
    saveSettings({ mode: 'local', consent: null, lastCloudBackup: null });
    // Shown by the storage-mode panel: the account panel is gone once the mode is LOCAL ONLY.
    setStatus({ phase: 'off', message: 'Account deleted. Data in this browser is unchanged; storage mode is LOCAL ONLY.' });
    await logLocal({ type: null, id: null, label: 'Cloud account', op: 'delete-cloud', localVersion: null, cloudVersion: null, result: 'ok', reason: 'Account and all its cloud data deleted on the server. Local data unchanged; storage mode set to LOCAL ONLY.' });
  } catch (e) { failed(e); }
}

// Automatic synchronisation: never at startup (the first attempt is 5 minutes after load), only in sync mode, signed
// in, with consent, not paused and with the tab visible; again soon after the connection returns.
if (typeof window !== 'undefined') {
  const due = () => settings.mode === 'sync' && !settings.sync.paused && !!session && hasConsent() && !document.hidden && !status.syncing;
  setInterval(() => { if (due() && Date.now() >= nextAuto) void syncNow().catch(() => undefined); }, 30_000);
  window.addEventListener('online', () => { if (syncState.failures > 0) nextAuto = Math.min(nextAuto, Date.now() + 5_000); });
  if (settings.mode !== 'local' && session) void verify();
}
