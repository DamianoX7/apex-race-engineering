// Engineering glossary with an accessible toggletip: hover (mouse), focus (keyboard) and tap (touch) open it, a close
// button, Escape or a tap outside close it. The text sits in a live region so screen readers announce it.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { t } from '../i18n/index.ts';

type Entry = { title: string; text?: string; f1?: string; wec?: string };
export const GLOSSARY: Record<string, Entry> = {
  sd: { title: 'Standard deviation', text: 'Typical spread of values around their mean (sample formula, n − 1). Lower means more consistent.' },
  mad: { title: 'Median absolute deviation', text: 'Median distance of values from their median. Unlike the standard deviation it is barely affected by a few extreme laps.' },
  z: { title: 'Outlier threshold (modified z-score)', text: '|x − median| / (1.4826 × MAD). Laps above the threshold are flagged as outliers and left out of pace statistics.' },
  r2: { title: 'R²', text: 'Share of lap-time variation explained by the fitted line, from 0 (none) to 1 (all).' },
  trend: { title: 'Trend', text: 'Least-squares slope of lap time against lap number, in seconds per lap. Mixes tyre wear, fuel burn and track evolution.' },
  degradation: { title: 'Tyre degradation', text: 'Lap time lost per lap of tyre age within a stint, from a least-squares fit.', f1: 'Fitted per stint and compound from OpenF1 stint data; fuel burn makes the raw slope look smaller unless corrected.', wec: 'Timing files do not record compounds or tyre changes, so APEX reports a stint pace trend and does not attribute it to tyres alone.' },
  stint: { title: 'Stint', f1: 'The laps a driver runs between pit stops on one set of tyres.', wec: 'A driver’s continuous run between stops. A stint can end for fuel or a driver change; tyres may be kept for more than one stint.' },
  delta: { title: 'Delta time', text: 'Time difference at the same point of the lap: comparison minus reference. Positive means the comparison is behind.' },
  sector: { title: 'Sector time', text: 'Time for one of the three timing sectors of a lap, measured by timing loops.', f1: 'From OpenF1 laps (duration_sector_1–3).', wec: 'From the S1–S3 columns of the timing file.' },
  pitloss: { title: 'Pit lane loss', text: 'Time lost by making a stop compared with staying on track.', f1: 'Mostly driving through the pit lane at the speed limit plus the tyre change; APEX uses MultiViewer’s estimate or your input.', wec: 'Includes refuelling and can include a driver change and a tyre change; regulations can set minimum stop times.' },
  sc: { title: 'Safety Car', f1: 'The Safety Car bunches the field behind it; a Virtual Safety Car makes every car respect a delta time instead. Stops under either cost less time.', wec: 'One or more Safety Cars can be deployed (several at long circuits such as Le Mans), as well as Full Course Yellow and slow zones.' },
  fuel: { title: 'Fuel strategy', f1: 'No refuelling during the race: cars start with their race fuel, and lap times improve as it burns off.', wec: 'Cars refuel at their stops; stint length is limited by fuel and, for Hypercars, by the energy allowed per stint under the regulations.' },
  fingerprint: { title: 'Fingerprint', text: 'SHA-256 hash of the exact data. Any change to the data gives a different fingerprint, so it identifies a dataset version.' },
  processed: { title: 'Processed copy', text: 'A separate copy used for analysis, with the corrections listed in the validation report. The original file is never changed.' },
  pct: { title: 'Percentage difference', text: 'Shown only for ratio-scale values with a non-zero base, never for positions, signed deltas or slopes.' },
};

/** `c` limits a championship-specific term to F1 or WEC; without it both meanings are shown. */
export function Term({ k, c, children }: { k: keyof typeof GLOSSARY; c?: 'f1' | 'wec'; children: ReactNode }) {
  const e = GLOSSARY[k];
  const [open, setOpen] = useState<'hover' | 'focus' | 'pinned' | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; above: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLSpanElement>(null);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Returning focus to the term after closing must not reopen it through onFocus.
  const refocus = useRef(false);
  const closeAndRefocus = () => { setOpen(null); refocus.current = true; btn.current?.focus(); refocus.current = false; };

  const place = () => {
    const r = btn.current!.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 16);
    const above = window.innerHeight - r.bottom < 200 && r.top > 200;
    setPos({ width, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: above ? r.top - 6 : r.bottom + 6, above });
  };
  const show = (how: 'hover' | 'focus' | 'pinned') => { place(); setOpen(o => (o === 'pinned' ? o : how)); };
  const hide = (how?: 'hover' | 'focus') => setOpen(o => (how && o !== how ? o : null));

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') closeAndRefocus(); };
    const onDown = (ev: PointerEvent) => { if (!btn.current?.contains(ev.target as Node) && !pop.current?.contains(ev.target as Node)) setOpen(null); };
    const onMove = () => setOpen(null); // the popover is fixed-positioned; close rather than drift on scroll/resize
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown); window.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove); };
  }, [open]);

  const parts: [string, string][] = [];
  if (e.text) parts.push(['', e.text]);
  if (e.f1 && c !== 'wec') parts.push(['Formula 1', e.f1]);
  if (e.wec && c !== 'f1') parts.push(['WEC', e.wec]);
  return (
    <span className="inline">
      <button ref={btn} type="button" aria-expanded={!!open} aria-controls={id}
        className="term cursor-help underline decoration-dotted decoration-muted underline-offset-2 hover:text-text"
        onPointerEnter={ev => { if (ev.pointerType === 'mouse') { clearTimeout(timer.current); timer.current = setTimeout(() => show('hover'), 150); } }}
        onPointerLeave={ev => { if (ev.pointerType === 'mouse') { clearTimeout(timer.current); timer.current = setTimeout(() => hide('hover'), 200); } }}
        onFocus={() => { if (!refocus.current) show('focus'); }}
        onBlur={ev => { if (!pop.current?.contains(ev.relatedTarget as Node)) hide('focus'); }}
        onClick={() => { if (open === 'pinned') setOpen(null); else show('pinned'); }}>
        {children}<span className="sr-only">{t(' (explain)')}</span>
      </button>
      <span role="status" aria-live="polite" id={id}>
        {open && pos && (
          <span ref={pop} className="fixed z-50 block border border-line bg-panel-2 p-3 text-left text-[12px] font-normal normal-case tracking-normal text-text shadow-lg"
            style={{ left: pos.left, width: pos.width, top: pos.above ? undefined : pos.top, bottom: pos.above ? window.innerHeight - pos.top : undefined }}
            onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={ev => { if (ev.pointerType === 'mouse' && open === 'hover') hide('hover'); }}>
            <span className="mb-1 flex items-start justify-between gap-2">
              <span className="font-semibold">{t(e.title)}</span>
              <button type="button" aria-label={t('Close explanation of {0}', { 0: t(e.title) })} className="-m-1 p-1 text-muted hover:text-text" onClick={closeAndRefocus}><X size={13} /></button>
            </span>
            {parts.map(([who, text]) => <span key={who} className="mt-1 block">{who && <span className="label mr-1">{who}</span>}{t(text)}</span>)}
          </span>
        )}
      </span>
    </span>
  );
}
