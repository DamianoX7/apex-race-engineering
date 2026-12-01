// WEC timing analysis from files the user imports. Shared by the WEC timing page and the WEC branches of the tools.
import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { Upload } from 'lucide-react';
import { href, setQuery, useRoute } from '../../app/router.ts';
import { usePalette } from '../../app/theme.ts';
import { btn, btnPrimary, DataTable, Panel, Select, Tag, Unavailable } from '../ui.tsx';
import { autoMap, decodeBytes, DELIMITER_LABEL, DELIMITERS, ENCODINGS, mappingProblems, parseCsv, WEC_FIELDS, type Delimiter, type Mapping } from '../../analysis/csv.ts';
import { classPositions, driverTotals, pitStops, stints, type Stint, type TimingFile, type TimingLap } from '../../data/wec/timing.ts';
import { getProcessed, importWecFile, useDatasets, wecTimingDatasets, type Association } from '../../data/datasets.ts';
import { sessionCredit } from '../../data/wec/openwecInfo.ts';
import { wec } from '../../data/wec/dataset.ts';
import type { WecContext } from '../../analysis/validation.ts';
import { markStage } from '../../data/workflow.ts';
import { useAsync } from '../../lib/useAsync.ts';
import { StatusBadge } from '../Engineering.tsx';
import { ChartFigure } from '../ChartFigure.tsx';
import { delta, lapTime, num, raceTime } from '../../lib/format.ts';
import { linearFit, mad, median, outliers, sd } from '../../lib/stats.ts';
import { t as tx, tn } from '../../i18n/index.ts';

