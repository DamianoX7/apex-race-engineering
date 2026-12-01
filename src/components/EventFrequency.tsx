// Historical race-event frequency panels. F1 and WEC are separate: different sources, flags and samples.
import { useState } from 'react';
import { Async, DataTable, Panel, SourceNote, Tag } from './ui.tsx';
import { StatusBadge } from './Engineering.tsx';
import { NotAvailable } from './EngineeringKit.tsx';
import { Credit, useTimingFiles } from './wec/Timing.tsx';
import { countDeployments, frequency, MIN_FOR_FREQUENCY, MIN_FOR_INTERVAL, wecObserved, type Frequency, type RaceRecord } from '../analysis/eventFrequency.ts';
import { finished, openf1 } from '../data/f1/openf1.ts';
import { fingerprint } from '../lib/fingerprint.ts';
import { useAsync } from '../lib/useAsync.ts';
import { t as tx, tn } from '../i18n/index.ts';

export async function loadF1Races(sprints: boolean) {
  const [sessions, msgs, rain] = await Promise.all([openf1.raceSessions(), openf1.safetyCarMessages(), openf1.rainSamples()]);
  const counts = countDeployments(msgs.filter((m): m is typeof m & { session_key: number } => typeof m.session_key === 'number'));
  const wet = new Set(rain.map(r => r.session_key));
  const races: RaceRecord[] = sessions.filter(s => finished(s) && (sprints || s.session_name === 'Race')).map(s => ({
    session: s.session_key, circuit: s.circuit_key, circuitName: s.circuit_short_name, year: s.year, date: s.date_start.slice(0, 10), name: s.session_name,
    sc: counts.get(s.session_key)?.sc ?? 0, vsc: counts.get(s.session_key)?.vsc ?? 0, rain: wet.has(s.session_key),
  }));
  return { races, retrieved: new Date().toISOString(), dataset: (await fingerprint({ sessions: sessions.map(s => s.session_key), msgs, rain: [...wet] })).slice(0, 12) };
}

