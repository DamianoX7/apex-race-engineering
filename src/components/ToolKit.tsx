// Layout and selectors shared by the engineering tools. Selections live in the URL (c, season, s, d, l, d2, l2).
import type { ReactNode } from 'react';
import { href, selectedChampionship, setQuery, useRoute, type Championship } from '../app/router.ts';
import { ProviderFailure, Select, Unavailable } from './ui.tsx';
import { sourceOf } from '../lib/fetcher.ts';
import { currentYear, OPENF1_FIRST_SEASON, seasonSessions } from '../data/f1/f1.ts';
import { openf1, type Driver, type Lap } from '../data/f1/openf1.ts';
import { date, lapTime } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

export function ToolLayout({ left, center, right }: { left: ReactNode; center: ReactNode; right?: ReactNode }) {
  return (
    <div className={`grid gap-3 ${right ? 'xl:grid-cols-[250px_minmax(0,1fr)_270px]' : 'lg:grid-cols-[250px_minmax(0,1fr)]'}`}>
      <aside className="min-w-0 space-y-3 border border-line bg-panel p-3" aria-label={tx('Selection')}>{left}</aside>
      <div className="min-w-0 space-y-3">{center}</div>
      {right && <aside className="min-w-0 space-y-3" aria-label={tx('Details')}>{right}</aside>}
    </div>
  );
}

export function useParams() {
  const { query } = useRoute();
  const n = (k: string) => (query.get(k) ? Number(query.get(k)) : null);
  return {
    c: selectedChampionship(query),
    season: n('season') ?? currentYear(),
    s: n('s'), d: n('d'), l: n('l'), d2: n('d2'), l2: n('l2'),
    get: (k: string) => query.get(k),
  };
}

export function ChampionshipSwitch() {
  const { c } = useParams();
  if (SITE) return null; // WEC only
  return (
    <div>
      <div className="label mb-1">{tx('Championship')}</div>
      <div className="grid grid-cols-2 border border-line" role="group" aria-label={tx('Championship')}>
        {(['f1', 'wec'] as Championship[]).map(x => (
          <button key={x} aria-pressed={c === x} className={`num py-1.5 text-[11px] font-semibold ${c === x ? 'bg-panel-2 text-lime' : 'text-muted hover:text-text'}`}
            // Switching championship clears every championship-specific selection.
            onClick={() => setQuery({ c: x, season: null, s: null, d: null, l: null, d2: null, l2: null, round: null, file: null })}>
            {x === 'f1' ? tx('FORMULA 1') : tx('FIA WEC')}
          </button>
        ))}
      </div>
    </div>
  );
}

const f1Seasons = () => Array.from({ length: currentYear() - OPENF1_FIRST_SEASON + 1 }, (_, i) => currentYear() - i);

async function sessionOptions(season: number) {
  const [sessions, meetings] = await Promise.all([seasonSessions(season), openf1.meetings(season)]);
  return sessions.map(s => ({ value: s.session_key, label: `${meetings.find(m => m.meeting_key === s.meeting_key)?.meeting_name ?? s.location} · ${s.session_name}`, session: s }));
}

/** Season + session pickers for OpenF1 sessions. `filter` limits session types (e.g. races only). */
export function F1SessionPicker({ filter }: { filter?: (sessionType: string) => boolean }) {
  const { season, s } = useParams();
  const opts = useAsync(() => sessionOptions(season), [season]);
  const options = (opts.data ?? []).filter(o => !filter || filter(o.session.session_type));
  const current = options.find(o => o.value === s);
  return (
    <>
      <Select label={tx('Season')} value={season} options={f1Seasons().map(y => ({ value: y, label: String(y) }))}
        onChange={v => setQuery({ season: v, s: null, d: null, l: null, d2: null, l2: null })} />
      <Select label={tx('Session')} value={current ? s : null} disabled={opts.loading}
        options={options.map(o => ({ value: o.value, label: o.label }))}
        onChange={v => setQuery({ s: v, d: null, l: null, d2: null, l2: null })} />
      {opts.loading && <p className="text-[11px] text-muted">{tx('Loading sessions…')}</p>}
      {opts.error && (sourceOf(opts.error) === 'openf1' ? <ProviderFailure error={opts.error} retry={opts.retry} compact />
        : <p className="text-[11px] text-red">{tx('Sessions unavailable:')} {tn(opts.error.message)}</p>)}
      {current && <p className="num text-[11px] text-muted">{tn(current.session.circuit_short_name)} · {date(current.session.date_start, true)}</p>}
    </>
  );
}

export function DriverSelect({ label, drivers, value, onChange, allowNone }: { label: string; drivers: Driver[]; value: number | null; onChange: (n: number | null) => void; allowNone?: boolean }) {
  const options = [...drivers].sort((a, b) => a.name_acronym.localeCompare(b.name_acronym)).map(d => ({ value: d.driver_number, label: `${d.name_acronym} · ${d.full_name}` }));
  return (
    <div className="flex items-end gap-1">
      <Select className="flex-1" label={label} value={value} options={options} onChange={onChange} />
      {allowNone && value !== null && <button className="h-8 border border-line px-2 text-[11px] text-muted hover:text-text" onClick={() => onChange(null)} aria-label={tx('Clear {0}', { 0: label })}>✕</button>}
    </div>
  );
}

export function LapSelect({ label, laps, value, onChange }: { label: string; laps: Lap[]; value: number | null; onChange: (n: number) => void }) {
  const timed = laps.filter(l => l.lap_duration);
  const best = Math.min(...timed.map(l => l.lap_duration!));
  return (
    <Select label={label} value={value} onChange={onChange}
      options={timed.map(l => ({ value: l.lap_number, label: tx('Lap {0} · {1}{2}{3}', { 0: l.lap_number, 1: lapTime(l.lap_duration), 2: l.lap_duration === best ? ' · best' : '', 3: l.is_pit_out_lap ? ' · out-lap' : '' }) }))} />
  );
}

/** Shown in place of a tool when the selected championship has no data for it. */
export function WecUnavailable({ what, children }: { what: string; children?: ReactNode }) {
  return (
    <Unavailable>
      <p className="font-medium text-text">{tx('No public WEC')} {tn(what)}.</p>
      <p>{tx('The FIA WEC does not publish')} {tn(what)} {tx('openly, and APEX does not invent it.')}</p>
      {children}
      <p className="mt-2"><a className="text-cyan underline" href={href('/wec/timing')}>{tx('Import official WEC timing files')}</a> {tx('for lap, sector, stint and driver analysis.')}</p>
    </Unavailable>
  );
}
