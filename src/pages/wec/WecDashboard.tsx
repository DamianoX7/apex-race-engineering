import { ExternalLink } from 'lucide-react';
import { href, setQuery, useRoute } from '../../app/router.ts';
import { Async, DataTable, PageHeader, Panel, Select, Stat, Tabs, Tag, Unavailable } from '../../components/ui.tsx';
import { durationLabel, wec, WEC_CLASSES, type WecEntry, type WecResult, type WecRound, type WecSeason } from '../../data/wec/dataset.ts';
import { date, raceTime } from '../../lib/format.ts';
import { parseTime } from '../../data/f1/jolpica.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';

type Tab = 'classification' | 'standings' | 'entries';
type ClassFilter = 'overall' | 'Hypercar' | 'LMGT3';

export default function WecDashboard() {
  const { query } = useRoute();
  const index = useAsync(() => wec.index(), []);
  return (
    <Async state={index} label={tx('Loading WEC dataset…')}>
      {idx => {
        const seasons = idx.seasons.map(s => s.season);
        const season = seasons.includes(Number(query.get('season'))) ? Number(query.get('season')) : seasons.at(-1)!;
        return <SeasonView season={season} seasons={seasons} generatedAt={idx.generatedAt} />;
      }}
    </Async>
  );
}

function SeasonView({ season, seasons, generatedAt }: { season: number; seasons: number[]; generatedAt: string }) {
  const { query } = useRoute();
  const data = useAsync(() => wec.season(season), [season]);
  const tab = (query.get('tab') as Tab) || 'classification';
  return (
    <div className="space-y-3">
      <Async state={data} label={tx('Loading season…')}>
        {s => {
          const withResults = s.rounds.filter(r => r.results?.length);
          const round = s.rounds.find(r => r.round === Number(query.get('round'))) ?? withResults.at(-1) ?? s.rounds[0];
          return (
            <>
              <PageHeader title={tx('FIA World Endurance Championship')} subtitle={tx('Championship engineering environment · WEC data only')}>
                <Select label={tx('Season')} value={season} className="w-28" options={[...seasons].reverse().map(y => ({ value: y, label: String(y) }))} onChange={v => setQuery({ season: v, round: null })} />
                <Select label={tx('Round')} value={round?.round ?? null} className="w-64" options={s.rounds.map(r => ({ value: r.round, label: tx('R{0} · {1}', { 0: r.round, 1: r.name }) }))} onChange={v => setQuery({ round: v })} />
              </PageHeader>
              {round && <RoundHeader round={round} />}
              <Tabs<Tab> label={tx('WEC views')} value={tab} onChange={v => setQuery({ tab: v })}
                tabs={[{ value: 'classification', label: tx('Classification') }, { value: 'standings', label: tx('Standings') }, { value: 'entries', label: tx('Cars and teams') }]} />
              {tab === 'classification' && round && <Classification round={round} season={s} />}
              {tab === 'standings' && <Standings season={s} />}
              {tab === 'entries' && <Entries season={s} />}
              <Attribution season={s} generatedAt={generatedAt} />
            </>
          );
        }}
      </Async>
    </div>
  );
}

function RoundHeader({ round }: { round: WecRound }) {
  const winner = round.results?.find(r => r.position === 1);
  const elapsed = parseTime(winner?.time ?? undefined);
  const finished = !!round.results?.length;
  const planned = round.duration.hours ? round.duration.hours * 3600 : null;
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
      <Stat label={tx('Round')} value={`R${round.round}`} hint={round.name} />
      <Stat label={tx('Circuit')} value={round.circuit} hint={round.country} small />
      <Stat label={tx('Date')} value={date(round.date)} small />
      <Stat label={tx('Race duration')} value={durationLabel(round.duration)} hint={round.duration.km ? tx('distance race') : tx('timed race')} />
      <Stat label={tx('Race elapsed')} value={finished ? raceTime(elapsed) : '—'} hint={finished ? tx('winner’s race time') : tx('no classification published')} />
      <Stat label={tx('Remaining')} value={!finished ? '—' : planned && elapsed ? raceTime(Math.max(0, planned - elapsed)) : '0'} hint={finished ? tx('race finished') : tx('live timing not available')} />
    </div>
  );
}

