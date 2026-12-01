// Engineering reports, stored in this browser. A report freezes the analysis it was created from.
import { useSyncExternalStore } from 'react';
import type { DataKind } from '../components/ui.tsx';
import type { Championship } from '../app/router.ts';
import { recordStore } from '../storage/records.ts';
import type { Outputs, RunnerId } from '../analysis/runners.ts';
import type { ImportSettings } from '../analysis/csv.ts';
import type { ProvenanceEntry } from './provenance.ts';
import { OPENWEC_ATTRIBUTION } from './wec/openwecInfo.ts';

export type ReportType = 'session' | 'telemetry' | 'comparison' | 'tyres' | 'stints' | 'strategy' | 'corners' | 'style' | 'index';
export const REPORT_TYPES: Record<ReportType, string> = {
  session: 'Session Report',
  telemetry: 'Telemetry Report',
  comparison: 'Driver Comparison Report',
  tyres: 'Tyre Performance Report',
  stints: 'Stint Analysis Report',
  strategy: 'Strategy Simulation Report',
  corners: 'Corner Performance Report',
  style: 'Driver Style Report',
  index: 'Performance Index Report',
};

export type ReportTable = { title: string; kind: DataKind; columns: string[]; rows: (string | number)[][] };
export type ReportChart = { title: string; kind: DataKind; x: string; unit: string; series: { name: string; color: string; points: [number, number][] }[] };
export type Report = {
  id: string; type: ReportType; title: string; championship: Championship;
  season: number | null; event: string; circuit: string; session: string;
  createdAt: string; updatedAt: string;
  sources: string[];
  /** Where the analysis was run, so it can be reopened. */
  link: string;
  params: Record<string, string>;
  findings: { text: string; kind: DataKind }[];
  tables: ReportTable[];
  charts: ReportChart[];
  notes: string;
  // Reproducibility metadata (schema 2, APEX 0.2+). Reports from 0.1 have none of these and can't be reproduced.
  schema?: 2;
  appVersion?: string;
  analysis?: RunnerId;
  config?: { id: string | null; version: number | null; params: Record<string, string>; extra: unknown | null };
  datasets?: DatasetRef[];
  methods?: { id: string; version: string }[];
  outputs?: Outputs;
  // APEX 0.5: language the text was stored in (new reports: English), data warnings and dataset provenance at creation.
  textLocale?: 'en' | 'ko';
  warnings?: string[];
  provenance?: ProvenanceEntry[];
  assumptions?: string[];
  reproductions?: { at: string; mode: 'reproduce' | 'rerun'; status: string; message: string }[];
};

export type DatasetRef = { id: string; label: string; source: string; kind: 'api-snapshot' | 'imported-file'; retrievedAt: string; endpoints?: string[]; storage: 'indexeddb' | 'memory'; importSettings?: ImportSettings | null };

/** A report's sources as shown and exported: with OpenWEC's attribution if OpenWEC is one of them, also for reports saved without it. */
export const reportSources = (r: Pick<Report, 'sources'>) => (r.sources.some(s => s.includes('OpenWEC')) ? [...new Set([...r.sources, OPENWEC_ATTRIBUTION])] : r.sources);

/** Newest first, as the list has always been shown. */
const newest = (a: Report, b: Report) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
export const reportStore = recordStore<Report>('report', 'apex.reports', newest);
const commit = (next: Report[]) => reportStore.commit(next);

export const useReports = () => useSyncExternalStore(reportStore.subscribe, reportStore.get);
export const getReport = (id: string) => reportStore.get().find(r => r.id === id);
export const getReports = () => reportStore.get();

/** Resolves to the new id, or null when the browser refused to store it (e.g. storage full). */
export async function saveReport(r: Omit<Report, 'id' | 'createdAt' | 'updatedAt'>): Promise<string | null> {
  const now = new Date().toISOString();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return (await commit([{ ...r, id, createdAt: now, updatedAt: now }, ...getReports()])) ? id : null;
}
export const updateReport = (id: string, patch: Partial<Pick<Report, 'title' | 'notes' | 'findings'>>) =>
  commit(getReports().map(r => (r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)));
export const deleteReport = (id: string) => commit(getReports().filter(r => r.id !== id));
/** Stores a complete report under its own id (synchronisation): replaces the stored copy or adds it. */
export const putReport = (r: Report) => { const all = getReports(); return commit(all.some(x => x.id === r.id) ? all.map(x => (x.id === r.id ? r : x)) : [r, ...all]); };
export const recordReproduction = (id: string, entry: NonNullable<Report['reproductions']>[number]) =>
  commit(getReports().map(r => (r.id === id ? { ...r, reproductions: [...(r.reproductions ?? []), entry] } : r)));
export const clearReports = () => commit([]);
/** Used by restore after the user has confirmed every change. */
export const replaceReports = (next: Report[]) => commit(next);
