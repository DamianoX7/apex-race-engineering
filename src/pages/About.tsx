import type { ReactNode } from 'react';
import { PageHeader, Panel, Tag, type DataKind } from '../components/ui.tsx';
import { SOURCES, type SourceId } from '../lib/fetcher.ts';
import { t as tx, tn } from '../i18n/index.ts';

const KINDS: [DataKind, string][] = [
  ['measured', 'Recorded by timing or telemetry systems and passed through unchanged (lap and sector times, speed, throttle, brake, RPM, gear, positions).'],
  ['derived', 'Calculated directly from measured data with a documented formula (distance from speed, time delta, stint length, driving time).'],
  ['estimated', 'Inferred from indirect evidence and wrong in known ways (a braking point from the speed trace, WEC time lost per stop from lap times). Never a measurement.'],
  ['statistical', 'A summary or model of measured data (mean, median, SD, MAD, trends, outliers, degradation slopes).'],
  ['simulated', 'Output of the strategy simulator from your parameters. Never an actual result.'],
  ['note', 'Text written by an engineer in a report.'],
  ['demo', 'Not real data. The application does not ship any; the label exists so it can never be confused with real data.'],
];

const METHODS: [string, ReactNode][] = [
  ['Distance', 'OpenF1 car data has no distance channel. Distance is integrated from speed with the trapezoidal rule over each lap’s samples (about 3.7 Hz). Integrated laps differ by a few metres, so a comparison lap is scaled to the reference lap’s length before alignment.'],
  ['Lap alignment and resampling', 'Both laps are resampled onto a common 5 m distance grid by linear interpolation; gear uses the previous sample. A lap is cut from the car data between its timed start and start + lap time. Laps without a recorded lap time are never aligned.'],
  ['Time delta', 'Elapsed time of the comparison lap minus the reference lap at each grid point. Positive values mean the comparison lap is behind. The final delta matches the difference of the integrated lap times, which can differ from the official lap-time difference by a few hundredths.'],
  ['Clean laps', 'Statistics exclude lap 1, pit out-laps, in-laps (the lap before an out-lap), laps without a time, and laps that overlap Safety Car or Virtual Safety Car periods from race control.'],
  ['Consistency', 'Sample standard deviation (n − 1); median absolute deviation (unscaled); trend is the least-squares slope in seconds per lap; outliers have a modified z-score |x − median| / (1.4826 · MAD) above 3.'],
  ['Tyre degradation', 'Least-squares slope of lap time against tyre age within a stint, on clean laps. Fuel burn makes laps faster as a stint goes on; an optional fuel correction adds back an assumed gain per lap. Traffic and track evolution are not modelled and are listed as caveats with every slope.'],
  ['F1 strategy model', 'Lap time = base pace + compound offset + degradation × tyre age − fuel gain × lap number. Each stop adds the pit-loss time. Parameters come from the selected race’s stint fits or are entered by hand; every value used is printed with the result.'],
  ['WEC strategy model', 'Stints of a set number of laps at each driver’s lap time; each stop adds refuelling/tyre time and a driver change adds its own time; the race ends when the duration runs out. Regulation limits (drive times, tyre allocation) are entered from the event’s regulations, not assumed.'],
  ['WEC timing import', 'Official Al Kamel “Analysis” CSV files are parsed in the browser. A stint ends when a lap crosses the line in the pit lane or the driver changes. Driving time is the sum of that driver’s lap times.'],
];

export default function About() {
  return (
    <div className="max-w-4xl space-y-3">
      <PageHeader title={tx('About APEX Engineering')} subtitle={tx('An unofficial engineering and analytics workspace for Formula 1 and the FIA WEC.')} />
      <Panel title={tx('Purpose')}>
        <p>{tx('APEX Engineering analyses published timing, telemetry and classification data the way a race or performance engineer would. It is not affiliated with Formula 1, the FIA, the FIA WEC, the ACO, any team or any data provider. Formula 1 and WEC are separate environments: they share analysis tools, never championship rules, standings or results.')}</p>
      </Panel>
      <Panel title={tx('Data sources')}>
        <ul className="space-y-2">
          {(Object.keys(SOURCES) as SourceId[]).map(id => (
            <li key={id}>
              <a className="font-semibold hover:text-cyan hover:underline" href={SOURCES[id].url} target="_blank" rel="noreferrer">{tn(SOURCES[id].name)}</a>
              <span className="text-muted"> · {tn(SOURCES[id].licence)}</span>
              <p className="text-[12px] text-muted">{tn(SOURCES[id].covers)}</p>
            </li>
          ))}
          <li>
            <span className="font-semibold">{tx('Imported WEC timing')}</span><span className="text-muted"> {tx('· files you supply')}</span>
            <p className="text-[12px] text-muted">{tx('Official timing CSV files downloaded by you from the series’ timing provider. They are read in your browser and never uploaded anywhere.')}</p>
          </li>
        </ul>
      </Panel>
      <Panel title={tx('Data classification')}>
        <dl className="space-y-2">
          {KINDS.map(([k, text]) => (
            <div key={k} className="grid gap-2 sm:grid-cols-[110px_1fr]">
              <dt><Tag kind={k} /></dt>
              <dd className="text-muted">{tn(text)}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title={tx('Calculation methods')}>
        <dl className="space-y-3">
          {METHODS.map(([t, text]) => (
            <div key={t}>
              <dt className="font-semibold">{tn(t)}</dt>
              <dd className="text-muted">{tn(text)}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
