import { ExternalLink } from 'lucide-react';
import { href, setQuery, useRoute } from '../../app/router.ts';
import { ConstructorDatabase, DriverDatabase } from '../../components/f1/Databases.tsx';
import { Async, DataTable, PageHeader, Panel, ProviderFailure, Select, SourceNote, Tabs, Unavailable } from '../../components/ui.tsx';
import { currentYear, meetingForRace, OPENF1_FIRST_SEASON, pastRounds, sessionsForMeeting } from '../../data/f1/f1.ts';
import { driverName, jolpica, type JRace, type JResult } from '../../data/f1/jolpica.ts';
import { finished, type Session } from '../../data/f1/openf1.ts';
import { date } from '../../lib/format.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';

type Tab = 'overview' | 'drivers' | 'constructors';

export default function F1Dashboard() {
  const { query } = useRoute();
  const season = Number(query.get('season')) || currentYear();
  const tab = (query.get('tab') as Tab) || 'overview';
  const seasons = useAsync(() => jolpica.seasons(), []);
  const schedule = useAsync(() => jolpica.schedule(season), [season]);
  const races = schedule.data ?? [];
  const round = Number(query.get('round')) || +(pastRounds(races).at(-1)?.round ?? races[0]?.round ?? 0);
  const race = races.find(r => +r.round === round);

  return (
    <div className="space-y-3">
      <PageHeader title={tx('Formula 1')} subtitle={tx('Championship engineering environment · F1 data only')}>
        <Select label={tx('Season')} value={season} className="w-28"
          options={(seasons.data ?? [season]).slice().reverse().map(s => ({ value: s, label: String(s) }))}
          onChange={v => setQuery({ season: v, round: null })} />
        <Select label={tx('Grand Prix')} value={race ? round : null} className="w-64"
          options={races.map(r => ({ value: +r.round, label: tx('R{0} · {1}', { 0: r.round, 1: r.raceName }) }))}
          onChange={v => setQuery({ round: v })} />
      </PageHeader>
      <Tabs<Tab> label={tx('F1 views')} value={tab} onChange={v => setQuery({ tab: v })}
        tabs={[{ value: 'overview', label: tx('Overview') }, { value: 'drivers', label: tx('Drivers') }, { value: 'constructors', label: tx('Constructors') }]} />
      {tab === 'overview' && (
        <Async state={schedule} label={tx('Loading season schedule…')}>
          {() => (race ? <Overview race={race} /> : <Unavailable>{tx('No Grand Prix found for')} {tn(season)}.</Unavailable>)}
        </Async>
      )}
      {tab === 'drivers' && <Panel title={tx('Driver database · {0}', { 0: season })}><DriverDatabase season={season} /></Panel>}
      {tab === 'constructors' && <Panel title={tx('Constructor database · {0}', { 0: season })}><ConstructorDatabase season={season} /></Panel>}
    </div>
  );
}

