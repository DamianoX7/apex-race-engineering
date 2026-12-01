import { useEffect, useState } from 'react';
import { href } from '../app/router.ts';
import { StatusBadge } from '../components/Engineering.tsx';
import { btn, DataTable, Notice, PageHeader, Panel, Unavailable } from '../components/ui.tsx';
import { date } from '../lib/format.ts';
import { cloudAudit, readCloudBody, readLocalBody, resolveConflict, syncHistory, useCloud } from '../storage/cloud.ts';
import { choicesFor, type Choice, type Conflict, type ConflictReason, type HistoryEntry } from '../storage/sync.ts';
import { t as tx, tn } from '../i18n/index.ts';

const REASON: Record<ConflictReason, string> = {
  'both-changed': 'Changed on this device and in the cloud since the last synchronisation.',
  'first-sync-differs': 'Exists on this device and in the cloud with different content (first synchronisation).',
  'deleted-locally-changed-remotely': 'Deleted on this device, changed in the cloud.',
  'changed-locally-deleted-remotely': 'Changed on this device, deleted in the cloud.',
  'deleted-remotely': 'Deleted in the cloud (on another device); unchanged here.',
  'newer-schema': 'The cloud copy was written by a newer APEX version and can’t be read here. It is left untouched; update APEX to synchronise it.',
};
const CHOICE_LABEL = (c: Conflict, choice: Choice) => {
  const localGone = !c.local, remoteGone = !c.remote || c.remote.deleted;
  if (choice === 'keep-both') return 'Keep both (this device’s version as a new item)';
  if (choice === 'keep-local') return localGone ? 'Delete in the cloud too' : remoteGone ? 'Keep this device’s version and upload it again' : 'Keep this device’s version';
  return remoteGone ? 'Delete on this device too' : localGone ? 'Restore the cloud version here' : 'Keep the cloud version';
};