export function Classification({ round, season }: { round: WecRound; season: WecSeason }) {
  const { query } = useRoute();
  const filter = (query.get('class') as ClassFilter) || 'overall';
  if (!round.results?.length) return <Panel title={tx('Classification')}><Unavailable>{tx('No published classification for')} {tn(round.name)} {tn(season.season)}{round.date && Date.parse(round.date) > Date.now() ? tx(' yet (scheduled)') : ''}.</Unavailable></Panel>;
  const others = [...new Set(round.results.map(r => r.class))].filter(c => !WEC_CLASSES.includes(c as never));
  const rows = filter === 'overall' ? round.results : round.results.filter(r => r.class === filter);
  const shown = filter === 'overall' ? rows : [...rows].sort((a, b) => (a.classPosition ?? 999) - (b.classPosition ?? 999));
  return (
    <Panel title={tx('{0} · {1} classification', { 0: round.name, 1: filter === 'overall' ? 'overall' : filter })} bodyClass="p-0"
      actions={(['overall', ...WEC_CLASSES] as ClassFilter[]).map(c => (
        <button key={c} aria-pressed={filter === c} onClick={() => setQuery({ class: c === 'overall' ? null : c })}
          className={`num border px-2 py-0.5 text-[11px] ${filter === c ? 'border-lime/70 text-lime' : 'border-line text-muted hover:text-text'}`}>{c === 'overall' ? tx('OVERALL') : c.toUpperCase()}</button>
      ))}>
      <DataTable<WecResult>
        caption={tx('Race classification')}
        rows={shown}
        rowKey={r => `${r.number}-${r.class}`}
        columns={[
          ...(filter === 'overall'
            ? [{ key: 'pos', label: tx('Overall'), render: (r: WecResult) => r.position ?? r.status ?? 'NC', mono: true }, { key: 'cp', label: tx('Class pos'), render: (r: WecResult) => r.classPosition ?? '—', mono: true }]
            : [{ key: 'cp', label: tx('Class pos'), render: (r: WecResult) => r.classPosition ?? r.status ?? 'NC', mono: true }, { key: 'pos', label: tx('Overall'), render: (r: WecResult) => r.position ?? '—', mono: true }]),
          { key: 'c', label: tx('Class'), render: r => <span className={r.class === 'Hypercar' ? 'text-cyan' : r.class === 'LMGT3' ? 'text-orange' : 'text-muted'}>{tn(r.class)}</span> },
          { key: 'n', label: tx('No.'), render: r => r.number, mono: true },
          { key: 't', label: tx('Team'), render: r => r.team },
          { key: 'car', label: tx('Car'), render: r => <span className="text-muted">{tn(r.car)}</span> },
          { key: 'd', label: tx('Drivers'), render: r => <span className="whitespace-normal">{r.drivers.join(', ')}</span>, className: 'min-w-[220px]' },
          { key: 'l', label: tx('Laps'), render: r => r.laps ?? '—', mono: true, align: 'right' },
          { key: 'time', label: tx('Time / gap / reason'), render: r => r.time ?? '—', mono: true },
        ]}
      />
      <div className="space-y-1 px-3 py-2 text-[11px] text-muted">
        <p><Tag kind="measured" /> {tx('classification as published. Gaps are to the overall winner, as published; class positions are derived from the overall order')} <Tag kind="derived" />.</p>
        {others.length > 0 && <p>{others.join(', ')} {tx('cars appear in the overall classification but are not a')} {tn(season.season)} {tx('WEC championship class; they are excluded from the class filters.')}</p>}
      </div>
    </Panel>
  );
}

function Standings({ season }: { season: WecSeason }) {
  const { query } = useRoute();
  const tables = Object.keys(season.standings);
  const table = tables.includes(query.get('table') ?? '') ? query.get('table')! : tables[0];
  if (!table) return <Panel title={tx('Standings')}><Unavailable>{tx('No standings in the dataset for')} {tn(season.season)}.</Unavailable></Panel>;
  const rows = season.standings[table];
  return (
    <Panel title={tx('Championship standings')} bodyClass="p-0"
      actions={<Select label={tx('Championship')} value={table} className="w-80" options={tables.map(t => ({ value: t, label: t }))} onChange={v => setQuery({ table: v })} />}>
      <DataTable
        caption={table}
        rows={rows}
        rowKey={r => `${r.position}-${r.name}-${r.detail ?? ''}`}
        columns={[
          { key: 'p', label: tx('Pos'), render: r => r.position ?? '—', mono: true },
          { key: 'n', label: /manufacturer/i.test(table) ? 'Manufacturer' : /teams/i.test(table) ? 'Team' : 'Driver', render: r => r.name },
          { key: 'nat', label: tx('Nationality'), render: r => r.nationality ?? '—' },
          ...(rows.some(r => r.detail) ? [{ key: 'd', label: /teams/i.test(table) ? 'Car' : 'Team', render: (r: (typeof rows)[number]) => r.detail ?? '—' }] : []),
          { key: 'pts', label: tx('Points'), render: r => r.points ?? '—', mono: true, align: 'right' },
        ]}
      />
      <p className="px-3 py-2 text-[11px] text-muted"><Tag kind="measured" /> {tx('standings as of the dataset snapshot; class championships are listed separately and never combined.')}</p>
    </Panel>
  );
}