function Overview({ race }: { race: JRace }) {
  const season = +race.season, round = +race.round;
  const results = useAsync(() => jolpica.results(season, round), [season, round]);
  const drivers = useAsync(() => jolpica.driverStandings(season, round), [season, round]);
  const teams = useAsync(() => jolpica.constructorStandings(season, round), [season, round]);
  const meeting = useAsync(() => meetingForRace(race), [season, round]);
  const sessions = useAsync(() => (meeting.data ? sessionsForMeeting(meeting.data.meeting_key) : Promise.resolve<Session[]>([])), [meeting.data?.meeting_key]);
  const c = race.Circuit;
  return (
    <div className="grid gap-3 xl:grid-cols-3">
      <Panel title={tx('Circuit')}>
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5">
          <dt className="label pt-0.5">{tx('Circuit')}</dt><dd>{tn(c.circuitName)}</dd>
          <dt className="label pt-0.5">{tx('Location')}</dt><dd>{tn(c.Location.locality)}, {tn(c.Location.country)}</dd>
          <dt className="label pt-0.5">{tx('Coordinates')}</dt><dd className="num">{(+c.Location.lat).toFixed(4)}, {(+c.Location.long).toFixed(4)}</dd>
          <dt className="label pt-0.5">{tx('Race date')}</dt><dd className="num">{date(race.time ? `${race.date}T${race.time}` : race.date, !!race.time)}</dd>
          {meeting.data && <><dt className="label pt-0.5">{tx('Official name')}</dt><dd>{meeting.data.meeting_official_name ?? meeting.data.meeting_name}</dd></>}
          {meeting.data?.circuit_type && <><dt className="label pt-0.5">{tx('Type')}</dt><dd>{tn(meeting.data.circuit_type)}</dd></>}
        </dl>
        <div className="mt-2 flex flex-wrap gap-3 text-[12px]">
          {c.url && <a className="inline-flex items-center gap-1 text-cyan hover:underline" href={c.url} target="_blank" rel="noreferrer">{tx('Circuit reference')} <ExternalLink size={11} /></a>}
          <a className="text-cyan hover:underline" href={href('/tools/track', { c: 'f1', season })}>{tx('Track analysis')}</a>
        </div>
        <SourceNote source="jolpica" detail={meeting.data ? tx('meeting details from OpenF1') : undefined} />
      </Panel>

      <Panel title={tx('Sessions · timing and telemetry')} bodyClass="p-0">
        {season < OPENF1_FIRST_SEASON ? (
          <Unavailable>{tx('Session timing and telemetry are available from')} {tn(OPENF1_FIRST_SEASON)} {tx('(OpenF1). Results for this race are shown alongside.')}</Unavailable>
        ) : meeting.error ? (
          // A failed meeting lookup is a provider failure, not an empty event; no extra request is sent to explain it.
          <ProviderFailure error={meeting.error} retry={meeting.retry} check={false} />
        ) : (
          <Async state={meeting.loading ? { loading: true } : sessions} label={tx('Loading sessions…')}>
            {list => (!meeting.data ? <Unavailable>{tx('OpenF1 lists no meeting for this Grand Prix, so its sessions cannot be shown.')}</Unavailable>
              : !list.length ? <Unavailable>{tx('OpenF1 has no sessions for this event.')}</Unavailable> : (
              <ul>
                {list.map(s => (
                  <li key={s.session_key} className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 px-3 py-2 last:border-0">
                    <div>
                      <div className="font-medium">{tn(s.session_name)}</div>
                      <div className="num text-[11px] text-muted">{date(s.date_start, true)}</div>
                    </div>
                    {finished(s) ? (
                      <div className="flex gap-3 text-[12px]">
                        <a className="text-cyan hover:underline" href={href(`/f1/session/${s.session_key}`)}>{tx('Classification')}</a>
                        <a className="text-cyan hover:underline" href={href('/tools/telemetry', { c: 'f1', season, s: s.session_key })}>{tx('Telemetry')}</a>
                      </div>
                    ) : <span className="text-[12px] text-muted">{tx('Not yet available')}</span>}
                  </li>
                ))}
              </ul>
            ))}
          </Async>
        )}
      </Panel>

      <Panel title={tx('Constructors\' standings after R{0}', { 0: round })} bodyClass="p-0">
        <Async state={teams} label={tx('Loading standings…')}>
          {s => (
            <DataTable
              caption={tx('Constructors\' standings')}
              rows={s?.ConstructorStandings ?? []}
              rowKey={c => c.Constructor.constructorId}
              empty={season < 1958 ? tx('The constructors’ championship began in 1958.') : tx('No standings after this round yet.')}
              columns={[
                { key: 'p', label: tx('Pos'), render: c => c.positionText, mono: true },
                { key: 'c', label: tx('Constructor'), render: c => c.Constructor.name },
                { key: 'pts', label: tx('Pts'), render: c => c.points, mono: true, align: 'right' },
                { key: 'w', label: tx('Wins'), render: c => c.wins, mono: true, align: 'right' },
              ]}
            />
          )}
        </Async>
      </Panel>
      <Panel title={tx('Race result · {0}', { 0: race.raceName })} bodyClass="p-0" className="xl:col-span-2">
        <Async state={results} label={tx('Loading results…')}>
          {r => <ResultTable results={r?.Results ?? []} empty={tx('No results yet for this race.')} />}
        </Async>
        <div className="px-3 pb-2"><SourceNote source="jolpica" /></div>
      </Panel>

      <Panel title={tx('Drivers\' standings after R{0}', { 0: round })} bodyClass="p-0">
        <Async state={drivers} label={tx('Loading standings…')}>
          {s => (
            <DataTable
              caption={tx('Drivers\' standings')}
              rows={s?.DriverStandings ?? []}
              rowKey={d => d.Driver.driverId}
              empty={tx('No standings after this round yet.')}
              columns={[
                { key: 'p', label: tx('Pos'), render: d => d.positionText, mono: true },
                { key: 'd', label: tx('Driver'), render: d => driverName(d.Driver) },
                { key: 't', label: tx('Team'), render: d => <span className="text-muted">{tn(d.Constructors.at(-1)?.name)}</span> },
                { key: 'pts', label: tx('Pts'), render: d => d.points, mono: true, align: 'right' },
                { key: 'w', label: tx('Wins'), render: d => d.wins, mono: true, align: 'right' },
              ]}
            />
          )}
        </Async>
      </Panel>

    </div>
  );
}

export function ResultTable({ results, empty }: { results: JResult[]; empty: string }) {
  return (
    <DataTable<JResult>
      caption={tx('Race result')}
      rows={results}
      rowKey={r => r.Driver.driverId}
      empty={empty}
      columns={[
        { key: 'p', label: tx('Pos'), render: r => r.positionText, mono: true },
        { key: 'd', label: tx('Driver'), render: r => <span>{driverName(r.Driver)} <span className="num text-[11px] text-muted">{tn(r.Driver.code)}</span></span> },
        { key: 't', label: tx('Team'), render: r => <span className="text-muted">{tn(r.Constructor.name)}</span> },
        { key: 'g', label: tx('Grid'), render: r => (r.grid === '0' ? 'PL' : r.grid ?? '—'), mono: true, align: 'right' },
        { key: 'l', label: tx('Laps'), render: r => r.laps, mono: true, align: 'right' },
        { key: 'time', label: tx('Time / status'), render: r => r.Time?.time ?? r.status, mono: true },
        { key: 'pts', label: tx('Pts'), render: r => r.points, mono: true, align: 'right' },
      ]}
    />
  );
}
