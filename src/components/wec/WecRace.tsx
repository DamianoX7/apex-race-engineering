// WEC race analysis panels (method wec-race-analysis 1.0.0): estimated time lost in the pits, lap-time spread per
// stint and the effect of caution periods. They read any WEC lap data (imported files, or OpenWEC sessions where that integration is enabled) and no F1 code.
import { cautionImpact, pitLosses, stintDistribution, stints, type TimingFile } from '../../data/wec/timing.ts';
import { lapTime } from '../../lib/format.ts';
import { median } from '../../lib/stats.ts';
import { DataTable, Panel, Tag } from '../ui.tsx';
import { t as tx } from '../../i18n/index.ts';

const s1 = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} s`);

export function WecRacePanels({ file, car }: { file: TimingFile; car: string }) {
  const own = file.laps.filter(l => l.car === car);
  const losses = pitLosses(own), spread = stintDistribution(stints(own)), c = cautionImpact(file.laps, car);
  const lossOf = (change: boolean) => median(losses.filter(p => p.driverChange === change && !p.underCaution && p.loss !== null).map(p => p.loss!));
  return (
    <>
      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title={tx('Time lost per pit stop')} actions={<Tag kind="estimated" title={tx('ESTIMATED from lap times')} />} bodyClass="p-0">
          <DataTable caption={tx('Time lost per pit stop')} rows={losses} rowKey={p => p.lap} empty={tx('No laps crossed the line in the pit lane.')}
            columns={[
              { key: 'l', label: tx('In-lap'), render: p => p.lap, mono: true },
              { key: 'i', label: tx('In + out lap'), render: p => (p.inLap !== null && p.outLap !== null ? `${lapTime(p.inLap)} + ${lapTime(p.outLap)}` : '—'), mono: true },
              { key: 'e', label: tx('ESTIMATED loss'), render: p => s1(p.loss), mono: true, align: 'right', sort: p => p.loss },
              { key: 'c', label: tx('Driver change'), render: p => (p.driverChange ? tx('yes') : tx('no')) },
              { key: 'u', label: tx('Under caution'), render: p => (p.underCaution ? tx('yes') : tx('no')) },
            ]} />
          <p className="px-3 py-2 text-[11px] text-muted">{tx('ESTIMATED: in-lap + out-lap − 2 × the car’s median clean green-flag lap ({0}). It combines pit-lane transit, stationary time and any driver change; it is not a measured pit-lane time. Median under green: {1} with a driver change, {2} without.', { 0: lapTime(losses[0]?.reference ?? null), 1: s1(lossOf(true)), 2: s1(lossOf(false)) })}</p>
        </Panel>
        <Panel title={tx('Caution periods')} actions={<Tag kind="statistical" />}>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-y-1 text-[12px]">
            <dt>{tx('Green-flag laps (median)')}</dt><dd className="num text-right">{c.green.laps} · {lapTime(c.green.median)}</dd>
            <dt>{tx('Laps behind a caution flag at the line (median)')}</dt><dd className="num text-right">{c.caution.laps} · {lapTime(c.caution.median)}</dd>
            <dt>{tx('Pit stops under caution')}</dt><dd className="num text-right">{c.stopsUnderCaution} / {c.stops}</dd>
            <dt>{tx('ESTIMATED loss per stop: green · caution (median)')}</dt><dd className="num text-right">{s1(c.medianLossGreen)} · {s1(c.medianLossCaution)}</dd>
          </dl>
          <p className="mt-2 text-[11px] text-muted">{tx('A lap counts as caution when the flag recorded at the finish line is not green; the file or provider does not say whether it was a Safety Car or a Full Course Yellow, so they are not separated. In- and out-laps are left out of the lap medians.')}</p>
        </Panel>
      </div>
      <Panel title={tx('Lap-time spread by stint · clean laps')} actions={<Tag kind="statistical" />} bodyClass="p-0">
        <DataTable caption={tx('Lap-time spread by stint')} rows={spread} rowKey={s => s.n}
          columns={[
            { key: 'n', label: tx('Stint'), render: s => s.n, mono: true },
            { key: 'd', label: tx('Driver'), render: s => s.driver },
            { key: 'l', label: tx('Clean laps'), render: s => s.laps, mono: true, align: 'right' },
            { key: 'p10', label: 'P10', render: s => lapTime(s.p10), mono: true, align: 'right' },
            { key: 'm', label: tx('Median'), render: s => lapTime(s.median), mono: true, align: 'right' },
            { key: 'p90', label: 'P90', render: s => lapTime(s.p90), mono: true, align: 'right' },
            { key: 'iqr', label: 'IQR', render: s => s1(s.iqr), mono: true, align: 'right' },
          ]} />
        <p className="px-3 py-2 text-[11px] text-muted">{tx('Clean laps exclude out- and in-laps and caution laps. Spread mixes driver, traffic, fuel load and track evolution; tyre data is DATA NOT AVAILABLE in WEC timing, so no tyre effect is inferred.')}</p>
      </Panel>
    </>
  );
}
