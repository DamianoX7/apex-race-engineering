import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { setQuery, useRoute } from '../app/router.ts';
import { usePalette } from '../app/theme.ts';
import { compareSources, compatibility, toSeconds, type Comparison, type Field, type Rec } from '../analysis/compare.ts';
import { StatusBadge, Term, WorkflowStatus } from '../components/Engineering.tsx';
import { DriverSelect, F1SessionPicker, useParams } from '../components/ToolKit.tsx';
import { Async, DataTable, PageHeader, Panel, Select, Stat, Unavailable } from '../components/ui.tsx';
import { ChartFigure } from '../components/ChartFigure.tsx';
import { useDatasets, type DatasetMeta } from '../data/datasets.ts';
import { sessionBasics } from '../data/f1/f1.ts';
import { jolpica, type JQualifying, type JRace, type JResult } from '../data/f1/jolpica.ts';
import { availability, probeStatus, SUPPORTED, type AvailStatus, type F1CompareKind, type Probe } from '../analysis/availability.ts';
import { openf1 } from '../data/f1/openf1.ts';
import { getProcessed } from '../data/datasets.ts';
import { wec } from '../data/wec/dataset.ts';
import { pitStops } from '../data/wec/timing.ts';
import { markStage } from '../data/workflow.ts';
import { fingerprint } from '../lib/fingerprint.ts';
import { date, lapTime, ms } from '../lib/format.ts';
import { SITE } from '../lib/site.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

type Kind = 'f1-classification' | 'f1-laps' | 'f1-pits' | 'wec-classification' | 'wec-files';
const KINDS = ([
  { value: 'f1-classification', label: 'F1 classification · OpenF1 vs Jolpica', championship: 'f1' },
  { value: 'f1-laps', label: 'F1 lap times and positions · OpenF1 vs Jolpica', championship: 'f1' },
  { value: 'f1-pits', label: 'F1 pit stops · OpenF1 vs Jolpica', championship: 'f1' },
  { value: 'wec-classification', label: 'WEC classification · imported timing vs Wikipedia', championship: 'wec' },
  { value: 'wec-files', label: 'WEC · two imported timing files', championship: 'wec' },
] satisfies { value: Kind; label: string; championship: 'f1' | 'wec' }[]).filter(k => !SITE || k.championship === 'wec');
type Side = { source: string; championship: string; season: number | null; event: string; session: string; retrievedAt: string; version: string; fields: string[]; reliability: string; records: Rec[] };
type Result = { a: Side; b: Side; fields: Field[]; compat: { ok: boolean; reasons: string[] }; notes: string[]; cmp: Comparison | null; main: string; availability?: { status: AvailStatus; reasons: string[]; probes: Probe[]; supported: { sessions: string[]; note: string } } };

const RELIABILITY = {
  openf1: 'Live-timing feed archived by OpenF1; provisional values, later penalties may be missing.',
  jolpica: 'Community-maintained Ergast successor, compiled from official results after the event.',
  wiki: 'Community-edited Wikipedia tables; revision recorded in the WEC dataset.',
  file: 'Official timing file supplied by you; validated on import.',
};

async function side(s: Omit<Side, 'version'>): Promise<Side> { return { ...s, version: (await fingerprint(s.records)).slice(0, 12) }; }

async function jolpicaRace(year: number, sessionDate: string): Promise<JRace | null> {
  const t = ms(sessionDate);
  return (await jolpica.schedule(year)).find(r => Math.abs(Date.parse(r.date) - t) < 4 * 86_400_000) ?? null;
}

/** Fetch one source, recording failure separately from an empty answer. */
async function probe<T>(source: string, load: () => Promise<T[]>): Promise<{ rows: T[]; probe: Probe }> {
  const retrievedAt = new Date().toISOString();
  try { const rows = await load(); return { rows, probe: { source, ok: true, records: rows.length, retrievedAt } }; }
  catch (e) { return { rows: [], probe: { source, ok: false, records: 0, error: (e as Error).message, retrievedAt } }; }
}