const MAKES = ['Aston Martin', 'Mercedes-AMG', 'Isotta Fraschini', 'Alpine', 'BMW', 'Cadillac', 'Chevrolet', 'Corvette', 'Ferrari', 'Ford', 'Genesis', 'Lamborghini', 'Lexus', 'McLaren', 'Peugeot', 'Porsche', 'Toyota'];
const manufacturer = (car: string) => MAKES.find(m => car.startsWith(m)) ?? car.split(' ')[0];

function Entries({ season }: { season: WecSeason }) {
  const { query } = useRoute();
  const cls = (query.get('class') as ClassFilter) || 'overall';
  const teamTable = (c: string) => Object.entries(season.standings).filter(([k]) => /teams/i.test(k) && (c === 'Hypercar' ? /hypercar/i.test(k) : /lmgt3/i.test(k))).flatMap(([, v]) => v);
  const makerTable = Object.entries(season.standings).find(([k]) => /manufacturers/i.test(k))?.[1] ?? [];
  const driverTable = (c: string) => Object.entries(season.standings).filter(([k]) => /drivers/i.test(k) && (c === 'Hypercar' ? /hypercar/i.test(k) : /lmgt3/i.test(k))).flatMap(([, v]) => v);
  const rows = season.entries.filter(e => cls === 'overall' || e.class === cls);
  return (
    <Panel title={tx('Cars and teams · {0}', { 0: season.season })} bodyClass="p-0"
      actions={(['overall', ...WEC_CLASSES] as ClassFilter[]).map(c => (
        <button key={c} aria-pressed={cls === c} onClick={() => setQuery({ class: c === 'overall' ? null : c })}
          className={`num border px-2 py-0.5 text-[11px] ${cls === c ? 'border-lime/70 text-lime' : 'border-line text-muted hover:text-text'}`}>{c === 'overall' ? tx('ALL') : c.toUpperCase()}</button>
      ))}>
      <DataTable<WecEntry>
        caption={tx('Entries')}
        rows={rows}
        rowKey={e => `${e.class}-${e.number}`}
        initialSort={{ key: 'n', dir: 1 }}
        columns={[
          { key: 'n', label: tx('No.'), render: e => e.number, sort: e => +e.number, mono: true },
          { key: 'c', label: tx('Class'), render: e => <span className={e.class === 'Hypercar' ? 'text-cyan' : 'text-orange'}>{tn(e.class)}</span>, sort: e => e.class },
          { key: 'm', label: tx('Manufacturer'), render: e => manufacturer(e.car), sort: e => manufacturer(e.car) },
          { key: 'car', label: tx('Car'), render: e => <span className="text-muted">{tn(e.car)}</span> },
          { key: 't', label: tx('Team'), render: e => e.team, sort: e => e.team },
          {
            key: 'd', label: tx('Drivers (points)'), className: 'min-w-[260px]',
            render: e => (
              <ul className="whitespace-normal">
                {e.drivers.map(d => {
                  const pts = driverTable(e.class).find(s => s.name === d.name)?.points;
                  return <li key={d.name}>{tn(d.name)} <span className="text-muted">· {d.nationality ?? '—'}{pts != null ? tx(' · {0} pts', { 0: pts }) : ''}</span></li>;
                })}
              </ul>
            ),
          },
          { key: 'tp', label: tx('Car/team pts'), render: e => teamTable(e.class).find(s => s.detail?.replace(/\D/g, '') === e.number)?.points ?? '—', mono: true, align: 'right' },
          { key: 'mp', label: tx('Manufacturer pts'), render: e => (e.class === 'Hypercar' ? makerTable.find(s => s.name === manufacturer(e.car))?.points ?? '—' : 'n/a'), mono: true, align: 'right' },
        ]}
      />
      <p className="px-3 py-2 text-[11px] text-muted">
        <Tag kind="measured" /> {tx('entry list and points from the season standings · manufacturer derived from the car name')} <Tag kind="derived" />{tx('. Stint history, driving time and driver changes need timing data:')} <a className="text-cyan underline" href={href('/wec/timing')}>{tx('import official timing')}</a>.
      </p>
    </Panel>
  );
}

function Attribution({ season, generatedAt }: { season: WecSeason; generatedAt: string }) {
  return (
    <details className="border border-line bg-panel px-3 py-2 text-[11px] text-muted">
      <summary className="cursor-pointer">{tx('Source: Wikipedia, CC BY-SA 4.0 · snapshot')} {date(generatedAt, true)} · {tn(season.sources.length)} {tx('articles')}</summary>
      <ul className="mt-2 space-y-0.5">
        {season.sources.map(s => (
          <li key={s.url}><a className="inline-flex items-center gap-1 hover:text-text hover:underline" href={`${s.url}?oldid=${s.revision}`} target="_blank" rel="noreferrer">{tn(s.title)} {tx('(revision')} {tn(s.revision)}) <ExternalLink size={10} /></a></li>
        ))}
      </ul>
    </details>
  );
}
