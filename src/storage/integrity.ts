// On-demand integrity check of the datasets stored in this browser: every original must still match its SHA-256
// fingerprint, every dataset needs its original, and no original or processed copy may be left without metadata
// (a write interrupted before APEX 0.6, which writes all three in one transaction). Nothing is removed automatically.
import { encodeOriginal } from '../data/backup.ts';
import { getDatasets, getOriginal } from '../data/datasets.ts';
import { download } from '../data/reproduce.ts';
import { fingerprint } from '../lib/fingerprint.ts';
import { idbGet, idbKeys, idbWrite } from '../lib/idb.ts';
import { readJSON, writeJSON } from '../lib/storage.ts';

export type IntegrityReport = { at: string; datasets: number; missing: { id: string; name: string }[]; damaged: { id: string; name: string }[]; orphans: string[] };
const KEY = 'apex.integrity.last';
export const lastIntegrity = () => readJSON<IntegrityReport | null>(KEY, null);

export async function checkIntegrity(): Promise<IntegrityReport> {
  const metas = getDatasets(), ids = new Set(metas.map(m => m.id));
  const keys = await idbKeys().catch(() => [] as string[]);
  // Parts of a large original are stored as orig:<id>#n.
  const orphans = keys.filter(k => /^(orig|proc):/.test(k) && !ids.has(k.slice(5).split('#')[0]));
  const missing: IntegrityReport['missing'] = [], damaged: IntegrityReport['damaged'] = [];
  for (const m of metas) {
    const o = await getOriginal<unknown>(m.id);
    if (o === undefined) missing.push({ id: m.id, name: m.name });
    else if ((await fingerprint(o)) !== m.id) damaged.push({ id: m.id, name: m.name });
  }
  const r = { at: new Date().toISOString(), datasets: metas.length, missing, damaged, orphans };
  writeJSON(KEY, r);
  return r;
}

/** Downloads the orphaned entries (so nothing is lost) as one JSON file. */
export async function exportOrphans(keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) { const v = await idbGet<unknown>(k).catch(() => undefined); if (v !== undefined) out[k] = encodeOriginal(v); }
  download(`apex-orphaned-entries-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(out), 'application/json');
}
/** Only after the user confirmed it in the Storage page. */
export const removeOrphans = (keys: string[]) => idbWrite([], keys);
