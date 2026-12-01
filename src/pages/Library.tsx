// Library: race archive, circuits, drivers and teams. F1 and WEC records are kept in separate views.
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ExternalLink } from 'lucide-react';
import { setQuery, useRoute } from '../app/router.ts';
import { usePalette } from '../app/theme.ts';
import { ConstructorDatabase, DriverDatabase } from '../components/f1/Databases.tsx';
import { ChampionshipSwitch, useParams } from '../components/ToolKit.tsx';
import { Async, DataTable, PageHeader, Panel, Select, SourceNote, Tag, Unavailable } from '../components/ui.tsx';
import { ChartFigure } from '../components/ChartFigure.tsx';
import { currentYear } from '../data/f1/f1.ts';
import { driverName, jolpica, parseTime, type JRace } from '../data/f1/jolpica.ts';
import { wec, type WecEntry, type WecSeason } from '../data/wec/dataset.ts';
import { date, lapTime } from '../lib/format.ts';
import { useAsync } from '../lib/useAsync.ts';
import { ResultTable } from './f1/F1Dashboard.tsx';
import { Classification } from './wec/WecDashboard.tsx';
import { t as tx, tn } from '../i18n/index.ts';

function Filter({ label, k, placeholder }: { label: string; k: string; placeholder?: string }) {
  const { query } = useRoute();
  return (
    <label className="flex flex-col gap-1"><span className="label">{tn(label)}</span>
      <input type="search" value={query.get(k) ?? ''} placeholder={placeholder} onChange={e => setQuery({ [k]: e.target.value || null })} className="h-8 w-44 border border-line bg-panel-2 px-2" />
    </label>
  );
}
const has = (hay: string, needle: string | null) => !needle || hay.toLowerCase().includes(needle.toLowerCase());

function Header({ title, subtitle, children }: { title: string; subtitle: string; children?: React.ReactNode }) {
  return (
    <PageHeader title={title} subtitle={subtitle}>
      <div className="w-56"><ChampionshipSwitch /></div>
      {children}
    </PageHeader>
  );
}

function F1SeasonSelect() {
  const p = useParams();
  const seasons = useAsync(() => jolpica.seasons(), []);
  return <Select label={tx('Season')} value={p.season} className="w-28" options={(seasons.data ?? [p.season]).slice().reverse().map(s => ({ value: s, label: String(s) }))} onChange={v => setQuery({ season: v, round: null, drv: null })} />;
}

function WecSeasonSelect({ seasons, value }: { seasons: number[]; value: number }) {
  return <Select label={tx('Season')} value={value} className="w-28" options={[...seasons].reverse().map(s => ({ value: s, label: String(s) }))} onChange={v => setQuery({ season: v, round: null })} />;
}

/** Loads the WEC index and the selected (or latest) season. */
function WecSeasonGate({ children }: { children: (s: WecSeason, seasons: number[]) => React.ReactNode }) {
  const { query } = useRoute();
  const index = useAsync(() => wec.index(), []);
  const seasons = index.data?.seasons.map(s => s.season) ?? [];
  const year = seasons.includes(Number(query.get('season'))) ? Number(query.get('season')) : seasons.at(-1) ?? null;
  const data = useAsync(() => (year ? wec.season(year) : Promise.resolve(null)), [year]);
  if (index.loading || data.loading) return <Async state={{ loading: true }}>{() => null}</Async>;
  if (index.error || !data.data) return <Unavailable>{tx('WEC dataset unavailable')}{index.error ? ` (${index.error.message})` : ''}.</Unavailable>;
  return <>{children(data.data, seasons)}</>;
}

/* ---------- Archive ---------- */

export function Archive() {
  const p = useParams();
  return p.c === 'wec' ? <WecArchive /> : <F1Archive />;
}

async function f1Season(season: number) {
  const [races, winners, poles] = await Promise.all([jolpica.schedule(season), jolpica.finishers(season, 1), jolpica.poles(season)]);
  return races.map(r => ({ race: r, winner: winners.find(w => w.round === r.round)?.Results?.[0] ?? null, pole: poles.find(q => q.round === r.round)?.QualifyingResults?.[0] ?? null }));
}

