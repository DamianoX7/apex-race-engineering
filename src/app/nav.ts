import {
  Activity, ArrowLeftRight, Archive, BookOpen, CircleDot, FileText, Flag, GitBranch, GitCompare, Hourglass, Info, LayoutDashboard, MapPin, Route as RouteIcon,
  ClipboardCheck, Clock, Database, Gauge, History, RefreshCw, Settings, ShieldCheck, SlidersHorizontal, Timer, User, Users, UsersRound, Waypoints, type LucideIcon,
} from 'lucide-react';
import { SITE } from '../lib/site.ts';

export type NavItem = { label: string; path: string; icon: LucideIcon; hint: string };

/**
 * Left out of the public website's navigation: the pages that need F1 data (their addresses show a notice), and
 * synchronisation, because that website connects to its own address only.
 */
const NOT_ON_SITE = ['/tools/telemetry', '/tools/track', '/tools/corners', '/tools/driver-style', '/tools/index', '/compare/providers', '/settings/sync'];

const SECTIONS: { section: string; items: NavItem[] }[] = [
  { section: 'Overview', items: [{ label: 'Home', path: '/', icon: LayoutDashboard, hint: 'Engineering command center' }] },
  {
    section: 'Championships',
    items: [
      { label: 'Formula 1', path: '/f1', icon: Flag, hint: SITE ? 'Why the F1 tools are not on this website' : 'F1 engineering environment' },
      { label: 'WEC', path: '/wec', icon: Hourglass, hint: 'FIA World Endurance Championship environment' },
      { label: 'WEC Timing', path: '/wec/timing', icon: Clock, hint: 'Laps, stints, pit stops and drivers from imported timing files' },
    ],
  },
  {
    section: 'Engineering',
    items: [
      { label: 'Telemetry Analysis', path: '/tools/telemetry', icon: Activity, hint: 'Speed, throttle, brake, RPM and gear over distance; two-lap comparison' },
      { label: 'Lap Time Analysis', path: '/tools/laps', icon: Timer, hint: 'Distribution, sectors, consistency and driver comparison' },
      { label: 'Track Analysis', path: '/tools/track', icon: RouteIcon, hint: 'Circuit map, corners, sectors and speed overlays' },
      { label: 'Corner Analysis', path: '/tools/corners', icon: Waypoints, hint: 'Entry, apex and exit metrics per corner; two-lap corner comparison' },
      { label: 'Tyre Performance', path: '/tools/tyres', icon: CircleDot, hint: 'Stints, tyre age and lap-time trend' },
      { label: 'Driver Comparison', path: '/tools/driver-style', icon: UsersRound, hint: 'Measured differences in braking, throttle and cornering' },
      { label: 'Advanced Strategy', path: '/tools/strategy', icon: GitBranch, hint: SITE ? 'Scenario planning for WEC races' : 'Scenario planning for F1 and WEC with SC, traffic and weather inputs' },
      { label: 'Performance Index', path: '/tools/index', icon: Gauge, hint: 'Transparent, weighted performance indexes against a baseline' },
      { label: 'Historical Analysis', path: '/analysis/history', icon: History, hint: SITE ? 'WEC classes and race events' : 'Driver, team and circuit history, long-term tyres, race events and data availability' },
      { label: 'Data Validation', path: '/validation', icon: ShieldCheck, hint: 'Check imported and fetched datasets before analysis' },
      { label: 'Model Validation', path: '/validation/models', icon: ClipboardCheck, hint: 'Validation status, evidence and history of every model; data coverage and sources' },
      { label: 'Analysis Configuration', path: '/configs', icon: SlidersHorizontal, hint: 'Saved, versioned analysis settings' },
      { label: 'Source Comparison', path: '/compare', icon: GitCompare, hint: 'Compare datasets describing the same session' },
      { label: 'Provider Comparison', path: '/compare/providers', icon: ArrowLeftRight, hint: 'OpenF1 and a FastF1 export of the same F1 session: coverage, sampling, alignment and differences' },
      { label: 'Model Documentation', path: '/documentation/models', icon: BookOpen, hint: 'Purpose, inputs, formula, assumptions, limitations and validation of every model' },
      { label: 'Engineering Reports', path: '/reports', icon: FileText, hint: 'Saved technical reports and PDF export' },
    ],
  },
  {
    section: 'Library',
    items: [
      { label: 'Race Archive', path: '/library/archive', icon: Archive, hint: 'Historical seasons and results' },
      { label: 'Circuits', path: '/library/circuits', icon: MapPin, hint: 'Circuit database' },
      { label: 'Drivers', path: '/library/drivers', icon: User, hint: 'Driver database' },
      { label: 'Teams', path: '/library/teams', icon: Users, hint: 'Team and constructor database' },
    ],
  },
  {
    section: 'System',
    items: [
      { label: 'Settings', path: '/settings', icon: Settings, hint: 'Theme and units' },
      { label: 'Storage & Backup', path: '/settings/storage', icon: Database, hint: SITE ? 'Usage, backup and restore' : 'Storage mode, usage, backup and restore, optional cloud backup and synchronisation' },
      { label: 'Synchronisation', path: '/settings/sync', icon: RefreshCw, hint: 'Synchronisation decisions and history' },
      { label: 'About', path: '/about', icon: Info, hint: 'Sources, licences and calculation methods' },
    ],
  },
];

export const NAV = SITE ? SECTIONS.map(s => ({ ...s, items: s.items.filter(i => !NOT_ON_SITE.includes(i.path)) })) : SECTIONS;

const ALL = SECTIONS.flatMap(s => s.items);

/** The nav item a path belongs to (longest matching prefix; Home only matches exactly). */
export function moduleFor(path: string): NavItem | undefined {
  if (path === '/models') path = '/documentation/models';
  if (path === '/storage') path = '/settings/storage';
  return ALL.filter(i => (i.path === '/' ? path === '/' : path === i.path || path.startsWith(`${i.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0];
}