async function runF1(kind: Kind, s: number, driver: number | null): Promise<Result> {
  const b = await sessionBasics(s);
  const year = b.session.year, type = b.session.session_name;
  const k = kind as F1CompareKind;
  const meta = { championship: 'f1', season: year, event: b.event, session: type };
  const empty = (source: string, reliability: string): Side => ({ ...meta, source, retrievedAt: new Date().toISOString(), version: '—', fields: [], reliability, records: [] });
  const stop = (probes: Probe[], status = availability(k, type, probes[0] ?? null, probes[1] ?? null)): Result => ({
    a: empty(probes[0]?.source ?? 'OpenF1', RELIABILITY.openf1), b: empty(probes[1]?.source ?? 'Jolpica F1', RELIABILITY.jolpica), fields: [],
    compat: { ok: false, reasons: status.reasons }, notes: [], cmp: null, main: '', availability: { ...status, probes, supported: SUPPORTED[k] },
  });
  if (!SUPPORTED[k].sessions.includes(type)) return stop([]);
  const race = await jolpicaRace(year, b.session.date_start).catch(() => undefined);
  if (race === undefined) return stop([{ source: 'Jolpica schedule', ok: false, records: 0, error: 'schedule request failed', retrievedAt: new Date().toISOString() }]);
  if (!race) return stop([], { status: 'NOT AVAILABLE', reasons: ['Jolpica has no Grand Prix weekend matching this session date.'] });
  const round = +race.round;
  const finish = (fields: Field[], recA: Rec[], recB: Rec[], pa: Probe, pb: Probe, notes: string[], main: string, session = type): Result => {
    const av = availability(k, type, pa, pb);
    const a: Side = { ...meta, session, source: pa.source, retrievedAt: pa.retrievedAt, version: '…', fields: fields.map(f => f.key), reliability: RELIABILITY.openf1, records: recA };
    const bb: Side = { ...meta, session, source: pb.source, retrievedAt: pb.retrievedAt, version: '…', fields: fields.map(f => f.key), reliability: RELIABILITY.jolpica, records: recB };
    const usable = av.status === 'AVAILABLE' || av.status === 'PARTIALLY AVAILABLE';
    return { a, b: bb, fields, compat: usable ? compatibility(a, bb, fields) : { ok: false, reasons: av.reasons }, notes, cmp: usable ? compareSources(recA, recB, fields) : null, main, availability: { ...av, probes: [pa, pb], supported: SUPPORTED[k] } };
  };

  if (kind === 'f1-classification') {
    const quali = type === 'Qualifying';
    const fields: Field[] = quali
      ? [{ key: 'pos', label: tx('Position'), kind: 'ordinal' }, ...[1, 2, 3].map(i => ({ key: `q${i}`, label: tx('Q{0}', { 0: i }), kind: 'number' as const, unit: 's', ratio: true, tolerance: 0.0005 }))]
      : [{ key: 'pos', label: tx('Position'), kind: 'ordinal' }, { key: 'laps', label: tx('Laps'), kind: 'number', ratio: true }, { key: 'classified', label: tx('Classified'), kind: 'text' }, { key: 'points', label: tx('Points'), kind: 'number', ratio: true }];
    const A = await probe('OpenF1 session_result', () => openf1.sessionResult(s));
    const B = await probe(`Jolpica ${quali ? 'qualifying' : type === 'Sprint' ? 'sprint' : 'results'}`, async () => {
      const jr = quali ? await jolpica.qualifying(year, round) : type === 'Sprint' ? await jolpica.sprint(year, round) : await jolpica.results(year, round);
      return (quali ? jr?.QualifyingResults : type === 'Sprint' ? jr?.SprintResults : jr?.Results) ?? [];
    });
    const recA: Rec[] = A.rows.map(r => {
      const d = b.drivers.find(x => x.driver_number === r.driver_number);
      const dur = Array.isArray(r.duration) ? r.duration : [];
      const values: Rec['values'] = quali ? { pos: r.position, q1: dur[0] ?? null, q2: dur[1] ?? null, q3: dur[2] ?? null } : { pos: r.position, laps: r.number_of_laps, classified: r.position !== null ? 'yes' : 'no', points: r.points ?? 0 };
      return { key: String(r.driver_number), label: `#${r.driver_number} ${d?.name_acronym ?? ''}`, values };
    });
    const recB: Rec[] = quali
      ? (B.rows as JQualifying[]).map(q => ({ key: q.number, label: `#${q.number} ${q.Driver.code ?? ''}`, values: { pos: +q.position, q1: toSeconds(q.Q1), q2: toSeconds(q.Q2), q3: toSeconds(q.Q3) } }))
      : (B.rows as JResult[]).map(r => ({ key: r.number, label: `#${r.number} ${r.Driver.code ?? ''}`, values: { pos: /^\d+$/.test(r.positionText) ? +r.positionText : null, laps: +r.laps, classified: /^\d+$/.test(r.positionText) ? 'yes' : 'no', points: +r.points } }));
    return finish(fields, recA, recB, A.probe, B.probe, ['Drivers matched by car number within the session.', quali ? 'Jolpica qualifying times are text (m:ss.sss) and are converted to seconds.' : 'Positions are compared as ranks; no percentage is computed for them.'], quali ? 'q1' : 'laps');
  }

  const numberOf = new Map<string, string>();
  const res = await probe('Jolpica results', async () => (await jolpica.results(year, round))?.Results ?? []);
  if (!res.probe.ok) return stop([res.probe]);
  for (const r of res.rows) numberOf.set(r.Driver.driverId, r.number);

  if (kind === 'f1-laps') {
    if (!driver) return stop([], { status: 'NOT AVAILABLE', reasons: ['Choose a driver to compare lap by lap.'] });
    const driverId = [...numberOf].find(([, n]) => +n === driver)?.[0];
    if (!driverId) return stop([], { status: 'NOT AVAILABLE', reasons: [`Car #${driver} is not in the Jolpica race result.`] });
    const fields: Field[] = [{ key: 'time', label: tx('Lap time'), kind: 'number', unit: 's', ratio: true, tolerance: 0.0005 }, { key: 'pos', label: tx('Position at line'), kind: 'ordinal' }];
    const A = await probe('OpenF1 laps + position', async () => {
      const [laps, positions] = await Promise.all([openf1.laps(s), openf1.position(s)]);
      const own = positions.filter(p => p.driver_number === driver).map(p => ({ t: ms(p.date), pos: p.position })).sort((x, y) => x.t - y.t);
      const posAt = (t: number) => own.filter(p => p.t <= t).at(-1)?.pos ?? null;
      return laps.filter(l => l.driver_number === driver && l.date_start).map(l => ({ key: String(l.lap_number), label: tx('Lap {0}', { 0: l.lap_number }), values: { time: l.lap_duration, pos: l.lap_duration ? posAt(ms(l.date_start!) + l.lap_duration * 1000 + 1500) : null } } as Rec));
    });
    const B = await probe('Jolpica laps', async () => (await jolpica.laps(year, round, driverId)).map(l => ({ key: l.number, label: tx('Lap {0}', { 0: l.number }), values: { time: toSeconds(l.Timings[0]?.time), pos: l.Timings[0] ? +l.Timings[0].position : null } } as Rec)));
    return finish(fields, A.rows, B.rows, A.probe, B.probe, ['Laps matched by lap number for one car.', 'OpenF1 positions are sampled 1.5 s after the car crosses the line; the position feed updates every few seconds, so small mismatches around overtakes are expected.', 'Lap 1 is often untimed in OpenF1; an untimed lap is shown as missing, not as zero.'], 'time', `${type} · #${driver}`);
  }

  const fields: Field[] = [{ key: 'lap', label: tx('Lap'), kind: 'ordinal' }, { key: 'duration', label: tx('Pit-lane time'), kind: 'number', unit: 's', ratio: true, tolerance: 0.05 }];
  const A = await probe('OpenF1 pit', async () => {
    const count = new Map<number, number>();
    return [...await openf1.pit(s)].sort((x, y) => ms(x.date) - ms(y.date)).map(p => { const n = (count.get(p.driver_number) ?? 0) + 1; count.set(p.driver_number, n); return { key: `${p.driver_number}-${n}`, label: tx('#{0} stop {1}', { 0: p.driver_number, 1: n }), values: { lap: p.lap_number, duration: p.pit_duration } } as Rec; });
  });
  const B = await probe('Jolpica pit stops', async () => (await jolpica.pitstops(year, round)).map(p => ({ key: `${numberOf.get(p.driverId) ?? p.driverId}-${p.stop}`, label: tx('#{0} stop {1}', { 0: numberOf.get(p.driverId) ?? p.driverId, 1: p.stop }), values: { lap: +p.lap, duration: toSeconds(p.duration) } } as Rec)));
  return finish(fields, A.rows, B.rows, A.probe, B.probe, ['Stops matched by car number and stop order.', 'Both sources describe pit-lane time, but they may use different timing points; differences of a few tenths are expected and neither is assumed correct. Drive-through penalties may appear in only one source.'], 'duration');
}

