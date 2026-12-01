import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { navigate } from '../app/router.ts';
import { markStage } from '../data/workflow.ts';
import { btn } from './ui.tsx';
import { t as tx, tn } from '../i18n/index.ts';

/** Freezes the current analysis into a saved report (with its inputs, configuration and method versions) and opens it. */
export function ReportButton({ create, disabled }: { create: () => Promise<string | null>; disabled?: boolean }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <button className={btn} disabled={disabled || busy} onClick={async () => {
        setBusy(true);
        setError('');
        try {
          const id = await create();
          if (id) { markStage('ran', 'reported'); navigate(`/reports/${id}`); }
          else setError('The browser refused to store the report (storage full or blocked).');
        } catch (e) { setError(`Could not create the report: ${(e as Error).message}`); }
        setBusy(false);
      }}>
        <FilePlus2 size={14} aria-hidden /> {busy ? tx('Creating report…') : tx('Create report')}
      </button>
      {error && <p role="alert" className="mt-1 text-[11px] text-red">{tn(error)}</p>}
    </div>
  );
}

/** Keep at most `max` points so stored reports stay small. */
export function thin<T>(points: T[], max = 300): T[] {
  const step = Math.max(1, Math.ceil(points.length / max));
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}
