// Large-dataset measurements in the browser (APEX 0.7, docs/PERFORMANCE.md), SYNTHETIC data only. Skipped unless
// APEX_PERF=1 (npm run e2e:perf): they take minutes and print measurements rather than check fixed limits.
import { synthetic24h } from '../scripts/synthetic-wec.ts';
import { expect, settle, test } from './fixtures.ts';

test.skip(!process.env.APEX_PERF, 'set APEX_PERF=1 (npm run e2e:perf)');

test('24-hour WEC file and a large report collection', async ({ page, errors }, info) => {
  test.setTimeout(600_000);
  const out: string[] = [];
  const heap = () => page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null);
  const mb = (n: number | null) => (n === null ? 'not reported' : `${(n / 1048576).toFixed(0)} MB`);

  await page.goto('#/wec/timing');
  await settle(page);
  const csv = synthetic24h();
  let t0 = Date.now();
  await page.locator('input[type=file][accept*=csv]').setInputFiles({ name: 'synthetic-24h.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText(/columns detected/)).toBeVisible();
  await page.getByRole('button', { name: 'Import and validate' }).click();
  await expect(page.getByText(/synthetic-24h\.csv: VALID/)).toBeVisible({ timeout: 120_000 });
  out.push(`Import and validation of ${csv.split('\n').length - 1} laps (${(csv.length / 1048576).toFixed(1)} MB): ${Date.now() - t0} ms`);
  t0 = Date.now();
  await page.goto('#/wec/timing');
  await expect(page.getByText(/Driver management/i).first()).toBeVisible({ timeout: 120_000 });
  out.push(`WEC timing analysis render (62 cars): ${Date.now() - t0} ms; JS heap ${mb(await heap())}`);

  await page.getByRole('button', { name: 'Create report' }).click();
  await expect(page).toHaveURL(/#\/reports\//);
  const one = await page.evaluate(() => (JSON.parse(localStorage.getItem('apex.reports') ?? '[]') as object[])[0]);
  const size = JSON.stringify(one).length;
  out.push(`One stint report from this file: ${(size / 1024).toFixed(1)} kB in localStorage`);
  const fit = await page.evaluate(r => {
    const list: object[] = [];
    let lo = 1, hi = 100_000;
    while (lo < hi) { // largest count that fits under the quota, binary search
      const mid = (lo + hi + 1) >> 1;
      list.length = 0;
      for (let i = 0; i < mid; i++) list.push({ ...r, id: `perf${i}` });
      try { localStorage.setItem('apex.reports', JSON.stringify(list)); lo = mid; } catch { hi = mid - 1; }
    }
    return lo;
  }, one);
  out.push(`Reports of that size that fit in localStorage: ${fit} (${((fit * size) / 1048576).toFixed(1)} MB)`);
  const n = Math.min(fit, 500);
  await page.evaluate(([r, k]) => localStorage.setItem('apex.reports', JSON.stringify(Array.from({ length: k as number }, (_, i) => ({ ...(r as object), id: `perf${i}`, title: `Report ${i}` })))), [one, n]);
  t0 = Date.now();
  await page.goto('#/reports');
  await page.reload();
  await expect(page.getByText(`Report ${n - 1}`, { exact: true })).toBeVisible({ timeout: 120_000 });
  out.push(`Reports list with ${n} reports: ${Date.now() - t0} ms (page load included); JS heap ${mb(await heap())}`);
  await page.evaluate(() => localStorage.removeItem('apex.reports'));

  console.log(`\n[${info.project.name}]\n${out.join('\n')}`);
  expect(errors).toEqual([]);
});

test('a large dataset (120 MB unless APEX_PERF_MB): restored from a v3 backup, persisted, checked and backed up again', async ({ page, errors }, info) => {
  test.setTimeout(900_000);
  const MB = Number(process.env.APEX_PERF_MB ?? 120);
  const { writeFileSync, openSync, readSync, fstatSync, closeSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { writeBackupV3 } = await import('../src/data/backupStream.ts');
  const { fingerprint } = await import('../src/lib/fingerprint.ts');
  const bytes = new Uint8Array(MB * 1048576);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24; // synthetic
  const id = await fingerprint(bytes);
  const meta = { id, kind: 'imported-file' as const, name: `synthetic-${MB}MB.bin`, championship: 'wec' as const, source: 'synthetic performance test', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: id.slice(0, 12), fields: [], records: 1, bytes: bytes.length, storage: 'indexeddb' as const };
  const input = `${tmpdir()}/apex-perf-${MB}-${process.pid}.ndjson`;
  writeFileSync(input, Buffer.from(await (await writeBackupV3([{ meta, load: async () => ({ original: bytes, processed: null }) }], [], [], 'complete')).blob.arrayBuffer()));
  const tail = (file: string) => { const fd = openSync(file, 'r'), size = fstatSync(fd).size, buf = Buffer.alloc(Math.min(size, 1 << 20)); readSync(fd, buf, 0, buf.length, size - buf.length); closeSync(fd); return { size, last: JSON.parse(buf.toString('utf8').trimEnd().split('\n').at(-1)!) }; };
  const peak = () => page.evaluate(() => (window as unknown as { __peak?: number }).__peak ?? null);
  const watch = () => page.evaluate(() => {
    const w = window as unknown as { __peak: number; __t?: number };
    w.__peak = 0; clearInterval(w.__t);
    w.__t = setInterval(() => { const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory; if (m) w.__peak = Math.max(w.__peak, m.usedJSHeapSize); }, 100) as unknown as number;
  });
  const stored = () => page.evaluate(k => new Promise<unknown>(res => { const o = indexedDB.open('apex-engineering'); o.onsuccess = () => { const q = o.result.transaction('datasets').objectStore('datasets').get(k); q.onsuccess = () => { const v = q.result; res(v instanceof Uint8Array ? { bytes: v.length } : v ?? null); }; }; }), `orig:${id}`);
  await page.goto('#/settings/storage');
  await settle(page);
  await watch();
  let t0 = Date.now();
  await page.locator('input[type=file][accept*=json]').setInputFiles(input);
  await page.getByRole('button', { name: 'Restore selected' }).click({ timeout: 600_000 });
  await expect(page.getByText(/Restored: /)).toBeVisible({ timeout: 600_000 });
  const restoreMs = Date.now() - t0, restorePeak = await peak();
  await page.reload();
  await expect(page.getByText(meta.name).first()).toBeVisible({ timeout: 60_000 });
  const how = await stored();
  await page.getByRole('button', { name: /Check stored data/ }).click();
  await expect(page.getByText(/Checked .*: 1 datasets\./)).toBeVisible({ timeout: 300_000 });
  await expect(page.getByText(/problem\(s\) found/)).toHaveCount(0);
  await watch();
  t0 = Date.now();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 600_000 }), page.getByRole('button', { name: 'Complete backup' }).click()]);
  const out = tail((await download.path())!);
  const backupMs = Date.now() - t0, backupPeak = await peak();
  expect(out.last.manifest.datasets[0].sha256).toBe(id);
  rmSync(input);
  const mb = (n: number | null) => (n === null || n === 0 ? 'not reported' : `${(n / 1048576).toFixed(0)} MB`);
  console.log(`\n[${info.project.name}] ${MB} MB dataset: restore ${restoreMs} ms (peak JS heap ${mb(restorePeak)}), stored as ${JSON.stringify(how)}, integrity check passed; backup again ${backupMs} ms, file ${(out.size / 1048576).toFixed(0)} MB (peak JS heap ${mb(backupPeak)}), fingerprint matches.`);
  expect(errors).toEqual([]);
});