async function fileRecords(m: DatasetMeta) {
  const f = await getProcessed(m.id);
  if (!f) throw new Error(`No processed copy of ${m.name}`);
  return f.cars.map(car => {
    const laps = f.laps.filter(l => l.car === car);
    const times = laps.map(l => l.time).filter((t): t is number => t !== null);
    return { car, cls: laps[0]?.cls ?? '', laps: laps.length, best: times.length ? Math.min(...times) : null, stops: pitStops(laps).length, end: laps.at(-1)?.elapsed ?? null };
  });
}

async function runWec(kind: Kind, aId: string | null, bId: string | null, metas: DatasetMeta[]): Promise<Result | null> {
  const A = metas.find(m => m.id === aId);
  if (!A) return null;
  const blocked = A.validation?.blocks.find(b => b.analysis === 'source-comparison' || b.analysis === 'all');
  const base = (m: DatasetMeta, recs: Rec[], fields: string[]) => side({ source: `Imported: ${m.name}`, championship: 'wec', season: m.association?.season ?? null, event: m.association?.label ?? 'no event associated', session: m.session ?? 'unknown', retrievedAt: m.retrievedAt, fields, reliability: RELIABILITY.file, records: recs });
  if (kind === 'wec-classification') {
    const fields: Field[] = [{ key: 'laps', label: tx('Laps'), kind: 'number', ratio: true }, { key: 'pos', label: tx('Overall position'), kind: 'ordinal' }, { key: 'cls', label: tx('Class'), kind: 'text' }];
    const rows = await fileRecords(A);
    const ranked = [...rows].sort((x, y) => y.laps - x.laps || (x.end ?? Infinity) - (y.end ?? Infinity));
    const recA: Rec[] = rows.map(r => ({ key: r.car, label: `#${r.car}`, values: { laps: r.laps, pos: ranked.indexOf(r) + 1, cls: r.cls.toUpperCase() } }));
    const a = await base(A, recA, fields.map(f => f.key));
    if (!A.association) return { a, b: { ...a, source: 'Wikipedia classification', records: [], version: '—', reliability: RELIABILITY.wiki }, fields, compat: { ok: false, reasons: ['The imported file is not associated with an event. Associate it in Data Validation so the right classification is used.'] }, notes: [], cmp: null, main: 'laps' };
    const season = await wec.season(A.association.season);
    const round = season.rounds.find(r => r.round === A.association!.round)!;
    const recB: Rec[] = (round.results ?? []).map(r => ({ key: r.number, label: `#${r.number} ${r.team}`, values: { laps: r.laps, pos: r.position, cls: r.class.toUpperCase() } }));
    const b = await side({ source: 'Wikipedia classification (WEC dataset)', championship: 'wec', season: A.association.season, event: A.association.label, session: 'Race', retrievedAt: season.generatedAt, fields: fields.map(f => f.key), reliability: RELIABILITY.wiki, records: recB });
    const compat = blocked ? { ok: false, reasons: [`Validation blocked source comparison: ${blocked.reason}.`] } : compatibility({ ...a, session: 'Race' }, b, fields);
    return { a, b, fields, compat, notes: ['Cars matched by car number within the event.', 'Positions from the timing file are derived from laps completed and the time of the last lap; the official classification can differ because of penalties.', 'Class names are compared case-insensitively.'], cmp: compat.ok ? compareSources(recA, recB, fields) : null, main: 'laps' };
  }
  const B = metas.find(m => m.id === bId);
  if (!B) return null;
  const fields: Field[] = [{ key: 'laps', label: tx('Laps'), kind: 'number', ratio: true }, { key: 'best', label: tx('Best lap'), kind: 'number', unit: 's', ratio: true, tolerance: 0.0005 }, { key: 'stops', label: tx('Pit stops'), kind: 'number', ratio: true }];
  const toRecs = (rows: Awaited<ReturnType<typeof fileRecords>>) => rows.map(r => ({ key: r.car, label: `#${r.car}`, values: { laps: r.laps, best: r.best, stops: r.stops } }));
  const [ra, rb] = await Promise.all([fileRecords(A), fileRecords(B)]);
  const a = await base(A, toRecs(ra), fields.map(f => f.key)), b = await base(B, toRecs(rb), fields.map(f => f.key));
  const compat = compatibility(a, b, fields);
  if (!A.association || !B.association) compat.reasons.unshift('Both files must be associated with an event (Data Validation) before they can be compared.');
  compat.ok = !compat.reasons.length;
  return { a, b, fields, compat, notes: ['Cars matched by car number.', 'Use this to check two versions of the same session file.'], cmp: compat.ok ? compareSources(a.records, b.records, fields) : null, main: 'best' };
}

