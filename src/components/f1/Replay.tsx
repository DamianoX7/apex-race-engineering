// Pit-wall race replay (React port of RACE-ENGINEERING-SYSTEM). Replays a finished race from OpenF1 feeds.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { Async, Tag } from '../ui.tsx';
import { buildRace, idx, stateAt, type Race } from '../../data/f1/replay.ts';
import { COMPOUND_COLOUR, openf1, teamColour, type CarSample } from '../../data/f1/openf1.ts';
import { gap, lapTime, ms } from '../../lib/format.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { fmtTemp, speedUnit, speedVal } from '../../lib/units.ts';
import { usePalette } from '../../app/theme.ts';
import { ChartFigure } from '../ChartFigure.tsx';
import { t as tx, tn } from '../../i18n/index.ts';

async function loadRace(key: number): Promise<Race> {
  const [drivers, laps, position, intervals, stints, pit, race_control, weather] = await Promise.all([
    openf1.drivers(key), openf1.laps(key), openf1.position(key), openf1.intervals(key), openf1.stints(key),
    openf1.pit(key), openf1.raceControl(key), openf1.weather(key),
  ]);
  return buildRace({ drivers, laps, position, intervals, stints, pit, race_control, weather });
}

export function Replay({ sessionKey }: { sessionKey: number }) {
  const race = useAsync(() => loadRace(sessionKey), [sessionKey]);
  return <Async state={race} label={tx('Loading race feeds (9 OpenF1 requests)…')}>{r => <ReplayView race={r} sessionKey={sessionKey} />}</Async>;
}

