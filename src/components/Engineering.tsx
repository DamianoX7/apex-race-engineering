// Components of the engineering workflow: status badges, terminology tooltips, model information, simulation notices,
// configuration saving and the workflow indicator.
import { useEffect, useState } from 'react';
import { BookOpen, Save } from 'lucide-react';
import { href, setQuery, useRoute } from '../app/router.ts';
import { INTERPRETATION, VALIDATION, MODELS, type ModelInfo } from '../analysis/models.ts';
import { ANALYSES, commitConfigs, createConfig, getConfigs, saveVersion, useConfigs, type AnalysisType, type DatasetLink } from '../data/configs.ts';
import { markStage, STAGES, useWorkflow, type Stage } from '../data/workflow.ts';
import { btn, Modal, Panel, Tag } from './ui.tsx';
import { t as tx, tn } from '../i18n/index.ts';

const BADGE: Record<string, string> = {
  VALID: 'border-lime/60 text-lime', 'VALID WITH WARNINGS': 'border-orange/60 text-orange', INVALID: 'border-red/70 text-red',
  MATCH: 'border-lime/60 text-lime', DIFFERENCE: 'border-orange/60 text-orange', MISSING: 'border-muted/60 text-muted', INCOMPATIBLE: 'border-red/70 text-red',
  IDENTICAL: 'border-lime/60 text-lime', DIFFERENT: 'border-orange/60 text-orange', UNAVAILABLE: 'border-red/70 text-red',
  REPRODUCIBLE: 'border-lime/60 text-lime', 'NOT REPRODUCIBLE': 'border-red/70 text-red', 'REPRODUCIBLE WITH WARNINGS': 'border-orange/60 text-orange', 'SOURCE DATA UNAVAILABLE': 'border-red/70 text-red', LEGACY: 'border-muted/60 text-muted', NEW: 'border-cyan/60 text-cyan',
  AVAILABLE: 'border-lime/60 text-lime', 'PARTIALLY AVAILABLE': 'border-orange/60 text-orange', 'NOT AVAILABLE': 'border-muted/60 text-muted', 'REQUEST FAILED': 'border-red/70 text-red',
  error: 'border-red/70 text-red', warning: 'border-orange/60 text-orange', info: 'border-muted/60 text-muted',
  pass: 'border-lime/60 text-lime', warn: 'border-orange/60 text-orange', fail: 'border-red/70 text-red',
  'VALIDATED WITH LIMITATIONS': 'border-cyan/60 text-cyan', 'NOT VALIDATED': 'border-orange/60 text-orange', 'VALIDATION FAILED': 'border-red/70 text-red', 'VALIDATION IN PROGRESS': 'border-muted/60 text-muted', PASSED: 'border-lime/60 text-lime', FAILED: 'border-red/70 text-red', MEASURED: 'border-cyan/60 text-cyan', DERIVED: 'border-lime/60 text-lime',
  'DATA NOT AVAILABLE': 'border-muted/60 text-muted', VERIFIED: 'border-lime/60 text-lime', 'VALIDATED USER DATA': 'border-cyan/60 text-cyan', 'PARTIALLY VALIDATED': 'border-orange/60 text-orange', UNVERIFIED: 'border-muted/60 text-muted', ESTIMATED: 'border-orange/60 text-orange', 'SOURCE REQUEST FAILED': 'border-red/70 text-red', 'NOT COMPARABLE': 'border-red/70 text-red', 'INSUFFICIENT DATA': 'border-orange/60 text-orange', 'NOT VALID': 'border-red/70 text-red', UNRELIABLE: 'border-orange/60 text-orange', SIMULATED: 'border-orange/60 text-orange',
};
export function StatusBadge({ status }: { status: string }) {
  return <span className={`num inline-block whitespace-nowrap border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider ${BADGE[status] ?? 'border-line text-muted'}`}>{tx(status)}</span>;
}

export { Term } from './Glossary.tsx';

const STATUS_LABEL = { implemented: 'implemented', 'user-entered': 'user-entered', 'not modelled': 'not modelled', partial: 'partial' } as const;