export default function Compare() {
  const { query } = useRoute();
  const p = useParams();
  const { metas } = useDatasets();
  const kind = KINDS.find(k => k.value === query.get('kind'))?.value ?? KINDS[0].value;
  const isF1 = kind.startsWith('f1');
  const files = metas.filter(m => m.kind === 'imported-file' && m.championship === 'wec' && m.validation?.status !== 'INVALID');
  const drivers = useAsync(sig => (isF1 && p.s ? sessionBasics(p.s, sig).then(b => b.drivers) : Promise.resolve([])), [isF1, p.s]);
  const result = useAsync(async () => {
    const r = isF1 ? (p.s ? await runF1(kind, p.s, p.d) : null) : await runWec(kind, query.get('a'), query.get('b'), metas);
    if (r) for (const x of [r.a, r.b]) if (x.version === '…') x.version = (await fingerprint(x.records)).slice(0, 12);
    if (r?.cmp) markStage('compared');
    return r;
  }, [kind, p.s, p.d, query.get('a'), query.get('b'), metas.length]);
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Source Comparison')} subtitle={tx('Compare datasets that describe the same session. Disagreements are reported; no source is assumed correct.')} />
      <WorkflowStatus current="compared" optional={['imported', 'validated', 'reviewed']} />
      <div className="grid gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="space-y-3 border border-line bg-panel p-3" aria-label={tx('Comparison selection')}>
          <Select<Kind> label={tx('Comparison')} value={kind} options={KINDS.map(k => ({ value: k.value, label: k.label }))} onChange={v => setQuery({ kind: v, a: null, b: null, d: null })} />
          {isF1 ? (
            <>
              <F1SessionPicker />
              {kind === 'f1-laps' && <DriverSelect label={tx('Driver')} drivers={drivers.data ?? []} value={p.d} onChange={v => setQuery({ d: v })} />}
              <p className="text-[11px] text-muted">{tx('Supported sessions:')} {SUPPORTED[kind as F1CompareKind].sessions.join(', ')}. {tn(SUPPORTED[kind as F1CompareKind].note)}</p>
            </>
          ) : (
            <>
              <Select label={tx('Dataset A (imported)')} value={query.get('a')} options={files.map(m => ({ value: m.id, label: `${m.name} · ${m.id.slice(0, 8)}` }))} onChange={v => setQuery({ a: v })} />
              {kind === 'wec-files' && <Select label={tx('Dataset B (imported)')} value={query.get('b')} options={files.filter(m => m.id !== query.get('a')).map(m => ({ value: m.id, label: `${m.name} · ${m.id.slice(0, 8)}` }))} onChange={v => setQuery({ b: v })} />}
              {!files.length && <p className="text-[11px] text-muted">{tx('Import and validate a timing file first (Data Validation).')}</p>}
            </>
          )}
        </aside>
        <div className="min-w-0 space-y-3">
          <Async state={result} label={tx('Fetching and aligning both datasets…')}>
            {r => (r ? <Dashboard r={r} /> : <Panel title={tx('Comparison')}><Unavailable>{tx('Select the datasets to compare.')}</Unavailable></Panel>)}
          </Async>
        </div>
      </div>
    </div>
  );
}

