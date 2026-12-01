// F1 driver and constructor databases for one season (Jolpica). Grand Prix results only: sprint races don't
// count toward wins, podiums or pole positions, which matches the official statistics.
import { Async, DataTable, SourceNote, Tag } from '../ui.tsx';
import { driverName, jolpica } from '../../data/f1/jolpica.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { t as tx, tn } from '../../i18n/index.ts';

async function seasonStats(season: number) {
  const [drivers, constructors, p1, p2, p3, poles] = await Promise.all([
    jolpica.driverStandings(season), jolpica.constructorStandings(season),
    jolpica.finishers(season, 1), jolpica.finishers(season, 2), jolpica.finishers(season, 3), jolpica.poles(season),
  ]);
  const podiums = new Map<string, number>(), teamPodiums = new Map<string, number>(), poleCount = new Map<string, number>();
  for (const race of [...p1, ...p2, ...p3]) {
    const r = race.Results?.[0];
    if (!r) continue;
    podiums.set(r.Driver.driverId, (podiums.get(r.Driver.driverId) ?? 0) + 1);
    teamPodiums.set(r.Constructor.constructorId, (teamPodiums.get(r.Constructor.constructorId) ?? 0) + 1);
  }
  for (const race of poles) {
    const q = race.QualifyingResults?.[0];
    if (q) poleCount.set(q.Driver.driverId, (poleCount.get(q.Driver.driverId) ?? 0) + 1);
  }
  return { drivers, constructors, podiums, teamPodiums, poleCount, rounds: p1.length };
}

type DriverRow = { id: string; pos: number | null; name: string; code: string; number: string; nationality: string; team: string; points: number; wins: number; podiums: number; poles: number; url?: string };

export function DriverDatabase({ season, filter = '' }: { season: number; filter?: string }) {
  const s = useAsync(() => seasonStats(season), [season]);
  return (
    <Async state={s} label={tx('Loading driver statistics…')}>
      {({ drivers, podiums, poleCount, rounds }) => {
        const rows: DriverRow[] = (drivers?.DriverStandings ?? []).map(d => ({
          id: d.Driver.driverId, pos: d.position ? +d.position : null, name: driverName(d.Driver), code: d.Driver.code ?? '—',
          number: d.Driver.permanentNumber ?? '—', nationality: d.Driver.nationality, team: d.Constructors.map(c => c.name).join(' / '),
          points: +d.points, wins: +d.wins, podiums: podiums.get(d.Driver.driverId) ?? 0, poles: poleCount.get(d.Driver.driverId) ?? 0, url: d.Driver.url,
        }));
        const f = filter.trim().toLowerCase();
        const shown = f ? rows.filter(r => `${r.name} ${r.code} ${r.team} ${r.nationality}`.toLowerCase().includes(f)) : rows;
        return (
          <>
            <DataTable<DriverRow>
              caption={tx('F1 {0} drivers', { 0: season })}
              rows={shown}
              rowKey={r => r.id}
              initialSort={{ key: 'pos', dir: 1 }}
              empty={tx('No driver standings for {0} yet.', { 0: season })}
              columns={[
                { key: 'pos', label: tx('Pos'), render: r => r.pos ?? '—', sort: r => r.pos, mono: true },
                { key: 'name', label: tx('Driver'), render: r => (r.url ? <a className="hover:text-cyan hover:underline" href={r.url} target="_blank" rel="noreferrer">{tn(r.name)}</a> : r.name), sort: r => r.name },
                { key: 'code', label: tx('Abbr.'), render: r => r.code, mono: true },
                { key: 'num', label: tx('No.'), render: r => r.number, sort: r => (r.number === '—' ? null : +r.number), mono: true, align: 'right' },
                { key: 'nat', label: tx('Nationality'), render: r => r.nationality, sort: r => r.nationality },
                { key: 'team', label: tx('Team'), render: r => r.team, sort: r => r.team },
                { key: 'pts', label: tx('Points'), render: r => r.points, sort: r => r.points, mono: true, align: 'right' },
                { key: 'w', label: tx('Wins'), render: r => r.wins, sort: r => r.wins, mono: true, align: 'right' },
                { key: 'pod', label: tx('Podiums'), render: r => r.podiums, sort: r => r.podiums, mono: true, align: 'right' },
                { key: 'pole', label: tx('Poles'), render: r => r.poles, sort: r => r.poles, mono: true, align: 'right' },
              ]}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <Tag kind="measured" /> {tx('points and wins from the official standings')}
              <Tag kind="derived" /> {tx('podiums and poles counted from')} {tn(rounds)} {tx('Grand Prix results of')} {tn(season)} {tx('(sprints excluded)')}
            </div>
            <SourceNote source="jolpica" detail={tx('{0} season{1}', { 0: season, 1: drivers ? ` after round ${drivers.round}` : '' })} />
          </>
        );
      }}
    </Async>
  );
}

type TeamRow = { id: string; pos: number | null; name: string; nationality: string; points: number; wins: number; podiums: number; url?: string };

export function ConstructorDatabase({ season, filter = '' }: { season: number; filter?: string }) {
  const s = useAsync(() => seasonStats(season), [season]);
  return (
    <Async state={s} label={tx('Loading constructor statistics…')}>
      {({ constructors, teamPodiums, rounds }) => {
        const rows: TeamRow[] = (constructors?.ConstructorStandings ?? []).map(c => ({
          id: c.Constructor.constructorId, pos: c.position ? +c.position : null, name: c.Constructor.name, nationality: c.Constructor.nationality,
          points: +c.points, wins: +c.wins, podiums: teamPodiums.get(c.Constructor.constructorId) ?? 0, url: c.Constructor.url,
        }));
        const f = filter.trim().toLowerCase();
        const shown = f ? rows.filter(r => `${r.name} ${r.nationality}`.toLowerCase().includes(f)) : rows;
        return (
          <>
            <DataTable<TeamRow>
              caption={tx('F1 {0} constructors', { 0: season })}
              rows={shown}
              rowKey={r => r.id}
              initialSort={{ key: 'pos', dir: 1 }}
              empty={season < 1958 ? tx('The constructors’ championship began in 1958.') : tx('No constructor standings for {0} yet.', { 0: season })}
              columns={[
                { key: 'pos', label: tx('Pos'), render: r => r.pos ?? '—', sort: r => r.pos, mono: true },
                { key: 'name', label: tx('Constructor'), render: r => (r.url ? <a className="hover:text-cyan hover:underline" href={r.url} target="_blank" rel="noreferrer">{tn(r.name)}</a> : r.name), sort: r => r.name },
                { key: 'nat', label: tx('Nationality'), render: r => r.nationality, sort: r => r.nationality },
                { key: 'pts', label: tx('Points'), render: r => r.points, sort: r => r.points, mono: true, align: 'right' },
                { key: 'w', label: tx('Wins'), render: r => r.wins, sort: r => r.wins, mono: true, align: 'right' },
                { key: 'pod', label: tx('Podiums'), render: r => r.podiums, sort: r => r.podiums, mono: true, align: 'right' },
              ]}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <Tag kind="measured" /> {tx('standings')} <Tag kind="derived" /> {tx('podium finishes counted from')} {tn(rounds)} {tx('Grand Prix results')}
              <span>{tx('· Team logos are not shown: no licensed source provides them.')}</span>
            </div>
            <SourceNote source="jolpica" detail={tx('{0} season', { 0: season })} />
          </>
        );
      }}
    </Async>
  );
}
