// Storage mode, cloud account, upload consent, cloud backups and synchronisation controls (Storage & Backup page),
// plus the cloud indicator in the status bar. All cloud features stay off in LOCAL ONLY mode.
import { useEffect, useState, type ReactNode } from 'react';
import { CloudUpload, RefreshCw, Trash2 } from 'lucide-react';
import { href } from '../app/router.ts';
import { useDatasets } from '../data/datasets.ts';
import { date } from '../lib/format.ts';
import {
  changePassword, cloudUsage, deleteAccount, deleteBackup, deleteCloudData, downloadBackup, giveConsent, hasConsent, listBackups, pendingChanges, register, sessionMode,
  PHASE_TEXT, setMode, setSelection, setServerUrl, signIn, signOut, syncNow, useCloud, verify, type StorageMode,
} from '../storage/cloud.ts';
import type { BackupHeader, CloudUsage } from '../storage/provider.ts';
import { btn, btnPrimary, DataTable, Modal, Notice, Panel, Stat } from './ui.tsx';
import { t as tx, tn } from '../i18n/index.ts';

const fmtBytes = (n: number | undefined | null) => (n == null ? '—' : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(0)} kB`);
export const MODES: { value: StorageMode; label: string; detail: string }[] = [
  { value: 'local', label: 'LOCAL ONLY', detail: 'Everything stays in this browser. No account, no uploads. All analysis tools work.' },
  { value: 'backup', label: 'LOCAL + CLOUD BACKUP', detail: 'Work locally; upload backups you choose to your APEX cloud server and restore them after inspecting them.' },
  { value: 'sync', label: 'LOCAL + CLOUD SYNC', detail: 'Also synchronise the item types and datasets you select between your devices. Works offline; conflicts are shown for your decision.' },
];
const errText = (e: unknown) => (e as Error).message;

/** Runs an async action, reporting its error text instead of throwing into React. */
function useAction() {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); if (ok) setMsg({ ok: true, text: ok }); } catch (e) { setMsg({ ok: false, text: errText(e) }); }
    setBusy(false);
  };
  const out = msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-[12px] ${msg.ok ? '' : 'text-red'}`}>{tn(msg.text)}</p>;
  return { busy, run, out };
}