// Imported files come from the dataset registry: originals in IndexedDB, analysed through their processed copies.
const loaded = new Map<string, TimingFile>();
export function useTimingFiles(): TimingFile[] {
  const { metas } = useDatasets();
  const [, bump] = useState(0);
  const usable = wecTimingDatasets(metas);
  const ids = usable.map(m => m.id).join();
  useEffect(() => {
    for (const m of usable) if (!loaded.has(m.id)) getProcessed(m.id).then(f => { if (f) { loaded.set(m.id, { ...f, name: m.name, datasetId: m.id, credit: sessionCredit(m) }); bump(x => x + 1); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  return usable.map(m => loaded.get(m.id)).filter((f): f is TimingFile => !!f);
}


async function eventOptions() {
  const idx = await wec.index();
  const seasons = await Promise.all(idx.seasons.map(s => wec.season(s.season)));
  return seasons.flatMap(s => s.rounds.filter(r => r.results?.length).map(r => ({
    value: `${s.season}-${r.round}`, label: tx('{0} R{1} · {2}', { 0: s.season, 1: r.round, 2: r.name }),
    association: { season: s.season, round: r.round, label: tx('{0} R{1} {2}', { 0: s.season, 1: r.round, 2: r.name }) } as Association,
    context: { label: tx('{0} R{1} {2}', { 0: s.season, 1: r.round, 2: r.name }), cars: r.results!.map(x => x.number), classes: [...new Set(r.results!.map(x => x.class))] } as WecContext,
  }))).reverse();
}

type Preview = { name: string; bytes: Uint8Array; encoding: string; warning?: string; delimiter: Delimiter; header: string[]; rows: string[][]; mapping: Mapping };

function readPreview(name: string, bytes: Uint8Array, encoding?: string, delimiter?: Delimiter, keep?: Mapping): Preview {
  const dec = decodeBytes(bytes, encoding);
  const p = parseCsv(dec.text, delimiter);
  const auto = autoMap(p.header);
  const mapping = keep && Object.values(keep).every(c => !c || p.header.includes(c)) ? keep : auto;
  return { name, bytes, encoding: dec.encoding, warning: dec.warning, delimiter: p.delimiter, header: p.header, rows: p.rows.slice(0, 5).map(r => r.cells), mapping };
}

// The public website offers the synthetic test file, so that its WEC analyses can be tried without a timing file. The
// literal build constant keeps the file out of every other build.
const loadExample = __APEX_SITE__ ? async () => new Uint8Array(await (await fetch((await import('../../../e2e/fixtures/synthetic-timing.csv?url')).default)).arrayBuffer()) : null;

export function TimingImport() {
  const { metas, error } = useDatasets();
  const events = useAsync(eventOptions, []);
  const [event, setEvent] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const imported = metas.filter(m => m.kind === 'imported-file' && m.championship === 'wec');
  const problems = preview ? mappingProblems(preview.mapping) : [];
  const ignored = preview ? preview.header.filter(h => !Object.values(preview.mapping).includes(h)) : [];

  const doImport = async (preview: Preview) => {
    const opt = events.data?.find(o => o.value === event) ?? null;
    setBusy(true);
    try {
      const meta = await importWecFile(preview.bytes, preview.name, opt?.association ?? null, opt?.context ?? null, { encoding: preview.encoding, delimiter: preview.delimiter, mapping: preview.mapping });
      markStage('imported', 'validated');
      setMessage({ ok: meta.validation?.status !== 'INVALID', text: `${preview.name}: ${meta.validation?.status}. ${meta.validation?.errors ?? 0} error(s), ${meta.validation?.warnings ?? 0} warning(s).`, id: meta.id });
      setPreview(null);
    } catch (err) { setMessage({ ok: false, text: `${preview.name}: import failed (${(err as Error).message}). The file was not stored.` }); }
    setBusy(false);
  };

  return (
    <Panel title={tx('Import official timing')}>
      {!preview ? (
        <label className="flex cursor-pointer items-center gap-2 border border-dashed border-line px-3 py-3 hover:border-muted">
          <Upload size={16} className="text-cyan" aria-hidden />
          <span><span className="font-semibold">{tx('Choose a CSV file')}</span> <span className="text-muted">{tx('· preview and map columns before import')}</span></span>
          <input type="file" accept=".csv,.txt,text/csv" className="sr-only" onChange={async e => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setMessage(null);
            try { setPreview(readPreview(f.name, new Uint8Array(await f.arrayBuffer()))); } catch (err) { setMessage({ ok: false, text: `${f.name}: could not be read (${(err as Error).message}).` }); }
          }} />
        </label>
      ) : (
        <div className="space-y-2" aria-label={tx('Import preview of {0}', { 0: preview.name })}>
          <p className="text-[12px]"><span className="font-semibold">{tn(preview.name)}</span> <span className="text-muted">· {preview.bytes.byteLength.toLocaleString('en-GB')} {tx('bytes ·')} {tn(preview.header.length)} {tx('columns detected')}</span></p>
          {preview.warning && <p role="alert" className="text-[12px] text-orange">{tn(preview.warning)}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Select label={tx('Encoding')} value={preview.encoding} options={ENCODINGS.map(x => ({ value: x, label: x }))} onChange={v => setPreview(readPreview(preview.name, preview.bytes, v, preview.delimiter, preview.mapping))} />
            <Select<Delimiter> label={tx('Delimiter')} value={preview.delimiter} options={DELIMITERS.map(d => ({ value: d, label: DELIMITER_LABEL[d] }))} onChange={v => setPreview(readPreview(preview.name, preview.bytes, preview.encoding, v))} />
          </div>
          <div className="max-h-72 overflow-y-auto border border-line">
            <table className="w-full text-[11px]">
              <caption className="sr-only">{tx('Column mapping')}</caption>
              <thead><tr className="border-b border-line"><th className="label px-2 py-1 text-left">{tx('APEX field')}</th><th className="label px-2 py-1 text-left">{tx('File column')}</th><th className="label px-2 py-1 text-left">{tx('First value')}</th></tr></thead>
              <tbody>
                {WEC_FIELDS.map(f => {
                  const col = preview.mapping[f.key] ?? '';
                  const i = preview.header.indexOf(col);
                  return (
                    <tr key={f.key} className="border-b border-line/50">
                      <td className="px-2 py-1">{tn(f.label)}{f.required && <span className="text-orange"> *</span>}</td>
                      <td className="px-2 py-1">
                        <select aria-label={tx('Column for {0}', { 0: f.label })} className="h-7 w-full border border-line bg-panel-2 px-1" value={col}
                          onChange={e => setPreview({ ...preview, mapping: { ...preview.mapping, [f.key]: e.target.value || null } })}>
                          <option value="">{tx('— not mapped —')}</option>
                          {preview.header.map(h => <option key={h} value={h}>{tn(h)}</option>)}
                        </select>
                      </td>
                      <td className="num truncate px-2 py-1 text-muted">{i >= 0 ? preview.rows[0]?.[i] ?? '' : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {ignored.length > 0 && <p className="text-[11px] text-muted">{tx('Ignored columns:')} <span className="num">{ignored.join(', ')}</span></p>}
          <details className="text-[11px]">
            <summary className="cursor-pointer text-muted">{tx('First')} {tn(preview.rows.length)} {tx('rows')}</summary>
            <div className="mt-1 overflow-x-auto"><table className="text-[10px]"><thead><tr>{preview.header.map(h => <th key={h} className="num whitespace-nowrap px-1.5 text-left text-muted">{tn(h)}</th>)}</tr></thead>
              <tbody>{preview.rows.map((r, k) => <tr key={k}>{preview.header.map((_, j) => <td key={j} className="num whitespace-nowrap px-1.5">{r[j] ?? ''}</td>)}</tr>)}</tbody></table></div>
          </details>
          <Select label={tx('Event (optional, enables session checks)')} value={event || null} options={[{ value: '', label: tx('No event') }, ...(events.data ?? []).map(o => ({ value: o.value, label: o.label }))]} onChange={v => setEvent(v)} />
          {problems.map(m => <p key={m} role="alert" className="text-[12px] text-red">{tn(m)}</p>)}
          <div className="flex gap-2">
            <button className={btnPrimary} disabled={!!problems.length || busy} onClick={() => void doImport(preview)}>{busy ? tx('Validating…') : tx('Import and validate')}</button>
            <button className={btn} onClick={() => setPreview(null)}>{tx('Cancel')}</button>
          </div>
        </div>
      )}
      {loadExample && !preview && (
        <div className="mt-2 space-y-1">
          <button className={btnPrimary} disabled={busy} onClick={() => void loadExample().then(bytes => doImport(readPreview('synthetic-timing.csv', bytes)), (err: Error) => setMessage({ ok: false, text: `synthetic-timing.csv: import failed (${err.message}). The file was not stored.` }))}>{busy ? tx('Validating…') : tx('Load the synthetic example')}</button>
          <p className="text-[11px] text-muted">{tx('Its cars, drivers and times are invented.')}</p>
        </div>
      )}
      {message && <p role="status" className={`mt-2 text-[12px] ${message.ok ? 'text-text' : 'text-red'}`}>{tn(message.text)} {message.id && <a className="text-cyan underline" href={href('/validation', { ds: message.id })}>{tx('Validation report')}</a>}</p>}
      <ul className="mt-2 space-y-1.5 text-[12px]">
        {imported.map(m => (
          <li key={m.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block truncate">{tn(m.name)}</span>
              <span className="num text-[10px] text-muted">{m.id.slice(0, 12)} · {tn(m.records)} {tx('rows')}{m.event ? ` · ${m.event}` : ''}</span>
            </span>
            <a href={href('/validation', { ds: m.id })} className="shrink-0"><StatusBadge status={m.validation?.status ?? 'INVALID'} /></a>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">
        {tx('Files are read in your browser and stored exactly as uploaded in this browser’s IndexedDB (never uploaded)')}{error ? tx('. Storage problem: {0}; files are kept for this visit only', { 0: error }) : ''}{tx('. Compatibility: tested with synthetic files in several layouts only; no genuine Al Kamel export has been tested yet.')}
      </p>
    </Panel>
  );
}

/** Dataset, class and car chosen in the URL (ds, class, car), defaulting to the first available. */
export function useTimingSelection() {
  const list = useTimingFiles();
  const { query } = useRoute();
  const file = list.find(f => f.datasetId === query.get('ds')) ?? list[0] ?? null;
  const cls = file && query.get('class') && file.classes.includes(query.get('class')!) ? query.get('class')! : file?.classes[0] ?? '';
  const carsInClass = file ? file.cars.filter(c => !cls || file.laps.find(l => l.car === c)?.cls === cls) : [];
  const car = carsInClass.includes(query.get('car') ?? '') ? query.get('car')! : carsInClass[0] ?? null;
  return { list, file, cls, carsInClass, car };
}

/** A provider's required attribution, always in its own English words. */
export const Credit = ({ text }: { text?: string }) => (text ? <p lang="en" className="text-[11px] text-muted">{text}</p> : null);

export function TimingPickers() {
  const { list, file, cls, carsInClass, car } = useTimingSelection();
  if (!file) return null;
  const label = (c: string) => { const l = file.laps.find(x => x.car === c); return `#${c}${l?.team ? ` · ${l.team}` : ''}`; };
  return (
    <div className="space-y-2">
      {list.length > 1 && <Select label={tx('Dataset')} value={file.datasetId ?? null} options={list.map(f => ({ value: f.datasetId!, label: f.name }))} onChange={v => setQuery({ ds: v, car: null, class: null })} />}
      {file.classes.length > 0 && <Select label={tx('Class')} value={cls} options={file.classes.map(c => ({ value: c, label: c }))} onChange={v => setQuery({ class: v, car: null })} />}
      <Select label={tx('Car')} value={car} options={carsInClass.map(c => ({ value: c, label: label(c) }))} onChange={v => setQuery({ car: v })} />
      <Credit text={file.credit} />
    </div>
  );
}

const median2 = (laps: TimingLap[]) => median(laps.map(l => l.time!));

export function DriverTable({ file, car }: { file: TimingFile; car: string }) {
  const laps = file.laps.filter(l => l.car === car);
  const st = useMemo(() => stints(laps), [laps]);
  const totals = driverTotals(laps, st);
  const total = totals.reduce((a, t) => a + t.drivingTime, 0);
  const clean = (driver: string) => st.filter(s => s.driver === driver).flatMap(s => s.clean);
  return (
    <DataTable
      caption={tx('Drivers')}
      rows={totals}
      rowKey={t => t.driver}
      columns={[
        { key: 'd', label: tx('Driver'), render: t => t.driver },
        { key: 'l', label: tx('Laps'), render: t => t.laps, mono: true, align: 'right', sort: t => t.laps },
        { key: 't', label: tx('Driving time'), render: t => raceTime(t.drivingTime), mono: true, align: 'right', sort: t => t.drivingTime },
        { key: 'p', label: tx('Share'), render: t => `${((t.drivingTime / (total || 1)) * 100).toFixed(1)} %`, mono: true, align: 'right' },
        { key: 's', label: tx('Stints'), render: t => t.stints, mono: true, align: 'right' },
        { key: 'b', label: tx('Best'), render: t => lapTime(t.best), mono: true, align: 'right', sort: t => t.best },
        { key: 'm', label: tx('Median clean'), render: t => lapTime(median2(clean(t.driver))), mono: true, align: 'right' },
        { key: 'sd', label: tx('SD clean'), render: t => num(sd(clean(t.driver).map(l => l.time!)), 3, ' s'), mono: true, align: 'right' },
      ]}
    />
  );
}

export function StintTable({ file, car }: { file: TimingFile; car: string }) {
  const st = useMemo(() => stints(file.laps.filter(l => l.car === car)), [file, car]);
  return (
    <DataTable<Stint>
      caption={tx('Stints')}
      rows={st}
      rowKey={s => s.n}
      columns={[
        { key: 'n', label: tx('Stint'), render: s => s.n, mono: true },
        { key: 'd', label: tx('Driver'), render: s => s.driver },
        { key: 'a', label: tx('Start'), render: s => raceTime(s.start), mono: true, align: 'right' },
        { key: 'e', label: tx('End'), render: s => raceTime(s.end), mono: true, align: 'right' },
        { key: 'l', label: tx('Laps'), render: s => `${s.laps.length} (${s.startLap}–${s.endLap})`, mono: true, align: 'right' },
        { key: 't', label: tx('Tyre'), render: () => <span className="text-muted">{tx('not in timing data')}</span> },
        { key: 'u', label: tx('Duration'), render: s => raceTime(s.duration), mono: true, align: 'right' },
        { key: 'v', label: tx('Avg clean'), render: s => lapTime(s.clean.length ? s.clean.reduce((a, l) => a + l.time!, 0) / s.clean.length : null), mono: true, align: 'right' },
        { key: 'b', label: tx('Best'), render: s => lapTime(s.best), mono: true, align: 'right' },
        { key: 'm', label: tx('Median clean'), render: s => lapTime(s.clean.length ? median2(s.clean) : null), mono: true, align: 'right' },
        { key: 'sd', label: tx('SD clean'), render: s => (s.clean.length >= 3 ? `${sd(s.clean.map(l => l.time!))!.toFixed(2)} s` : '—'), mono: true, align: 'right' },
      ]}
    />
  );
}

export function PitTable({ file, car }: { file: TimingFile; car: string }) {
  const stops = pitStops(file.laps.filter(l => l.car === car));
  const times = (change: boolean) => stops.filter(s => s.driverChange === change && s.duration !== null).map(s => s.duration!);
  const group = (change: boolean) => { const t = times(change); return t.length ? tx('{0} stops, median {1} s, SD {2}', { 0: t.length, 1: (median(t) ?? 0).toFixed(1), 2: t.length >= 3 ? `${sd(t)!.toFixed(1)} s` : tx('n/a (fewer than 3)') }) : tx('none'); };
  return (
    <>
    <DataTable
      caption={tx('Pit stops')}
      rows={stops}
      rowKey={s => s.lap}
      empty={tx('No laps crossed the line in the pit lane.')}
      columns={[
        { key: 'l', label: tx('In-lap'), render: s => s.lap, mono: true },
        { key: 'd', label: tx('Pit-lane time'), render: s => lapTime(s.duration), mono: true, align: 'right', sort: s => s.duration },
        { key: 'c', label: tx('Driver change'), render: s => (s.driverChange ? `${s.driverIn} → ${s.driverOut}` : 'no') },
      ]}
    />
    {stops.length > 0 && <div className="space-y-0.5 px-3 py-2 text-[11px]">
      <p>{tx('Pit-lane time with a driver change: {0}. Without: {1}.', { 0: group(true), 1: group(false) })}</p>
      <p className="text-muted">{tx('Stationary time, refuelling and tyre-service durations are DATA NOT AVAILABLE in timing files: only pit-lane time is recorded, and a stop can combine fuel, tyres, a driver change and repairs. WEC stops follow WEC rules and are never compared with F1 stops.')}</p>
    </div>}
    </>
  );
}

/** Lap time by lap for one car, coloured by driver; cautions and pit laps hollow. */
export function WecLapChart({ file, car }: { file: TimingFile; car: string }) {
  const C = usePalette();
  const laps = file.laps.filter(l => l.car === car && l.time !== null);
  const st = stints(laps);
  const clean = new Set(st.flatMap(s => s.clean));
  const drivers = [...new Set(laps.map(l => l.driver))];
  const med = median([...clean].map(l => l.time!)) ?? 0;
  const title = tx('Lap time by lap for car {0}, by driver', { 0: car });
  return (
    <ChartFigure title={title} rows={laps.map(l => ({ lap: l.lap, driver: l.driver, time: l.time, clean: clean.has(l) ? 'yes' : 'no' }))}
      columns={[{ key: 'lap', label: 'Lap' }, { key: 'driver', label: 'Driver' }, { key: 'time', label: 'Lap time', unit: 'min:s', kind: 'measured', format: lapTime }, { key: 'clean', label: 'Clean lap', kind: 'derived' }]}>
    <ResponsiveContainer width="100%" height={260}>
      <ScatterChart title={title} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
        <XAxis dataKey="lap" type="number" name="Lap" tick={{ fill: C.muted }} stroke={C.grid} allowDecimals={false} />
        <YAxis dataKey="time" type="number" name="Lap time" domain={['dataMin - 0.5', med + 8]} allowDataOverflow tick={{ fill: C.muted }} stroke={C.grid} width={56} tickFormatter={v => lapTime(v)} />
        <ZAxis range={[24, 24]} />
        <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={(v, n) => (n === 'Lap time' ? lapTime(Number(v)) : v)} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        {drivers.map((d, i) => <Scatter key={d} name={d} fill={C.series[i % C.series.length]} data={laps.filter(l => l.driver === d && clean.has(l)).map(l => ({ lap: l.lap, time: l.time }))} isAnimationActive={false} />)}
        <Scatter name={tx('Out/in-lap or caution')} fill="none" stroke={C.muted} data={laps.filter(l => !clean.has(l)).map(l => ({ lap: l.lap, time: l.time }))} isAnimationActive={false} />
      </ScatterChart>
    </ResponsiveContainer>
    </ChartFigure>
  );
}

/** Per-driver consistency on clean laps, with outliers removed by modified z-score. */
export function ConsistencyTable({ file, car }: { file: TimingFile; car: string }) {
  const st = stints(file.laps.filter(l => l.car === car));
  const drivers = [...new Set(st.map(s => s.driver))];
  const rows = drivers.map(d => {
    const t = st.filter(s => s.driver === d).flatMap(s => s.clean).map(l => l.time!);
    const flags = outliers(t), kept = t.filter((_, i) => !flags[i]);
    return { d, n: kept.length, out: t.length - kept.length, best: kept.length ? Math.min(...kept) : null, med: median(kept), sd: sd(kept), mad: mad(kept) };
  });
  return (
    <DataTable caption={tx('Driver consistency')} rows={rows} rowKey={r => r.d}
      columns={[
        { key: 'd', label: tx('Driver'), render: r => r.d },
        { key: 'n', label: tx('Clean laps'), render: r => `${r.n}${r.out ? ` (+${r.out} outliers)` : ''}`, mono: true, align: 'right' },
        { key: 'b', label: tx('Best'), render: r => lapTime(r.best), mono: true, align: 'right', sort: r => r.best },
        { key: 'm', label: tx('Median'), render: r => lapTime(r.med), mono: true, align: 'right', sort: r => r.med },
        { key: 's', label: tx('SD'), render: r => num(r.sd, 3, ' s'), mono: true, align: 'right', sort: r => r.sd },
        { key: 'a', label: tx('MAD'), render: r => num(r.mad, 3, ' s'), mono: true, align: 'right', sort: r => r.mad },
      ]} />
  );
}

/** Lap time against laps into the stint, with a least-squares slope per stint. */
export function StintTrend({ file, car }: { file: TimingFile; car: string }) {
  const C = usePalette();
  const st = stints(file.laps.filter(l => l.car === car)).filter(s => s.clean.length >= 4);
  if (!st.length) return <Unavailable>{tx('No stint has four clean laps.')}</Unavailable>;
  return (
    <>
      <ChartFigure title={tx('Lap time against laps into the stint, with fitted slopes')}
        rows={st.flatMap(s => s.clean.map(l => ({ stint: s.n, driver: s.driver, k: l.lap - s.startLap + 1, lap: l.lap, time: l.time })))}
        columns={[{ key: 'stint', label: 'Stint' }, { key: 'driver', label: 'Driver' }, { key: 'k', label: 'Lap in stint' }, { key: 'lap', label: 'Lap' }, { key: 'time', label: 'Lap time', unit: 'min:s', kind: 'measured', format: lapTime }]}
        note="Fitted slopes per stint are in the Stint trends table.">
      <ResponsiveContainer width="100%" height={240}>
        <ScatterChart title={tx('Lap time against laps into the stint, with fitted slopes')} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
          <XAxis dataKey="k" type="number" name="Lap in stint" tick={{ fill: C.muted }} stroke={C.grid} allowDecimals={false} />
          <YAxis dataKey="time" type="number" name="Lap time" domain={['auto', 'auto']} tick={{ fill: C.muted }} stroke={C.grid} width={56} tickFormatter={v => lapTime(v)} />
          <ZAxis range={[22, 22]} />
          <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} formatter={(v, n) => (n === 'Lap time' ? lapTime(Number(v)) : v)} />
          {st.map((s, i) => <Scatter key={s.n} name={`Stint ${s.n}`} fill={C.series[i % C.series.length]} data={s.clean.map(l => ({ k: l.lap - s.startLap + 1, time: l.time }))} isAnimationActive={false} />)}
        </ScatterChart>
      </ResponsiveContainer>
      </ChartFigure>
      <DataTable caption={tx('Stint trends')} rows={st} rowKey={s => s.n}
        columns={[
          { key: 'n', label: tx('Stint'), render: s => s.n, mono: true },
          { key: 'd', label: tx('Driver'), render: s => s.driver },
          { key: 'c', label: tx('Clean laps'), render: s => s.clean.length, mono: true, align: 'right' },
          { key: 'm', label: tx('Median'), render: s => lapTime(median(s.clean.map(l => l.time!))), mono: true, align: 'right' },
          { key: 'k', label: tx('Trend s/lap'), render: s => { const f = linearFit(s.clean.map(l => l.lap - s.startLap), s.clean.map(l => l.time!)); return f ? delta(f.slope) : '—'; }, mono: true, align: 'right' },
        ]} />
      <p className="mt-2 text-[11px] text-muted"><Tag kind="statistical" /> {tx('The trend mixes tyre wear, fuel burn, traffic and track evolution. Tyre compounds and changes are not in the timing data, so this is not attributed to tyres alone.')}</p>
    </>
  );
}

/** Position in class over race time for every car of the class (needs ELAPSED). */
export function ClassProgress({ file, cls, cars }: { file: TimingFile; cls: string; cars: string[] }) {
  const C = usePalette();
  const data = useMemo(() => {
    if (!file.hasElapsed) return null;
    const end = Math.max(...file.laps.map(l => l.elapsed ?? 0));
    return classPositions(file.laps, cars, Math.max(60, Math.round(end / 60))).map(p => ({ h: +(p.t / 3600).toFixed(3), ...p.pos }));
  }, [file, cars]);
  if (!data) return <Unavailable>{tx('The file has no ELAPSED column, so positions over time can’t be derived.')}</Unavailable>;
  return (
    <ChartFigure title={tx('Position in class over race time')} rows={data}
      columns={[{ key: 'h', label: 'Race time', unit: 'h', format: v => v.toFixed(2) }, ...cars.map(c => ({ key: c, label: `#${c}`, unit: 'position in class', kind: 'derived' as const }))]}>
    <ResponsiveContainer width="100%" height={280}>
      <LineChart title={tx('Position in class over race time')} data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
        <XAxis dataKey="h" type="number" domain={['dataMin', 'dataMax']} tick={{ fill: C.muted }} stroke={C.grid} tickFormatter={v => `${Number(v).toFixed(1)} h`} />
        <YAxis reversed allowDecimals={false} domain={[1, cars.length]} tick={{ fill: C.muted }} stroke={C.grid} width={28} />
        <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.grid}` }} labelFormatter={v => `${Number(v).toFixed(2)} h`} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        {cars.map((c, i) => <Line key={c} dataKey={c} name={`#${c}`} stroke={C.series[i % C.series.length]} dot={false} isAnimationActive={false} strokeWidth={1.4} type="stepAfter" connectNulls />)}
      </LineChart>
      <span className="sr-only">{tx('Class')} {tn(cls)} {tx('positions over time')}</span>
    </ResponsiveContainer>
    </ChartFigure>
  );
}
