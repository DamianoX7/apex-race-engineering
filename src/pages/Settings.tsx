import { useSyncExternalStore } from 'react';
import { setTheme, useTheme, type Theme } from '../app/theme.ts';
import { DataTable, PageHeader, Panel, Select } from '../components/ui.tsx';
import { CANONICAL, setUnits, useUnits } from '../lib/units.ts';
import { getStatus, SOURCES, subscribeStatus, type SourceId } from '../lib/fetcher.ts';
import { clock } from '../lib/format.ts';
import { useReports } from '../data/reports.ts';
import { useDatasets } from '../data/datasets.ts';
import { useConfigs } from '../data/configs.ts';
import { href } from '../app/router.ts';
import { setLang, t as tx, useLang, type Lang, tn } from '../i18n/index.ts';

export default function Settings() {
  const theme = useTheme();
  const lang = useLang();
  const status = useSyncExternalStore(subscribeStatus, getStatus);
  const reports = useReports();
  const { metas } = useDatasets();
  const configs = useConfigs();
  const units = useUnits();
  return (
    <div className="max-w-4xl space-y-3">
      <PageHeader title={tx('Settings')} subtitle={tx('Interface preferences and data stored in this browser.')} />
      <Panel title={tx('Theme')}>
        <fieldset className="flex gap-4">
          <legend className="sr-only">{tx('Theme')}</legend>
          {(['dark', 'light'] as Theme[]).map(t => (
            <label key={t} className="flex items-center gap-2 capitalize">
              <input type="radio" name="theme" checked={theme === t} onChange={() => setTheme(t)} className="accent-[var(--color-lime)]" />
              {tx(t)}
            </label>
          ))}
        </fieldset>
        <p className="mt-2 text-[12px] text-muted">{tx('Reports always print on a light page.')}</p>
      </Panel>
      <Panel title={tx('Language')}>
        <fieldset className="flex gap-4">
          <legend className="sr-only">{tx('Language')}</legend>
          {([['en', 'English'], ['ko', '한국어']] as [Lang, string][]).map(([v, name]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="lang" checked={lang === v} onChange={() => setLang(v)} className="accent-[var(--color-lime)]" />
              {tn(name)}
            </label>
          ))}
        </fieldset>
        <p className="mt-2 text-[12px] text-muted">{tx('Names, events and messages from data sources stay as published.')}</p>
      </Panel>
      <Panel title={tx('Units')}>
        <div className="grid gap-3 sm:grid-cols-4">
          <Select label={tx('Speed')} value={units.speed} options={[{ value: 'kmh', label: tx('km/h') }, { value: 'mph', label: tx('mph') }]} onChange={v => setUnits({ speed: v })} />
          <Select label={tx('Distance')} value={units.distance} options={[{ value: 'm', label: tx('metres') }, { value: 'ft', label: tx('feet') }]} onChange={v => setUnits({ distance: v })} />
          <Select label={tx('Temperature')} value={units.temperature} options={[{ value: 'c', label: tx('°C') }, { value: 'f', label: tx('°F') }]} onChange={v => setUnits({ temperature: v })} />
          <Select label={tx('Lap and sector times')} value={units.time} options={[{ value: 'clock', label: tx('m:ss.sss') }, { value: 'seconds', label: tx('seconds') }]} onChange={v => setUnits({ time: v })} />
        </div>
        <p className="mt-2 text-[12px] text-muted">{tx('Values are stored in canonical units (speed')} {tn(CANONICAL.speed)}{tx(', distance')} {tn(CANONICAL.distance)}{tx(', temperature')} {tn(CANONICAL.temperature)}{tx(', time')} {tn(CANONICAL.time)}{tx(') exactly as the sources give them, and converted only for display. Values without a known source unit are never converted. Race durations always show as h:mm:ss; text written into reports keeps canonical units. Fuel and energy are not measured by any source, so no conversion is offered.')}</p>
      </Panel>
      <Panel title={tx('Stored data')}>
        <p className="text-[12px]">{tn(reports.length)} {tx('reports,')} {tn(configs.length)} {tx('configurations and')} {tn(metas.length)} {tx('datasets are stored in this browser only.')} <a className="text-cyan underline" href={href('/storage')}>{tx('Storage & Backup')}</a> {tx('shows usage, creates backups, restores them and deletes data safely.')}</p>
      </Panel>
      <Panel title={tx('Requests this visit')} bodyClass="p-0">
        <DataTable
          caption={tx('Requests per data source')}
          rows={Object.keys(SOURCES) as SourceId[]}
          rowKey={id => id}
          columns={[
            { key: 'n', label: tx('Source'), render: id => SOURCES[id].name },
            { key: 'r', label: tx('Responses'), render: id => status[id].requests, align: 'right', mono: true },
            { key: 's', label: tx('State'), render: id => ({ idle: 'Not requested', ok: 'Responding', error: `Error: ${status[id].error}` })[status[id].state] },
            { key: 't', label: tx('Last success'), render: id => clock(status[id].lastOk), mono: true },
          ]}
        />
      </Panel>
    </div>
  );
}
