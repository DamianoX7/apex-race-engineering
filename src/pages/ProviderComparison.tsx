// Provider comparison (APEX 0.7): a FastF1 export from this computer next to OpenF1 for the same session. The file is
// read in this page only (not stored or uploaded); OpenF1 is fetched as everywhere else in APEX.
import { useState } from 'react';
import { Upload } from 'lucide-react';
import { compareProviders, compareTelemetry, matchSession, PROVIDER_COMPARISON } from '../analysis/providerCompare.ts';
import type { Metrics } from '../analysis/realValidation.ts';
import { StatusBadge } from '../components/Engineering.tsx';
import { Async, DataTable, Notice, PageHeader, Panel, Select, Unavailable } from '../components/ui.tsx';
import { FASTF1_PARTS, parseFastF1Export, type FastF1Export } from '../data/f1/fastf1.ts';
import { openf1 } from '../data/f1/openf1.ts';
import { date, ms } from '../lib/format.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

const f = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? '—' : v.toFixed(d));
const metric = (m: Metrics | null, unit = '', d = 3) => (!m?.n ? '—' : `MAE ${f(m.mae, d)} · max ${f(m.max, d)} · bias ${f(m.bias, d)}${unit ? ` ${unit}` : ''} (n ${m.n})`);
const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)} %`);

export default function ProviderComparison() {
  const [file, setFile] = useState<{ name: string; data: FastF1Export } | null>(null);
  const [errors, setErrors] = useState<string[] | null>(null);
  return (
    <div className="space-y-3">
      <PageHeader title={tx('Provider Comparison')} subtitle={tx('OpenF1 and FastF1 for the same F1 session: coverage, sampling, timestamp alignment and differences. Neither provider is treated as correct, and their data are never merged.')} />
      <Panel title={tx('FastF1 export')}>
        <label className="flex cursor-pointer items-center gap-2 border border-dashed border-line px-3 py-3 hover:border-muted">
          <Upload size={16} className="text-cyan" aria-hidden />
          <span><span className="font-semibold">{tx('Choose a FastF1 export (.json)')}</span> <span className="text-muted">{tx('· made with scripts/fastf1/export.py; read in this page only')}</span></span>
          <input type="file" accept=".json,application/json" className="sr-only" onChange={async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const r = parseFastF1Export(await file.text());
            if (r.ok) { setFile({ name: file.name, data: r.data }); setErrors(null); } else { setFile(null); setErrors(r.errors); }
          }} />
        </label>
        {errors && <div role="alert" className="mt-2 text-[12px] text-red"><p className="font-semibold">{tx('The file was not read:')}</p><ul className="list-disc pl-5">{errors.map(e => <li key={e}>{tn(e)}</li>)}</ul></div>}
        {!file && (
          <p className="mt-2 text-[12px] text-muted"><StatusBadge status="DATA NOT AVAILABLE" /> {tx('No FastF1 data in APEX. FastF1 reads Formula 1’s live-timing feed, which since 2026 needs an F1TV subscription; with access, export a session with scripts/fastf1/export.py and choose the file here (docs/FASTF1-INTEGRATION.md).')}</p>
        )}
      </Panel>
      {file && <Loaded key={file.name + file.data.retrievedAt} x={file.data} name={file.name} />}
    </div>
  );
}

function Loaded({ x, name }: { x: FastF1Export; name: string }) {
  const data = useAsync(async () => {
    const s = matchSession(await openf1.sessions({ year: x.session.year }), x.session);
    if (!s) return null;
    const [laps, stints, weather, raceControl] = await Promise.all([openf1.laps(s.session_key), openf1.stints(s.session_key), openf1.weather(s.session_key), openf1.raceControl(s.session_key)]);
    return { session: s, cmp: compareProviders({ laps, stints, weather, raceControl }, x) };
  }, [x]);
  return (
    <>
      {x.synthetic && <Notice tone="error" title="SYNTHETIC TEST FILE" why="This export was generated from a fake session for software tests." affected="Every number on this page; none of it is evidence about real data." action={null} />}
      <Panel title={tx('Provenance')}>
        <dl className="grid gap-x-4 gap-y-1 text-[12px] sm:grid-cols-[160px_minmax(0,1fr)]">
          <dt className="text-muted">{tx('File')}</dt><dd className="num">{name}</dd>
          <dt className="text-muted">{tx('Provider')}</dt><dd>FastF1 {x.provider.version} · {tn(x.provider.upstream)} · {tx('not official, not FIA-certified')}</dd>
          <dt className="text-muted">{tx('Retrieved')}</dt><dd className="num">{date(x.retrievedAt, true)}</dd>
          <dt className="text-muted">{tx('Session')}</dt><dd>{x.session.year} {tn(x.session.event)} · {tn(x.session.name)} · {date(x.session.date, true)}</dd>
          <dt className="text-muted">{tx('Coverage')}</dt><dd className="flex flex-wrap gap-1">{FASTF1_PARTS.map(p => <span key={p} className="text-[11px]">{tx(p)} <StatusBadge status={x.coverage[p] ? 'AVAILABLE' : 'NOT AVAILABLE'} /></span>)}</dd>
          {x.notes.length > 0 && <><dt className="text-muted">{tx('Notes')}</dt><dd className="text-muted">{x.notes.map(n => <span key={n} className="block">{n}</span>)}</dd></>}
        </dl>
      </Panel>
      <Async state={data} label={tx('Fetching OpenF1 data for the same session…')}>{d => !d ? (
        <Panel title={tx('Comparison')}><Unavailable>{tx('OpenF1 has no session matching this export (same year and session name, starting within a day), so nothing is compared.')}</Unavailable></Panel>
      ) : (
        <>
          <Panel title={tx('Coverage and differences · OpenF1 session {0}', { 0: d.session.session_key })} bodyClass="p-0">
            <DataTable caption={tx('Coverage and differences')} rows={d.cmp.fields} rowKey={r => r.key}
              columns={[
                { key: 'f', label: tx('Field'), render: r => tx(r.label) },
                { key: 'o', label: 'OpenF1', render: r => r.openf1, align: 'right', mono: true },
                { key: 'x', label: 'FastF1', render: r => r.fastf1, align: 'right', mono: true },
                { key: 'b', label: tx('In both'), render: r => r.both, align: 'right', mono: true },
                { key: 'm', label: tx('Match'), render: r => r.match, align: 'right', mono: true },
                { key: 'd', label: tx('Differ'), render: r => r.differ, align: 'right', mono: true },
                { key: 'e', label: tx('FastF1 − OpenF1'), render: r => metric(r.diff, r.unit), mono: true, className: 'min-w-[220px] whitespace-normal' },
              ]} />
            <p className="px-3 py-2 text-[11px] text-muted">{tx('Counts are laps with a value. Only in FastF1: finish-line speed, deleted-lap and accuracy flags, track status per lap. Only in OpenF1: mini-sector segments. Lap start times, FastF1 − OpenF1: {0} s.', { 0: metric(d.cmp.lapStartOffset) })}</p>
          </Panel>
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel title={tx('Weather')}>
              <p className="text-[12px]">{tx('{0} OpenF1 and {1} FastF1 samples; {2} paired within 60 s.', { 0: d.cmp.weather.openf1, 1: d.cmp.weather.fastf1, 2: d.cmp.weather.paired })}</p>
              <p className="num text-[12px]">{tx('Air temperature')}: {metric(d.cmp.weather.air, '°C', 2)}</p>
              <p className="num text-[12px]">{tx('Track temperature')}: {metric(d.cmp.weather.track, '°C', 2)}</p>
              <p className="num text-[12px]">{tx('Rainfall agreement')}: {pct(d.cmp.weather.rainfallAgree)}</p>
            </Panel>
            <Panel title={tx('Track status')} bodyClass="p-0">
              <DataTable caption={tx('Track status')} rows={d.cmp.events} rowKey={e => e.kind}
                columns={[
                  { key: 'k', label: tx('Event'), render: e => tx(e.kind) },
                  { key: 'o', label: 'OpenF1', render: e => e.openf1.length, align: 'right', mono: true },
                  { key: 'x', label: 'FastF1', render: e => e.fastf1.length, align: 'right', mono: true },
                  { key: 'm', label: tx('Paired within 60 s'), render: e => e.matched, align: 'right', mono: true },
                ]} />
            </Panel>
          </div>
          <Telemetry x={x} session={d.session.session_key} />
          <Panel title={tx('Compatibility warnings')}>
            <ul className="list-disc space-y-0.5 pl-5 text-[12px]">{d.cmp.warnings.map(w => <li key={w}>{tn(w)}</li>)}</ul>
            <p className="mt-2 text-[11px] text-muted">{tx('Method {0} {1}.', { 0: PROVIDER_COMPARISON.id, 1: PROVIDER_COMPARISON.version })}</p>
          </Panel>
        </>
      )}</Async>
    </>
  );
}

function Telemetry({ x, session }: { x: FastF1Export; session: number }) {
  const [car, setCar] = useState(x.telemetry[0]?.number ?? null);
  const lap = x.telemetry.find(t => t.number === car) ?? null;
  const data = useAsync(lap && lap.samples.length ? async () => {
    const ts = lap.samples.map(s => ms(s.date));
    return compareTelemetry(await openf1.carData(session, lap.number, Math.min(...ts) - 1000, Math.max(...ts) + 1000), lap.samples);
  } : null, [session, lap]);
  return (
    <Panel title={tx('Telemetry')} actions={x.telemetry.length > 0 && <Select label={tx('Car')} value={car ?? 0} options={x.telemetry.map(t => ({ value: t.number, label: `#${t.number} · ${tx('lap {0}', { 0: t.lap })}` }))} onChange={v => setCar(+v)} />}>
      {!lap ? <Unavailable>{tx('The export has no telemetry.')}</Unavailable> : (
        <Async state={data} label={tx('Fetching OpenF1 car data…')}>{t => (
          <div className="space-y-2 text-[12px]">
            <p className="num">{tx('Samples: OpenF1 {0} ({1} Hz), FastF1 {2} ({3} Hz); {4} at the same time (±1 ms). Nearest-sample offset, FastF1 − OpenF1: {5} ms.', { 0: t.openf1.samples, 1: f(t.openf1.hz, 2), 2: t.fastf1.samples, 3: f(t.fastf1.hz, 2), 4: t.sameTime, 5: metric(t.offset, '', 0) })}</p>
            <DataTable caption={tx('Telemetry differences')} rows={t.channels} rowKey={c => c.channel}
              columns={[{ key: 'c', label: tx('Channel'), render: c => tx(c.channel) }, { key: 'd', label: tx('FastF1 − OpenF1'), render: c => metric(c.diff, c.unit, 2), mono: true, className: 'whitespace-normal' }]} />
            <p className="num">{tx('Brake on/off agreement')}: {pct(t.brakeAgree)} · {tx('DRS state agreement')}: {pct(t.drsAgree)}</p>
            <ul className="list-disc pl-5 text-muted">{t.warnings.map(w => <li key={w}>{tn(w)}</li>)}</ul>
          </div>
        )}</Async>
      )}
    </Panel>
  );
}
