import { href, setQuery, useRoute } from '../../app/router.ts';
import { Replay } from '../../components/f1/Replay.tsx';
import { Async, DataTable, PageHeader, Panel, SourceNote, Swatch, Tabs, Tag, Unavailable } from '../../components/ui.tsx';
import { isRaceLike } from '../../data/f1/f1.ts';
import { openf1, teamColour, type Driver, type Session, type SessionResult } from '../../data/f1/openf1.ts';
import { date, gap, lapTime, raceTime } from '../../lib/format.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { pitAnalysis } from '../../analysis/pitStops.ts';
import { StatusBadge } from '../../components/Engineering.tsx';
import { t as tx, tn } from '../../i18n/index.ts';

async function loadSession(key: number) {
  const [session] = await openf1.sessions({ session_key: key });
  if (!session) throw new Error(`OpenF1 has no session ${key}`);
  const [meetings, drivers, results] = await Promise.all([openf1.meetings(session.year), openf1.drivers(key), openf1.sessionResult(key)]);
  return { session, meeting: meetings.find(m => m.meeting_key === session.meeting_key), drivers, results };
}

type Tab = 'classification' | 'replay' | 'pits';

export default function F1Session({ sessionKey }: { sessionKey: number }) {
  const { query } = useRoute();
  const data = useAsync(() => loadSession(sessionKey), [sessionKey]);
  const tab = (query.get('tab') as Tab) || 'classification';
  return (
    <Async state={data} label={tx('Loading session…')}>
      {({ session, meeting, drivers, results }) => {
        const race = isRaceLike(session);
        const tools = { c: 'f1', season: session.year, s: session.session_key };
        return (
          <div className="space-y-3">
            <PageHeader title={`${meeting?.meeting_name ?? session.location} · ${session.session_name}`}
              subtitle={<span className="num">{tn(session.circuit_short_name)} · {date(session.date_start, true)}</span>}>
              <a className="text-[12px] text-cyan hover:underline" href={href('/f1', { season: session.year })}>{tx('F1 dashboard')}</a>
              <a className="text-[12px] text-cyan hover:underline" href={href('/tools/telemetry', tools)}>{tx('Telemetry')}</a>
              <a className="text-[12px] text-cyan hover:underline" href={href('/tools/laps', tools)}>{tx('Lap times')}</a>
              {race && <a className="text-[12px] text-cyan hover:underline" href={href('/tools/tyres', tools)}>{tx('Tyres')}</a>}
            </PageHeader>
            {race && (
              <Tabs<Tab> label={tx('Session views')} value={tab} onChange={v => setQuery({ tab: v })}
                tabs={[{ value: 'classification', label: tx('Classification') }, { value: 'replay', label: tx('Race replay') }, { value: 'pits', label: tx('Pit stops') }]} />
            )}
            {tab === 'pits' && race ? <PitStops session={session} drivers={drivers} /> : tab === 'replay' && race ? <Replay sessionKey={session.session_key} /> : (
              <Panel title={tx('{0} classification', { 0: session.session_name })} bodyClass="p-0">
                <Classification session={session} drivers={drivers} results={results} />
                <div className="flex flex-wrap items-center gap-2 px-3 pb-2 pt-1 text-[11px] text-muted">
                  <Tag kind="measured" /> {tx('provisional classification as published by the timing feed; later penalties may not be applied')}
                </div>
                <div className="px-3 pb-2"><SourceNote source="openf1" detail={tx('session {0}', { 0: session.session_key })} /></div>
              </Panel>
            )}
          </div>
        );
      }}
    </Async>
  );
}

function Classification({ session, drivers, results }: { session: Session; drivers: Driver[]; results: SessionResult[] }) {
  if (!results.length) return <Unavailable>{tx('OpenF1 has no classification for this session.')}</Unavailable>;
  const byNumber = new Map(drivers.map(d => [d.driver_number, d]));
  const who = (r: SessionResult) => {
    const d = byNumber.get(r.driver_number);
    return <span><Swatch color={teamColour(d)} /><span className="num font-semibold">{d?.name_acronym ?? r.driver_number}</span> <span className="text-muted">{tn(d?.full_name)}</span></span>;
  };
  const team = (r: SessionResult) => <span className="text-muted">{byNumber.get(r.driver_number)?.team_name ?? '—'}</span>;
  const status = (r: SessionResult) => (r.dsq ? 'DSQ' : r.dns ? 'DNS' : r.dnf ? 'DNF' : null);
  const pos = (r: SessionResult) => r.position ?? status(r) ?? 'NC';
  const base = [
    { key: 'pos', label: tx('Pos'), render: pos, sort: (r: SessionResult) => r.position ?? 999, mono: true },
    { key: 'driver', label: tx('Driver'), render: who },
    { key: 'team', label: tx('Team'), render: team },
  ];
  const at = (v: SessionResult['duration'], i: number) => (Array.isArray(v) ? v[i] : null);

  if (session.session_type === 'Qualifying') {
    return (
      <DataTable<SessionResult> caption={tx('Qualifying classification')} rows={results} rowKey={r => r.driver_number} initialSort={{ key: 'pos', dir: 1 }}
        columns={[
          ...base,
          ...[0, 1, 2].map(i => ({ key: `q${i}`, label: session.session_name.startsWith('Sprint') ? `SQ${i + 1}` : `Q${i + 1}`, render: (r: SessionResult) => lapTime(at(r.duration, i)), sort: (r: SessionResult) => at(r.duration, i) ?? null, mono: true, align: 'right' as const })),
          { key: 'laps', label: tx('Laps'), render: r => r.number_of_laps ?? '—', mono: true, align: 'right' },
        ]} />
    );
  }
  if (session.session_type === 'Practice') {
    return (
      <DataTable<SessionResult> caption={tx('Practice classification')} rows={results} rowKey={r => r.driver_number} initialSort={{ key: 'pos', dir: 1 }}
        columns={[
          ...base,
          { key: 'best', label: tx('Best lap'), render: r => lapTime(typeof r.duration === 'number' ? r.duration : null), sort: r => (typeof r.duration === 'number' ? r.duration : null), mono: true, align: 'right' },
          { key: 'gap', label: tx('Gap'), render: r => gap(typeof r.gap_to_leader === 'object' ? null : r.gap_to_leader), mono: true, align: 'right' },
          { key: 'laps', label: tx('Laps'), render: r => r.number_of_laps ?? '—', sort: r => r.number_of_laps, mono: true, align: 'right' },
        ]} />
    );
  }
  return (
    <DataTable<SessionResult> caption={tx('Race classification')} rows={results} rowKey={r => r.driver_number} initialSort={{ key: 'pos', dir: 1 }}
      columns={[
        ...base,
        { key: 'laps', label: tx('Laps'), render: r => r.number_of_laps ?? '—', mono: true, align: 'right' },
        {
          key: 'time', label: tx('Time / gap'), mono: true, align: 'right',
          render: r => status(r) ?? (r.position === 1 ? raceTime(typeof r.duration === 'number' ? r.duration : null) : gap(typeof r.gap_to_leader === 'object' ? null : r.gap_to_leader)),
        },
        { key: 'pts', label: tx('Pts'), render: r => r.points ?? 0, sort: r => r.points ?? 0, mono: true, align: 'right' },
      ]} />
  );
}

