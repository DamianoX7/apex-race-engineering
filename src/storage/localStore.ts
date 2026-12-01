// The browser side of synchronisation: reports and configurations (localStorage) and datasets (IndexedDB) as sync
// records. Bodies are canonical JSON, so the same content always has the same hash on every device. Downloaded
// bodies are validated before anything is stored; a dataset must match its SHA-256 fingerprint.
import { decodeOriginal, encodeOriginal } from '../data/backup.ts';
import { commitConfigs, getConfigs, type AnalysisConfig } from '../data/configs.ts';
import { datasetMeta, deleteDataset, getDatasets, restoreDataset, storedPayloads, type DatasetMeta } from '../data/datasets.ts';
import { deleteReport, getReport, getReports, putReport, type Report } from '../data/reports.ts';
import { canonical, fingerprint } from '../lib/fingerprint.ts';
import { SCHEMAS, type LocalStore } from './sync.ts';

const refused = () => new Error('Browser storage refused the write (storage full or blocked); nothing was changed.');
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function browserLocalStore(selected: () => string[], onDatasetStored: (id: string) => void): LocalStore {
  return {
    async list() {
      return [
        ...getReports().map(r => ({ type: 'report' as const, id: r.id, eligible: true })),
        ...getConfigs().map(c => ({ type: 'config' as const, id: c.id, eligible: true })),
        ...getDatasets().map(m => ({ type: 'dataset' as const, id: m.id, eligible: selected().includes(m.id) })),
      ];
    },
    async read(type, id) {
      if (type === 'report') { const r = getReport(id); return r ? { schema: SCHEMAS.report, body: canonical(r) } : null; }
      if (type === 'config') { const c = getConfigs().find(x => x.id === id); return c ? { schema: SCHEMAS.config, body: canonical(c) } : null; }
      const meta = datasetMeta(id);
      if (!meta) return null;
      const { original, processed } = await storedPayloads(id);
      // Where it is stored is a property of this browser, not of the dataset.
      return { schema: SCHEMAS.dataset, body: canonical({ meta: { ...meta, storage: undefined }, original: original === undefined ? null : encodeOriginal(original), processed }) };
    },
    async write(type, id, body) {
      const v = JSON.parse(body) as Record<string, unknown>;
      if (type === 'report') {
        if (v.id !== id || typeof v.title !== 'string' || typeof v.type !== 'string') throw new Error('The downloaded report is malformed; nothing was stored.');
        if (!(await putReport(v as unknown as Report))) throw refused();
      } else if (type === 'config') {
        if (v.id !== id || typeof v.type !== 'string' || typeof v.name !== 'string') throw new Error('The downloaded configuration is malformed; nothing was stored.');
        const list = getConfigs(), c = v as unknown as AnalysisConfig;
        if (!(await commitConfigs(list.some(x => x.id === id) ? list.map(x => (x.id === id ? c : x)) : [c, ...list]))) throw refused();
      } else {
        const d = v as { meta?: DatasetMeta; original?: { encoding: 'text' | 'json' | 'base64'; data: string } | null; processed?: unknown };
        if (d.meta?.id !== id) throw new Error('The downloaded dataset is malformed; nothing was stored.');
        const original = d.original ? decodeOriginal(d.original) : null;
        if (original !== null && (await fingerprint(original)) !== id) throw new Error('The downloaded dataset does not match its fingerprint; nothing was stored.');
        await restoreDataset({ ...d.meta, storage: 'indexeddb' }, original, (d.processed ?? null) as never);
        onDatasetStored(id);
      }
    },
    async remove(type, id) {
      if (type === 'report') { if (!(await deleteReport(id))) throw refused(); }
      else if (type === 'config') { if (!(await commitConfigs(getConfigs().filter(c => c.id !== id)))) throw refused(); }
      else await deleteDataset(id);
    },
    async copy(type, _id, body) {
      const v = JSON.parse(body) as Report & AnalysisConfig;
      const id = newId();
      if (type === 'report') { if (!(await putReport({ ...v, id, title: `${v.title} (conflict copy)` }))) throw refused(); }
      else if (!(await commitConfigs([{ ...v, id, name: `${v.name} (conflict copy)` }, ...getConfigs()]))) throw refused();
      return id;
    },
    label(type, id) {
      if (type === 'report') return getReport(id)?.title ?? id;
      if (type === 'config') return getConfigs().find(c => c.id === id)?.name ?? id;
      return datasetMeta(id)?.name ?? id.slice(0, 12);
    },
  };
}