export function ModelInfoBody({ m }: { m: ModelInfo }) {
  const list = (title: string, items: string[]) => (
    <div><div className="label mb-1">{tn(title)}</div><ul className="list-disc space-y-0.5 pl-5 text-[12px]">{items.map(i => <li key={i}>{tn(i)}</li>)}</ul></div>
  );
  return (
    <div className="space-y-3">
      <p><span className="num font-semibold">{tn(m.name)}</span> <span className="num text-muted">{tx('v')}{tn(m.version)}</span> · <span className="text-muted">{m.kind === 'simulation' ? tx('simulation model') : tx('calculation method')}</span></p>
      <p className="text-[12px]">{tn(m.description)}</p>
      {list('Input parameters', m.inputs)}
      {list('Mathematical assumptions', m.assumptions)}
      <div><div className="label mb-1">{tx('Calculation method')}</div><p className="text-[12px]">{tn(m.method)}</p></div>
      {m.variables && (
        <div>
          <div className="label mb-1">{tx('Modelled variables')}</div>
          <table className="w-full text-[12px]"><caption className="sr-only">{tx('Modelled variables')}</caption><tbody>{m.variables.map(v => (
            <tr key={v.name} className="border-b border-line/50"><td className="py-1 pr-2">{tn(v.name)}</td><td className="py-1 pr-2"><span className={`num text-[10px] uppercase ${v.status === 'not modelled' ? 'text-red' : v.status === 'implemented' ? 'text-lime' : 'text-orange'}`}>{tn(STATUS_LABEL[v.status])}</span></td><td className="py-1 text-muted">{tn(v.note)}</td></tr>
          ))}</tbody></table>
        </div>
      )}
      {list('Known limitations', m.limitations)}
      {list('Unsupported conditions', m.unsupported)}
      {list('Data requirements', m.dataRequirements)}
      <div><div className="label mb-1">{tx('Uncertainty')}</div><p className="text-[12px]">{tn(m.uncertainty)}</p></div>
      {INTERPRETATION[m.id] && <div><div className="label mb-1">{tx('Output interpretation')}</div><p className="text-[12px]">{tn(INTERPRETATION[m.id])}</p></div>}
      {VALIDATION[m.id] && <div><div className="label mb-1">{tx('Validation status')}</div><p className="text-[12px]"><StatusBadge status={VALIDATION[m.id].status} /> · {tx('last reviewed {0}', { 0: VALIDATION[m.id].date })} · <a className="text-cyan underline" href={href('/validation/models', { m: m.id })}>{tx('Model Validation')}</a></p><p className="text-[11px] text-muted">{tn(VALIDATION[m.id].reason)}</p></div>}
    </div>
  );
}

export function ModelInfoButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const m = MODELS.find(x => x.id === id);
  if (!m) return null;
  return (
    <>
      <button className={btn} onClick={() => { setOpen(true); markStage('limitations'); }}><BookOpen size={14} aria-hidden /> {tx('Model information')}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={tx('{0} v{1}', { 0: tx(m.name), 1: m.version })}>
        <div className="max-h-[70vh] overflow-y-auto pr-1"><ModelInfoBody m={m} /></div>
        <div className="mt-3 flex justify-between"><a className="text-[12px] text-cyan underline" href={href('/documentation/models', { m: m.id })}>{tx('All models')}</a><button className={btn} onClick={() => setOpen(false)}>{tx('Close')}</button></div>
      </Modal>
    </>
  );
}

/** Shown with every simulation result: label, model version, assumptions, excluded variables, inputs and uncertainty. */
export type InputSource = 'derived' | 'manual' | 'from timing' | 'dataset' | 'config' | 'default';
/** How each input is classified next to simulated outputs. */
const INPUT_CLASS: Record<InputSource, string> = { derived: 'measured (derived)', dataset: 'measured (dataset)', 'from timing': 'measured (imported timing)', manual: 'user-defined', config: 'user-defined (configuration)', default: 'model assumption' };
export function SimulationNotice({ modelId, inputs }: { modelId: string; inputs: [string, string, InputSource][] }) {
  const m = MODELS.find(x => x.id === modelId)!;
  return (
    <section className="border border-orange/40 bg-panel px-3 py-2 text-[12px]" aria-label={tx('Simulation notice')}>
      <div className="flex flex-wrap items-center gap-2"><Tag kind="simulated" /><span className="num">{tn(m.name)} {tx('v')}{tn(m.version)}</span><span className="text-muted">{tx('· estimates, not race results')}</span><span className="ml-auto"><ModelInfoButton id={modelId} /></span></div>
      <div className="mt-2 grid gap-3 md:grid-cols-3">
        <div><div className="label mb-1">{tx('Applied assumptions')}</div><ul className="list-disc pl-4 text-muted">{m.assumptions.map(a => <li key={a}>{tn(a)}</li>)}</ul></div>
        <div><div className="label mb-1">{tx('Excluded variables')}</div><ul className="list-disc pl-4 text-muted">{m.variables!.filter(v => v.status === 'not modelled').map(v => <li key={v.name}>{tn(v.name)}</li>)}</ul></div>
        <div><div className="label mb-1">{tx('Input parameters')}</div>
          <ul className="space-y-0.5">{inputs.map(([k, v, src]) => <li key={k} className="flex justify-between gap-2"><span className="text-muted">{tn(k)}</span><span className="num text-right">{tn(v)} <span className={`text-[10px] uppercase ${src === 'manual' ? 'text-orange' : 'text-muted'}`} title={tn(src)}>{tx(INPUT_CLASS[src])}</span></span></li>)}</ul>
        </div>
      </div>
      <p className="mt-2 text-muted">{tx('Uncertainty:')} {tn(m.uncertainty)}</p>
    </section>
  );
}

