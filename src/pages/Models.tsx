import { setQuery, useRoute } from '../app/router.ts';
import { MODELS } from '../analysis/models.ts';
import { ModelInfoBody, WorkflowStatus } from '../components/Engineering.tsx';
import { PageHeader, Panel } from '../components/ui.tsx';
import { markStage } from '../data/workflow.ts';
import { t as tx, tn } from '../i18n/index.ts';

export default function Models() {
  const { query } = useRoute();
  const m = MODELS.find(x => x.id === query.get('m')) ?? MODELS[0];
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Model Documentation')} subtitle={tx('For every model: purpose, required inputs, formula, assumptions, output interpretation, limitations, data requirements, validation status, version and last validation date.')} />
      <WorkflowStatus current="limitations" />
      <div className="grid gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Panel title={tx('Models and methods')} bodyClass="p-0">
          <ul>
            {MODELS.map(x => (
              <li key={x.id}>
                <button aria-pressed={x.id === m.id} onClick={() => { setQuery({ m: x.id }); markStage('limitations'); }}
                  className={`flex w-full items-center justify-between gap-2 border-b border-line/60 px-3 py-2 text-left text-[12px] ${x.id === m.id ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
                  <span>{tn(x.name)}<span className="block text-[10px] uppercase">{tn(x.kind)} · {x.championship === 'shared' ? tx('F1 and WEC') : x.championship.toUpperCase()}</span></span>
                  <span className="num text-[11px]">{tx('v')}{tn(x.version)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={tx('{0} · v{1}', { 0: tx(m.name), 1: m.version })}><ModelInfoBody m={m} /></Panel>
      </div>
    </div>
  );
}