const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(0)} %`);
const ci = (x: [number, number] | null) => (x ? `${(x[0] * 100).toFixed(0)}–${(x[1] * 100).toFixed(0)} %` : '—');

function FrequencyTable({ rows }: { rows: { scope: string; f: Frequency }[] }) {
  return (
    <DataTable caption={tx('Historical Safety Car and VSC frequency')} rows={rows} rowKey={r => r.scope}
      columns={[
        { key: 's', label: tx('Sample'), render: r => tn(r.scope), className: 'whitespace-normal min-w-[140px]' },
        { key: 'n', label: tx('Races'), render: r => r.f.n, mono: true, align: 'right' },
        { key: 'p', label: tx('Period'), render: r => (r.f.from ? `${r.f.from} – ${r.f.to}` : '—'), mono: true },
        { key: 'sc', label: tx('With SC'), render: r => `${r.f.withSc} / ${r.f.n}`, mono: true, align: 'right' },
        { key: 'psc', label: tx('Share · 95 % CI'), render: r => (r.f.status === 'insufficient' ? <StatusBadge status="INSUFFICIENT DATA" /> : r.f.pSc === null ? <span className="text-muted">{tx('counts only')}</span> : `${pct(r.f.pSc)} · ${ci(r.f.ciSc)}`), mono: true, align: 'right' },
        { key: 'vsc', label: tx('With VSC'), render: r => `${r.f.withVsc} / ${r.f.n}`, mono: true, align: 'right' },
        { key: 'pvsc', label: tx('Share · 95 % CI'), render: r => (r.f.status === 'insufficient' ? <StatusBadge status="INSUFFICIENT DATA" /> : r.f.pVsc === null ? <span className="text-muted">{tx('counts only')}</span> : `${pct(r.f.pVsc)} · ${ci(r.f.ciVsc)}`), mono: true, align: 'right' },
        { key: 'd', label: tx('Deployments SC · VSC'), render: r => `${r.f.scDeployments} · ${r.f.vscDeployments}`, mono: true, align: 'right' },
      ]} />
  );
}

/** F1 Safety Car / VSC history from OpenF1 race control. With `circuitKey`, the circuit's own races come first. */
export function F1EventFrequency({ circuitKey = null, compact = false }: { circuitKey?: number | null; compact?: boolean }) {
  const [sprints, setSprints] = useState(false);
  const data = useAsync(() => loadF1Races(sprints), [sprints]);
  return (
    <Panel title={tx('Historical Safety Car and VSC frequency (F1)')} actions={<Tag kind="statistical" />} bodyClass="p-0">
      <Async state={data} label={tx('Loading race control history (3 OpenF1 requests)…')}>
        {d => {
          const here = circuitKey ? d.races.filter(r => r.circuit === circuitKey) : [];
          const rows = [
            ...(circuitKey ? [{ scope: here[0] ? `${here[0].circuitName} (this circuit)` : 'This circuit', f: frequency(here) }] : []),
            ...(compact ? [] : [{ scope: 'All circuits', f: frequency(d.races) }, { scope: 'Races with rain recorded', f: frequency(d.races.filter(r => r.rain)) }, { scope: 'Races without rain recorded', f: frequency(d.races.filter(r => !r.rain)) }]),
            ...(compact ? [{ scope: 'All circuits', f: frequency(d.races) }] : []),
          ];
          return (
            <>
              <FrequencyTable rows={rows} />
              {!compact && (
                <label className="flex items-center gap-2 px-3 pt-2 text-[12px]"><input type="checkbox" checked={sprints} onChange={e => setSprints(e.target.checked)} /> {tx('Include sprint races')}</label>
              )}
              <p className="px-3 py-2 text-[11px] text-muted">{tx('Historical frequency in this sample only, not a prediction of future races. Share and interval are shown from {0} and {1} races; with fewer, only counts. The Wilson 95 % interval treats races as independent trials with one common probability, which circuits, seasons and weather do not satisfy, so read it as indicative. Deployments are “SAFETY CAR DEPLOYED” and “VIRTUAL SAFETY CAR / VSC DEPLOYED” messages; rain = any rainfall sample during the session.', { 0: MIN_FOR_FREQUENCY, 1: MIN_FOR_INTERVAL })}</p>
              <div className="px-3 pb-2"><SourceNote source="openf1" detail={tx('sessions, race_control (SafetyCar), weather (rainfall) · dataset {0} · retrieved {1}', { 0: d.dataset, 1: d.retrieved.slice(0, 16).replace('T', ' ') })} /></div>
            </>
          );
        }}
      </Async>
    </Panel>
  );
}

/** WEC: neutralisations observed in imported timing files only; there is no documented historical WEC dataset. */
export function WecEventFrequency() {
  const files = useTimingFiles();
  const rows = files.map(f => ({ f, o: wecObserved(f.laps) }));
  const flagged = rows.filter(r => r.o.hasFlags);
  return (
    <Panel title={tx('Observed SC and FCY periods (WEC, imported timing)')} actions={<Tag kind="statistical" />} bodyClass="p-0">
      {!rows.length ? <NotAvailable reason="No WEC timing file imported. No documented historical WEC Safety Car / FCY dataset is available, so no frequency is shown." /> : (
        <>
          <DataTable caption={tx('Observed SC and FCY periods')} rows={rows} rowKey={r => r.f.datasetId ?? r.f.name}
            columns={[
              { key: 'f', label: tx('File'), render: r => r.f.name },
              { key: 'l', label: tx('Laps (car with most laps)'), render: r => r.o.laps, mono: true, align: 'right' },
              { key: 'fcy', label: tx('FCY periods'), render: r => (r.o.hasFlags ? r.o.fcy : tx('no flag column')), mono: true, align: 'right' },
              { key: 'sc', label: tx('SC periods'), render: r => (r.o.hasFlags ? r.o.sc : '—'), mono: true, align: 'right' },
            ]} />
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-[12px]">
            {flagged.length < MIN_FOR_FREQUENCY ? <><StatusBadge status="INSUFFICIENT DATA" /><span className="text-muted">{tx('{0} race file(s) with flags; at least {1} are needed before a frequency is stated.', { 0: flagged.length, 1: MIN_FOR_FREQUENCY })}</span></>
              : <span>{tx('FCY in {0} of {1} imported races; SC in {2} of {1}.', { 0: flagged.filter(r => r.o.fcy > 0).length, 1: flagged.length, 2: flagged.filter(r => r.o.sc > 0).length })}</span>}
          </div>
          <p className="px-3 pb-2 text-[11px] text-muted">{tx('Periods are runs of consecutive laps of the car with the most laps whose finish-line flag is FCY or SC. Imported files are user data (origin not verified); this is an observation, not a prediction.')}</p>
          <div className="px-3 pb-2 empty:hidden"><Credit text={files.find(f => f.credit)?.credit} /></div>
        </>
      )}
    </Panel>
  );
}
