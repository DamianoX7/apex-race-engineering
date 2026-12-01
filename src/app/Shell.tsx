import { useEffect, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { Menu, Moon, PanelLeftClose, PanelLeftOpen, Sun, X } from 'lucide-react';
import { NAV, moduleFor } from './nav.ts';
import { championshipOf, href, useRoute, type Championship } from './router.ts';
import { setTheme, useTheme } from './theme.ts';
import { getStatus, SOURCES, subscribeStatus, type SourceId } from '../lib/fetcher.ts';
import { clock } from '../lib/format.ts';
import { REPO_URL, SITE } from '../lib/site.ts';
import { setLang, t as tx, useLang, tn } from '../i18n/index.ts';
import { OPENWEC_ENABLED } from '../data/wec/openwecInfo.ts';
import { PHASE_TEXT, useCloud } from '../storage/cloud.ts';

/** Cloud state in words (never colour alone); nothing in LOCAL ONLY mode. */
function CloudIndicator() {
  const { settings, status, syncState } = useCloud();
  if (settings.mode === 'local') return null;
  const text = `${tx('Cloud')}: ${tx(PHASE_TEXT[status.phase])}${syncState.conflicts.length ? ` · ${tx('{0} decisions', { 0: syncState.conflicts.length })}` : ''}`;
  return <a href={href('/settings/storage')} className="hidden max-w-[260px] truncate text-[11px] text-muted hover:text-text lg:inline" title={text}>{text}</a>;
}

function NavList({ path, collapsed = false }: { path: string; collapsed?: boolean }) {
  const current = moduleFor(path);
  // Arrow keys move between links; Tab still leaves the list.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const links = [...e.currentTarget.querySelectorAll('a')];
    const i = links.indexOf(document.activeElement as HTMLAnchorElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? links.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
    links[next]?.focus();
    e.preventDefault();
  };
  return (
    <nav aria-label={tx('Main')} onKeyDown={onKeyDown} className="flex-1 overflow-y-auto py-2">
      {NAV.map(s => (
        <div key={s.section} className="mb-1.5">
          {collapsed ? <div className="mx-3 my-1.5 border-t border-line" /> : <div className="label px-4 pb-1 pt-2">{tx(s.section)}</div>}
          <ul>
            {s.items.map(item => {
              const active = current?.path === item.path;
              const Icon = item.icon;
              return (
                <li key={item.path}>
                  <a href={href(item.path)} aria-current={active ? 'page' : undefined} title={tx(collapsed ? item.label : item.hint)}
                    className={`flex items-center gap-2.5 border-l-2 py-1.5 text-[12.5px] ${collapsed ? 'justify-center px-0' : 'px-4'} ${active ? 'border-lime bg-panel text-text' : 'border-transparent text-muted hover:bg-panel/60 hover:text-text'}`}>
                    <Icon size={15} aria-hidden className="shrink-0" />
                    <span className={collapsed ? 'sr-only' : 'truncate'}>{tx(item.label)}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const PRIMARY: Record<Championship, SourceId[]> = { f1: ['openf1', 'jolpica'], wec: OPENWEC_ENABLED ? ['wec', 'openwec'] : ['wec'] };

/** Per-source state from real responses only: "idle" until a request has been answered. */
export function DataStatus({ championship }: { championship: Championship | null }) {
  const status = useSyncExternalStore(subscribeStatus, getStatus);
  const ids = (Object.keys(SOURCES) as SourceId[]).filter(id => (championship && PRIMARY[championship].includes(id)) || status[id].requests > 0);
  if (!ids.length) return <span className="text-[11px] text-muted">{tx('No data requested yet')}</span>;
  const last = Math.max(0, ...ids.map(id => status[id].lastOk ?? 0));
  return (
    <div className="flex items-center gap-3" aria-label={tx('Data connection status')}>
      {ids.map(id => {
        const s = status[id];
        const text = s.state === 'ok' ? 'responding' : s.state === 'error' ? `error: ${s.error}` : 'no request yet';
        const dot = s.state === 'ok' ? 'bg-lime' : s.state === 'error' ? 'bg-red' : 'border border-muted';
        return (
          <span key={id} className="flex items-center gap-1.5 text-[11px] text-muted" title={`${SOURCES[id].name}: ${text}`}>
            <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${dot}`} />
            <span className="hidden md:inline">{tn(SOURCES[id].name)}</span>
            <span className="sr-only">{tn(SOURCES[id].name)} {tn(text)}</span>
          </span>
        );
      })}
      <span className="num hidden text-[11px] text-muted sm:inline">{tx('Last response')} {clock(last || undefined)}</span>
    </div>
  );
}

function StatusBar({ onMenu }: { onMenu: () => void }) {
  const route = useRoute();
  const mod = moduleFor(route.path);
  const champ = championshipOf(route);
  const theme = useTheme();
  const lang = useLang();
  return (
    <header className="no-print sticky top-0 z-30 flex h-11 items-center gap-2.5 border-b border-line bg-bg/95 px-3 backdrop-blur">
      <button className="p-1 text-muted hover:text-text lg:hidden" aria-label={tx('Open navigation')} onClick={onMenu}><Menu size={18} /></button>
      <a href={href('/')} className="num whitespace-nowrap text-[12px] font-bold tracking-[0.2em]">{tx('APEX')} <span className="text-lime">{tx('ENGINEERING')}</span></a>
      <span aria-hidden className="hidden text-line sm:inline">/</span>
      <span className="hidden truncate text-[12px] text-muted sm:inline">{tx(mod?.label ?? 'Not found')}</span>
      {champ && <span className="num hidden whitespace-nowrap border border-line px-1.5 text-[10px] font-semibold sm:inline">{champ === 'f1' ? tx('FORMULA 1') : tx('FIA WEC')}</span>}
      <div className="ml-auto flex items-center gap-3">
        <CloudIndicator />
        <DataStatus championship={champ} />
        {/* Each label is in the language it switches to (no Korean entry for 'Switch to English' on purpose). */}
        <button className="num border border-line px-1.5 text-[10px] font-semibold text-muted hover:text-text" aria-label={lang === 'ko' ? tx('Switch to English') : '한국어로 전환'}
          onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}>{lang === 'ko' ? tx('EN') : '한'}</button>
        <button className="p-1 text-muted hover:text-text" aria-label={tx('Switch to {0} theme', { 0: theme === 'dark' ? 'light' : 'dark' })} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
    </header>
  );
}

/** On every page of the public website: the licence of its WEC data (attribution and changes), and what the website is. */
function SiteFooter() {
  const link = 'underline hover:text-text';
  return (
    <footer className="space-y-1 border-t border-line px-3 py-3 text-[11px] text-muted lg:px-4">
      <p>{tx('WEC data: adapted from English Wikipedia articles by Wikipedia contributors; their tables were extracted and restructured.')}{' '}
        <a className={link} href={href('/wec')}>{tx('Articles and revisions')}</a> · <a className={link} href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="license noreferrer">CC BY-SA 4.0</a></p>
      <p>{tx('Unofficial, non-commercial project. Not affiliated with the FIA, the FIA WEC, the ACO, Formula 1, any team or any data provider.')}{' '}
        <a className={link} href={href('/f1')}>{tx('Why there is no F1 data')}</a> · <a className={link} href={REPO_URL} target="_blank" rel="noreferrer">{tx('Source code')}</a></p>
    </footer>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const route = useRoute();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('apex.nav') === 'collapsed'; } catch { return false; } });
  const [drawer, setDrawer] = useState(false);
  const mod = moduleFor(route.path);

  useEffect(() => { try { localStorage.setItem('apex.nav', collapsed ? 'collapsed' : 'open'); } catch { /* not persisted */ } }, [collapsed]);
  useEffect(() => {
    setDrawer(false);
    window.scrollTo(0, 0);
    document.title = `${tx(mod?.label ?? 'Not found')} · APEX Engineering`;
  }, [route.path, mod?.label]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  return (
    <div className="flex min-h-screen">
      <button className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:bg-panel focus:px-3 focus:py-2"
        onClick={() => document.getElementById('main')?.focus()}>{tx('Skip to content')}</button>
      <aside className={`no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-bg-2 lg:flex ${collapsed ? 'w-14' : 'w-56'}`}>
        <div className="flex h-11 items-center border-b border-line px-4">
          <span aria-hidden className="num text-[13px] font-bold text-lime">{collapsed ? tx('A') : tx('APEX')}</span>
        </div>
        <NavList path={route.path} collapsed={collapsed} />
        <button className="flex h-9 items-center gap-2 border-t border-line px-4 text-[12px] text-muted hover:text-text"
          aria-label={collapsed ? tx('Expand navigation') : tx('Collapse navigation')} aria-expanded={!collapsed} onClick={() => setCollapsed(c => !c)}>
          {collapsed ? <PanelLeftOpen size={15} /> : <><PanelLeftClose size={15} /> {tx('Collapse')}</>}
        </button>
      </aside>

      {drawer && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="absolute left-0 top-0 flex h-full w-64 flex-col border-r border-line bg-bg-2" aria-label={tx('Navigation')}>
            <div className="flex h-11 items-center justify-between border-b border-line px-4">
              <span className="num text-[12px] font-bold tracking-[0.2em]">{tx('APEX')} <span className="text-lime">{tx('ENGINEERING')}</span></span>
              <button className="p-1 text-muted hover:text-text" aria-label={tx('Close navigation')} onClick={() => setDrawer(false)} autoFocus><X size={18} /></button>
            </div>
            <NavList path={route.path} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <StatusBar onMenu={() => setDrawer(true)} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-3 outline-none lg:p-4">{children}</main>
        {SITE && <SiteFooter />}
      </div>
    </div>
  );
}
