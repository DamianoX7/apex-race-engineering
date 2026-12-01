// Reports and configurations (APEX 0.8): in IndexedDB from storage schema 3, in localStorage before that. The app
// reads an in-memory list synchronously. A change updates that list at once (so quick successive changes build on each
// other) and is written in order, one transaction per change, touching only the records that changed. A write the
// browser refuses resolves false and puts the list back to what is stored.
import { idbEntries, idbWrite } from '../lib/idb.ts';
import { readJSON, writeJSON } from '../lib/storage.ts';

export type KV = { write: (puts: [string, unknown][], deletes: string[]) => Promise<unknown>; entries: <T>(prefix: string) => Promise<readonly (readonly [string, T])[]> };
let kv: KV = { write: idbWrite, entries: idbEntries };
/** Node has no IndexedDB: tests pass a stand-in. */
export const setRecordKv = (k: KV) => { kv = k; };
export const recordKv = () => kv;

/** Where the list is persisted: memory means IndexedDB could not be read, so changes last for this visit only. */
export type Backend = 'indexeddb' | 'localstorage' | 'memory';

export function recordStore<T extends { id: string }>(kind: 'report' | 'config', legacyKey: string, order: (a: T, b: T) => number) {
  let items: T[] = [], stored: T[] = [], backend: Backend = 'localstorage', chain: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  const set = (next: T[]) => { items = next; listeners.forEach(l => l()); };
  const key = (id: string) => `${kind}:${id}`;
  const store = {
    kind, legacyKey,
    get: () => items,
    backend: () => backend,
    subscribe: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    /** Schema 1–2: the list localStorage holds. */
    loadLegacy() { backend = 'localstorage'; stored = typeof localStorage === 'undefined' ? [] : readJSON<T[]>(legacyKey, []); set(stored); },
    /** Schema 3: the IndexedDB records. If they can't be read, `fallback` is shown and nothing is written. */
    async loadIdb(fallback: T[] = []): Promise<string | null> {
      try {
        const rows = await kv.entries<T>(`${kind}:`);
        backend = 'indexeddb'; stored = rows.map(([, v]) => v).sort(order); set(stored);
        return null;
      } catch (e) { backend = 'memory'; stored = fallback; set(fallback); return (e as Error).message; }
    },
    /** After the migration has written and read back every record: the same list, now persisted in IndexedDB. */
    adopt(list: T[]) { backend = 'indexeddb'; stored = list; set(list); },
    commit(next: T[]): Promise<boolean> {
      if (backend === 'localstorage') { const ok = writeJSON(legacyKey, next); if (ok) { stored = next; set(next); } return Promise.resolve(ok); }
      set(next);
      if (backend === 'memory') return Promise.resolve(true);
      const run = chain.then(async () => {
        const before = new Map(stored.map(x => [x.id, x])), ids = new Set(next.map(x => x.id));
        const puts = next.filter(x => before.get(x.id) !== x).map(x => [key(x.id), x] as [string, unknown]);
        const dels = stored.filter(x => !ids.has(x.id)).map(x => key(x.id));
        if (!puts.length && !dels.length) { stored = next; return true; }
        try { await kv.write(puts, dels); stored = next; return true; } catch { set(stored); return false; }
      });
      chain = run;
      return run;
    },
  };
  store.loadLegacy();
  return store;
}
export type RecordStore<T extends { id: string }> = ReturnType<typeof recordStore<T>>;
