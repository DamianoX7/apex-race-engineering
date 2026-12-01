import { lazy, Suspense, type ReactNode } from 'react';
import { Shell } from './app/Shell.tsx';
import { href, match, useRoute } from './app/router.ts';
import { Loading, Unavailable } from './components/ui.tsx';
import { F1Notice } from './pages/F1Notice.tsx';
import Home from './pages/Home.tsx';
import { t as tx, useLang } from './i18n/index.ts';
import './storage/cloud.ts'; // storage mode and automatic synchronisation (idle in LOCAL ONLY mode)

// The public website shows a notice instead of the pages that need F1 data. The literal build constant at each
// import lets the bundler leave those pages out.
const F1Dashboard = __APEX_SITE__ ? null : lazy(() => import('./pages/f1/F1Dashboard.tsx'));
const F1Session = __APEX_SITE__ ? null : lazy(() => import('./pages/f1/F1Session.tsx'));
const Telemetry = __APEX_SITE__ ? null : lazy(() => import('./pages/tools/Telemetry.tsx'));
const LapAnalysis = lazy(() => import('./pages/tools/LapAnalysis.tsx'));
const Tyres = lazy(() => import('./pages/tools/Tyres.tsx'));
const Track = __APEX_SITE__ ? null : lazy(() => import('./pages/tools/Track.tsx'));
const WecDashboard = lazy(() => import('./pages/wec/WecDashboard.tsx'));
const WecTiming = lazy(() => import('./pages/wec/WecTiming.tsx'));
const Strategy = lazy(() => import('./pages/tools/Strategy.tsx'));
const Corners = __APEX_SITE__ ? null : lazy(() => import('./pages/tools/Corners.tsx'));
const DriverStyle = __APEX_SITE__ ? null : lazy(() => import('./pages/tools/DriverStyle.tsx'));
const PerfIndex = __APEX_SITE__ ? null : lazy(() => import('./pages/tools/PerfIndex.tsx'));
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
const ProviderComparison = __APEX_SITE__ ? null : lazy(() => import('./pages/ProviderComparison.tsx'));
const Models = lazy(() => import('./pages/Models.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Storage = lazy(() => import('./pages/Storage.tsx'));
const SyncHistory = lazy(() => import('./pages/SyncHistory.tsx'));
const ModelValidation = lazy(() => import('./pages/ModelValidation.tsx'));
const About = lazy(() => import('./pages/About.tsx'));

const ROUTES: [string, (params: Record<string, string>) => ReactNode][] = [
  ['/', () => <Home />],
  ['/f1', () => (F1Dashboard ? <F1Dashboard /> : <F1Notice />)],
  ['/f1/session/:key', p => (F1Session ? <F1Session sessionKey={+p.key} /> : <F1Notice />)],
  ['/tools/telemetry', () => (Telemetry ? <Telemetry /> : <F1Notice />)],
  ['/tools/laps', () => <LapAnalysis />],
  ['/tools/tyres', () => <Tyres />],
  ['/tools/track', () => (Track ? <Track /> : <F1Notice />)],
  ['/wec', () => <WecDashboard />],
  ['/wec/timing', () => <WecTiming />],
  ['/tools/strategy', () => <Strategy />],
  ['/tools/corners', () => (Corners ? <Corners /> : <F1Notice />)],
  ['/tools/driver-style', () => (DriverStyle ? <DriverStyle /> : <F1Notice />)],
  ['/tools/index', () => (PerfIndex ? <PerfIndex /> : <F1Notice />)],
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
  ['/compare/providers', () => (ProviderComparison ? <ProviderComparison /> : <F1Notice />)],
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
