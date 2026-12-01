// OpenWEC on the WEC timing page: load a session as a dataset (with progress and cancel), see which data the provider
// serves, and search drivers. WEC only; nothing here touches F1 data.
import { useEffect, useRef, useState } from 'react';
import { setQuery } from '../../app/router.ts';
import { FEATURES, importOpenWecSession, openwec, statusOf, type Availability, type OWEvent, type OWSession, type Progress } from '../../data/wec/openwec.ts';
import { OPENWEC_ATTRIBUTION } from '../../data/wec/openwecInfo.ts';
import { isAbort } from '../../lib/fetcher.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { StatusBadge } from '../Engineering.tsx';
import { btn, btnPrimary, DataTable, Panel, Select } from '../ui.tsx';
import { Credit } from './Timing.tsx';
import { t as tx, tn } from '../../i18n/index.ts';

export function OpenWecPanel() {
  const seasons = useAsync(sig => openwec.seasons(sig), []);
  const [year, setYear] = useState<number | null>(null);
  const [event, setEvent] = useState<OWEvent | null>(null);
  const [session, setSession] = useState<OWSession | null>(null);
  const years = (seasons.data ?? []).map(s => s.year).sort((a, b) => b - a);
  const y = year ?? years[0] ?? null;
  const events = useAsync(y ? sig => openwec.events(y, sig) : null, [y]);
  const ev = event && events.data?.some(e => e.id === event.id) ? event : events.data?.[0] ?? null;
  const sessions = useAsync(y && ev ? sig => openwec.sessions(y, ev.id, sig) : null, [y, ev?.id]);
  const races = sessions.data ?? [];
  const se = session && races.some(s => s.id === session.id) ? session : races.find(s => s.session_type === 'Race') ?? races[0] ?? null;
  const [progress, setProgress] = useState<Progress | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const load = async () => {
    if (!y || !ev || !se) return;
    ctrl.current = new AbortController();
    setMsg(null);
    try {
      const meta = await importOpenWecSession({ year: y, event: ev, session: se }, setProgress, ctrl.current.signal);
      setMsg({ ok: true, text: `${meta.name}: ${meta.records} laps stored (${meta.validation?.status ?? '—'}).` });
      setQuery({ ds: meta.id, car: null, class: null });
    } catch (e) {
      setMsg({ ok: false, text: isAbort(e) ? 'Cancelled. Nothing was stored.' : `OpenWEC: ${statusOf(e)} (${(e as Error).message}). Nothing was stored.` });
    }
    setProgress(null);
    ctrl.current = null;
  };

  return (
    <Panel title={tx('OpenWEC (API data)')}>
      <div className="space-y-2">
        {seasons.error ? <p role="alert" className="text-[12px] text-red">{tx('OpenWEC can’t be reached: {0}', { 0: statusOf(seasons.error) ?? '' })}</p> : (
          <>
            <Select label={tx('Season')} value={y ?? 0} options={years.map(v => ({ value: v, label: String(v) }))} onChange={v => { setYear(+v); setEvent(null); setSession(null); }} disabled={!years.length || !!progress} />
            <Select label={tx('Event')} value={ev?.id ?? 0} options={(events.data ?? []).map(e => ({ value: e.id, label: `${e.round}. ${e.name}` }))} onChange={v => { setEvent(events.data!.find(e => e.id === +v)!); setSession(null); }} disabled={!events.data?.length || !!progress} />
            <Select label={tx('Session')} value={se?.id ?? 0} options={races.map(s => ({ value: s.id, label: s.name }))} onChange={v => setSession(races.find(s => s.id === +v)!)} disabled={!races.length || !!progress} />
          </>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={!se || !!progress} onClick={() => void load()}>{tx('Load session from OpenWEC')}</button>
          {progress && <button className={btn} onClick={() => ctrl.current?.abort()}>{tx('Cancel')}</button>}
        </div>
        {progress && <div role="status" className="text-[12px]"><progress className="w-full" max={progress.total} value={progress.done} aria-label={tx('OpenWEC download')} /> {tx('{0} of {1}: {2}', { 0: progress.done, 1: progress.total, 2: tn(progress.label) })}</div>}
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-[12px] ${msg.ok ? 'text-lime' : 'text-red'}`}>{tn(msg.text)}</p>}
        <p className="text-[11px] text-muted">{tx('One request per car (about 40 per race, spaced for the provider). The development server (npm run dev) adds the API key from .env; nothing loads without it. Stored in this browser with the original responses, their resource paths and a data-quality report. For your own analysis: results may be published with the line below, the original responses may not. OpenWEC is unofficial.')}</p>
        <Credit text={OPENWEC_ATTRIBUTION} />
        <AvailabilityTable session={se} />
        <DriverSearch />
      </div>
    </Panel>
  );
}

/** Which data OpenWEC serves, checked for the chosen session with one request per feature APEX uses. */
function AvailabilityTable({ session }: { session: OWSession | null }) {
  const [state, setState] = useState<Record<string, { status: Availability; detail: string }>>({});
  const [busy, setBusy] = useState(false);
  const check = async () => {
    if (!session) return;
    setBusy(true);
    const out: Record<string, { status: Availability; detail: string }> = {};
    const probe = async (id: string, load: () => Promise<unknown[]>) => {
      try { const v = await load(); out[id] = { status: v.length ? 'AVAILABLE' : 'DATA NOT AVAILABLE', detail: `${v.length} record(s)` }; }
      catch (e) { out[id] = { status: statusOf(e) ?? 'NOT VERIFIED', detail: (e as Error).message }; }
    };
    await probe('seasons', () => openwec.seasons());
    const results = await openwec.results(session.id).catch(() => []);
    await probe('results', () => openwec.results(session.id));
    if (results[0]) {
      await probe('laps', () => openwec.carLaps(session.id, results[0].car_number));
      out.pits = out.laps.status === 'AVAILABLE' ? { status: 'AVAILABLE', detail: 'pit-lane crossings; pit_time_s not usable' } : out.laps;
      await probe('drivers', () => openwec.searchDrivers(results[0].drivers[0]?.last_name ?? 'a'));
    }
    await probe('stints', () => openwec.stints(session.id));
    await probe('cautions', () => openwec.cautions(session.id));
    out.tyres = { status: 'DATA NOT AVAILABLE', detail: 'not provided by OpenWEC' };
    setState(out);
    setBusy(false);
  };
  const rows = FEATURES.map(f => ({ ...f, ...(state[f.id] ?? (f.id === 'events' || f.id === 'sessions' ? { status: session ? 'AVAILABLE' as const : 'NOT VERIFIED' as const, detail: '' } : { status: 'NOT VERIFIED' as const, detail: '' })) }));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2"><span className="label">{tx('Data availability')}</span><button className={btn} disabled={!session || busy} onClick={() => void check()}>{busy ? tx('Checking…') : tx('Check')}</button></div>
      <DataTable caption={tx('OpenWEC data availability')} rows={rows} rowKey={r => r.id}
        columns={[
          { key: 'f', label: tx('Data'), render: r => <span className="whitespace-normal">{tx(r.label)}{r.note ? <span className="block text-[10px] text-muted">{tx(r.note)}</span> : null}{r.key ? <span className="block text-[10px] text-muted">{tx('API key needed: own analysis only')}</span> : null}</span>, className: 'min-w-[140px]' },
          { key: 's', label: tx('Status'), render: r => <span title={r.detail}><StatusBadge status={r.status} /></span> },
        ]} />
    </div>
  );
}

/** Rapid typing cancels the previous search: only the answer for the current text is ever shown. */
function DriverSearch() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const hits = useAsync(q.length >= 2 ? sig => openwec.searchDrivers(q, sig) : null, [q]);
  const results = useAsync(pick ? sig => openwec.driverResults(pick, sig) : null, [pick]);
  return (
    <div className="space-y-1">
      <label className="block"><span className="label">{tx('Driver search')}</span>
        <input type="search" value={text} onChange={e => { setText(e.target.value); setPick(null); }} placeholder={tx('Surname, at least 2 letters')} className="mt-0.5 h-8 w-full border border-line bg-panel-2 px-2 text-[12px]" aria-describedby="ow-search-state" /></label>
      <p id="ow-search-state" role="status" className="text-[11px] text-muted">{hits.loading ? tx('Searching…') : hits.error ? `${statusOf(hits.error)}` : hits.data ? tx('{0} driver(s) for “{1}”', { 0: hits.data.length, 1: q }) : ''}</p>
      {hits.data && hits.data.length > 0 && <ul className="max-h-40 overflow-y-auto text-[12px]">{hits.data.map(d => <li key={d.id}><button className={`w-full text-left hover:underline ${pick === d.id ? 'text-lime' : ''}`} onClick={() => setPick(d.id)}>{d.first_name} {d.last_name}{d.country ? ` · ${d.country}` : ''}</button></li>)}</ul>}
      {pick && (results.loading ? <p className="text-[11px] text-muted">{tx('Loading results…')}</p> : results.data && (
        <DataTable caption={tx('WEC results of the driver')} rows={results.data} rowKey={r => `${r.season}${r.event}${r.car_number}${r.session_at}`} empty={tx('No WEC results.')}
          columns={[
            { key: 's', label: tx('Season'), render: r => r.season, mono: true },
            { key: 'e', label: tx('Event'), render: r => <span className="whitespace-normal">{r.event}</span> },
            { key: 'c', label: tx('Car'), render: r => `#${r.car_number} ${r.car_class ?? ''}` },
            { key: 'p', label: tx('Pos.'), render: r => r.position ?? r.status ?? '—', mono: true },
          ]} />
      ))}
    </div>
  );
}
