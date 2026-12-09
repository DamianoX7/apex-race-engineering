// Shared interface components. Championship-agnostic by design: they render what they are given.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Loader2, Ban } from 'lucide-react';
import { describeFailure, SOURCES, sourceOf, type SourceId } from '../lib/fetcher.ts';
import { classifyFailure, isNetworkFailure, openf1Evidence, type Evidence, type FailureKind } from '../lib/providerFailure.ts';
import { date } from '../lib/format.ts';
import { t as tx, tn } from '../i18n/index.ts';

export function Panel({ title, actions, children, className = '', bodyClass = 'p-3', id }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; id?: string;
}) {
  return (
    <section className={`min-w-0 border border-line bg-panel ${className}`} aria-labelledby={id}>
      {(title || actions) && (
        <header className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5">
          {title && <h2 id={id} className="label">{tn(title)}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-wide">{tx(title)}</h1>
        {subtitle && <p className="text-muted">{tn(subtitle)}</p>}
      </div>
      {children && <div className="flex flex-wrap items-end gap-2">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, unit, tone, hint, small }: { label: ReactNode; value: ReactNode; unit?: string; tone?: 'lime' | 'cyan' | 'orange' | 'red'; hint?: ReactNode; small?: boolean }) {
  const color = tone ? { lime: 'text-lime', cyan: 'text-cyan', orange: 'text-orange', red: 'text-red' }[tone] : '';
  return (
    <div className="min-w-0 border border-line bg-panel-2 px-3 py-2">
      <div className="label">{tn(label)}</div>
      <div className={`num mt-0.5 font-semibold ${small ? 'text-[13px] leading-6' : 'truncate text-lg'} ${color}`}>{tn(value)}{unit && <span className="ml-1 text-xs text-muted">{tn(unit)}</span>}</div>
      {hint && <div className="truncate text-[11px] text-muted">{tn(hint)}</div>}
    </div>
  );
}

/** How a number was obtained. Reports and tools label every figure with one of these. */
export type DataKind = 'measured' | 'derived' | 'estimated' | 'statistical' | 'simulated' | 'note' | 'demo';
const KIND_STYLE: Record<DataKind, string> = {
  measured: 'border-cyan/50 text-cyan',
  derived: 'border-lime/50 text-lime',
  estimated: 'border-dashed border-lime/60 text-lime',
  statistical: 'border-muted/60 text-muted',
  simulated: 'border-orange/60 text-orange',
  note: 'border-line text-muted',
  demo: 'border-red/60 text-red',
};
export function Tag({ kind, title }: { kind: DataKind; title?: string }) {
  return <span title={title} className={`num inline-block border px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider ${KIND_STYLE[kind]}`}>{tx(kind)}</span>;
}

export function SourceNote({ source, detail }: { source: SourceId; detail?: string }) {
  const s = SOURCES[source];
  return (
    <p className="mt-2 text-[11px] text-muted">
      {!s.credit && `${tx('Source:')} `}<a className="underline decoration-line underline-offset-2 hover:text-text" href={s.url} target="_blank" rel="noreferrer">{s.credit ?? tn(s.name)}</a>
      {detail ? ` · ${detail}` : ''}
    </p>
  );
}

export function Loading({ label = 'Loading data…' }: { label?: string }) {
  return <div role="status" className="flex items-center gap-2 p-4 text-muted"><Loader2 size={14} className="animate-spin" aria-hidden />{label && tx(label)}</div>;
}
export function ErrorState({ error, label = 'Could not load this data.', retry }: { error?: Error; label?: string; retry?: () => void }) {
  if (error && sourceOf(error) === 'openf1') return <ProviderFailure error={error} retry={retry} />;
  return <div role="alert" className="flex items-start gap-2 p-4 text-red"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /><span>{tx(label)}{error ? ` (${error.message})` : ''}</span></div>;
}
/** The same explanation in the status bar's few words. */
const FAILURE_SHORT: Record<Exclude<FailureKind, 'cancelled'>, string> = {
  'live-restricted': 'live-session restriction', 'likely-live-restricted': 'likely live-session restriction', refused: 'refused, reason not readable',
  auth: 'authorisation required', 'rate-limited': 'rate limited', server: 'provider server error', 'no-data': 'no data', offline: 'device offline', network: 'not reachable', unknown: 'unexpected answer',
};
const UNREAD_TEXT = 'OpenF1 gave no readable answer: it may be unreachable, blocked by a content blocker or firewall, or restricting access during a live F1 session. The browser cannot tell which, and no further request was sent to find out.';
const LIVE_TEXT = 'OpenF1 data is temporarily unavailable during this live session due to provider access restrictions. This does not necessarily indicate an application error. Historical data may remain available when the provider permits access.';
const FAILURE_TEXT: Record<Exclude<FailureKind, 'cancelled'>, string> = {
  'live-restricted': LIVE_TEXT,
  'likely-live-restricted': LIVE_TEXT,
  refused: 'OpenF1 answered, but the browser was not allowed to read the answer. The provider may be restricting access, or the connection was interrupted; the exact reason is not visible from the browser.',
  auth: 'OpenF1 refused this request (HTTP {0}): authentication or authorisation is required. APEX uses only OpenF1’s free access without an account.',
  'rate-limited': 'OpenF1 is limiting the number of requests (HTTP 429). APEX already waited and retried; wait a minute before trying again.',
  server: 'OpenF1 had a server error (HTTP {0}). The problem is on the provider’s side; try again later.',
  'no-data': 'OpenF1 has no data for this request (HTTP 404).',
  offline: 'This device is offline. Reconnect, then try again.',
  network: 'OpenF1 could not be reached (api.openf1.org did not answer). Check the connection, a content blocker or a firewall; the provider may also be down.',
  unknown: 'OpenF1 answered HTTP {0}.',
};

/**
 * An OpenF1 failure explained (APEX 0.9): provider restrictions, authorisation, rate limits, server errors, missing
 * data and connection problems are told apart (providerFailure.ts). A failure without a readable answer is checked
 * once before it is explained; nothing is retried automatically. With `check={false}` that check is not sent (for a
 * caller that must not add requests): such a failure is then described as unreadable, never guessed.
 */
export function ProviderFailure({ error, retry, compact = false, check = true }: { error: Error; retry?: () => void; compact?: boolean; check?: boolean }) {
  const unread = isNetworkFailure(error), network = unread && check;
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [checking, setChecking] = useState(network);
  useEffect(() => {
    if (!network) return;
    let live = true;
    setChecking(true);
    openf1Evidence().then(e => { if (live) setEvidence(e); }, () => undefined).finally(() => { if (live) setChecking(false); });
    return () => { live = false; };
  }, [error, network]);
  const unchecked = unread && !check;
  // Without the check only the device's own online flag is known (it costs no request).
  const f = classifyFailure(error, unchecked ? { online: typeof navigator === 'undefined' || navigator.onLine !== false, hostAnswered: null, liveSession: null } : evidence);
  useEffect(() => { if (!checking && f.kind !== 'cancelled' && !unchecked) describeFailure('openf1', FAILURE_SHORT[f.kind]); }, [checking, f.kind, unchecked]);
  if (f.kind === 'cancelled') return null;
  if (checking) return <div role="status" className={`flex items-center gap-2 text-muted ${compact ? 'text-[11px]' : 'p-4'}`}><Loader2 size={14} className="animate-spin" aria-hidden />{tx('Checking why OpenF1 did not answer…')}</div>;
  const restricted = f.kind === 'live-restricted' || f.kind === 'likely-live-restricted';
  const detail = String((error as { detail?: unknown }).detail ?? '');
  return (
    <div role="alert" className={`flex items-start gap-2 ${restricted ? 'text-orange' : 'text-red'} ${compact ? 'text-[11px]' : 'p-4'}`}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-1.5">
        <p>{tx(unchecked && f.kind === 'network' ? UNREAD_TEXT : FAILURE_TEXT[f.kind], { 0: f.status ?? '' })}</p>
        {f.kind === 'likely-live-restricted' && evidence?.liveSession && (
          <p className="text-muted">{tx('Why APEX thinks so: api.openf1.org answered without the headers a browser needs to read the answer while {0} is scheduled ({1}). OpenF1 restricts unauthenticated access during live F1 sessions.', { 0: evidence.liveSession.name, 1: date(evidence.liveSession.start, true) })}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {f.retry && retry && <button className={btn} onClick={retry}>{tx('Try again')}</button>}
          <details className="text-[11px] text-muted">
            <summary className="cursor-pointer">{tx('Technical details')}</summary>
            <ul className="num mt-1 space-y-0.5 break-all">
              <li>{tx('Failure type')}: {f.kind}</li>
              <li>{tx('HTTP status')}: {f.status ?? tx('none (no readable answer)')}</li>
              <li>{tx('Browser message')}: {error.message}</li>
              {detail && <li>{tx('Provider message')}: {detail}</li>}
              {evidence && <li>{tx('Device online')}: {evidence.online ? tx('yes') : tx('no')} · {tx('Host answered a no-cors check')}: {evidence.hostAnswered ? tx('yes') : tx('no')} · {tx('F1 session scheduled now (Jolpica)')}: {evidence.liveSession?.name ?? tx('none found')}</li>}
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}

export function Unavailable({ children }: { children: ReactNode }) {
  return <div role="status" className="flex items-start gap-2 p-4 text-muted"><Ban size={14} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div></div>;
}
/** Loading / error / content in one place. */
export function Async<T>({ state, children, label }: { state: { data?: T; error?: Error; loading: boolean; retry?: () => void }; children: (data: T) => ReactNode; label?: string }) {
  if (state.loading) return <Loading label={label} />;
  if (state.error) return <ErrorState error={state.error} retry={state.retry} />;
  if (state.data === undefined) return null;
  return <>{children(state.data)}</>;
}

export function Select<T extends string | number>({ label, value, options, onChange, disabled, className = '' }: {
  label: string; value: T | null | undefined; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean; className?: string;
}) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="label">{tx(label)}</span>
      <select
        className="h-8 min-w-0 border border-line bg-panel-2 px-2 text-[13px] disabled:opacity-50"
        value={value ?? ''}
        disabled={disabled || !options.length}
        onChange={e => {
          const o = options.find(o => String(o.value) === e.target.value);
          if (o) onChange(o.value);
        }}
      >
        {value == null && <option value="">{options.length ? tx('Select…') : tx('None available')}</option>}
        {options.map(o => <option key={String(o.value)} value={String(o.value)}>{tx(o.label)}</option>)}
      </select>
    </label>
  );
}

export const btn = 'inline-flex h-8 items-center gap-1.5 border border-line bg-panel-2 px-3 text-[12px] font-medium hover:border-muted disabled:opacity-40';
export const btnPrimary = 'inline-flex h-8 items-center gap-1.5 border border-lime/70 bg-lime/10 px-3 text-[12px] font-semibold text-lime hover:bg-lime/20 disabled:opacity-40';

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap border-b border-line">
      {tabs.map(t => (
        <button
          key={t.value}
          role="tab"
          aria-selected={t.value === value}
          className={`-mb-px border-b-2 px-3 py-1.5 text-[12px] font-medium ${t.value === value ? 'border-lime text-text' : 'border-transparent text-muted hover:text-text'}`}
          onClick={() => onChange(t.value)}
        >
          {tx(t.label)}
        </button>
      ))}
    </div>
  );
}

export type Column<T> = {
  key: string; label: string; render: (row: T) => ReactNode; sort?: (row: T) => number | string | null;
  align?: 'right'; mono?: boolean; className?: string;
};

/** Sortable table in a horizontally scrollable frame. */
export function DataTable<T>({ columns, rows, rowKey, initialSort, onRowClick, selected, empty = 'No rows.', caption }: {
  columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string | number; initialSort?: { key: string; dir: 1 | -1 };
  onRowClick?: (r: T) => void; selected?: (r: T) => boolean; empty?: string; caption?: string;
}) {
  const [sort, setSort] = useState(initialSort);
  const sorted = useMemo(() => {
    const col = columns.find(c => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const key = col.sort;
    return [...rows].sort((a, b) => {
      const x = key(a), y = key(b);
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * sort.dir;
    });
  }, [rows, sort, columns]);
  if (!rows.length) return <Unavailable>{tn(empty)}</Unavailable>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12px]">
        {caption && <caption className="sr-only">{tn(caption)}</caption>}
        <thead>
          <tr className="border-b border-line">
            {columns.map(c => {
              const active = sort?.key === c.key;
              return (
                <th key={c.key} scope="col" aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined}
                  className={`whitespace-nowrap px-2 py-1.5 font-semibold ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                  {c.sort ? (
                    <button className="label inline-flex items-center gap-1 hover:text-text" onClick={() => setSort({ key: c.key, dir: active && sort!.dir === 1 ? -1 : 1 })}>
                      {tx(c.label)}{active && (sort!.dir === 1 ? <ArrowUp size={10} aria-hidden /> : <ArrowDown size={10} aria-hidden />)}
                    </button>
                  ) : <span className="label">{tx(c.label)}</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map(r => (
            <tr key={rowKey(r)}
              className={`border-b border-line/60 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-panel-2' : ''} ${selected?.(r) ? 'bg-panel-2' : ''}`}
              onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {columns.map(c => (
                <td key={c.key} className={`whitespace-nowrap px-2 py-1.5 ${c.align === 'right' ? 'text-right' : ''} ${c.mono ? 'num' : ''} ${c.className ?? ''}`}>{tn(c.render(r))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Native <dialog>: focus trapping and Escape come from the browser; focus goes back to where it was on close. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const before = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { before.current = document.activeElement as HTMLElement | null; d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);
  // Browsers differ in restoring focus after a modal dialog; do it explicitly for keyboard users.
  const close = () => { onClose(); const el = before.current; before.current = null; if (el?.isConnected) el.focus(); };
  return (
    <dialog ref={ref} onClose={close} aria-label={title}
      className="m-auto w-[min(520px,calc(100vw-32px))] border border-line bg-panel p-0 text-text backdrop:bg-black/60">
      <header className="border-b border-line px-4 py-2"><h2 className="label">{tx(title)}</h2></header>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

export function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="mr-1.5 inline-block h-3 w-1 align-middle" style={{ background: color }} />;
}

/** A warning that says what is wrong, why it matters, what it affects and what to do (UI rule since 0.6). */
export function Notice({ tone = 'warn', title, why, affected, action, children }: { tone?: 'warn' | 'error' | 'info'; title: string; why: string; affected: string; action: ReactNode; children?: ReactNode }) {
  const color = tone === 'error' ? 'border-red/70' : tone === 'warn' ? 'border-orange/60' : 'border-line';
  const label = tone === 'error' ? 'Error' : tone === 'warn' ? 'Warning' : 'Note';
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={`border ${color} bg-panel px-3 py-2 text-[12px]`}>
      <p><span className={`num mr-1.5 text-[10px] font-semibold uppercase ${tone === 'error' ? 'text-red' : tone === 'warn' ? 'text-orange' : 'text-muted'}`}>{tx(label)}</span><span className="font-semibold">{tn(title)}</span></p>
      <dl className="mt-1 grid gap-x-3 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-muted">{tx('Why it matters')}</dt><dd>{tn(why)}</dd>
        <dt className="text-muted">{tx('Affected')}</dt><dd>{tn(affected)}</dd>
        <dt className="text-muted">{tx('What you can do')}</dt><dd>{typeof action === 'string' ? tn(action) : action}</dd>
      </dl>
      {children}
    </div>
  );
}
