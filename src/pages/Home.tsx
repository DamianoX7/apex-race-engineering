import { useSyncExternalStore } from 'react';
import { ArrowRight } from 'lucide-react';
import { NAV } from '../app/nav.ts';
import { href } from '../app/router.ts';
import { DataStatus } from '../app/Shell.tsx';
import { Async, DataTable, Panel, ProviderFailure, Stat, Tag, Unavailable } from '../components/ui.tsx';
import { finished, openf1, type Driver, type Lap, type Session } from '../data/f1/openf1.ts';
import { durationLabel, wec, type WecSeason } from '../data/wec/dataset.ts';
import { getStatus, SOURCE_IDS, SOURCES, sourceOf, subscribeStatus } from '../lib/fetcher.ts';
import { clock, date, lapTime, ms } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { finite, outliers, steadiestWindow } from '../lib/stats.ts';
import { useAsync } from '../lib/useAsync.ts';
import { speedUnit, speedVal } from '../lib/units.ts';
import { t as tx, tn } from '../i18n/index.ts';
import { MODELS, VALIDATION, type ValidationStatus } from '../analysis/models.ts';
import { StatusBadge } from '../components/Engineering.tsx';
import { useDatasets } from '../data/datasets.ts';
import { useReports } from '../data/reports.ts';

/** Finished F1 sessions of the current season, or the previous one before the season starts. */
async function latestF1() {
  if (SITE) return { sessions: [], meetings: [] };
  const year = new Date().getFullYear();
  let sessions = (await openf1.sessions({ year })).filter(finished);
  if (!sessions.length) sessions = (await openf1.sessions({ year: year - 1 })).filter(finished);
  sessions.sort((a, b) => ms(a.date_start) - ms(b.date_start));
  const meetings = sessions.length ? await openf1.meetings(sessions[0].year) : [];
  return { sessions, meetings };
}

async function latestWec(): Promise<WecSeason | null> {
  const index = await wec.index();
  const last = index.seasons.at(-1);
  return last ? wec.season(last.season) : null;
}

const lastRoundWithResults = (s: WecSeason) => [...s.rounds].reverse().find(r => r.results?.length);

function ChampionshipPanels() {
  const f1 = useAsync(latestF1, []);
  const w = useAsync(latestWec, []);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {!SITE && <Panel title={tx('Formula 1')} actions={<a className="flex items-center gap-1 text-[12px] text-cyan hover:underline" href={href('/f1')}>{tx('F1 dashboard')} <ArrowRight size={13} /></a>}>
        <Async state={f1} label={tx('Loading F1 sessions…')}>
          {({ sessions, meetings }) => {
            const last = sessions.at(-1);
            if (!last) return <Unavailable>{tx('No finished F1 sessions found.')}</Unavailable>;
            const meeting = meetings.find(m => m.meeting_key === last.meeting_key);
            return (
              <div className="grid grid-cols-2 gap-2">
                <Stat label={tx('Season')} value={last.year} />
                <Stat label={tx('Latest event')} value={meeting?.meeting_name ?? last.location} hint={last.circuit_short_name} />
                <Stat label={tx('Latest session')} value={last.session_name} hint={date(last.date_start, true)} />
                <Stat label={tx('Timing data')} value="Historical" hint={tx('OpenF1 free tier · no live feed')} />
              </div>
            );
          }}
        </Async>
      </Panel>}
      <Panel title={tx('FIA World Endurance Championship')} actions={<a className="flex items-center gap-1 text-[12px] text-cyan hover:underline" href={href('/wec')}>{tx('WEC dashboard')} <ArrowRight size={13} /></a>}>
        <Async state={w} label={tx('Loading WEC dataset…')}>
          {season => {
            const round = season && lastRoundWithResults(season);
            if (!season || !round) return <Unavailable>{tx('No WEC results in the dataset.')}</Unavailable>;
            return (
              <div className="grid grid-cols-2 gap-2">
                <Stat label={tx('Season')} value={season.season} />
                <Stat label={tx('Latest event')} value={round.name} hint={round.circuit} />
                <Stat label={tx('Latest session')} value="Race classification" hint={`${date(round.date)} · ${durationLabel(round.duration)}`} />
                <Stat label={tx('Timing data')} value="Classification only" hint={tx('Lap timing via imported CSV')} />
              </div>
            );
          }}
        </Async>
      </Panel>
      {SITE && (
        <Panel title={tx('Formula 1')} actions={<a className="flex items-center gap-1 text-[12px] text-cyan hover:underline" href={href('/f1')}>{tx('Why')} <ArrowRight size={13} /></a>}>
          <p className="text-[13px]">{tx('This website loads no F1 data.')} {tx('The F1 tools run only when you run APEX on your own computer, for private, non-commercial learning.')}</p>
        </Panel>
      )}
    </div>
  );
}

