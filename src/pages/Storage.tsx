import { useEffect, useMemo, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { allowedDecisions, applyPlan, checkBackup, damagedInBackup, decodeOriginal, defaultDecision, dependentsOf, planRestore, reproducibility, type Backup, type Decision, type PlanItem } from '../data/backup.ts';
import { DeleteDatasets, downloadBackup, makeBackupFile } from '../components/DataSafety.tsx';
import { isStreamBackup, readBackupV3, readDataset } from '../data/backupStream.ts';
import { StatusBadge } from '../components/Engineering.tsx';
import { AccountPanel, CloudBackupsPanel, CloudUploadButtons, StorageModePanel, SyncPanel } from '../components/Cloud.tsx';
import { IntegrityPanel, MigrationPanel, QuarantinePanel } from '../components/StorageHealth.tsx';
import { btn, btnPrimary, DataTable, Modal, PageHeader, Panel, Stat } from '../components/ui.tsx';
import { commitConfigs, getConfigs, useConfigs } from '../data/configs.ts';
import { getDatasets, restoreDataset, storedPayloads, useDatasets, type DatasetMeta } from '../data/datasets.ts';
import { uploadBackup, useCloud } from '../storage/cloud.ts';
import { beginRestore, finishRestore, pendingRestore, rollbackRestore } from '../data/restoreGuard.ts';
import { clearReports, replaceReports, reportStore, useReports } from '../data/reports.ts';
import { recordsError } from '../storage/migrations.ts';
import { date } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { readJSON } from '../lib/storage.ts';
import { t as tx, tn } from '../i18n/index.ts';

const fmtBytes = (n: number | undefined) => (n === undefined ? '—' : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(0)} kB`);

const RECORD_BACKEND = { indexeddb: 'IndexedDB', localstorage: 'localStorage (not yet moved)', memory: 'memory only: not saved' } as const;
/** Serialised size, counted as UTF-16 like the browsers' own limits. */
const recordBytes = (...lists: object[][]) => lists.reduce((n, l) => n + JSON.stringify(l).length * 2, 0);

function localStorageBytes() {
  let n = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith('apex.')) n += (k.length + (localStorage.getItem(k)?.length ?? 0)) * 2; } } catch { /* blocked */ }
  return n;
}

export default function Storage() {
  const { metas, error, loaded } = useDatasets();
  const reports = useReports(), configs = useConfigs();
  const recordSize = useMemo(() => recordBytes(reports, configs), [reports, configs]);
  const [est, setEst] = useState<{ usage?: number; quota?: number; persisted?: boolean; supported: boolean }>({ supported: true });
  const [lastBackup, setLastBackup] = useState<string | null>(() => readJSON<string | null>('apex.lastBackup', null));
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [del, setDel] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<'configs' | 'reports' | null>(null);
  const [incoming, setIncoming] = useState<{ name: string; raw: unknown; n: number } | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const { settings } = useCloud();

  const refresh = async () => {
    const s = navigator.storage;
    if (!s?.estimate) return setEst({ supported: false });
    const e = await s.estimate();
    setEst({ usage: e.usage, quota: e.quota, persisted: s.persisted ? await s.persisted() : undefined, supported: true });
  };
  useEffect(() => { void refresh(); }, [metas.length, reports.length]);
  const toggle = (k: string) => setPick(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const backup = async (scope: 'complete' | 'selected') => {
    setBackupBusy(true); setBackupMsg(null);
    try {
      const b = scope === 'complete' ? await downloadBackup(metas, configs, reports, 'complete')
        : await downloadBackup(metas.filter(m => pick.has(`d:${m.id}`)), configs.filter(c => pick.has(`c:${c.id}`)), reports.filter(r => pick.has(`r:${r.id}`)), 'selected');
      setLastBackup(b.createdAt);
      const bad = damagedInBackup(b);
      setBackupMsg(bad.length ? `Backup downloaded, but ${bad.length} dataset(s) no longer match their fingerprint (${bad.map(d => d.name).join(', ')}): browser storage damaged them. A restore will refuse them; run “Check stored data” below.` : null);
    } catch (e) {
      // Very large backups can exhaust the tab's memory (peak about 15 × the file size in the 0.7 measurements).
      setBackupMsg(`The backup could not be created (${(e as Error).message}). Nothing was changed. Back up datasets one at a time from the list below, or close other tabs and retry.`);
    } finally { setBackupBusy(false); }
  };
  const pickedBackup = (scope: 'complete' | 'selected') => scope === 'complete' ? makeBackupFile(metas, configs, reports, 'complete')
    : makeBackupFile(metas.filter(m => pick.has(`d:${m.id}`)), configs.filter(c => pick.has(`c:${c.id}`)), reports.filter(r => pick.has(`r:${r.id}`)), 'selected');
  const cloudUpload = async (scope: 'complete' | 'selected') => { await uploadBackup(await pickedBackup(scope), scope === 'complete' ? 'complete backup' : `${pick.size} selected items`); };
  const datasetBytes = metas.reduce((a, m) => a + m.bytes, 0);

  return (
    <div className="space-y-3">
      <PageHeader title={tx('Storage & Backup')} subtitle={tx('What APEX keeps in this browser, how to back it up and restore it, and the optional cloud backup and synchronisation.')} />
      <MigrationPanel />
      {recordsError && <p role="alert" className="border border-red/60 px-3 py-2 text-[12px] text-red">{tn(recordsError)}</p>}
      <InterruptedRestore />
      <QuarantinePanel />
      <UsageWarning usage={est.usage} quota={est.quota} local={localStorageBytes()} />
      {!SITE && <StorageModePanel localBytes={est.usage} lastBackup={lastBackup} />}
      <Panel title={tx('Storage')}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <Stat label={tx('Site storage used')} value={est.supported ? fmtBytes(est.usage) : 'not reported'} hint={tx('browser estimate, all APEX storage')} />
          <Stat label={tx('Available')} value={est.supported && est.quota !== undefined && est.usage !== undefined ? fmtBytes(est.quota - est.usage) : 'not reported'} hint={tx('quota minus usage, browser estimate')} />
          <Stat label={tx('Datasets (IndexedDB)')} value={metas.length} hint={tx('{0} of originals', { 0: fmtBytes(datasetBytes) })} />
          <Stat label={tx('Reports and configurations')} value={`${reports.length} · ${configs.length}`} hint={tx('{0}, about {1}', { 0: tx(RECORD_BACKEND[reportStore.backend()]), 1: fmtBytes(recordSize) })} />
          <Stat label={tx('localStorage')} value={fmtBytes(localStorageBytes())} hint={tx('preferences and settings')} />
        </div>
        <p className="mt-2 text-[12px]">{tx('Last backup:')} <span className="num">{lastBackup ? date(lastBackup, true) : tx('never')}</span> {tx('· persistence:')} {est.persisted === undefined ? tx('not reported by this browser') : est.persisted ? tx('granted (the browser won’t evict data under storage pressure)') : tx('not granted')}
          {est.persisted === false && <button className={`${btn} ml-2`} onClick={async () => { await navigator.storage.persist?.(); await refresh(); }}>{tx('Request persistent storage')}</button>}</p>
        <p className="mt-2 text-[12px] text-muted">{tx('All of this lives in this browser on this device and is deleted if you clear site data, use private browsing, or the browser evicts it. Persistent storage only lowers the eviction risk. Keep backups of anything you need; cloud backup and synchronisation are optional and off unless you turn them on above.')}</p>
        {!loaded && <p className="text-[12px] text-muted">{tx('Reading datasets…')}</p>}
        {error && <p role="alert" className="text-[12px] text-red">{tx('IndexedDB problem:')} {tn(error)}{tx('. Imported data is kept for this visit only.')}</p>}
      </Panel>

      {settings.mode !== 'local' && <AccountPanel />}

      <Panel title={tx('Backup')}>
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={backupBusy} onClick={() => backup('complete')}><Download size={13} aria-hidden /> {tx('Complete backup')}</button>
          <button className={btn} disabled={!pick.size || backupBusy} onClick={() => backup('selected')}><Download size={13} aria-hidden /> {tx('Backup selected (')}{tn(pick.size)})</button>
          {backupBusy && <span role="status" className="self-center text-[12px] text-muted">{tx('Creating the backup…')}</span>}
        </div>
        {datasetBytes > 40e6 && <p className="mt-1 text-[11px] text-orange">{tx('A complete backup will be about {0}. Creating it needs several times that in memory; if it fails, back up datasets one at a time.', { 0: fmtBytes(datasetBytes * 4 / 3) })}</p>}
        {settings.mode !== 'local' && <CloudUploadButtons upload={cloudUpload} selected={pick.size} />}
        {backupMsg && <p role="alert" className="mt-2 text-[12px] text-orange">{tn(backupMsg)}</p>}
        <p className="mt-1 text-[11px] text-muted">{tx('One file (format v3, .ndjson: one JSON object per line) with a manifest (dataset hashes, report and configuration identifiers, model versions), originals in chunks, processed copies, report snapshots, configurations, reports and their reproducibility metadata, plus a SHA-256 hash chain over every line. Large datasets are written and restored one at a time, so the file never has to fit in memory at once. Workflow progress and preferences are not included. Backups from APEX 0.3–0.7 (formats v1 and v2) still restore.')}</p>
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          {([['Datasets', metas.map(m => ({ k: `d:${m.id}`, label: m.name, sub: `${m.kind} · ${m.id.slice(0, 10)}` }))], ['Configurations', configs.map(c => ({ k: `c:${c.id}`, label: c.name, sub: `${c.type} · v${c.version}` }))], ['Reports', reports.map(r => ({ k: `r:${r.id}`, label: r.title, sub: date(r.createdAt) }))]] as const).map(([title, items]) => (
            <fieldset key={title} className="min-w-0 max-h-56 overflow-y-auto border border-line p-2">
              <legend className="label px-1">{tn(title)} ({tn(items.length)})</legend>
              {items.map(i => <label key={i.k} className="flex items-start gap-2 py-0.5 text-[12px]"><input type="checkbox" className="mt-0.5" checked={pick.has(i.k)} onChange={() => toggle(i.k)} /><span className="min-w-0"><span className="block truncate">{tn(i.label)}</span><span className="num text-[10px] text-muted">{tn(i.sub)}</span></span></label>)}
              {!items.length && <p className="text-[11px] text-muted">{tx('None.')}</p>}
            </fieldset>
          ))}
        </div>
      </Panel>

      {settings.mode !== 'local' && <CloudBackupsPanel onInspect={(name, raw) => setIncoming(i => ({ name, raw, n: (i?.n ?? 0) + 1 }))} />}
      {settings.mode === 'sync' && <SyncPanel />}
      <ItemExport />
      <Restore incoming={incoming} />
      <IntegrityPanel onDelete={setDel} />
      <RecoveryGuide />

      <Panel title={tx('Delete stored data')}>
        <div className="flex flex-wrap gap-2">
          <button className={`${btn} text-red`} disabled={!metas.length} onClick={() => setDel(metas.map(m => m.id))}>{tx('Delete all datasets…')}</button>
          <button className={`${btn} text-red`} disabled={!configs.length} onClick={() => setConfirm('configs')}>{tx('Delete all configurations…')}</button>
          <button className={`${btn} text-red`} disabled={!reports.length} onClick={() => setConfirm('reports')}>{tx('Delete all reports…')}</button>
        </div>
        <p className="mt-1 text-[11px] text-muted">{tx('Dataset deletion shows every report and configuration that depends on the data before anything is removed.')}</p>
      </Panel>
      <DeleteDatasets ids={del} onClose={() => setDel([])} />
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'configs' ? tx('Delete all configurations') : tx('Delete all reports')}>
        <p>{tx('This permanently removes')} {confirm === 'configs' ? tx('{0} configurations and their version history', { 0: configs.length }) : tx('{0} reports', { 0: reports.length })} {tx('from this browser. Export a backup first if you may need them.')}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className={btn} onClick={() => setConfirm(null)}>{tx('Cancel')}</button>
          <button className={`${btn} border-red/70 text-red`} onClick={() => { void (confirm === 'configs' ? commitConfigs([]) : clearReports()); setConfirm(null); }}>{tx('Delete')}</button>
        </div>
      </Modal>
    </div>
  );
}

function Restore({ incoming }: { incoming: { name: string; raw: unknown; n: number } | null }) {
  const { metas } = useDatasets();
  const reports = useReports(), configs = useConfigs();
  const [check, setCheck] = useState<{ name: string; errors: string[]; warnings: string[]; backup?: Backup; file?: Blob } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const plan: PlanItem[] = check?.backup ? planRestore(check.backup, { datasets: metas, reports, configs }) : [];
  const inspect = async (name: string, raw: unknown) => {
    setDone(null);
    let c: { ok: boolean; errors: string[]; warnings: string[]; backup?: Backup }, file: Blob | undefined;
    if (raw instanceof Blob && (await isStreamBackup(raw))) {
      // Format v3: checked as a stream; dataset originals stay in the file until they are restored.
      file = raw;
      c = await readBackupV3(raw, p => setProgress(`Checking the backup: ${Math.round((p.done / Math.max(1, p.total)) * 100)} %`));
      setProgress(null);
    } else {
      let parsed: unknown = raw;
      if (raw instanceof Blob) { try { parsed = JSON.parse(await raw.text()); } catch { setCheck({ name, errors: ['The file is not valid JSON.'], warnings: [] }); return; } }
      c = await checkBackup(parsed);
    }
    setCheck({ name, ...c, file });
    if (c.backup) setDecisions(Object.fromEntries(planRestore(c.backup, { datasets: metas, reports, configs }).map(p => [p.key, defaultDecision(p)])));
  };
  // Each cloud backup opened for inspection has a new sequence number.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (incoming) void inspect(incoming.name, incoming.raw); }, [incoming?.n]);
  const replacing = plan.filter(p => decisions[p.key] === 'replace');

  const apply = async () => {
    const b = check!.backup!;
    const res = applyPlan(b, decisions, { reports, configs: getConfigs() }, () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`);
    // Save what the restore can change; any failure rolls everything back.
    const snap = await beginRestore(res.datasets.filter(d => metas.some(m => m.id === d.meta.id)).map(d => metas.find(m => m.id === d.meta.id)!), res.datasets.filter(d => !metas.some(m => m.id === d.meta.id)).map(d => d.meta.id));
    try {
      for (const [i, d] of res.datasets.entries()) {
        setProgress(`Restoring dataset ${i + 1} of ${res.datasets.length}: ${d.meta.name}`);
        // v3: read from the file one at a time and checked against its fingerprint; v1/v2: already in memory.
        const src = check!.file ? await readDataset(check!.file, d.meta.id) : { original: d.original ? decodeOriginal(d.original) : null, processed: d.processed };
        await restoreDataset(d.meta, src.original, src.processed);
      }
      setProgress(null);
      if (!(await replaceReports(res.reports)) || !(await commitConfigs(res.configs))) throw new Error('browser storage refused the write (storage full or blocked)');
      await finishRestore();
      // Restored reports are checked against their original dataset identifiers and model versions.
      const stored = new Set(getDatasets().map(m => m.id)), classes = new Map<string, number>();
      for (const r of b.contents.reports.filter(x => (decisions[`report:${x.id}`] ?? 'skip') !== 'skip')) { const c = reproducibility(r, stored).status; classes.set(c, (classes.get(c) ?? 0) + 1); }
      setDone(`Restored: ${res.counts.added} added, ${res.counts.replaced} replaced, ${res.counts.copied} added as copies, ${res.counts.skipped} skipped.${classes.size ? ` Restored reports checked against their dataset identifiers and model versions: ${[...classes].map(([k, n]) => `${n} ${k}`).join(', ')}.` : ''}`);
    } catch (e) {
      setProgress(null);
      await rollbackRestore(snap);
      setDone(`Restore failed and was rolled back; your data is as it was before. Reason: ${(e as Error).message}. Free space (export a backup, then delete old reports or datasets) and try again.`);
    }
    setCheck(null);
    setConfirmReplace(false);
  };

  return (
    <Panel title={tx('Restore')}>
      <label className="flex cursor-pointer items-center gap-2 border border-dashed border-line px-3 py-3 hover:border-muted">
        <Upload size={16} className="text-cyan" aria-hidden />
        <span><span className="font-semibold">{tx('Choose a backup file')}</span> <span className="text-muted">{tx('· nothing is changed until you confirm')}</span></span>
        <input type="file" accept=".ndjson,.json,application/json,application/x-ndjson" className="sr-only" onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          await inspect(f.name, f);
        }} />
      </label>
      {progress && <p role="status" className="mt-2 text-[12px] text-muted">{tn(progress)}</p>}
      {done && <p role="status" className="mt-2 text-[12px]">{tn(done)}</p>}
      {check && (
        <div className="mt-3 space-y-2 text-[12px]">
          <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{tn(check.name)}</span> <StatusBadge status={check.backup ? 'VALID' : 'INVALID'} /></p>
          {check.backup && <p className="num text-muted">{tx('Created')} {date(check.backup.createdAt, true)} {tx('· APEX')} {tn(check.backup.appVersion)} {tx('· backup format v')}{tn(check.backup.formatVersion)} · {tn(check.backup.scope)} {tx('· checksum verified ·')} {tn(check.backup.contents.datasets.length)} {tx('datasets,')} {tn(check.backup.contents.configs.length)} {tx('configurations,')} {tn(check.backup.contents.reports.length)} {tx('reports')}</p>}
          {check.errors.map(m => <p key={m} role="alert" className="text-red">{tn(m)}</p>)}
          {check.warnings.map(m => <p key={m} className="text-orange">{tn(m)}</p>)}
          {check.backup && (
            <>
              <DataTable caption={tx('Restore preview')} rows={plan} rowKey={p => p.key}
                columns={[
                  { key: 'k', label: tx('Type'), render: p => p.kind },
                  { key: 'l', label: tx('Item'), render: p => <span className="whitespace-normal">{tn(p.label)} <span className="num text-[10px] text-muted">{p.id.slice(0, 12)}</span></span>, className: 'min-w-[200px]' },
                  { key: 's', label: tx('Status'), render: p => <StatusBadge status={p.status === 'new' ? 'NEW' : p.status === 'identical' ? 'MATCH' : 'DIFFERENCE'} /> },
                  { key: 'd', label: tx('Detail'), render: p => <span className="text-muted">{tn(p.detail)}</span> },
                  {
                    key: 'a', label: tx('Action'), render: p => (
                      <select aria-label={tx('Action for {0}', { 0: p.label })} className="h-7 border border-line bg-panel-2 px-1" value={decisions[p.key]} onChange={e => setDecisions({ ...decisions, [p.key]: e.target.value as Decision })}>
                        {allowedDecisions(p).map(d => <option key={d} value={d}>{tn(({ add: 'Add', skip: 'Skip', replace: 'Replace existing', copy: 'Keep both (new id)' })[d])}</option>)}
                      </select>
                    ),
                  },
                ]} />
              <div className="flex gap-2">
                <button className={btnPrimary} onClick={() => (replacing.length ? setConfirmReplace(true) : apply())}>{tx('Restore selected')}</button>
                <button className={btn} onClick={() => setCheck(null)}>{tx('Cancel')}</button>
              </div>
            </>
          )}
        </div>
      )}
      <Modal open={confirmReplace} onClose={() => setConfirmReplace(false)} title={tx('Replace existing data')}>
        <p>{tn(replacing.length)} {tx('existing item(s) will be overwritten with the backup’s version:')}</p>
        <ul className="mt-2 list-disc pl-5 text-[12px]">{replacing.map(p => <li key={p.key}>{tn(p.kind)}: {tn(p.label)}</li>)}</ul>
        <div className="mt-4 flex justify-end gap-2"><button className={btn} onClick={() => setConfirmReplace(false)}>{tx('Cancel')}</button><button className={`${btn} border-red/70 text-red`} onClick={apply}>{tx('Replace and restore')}</button></div>
      </Modal>
    </Panel>
  );
}