/** Save the tool's current settings as a versioned configuration, or a new version of the loaded one. */
export function ConfigBar({ type, params, extra = null, dataset = null }: { type: AnalysisType; params: Record<string, string>; extra?: unknown; dataset?: DatasetLink | null }) {
  const { query } = useRoute();
  const configs = useConfigs();
  const loaded = configs.find(c => c.id === query.get('cfg') && c.type === type) ?? null;
  const [msg, setMsg] = useState('');
  const clean = Object.fromEntries(Object.entries(params).filter(([k, v]) => k !== 'cfg' && v !== '' && v != null));
  const save = async (asNew: boolean) => {
    if (asNew || !loaded) {
      const name = window.prompt('Configuration name', `${ANALYSES[type].label} ${new Date().toLocaleDateString('en-GB')}`);
      if (name === null) return;
      const [next, c] = createConfig(getConfigs(), { name, type, params: clean, extra, dataset });
      if (!(await commitConfigs(next))) return setMsg('Browser storage refused the configuration.');
      setQuery({ cfg: c.id });
      setMsg(`Saved “${c.name}” v1.`);
    } else {
      const next = saveVersion(getConfigs(), loaded.id, clean, extra, dataset);
      const after = next.find(c => c.id === loaded.id)!;
      if (!(await commitConfigs(next))) return setMsg('Browser storage refused the configuration.');
      setMsg(after.version === loaded.version ? 'No changes to save.' : `Saved “${after.name}” v${after.version}.`);
    }
    markStage('configured', 'saved');
  };
  return (
    <div className="space-y-1.5 border-t border-line pt-3">
      <div className="label">{tx('Analysis configuration')}</div>
      {loaded ? <p className="text-[12px]"><span className="num">{tn(loaded.name)}</span> <span className="num text-muted">{tx('v')}{tn(loaded.version)}</span></p> : <p className="text-[11px] text-muted">{tx('Unsaved settings.')}</p>}
      <div className="flex flex-wrap gap-1.5">
        {loaded && <button className={btn} onClick={() => save(false)}><Save size={13} aria-hidden /> {tx('Save version')}</button>}
        <button className={btn} onClick={() => save(true)}><Save size={13} aria-hidden /> {loaded ? tx('Save as new') : tx('Save configuration')}</button>
      </div>
      {msg && <p role="status" className="text-[11px] text-muted">{tn(msg)}</p>}
      <a className="text-[11px] text-cyan underline" href={href('/configs', { type })}>{tx('Saved configurations')}</a>
    </div>
  );
}

/** Where the user is in the workflow. Stages that don't apply to the current analysis are marked optional. */
export function WorkflowStatus({ current, optional = [], mark = [] }: { current: Stage; optional?: Stage[]; mark?: Stage[] }) {
  const done = useWorkflow();
  const key = mark.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (mark.length) markStage(...mark); }, [key]);
  return (
    <nav aria-label={tx('Workflow')} className="no-print mb-3 overflow-x-auto border border-line bg-panel">
      <ol className="flex min-w-max">
        {STAGES.map((s, i) => {
          const isCurrent = s.key === current, isDone = !!done[s.key], isOptional = optional.includes(s.key);
          return (
            <li key={s.key} aria-current={isCurrent ? 'step' : undefined} title={isDone ? tx('Last completed {0}', { 0: new Date(done[s.key]!).toLocaleString('en-GB') }) : isOptional ? tx('Optional for this analysis') : tx('Not done yet')}
              className={`flex items-center gap-1.5 border-r border-line px-2.5 py-1.5 text-[11px] last:border-0 ${isCurrent ? 'bg-panel-2 text-text' : 'text-muted'}`}>
              <span className={`num grid h-4 w-4 place-items-center rounded-full text-[9px] ${isDone ? 'bg-lime text-bg' : isCurrent ? 'border border-lime text-lime' : 'border border-line'}`}>{isDone ? '✓' : i + 1}</span>
              <span className={isOptional && !isDone ? 'italic' : ''}>{tn(s.label)}{isOptional && !isDone ? tx(' (optional)') : ''}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Known limitations of the models behind an analysis, visible on the analysis screen itself. */
export function Limitations({ ids }: { ids: string[] }) {
  const ms = ids.map(id => MODELS.find(m => m.id === id)).filter((m): m is ModelInfo => !!m);
  return (
    <Panel title={tx('Known limitations')}>
      {ms.map(m => (
        <div key={m.id} className="mb-2 last:mb-0">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium">{tn(m.name)} <span className="num text-muted">v{m.version}</span>{VALIDATION[m.id] && <a href={href('/validation/models', { m: m.id })} title={tx('Validation status')}><StatusBadge status={VALIDATION[m.id].status} /></a>}</div>
          {VALIDATION[m.id] && ['VALIDATION FAILED', 'VALIDATED WITH LIMITATIONS', 'VERIFIED'].includes(VALIDATION[m.id].status) && <p className="mt-0.5 text-[12px]">{tn(VALIDATION[m.id].reason)}</p>}
          <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-muted">{m.limitations.map(l => <li key={l}>{tn(l)}</li>)}</ul>
        </div>
      ))}
      <a className="text-[11px] text-cyan underline" href={href('/documentation/models', { m: ms[0]?.id })}>{tx('Model documentation')}</a>
    </Panel>
  );
}
