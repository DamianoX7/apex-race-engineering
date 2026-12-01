// Backup collection, download, and the protected dataset deletion dialog.
import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { dependentsOf, type Backup } from '../data/backup.ts';
import { writeBackupV3, type Progress } from '../data/backupStream.ts';
import { commitConfigs, getConfigs, useConfigs, type AnalysisConfig } from '../data/configs.ts';
import { deleteDataset, storedPayloads, useDatasets, type DatasetMeta } from '../data/datasets.ts';
import { deleteReport, useReports, type Report } from '../data/reports.ts';
import { download } from '../data/reproduce.ts';
import { writeJSON } from '../lib/storage.ts';
import { btn, Modal } from './ui.tsx';
import { t as tx, tn } from '../i18n/index.ts';

/** A backup in format v3 (one dataset original in memory at a time), as a Blob. */
export const makeBackupFile = (metas: DatasetMeta[], configs: AnalysisConfig[], reports: Report[], scope: Backup['scope'], onProgress?: (p: Progress) => void) =>
  writeBackupV3(metas.map(m => ({ meta: m, load: () => storedPayloads(m.id) })), configs, reports, scope, onProgress);

export async function downloadBackup(metas: DatasetMeta[], configs: AnalysisConfig[], reports: Report[], scope: Backup['scope'], label: string = scope, onProgress?: (p: Progress) => void) {
  const b = await makeBackupFile(metas, configs, reports, scope, onProgress);
  download(`apex-backup-${label}-${b.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.ndjson`, b.blob, 'application/x-ndjson');
  writeJSON('apex.lastBackup', b.createdAt);
  return b;
}

/** Deleting datasets never removes reports or configurations silently; the user chooses what happens to them. */
export function DeleteDatasets({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const { metas } = useDatasets();
  const reports = useReports(), configs = useConfigs();
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const targets = metas.filter(m => ids.includes(m.id));
  const dep = dependentsOf(ids, reports, configs);
  const run = async (withDependents: boolean) => {
    setBusy(true);
    if (withDependents) {
      await Promise.all(dep.reports.map(r => deleteReport(r.id)));
      await commitConfigs(getConfigs().filter(c => !dep.configs.some(d => d.id === c.id)));
    }
    for (const id of ids) await deleteDataset(id);
    setBusy(false);
    onClose();
  };
  return (
    <Modal open={!!ids.length} onClose={onClose} title={tx('Delete {0} dataset{1}', { 0: targets.length, 1: targets.length === 1 ? '' : 's' })}>
      <div className="max-h-[60vh] space-y-3 overflow-y-auto text-[12px]">
        <ul className="list-disc pl-5">{targets.map(m => <li key={m.id}><span className="num">{tn(m.name)}</span> <span className="text-muted">· {tn(m.kind)} · {m.id.slice(0, 12)}{m.processedBy ? tx(' · processed copy') : ''}</span></li>)}</ul>
        <p>{tx(`The original${targets.some(t => t.processedBy) ? ', its processed copy' : ''} and validation report${targets.length === 1 ? '' : 's'} will be removed from this browser.`)}</p>
        <div>
          <p className="font-semibold">{tx(`${dep.reports.length} report${dep.reports.length === 1 ? '' : 's'} reference${dep.reports.length === 1 ? 's' : ''} ${targets.length === 1 ? 'it' : 'them'}`)}</p>
          {dep.reports.length > 0 && <ul className="list-disc pl-5 text-muted">{dep.reports.map(r => <li key={r.id}>{tn(r.title)}</li>)}</ul>}
          {dep.reports.length > 0 && <p className="text-orange">{tx('If kept, they stay readable but are labelled SOURCE DATA UNAVAILABLE: Reproduce and Re-run need the original data.')}</p>}
        </div>
        <div>
          <p className="font-semibold">{tx(`${dep.configs.length} configuration${dep.configs.length === 1 ? '' : 's'} reference${dep.configs.length === 1 ? 's' : ''} ${targets.length === 1 ? 'it' : 'them'}`)}</p>
          {dep.configs.length > 0 && <ul className="list-disc pl-5 text-muted">{dep.configs.map(c => <li key={c.id}>{tn(c.name)} {tx('v')}{tn(c.version)}</li>)}</ul>}
        </div>
        {(dep.reports.length > 0 || dep.configs.length > 0) && (
          <label className="flex items-start gap-2"><input type="checkbox" checked={confirmAll} onChange={e => setConfirmAll(e.target.checked)} className="mt-0.5" />
            {tx('I understand that “Delete with dependents” also permanently deletes these {0} report(s) and {1} configuration(s).', { 0: dep.reports.length, 1: dep.configs.length })}</label>
        )}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Cancel')}</button>
        <button className={btn} disabled={busy} onClick={() => downloadBackup(targets, dep.configs, dep.reports, 'selected', 'before-delete')}><Download size={13} aria-hidden /> {tx('Export dataset and dependents')}</button>
        <button className={`${btn} text-red`} disabled={busy} onClick={() => run(false)}><Trash2 size={13} aria-hidden /> {tx(targets.length === 1 ? 'Delete dataset, keep reports' : 'Delete datasets, keep reports')}</button>
        {(dep.reports.length > 0 || dep.configs.length > 0) && <button className={`${btn} border-red/70 text-red`} disabled={busy || !confirmAll} onClick={() => run(true)}>{tx('Delete with dependents')}</button>}
      </div>
    </Modal>
  );
}
