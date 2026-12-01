// Versioned analysis configurations. Pure operations on arrays (testable) plus a localStorage-backed store.
import { useSyncExternalStore } from 'react';
import { canonical } from '../lib/fingerprint.ts';
import { recordStore } from '../storage/records.ts';
import type { Championship } from '../app/router.ts';

export type AnalysisType = 'telemetry' | 'laps' | 'tyres' | 'track' | 'strategy-f1' | 'strategy-wec' | 'wec-timing' | 'corners' | 'driver-style' | 'performance-index';
type ParamDef = { key: string; label: string };

/** Parameters each analysis actually uses, grouped by the configuration categories. Anything else is "not applicable". */
export const ANALYSES: Record<AnalysisType, { label: string; route: string; championship: Championship; groups: Record<string, ParamDef[]> }> = {
  telemetry: { label: 'Telemetry analysis', route: '/tools/telemetry', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 's', label: 'Session' }],
    Drivers: [{ key: 'd', label: 'Reference driver' }, { key: 'd2', label: 'Comparison driver' }],
    Laps: [{ key: 'l', label: 'Reference lap' }, { key: 'l2', label: 'Comparison lap' }],
    'Telemetry channels': [{ key: 'hide', label: 'Hidden channels' }],
    'Distance range': [{ key: 'from', label: 'From (m)' }, { key: 'to', label: 'To (m)' }],
    Units: [{ key: 'unit', label: 'Speed unit' }],
  } },
  laps: { label: 'Lap time analysis', route: '/tools/laps', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 's', label: 'Session' }],
    Drivers: [{ key: 'd', label: 'Driver' }, { key: 'd2', label: 'Compared driver' }],
    'Lap range': [{ key: 'lapFrom', label: 'From lap' }, { key: 'lapTo', label: 'To lap' }],
    'Statistical methods': [{ key: 'k', label: 'Outlier threshold (modified z)' }],
    Filtering: [{ key: 'excl', label: 'Excluded lap types' }],
  } },
  tyres: { label: 'Tyre performance', route: '/tools/tyres', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 's', label: 'Session' }],
    Drivers: [{ key: 'd', label: 'Driver (chart)' }],
    'Statistical methods': [{ key: 'fuel', label: 'Fuel correction (s/lap)' }],
  } },
  track: { label: 'Track analysis', route: '/tools/track', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 's', label: 'Session' }],
    Drivers: [{ key: 'd', label: 'Driver' }, { key: 'd2', label: 'Compared driver (best lap)' }],
    Laps: [{ key: 'l', label: 'Lap' }],
    Display: [{ key: 'overlay', label: 'Overlay' }, { key: 'corner', label: 'Selected corner' }],
  } },
  'strategy-f1': { label: 'F1 strategy simulation', route: '/tools/strategy', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 's', label: 'Parameter source race' }],
    'Simulation parameters': [{ key: 'extra', label: 'Model parameters and scenarios' }],
  } },
  'strategy-wec': { label: 'WEC strategy simulation', route: '/tools/strategy', championship: 'wec', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 'round', label: 'Event' }],
    'Simulation parameters': [{ key: 'extra', label: 'Model parameters, drivers and scenarios' }],
  } },
  corners: { label: 'Corner analysis', route: '/tools/corners', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }, { key: 's', label: 'Session' }, { key: 's2', label: 'Comparison session' }],
    Drivers: [{ key: 'd', label: 'Reference driver' }, { key: 'd2', label: 'Comparison driver' }],
    Laps: [{ key: 'l', label: 'Reference lap' }, { key: 'l2', label: 'Comparison lap' }],
    'Distance range': [{ key: 'man', label: 'Manual corner sections (m)' }, { key: 'corner', label: 'Selected corner' }],
    'Statistical methods': [{ key: 'cwb', label: 'Apex search before (m)' }, { key: 'cwa', label: 'Apex search after (m)' }, { key: 'cen', label: 'Entry before apex (m)' }, { key: 'cex', label: 'Exit after apex (m)' }, { key: 'cbw', label: 'Brake window (m)' }, { key: 'cto', label: 'Throttle on (%)' }, { key: 'cft', label: 'Full throttle (%)' }, { key: 'cfs', label: 'Full-throttle search (m)' }, { key: 'cslow', label: 'Slow corner below (km/h)' }, { key: 'cfast', label: 'High-speed corner from (km/h)' }, { key: 'cheavy', label: 'Heavy braking from (km/h)' }, { key: 'caccel', label: 'Acceleration zone from (km/h)' }],
  } },
  'driver-style': { label: 'Driver style comparison', route: '/tools/driver-style', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }],
    Drivers: [{ key: 'slots', label: 'Drivers and laps (session.driver.lap)' }],
    'Distance range': [{ key: 'man', label: 'Manual corner sections (m)' }],
    'Statistical methods': [{ key: 'cwb', label: 'Apex search before (m)' }, { key: 'cwa', label: 'Apex search after (m)' }, { key: 'cen', label: 'Entry before apex (m)' }, { key: 'cex', label: 'Exit after apex (m)' }, { key: 'cbw', label: 'Brake window (m)' }, { key: 'cto', label: 'Throttle on (%)' }, { key: 'cft', label: 'Full throttle (%)' }, { key: 'cfs', label: 'Full-throttle search (m)' }, { key: 'cslow', label: 'Slow corner below (km/h)' }, { key: 'cfast', label: 'High-speed corner from (km/h)' }, { key: 'cheavy', label: 'Heavy braking from (km/h)' }, { key: 'caccel', label: 'Acceleration zone from (km/h)' }],
  } },
  'performance-index': { label: 'Performance index', route: '/tools/index', championship: 'f1', groups: {
    Scope: [{ key: 'season', label: 'Season' }],
    Drivers: [{ key: 'slots', label: 'Entities (session.driver.lap)' }, { key: 'base', label: 'Baseline entity' }],
    'Distance range': [{ key: 'man', label: 'Manual corner sections (m)' }],
    'Statistical methods': [{ key: 'w.driver', label: 'Driver Performance weights' }, { key: 'w.vehicle', label: 'Vehicle Performance weights' }, { key: 'w.consistency', label: 'Lap Consistency weights' }, { key: 'w.corner', label: 'Corner Performance weights' }, { key: 'w.tyre', label: 'Tyre Performance weights' }, ...[{ key: 'cwb', label: 'Apex search before (m)' }, { key: 'cwa', label: 'Apex search after (m)' }, { key: 'cen', label: 'Entry before apex (m)' }, { key: 'cex', label: 'Exit after apex (m)' }, { key: 'cbw', label: 'Brake window (m)' }, { key: 'cto', label: 'Throttle on (%)' }, { key: 'cft', label: 'Full throttle (%)' }, { key: 'cfs', label: 'Full-throttle search (m)' }, { key: 'cslow', label: 'Slow corner below (km/h)' }, { key: 'cfast', label: 'High-speed corner from (km/h)' }, { key: 'cheavy', label: 'Heavy braking from (km/h)' }, { key: 'caccel', label: 'Acceleration zone from (km/h)' }]],
  } },
  'wec-timing': { label: 'WEC timing analysis', route: '/wec/timing', championship: 'wec', groups: {
    Dataset: [{ key: 'ds', label: 'Imported dataset' }],
    'Cars and class': [{ key: 'class', label: 'Class' }, { key: 'car', label: 'Car' }],
  } },
};