function F1Archive() {
  const p = useParams();
  const { query } = useRoute();
  const season = Number(query.get('season')) || currentYear() - 1;
  const data = useAsync(() => f1Season(season), [season]);
  const round = Number(query.get('round')) || null;
  return (
    <div className="space-y-3">
      <Header title={tx('Race Archive')} subtitle={tx('Formula 1 seasons, Grand Prix records, results and historical lap times')}>
        <F1SeasonSelect /><Filter label={tx('Event')} k="ev" placeholder={tx('Grand Prix')} /><Filter label={tx('Driver')} k="drvq" placeholder={tx('Name')} /><Filter label={tx('Team')} k="team" /><Filter label={tx('Circuit')} k="circ" />
      </Header>
      <Panel title={tx('F1 {0} · Grand Prix records', { 0: season })} bodyClass="p-0">
        <Async state={data} label={tx('Loading season…')}>
          {rows => (
            <DataTable
              caption={tx('Season races')}
              rows={rows.filter(r => has(r.race.raceName, query.get('ev')) && has(r.race.Circuit.circuitName + r.race.Circuit.Location.locality, query.get('circ')) &&
                has(r.winner ? driverName(r.winner.Driver) : '', query.get('drvq')) && has(r.winner?.Constructor.name ?? '', query.get('team')))}
              rowKey={r => r.race.round}
              onRowClick={r => setQuery({ round: r.race.round, drv: null })}
              selected={r => +r.race.round === round}
              empty={tx('No races match the filters.')}
              columns={[
                { key: 'r', label: tx('Rnd'), render: r => r.race.round, mono: true, sort: r => +r.race.round },
                { key: 'n', label: tx('Grand Prix'), render: r => r.race.raceName, sort: r => r.race.raceName },
                { key: 'c', label: tx('Circuit'), render: r => <span className="text-muted">{tn(r.race.Circuit.circuitName)}</span> },
                { key: 'd', label: tx('Date'), render: r => date(r.race.date), mono: true },
                { key: 'w', label: tx('Winner'), render: r => (r.winner ? driverName(r.winner.Driver) : '—'), sort: r => (r.winner ? r.winner.Driver.familyName : null) },
                { key: 't', label: tx('Team'), render: r => r.winner?.Constructor.name ?? '—' },
                { key: 'p', label: tx('Pole'), render: r => (r.pole ? driverName(r.pole.Driver) : '—') },
              ]}
            />
          )}
        </Async>
        <div className="px-3 pb-2"><SourceNote source="jolpica" detail={tx('click a race for its full result')} /></div>
      </Panel>
      {round && data.data && <F1RaceRecord race={data.data.find(r => +r.race.round === round)!.race} driverFilter={p.get('drvq')} />}
    </div>
  );
}