type Row = { key: string; championship: string; event: string; circuit: string; session: string; date: string | null; availability: string; link: string };

function RecentSessions() {
  const f1 = useAsync(latestF1, []);
  const w = useAsync(() => latestWec().catch(() => null), []);
  if (f1.loading || w.loading) return <Async state={{ loading: true }}>{() => null}</Async>;
  const rows: Row[] = [];
  for (const s of (f1.data?.sessions ?? []).slice(-6).reverse()) {
    const m = f1.data?.meetings.find(m => m.meeting_key === s.meeting_key);
    rows.push({ key: `f1-${s.session_key}`, championship: 'F1', event: m?.meeting_name ?? s.location, circuit: s.circuit_short_name, session: s.session_name, date: s.date_start, availability: 'Timing · telemetry', link: href(`/f1/session/${s.session_key}`) });
  }
  const season = w.data;
  for (const r of [...(season?.rounds ?? [])].filter(r => r.results?.length).slice(-3).reverse()) {
    rows.push({ key: `wec-${season!.season}-${r.round}`, championship: 'WEC', event: r.name, circuit: r.circuit, session: 'Race', date: r.date, availability: 'Classification (Wikipedia)', link: href('/wec', { season: season!.season, round: r.round }) });
  }
  return (
    <>
      {f1.error && (sourceOf(f1.error) === 'openf1' ? <div className="px-3 pt-2"><ProviderFailure error={f1.error} retry={f1.retry} compact /></div>
        : <p className="px-3 pt-2 text-[12px] text-red">{tx('F1 sessions unavailable:')} {tn(f1.error.message)}</p>)}
      <DataTable<Row>
        caption={tx('Recent sessions')}
        rows={rows}
        rowKey={r => r.key}
        columns={[
          { key: 'c', label: tx('Champ.'), render: r => <span className="num text-[11px]">{tn(r.championship)}</span>, sort: r => r.championship },
          { key: 'e', label: tx('Event'), render: r => <a className="hover:text-cyan hover:underline" href={r.link}>{tn(r.event)}</a>, sort: r => r.event },
          { key: 'ci', label: tx('Circuit'), render: r => r.circuit },
          { key: 's', label: tx('Session'), render: r => r.session },
          { key: 'd', label: tx('Date'), render: r => date(r.date), sort: r => (r.date ? ms(r.date) : null), mono: true },
          { key: 'a', label: tx('Data'), render: r => <span className="text-muted">{tn(r.availability)}</span> },
        ]}
      />
    </>
  );
}

async function highlights() {
  const { sessions } = await latestF1();
  const race = [...sessions].reverse().find(s => s.session_name === 'Race');
  if (!race) return null;
  const [laps, drivers] = await Promise.all([openf1.laps(race.session_key), openf1.drivers(race.session_key)]);
  return { race, laps, drivers };
}

function Highlights() {
  const h = useAsync(highlights, []);
  return (
    <Async state={h} label={tx('Computing highlights from the latest race…')}>
      {data => (data ? <HighlightTiles {...data} /> : <Unavailable>{tx('No finished F1 race this season yet.')}</Unavailable>)}
    </Async>
  );
}

const SECTORS = ['duration_sector_1', 'duration_sector_2', 'duration_sector_3'] as const;