export function StorageModePanel({ localBytes, lastBackup }: { localBytes: number | undefined; lastBackup: string | null }) {
  const { settings, status, syncState, email } = useCloud();
  const [usage, setUsage] = useState<CloudUsage | null>(null);
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  useEffect(() => {
    if (status.phase === 'connected') void cloudUsage().then(setUsage).catch(() => setUsage(null));
    if (settings.mode === 'sync') void pendingChanges().then(p => setPendingCount(p.length)).catch(() => setPendingCount(null));
  }, [status.phase, settings.mode, syncState.lastSync]);
  return (
    <Panel title={tx('Storage mode')}>
      <fieldset className="min-w-0">
        <legend className="sr-only">{tx('Storage mode')}</legend>
        <div className="grid gap-2 md:grid-cols-3">
          {MODES.map(m => (
            <label key={m.value} className={`flex cursor-pointer items-start gap-2 border px-3 py-2 ${settings.mode === m.value ? 'border-lime/70 bg-panel-2' : 'border-line hover:border-muted'}`}>
              <input type="radio" name="storage-mode" className="mt-1" checked={settings.mode === m.value} onChange={() => setMode(m.value)} />
              <span><span className="num block text-[12px] font-semibold">{tx(m.label)}</span><span className="text-[11px] text-muted">{tx(m.detail)}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat small label={tx('Current mode')} value={tx(MODES.find(m => m.value === settings.mode)!.label)} />
        <Stat small label={tx('Cloud status')} value={tx(PHASE_TEXT[status.phase])} hint={email ?? undefined} />
        <Stat small label={tx('Local storage used')} value={fmtBytes(localBytes)} hint={tx('browser estimate')} />
        <Stat small label={tx('Cloud storage used')} value={usage ? `${fmtBytes(usage.recordBytes + usage.backupBytes)} / ${fmtBytes(usage.quotaBytes)}` : tx('not available')} hint={usage ? tx('{0} items · {1} backups', { 0: usage.records, 1: usage.backups }) : tx('shown when connected')} />
        <Stat small label={tx('Last backup file')} value={lastBackup ? date(lastBackup, true) : tx('never')} />
        <Stat small label={tx('Last cloud backup')} value={settings.lastCloudBackup ? date(settings.lastCloudBackup.at, true) : tx('never')} />
        <Stat small label={tx('Last synchronisation')} value={syncState.lastSync ? date(syncState.lastSync, true) : tx('never')} hint={settings.mode === 'sync' && settings.sync.paused ? tx('paused') : undefined} />
        <Stat small label={tx('Pending · decisions')} value={`${settings.mode === 'sync' ? pendingCount ?? '—' : '—'} · ${syncState.conflicts.length}`} hint={syncState.lastError ? tx('last error: {0}', { 0: syncState.lastError }) : undefined} />
      </div>
      {(status.phase === 'off' || status.phase === 'signed-out') && status.message && <p role="status" className="mt-2 text-[12px]">{tn(status.message)}</p>}
      {status.phase === 'offline' && <div className="mt-2"><Notice title="The cloud server can’t be reached." why="Changes made here are not backed up or synchronised until it answers." affected="Cloud backup and synchronisation only. Analysis tools and the data in this browser are not affected." action="Check the connection and the server address. Synchronisation retries automatically with increasing intervals." /></div>}
      {status.phase === 'expired' && <div className="mt-2"><Notice title="Your cloud session has expired." why="Without a valid session nothing can be uploaded or downloaded." affected="Cloud backup and synchronisation. Local data is unchanged." action="Sign in again below." /></div>}
      {status.phase === 'error' && status.message && <div className="mt-2"><Notice tone="error" title={status.message} why="The last cloud operation did not complete." affected="That operation only; local data is unchanged." action="Read the message, correct the settings if needed, and retry." /></div>}
      <p className="mt-2 text-[11px] text-muted">{tx('Cloud features need an APEX cloud server (server/ in the APEX repository) that you or your organisation runs. “Connected” is shown only after the server has confirmed your session.')}</p>
    </Panel>
  );
}

export function AccountPanel() {
  const { settings, status, email } = useCloud();
  const [url, setUrl] = useState(settings.serverUrl);
  const [cred, setCred] = useState({ email: '', password: '' });
  const [danger, setDanger] = useState<'data' | 'account' | null>(null);
  const [pw, setPw] = useState('');
  const [change, setChange] = useState<{ current: string; next: string } | null>(null);
  const a = useAction();
  const signedIn = !!email && status.phase !== 'signed-out' && status.phase !== 'expired';
  return (
    <Panel title={tx('Cloud account')}>
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void a.run(() => setServerUrl(url), 'Server address saved.'); }}>
        <label className="flex min-w-0 flex-1 flex-col gap-1"><span className="label">{tx('Server address')}</span>
          <input className="h-8 min-w-0 border border-line bg-panel-2 px-2 text-[13px]" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://apex.example.org" inputMode="url" autoComplete="url" /></label>
        <button className={btn} disabled={a.busy}>{tx('Save address')}</button>
        {signedIn && <button type="button" className={btn} disabled={a.busy} onClick={() => void a.run(verify)}><RefreshCw size={13} aria-hidden /> {tx('Check connection')}</button>}
      </form>
      {!settings.serverUrl ? <p className="mt-2 text-[12px] text-muted">{tx('Enter the address of an APEX cloud server to sign in.')}</p> : signedIn ? (
        <div className="mt-3 space-y-2 text-[12px]">
          <p>{tx('Signed in as')} <span className="num">{email}</span> · {tx(PHASE_TEXT[status.phase])}{status.checkedAt ? ` · ${date(status.checkedAt, true)}` : ''}</p>
          <p className="text-[11px] text-muted">{sessionMode() === 'memory' ? tx('Session kept in this page’s memory only: the server is on another site, so its cookie can’t be used here. Reloading the page signs you out.') : tx('Session held in an HttpOnly cookie set by the server: page scripts can’t read it.')}</p>
          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={a.busy} onClick={() => void a.run(signOut, 'Signed out. Data in this browser is unchanged.')}>{tx('Sign out')}</button>
            <button className={btn} disabled={a.busy} onClick={() => setChange({ current: '', next: '' })}>{tx('Change password…')}</button>
            <button className={`${btn} text-red`} disabled={a.busy} onClick={() => { setPw(''); setDanger('data'); }}>{tx('Delete cloud data…')}</button>
            <button className={`${btn} text-red`} disabled={a.busy} onClick={() => { setPw(''); setDanger('account'); }}>{tx('Delete account…')}</button>
          </div>
        </div>
      ) : (
        <form className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:items-end" onSubmit={e => { e.preventDefault(); void a.run(() => signIn(cred.email, cred.password)); }}>
          <label className="flex min-w-0 flex-col gap-1"><span className="label">{tx('Email')}</span><input className="h-8 min-w-0 border border-line bg-panel-2 px-2 text-[13px]" type="email" autoComplete="username" required value={cred.email} onChange={e => setCred({ ...cred, email: e.target.value })} /></label>
          <label className="flex min-w-0 flex-col gap-1"><span className="label">{tx('Password')}</span><input className="h-8 min-w-0 border border-line bg-panel-2 px-2 text-[13px]" type="password" autoComplete="current-password" required minLength={12} value={cred.password} onChange={e => setCred({ ...cred, password: e.target.value })} /></label>
          <button className={btnPrimary} disabled={a.busy}>{tx('Sign in')}</button>
          <button type="button" className={btn} disabled={a.busy || cred.password.length < 12} onClick={() => void a.run(() => register(cred.email, cred.password), 'Account created and signed in.')}>{tx('Create account')}</button>
          <p className="text-[11px] text-muted sm:col-span-4">{tx('Passwords need at least 12 characters. A forgotten password is reset with a one-time code from the server operator.')}</p>
        </form>
      )}
      {a.out}
      <Modal open={!!change} onClose={() => setChange(null)} title={tx('Change password')}>
        <form className="space-y-2 text-[12px]" onSubmit={e => { e.preventDefault(); const c = change!; setChange(null); void a.run(() => changePassword(c.current, c.next), 'Password changed. Every other device was signed out.'); }}>
          <label className="flex flex-col gap-1"><span className="label">{tx('Current password')}</span><input className="h-8 border border-line bg-panel-2 px-2 text-[13px]" type="password" autoComplete="current-password" required value={change?.current ?? ''} onChange={e => setChange(c => c && { ...c, current: e.target.value })} /></label>
          <label className="flex flex-col gap-1"><span className="label">{tx('New password (at least 12 characters)')}</span><input className="h-8 border border-line bg-panel-2 px-2 text-[13px]" type="password" autoComplete="new-password" required minLength={12} value={change?.next ?? ''} onChange={e => setChange(c => c && { ...c, next: e.target.value })} /></label>
          <p className="text-muted">{tx('All sessions of this account end, on every device; this browser continues with a new session.')}</p>
          <div className="flex justify-end gap-2"><button type="button" className={btn} onClick={() => setChange(null)}>{tx('Cancel')}</button><button className={btnPrimary} disabled={(change?.next.length ?? 0) < 12 || !change?.current}>{tx('Change password')}</button></div>
        </form>
      </Modal>
      <Modal open={!!danger} onClose={() => setDanger(null)} title={danger === 'account' ? tx('Delete cloud account') : tx('Delete cloud data')}>
        <div className="space-y-2 text-[12px]">
          <p>{danger === 'account' ? tx('Deletes your account and every synchronised item and cloud backup on the server. It can’t be undone.') : tx('Deletes every synchronised item and cloud backup on the server. Your account stays; synchronisation is paused.')}</p>
          <p className="font-semibold">{tx('Everything in this browser stays as it is. Other devices keep their local copies and will ask before deleting anything.')}</p>
          <label className="flex flex-col gap-1"><span className="label">{tx('Confirm with your password')}</span><input className="h-8 border border-line bg-panel-2 px-2 text-[13px]" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></label>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button className={btn} onClick={() => setDanger(null)}>{tx('Cancel')}</button>
          <button className={`${btn} border-red/70 text-red`} disabled={!pw || a.busy} onClick={() => { const d = danger; setDanger(null); void a.run(() => (d === 'account' ? deleteAccount(pw) : deleteCloudData(pw)), d === 'account' ? undefined : 'Cloud data deleted. Data in this browser is unchanged; synchronisation is paused.'); }}>{tx('Delete')}</button>
        </div>
      </Modal>
    </Panel>
  );
}

/** Shown before the first upload to a server: what is uploaded, where, how it is protected, and how to delete it. */
export function ConsentDialog({ open, onClose, onAgree }: { open: boolean; onClose: () => void; onAgree: () => void }) {
  const { settings } = useCloud();
  const [ok, setOk] = useState(false);
  const rows: [string, ReactNode][] = [
    ['What is uploaded', tx('Only what you choose: backup files you upload, and in sync mode the item types you enable (reports with their tables, charts and notes; analysis configurations) and the datasets you select (the original file bytes, the processed copy and the validation result). Imported WEC files and telemetry are never uploaded unless you select them.')],
    ['Where it is stored', <>{tx('On the APEX cloud server at')} <span className="num break-all">{settings.serverUrl}</span>{tx(', in its SQLite database file, under your account. Whoever operates that server controls the machine it runs on.')}</>],
    ['Encryption', tx('In transit: HTTPS when the address starts with https://. At rest: not encrypted by APEX; only if the server’s disk is encrypted. It is not end-to-end encrypted: the server operator can read the data.')],
    ['Synchronisation', tx('Copies the selected items between devices signed in to this account. Changes made on both sides, and deletions, are never applied without your decision.')],
    ['Deleting cloud data', tx('“Delete cloud data” removes synchronised items and cloud backups and keeps the account; “Delete account” removes the account too. Both need your password.')],
    ['What stays in this browser', tx('Everything. Signing out or deleting cloud data never deletes data stored in this browser.')],
  ];
  return (
    <Modal open={open} onClose={onClose} title={tx('Before the first upload')}>
      <dl className="max-h-[55vh] space-y-2 overflow-y-auto text-[12px]">{rows.map(([k, v]) => <div key={k}><dt className="label">{tx(k)}</dt><dd>{v}</dd></div>)}</dl>
      <label className="mt-3 flex items-start gap-2 text-[12px]"><input type="checkbox" className="mt-0.5" checked={ok} onChange={e => setOk(e.target.checked)} />{tx('I have read this and agree to upload the data I select to this server.')}</label>
      <div className="mt-4 flex justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Cancel')}</button>
        <button className={btnPrimary} disabled={!ok} onClick={() => { giveConsent(); onAgree(); }}>{tx('Agree and continue')}</button>
      </div>
    </Modal>
  );
}

/** Wraps an upload so the consent dialog comes first when it has not been given for this server. */
export function useConsentGate() {
  const [pendingAction, setPending] = useState<(() => void) | null>(null);
  const gate = (fn: () => void) => (hasConsent() ? fn() : setPending(() => fn));
  const dialog = <ConsentDialog open={!!pendingAction} onClose={() => setPending(null)} onAgree={() => { const f = pendingAction; setPending(null); f?.(); }} />;
  return { gate, dialog };
}

export function CloudBackupsPanel({ onInspect }: { onInspect: (name: string, raw: unknown) => void }) {
  const { status, settings } = useCloud();
  const [list, setList] = useState<BackupHeader[] | null>(null);
  const [del, setDel] = useState<BackupHeader | null>(null);
  const a = useAction();
  const load = () => a.run(async () => setList(await listBackups()));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (status.phase === 'connected') void load(); }, [status.phase, settings.lastCloudBackup?.id]);
  return (
    <Panel title={tx('Cloud backups')} actions={<button className={btn} disabled={a.busy || status.phase !== 'connected'} onClick={() => void load()}><RefreshCw size={13} aria-hidden /> {tx('Refresh')}</button>} bodyClass="p-0">
      {status.phase !== 'connected' ? <p className="p-3 text-[12px] text-muted">{tx('Sign in to a cloud server to list your cloud backups.')}</p> : (
        <DataTable caption={tx('Cloud backups')} rows={list ?? []} rowKey={b => b.id} empty={list ? tx('No cloud backups yet. Upload one from the Backup panel.') : tx('Loading…')}
          columns={[
            { key: 'c', label: tx('Created'), render: b => date(b.createdAt, true), mono: true },
            { key: 'l', label: tx('Label'), render: b => b.label, className: 'whitespace-normal min-w-[120px]' },
            { key: 'v', label: tx('APEX · format'), render: b => `${b.appVersion ?? '—'} · v${b.formatVersion ?? '—'}`, mono: true },
            { key: 's', label: tx('Size'), render: b => fmtBytes(b.bytes), mono: true, align: 'right' },
            { key: 'h', label: tx('SHA-256'), render: b => b.sha256.slice(0, 12), mono: true },
            { key: 'a', label: tx('Actions'), render: b => (
              <span className="flex gap-1.5">
                <button className={btn} disabled={a.busy} onClick={() => void a.run(async () => onInspect(`${b.label} (cloud, ${date(b.createdAt, true)})`, await downloadBackup(b)), 'Downloaded and verified against the upload hash. Inspect it in the Restore panel below before restoring anything.')}>{tx('Inspect and restore…')}</button>
                <button className={`${btn} text-red`} aria-label={tx('Delete cloud backup {0}', { 0: b.label })} disabled={a.busy} onClick={() => setDel(b)}><Trash2 size={13} aria-hidden /></button>
              </span>
            ) },
          ]} />
      )}
      <div className="px-3 pb-2">{a.out}</div>
      <Modal open={!!del} onClose={() => setDel(null)} title={tx('Delete cloud backup')}>
        <p className="text-[12px]">{tx('Deletes the cloud backup “{0}” from the server. Local data and backup files you downloaded are not affected.', { 0: del?.label ?? '' })}</p>
        <div className="mt-4 flex justify-end gap-2"><button className={btn} onClick={() => setDel(null)}>{tx('Cancel')}</button>
          <button className={`${btn} border-red/70 text-red`} onClick={() => { const b = del!; setDel(null); void a.run(async () => { await deleteBackup(b.id); setList(l => (l ?? []).filter(x => x.id !== b.id)); }, 'Cloud backup deleted.'); }}>{tx('Delete')}</button></div>
      </Modal>
    </Panel>
  );
}