function F1RaceRecord({ race, driverFilter }: { race: JRace; driverFilter: string | null }) {
  const C = usePalette();
  const { query } = useRoute();
  const season = +race.season, round = +race.round;
  const result = useAsync(() => jolpica.results(season, round), [season, round]);
  const drv = query.get('drv') ?? result.data?.Results?.[0]?.Driver.driverId ?? null;
  const laps = useAsync(() => (drv && season >= 1996 ? jolpica.laps(season, round, drv) : Promise.resolve([])), [season, round, drv]);
  const results = (result.data?.Results ?? []).filter(r => has(driverName(r.Driver), driverFilter));
  return (
    <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
      <Panel title={tx('{0} {1} · result', { 0: race.raceName, 1: season })} bodyClass="p-0">
        <Async state={result} label={tx('Loading result…')}>{() => <ResultTable results={results} empty={tx('No published result.')} />}</Async>
      </Panel>
      <Panel title={tx('Historical lap times')} actions={<Tag kind="measured" />}>
        {season < 1996 ? <Unavailable>{tx('Lap-by-lap times are available from 1996.')}</Unavailable> : (
          <>
            <Select label={tx('Driver')} value={drv} options={(result.data?.Results ?? []).map(r => ({ value: r.Driver.driverId, label: driverName(r.Driver) }))} onChange={v => setQuery({ drv: v })} />
            <Async state={laps} label={tx('Loading laps…')}>
              {ls => {
                const pts = ls.map(l => ({ lap: +l.number, time: parseTime(l.Timings[0]?.time), pos: +(l.Timings[0]?.position ?? 0) })).filter(x => x.time !== null);
                if (!pts.length) return <Unavailable>{tx('No lap times for this driver.')}</Unavailable>;
                const sorted = pts.map(x => x.time!).sort((a, b) => a - b);
                const cap = sorted[Math.floor(sorted.length / 2)] + 8;
                return (
                  <ChartFigure title={tx('Lap times by lap')} rows={pts}
                    columns={[{ key: 'lap', label: 'Lap' }, { key: 'time', label: 'Lap time', unit: 'min:s', kind: 'measured', format: lapTime }, { key: 'pos', label: 'Position', kind: 'measured' }]}>
                  <ResponsiveContainer width="100%" height={240}>
                    <LineChart title={tx('Lap times by lap')} data={pts} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                      <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
                      <XAxis dataKey="lap" tick={{ fill: C.muted }} stroke={C.grid} />
                      <YAxis domain={[sorted[0] - 0.5, cap]} allowDataOverflow tick={{ fill: C.muted }} stroke={C.grid} width={56} tickFormatter={v => lapTime(v)} />
                      <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={(v, n) => (n === 'time' ? lapTime(Number(v)) : v)} labelFormatter={v => `Lap ${v}`} />
                      <Line dataKey="time" stroke={C.cyan} dot={false} isAnimationActive={false} strokeWidth={1.4} />
                    </LineChart>
                  </ResponsiveContainer>
                  </ChartFigure>
                );
              }}
            </Async>
            <p className="text-[11px] text-muted">{tx('Y axis clipped at median + 8 s so pit and Safety Car laps don’t flatten the trace.')}</p>
          </>
        )}
      </Panel>
    </div>
  );
}

function WecArchive() {
  const { query } = useRoute();
  return (
    <div className="space-y-3">
      <WecSeasonGate>
        {(s, seasons) => {
          const rounds = s.rounds.filter(r => has(r.name, query.get('ev')) && has(r.circuit, query.get('circ')) &&
            (!query.get('drvq') || r.results?.some(x => x.drivers.some(d => has(d, query.get('drvq'))))) &&
            (!query.get('team') || r.results?.some(x => has(x.team, query.get('team')))));
          const round = s.rounds.find(r => r.round === Number(query.get('round')));
          const winner = (cls: string | null, r: (typeof s.rounds)[number]) => {
            const w = r.results?.find(x => (cls ? x.class === cls && x.classPosition === 1 : x.position === 1));
            return w ? `#${w.number} ${w.team}` : '—';
          };
          return (
            <>
              <Header title={tx('Race Archive')} subtitle={tx('FIA WEC seasons, rounds, overall and class classifications')}>
                <WecSeasonSelect seasons={seasons} value={s.season} /><Filter label={tx('Event')} k="ev" /><Filter label={tx('Driver')} k="drvq" /><Filter label={tx('Team')} k="team" /><Filter label={tx('Circuit')} k="circ" />
              </Header>
              <Panel title={tx('WEC {0} · rounds', { 0: s.season })} bodyClass="p-0">
                <DataTable caption={tx('WEC rounds')} rows={rounds} rowKey={r => r.round} onRowClick={r => setQuery({ round: r.round })} selected={r => r.round === round?.round} empty={tx('No rounds match the filters.')}
                  columns={[
                    { key: 'r', label: tx('Rnd'), render: r => r.round, mono: true },
                    { key: 'n', label: tx('Event'), render: r => r.name },
                    { key: 'c', label: tx('Circuit'), render: r => <span className="text-muted">{tn(r.circuit)}</span> },
                    { key: 'd', label: tx('Date'), render: r => date(r.date), mono: true },
                    { key: 'o', label: tx('Overall winner'), render: r => winner(null, r) },
                    { key: 'h', label: tx('Hypercar winner'), render: r => winner('Hypercar', r) },
                    { key: 'g', label: tx('LMGT3 winner'), render: r => winner('LMGT3', r) },
                  ]} />
              </Panel>
              {round && <Classification round={round} season={s} />}
              <p className="text-[11px] text-muted">{tx('Stint information is not part of the published classifications; import official timing in')} <a className="text-cyan underline" href="#/wec/timing">{tx('WEC timing analysis')}</a>{tx('. Source: Wikipedia, CC BY-SA 4.0.')}</p>
            </>
          );
        }}
      </WecSeasonGate>
    </div>
  );
}

