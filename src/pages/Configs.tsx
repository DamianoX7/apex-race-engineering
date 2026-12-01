import { Copy, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { navigate, parse, setQuery, useRoute } from '../app/router.ts';
import { StatusBadge, WorkflowStatus } from '../components/Engineering.tsx';
import { btn, DataTable, PageHeader, Panel, Select, Unavailable } from '../components/ui.tsx';
import { ANALYSES, CATEGORIES, commitConfigs, deleteConfig, diffConfigs, duplicateConfig, getConfigs, renameConfig, useConfigs, type AnalysisConfig, type AnalysisType } from '../data/configs.ts';
import { datasetMeta } from '../data/datasets.ts';
import { markStage } from '../data/workflow.ts';
import { canonical } from '../lib/fingerprint.ts';
import { date } from '../lib/format.ts';
import { t as tx, tn } from '../i18n/index.ts';

const open = (c: AnalysisConfig) => { markStage('selected', 'configured'); navigate(ANALYSES[c.type].route, { ...c.params, c: c.championship, cfg: c.id }); };

export default function Configs() {
  const { query } = useRoute();
  const configs = useConfigs();
  const type = (query.get('type') as AnalysisType | null) ?? null;
  const picked = (query.get('cmp') ?? '').split(',').filter(Boolean);
  const shown = configs.filter(c => !type || c.type === type);
  const detail = configs.find(c => c.id === query.get('id')) ?? null;
  const pair = picked.map(id => configs.find(c => c.id === id)).filter((c): c is AnalysisConfig => !!c);
  // Read the current selection from the URL, not the render closure, so quick successive clicks don't overwrite each other.
  const toggle = (id: string) => {
    const now = (parse(window.location.hash.slice(1)).query.get('cmp') ?? '').split(',').filter(Boolean);
    setQuery({ cmp: (now.includes(id) ? now.filter(x => x !== id) : [...now, id].slice(-2)).join(',') || null });
  };
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Analysis Configuration')} subtitle={tx('Saved, versioned analysis settings. Stored in this browser (localStorage); not synced anywhere.')}>
        <Select label={tx('Analysis type')} value={type ?? 'all'} className="w-56" options={[{ value: 'all', label: tx('All analyses') }, ...Object.entries(ANALYSES).map(([k, a]) => ({ value: k, label: a.label }))]} onChange={v => setQuery({ type: v === 'all' ? null : v })} />
        <Select<AnalysisType> label={tx('New configuration')} value={null} className="w-56" options={Object.entries(ANALYSES).map(([k, a]) => ({ value: k as AnalysisType, label: `${a.label} (${a.championship.toUpperCase()})` }))}
          onChange={v => { markStage('selected'); navigate(ANALYSES[v].route, { c: ANALYSES[v].championship }); }} />
      </PageHeader>
      <WorkflowStatus current="configured" />
      <Panel title={tx('{0} configuration{1}', { 0: shown.length, 1: shown.length === 1 ? '' : 's' })} bodyClass="p-0">
        {!configs.length ? <Unavailable>{tx('No saved configurations. Open an analysis tool and use')} <em>{tx('Save configuration')}</em>.</Unavailable> : (
          <DataTable<AnalysisConfig>
            caption={tx('Saved configurations')} rows={shown} rowKey={c => c.id} initialSort={{ key: 'u', dir: -1 }} selected={c => c.id === detail?.id}
            onRowClick={c => setQuery({ id: c.id })}
            columns={[
              { key: 'x', label: tx('Compare'), render: c => <input type="checkbox" aria-label={tx('Compare {0}', { 0: c.name })} checked={picked.includes(c.id)} onClick={e => e.stopPropagation()} onChange={() => toggle(c.id)} /> },
              { key: 'n', label: tx('Name'), render: c => c.name, sort: c => c.name },
              { key: 't', label: tx('Analysis'), render: c => ANALYSES[c.type].label, sort: c => c.type },
              { key: 'c', label: tx('Champ.'), render: c => <span className="num text-[11px]">{c.championship.toUpperCase()}</span> },
              { key: 'v', label: tx('Version'), render: c => `v${c.version}`, mono: true },
              { key: 'u', label: tx('Modified'), render: c => date(c.updatedAt, true), sort: c => c.updatedAt, mono: true },
              { key: 'd', label: tx('Dataset'), render: c => <span className="num text-[11px] text-muted">{c.dataset?.id ? c.dataset.id.slice(0, 12) : c.dataset?.label ?? tx('API (by session)')}</span> },
              {
                key: 'a', label: tx('Actions'), render: c => (
                  <span className="flex gap-2" onClick={e => e.stopPropagation()}>
                    <button className="text-cyan hover:underline" onClick={() => open(c)} aria-label={tx('Open {0}', { 0: c.name })}><ExternalLink size={13} /></button>
                    <button className="text-muted hover:text-text" aria-label={tx('Duplicate {0}', { 0: c.name })} onClick={() => void commitConfigs(duplicateConfig(getConfigs(), c.id))}><Copy size={13} /></button>
                    <button className="text-muted hover:text-text" aria-label={tx('Rename {0}', { 0: c.name })} onClick={() => { const n = window.prompt('New name', c.name); if (n) void commitConfigs(renameConfig(getConfigs(), c.id, n)); }}><Pencil size={13} /></button>
                    <button className="text-muted hover:text-red" aria-label={tx('Delete {0}', { 0: c.name })} onClick={() => { if (window.confirm(`Delete configuration “${c.name}” and its version history?`)) void commitConfigs(deleteConfig(getConfigs(), c.id)); }}><Trash2 size={13} /></button>
                  </span>
                ),
              },
            ]}
          />
        )}
      </Panel>
      {pair.length === 2 && <ComparePanel a={pair[0]} b={pair[1]} />}
      {detail && <Detail c={detail} />}
    </div>
  );
}