/** A restore that started but never finished (tab closed, crash): offer the rollback saved before it began. */
function InterruptedRestore() {
  const [pending, setPending] = useState(pendingRestore());
  const [msg, setMsg] = useState<string | null>(null);
  if (!pending && !msg) return null;
  return (
    <Panel title={tx('Interrupted restore')}>
      {msg ? <p role="status" className="text-[12px]">{tn(msg)}</p> : (
        <>
          <p className="text-[12px]">{tx('A restore started on {0} did not finish (the tab may have closed). The state before it was saved.', { 0: date(pending!.startedAt, true) })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={btnPrimary} onClick={async () => { const ok = await rollbackRestore(); setPending(null); setMsg(ok ? 'Rolled back to the state before the interrupted restore.' : 'No saved state was found; nothing was changed.'); }}>{tx('Roll back to the state before the restore')}</button>
            <button className={btn} onClick={async () => { await finishRestore(); setPending(null); setMsg('Kept the current state.'); }}>{tx('Keep the current state')}</button>
          </div>
        </>
      )}
    </Panel>
  );
}

/** Warns before storage runs out and says how to recover. */
function UsageWarning({ usage, quota, local }: { usage?: number; quota?: number; local: number }) {
  const share = usage !== undefined && quota ? usage / quota : null;
  const warnings = [
    ...(share !== null && share >= 0.8 ? [`Site storage is ${(share * 100).toFixed(0)} % full (browser estimate).`] : []),
    ...(local > 4 * 1024 * 1024 ? [`Reports and configurations use ${fmtBytes(local)} of localStorage, which browsers often limit to about 5 MB per site.`] : []),
  ];
  if (!warnings.length) return null;
  return (
    <div role="alert" className="border border-orange/60 bg-panel px-3 py-2 text-[12px]">
      {warnings.map(w => <p key={w} className="text-orange">{tn(w)}</p>)}
      <p className="mt-1 text-muted">{tx('Export a complete backup now, then delete datasets or reports you no longer need. If the browser refuses a write, APEX keeps your existing data and shows an error.')}</p>
    </div>
  );
}

/** Export one dataset (with what depends on it), its original file, or one report with its datasets. */
function ItemExport() {
  const { metas } = useDatasets();
  const reports = useReports(), configs = useConfigs();
  const original = async (m: DatasetMeta) => {
    const { original: o } = await storedPayloads(m.id);
    if (o === undefined) return;
    const blob = o instanceof Uint8Array ? new Blob([new Uint8Array(o)]) : new Blob([typeof o === 'string' ? o : JSON.stringify(o, null, 1)], { type: typeof o === 'string' ? 'text/csv' : 'application/json' });
    const url = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href: url, download: m.kind === 'imported-file' ? m.name : `${m.id.slice(0, 12)}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const forDataset = (m: DatasetMeta) => dependentsOf([m.id], reports, configs);
  return (
    <Panel title={tx('Dataset and report export')} bodyClass="p-0">
      <DataTable caption={tx('Datasets')} rows={metas} rowKey={m => m.id} empty={tx('No datasets.')}
        columns={[
          { key: 'n', label: tx('Dataset'), render: m => <span>{m.name} <span className="num text-muted">· {m.id.slice(0, 10)}</span></span>, className: 'whitespace-normal min-w-[200px]' },
          { key: 'd', label: tx('Used by'), render: m => { const d = forDataset(m); return tx('{0} reports · {1} configurations', { 0: d.reports.length, 1: d.configs.length }); } },
          { key: 'a', label: tx('Export'), render: m => <span className="flex gap-1.5"><button className={btn} onClick={() => { const d = forDataset(m); void downloadBackup([m], d.configs, d.reports, 'selected', 'dataset'); }}>{tx('Backup file')}</button><button className={btn} onClick={() => void original(m)}>{tx('Original')}</button></span> },
        ]} />
      <DataTable caption={tx('Reports')} rows={reports} rowKey={r => r.id} empty={tx('No reports.')}
        columns={[
          { key: 't', label: tx('Report'), render: r => tn(r.title), className: 'whitespace-normal min-w-[200px]' },
          { key: 'd', label: tx('Datasets'), render: r => r.datasets?.length ?? 0, mono: true, align: 'right' },
          { key: 'a', label: tx('Export'), render: r => <button className={btn} onClick={() => void downloadBackup(metas.filter(m => r.datasets?.some(d => d.id === m.id)), configs.filter(c => c.id === r.config?.id), [r], 'selected', 'report')}>{tx('Report with its datasets')}</button> },
        ]} />
      <p className="px-3 py-2 text-[11px] text-muted">{tx('Backup files use the same verified format as complete backups (checksum, dataset fingerprints) and restore through the same preview. “Original” downloads the file exactly as imported, or the stored API snapshot as JSON.')}</p>
    </Panel>
  );
}

function RecoveryGuide() {
  const steps = [
    'Data missing after clearing site data or private browsing: restore your latest backup file below; nothing can be recovered without one.',
    'Storage full: export a complete backup, delete old datasets or reports, then import again.',
    'Backup rejected as damaged or changed: the checksum or a dataset fingerprint no longer matches; use an earlier backup file. Nothing is restored from a file that fails verification.',
    'Backup from a newer APEX version: update APEX first; older apps refuse newer formats instead of guessing.',
    'Restore interrupted: the next visit to this page offers a rollback to the state before that restore.',
  ];
  return (
    <Panel title={tx('Recovery guidance')}>
      <ul className="list-disc space-y-0.5 pl-5 text-[12px]">{steps.map(x => <li key={x}>{tx(x)}</li>)}</ul>
      <p className="mt-2 text-[11px] text-muted">{tx('Cloud backup and synchronisation are optional (storage mode above) and need an APEX cloud server. In LOCAL ONLY mode nothing leaves this browser.')}</p>
    </Panel>
  );
}
