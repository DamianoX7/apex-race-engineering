import { useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'light';
const KEY = 'apex.theme';
const listeners = new Set<() => void>();

function stored(): Theme {
  try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
}
let theme: Theme = stored();
document.documentElement.dataset.theme = theme;

export function setTheme(next: Theme) {
  theme = next;
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(KEY, next); } catch { /* private mode: theme still applies for this visit */ }
  listeners.forEach(l => l());
}

export const useTheme = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => theme);

// Series colours are stored (reports, configurations) in their dark-theme form. On the light theme's white panels each
// is drawn as a darker equivalent (≥ 4:1 on every light background; 1.3-3.0:1 before 1.0). Other colours, such as
// team colours from a provider, pass through unchanged.
export const DARK_SERIES = ['#4CC9E8', '#FF9B54', '#B6F36B', '#C792EA', '#F5D04C', '#FF5D62', '#7FDBCA', '#E8EDF2'];
const LIGHT_SERIES = ['#0A7493', '#B5530F', '#3F7D0B', '#7B3FB3', '#806600', '#C9262C', '#0F7A68', '#3A4654'];
// The intermediate and wet compound colours are not series colours; they get darker equivalents the same way.
const LIGHT_EXTRA: Record<string, string> = { '#4FBF6A': '#23692F', '#4C8DE8': '#1D5FB4' };
const toLight = (c: string) => LIGHT_SERIES[DARK_SERIES.indexOf(c.toUpperCase())] ?? LIGHT_EXTRA[c.toUpperCase()] ?? c;

// Charts draw SVG attributes, which can't read CSS variables, so the palette is mirrored here.
export const PALETTE = {
  dark: { text: '#E8EDF2', muted: '#8795A5', grid: '#263442', panel: '#1C2834', lime: '#B6F36B', cyan: '#4CC9E8', orange: '#FF9B54', red: '#FF5D62', series: DARK_SERIES, map: (c: string) => c },
  light: { text: '#0E1620', muted: '#566476', grid: '#D3DAE1', panel: '#FFFFFF', lime: '#3F7D0B', cyan: '#0A7493', orange: '#B5530F', red: '#C9262C', series: LIGHT_SERIES, map: toLight },
};
export const usePalette = () => PALETTE[useTheme()];