function Availability({ a }: { a: NonNullable<Result['availability']> }) {
  return (
    <Panel title={tx('Data availability')} actions={<StatusBadge status={a.status} />}>
      <p className="text-[12px]">{tx('Supported session types:')} <span className="num">{a.supported.sessions.join(', ')}</span>. {tn(a.supported.note)}</p>
      {a.probes.length > 0 && (
        <ul className="mt-2 space-y-1 text-[12px]">
          {a.probes.map(p => <li key={p.source} className="flex flex-wrap items-center gap-2"><StatusBadge status={probeStatus(p)} /><span>{tn(p.source)}</span><span className="num text-muted">· {p.ok ? tx('{0} records', { 0: p.records }) : p.error} {tx('· retrieved')} {date(p.retrievedAt, true)}</span></li>)}
        </ul>
      )}
      {a.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-[12px] text-muted">{a.reasons.map(x => <li key={x}>{tn(x)}</li>)}</ul>}
    </Panel>
  );
}

function Dashboard({ r }: { r: Result }) {
  const C = usePalette();
  if (r.availability && !r.cmp) return <Availability a={r.availability} />;
  const card = (title: string, s: Side) => (
    <Panel title={title}>
      <dl className="grid grid-cols-[100px_1fr] gap-y-1 text-[12px]">
        {([['Source', s.source], ['Championship', s.championship.toUpperCase()], ['Season', s.season ?? '—'], ['Event', s.event], ['Session', s.session], ['Retrieved', date(s.retrievedAt, true)], ['Version', s.version], ['Fields', s.fields.join(', ') || '—'], ['Records', s.records.length]] as [string, string | number][]).map(([k, v]) => <div key={k} className="contents"><dt className="label pt-0.5">{tn(k)}</dt><dd className="num">{tn(v)}</dd></div>)}
      </dl>
      <p className="mt-2 text-[11px] text-muted">{tn(s.reliability)}</p>
    </Panel>
  );
  const main = r.fields.find(f => f.key === r.main);
  // Only records with a real difference value; missing values are never drawn as zero.
  const chart = (r.cmp?.rows ?? []).map(x => ({ label: x.label, diff: x.cells.find(c => c.field === r.main)?.abs ?? null })).filter((x): x is { label: string; diff: number } => x.diff !== null);
  return (
    <>
      {r.availability && <Availability a={r.availability} />}
      <div className="grid gap-3 xl:grid-cols-2">{card('Dataset A', r.a)}{card('Dataset B', r.b)}</div>
      <Panel title={tx('Compatibility')} actions={<StatusBadge status={r.compat.ok ? 'MATCH' : 'INCOMPATIBLE'} />}>
        {r.compat.ok ? <p className="text-[12px]">{tx('Same championship, event and session, with comparable measurement definitions. Version shows the')} <Term k="fingerprint">{tx('fingerprint')}</Term> {tx('of each aligned dataset.')}</p>
          : <ul className="list-disc pl-5 text-[12px] text-red">{r.compat.reasons.map(x => <li key={x}>{tn(x)}</li>)}</ul>}
        <ul className="mt-2 list-disc pl-5 text-[11px] text-muted">{r.notes.map(n => <li key={n}>{tn(n)}</li>)}</ul>
      </Panel>
      {r.cmp && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label={tx('Match')} value={r.cmp.summary.MATCH} tone="lime" />
            <Stat label={tx('Difference')} value={r.cmp.summary.DIFFERENCE} tone={r.cmp.summary.DIFFERENCE ? 'orange' : undefined} />
            <Stat label={tx('Missing')} value={r.cmp.summary.MISSING} />
            <Stat label={tx('Records compared')} value={r.cmp.rows.length} />
          </div>
          <Panel title={tx('Side by side')} bodyClass="p-0">
            <DataTable caption={tx('Comparison')} rows={r.cmp.rows} rowKey={x => x.key} initialSort={{ key: 'st', dir: -1 }}
              columns={[
                { key: 'k', label: tx('Record'), render: x => x.label, sort: x => (Number.isFinite(+x.key) ? +x.key : x.key) },
                { key: 'st', label: tx('Status'), render: x => <StatusBadge status={x.status} />, sort: x => ({ MATCH: 0, MISSING: 1, DIFFERENCE: 2 })[x.status] },
                ...r.fields.flatMap(f => [
                  { key: `${f.key}a`, label: tx('{0} A', { 0: f.label }), render: (x: Comparison['rows'][number]) => fmtField(f, x.cells.find(c => c.field === f.key)!.a), mono: true, align: 'right' as const },
                  { key: `${f.key}b`, label: tx('{0} B', { 0: f.label }), render: (x: Comparison['rows'][number]) => fmtField(f, x.cells.find(c => c.field === f.key)!.b), mono: true, align: 'right' as const },
                  ...(f.kind === 'number' ? [{ key: `${f.key}d`, label: `Δ ${f.unit ?? ''}`, render: (x: Comparison['rows'][number]) => { const c = x.cells.find(y => y.field === f.key)!; return c.abs === null ? '—' : `${c.abs > 0 ? '+' : ''}${c.abs}${c.pct !== null ? ` (${c.pct > 0 ? '+' : ''}${c.pct.toFixed(2)} %)` : ''}`; }, mono: true, align: 'right' as const }] : []),
                ]),
              ]} />
            <p className="px-3 py-2 text-[11px] text-muted">{tx('Δ = B − A.')} <Term k="pct">{tx('Percentages')}</Term> {tx('only for ratio-scale values with a non-zero base; positions and text are compared as equal or different. Tolerances:')} {r.fields.filter(f => f.tolerance).map(f => `${f.label} ±${f.tolerance} ${f.unit ?? ''}`).join(', ') || tx('none')}.</p>
          </Panel>
          {main?.kind === 'number' && chart.length > 0 && (
            <Panel title={tx('Difference chart · {0} (B − A)', { 0: main.label })}>
              <ChartFigure title={tx('Difference chart · {0} (B − A)', { 0: main.label })} rows={chart}
                columns={[{ key: 'label', label: 'Record' }, { key: 'diff', label: `${main.label} B − A`, unit: main.unit, kind: 'derived' }]}>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart title={tx('Difference chart · {0} (B − A)', { 0: main.label })} data={chart} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: C.muted }} stroke={C.grid} interval="preserveStartEnd" />
                  <YAxis tick={{ fill: C.muted }} stroke={C.grid} width={50} />
                  <ReferenceLine y={0} stroke={C.muted} />
                  <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} />
                  <Bar dataKey="diff" fill={C.orange} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
              </ChartFigure>
            </Panel>
          )}
          <Panel title={tx('Unmatched records')}>
            {!r.cmp.onlyA.length && !r.cmp.onlyB.length ? <p className="text-[12px] text-muted">{tx('Every record has a counterpart.')}</p> : (
              <div className="grid gap-3 text-[12px] md:grid-cols-2">
                <div><div className="label mb-1">{tx('Only in A (')}{tn(r.cmp.onlyA.length)})</div><p className="num">{r.cmp.onlyA.map(x => x.label).join(', ') || '—'}</p></div>
                <div><div className="label mb-1">{tx('Only in B (')}{tn(r.cmp.onlyB.length)})</div><p className="num">{r.cmp.onlyB.map(x => x.label).join(', ') || '—'}</p></div>
              </div>
            )}
            <p className="mt-2 text-[11px] text-muted">{tx('Typical reasons: a driver or car that did not start or was not classified, a reserve driver only in one feed, a lap or stop recorded by one source only. Records are matched on identifiers only, never by name similarity.')}</p>
          </Panel>
          <Panel title={tx('Summary')}>
            <p className="text-[12px]">{r.cmp.summary.DIFFERENCE ? tx('{0} record(s) disagree beyond tolerance and {1} appear in one source only.', { 0: r.cmp.summary.DIFFERENCE, 1: r.cmp.summary.MISSING }) : tx('No disagreements beyond tolerance; {0} record(s) appear in one source only.', { 0: r.cmp.summary.MISSING })} {tx('Neither source is declared correct; check the original documents where values matter.')}</p>
          </Panel>
        </>
      )}
    </>
  );
}

const fmt = (v: number | string | null) => (v === null ? '—' : typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(3)) : v);
const fmtField = (f: Field, v: number | string | null) => (f.unit === 's' && typeof v === 'number' ? lapTime(v) : fmt(v));