/** Configuration categories from the specification, to show which do not apply to an analysis. */
export const CATEGORIES = ['Scope', 'Drivers', 'Cars and class', 'Laps', 'Lap range', 'Telemetry channels', 'Distance range', 'Tyre compounds', 'Statistical methods', 'Filtering', 'Units', 'Simulation parameters'];

export type ConfigVersion = { version: number; savedAt: string; name: string; params: Record<string, string>; extra: unknown | null; dataset: DatasetLink | null };
export type DatasetLink = { id: string | null; label: string; source: string };
export type AnalysisConfig = {
  id: string; name: string; type: AnalysisType; championship: Championship; version: number;
  createdAt: string; updatedAt: string; params: Record<string, string>; extra: unknown | null; dataset: DatasetLink | null;
  history: ConfigVersion[];
};

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const snap = (c: AnalysisConfig): ConfigVersion => ({ version: c.version, savedAt: c.updatedAt, name: c.name, params: c.params, extra: c.extra, dataset: c.dataset });

export function createConfig(list: AnalysisConfig[], input: { name: string; type: AnalysisType; params: Record<string, string>; extra?: unknown; dataset?: DatasetLink | null }, now = new Date().toISOString()): [AnalysisConfig[], AnalysisConfig] {
  const c: AnalysisConfig = { id: newId(), name: input.name.trim() || ANALYSES[input.type].label, type: input.type, championship: ANALYSES[input.type].championship, version: 1, createdAt: now, updatedAt: now, params: { ...input.params }, extra: input.extra ?? null, dataset: input.dataset ?? null, history: [] };
  c.history = [snap(c)];
  return [[c, ...list], c];
}