export function SyncPanel() {
  const { settings, status, syncState } = useCloud();
  const { metas } = useDatasets();
  const a = useAction();
  const { gate, dialog } = useConsentGate();
  const sel = settings.sync;
  const toggleDataset = (id: string) => void setSelection({ datasets: sel.datasets.includes(id) ? sel.datasets.filter(x => x !== id) : [...sel.datasets, id] });
  const run = () => gate(() => void a.run(async () => { const s = await syncNow(); if (s) return s; }, 'Synchronisation finished. See Synchronisation history for each item.'));
  return (
    <Panel title={tx('Synchronisation')} actions={<a className="text-[12px] text-cyan underline" href={href('/settings/sync')}>{tx('History and decisions')}{syncState.conflicts.length ? ` (${syncState.conflicts.length})` : ''}</a>}>
      <div className="grid gap-3 lg:grid-cols-2">
        <fieldset className="min-w-0 border border-line p-2">
          <legend className="label px-1">{tx('Item types to synchronise')}</legend>
          <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={sel.reports} onChange={e => void setSelection({ reports: e.target.checked })} />{tx('Reports (with their reproducibility metadata)')}</label>
          <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={sel.configs} onChange={e => void setSelection({ configs: e.target.checked })} />{tx('Analysis configurations')}</label>
          <p className="mt-1 text-[11px] text-muted">{tx('A report synchronised without its datasets reads as SOURCE DATA UNAVAILABLE on the other device until the datasets are there too.')}</p>
        </fieldset>
        <fieldset className="min-w-0 max-h-48 overflow-y-auto border border-line p-2">
          <legend className="label px-1">{tx('Datasets to synchronise ({0} selected)', { 0: sel.datasets.filter(id => metas.some(m => m.id === id)).length })}</legend>
          {metas.map(m => <label key={m.id} className="flex items-start gap-2 py-0.5 text-[12px]"><input type="checkbox" className="mt-0.5" checked={sel.datasets.includes(m.id)} onChange={() => toggleDataset(m.id)} /><span className="min-w-0"><span className="block truncate">{tn(m.name)}</span><span className="num text-[10px] text-muted">{tn(m.kind)} · {fmtBytes(m.bytes)} · {m.id.slice(0, 10)}</span></span></label>)}
          {!metas.length && <p className="text-[11px] text-muted">{tx('No datasets stored.')}</p>}
          <p className="mt-1 text-[11px] text-muted">{tx('Datasets already in the cloud are downloaded to every device that synchronises. Unselecting stops this device from uploading changes to it.')}</p>
        </fieldset>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={a.busy || status.syncing || status.phase === 'signed-out' || status.phase === 'expired'} onClick={run}><RefreshCw size={13} aria-hidden /> {status.syncing ? tx('Synchronising…') : tx('Synchronise now')}</button>
        <button className={btn} onClick={() => void setSelection({ paused: !sel.paused })}>{sel.paused ? tx('Resume automatic synchronisation') : tx('Pause automatic synchronisation')}</button>
      </div>
      <p className="mt-2 text-[11px] text-muted">{tx('Automatic synchronisation runs every 5 minutes while this tab is open and visible (never at startup), and soon after the connection returns. Analysis tools never wait for it.')}</p>
      {a.out}
      {dialog}
    </Panel>
  );
}

/** Upload buttons for the Backup panel; the consent dialog comes first when needed. */
export function CloudUploadButtons({ upload, selected }: { upload: (scope: 'complete' | 'selected') => Promise<void>; selected: number }) {
  const { status } = useCloud();
  const a = useAction();
  const { gate, dialog } = useConsentGate();
  const go = (scope: 'complete' | 'selected') => gate(() => void a.run(() => upload(scope), 'Uploaded; the server’s SHA-256 matches the bytes sent.'));
  const off = a.busy || status.phase !== 'connected';
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        <button className={btn} disabled={off} onClick={() => go('complete')}><CloudUpload size={13} aria-hidden /> {tx('Upload complete backup to cloud')}</button>
        <button className={btn} disabled={off || !selected} onClick={() => go('selected')}><CloudUpload size={13} aria-hidden /> {tx('Upload selected to cloud ({0})', { 0: selected })}</button>
      </div>
      {status.phase !== 'connected' && <p className="mt-1 text-[11px] text-muted">{tx('Cloud upload needs a confirmed connection (sign in below).')}</p>}
      {a.out}
      {dialog}
    </div>
  );
}
