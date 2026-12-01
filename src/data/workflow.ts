// Workflow progress: when each stage was last completed in this browser (localStorage).
import { useSyncExternalStore } from 'react';
import { readJSON, writeJSON } from '../lib/storage.ts';

export const STAGES = [
  { key: 'imported', label: 'Import data' }, { key: 'validated', label: 'Validate' }, { key: 'reviewed', label: 'Review issues' },
  { key: 'selected', label: 'Choose analysis' }, { key: 'configured', label: 'Configure' }, { key: 'saved', label: 'Save configuration' },
  { key: 'ran', label: 'Run analysis' }, { key: 'limitations', label: 'Review limitations' }, { key: 'compared', label: 'Compare sources' },
  { key: 'reported', label: 'Generate report' }, { key: 'reproduced', label: 'Reproduce' },
] as const;
export type Stage = (typeof STAGES)[number]['key'];

const KEY = 'apex.workflow';
let state: Partial<Record<Stage, string>> = typeof localStorage === 'undefined' ? {} : readJSON(KEY, {});
const listeners = new Set<() => void>();
export function markStage(...stages: Stage[]) {
  const now = new Date().toISOString();
  state = { ...state, ...Object.fromEntries(stages.map(s => [s, now])) };
  writeJSON(KEY, state);
  listeners.forEach(l => l());
}
export const useWorkflow = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
