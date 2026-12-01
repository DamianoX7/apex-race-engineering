// WEC branches of the shared engineering tools, driven by imported official timing files.
import { ChampionshipSwitch, ToolLayout, WecUnavailable } from '../ToolKit.tsx';
import { Panel } from '../ui.tsx';
import { ConsistencyTable, StintTrend, TimingImport, TimingPickers, useTimingSelection, WecLapChart } from './Timing.tsx';
import { t as tx } from '../../i18n/index.ts';

function WecTool({ title, children }: { title: string; children: (file: NonNullable<ReturnType<typeof useTimingSelection>['file']>, car: string) => React.ReactNode }) {
  const { file, car } = useTimingSelection();
  return (
    <ToolLayout
      left={<><ChampionshipSwitch />{file ? <TimingPickers /> : null}<TimingImport /></>}
      center={file && car ? children(file, car) : <Panel title={title}><WecUnavailable what={tx('lap timing')} /></Panel>}
    />
  );
}

export function WecLapAnalysis() {
  return (
    <WecTool title={tx('Lap times')}>
      {(file, car) => (
        <>
          <Panel title={tx('Lap times · #{0}', { 0: car })}><WecLapChart file={file} car={car} /></Panel>
          <Panel title={tx('Consistency by driver · clean laps')} bodyClass="p-0"><ConsistencyTable file={file} car={car} /></Panel>
        </>
      )}
    </WecTool>
  );
}

export function WecTyres() {
  return (
    <WecTool title={tx('Tyres')}>
      {(file, car) => <Panel title={tx('Stint pace trend · #{0}', { 0: car })}><StintTrend file={file} car={car} /></Panel>}
    </WecTool>
  );
}
