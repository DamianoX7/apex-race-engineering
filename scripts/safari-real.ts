// Real Safari smoke test over WebDriver (APEX 0.7). Playwright's WebKit is not Safari: this drives the Safari app itself
// through safaridriver, without extra dependencies. Needs, once, in your own terminal: `sudo safaridriver --enable` and
// Safari ▸ Settings ▸ Developer ▸ "Allow remote automation". The APEX server serves dist/ on one origin, so the HttpOnly
// cookie session is checked too (synthetic account, in-memory database). Usage: npm run e2e:safari
// Exit codes: 0 passed, 1 a check failed, 2 Safari automation unavailable (report: NOT PERFORMED).
import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { writeBackupV3 } from '../src/data/backupStream.ts';
import { fingerprint } from '../src/lib/fingerprint.ts';

const APP = 'http://127.0.0.1:8791', WD = 'http://127.0.0.1:4724';
const ROUTES = ['#/', '#/f1', '#/wec', '#/wec/timing', '#/validation', '#/validation/models', '#/compare', '#/compare/providers', '#/documentation/models',
  '#/reports', '#/analysis/history', '#/tools/strategy?c=f1', '#/tools/strategy?c=wec', '#/settings', '#/settings/storage', '#/settings/sync', '#/about'];
const procs: ChildProcess[] = [];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const root = new URL('..', import.meta.url).pathname;
const PERF_FILE = `${root}dist/safari-perf.ndjson`, STATIC = 'http://127.0.0.1:8793', CROSS_API = 'http://localhost:8792/api';

async function until(url: string) {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ } await sleep(250); }
  throw new Error(`${url} did not start`);
}
async function wd(method: string, path: string, body?: unknown) {
  const res = await fetch(WD + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json() as { value: { error?: string; message?: string } & Record<string, unknown> };
  if (j.value?.error) throw new Error(`${j.value.error}: ${j.value.message}`);
  return j.value;
}
function stop(code: number): never { for (const p of procs) p.kill(); process.exit(code); }

procs.push(spawn('node', ['server/index.ts'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: '8791', APEX_DB: ':memory:', APEX_STATIC_DIR: 'dist', APEX_ALLOWED_ORIGINS: '' } }));
// Cross-site deployment (0.8): the app on a static host without the server (like GitHub Pages) and the server on
// another site (localhost is not the same site as 127.0.0.1).
procs.push(spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '8793', '--strictPort'], { cwd: root, stdio: 'ignore' }));
procs.push(spawn('node', ['server/index.ts'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: '8792', APEX_DB: ':memory:', APEX_ALLOWED_ORIGINS: STATIC } }));
procs.push(spawn('safaridriver', ['-p', '4724'], { stdio: 'ignore' }));
await until(`${APP}/api/health`);
await until(`${STATIC}/`);
await until('http://127.0.0.1:8792/api/health');
await until(`${WD}/status`);