/* ---------- Circuits ---------- */

export function Circuits() {
  const p = useParams();
  const { query } = useRoute();
  if (p.c === 'wec') return (
    <div className="space-y-3">
      <WecSeasonGate>
        {(s, seasons) => (
          <>
            <Header title={tx('Circuits')} subtitle={tx('WEC calendar venues')}><WecSeasonSelect seasons={seasons} value={s.season} /><Filter label={tx('Search')} k="circ" /></Header>
            <Panel title={tx('WEC {0} venues', { 0: s.season })} bodyClass="p-0">
              <DataTable caption={tx('WEC circuits')} rows={s.rounds.filter(r => has(`${r.circuit} ${r.country}`, query.get('circ')))} rowKey={r => r.round}
                columns={[
                  { key: 'c', label: tx('Circuit'), render: r => r.circuit },
                  { key: 'n', label: tx('Country'), render: r => r.country ?? '—' },
                  { key: 'e', label: tx('Event'), render: r => r.name },
                  { key: 'd', label: tx('Date'), render: r => date(r.date), mono: true },
                ]} />
              <p className="px-3 py-2 text-[11px] text-muted">{tx('Source: Wikipedia, CC BY-SA 4.0. No circuit coordinates are published for WEC, so no maps are drawn.')}</p>
            </Panel>
          </>
        )}
      </WecSeasonGate>
    </div>
  );
  const season = p.season;
  return <F1Circuits season={season} filter={query.get('circ')} />;
}

function F1Circuits({ season, filter }: { season: number; filter: string | null }) {
  const circuits = useAsync(() => jolpica.circuits(season), [season]);
  return (
    <div className="space-y-3">
      <Header title={tx('Circuits')} subtitle={tx('Formula 1 circuits by season')}><F1SeasonSelect /><Filter label={tx('Search')} k="circ" /></Header>
      <Panel title={tx('F1 {0} circuits', { 0: season })} bodyClass="p-0">
        <Async state={circuits} label={tx('Loading circuits…')}>
          {list => (
            <DataTable caption={tx('F1 circuits')} rows={list.filter(c => has(`${c.circuitName} ${c.Location.locality} ${c.Location.country}`, filter))} rowKey={c => c.circuitId}
              columns={[
                { key: 'n', label: tx('Circuit'), render: c => c.circuitName, sort: c => c.circuitName },
                { key: 'l', label: tx('Locality'), render: c => c.Location.locality },
                { key: 'c', label: tx('Country'), render: c => c.Location.country, sort: c => c.Location.country },
                { key: 'g', label: tx('Coordinates'), render: c => `${(+c.Location.lat).toFixed(3)}, ${(+c.Location.long).toFixed(3)}`, mono: true },
                { key: 'u', label: tx('Reference'), render: c => (c.url ? <a className="inline-flex items-center gap-1 text-cyan hover:underline" href={c.url} target="_blank" rel="noreferrer">{tx('Wikipedia')} <ExternalLink size={10} /></a> : '—') },
              ]} />
          )}
        </Async>
        <div className="px-3 pb-2"><SourceNote source="jolpica" detail={tx('layouts and corners: Track Analysis (2023 onwards)')} /></div>
      </Panel>
    </div>
  );
}

/* ---------- Drivers and teams ---------- */

