import { lazy, Suspense, type ReactNode } from 'react';
import { Shell } from './app/Shell.tsx';
import { href, match, useRoute } from './app/router.ts';
import { Loading, Unavailable } from './components/ui.tsx';
import Home from './pages/Home.tsx';
import { t as tx, useLang } from './i18n/index.ts';
import './storage/cloud.ts'; // storage mode and automatic synchronisation (idle in LOCAL ONLY mode)

const F1Dashboard = lazy(() => import('./pages/f1/F1Dashboard.tsx'));
const F1Session = lazy(() => import('./pages/f1/F1Session.tsx'));
const Telemetry = lazy(() => import('./pages/tools/Telemetry.tsx'));
const LapAnalysis = lazy(() => import('./pages/tools/LapAnalysis.tsx'));
const Tyres = lazy(() => import('./pages/tools/Tyres.tsx'));
const Track = lazy(() => import('./pages/tools/Track.tsx'));
const WecDashboard = lazy(() => import('./pages/wec/WecDashboard.tsx'));
const WecTiming = lazy(() => import('./pages/wec/WecTiming.tsx'));
const Strategy = lazy(() => import('./pages/tools/Strategy.tsx'));
const Corners = lazy(() => import('./pages/tools/Corners.tsx'));
const DriverStyle = lazy(() => import('./pages/tools/DriverStyle.tsx'));
const PerfIndex = lazy(() => import('./pages/tools/PerfIndex.tsx'));
const History = lazy(() => import('./pages/History.tsx'));
const ReportsList = lazy(() => import('./pages/Reports.tsx').then(m => ({ default: m.ReportsList })));
const ReportView = lazy(() => import('./pages/Reports.tsx').then(m => ({ default: m.ReportView })));
const lib = () => import('./pages/Library.tsx');
const Archive = lazy(() => lib().then(m => ({ default: m.Archive })));
const Circuits = lazy(() => lib().then(m => ({ default: m.Circuits })));
const Drivers = lazy(() => lib().then(m => ({ default: m.Drivers })));
const Teams = lazy(() => lib().then(m => ({ default: m.Teams })));
const Validation = lazy(() => import('./pages/Validation.tsx'));
const Configs = lazy(() => import('./pages/Configs.tsx'));
const Compare = lazy(() => import('./pages/Compare.tsx'));
const ProviderComparison = lazy(() => import('./pages/ProviderComparison.tsx'));
const Models = lazy(() => import('./pages/Models.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Storage = lazy(() => import('./pages/Storage.tsx'));
const SyncHistory = lazy(() => import('./pages/SyncHistory.tsx'));
const ModelValidation = lazy(() => import('./pages/ModelValidation.tsx'));
const About = lazy(() => import('./pages/About.tsx'));

const ROUTES: [string, (params: Record<string, string>) => ReactNode][] = [
  ['/', () => <Home />],
  ['/f1', () => <F1Dashboard />],
  ['/f1/session/:key', p => <F1Session sessionKey={+p.key} />],
  ['/tools/telemetry', () => <Telemetry />],
  ['/tools/laps', () => <LapAnalysis />],
  ['/tools/tyres', () => <Tyres />],
  ['/tools/track', () => <Track />],
  ['/wec', () => <WecDashboard />],
  ['/wec/timing', () => <WecTiming />],
  ['/tools/strategy', () => <Strategy />],
  ['/tools/corners', () => <Corners />],
  ['/tools/driver-style', () => <DriverStyle />],
  ['/tools/index', () => <PerfIndex />],
  ['/analysis/history', () => <History />],
  ['/reports', () => <ReportsList />],
  ['/reports/:id', p => <ReportView id={p.id} />],
  ['/library/archive', () => <Archive />],
  ['/library/circuits', () => <Circuits />],
  ['/library/drivers', () => <Drivers />],
  ['/library/teams', () => <Teams />],
  ['/validation', () => <Validation />],
  ['/validation/models', () => <ModelValidation />],
  ['/configs', () => <Configs />],
  ['/compare', () => <Compare />],
  ['/compare/providers', () => <ProviderComparison />],
  ['/documentation/models', () => <Models />],
  ['/models', () => <Models />],
  ['/settings', () => <Settings />],
  ['/storage', () => <Storage />],
  ['/settings/storage', () => <Storage />],
  ['/settings/sync', () => <SyncHistory />],
  ['/about', () => <About />],
];

export function App() {
  const { path } = useRoute();
  const lang = useLang();
  let page: ReactNode = <Unavailable>{tx('Page not found.')} <a className="text-cyan underline" href={href('/')}>{tx('Back to Home')}</a></Unavailable>;
  for (const [pattern, render] of ROUTES) {
    const params = match(pattern, path);
    if (params) { page = render(params); break; }
  }
  // Remount on language change so every string is re-translated.
  return <Shell key={lang}><Suspense fallback={<Loading label={tx('Loading module…')} />}>{page}</Suspense></Shell>;
}