let id: string;
try { id = (await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId as string; }
catch (e) {
  console.error(`NOT PERFORMED: Safari refused automation (${(e as Error).message}).\nRun \`sudo safaridriver --enable\` once and turn on Safari ▸ Settings ▸ Developer ▸ "Allow remote automation", then run npm run e2e:safari again.`);
  stop(2);
}
const s = `/session/${id}`;
const run = <T>(script: string, args: unknown[] = []) => wd('POST', `${s}/execute/sync`, { script, args }) as unknown as Promise<T>;
const runAsync = <T>(script: string, args: unknown[] = []) => wd('POST', `${s}/execute/async`, { script: `const done = arguments[arguments.length - 1]; ${script}`, args }) as unknown as Promise<T>;
const waitUntil = async (what: string, test: () => Promise<boolean>, ms = 60_000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(250); } throw new Error(`timed out waiting for ${what}`); };
const click = async (xpath: string) => { const el = await wd('POST', `${s}/element`, { using: 'xpath', value: xpath }); await wd('POST', `${s}/element/${Object.values(el)[0]}/click`, {}); };
const statText = () => run<string>(`return [...document.querySelectorAll('main *')].map(e => e.textContent.trim()).find(t => /^\\d+ · \\d+$/.test(t)) ?? ''`);
const IDB_COUNT = `const o = indexedDB.open('apex-engineering'); o.onerror = () => done(-1); o.onsuccess = () => { const r = o.result.transaction('datasets').objectStore('datasets').count(IDBKeyRange.bound('report:', 'report:\\uffff')); r.onsuccess = () => { o.result.close(); done(r.result); }; };`;
const failures: string[] = [];
try {
  const caps = await wd('GET', `${s}/window/rect`).catch(() => null);
  await wd('POST', `${s}/window/rect`, { width: 1280, height: 900 }).catch(() => undefined);
  await wd('POST', `${s}/url`, { url: `${APP}/#/` });
  await run(`localStorage.setItem('apex.lang', '"en"')`);
  const version = await run<string>('return navigator.userAgent');
  console.log(`Safari: ${version}${caps ? '' : ' (window size not reported)'}`);
  for (const r of ROUTES) {
    await wd('POST', `${s}/url`, { url: `${APP}/${r}` });
    let state: { h1: string | null; busy: boolean; overflow: number; empty: boolean } = { h1: null, busy: true, overflow: 0, empty: true };
    for (let i = 0; i < 80 && (state.h1 === null || state.busy); i++) {
      await sleep(250);
      state = await run(`const m = document.querySelector('main'); const h = m && m.querySelector('h1');
        return { h1: h ? h.textContent : null, busy: !!m && /Loading|Reading browser storage|Fetching/.test(m.innerText), overflow: document.documentElement.scrollWidth - window.innerWidth, empty: !m || !m.innerText.trim() };`);
    }
    const ok = state.h1 !== null && !state.empty && state.overflow <= 0;
    if (!ok) failures.push(`${r}: ${state.h1 === null ? 'no heading' : state.empty ? 'empty main' : `${state.overflow}px horizontal overflow`}`);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${r} — ${state.h1 ?? '(no heading)'}${state.busy ? ' (still loading after 20 s)' : ''}`);
  }
  // Same-origin cloud session: the cookie is HttpOnly (invisible to scripts) yet authenticates the next request.
  const cookie = await wd('POST', `${s}/execute/async`, { args: [], script: `const done = arguments[arguments.length - 1];
    const h = { 'Content-Type': 'application/json', 'X-APEX-CSRF': '1' };
    fetch('/api/auth/register', { method: 'POST', headers: h, credentials: 'include', body: JSON.stringify({ email: 'safari@example.test', password: 'synthetic test password' }) })
      .then(r => r.json()).then(() => fetch('/api/auth/session', { credentials: 'include' })).then(r => r.json().then(j => done({ status: r.status, email: j.user && j.user.email, visible: document.cookie })))
      .catch(e => done({ status: 0, error: String(e) }));` }) as unknown as { status: number; email?: string; visible: string };
  const cookieOk = cookie.status === 200 && cookie.email === 'safari@example.test' && !/apex_session/i.test(cookie.visible ?? '');
  if (!cookieOk) failures.push(`cookie session: ${JSON.stringify(cookie)}`);
  console.log(`${cookieOk ? 'PASS' : 'FAIL'} same-origin HttpOnly cookie session (status ${cookie.status}; visible to scripts: ${JSON.stringify(cookie.visible ?? '')})`);
  // Cross-site: the token from the response is kept in page memory and sent as a bearer token; no cookie is set, so a
  // request carrying cookies only is not signed in.
  await wd('POST', `${s}/url`, { url: `${STATIC}/#/about` });
  const cross = await runAsync<{ session: number; cookieOnly: number; error?: string }>(`const api = '${CROSS_API}';
    fetch(api + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'cross@example.test', password: 'synthetic test password' }) })
      .then(r => r.json()).then(j => Promise.all([fetch(api + '/auth/session', { headers: { Authorization: 'Bearer ' + j.token } }), fetch(api + '/auth/session', { credentials: 'include' })]))
      .then(([a, b]) => done({ session: a.status, cookieOnly: b.status })).catch(e => done({ session: 0, cookieOnly: 0, error: String(e) }));`);
  const crossOk = cross.session === 200 && cross.cookieOnly === 401;
  if (!crossOk) failures.push(`cross-site memory session: ${JSON.stringify(cross)}`);
  console.log(`${crossOk ? 'PASS' : 'FAIL'} cross-site deployment: bearer token from page memory accepted (HTTP ${cross.session}); cookies alone are not signed in (HTTP ${cross.cookieOnly})`);
  // IndexedDB storage (0.8): a 0.7 browser with 1,500 reports in localStorage, the move, growth to 4,500, deletion.
  await wd('POST', `${s}/url`, { url: `${APP}/api/health` });
  await runAsync(`localStorage.clear(); sessionStorage.clear(); const d = indexedDB.deleteDatabase('apex-engineering'); d.onsuccess = d.onerror = () => done(true); d.onblocked = () => setTimeout(() => done(true), 2000);`);
  await run(`const r = (i) => ({ id: 'saf' + i, type: 'stints', title: 'Synthetic ' + i, championship: 'wec', season: 2025, event: 'Synthetic', circuit: 'Test', session: 'Race', createdAt: new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString(), updatedAt: '2026-11-01T00:00:00.000Z', sources: [], link: '', params: {}, findings: [{ text: 'x'.repeat(700), kind: 'calculated' }], tables: [], charts: [], notes: '', schema: 2, appVersion: '0.7.0', methods: [] });
    localStorage.setItem('apex.reports', JSON.stringify(Array.from({ length: 1500 }, (_, i) => r(i))));
    localStorage.setItem('apex.configs', JSON.stringify([{ id: 'c1', name: 'Synthetic', type: 'wec-timing', championship: 'wec', version: 1, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', params: {}, extra: null, dataset: null, history: [] }]));
    localStorage.setItem('apex.schema', '2'); localStorage.setItem('apex.lang', '"en"');`);
  await wd('POST', `${s}/url`, { url: `${APP}/#/settings/storage` });
  await waitUntil('1,500 migrated reports on the Storage page', async () => (await statText()) === '1500 · 1');
  const moved = await run<[string | null, string | null]>(`return [localStorage.getItem('apex.schema'), localStorage.getItem('apex.reports')]`);
  const inIdb = await runAsync<number>(IDB_COUNT);
  const migOk = moved[0] === '3' && moved[1] === null && inIdb === 1500;
  if (!migOk) failures.push(`migration: schema ${moved[0]}, localStorage copy ${moved[1] ? 'kept' : 'removed'}, ${inIdb} reports in IndexedDB`);
  console.log(`${migOk ? 'PASS' : 'FAIL'} 1,500 reports moved from localStorage to IndexedDB (schema ${moved[0]}, ${inIdb} in IndexedDB, localStorage ${moved[1] ? 'not freed' : 'freed'})`);
  await runAsync(`const o = indexedDB.open('apex-engineering'); o.onsuccess = () => { const t = o.result.transaction('datasets', 'readwrite'); const st = t.objectStore('datasets');
    for (let i = 1500; i < 4500; i++) st.put({ id: 'saf' + i, type: 'stints', title: 'Synthetic ' + i, championship: 'wec', season: 2025, event: 'Synthetic', circuit: 'Test', session: 'Race', createdAt: new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString(), updatedAt: '2026-11-01T00:00:00.000Z', sources: [], link: '', params: {}, findings: [{ text: 'x'.repeat(700), kind: 'calculated' }], tables: [], charts: [], notes: '', schema: 2, appVersion: '0.7.0', methods: [] }, 'report:saf' + i);
    t.oncomplete = () => { o.result.close(); done(true); }; t.onerror = () => done(false); };`);
  await wd('POST', `${s}/refresh`, {});
  await waitUntil('4,500 reports listed', async () => (await statText()) === '4500 · 1');
  console.log('PASS 4,500 reports (about 9 × the 0.7 Safari limit) listed from IndexedDB after a reload');
  await click(`//button[contains(., 'Delete all reports')]`);
  await click(`//dialog[@open]//button[normalize-space(.)='Delete']`);
  await waitUntil('the deletion to reach IndexedDB', async () => (await runAsync<number>(IDB_COUNT)) === 0);
  await wd('POST', `${s}/refresh`, {});
  await waitUntil('an empty list after a reload', async () => (await statText()) === '0 · 1');
  console.log('PASS all reports deleted through the Storage page; IndexedDB empty after a reload');
  // Large dataset (0.8), SYNTHETIC: one original of SAFARI_PERF_MB (120) MB restored from a v3 backup through the Storage
  // page, stored in parts, checked and backed up again. safaridriver can't upload files, so the page fetches the file
  // and hands it to the file input. Safari reports no JS heap size: times only.
  const MB = Number(process.env.SAFARI_PERF_MB ?? 120);
  const bytes = new Uint8Array(MB * 1048576);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24;
  const dsId = await fingerprint(bytes);
  const meta = { id: dsId, kind: 'imported-file' as const, name: `synthetic-${MB}MB.bin`, championship: 'wec' as const, source: 'synthetic performance test', season: null, event: null, session: null, retrievedAt: '2026-11-20T00:00:00.000Z', version: dsId.slice(0, 12), fields: [], records: 1, bytes: bytes.length, storage: 'indexeddb' as const };
  writeFileSync(PERF_FILE, Buffer.from(await (await writeBackupV3([{ meta, load: async () => ({ original: bytes, processed: null }) }], [], [], 'complete')).blob.arrayBuffer()));
  const has = (re: string) => run<boolean>(`return new RegExp(${JSON.stringify(re)}).test(document.querySelector('main')?.innerText ?? '')`);
  let t0 = Date.now();
  const handed = await runAsync<string>(`fetch('/safari-perf.ndjson').then(r => r.blob()).then(b => { const dt = new DataTransfer(); dt.items.add(new File([b], 'safari-perf.ndjson')); const i = document.querySelector('input[type=file][accept*=ndjson]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); done('ok'); }).catch(e => done(String(e)));`);
  if (handed !== 'ok') throw new Error(`the backup could not be handed to the page: ${handed}`);
  await waitUntil('the backup check', () => has('Restore selected'), 300_000);
  await click(`//button[contains(., 'Restore selected')]`);
  await waitUntil('the restore', () => has('Restored: '), 600_000);
  const restoreMs = Date.now() - t0;
  await wd('POST', `${s}/refresh`, {});
  await waitUntil('the dataset after a reload', () => has(`synthetic-${MB}MB\\.bin`));
  const stored = await runAsync<unknown>(`const o = indexedDB.open('apex-engineering'); o.onsuccess = () => { const q = o.result.transaction('datasets').objectStore('datasets').get('orig:${dsId}'); q.onsuccess = () => { const v = q.result; o.result.close(); done(v instanceof Uint8Array ? { bytes: v.length } : v ?? null); }; };`);
  await click(`//button[contains(., 'Check stored data')]`);
  await waitUntil('the integrity check', () => has('Checked .*: 1 datasets\\.'), 300_000);
  const problems = await has('problem\\(s\\) found');
  await run(`window.__b = null; const o = URL.createObjectURL; URL.createObjectURL = b => { window.__b = b; return o.call(URL, b); };`);
  t0 = Date.now();
  await click(`//button[contains(., 'Complete backup')]`);
  await waitUntil('the backup file', () => run<boolean>('return !!window.__b'), 600_000);
  const backupMs = Date.now() - t0;
  const back = await runAsync<{ size: number; sha: string }>(`window.__b.slice(Math.max(0, window.__b.size - 1048576)).text().then(t => done({ size: window.__b.size, sha: JSON.parse(t.trimEnd().split('\\n').pop()).manifest.datasets[0].sha256 }));`);
  const st = stored as { apexParts?: number; bytes?: number } | null;
  const bigOk = st?.apexParts === Math.ceil(bytes.length / (64 * 1048576)) && st.bytes === bytes.length && !problems && back.sha === dsId;
  if (!bigOk) failures.push(`${MB} MB dataset: stored ${JSON.stringify(stored)}, problems ${problems}, backup fingerprint ${back.sha === dsId ? 'matches' : 'differs'}`);
  console.log(`${bigOk ? 'PASS' : 'FAIL'} ${MB} MB synthetic dataset: restore ${restoreMs} ms, stored as ${JSON.stringify(stored)}, integrity check ${problems ? 'found problems' : 'passed'}; backup again ${backupMs} ms (${(back.size / 1048576).toFixed(0)} MB file), fingerprint ${back.sha === dsId ? 'matches' : 'differs'}`);
  await runAsync(`const d = indexedDB.deleteDatabase('apex-engineering'); d.onsuccess = d.onerror = d.onblocked = () => done(true);`);
} catch (e) {
  failures.push(`WebDriver error: ${(e as Error).message}`);
} finally {
  await wd('DELETE', s).catch(() => undefined);
  rmSync(PERF_FILE, { force: true });
}
console.log(failures.length ? `\n${failures.length} failure(s):\n${failures.join('\n')}` : `\nAll ${ROUTES.length} routes, the cookie and cross-site sessions, the IndexedDB storage and the large-dataset checks passed in real Safari.`);
stop(failures.length ? 1 : 0);