/** F1 pit stops from OpenF1: pit-lane time and, where published, stationary time; F1 rules only (no refuelling, no driver changes). */
function PitStops({ session, drivers }: { session: Session; drivers: Driver[] }) {
  const pits = useAsync(() => openf1.pit(session.session_key), [session.session_key]);
  const s = (v: number | null, d = 1) => (v === null ? '—' : v.toFixed(d));
  return (
    <Async state={pits} label={tx('Loading pit stops…')}>
      {list => {
        if (!list.length) return <Panel title={tx('Pit stops')}><Unavailable>{tx('OpenF1 has no pit stops for this session.')}</Unavailable></Panel>;
        const a = pitAnalysis(list, drivers);
        return (
          <div className="space-y-3">
            <Panel title={tx('Pit stops by team')} actions={<Tag kind="statistical" />} bodyClass="p-0">
              <DataTable caption={tx('Pit stops by team')} rows={a.teams} rowKey={t => t.team}
                columns={[
                  { key: 't', label: tx('Team'), render: t => t.team },
                  { key: 'n', label: tx('Stops'), render: t => (t.usedN === t.stops ? t.stops : `${t.stops} (${t.usedN} used)`), mono: true, align: 'right' },
                  { key: 'sm', label: tx('Median stationary (s)'), render: t => (t.stationaryN ? s(t.stationaryMedian) : <StatusBadge status="DATA NOT AVAILABLE" />), sort: t => t.stationaryMedian, mono: true, align: 'right' },
                  { key: 'ss', label: tx('Stationary SD (s)'), render: t => s(t.stationarySd, 2), mono: true, align: 'right' },
                  { key: 'lm', label: tx('Median pit-lane time (s)'), render: t => s(t.laneMedian), sort: t => t.laneMedian, mono: true, align: 'right' },
                  { key: 'ls', label: tx('Pit-lane SD (s)'), render: t => s(t.laneSd, 2), mono: true, align: 'right' },
                ]} />
              <p className="px-3 py-2 text-[11px] text-muted">{tx('Stop-to-stop variation is the sample SD, shown from 3 stops. Stops outside the plausible range are listed below but left out of medians and SDs. Pit-lane time includes the stationary time and depends on the circuit’s pit lane, so compare teams within this race only.')}</p>
            </Panel>
            <Panel title={tx('Every stop')} actions={<Tag kind="measured" />} bodyClass="p-0">
              <DataTable caption={tx('Every stop')} rows={a.rows} rowKey={r => `${r.driver}-${r.stop}`}
                columns={[
                  { key: 'd', label: tx('Driver'), render: r => `${r.acronym} · ${r.team}` },
                  { key: 'n', label: tx('Stop'), render: r => r.stop, mono: true, align: 'right' },
                  { key: 'l', label: tx('Lap'), render: r => r.lap, mono: true, align: 'right', sort: r => r.lap },
                  { key: 's', label: tx('Stationary (s)'), render: r => (r.stationary === null ? <StatusBadge status="DATA NOT AVAILABLE" /> : s(r.stationary)), mono: true, align: 'right', sort: r => r.stationary },
                  { key: 'p', label: tx('Pit-lane time (s)'), render: r => s(r.lane), mono: true, align: 'right', sort: r => r.lane },
                  { key: 'f', label: tx('Check'), render: r => (r.flag ? <span className="whitespace-normal text-orange">{tx(r.flag)}</span> : '—') },
                ]} />
              <p className="px-3 py-2 text-[11px] text-muted">{tx('{0} stops; stationary time published for {1}, pit-lane time for {2}. Total pit loss (time lost against staying out) is not measured here: Advanced Strategy uses the MultiViewer estimate for the circuit, labelled as an estimate.', { 0: a.coverage.stops, 1: a.coverage.stationary, 2: a.coverage.lane })}</p>
              <div className="px-3 pb-2"><SourceNote source="openf1" detail={tx('pit, session {0}', { 0: session.session_key })} /></div>
            </Panel>
          </div>
        );
      }}
    </Async>
  );
}