export function Drivers() {
  const p = useParams();
  const { query } = useRoute();
  if (p.c === 'wec') return (
    <div className="space-y-3">
      <WecSeasonGate>
        {(s, seasons) => {
          const pts = (name: string, cls: string) => Object.entries(s.standings).filter(([k]) => /drivers/i.test(k) && k.toLowerCase().includes(cls.toLowerCase().slice(0, 5))).flatMap(([, v]) => v).find(x => x.name === name)?.points ?? null;
          const rows = s.entries.flatMap(e => e.drivers.map(d => ({ ...d, e }))).filter(r => has(`${r.name} ${r.nationality} ${r.e.team}`, query.get('q')));
          return (
            <>
              <Header title={tx('Drivers')} subtitle={tx('WEC drivers by entry')}><WecSeasonSelect seasons={seasons} value={s.season} /><Filter label={tx('Search')} k="q" /></Header>
              <Panel title={tx('WEC {0} drivers', { 0: s.season })} bodyClass="p-0">
                <DataTable caption={tx('WEC drivers')} rows={rows} rowKey={r => `${r.e.class}-${r.e.number}-${r.name}`} initialSort={{ key: 'n', dir: 1 }}
                  columns={[
                    { key: 'n', label: tx('Driver'), render: r => r.name, sort: r => r.name },
                    { key: 'nat', label: tx('Nationality'), render: r => r.nationality ?? '—', sort: r => r.nationality ?? null },
                    { key: 'car', label: tx('Car'), render: r => `#${r.e.number}`, mono: true, sort: r => +r.e.number },
                    { key: 'c', label: tx('Class'), render: r => r.e.class, sort: r => r.e.class },
                    { key: 't', label: tx('Team'), render: r => r.e.team, sort: r => r.e.team },
                    { key: 'p', label: tx('Class points'), render: r => pts(r.name, r.e.class) ?? '—', sort: r => pts(r.name, r.e.class), mono: true, align: 'right' },
                  ]} />
                <p className="px-3 py-2 text-[11px] text-muted">{tx('Points come from the driver standings of the car’s class; Hypercar and LMGT3 standings are separate championships. Source: Wikipedia, CC BY-SA 4.0.')}</p>
              </Panel>
            </>
          );
        }}
      </WecSeasonGate>
    </div>
  );
  return (
    <div className="space-y-3">
      <Header title={tx('Drivers')} subtitle={tx('Formula 1 driver database')}><F1SeasonSelect /><Filter label={tx('Search')} k="q" /></Header>
      <Panel title={tx('F1 {0} drivers', { 0: p.season })}><DriverDatabase season={p.season} filter={query.get('q') ?? ''} /></Panel>
    </div>
  );
}

export function Teams() {
  const p = useParams();
  const { query } = useRoute();
  if (p.c === 'wec') return (
    <div className="space-y-3">
      <WecSeasonGate>
        {(s, seasons) => {
          const teams = new Map<string, WecEntry[]>();
          for (const e of s.entries) teams.set(`${e.team}|${e.class}`, [...(teams.get(`${e.team}|${e.class}`) ?? []), e]);
          const rows = [...teams.entries()].map(([k, es]) => ({ k, team: es[0].team, cls: es[0].class, cars: es })).filter(r => has(r.team, query.get('q')));
          return (
            <>
              <Header title={tx('Teams')} subtitle={tx('WEC teams by class')}><WecSeasonSelect seasons={seasons} value={s.season} /><Filter label={tx('Search')} k="q" /></Header>
              <Panel title={tx('WEC {0} teams', { 0: s.season })} bodyClass="p-0">
                <DataTable caption={tx('WEC teams')} rows={rows} rowKey={r => r.k} initialSort={{ key: 't', dir: 1 }}
                  columns={[
                    { key: 't', label: tx('Team'), render: r => r.team, sort: r => r.team },
                    { key: 'c', label: tx('Class'), render: r => r.cls, sort: r => r.cls },
                    { key: 'n', label: tx('Cars'), render: r => r.cars.map(c => `#${c.number}`).join(', '), mono: true },
                    { key: 'm', label: tx('Car model'), render: r => [...new Set(r.cars.map(c => c.car))].join(', ') },
                    { key: 'd', label: tx('Drivers'), render: r => r.cars.reduce((a, c) => a + c.drivers.length, 0), mono: true, align: 'right' },
                  ]} />
                <p className="px-3 py-2 text-[11px] text-muted">{tx('Team and car points are listed per class in the WEC dashboard’s Standings. Source: Wikipedia, CC BY-SA 4.0.')}</p>
              </Panel>
            </>
          );
        }}
      </WecSeasonGate>
    </div>
  );
  return (
    <div className="space-y-3">
      <Header title={tx('Teams')} subtitle={tx('Formula 1 constructor database')}><F1SeasonSelect /><Filter label={tx('Search')} k="q" /></Header>
      <Panel title={tx('F1 {0} constructors', { 0: p.season })}><ConstructorDatabase season={p.season} filter={query.get('q') ?? ''} /></Panel>
    </div>
  );
}
