// Large-dataset benchmark (APEX 0.7, docs/PERFORMANCE.md). SYNTHETIC inputs only, sized like the largest real cases:
// a 24-hour WEC timing file, long telemetry, large backups. Prints time and memory per step. Usage: npm run perf
import { validateWecTiming } from '../src/analysis/validation.ts';
import { checkBackup, encodeOriginal, makeBackup } from '../src/data/backup.ts';
import { readBackupV3, readDataset, writeBackupV3 } from '../src/data/backupStream.ts';
import { parseTiming, pitStops, stints } from '../src/data/wec/timing.ts';
import { fingerprint } from '../src/lib/fingerprint.ts';
import { lapTrace, type RawSample } from '../src/lib/telemetry.ts';
import { synthetic24h } from './synthetic-wec.ts';

const rows: string[][] = [];
function step<T>(name: string, size: string, fn: () => T | Promise<T>) {
  return (async () => {
    globalThis.gc?.();
    const m0 = process.memoryUsage().heapUsed, t0 = performance.now();
    const out = await fn();
    const t = performance.now() - t0, m = process.memoryUsage();
    rows.push([name, size, `${t.toFixed(0)} ms`, `${((m.heapUsed - m0) / 1048576).toFixed(0)} MB`, `${(m.rss / 1048576).toFixed(0)} MB`]);
    return out;
  })();
}

const only = process.env.PERF_V3_MB ? Number(process.env.PERF_V3_MB) : null;
if (only === null) {
const csv = synthetic24h(), lines = csv.split('\n');
const v = await step('WEC 24 h: validate', `${lines.length - 1} laps, ${(csv.length / 1048576).toFixed(1)} MB`, () => validateWecTiming(csv));
const parsed = await step('WEC 24 h: parse', `${lines.length - 1} laps`, () => parseTiming(csv, 'synthetic-24h.csv', new Set(v.excluded)));
await step('WEC 24 h: stints + pit stops', `${parsed.cars.length} cars`, () => [stints(parsed.laps).length, pitStops(parsed.laps).length]);
if (v.totalRecords !== lines.length - 1 || parsed.laps.length !== lines.length - 1) throw new Error(`rows lost: ${v.totalRecords} validated, ${parsed.laps.length} parsed of ${lines.length - 1}`);

// Telemetry: a 2-hour session at OpenF1's ~3.7 Hz (one car), traced lap by lap; and one million samples in one trace.
const session: RawSample[] = Array.from({ length: 2 * 3600 * 3.7 }, (_, i) => ({ t: i * 270, speed: 150 + 100 * Math.sin(i / 20), throttle: 80, brake: 0, rpm: 11000, gear: 7 }));
await step('Telemetry: 80 laps traced', `${session.length} samples`, () => { let n = 0; for (let l = 0; l < 80; l++) n += lapTrace(session, l * 90_000, (l + 1) * 90_000)?.dist.length ?? 0; return n; });
const big: RawSample[] = Array.from({ length: 1_000_000 }, (_, i) => ({ t: i, speed: 200, throttle: 100, brake: 0 }));
await step('Telemetry: one trace', '1,000,000 samples', () => lapTrace(big, 0, 1_000_000)?.dist.length);

// Backups: one dataset of 10, 40 and 80 MB of original bytes (base64 adds a third).
for (const mb of [10, 40, 80]) {
  const bytes = new Uint8Array(mb * 1048576);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24;
  const meta = { id: await fingerprint(bytes), kind: 'imported-file' as const, name: `synthetic-${mb}.bin`, championship: 'wec' as const, source: 'synthetic', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: '', fields: [], records: 1, bytes: bytes.length, storage: 'indexeddb' as const };
  const text = await step(`Backup: make + serialise`, `${mb} MB dataset`, async () => JSON.stringify(await makeBackup({ datasets: [{ meta, original: encodeOriginal(bytes), processed: null }], reports: [], configs: [] }, 'complete')));
  const chk = await step(`Backup: parse + verify`, `${(text.length / 1048576).toFixed(0)} MB file`, () => checkBackup(JSON.parse(text)));
  if (!chk.ok) throw new Error(chk.errors.join(' '));
}

}

// Format v3 (APEX 0.8): streamed writing and reading, the same and a larger dataset; peak RSS sampled every 20 ms.
for (const mb of only ? [only] : [10, 40, 120]) {
  const bytes = new Uint8Array(mb * 1048576);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24;
  const meta = { id: await fingerprint(bytes), kind: 'imported-file' as const, name: `synthetic-${mb}.bin`, championship: 'wec' as const, source: 'synthetic', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: '', fields: [], records: 1, bytes: bytes.length, storage: 'indexeddb' as const };
  let peak = 0;
  const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 20);
  const base = process.memoryUsage().rss;
  const w = await step('Backup v3: write', `${mb} MB dataset`, () => writeBackupV3([{ meta, load: async () => ({ original: bytes, processed: null }) }], [], [], 'complete'));
  const peakWrite = peak; peak = 0;
  const chk = await step('Backup v3: stream check', `${(w.blob.size / 1048576).toFixed(0)} MB file`, () => readBackupV3(w.blob));
  if (!chk.ok) throw new Error(chk.errors.join(' '));
  const peakCheck = peak; peak = 0;
  const back = await step('Backup v3: restore one dataset', `${mb} MB`, () => readDataset(w.blob, meta.id));
  clearInterval(sampler);
  if ((back.original as Uint8Array).length !== bytes.length) throw new Error('v3 round trip lost bytes');
  rows.push([`  peak RSS above start (write · check · restore)`, `${mb} MB`, '', '', `${((peakWrite - base) / 1048576).toFixed(0)} · ${((peakCheck - base) / 1048576).toFixed(0)} · ${((peak - base) / 1048576).toFixed(0)} MB`]);
}

console.log(`Node ${process.version}, ${process.arch}. Synthetic data only.\n`);
console.log(['Step', 'Size', 'Time', 'Heap +', 'RSS'].join(' | '));
for (const r of rows) console.log(r.join(' | '));