function Detail({ c }: { c: AnalysisConfig }) {
  const a = ANALYSES[c.type];
  const ds = c.dataset?.id ? datasetMeta(c.dataset.id) : null;
  return (
    <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
      <Panel title={tx('{0} · v{1}', { 0: c.name, 1: c.version })} actions={<button className={btn} onClick={() => open(c)}><ExternalLink size={13} /> {tx('Open in')} {tn(a.label)}</button>}>
        <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-4">
          <div><dt className="label">{tx('Analysis')}</dt><dd>{tn(a.label)}</dd></div>
          <div><dt className="label">{tx('Created')}</dt><dd className="num">{date(c.createdAt, true)}</dd></div>
          <div><dt className="label">{tx('Modified')}</dt><dd className="num">{date(c.updatedAt, true)}</dd></div>
          <div><dt className="label">{tx('Dataset')}</dt><dd className="num">{c.dataset?.id ? `${c.dataset.id.slice(0, 12)} ${ds ? '' : '(not in this browser)'}` : c.dataset?.label ?? tx('fetched by session')}</dd></div>
        </dl>
        <table className="w-full text-[12px]">
          <caption className="sr-only">{tx('Parameters by category')}</caption>
          <tbody>
            {CATEGORIES.map(cat => {
              const defs = a.groups[cat];
              return (
                <tr key={cat} className="border-b border-line/50 align-top">
                  <th scope="row" className="label w-40 py-1.5 pr-2 text-left">{tn(cat)}</th>
                  <td className="py-1.5">
                    {!defs ? <span className="text-muted">{tx('not applicable to this analysis')}</span> : defs.map(p => (
                      <div key={p.key} className="flex justify-between gap-3">
                        <span className="text-muted">{tn(p.label)}</span>
                        <span className="num text-right">{p.key === 'extra' ? (c.extra ? tx('{0} (stored)', { 0: Object.keys(c.extra as object).join(', ') }) : <span className="text-orange">{tx('not set')}</span>) : c.params[p.key] ?? <span className="text-orange">{tx('not set (tool default applies)')}</span>}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-muted">{tx('Values are stored exactly as saved and are never changed by later data or settings. “Not set” means the tool chooses at run time (for example the fastest lap); save from the tool to pin every value.')}</p>
      </Panel>
      <Panel title={tx('Version history')} bodyClass="p-0">
        <DataTable caption={tx('Versions')} rows={[...c.history].reverse()} rowKey={h => h.version}
          columns={[
            { key: 'v', label: tx('Version'), render: h => `v${h.version}`, mono: true },
            { key: 's', label: tx('Saved'), render: h => date(h.savedAt, true), mono: true },
            { key: 'n', label: tx('Name'), render: h => h.name },
            {
              key: 'c', label: tx('Changed'), render: h => {
                const prev = c.history.find(x => x.version === h.version - 1);
                if (!prev) return <StatusBadge status="created" />;
                const keys = [...new Set([...Object.keys(prev.params), ...Object.keys(h.params)])].filter(k => prev.params[k] !== h.params[k]);
                if (canonical(prev.extra) !== canonical(h.extra)) keys.push('simulation parameters');
                if (prev.name !== h.name) keys.push('name');
                return <span className="num text-[11px]">{keys.join(', ') || '—'}</span>;
              },
            },
          ]} />
      </Panel>
    </div>
  );
}

function ComparePanel({ a, b }: { a: AnalysisConfig; b: AnalysisConfig }) {
  const rows = diffConfigs(a, b);
  return (
    <Panel title={tx('Compare · {0} v{1} vs {2} v{3}', { 0: a.name, 1: a.version, 2: b.name, 3: b.version })} bodyClass="p-0">
      <DataTable caption={tx('Configuration comparison')} rows={rows} rowKey={r => r.key}
        columns={[
          { key: 'k', label: tx('Parameter'), render: r => r.label },
          { key: 'a', label: a.name, render: r => <span className="num">{r.a ?? '—'}</span> },
          { key: 'b', label: b.name, render: r => <span className="num">{r.b ?? '—'}</span> },
          { key: 's', label: tx('Status'), render: r => <StatusBadge status={r.changed ? 'DIFFERENCE' : 'MATCH'} /> },
        ]} />
    </Panel>
  );
}