/** Saving new values creates a new version; identical values change nothing. */
export function saveVersion(list: AnalysisConfig[], id: string, params: Record<string, string>, extra: unknown | null, dataset: DatasetLink | null, now = new Date().toISOString()): AnalysisConfig[] {
  return list.map(c => {
    if (c.id !== id) return c;
    if (canonical(c.params) === canonical(params) && canonical(c.extra) === canonical(extra) && canonical(c.dataset) === canonical(dataset)) return c;
    const next = { ...c, version: c.version + 1, updatedAt: now, params: { ...params }, extra, dataset };
    return { ...next, history: [...c.history, snap(next)] };
  });
}

export function duplicateConfig(list: AnalysisConfig[], id: string, now = new Date().toISOString()): AnalysisConfig[] {
  const c = list.find(x => x.id === id);
  if (!c) return list;
  return createConfig(list, { name: `${c.name} (copy)`, type: c.type, params: c.params, extra: c.extra, dataset: c.dataset }, now)[0];
}
export const renameConfig = (list: AnalysisConfig[], id: string, name: string, now = new Date().toISOString()) =>
  list.map(c => (c.id === id && name.trim() && name !== c.name ? { ...c, name: name.trim(), updatedAt: now, version: c.version + 1, history: [...c.history, { ...snap(c), name: name.trim(), version: c.version + 1, savedAt: now }] } : c));
export const deleteConfig = (list: AnalysisConfig[], id: string) => list.filter(c => c.id !== id);

export type ParamDiff = { key: string; label: string; a: string | null; b: string | null; changed: boolean };
export function diffConfigs(a: AnalysisConfig, b: AnalysisConfig): ParamDiff[] {
  const labels = Object.fromEntries([...Object.values(ANALYSES[a.type].groups), ...Object.values(ANALYSES[b.type].groups)].flat().map(p => [p.key, p.label]));
  const keys = [...new Set([...Object.keys(a.params), ...Object.keys(b.params)])].filter(k => k !== 'cfg');
  const rows: ParamDiff[] = [{ key: 'type', label: 'Analysis type', a: a.type, b: b.type, changed: a.type !== b.type }, ...keys.map(k => ({ key: k, label: labels[k] ?? k, a: a.params[k] ?? null, b: b.params[k] ?? null, changed: (a.params[k] ?? null) !== (b.params[k] ?? null) }))];
  rows.push({ key: 'extra', label: 'Simulation parameters', a: a.extra ? 'set' : null, b: b.extra ? 'set' : null, changed: canonical(a.extra) !== canonical(b.extra) });
  rows.push({ key: 'dataset', label: 'Dataset', a: a.dataset?.id?.slice(0, 12) ?? a.dataset?.label ?? null, b: b.dataset?.id?.slice(0, 12) ?? b.dataset?.label ?? null, changed: canonical(a.dataset) !== canonical(b.dataset) });
  return rows;
}

const newest = (a: AnalysisConfig, b: AnalysisConfig) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
export const configStore = recordStore<AnalysisConfig>('config', 'apex.configs', newest);
/** Resolves false when the browser refused the write; the list then stays as stored. */
export const commitConfigs = (next: AnalysisConfig[]) => configStore.commit(next);
export const getConfigs = () => configStore.get();
export const useConfigs = () => useSyncExternalStore(configStore.subscribe, configStore.get);
