// Shown by the public website in place of every page that needs F1 data.
import { href } from '../app/router.ts';
import { PageHeader, Panel } from '../components/ui.tsx';
import { t as tx } from '../i18n/index.ts';
import { F1_GUIDELINES_URL, REPO_URL } from '../lib/site.ts';

const link = 'text-cyan underline';

export function F1Notice() {
  return (
    <div className="max-w-3xl space-y-3 text-[13px]">
      <PageHeader title={tx('F1 tools are not part of this website')} subtitle={tx('This website loads no F1 data.')} />
      <Panel title={tx('Why')}>
        <p>{tx('Formula 1’s guidelines say that its results and timing data cannot be used in apps, and they do not accept educational use on websites. So this website has no F1 results, timing or telemetry, and it sends no request to F1 data providers.')}</p>
        <p className="mt-2"><a className={link} href={F1_GUIDELINES_URL} target="_blank" rel="noreferrer">{tx('Formula 1’s guidelines')}</a></p>
      </Panel>
      <Panel title={tx('In the source code')}>
        <p>{tx('The source code has F1 tools for telemetry, lap times, tyres, tracks, corners, driver comparison, strategy and a performance index. They load data only when you run APEX on your own computer, for private, non-commercial learning. Whether even that needs permission is for Formula 1 to say.')}</p>
        <p className="mt-2"><a className={link} href={`${REPO_URL}#using-f1-data`} target="_blank" rel="noreferrer">{tx('How F1 data may be used')}</a></p>
      </Panel>
      <Panel title={tx('On this website')}>
        <ul className="list-disc space-y-1 pl-4">
          <li><a className={link} href={href('/wec')}>{tx('WEC calendars, classifications and standings')}</a></li>
          <li><a className={link} href={href('/wec/timing')}>{tx('WEC timing analysis, with a synthetic example')}</a></li>
          <li><a className={link} href={href('/tools/strategy')}>{tx('WEC strategy scenarios')}</a></li>
        </ul>
      </Panel>
    </div>
  );
}
