// Minimal IndexedDB key-value store for datasets (original files, processed copies, analysis input snapshots), sync
// state and logs. Persists in this browser only; clearing site data removes it.
const DB = 'apex-engineering', STORE = 'datasets', VERSION = 1;
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is not available in this browser'));
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      // Another tab upgrading the database must not be blocked by this one; reopen on the next call.
      req.result.onversionchange = () => { req.result.close(); opening = null; };
      resolve(req.result);
    };
    req.onerror = () => { opening = null; reject(req.error ?? new Error('IndexedDB open failed')); };
  });
  return opening;
}

/** Resolves when the transaction commits, not when the request succeeds: quota errors can abort a transaction after that. */
function run<T>(mode: IDBTransactionMode, body: (s: IDBObjectStore) => () => T): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = body(t.objectStore(STORE));
    t.oncomplete = () => resolve(result());
    t.onabort = t.onerror = () => reject(t.error ?? new Error('IndexedDB transaction failed'));
  }));
}
const one = <T>(mode: IDBTransactionMode, req: (s: IDBObjectStore) => IDBRequest<T>) => run(mode, s => { const r = req(s); return () => r.result; });

export const idbGet = <T>(key: string) => one<T | undefined>('readonly', s => s.get(key) as IDBRequest<T | undefined>);
export const idbSet = (key: string, value: unknown) => one('readwrite', s => s.put(value, key)).then(() => undefined);
export const idbDelete = (key: string) => one('readwrite', s => s.delete(key)).then(() => undefined);
export const idbKeys = () => one<IDBValidKey[]>('readonly', s => s.getAllKeys()).then(keys => keys.map(String));

/**
 * Several puts and deletes in one transaction: all of them are stored, or none. `puts` may be a generator, so large
 * values can be produced one at a time (each is copied by put()); `prefixes` deletes every key that starts with one.
 */
export const idbWrite = (puts: Iterable<[string, unknown]>, deletes: string[] = [], prefixes: string[] = []) =>
  run('readwrite', s => {
    for (const [k, v] of puts) s.put(v, k);
    for (const k of deletes) s.delete(k);
    for (const p of prefixes) s.delete(IDBKeyRange.bound(p, `${p}\uffff`));
    return () => undefined;
  });

/** Every entry whose key starts with the prefix, in key order. */
export const idbEntries = <T>(prefix: string) => run('readonly', s => {
  const range = IDBKeyRange.bound(prefix, `${prefix}￿`), keys = s.getAllKeys(range), values = s.getAll(range);
  return () => keys.result.map((k, i) => [String(k), values.result[i] as T] as const);
});