function HighlightTiles({ race, laps, drivers }: { race: Session; laps: Lap[]; drivers: Driver[] }) {
  const acr = (n: number) => drivers.find(d => d.driver_number === n)?.name_acronym ?? `#${n}`;
  const timed = laps.filter(l => l.lap_duration);
  const fastest = timed.reduce<Lap | null>((b, l) => (!b || l.lap_duration! < b.lap_duration! ? l : b), null);
  const sectorBest = SECTORS.map(key => laps.filter(l => l[key]).reduce<Lap | null>((b, l) => (!b || l[key]! < b[key]! ? l : b), null));
  const fastestTrap = laps.filter(l => l.st_speed).reduce<Lap | null>((b, l) => (!b || l.st_speed! > b.st_speed! ? l : b), null);
  // Steadiest five-lap run of green-flag-looking laps: no lap 1, no out-laps, no outliers.
  let steady: { driver: number; from: number; sd: number } | null = null;
  for (const d of drivers) {
    const own = laps.filter(l => l.driver_number === d.driver_number && l.lap_duration && l.lap_number > 1 && !l.is_pit_out_lap).sort((a, b) => a.lap_number - b.lap_number);
    const times = finite(own.map(l => l.lap_duration));
    const flags = outliers(times);
    const clean = own.filter((_, i) => !flags[i]);
    // Only consecutive lap numbers count as a sequence.
    for (let i = 0; i + 5 <= clean.length; i++) {
      if (clean[i + 4].lap_number - clean[i].lap_number !== 4) continue;
      const w = steadiestWindow(clean.slice(i, i + 5).map(l => l.lap_duration!), 5);
      if (w && (!steady || w.sd < steady.sd)) steady = { driver: d.driver_number, from: clean[i].lap_number, sd: w.sd };
    }
  }
  return (
    <>
      <p className="mb-2 text-[12px] text-muted">{tx('From')} {tn(race.location)} {tn(race.year)} · {tn(race.session_name)} ({date(race.date_start)})</p>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label={tx('Fastest lap')} value={lapTime(fastest?.lap_duration)} tone="lime" hint={fastest ? tx('{0} · lap {1}', { 0: acr(fastest.driver_number), 1: fastest.lap_number }) : undefined} />
        <Stat small label={tx('Best sectors (s)')} value={sectorBest.map((l, i) => l?.[SECTORS[i]]?.toFixed(3) ?? '—').join(' / ')}
          hint={sectorBest.map(l => (l ? acr(l.driver_number) : '—')).join(' / ')} />
        <Stat label={tx('Highest speed (trap)')} value={speedVal(fastestTrap?.st_speed)?.toFixed(0) ?? '—'} unit={speedUnit()} tone="cyan" hint={fastestTrap ? tx('{0} · lap {1}', { 0: acr(fastestTrap.driver_number), 1: fastestTrap.lap_number }) : undefined} />
        <Stat label={tx('Most consistent 5 laps')} value={steady ? `σ ${steady.sd.toFixed(3)} s` : '—'} hint={steady ? tx('{0} · laps {1}–{2}', { 0: acr(steady.driver), 1: steady.from, 2: steady.from + 4 }) : tx('No clean 5-lap run')} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <Tag kind="measured" /> {tx('lap, sector and speed-trap values from OpenF1')}
        <Tag kind="statistical" /> {tx('consistency: lowest sample SD over 5 consecutive laps, excluding lap 1, out-laps and outliers')}
      </div>
    </>
  );
}

function DataStatusPanel() {
  const status = useSyncExternalStore(subscribeStatus, getStatus);
  const w = useAsync(() => wec.index(), []);
  const warnings = [
    'WEC lap and stint timing is not public; it appears only for official timing CSV files you import.',
    ...(SITE ? [] : [
      'No live timing: the OpenF1 free tier serves a session only after it ends.',
      'MultiViewer circuit metadata can describe an older layout; the layout year is shown wherever it is used.',
    ]),
  ];
  if (w.error) warnings.unshift(`WEC dataset missing: ${w.error.message}`);
  for (const id of SOURCE_IDS) if (status[id].state === 'error') warnings.unshift(`${SOURCES[id].name}: ${status[id].error}`);
  return (
    <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
      <DataTable
        caption={tx('Data sources')}
        rows={SOURCE_IDS}
        rowKey={id => id}
        columns={[
          { key: 'n', label: tx('Source'), render: id => <a className="hover:text-cyan hover:underline" href={SOURCES[id].url} target="_blank" rel="noreferrer">{tn(SOURCES[id].name)}</a> },
          { key: 's', label: tx('State'), render: id => ({ idle: 'Not requested', ok: 'Responding', error: 'Error' })[status[id].state] },
          { key: 'u', label: tx('Last success'), render: id => (id === 'wec' && w.data ? `Snapshot ${date(w.data.generatedAt)}` : clock(status[id].lastOk)), mono: true },
          { key: 'c', label: tx('Coverage'), render: id => <span className="whitespace-normal text-muted">{tn(SOURCES[id].covers)}</span>, className: 'min-w-[240px]' },
        ]}
      />
      <div>
        <div className="label mb-1.5">{tx('Missing data warnings')}</div>
        <ul className="space-y-1.5 text-[12px]">
          {warnings.map(t => <li key={t} className="border-l-2 border-orange/70 pl-2 text-muted">{tn(t)}</li>)}
        </ul>
      </div>
    </div>
  );
}

const STATUS_ORDER: ValidationStatus[] = ['VERIFIED', 'VALIDATED WITH LIMITATIONS', 'VALIDATION FAILED', 'NOT VALIDATED', 'DATA NOT AVAILABLE'];

/** How many models stand where, failures included (APEX 1.0 dashboard). */
function ValidationSummary() {
  const counts = STATUS_ORDER.map(s => [s, MODELS.filter(m => VALIDATION[m.id].status === s).length] as const);
  return (
    <Panel title={tx('Model validation')} actions={<a className="flex items-center gap-1 text-[12px] text-cyan hover:underline" href={href('/validation/models')}>{tx('Evidence')} <ArrowRight size={13} /></a>}>
      <ul className="space-y-1.5 text-[12px]">
        {counts.map(([s, n]) => <li key={s} className="flex items-center justify-between gap-2"><StatusBadge status={s} /><span className="num">{tx('{0} models', { 0: n })}</span></li>)}
      </ul>
      <p className="mt-2 text-[11px] text-muted">{tx('Unit tests never count as validation. Failed models stay visible and are marked as failed.')}</p>
    </Panel>
  );
}

