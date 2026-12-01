// Storage health on the Storage & Backup page: the last migration and its kept backup, values that could not be read
// (quarantined, never overwritten), and the on-demand integrity check of stored datasets.
import { useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { download } from '../data/reproduce.ts';
import { date } from '../lib/format.ts';
import { idbDelete } from '../lib/idb.ts';
import { discardQuarantined, quarantined, quarantinedValue, writeJSON } from '../lib/storage.ts';
import { checkIntegrity, exportOrphans, lastIntegrity, removeOrphans, type IntegrityReport } from '../storage/integrity.ts';
import { LAST, lastMigration, preMigrationBackup } from '../storage/migrations.ts';
import { btn, btnPrimary, Modal, Notice, Panel } from './ui.tsx';
import { t as tx } from '../i18n/index.ts';

export function MigrationPanel() {
  const [m, setM] = useState(lastMigration());
  const [confirm, setConfirm] = useState(false);
  if (!m) return null;
  const save = async () => { const b = m.backupKey ? await preMigrationBackup(m.backupKey) : undefined; if (b) download(`apex-pre-migration-backup-schema${m.from}.json`, JSON.stringify(b), 'application/json'); };
  return (
    <>
      {m.status !== 'migrated' && <Notice tone={m.status === 'failed' ? 'error' : 'warn'} title={m.status === 'failed' ? 'The local storage upgrade did not complete.' : 'An interrupted storage upgrade was rolled back.'}
        why={m.detail} affected="Nothing is lost: APEX keeps working with the data as it was before the upgrade." action="Download the pre-migration backup below and keep it; reload the page to retry the upgrade. If it fails again, report the message." />}
      {m.backupKey && (
        <Panel title={tx('Storage upgrade')}>
          <p className="text-[12px]">{tx('Schema {0} → {1} on {2}: {3}', { 0: m.from, 1: m.to, 2: date(m.at, true), 3: tx(m.status) })}</p>
          <p className="mt-1 text-[12px] text-muted">{tx('A verified backup of the data from before the upgrade is kept in this browser. It is only deleted if you delete it.')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={btn} onClick={() => void save()}><Download size={13} aria-hidden /> {tx('Download pre-migration backup')}</button>
            <button className={`${btn} text-red`} onClick={() => setConfirm(true)}>{tx('Delete pre-migration backup…')}</button>
          </div>
          <Modal open={confirm} onClose={() => setConfirm(false)} title={tx('Delete pre-migration backup')}>
            <p className="text-[12px]">{tx('Frees the space used by the backup made before the storage upgrade. Your current data is not affected. Download it first if you may need it.')}</p>
            <div className="mt-4 flex justify-end gap-2"><button className={btn} onClick={() => setConfirm(false)}>{tx('Cancel')}</button>
              <button className={`${btn} border-red/70 text-red`} onClick={async () => { await idbDelete(m.backupKey!).catch(() => undefined); const next = { ...m, backupKey: null }; writeJSON(LAST, next); setM(next); setConfirm(false); }}>{tx('Delete')}</button></div>
          </Modal>
        </Panel>
      )}
    </>
  );
}

export function QuarantinePanel() {
  const [list, setList] = useState(quarantined());
  const [discard, setDiscard] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <>
      {list.map(q => (
        <Notice key={q.copy} tone="error" title={tx('Stored data under “{0}” could not be read.', { 0: q.key })}
          why="The browser returned damaged data. APEX copied it aside instead of overwriting it, and started that list empty."
          affected={q.key === 'apex.reports' ? 'Reports saved before this happened are not shown.' : q.key === 'apex.configs' ? 'Analysis configurations saved before this happened are not shown.' : 'The setting stored under this key.'}
          action={<span className="flex flex-wrap items-center gap-2">{tx('Download the damaged copy and keep it, or restore a backup file.')}
            <button className={btn} onClick={() => download(`${q.copy}.txt`, quarantinedValue(q.copy) ?? '', 'text/plain')}><Download size={13} aria-hidden /> {tx('Download damaged copy')}</button>
            <button className={`${btn} text-red`} onClick={() => setDiscard(q.copy)}>{tx('Discard…')}</button></span>}>
          <p className="mt-1 text-[11px] text-muted">{tx('Found {0} · {1} characters', { 0: date(q.at, true), 1: q.length })}</p>
        </Notice>
      ))}
      <Modal open={!!discard} onClose={() => setDiscard(null)} title={tx('Discard damaged copy')}>
        <p className="text-[12px]">{tx('Permanently removes the damaged copy from this browser. Download it first if it may contain anything you need.')}</p>
        <div className="mt-4 flex justify-end gap-2"><button className={btn} onClick={() => setDiscard(null)}>{tx('Cancel')}</button>
          <button className={`${btn} border-red/70 text-red`} onClick={() => { discardQuarantined(discard!); setList(quarantined()); setDiscard(null); }}>{tx('Discard')}</button></div>
      </Modal>
    </>
  );
}

export function IntegrityPanel({ onDelete }: { onDelete: (ids: string[]) => void }) {
  const [r, setR] = useState<IntegrityReport | null>(lastIntegrity());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const run = async () => { setBusy(true); setR(await checkIntegrity()); setBusy(false); };
  const problems = r ? r.missing.length + r.damaged.length + r.orphans.length : 0;
  return (
    <Panel title={tx('Stored data integrity')} actions={<button className={btnPrimary} disabled={busy} onClick={() => void run()}><ShieldCheck size={13} aria-hidden /> {busy ? tx('Checking…') : tx('Check stored data')}</button>}>
      {!r ? <p className="text-[12px] text-muted">{tx('Not checked yet. The check re-computes the SHA-256 of every stored original and looks for incomplete entries.')}</p> : (
        <div className="space-y-2 text-[12px]">
          <p>{tx('Checked {0}: {1} datasets.', { 0: date(r.at, true), 1: r.datasets })} {problems ? <span className="text-orange">{tx('{0} problem(s) found.', { 0: problems })}</span> : <span>{tx('Every original matches its fingerprint; no incomplete entries.')}</span>}</p>
          {r.damaged.length > 0 && <Notice tone="error" title={tx('{0} dataset(s) no longer match their fingerprint.', { 0: r.damaged.length })} why="Their stored original changed after import (damaged browser storage); results from them would not be reproducible." affected={r.damaged.map(d => d.name).join(', ')} action={<span className="flex flex-wrap items-center gap-2">{tx('Delete the damaged copy (reports are kept), then restore the dataset from a backup.')}<button className={btn} onClick={() => onDelete(r.damaged.map(d => d.id))}>{tx('Delete damaged copies…')}</button></span>} />}
          {r.missing.length > 0 && <Notice title={tx('{0} dataset(s) have metadata but no original.', { 0: r.missing.length })} why="Reports that use them can’t be reproduced." affected={r.missing.map(d => d.name).join(', ')} action="Restore these datasets from a backup file that contains their originals." />}
          {r.orphans.length > 0 && <Notice tone="info" title={tx('{0} stored entr(ies) without dataset metadata.', { 0: r.orphans.length })} why="Left behind by an import that was interrupted before APEX 0.6; they use space but no screen shows them." affected={r.orphans.map(k => k.slice(0, 17)).join(', ')} action={<span className="flex flex-wrap items-center gap-2"><button className={btn} onClick={() => void exportOrphans(r.orphans)}><Download size={13} aria-hidden /> {tx('Export them')}</button><button className={`${btn} text-red`} onClick={() => setConfirm(true)}>{tx('Remove them…')}</button></span>} />}
        </div>
      )}
      <Modal open={confirm} onClose={() => setConfirm(false)} title={tx('Remove incomplete entries')}>
        <p className="text-[12px]">{tx('Removes {0} entries that belong to no dataset. Export them first if you want to keep a copy.', { 0: r?.orphans.length ?? 0 })}</p>
        <div className="mt-4 flex justify-end gap-2"><button className={btn} onClick={() => setConfirm(false)}>{tx('Cancel')}</button>
          <button className={`${btn} border-red/70 text-red`} onClick={async () => { await removeOrphans(r!.orphans).catch(() => undefined); setConfirm(false); await run(); }}>{tx('Remove')}</button></div>
      </Modal>
    </Panel>
  );
}