function Decision({ c }: { c: Conflict }) {
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const remoteLive = !!c.remote && !c.remote.deleted;
  useEffect(() => {
    let live = true;
    void Promise.all([readLocalBody(c.key), remoteLive ? readCloudBody(c.key) : Promise.resolve(null)])
      .then(([l, r]) => { if (live) setChoices(choicesFor(c.type, c.reason, l, r)); });
    return () => { live = false; };
  }, [c.key, c.reason, c.type, remoteLive]);
  const pick = async (choice: Choice) => {
    setBusy(true); setMsg(null);
    try { await resolveConflict(c.key, choice); } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  return (
    <li className="border-b border-line/60 px-3 py-2 last:border-0">
      <p className="text-[12px]"><span className="num text-[10px] uppercase text-muted">{tx(c.type)}</span> <span className="font-semibold">{tn(c.label)}</span> <span className="num text-[10px] text-muted">{c.id.slice(0, 16)}</span></p>
      <p className="text-[12px] text-muted">{tx(REASON[c.reason])} {tx('Local version {0} · cloud version {1}', { 0: c.local?.hash.slice(0, 12) ?? tx('deleted'), 1: c.remote ? (c.remote.deleted ? tx('deleted (v{0})', { 0: c.remote.version }) : `v${c.remote.version}`) : tx('none') })}</p>
      {c.type === 'report' && choices?.length === 1 && <p className="text-[11px] text-orange">{tx('The two versions differ in calculation inputs or outputs, so both are kept.')}</p>}
      <div className="mt-1.5 flex flex-wrap gap-2">{(choices ?? []).map(ch => <button key={ch} className={btn} disabled={busy} onClick={() => void pick(ch)}>{tx(CHOICE_LABEL(c, ch))}</button>)}</div>
      {msg && <p role="alert" className="mt-1 text-[12px] text-red">{tn(msg)}</p>}
    </li>
  );
}

type Diagnostic = { key: string; label: string; reason: ConflictReason; local: string | null; cloud: number | null; detectedAt: string; choice: Choice | null; resolvedAt: string | null };

export default function SyncHistory() {
  const { settings, status, syncState } = useCloud();
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const diagnostics: Diagnostic[] = [
    ...syncState.conflicts.map(c => ({ key: `open:${c.key}`, label: c.label, reason: c.reason, local: c.local?.hash.slice(0, 12) ?? null, cloud: c.remote?.version ?? null, detectedAt: c.detectedAt, choice: null, resolvedAt: null })),
    ...(history ?? []).flatMap(h => (h.op === 'resolve' && h.conflict ? [{ key: `${h.at}:${h.id}`, label: h.label, reason: h.conflict.reason, local: h.conflict.localVersion, cloud: h.conflict.cloudVersion, detectedAt: h.conflict.detectedAt, choice: h.choice ?? null, resolvedAt: h.at }] : [])),
  ];
  const [audit, setAudit] = useState<{ at: string; action: string; detail: string | null }[] | null>(null);
  useEffect(() => { void syncHistory().then(setHistory); }, [syncState.lastSync, syncState.conflicts.length, settings.lastCloudBackup?.id]);
  useEffect(() => { if (status.phase === 'connected') void cloudAudit().then(setAudit).catch(() => setAudit(null)); }, [status.phase]);
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Synchronisation')} subtitle={tx('Decisions waiting for you, what was synchronised, and the server’s record of sensitive operations.')} />
      {settings.mode === 'local' && <Notice tone="info" title="Cloud features are off (LOCAL ONLY)." why="Nothing is synchronised or uploaded in this mode." affected="This page shows earlier activity only." action={<a className="text-cyan underline" href={href('/settings/storage')}>{tx('Choose a storage mode')}</a>} />}
      <Panel title={tx('Decisions needed ({0})', { 0: syncState.conflicts.length })} bodyClass="p-0">
        {!syncState.conflicts.length ? <Unavailable>{tx('None. Items that changed on both sides, deletions and newer cloud versions appear here; nothing is overwritten until you decide.')}</Unavailable>
          : <ul>{syncState.conflicts.map(c => <Decision key={c.key} c={c} />)}</ul>}
      </Panel>
      <Panel title={tx('Conflict diagnostics')} bodyClass="p-0">
        <DataTable caption={tx('Conflict diagnostics')} rows={diagnostics} rowKey={d => d.key} empty={tx('No conflicts recorded in this browser.')}
          columns={[
            { key: 'i', label: tx('Dataset or report'), render: d => <span className="whitespace-normal">{tn(d.label)}</span>, className: 'min-w-[140px]' },
            { key: 'ty', label: tx('Conflict type'), render: d => <span title={tx(REASON[d.reason])}>{d.reason}</span>, mono: true },
            { key: 'lv', label: tx('Local revision'), render: d => d.local ?? tx('deleted'), mono: true },
            { key: 'cv', label: tx('Cloud revision'), render: d => (d.cloud === null ? '—' : `v${d.cloud}`), mono: true },
            { key: 'dt', label: tx('Detected'), render: d => date(d.detectedAt, true), mono: true },
            { key: 'ch', label: tx('Resolution'), render: d => d.choice ?? tx('waiting for a decision'), mono: true },
            { key: 'rt', label: tx('Resolved at'), render: d => (d.resolvedAt ? date(d.resolvedAt, true) : '—'), mono: true },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Revisions are the ones in conflict when it was found: local = first 12 characters of the content hash, cloud = the server’s version number.')}</p>
      </Panel>
      <Panel title={tx('Synchronisation history')} bodyClass="p-0">
        <DataTable caption={tx('Synchronisation history')} rows={history ?? []} rowKey={h => `${h.at}${h.op}${h.id}`} empty={history ? tx('No synchronisation activity in this browser yet.') : tx('Loading…')}
          columns={[
            { key: 'at', label: tx('Date and time'), render: h => date(h.at, true), mono: true },
            { key: 'i', label: tx('Dataset or report'), render: h => <span className="whitespace-normal">{h.type ? <span className="num mr-1 text-[10px] uppercase text-muted">{tx(h.type)}</span> : null}{tn(h.label)}</span>, className: 'min-w-[160px]' },
            { key: 'op', label: tx('Operation'), render: h => tx(h.op) },
            { key: 'lv', label: tx('Local version'), render: h => h.localVersion ?? '—', mono: true },
            { key: 'cv', label: tx('Cloud version'), render: h => (h.cloudVersion === null ? '—' : `v${h.cloudVersion}`), mono: true },
            { key: 'r', label: tx('Result'), render: h => <StatusBadge status={h.result === 'ok' ? 'pass' : h.result === 'failed' ? 'fail' : 'warn'} /> },
            { key: 'why', label: tx('Failure reason / detail'), render: h => <span className="whitespace-normal text-muted">{tn(h.reason ?? '')}</span>, className: 'min-w-[200px]' },
            { key: 'rec', label: tx('Recovery action'), render: h => <span className="whitespace-normal text-muted">{tn(h.recovery ?? '')}</span>, className: 'min-w-[160px]' },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Kept in this browser. Versions: local = first 12 characters of the content hash; cloud = the server’s version number of the item.')}</p>
      </Panel>
      <Panel title={tx('Server audit log')} bodyClass="p-0">
        {status.phase !== 'connected' ? <Unavailable>{tx('Shown when connected to a cloud server.')}</Unavailable> : (
          <DataTable caption={tx('Server audit log')} rows={audit ?? []} rowKey={a => `${a.at}${a.action}${a.detail}`} empty={tx('No entries.')}
            columns={[{ key: 'at', label: tx('Date and time'), render: a => date(a.at, true), mono: true }, { key: 'a', label: tx('Operation'), render: a => tx(a.action) }, { key: 'd', label: tx('Item'), render: a => a.detail ?? '—', mono: true }]} />
        )}
      </Panel>
    </div>
  );
}