const STATUS_STYLE: Record<string, string> = {
  GREEN: 'border-lime/60 text-lime', YELLOW: 'border-orange/60 text-orange', SC: 'border-orange/60 text-orange', VSC: 'border-orange/60 text-orange',
  RED: 'border-red/70 text-red', CHEQUERED: 'border-text text-text',
};
const SPEEDS = [1, 4, 16, 64];
const clockOf = (msec: number) => {
  const s = Math.max(0, Math.floor(msec / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
type Sample = CarSample & { t: number };

function ReplayView({ race, sessionKey }: { race: Race; sessionKey: number }) {
  const C = usePalette();
  const [t, setT] = useState(race.start);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(16);
  const [sel, setSel] = useState(() => stateAt(race, race.start).rows[0]?.d.driver_number ?? 0);
  const tRef = useRef(t);
  tRef.current = t;
  const s = useMemo(() => stateAt(race, t), [race, t]);
  const car = useAsync(async () => (await openf1.carData(sessionKey, sel, race.start, race.end)).map(c => ({ ...c, t: ms(c.date) })).sort((a, b) => a.t - b.t), [sel]);

  // Advance replay time; repaint at most every 100 ms. Frame gaps are capped so a hidden tab doesn't jump ahead.
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), painted = 0, now = tRef.current;
    const step = (frame: number) => {
      now = Math.min(race.end, now + Math.min(frame - last, 100) * speed);
      last = frame;
      if (now >= race.end) { setT(race.end); setPlaying(false); return; }
      if (frame - painted > 100) { painted = frame; setT(now); }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, race]);

  const statusKey = s.status.split(' ')[0];
  const rcShown = useMemo(() => race.rc.slice(0, s.rc).reverse(), [race, s.rc]);
  let rank = 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border border-line bg-panel px-3 py-2">
        <span className="num text-[13px]">{tx('LAP')} {s.lap || '–'}/{tn(race.totalLaps)}</span>
        <span className={`num border px-2 text-[11px] font-bold ${STATUS_STYLE[statusKey] ?? STATUS_STYLE.GREEN}`}>{tn(s.status)}</span>
        {s.weather && <span className="num text-[12px] text-muted">{tx('AIR')} {fmtTemp(s.weather.air_temperature)} {tx('· TRACK')} {fmtTemp(s.weather.track_temperature)} · {s.weather.rainfall ? tx('RAIN') : tx('DRY')}</span>}
        <span className="ml-auto flex items-center gap-2 text-[11px] text-muted"><Tag kind="measured" /> {tx('OpenF1 feeds, replayed')}</span>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section className="min-w-0 border border-line bg-panel" aria-label={tx('Timing tower')}>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <caption className="sr-only">{tx('Timing tower')}</caption>
              <thead><tr className="border-b border-line">{['Pos', 'Driver', 'Int', 'Gap', 'Tyre', 'Last lap', 'Pit'].map(h => <th key={h} scope="col" className="label px-2 py-1.5 text-left">{tn(h)}</th>)}</tr></thead>
              <tbody>
                {s.rows.map(r => {
                  if (!r.out) rank++;
                  const color = r.tyre ? C.map(COMPOUND_COLOUR[r.tyre] ?? C.muted) : undefined;
                  return (
                    <tr key={r.d.driver_number} className={`border-b border-line/50 ${r.d.driver_number === sel ? 'bg-panel-2' : ''} ${r.out ? 'opacity-45' : ''}`}>
                      <td className="num px-2 py-1 text-right text-muted">{r.out ? '' : rank}</td>
                      <td className="px-2 py-1">
                        <button className="num border-l-[3px] pl-2 font-bold hover:text-cyan" style={{ borderColor: teamColour(r.d) }} aria-pressed={r.d.driver_number === sel}
                          onClick={() => setSel(r.d.driver_number)} title={r.d.full_name}>{tn(r.d.name_acronym)}</button>
                      </td>
                      <td className="num px-2 py-1">{r.out ? tx('OUT') : rank === 1 ? tx('Leader') : gap(r.int)}</td>
                      <td className="num px-2 py-1">{r.out || rank === 1 ? '' : gap(r.gap)}</td>
                      <td className="num px-2 py-1">{r.tyre && <><span className="mr-1.5 inline-grid h-4 w-4 place-items-center rounded-full border-2 text-[9px] font-bold" style={{ borderColor: color, color }}>{tn(r.tyre[0])}</span>{tn(r.age)}</>}</td>
                      <td className="num px-2 py-1">{r.last ? lapTime(r.last) : ''}</td>
                      <td className={`num px-2 py-1 ${r.inPit ? 'bg-orange font-bold text-bg' : ''}`}>{r.inPit ? tx('PIT') : r.stops || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <div className="min-w-0 space-y-3">
          <CarPanel race={race} sel={sel} t={t} car={car.data} loading={car.loading} error={car.error} />
          <section className="border border-line bg-panel" aria-label={tx('Race control')}>
            <h3 className="label border-b border-line px-3 py-2">{tx('Race control')}</h3>
            <ol className="max-h-56 overflow-y-auto text-[12px]">
              {rcShown.map(m => (
                <li key={`${m.t}-${m.message}`} className="border-b border-line/40 px-3 py-1.5">
                  <span className="num mr-2 text-muted">{tx('L')}{m.lap_number ?? '–'}</span>{tn(m.message)}
                </li>
              ))}
              {!rcShown.length && <li className="px-3 py-2 text-muted">{tx('No messages yet.')}</li>}
            </ol>
          </section>
        </div>
      </div>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border border-line bg-bg-2/95 px-3 py-2 backdrop-blur">
        <button className="grid h-9 w-9 place-items-center rounded-full bg-lime text-bg" aria-label={playing ? tx('Pause') : tx('Play')}
          onClick={() => { if (!playing && t >= race.end) setT(race.start); setPlaying(p => !p); }}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <output className="num w-16 text-[13px]" aria-label={tx('Race time')}>{clockOf(t - race.lightsOut)}</output>
        <input type="range" className="min-w-40 flex-1 accent-[var(--color-lime)]" aria-label={tx('Race time')} min={0} max={race.end - race.start} step={1000}
          value={t - race.start} onChange={e => setT(race.start + +e.target.value)} />
        <div className="flex border border-line" role="group" aria-label={tx('Replay speed')}>
          {SPEEDS.map(x => (
            <button key={x} aria-pressed={x === speed} onClick={() => setSpeed(x)}
              className={`num px-2 py-1 text-[11px] ${x === speed ? 'bg-panel-2 text-text' : 'text-muted'}`}>×{tn(x)}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

function CarPanel({ race, sel, t, car, loading, error }: { race: Race; sel: number; t: number; car?: Sample[]; loading: boolean; error?: Error }) {
  const C = usePalette();
  const d = race.drivers.get(sel);
  const c = car?.[idx(car, t)];
  const li = d ? idx(d.laps, t) : -1, lap = d?.laps[li], prev = d?.laps[li - 1];
  const span = (lap?.dur ?? prev?.dur ?? 90) * 1000;
  const points = (from: number, to: number) => (car ?? []).slice(idx(car ?? [], from) + 1, idx(car ?? [], to) + 1)
    .map(p => `${(((p.t - from) / span) * 300).toFixed(1)},${(100 - (p.speed ?? 0) / 3.6).toFixed(1)}`).join(' ');
  const gauges: [string, string | number][] = [[speedUnit(), speedVal(c?.speed)?.toFixed(0) ?? '–'], ['Gear', c ? c.n_gear || 'N' : '–'], ['RPM', c?.rpm ?? '–']];
  if (c && c.drs != null) gauges.push(['DRS', c.drs >= 10 ? 'Open' : c.drs === 8 ? 'Armed' : 'Off']);
  return (
    <section className="border border-line bg-panel" aria-label={tx('Car telemetry')}>
      <h3 className="label border-b border-line px-3 py-2">{tx('Telemetry ·')} {d?.full_name ?? d?.name_acronym}{d?.team_name ? ` · ${d.team_name}` : ''}</h3>
      <div className="grid grid-cols-4 gap-2 p-3">
        {gauges.map(([k, v]) => (
          <div key={k}><div className="num text-2xl font-bold">{tn(v)}</div><div className="label">{tn(k)}</div></div>
        ))}
      </div>
      {[['THR', Math.min(100, c?.throttle ?? 0), C.lime], ['BRK', c?.brake ? 100 : 0, C.red]].map(([k, v, color]) => (
        <div key={k as string} className="flex items-center gap-2 px-3 py-0.5">
          <span className="label w-8">{tn(k)}</span>
          <div className="h-1.5 flex-1 bg-line"><div className="h-full" style={{ width: `${v}%`, background: color as string }} /></div>
        </div>
      ))}
      <ChartFigure title={tx('Speed over the current lap against the previous lap')}
        rows={[...(prev && lap ? (car ?? []).slice(idx(car ?? [], prev.t) + 1, idx(car ?? [], lap.t) + 1).map(p => ({ lap: 'previous', s: (p.t - prev.t) / 1000, speed: p.speed })) : []),
          ...(lap ? (car ?? []).slice(idx(car ?? [], lap.t) + 1, idx(car ?? [], t) + 1).map(p => ({ lap: 'current', s: (p.t - lap.t) / 1000, speed: p.speed })) : [])]}
        columns={[{ key: 'lap', label: 'Lap' }, { key: 's', label: 'Time into lap', unit: 's', kind: 'derived', format: v => v.toFixed(1) }, { key: 'speed', label: 'Speed', unit: 'km/h', kind: 'measured' }]}>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="mx-3 mb-2 mt-3 block h-24 w-[calc(100%-24px)] border-b border-line" role="img" aria-label={tx('Speed over the current lap against the previous lap')}>
        {prev && lap && <polyline points={points(prev.t, lap.t)} fill="none" stroke={C.grid} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
        {lap && <polyline points={points(lap.t, t)} fill="none" stroke={teamColour(d)} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      </svg>
      </ChartFigure>
      <p className="px-3 pb-2 text-[11px] text-muted">{error ? tx('Telemetry unavailable ({0}).', { 0: error.message }) : loading ? tx('Loading telemetry…') : car && !car.length ? tx('No telemetry for this driver.') : tx('Speed trace: this lap (colour) over the previous lap (grey).')}</p>
    </section>
  );
}