/** What this browser holds: stored datasets and the latest reports. */
function YourData() {
  const { metas, loaded } = useDatasets();
  const reports = [...useReports()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
  return (
    <Panel title={tx('Your data')} actions={<a className="flex items-center gap-1 text-[12px] text-cyan hover:underline" href={href('/reports')}>{tx('Reports')} <ArrowRight size={13} /></a>}>
      <p className="text-[12px]">{loaded ? tx('{0} datasets stored in this browser', { 0: metas.length }) : tx('Reading browser storage…')}</p>
      {reports.length ? (
        <ul className="mt-2 space-y-1 text-[12px]">{reports.map(r => <li key={r.id}><a className="text-cyan hover:underline" href={href(`/reports/${r.id}`)}>{tn(r.title)}</a> <span className="text-muted">· {date(r.createdAt)}</span></li>)}</ul>
      ) : <p className="mt-2 text-[12px] text-muted">{tx('No reports yet. Any analysis can be saved as a report with its data fingerprint, configuration and model versions.')}</p>}
    </Panel>
  );
}

const LIMITS = SITE ? [
  'WEC lap analysis uses timing files you import; the samples are synthetic.',
  'WEC results come from Wikipedia, a secondary source compiled by its editors.',
  'Strategy results are simulated from your inputs and are not calibrated against real races.',
  'This website loads no F1 data.',
] : [
  'WEC lap analysis uses timing files you import; the samples are synthetic.',
  'OpenF1’s free tier is historical only and refuses all requests during live F1 sessions.',
  'Public telemetry is about 3–4 samples per second with an on/off brake: no brake pressure, tyre temperature or fuel.',
  'Cross-car telemetry alignment and braking points from speed failed validation; both are marked where they are shown.',
];

export default function Home() {
  const tools = NAV.find(s => s.section === 'Engineering')!.items;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3 border border-line bg-panel px-4 py-3">
        <div>
          <h1 className="num text-xl font-bold tracking-[0.18em]">{tx('APEX')} <span className="text-lime">{tx('ENGINEERING')}</span></h1>
          <p className="label mt-0.5">{tx('Motorsport Data. Engineering Intelligence.')}</p>
          <p className="mt-2 max-w-3xl text-[13px]">{SITE ? tx('A motorsport engineering analysis platform, here for the FIA WEC: race results, timing analysis and strategy, with transparent models and their validation status.') : tx('A motorsport engineering analysis platform for Formula 1 and the FIA WEC: real race data, transparent models, and the validation evidence behind every result.')}</p>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
            {!SITE && <li>{tx('F1 and WEC are separate environments')}</li>}
            <li>{tx('Real data where it is available; synthetic files are labelled')}</li>
            <li>{tx('Every result shows its source and validation status')}</li>
          </ul>
        </div>
        <DataStatus championship={null} />
      </div>
      <ChampionshipPanels />
      <div className="grid gap-3 lg:grid-cols-3">
        <ValidationSummary />
        <YourData />
        <Panel title={tx('Important limitations')} actions={<a className="flex items-center gap-1 text-[12px] text-cyan hover:underline" href={href('/about')}>{tx('About')} <ArrowRight size={13} /></a>}>
          <ul className="list-disc space-y-1 pl-4 text-[12px]">{LIMITS.map(l => <li key={l}>{tx(l)}</li>)}</ul>
        </Panel>
      </div>
      <Panel title={tx('Engineering tools')} bodyClass="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
        {tools.map(t => (
          <a key={t.path} href={href(t.path)} className="group flex items-start gap-3 bg-panel p-3 hover:bg-panel-2">
            <t.icon size={16} className="mt-0.5 shrink-0 text-cyan" aria-hidden />
            <span>
              <span className="block font-semibold group-hover:text-cyan">{tn(t.label)}</span>
              <span className="block text-[12px] text-muted">{tn(t.hint)}</span>
            </span>
          </a>
        ))}
      </Panel>
      <div className={`grid gap-3 ${SITE ? '' : 'xl:grid-cols-2'}`}>
        <Panel title={tx('Recent sessions')} bodyClass="p-0"><RecentSessions /></Panel>
        {!SITE && <Panel title={tx('Performance highlights')}><Highlights /></Panel>}
      </div>
      <Panel title={tx('Data status')}><DataStatusPanel /></Panel>
      {/* Formula 1's guidelines ask unofficial websites for exactly this text on their home page (docs/DATA-SOURCES.md). */}
      <footer lang="en" className="text-[11px] text-muted">This website is unofficial and is not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX and related marks are trade marks of Formula One Licensing B.V.</footer>
    </div>
  );
}
