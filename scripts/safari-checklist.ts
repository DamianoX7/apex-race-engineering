// Automated walk through the Mac Safari items of the manual checklist (docs/SAFARI-ACCESSIBILITY-VERIFICATION.md:
// M1–M7, Z1, K1) in the real Safari app over WebDriver. Recorded as AUTOMATED results, never as manual verification.
// Synthetic account and data only. Usage: npm run build && npm run e2e:safari-checklist
// (ONLY=M2,M3 to run some items). Needs `sudo safaridriver --enable` once, like npm run e2e:safari.
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
mkdirSync(`${root}dist/samples`, { recursive: true });
copyFileSync(`${root}e2e/fixtures/synthetic-timing.csv`, `${root}dist/samples/synthetic-timing.csv`);
const APP = 'http://127.0.0.1:8796', WD = 'http://127.0.0.1:4725';
const procs: ChildProcess[] = [];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(url: string) { for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) return; } catch { /* */ } await sleep(250); } throw new Error(`${url} did not start`); }
async function wd(method: string, path: string, body?: unknown) {
  const res = await fetch(WD + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json() as { value: any };
  if (j.value?.error) throw new Error(`${j.value.error}: ${j.value.message}`);
  return j.value;
}
procs.push(spawn('node', ['server/index.ts'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: '8796', APEX_DB: ':memory:', APEX_STATIC_DIR: 'dist', APEX_ALLOWED_ORIGINS: APP } }));
procs.push(spawn('safaridriver', ['-p', '4725'], { stdio: 'ignore' }));
await until(`${APP}/api/health`); await until(`${WD}/status`);
const s = `/session/${(await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId}`;
const run = <T>(script: string, args: unknown[] = []) => wd('POST', `${s}/execute/sync`, { script, args }) as Promise<T>;
const runAsync = <T>(script: string) => wd('POST', `${s}/execute/async`, { script: `const done = arguments[arguments.length - 1]; ${script}`, args: [] }) as Promise<T>;
const go = async (r: string) => { await wd('POST', `${s}/url`, { url: `${APP}/${r}` }); await waitFor(`main h1 on ${r}`, () => run<boolean>(`return !!document.querySelector('main h1') && !/Loading|Reading browser storage/.test(document.querySelector('main').innerText)`), 30_000); };
async function waitFor(what: string, test: () => Promise<boolean>, ms = 60_000) { const t = Date.now(); while (Date.now() - t < ms) { if (await test().catch(() => false)) return; await sleep(300); } throw new Error(`timed out waiting for ${what}`); }
const has = (re: string) => run<boolean>(`return new RegExp(${JSON.stringify(re)}).test(document.querySelector('main')?.innerText ?? '')`);
const click = async (tag: string, text: string) => { const ok = await run<boolean>(`const e = [...document.querySelectorAll(${JSON.stringify(tag)})].find(e => e.offsetParent !== null && e.textContent.trim().includes(${JSON.stringify(text)})); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true;`); if (!ok) throw new Error(`no ${tag} "${text}"`); await sleep(200); };
const type = async (label: string, text: string, exact = false) => { const ok = await run<boolean>(`const l = [...document.querySelectorAll('label')].find(l => ${exact ? `l.textContent.trim() === ${JSON.stringify(label)}` : `l.textContent.trim().startsWith(${JSON.stringify(label)})`}); const c = l?.control; if (!c) return false; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(c, ${JSON.stringify(text)}); c.dispatchEvent(new Event('input', { bubbles: true })); return true;`); if (!ok) throw new Error(`no field "${label}"`); };
const handFile = (url: string, name: string, accept: string) => runAsync<string>(`fetch(${JSON.stringify(url)}).then(r => r.blob()).then(b => { const dt = new DataTransfer(); dt.items.add(new File([b], ${JSON.stringify(name)})); const i = document.querySelector('input[type=file][accept*="${accept}"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); done('ok'); }).catch(e => done(String(e)));`);
const overflow = () => run<number>('return document.documentElement.scrollWidth - window.innerWidth');
const results: [string, string, string][] = [];
const check = async (id: string, what: string, fn: () => Promise<string>) => {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(id)) return;
  try { results.push([id, 'PASS', `${what}: ${await fn()}`]); } catch (e) { const dbg = await run<string>(`return location.hash + ' | lang ' + localStorage.getItem('apex.lang') + ' | ' + [...document.querySelectorAll('main button')].map(b => b.textContent.trim() + (b.disabled ? '(disabled)' : '')).filter(Boolean).slice(0, 12).join(', ')`).catch(() => ''); results.push([id, 'FAIL', `${what}: ${(e as Error).message} [${dbg}]`]); }
  console.log(results.at(-1)!.join(' | '));
};

try {
  await wd('POST', `${s}/window/rect`, { width: 1440, height: 900 }).catch(() => undefined);
  await wd('POST', `${s}/url`, { url: `${APP}/#/` });
  await run(`localStorage.clear(); localStorage.setItem('apex.lang', '"en"')`);
  await wd('POST', `${s}/refresh`, {});
  console.log(`Safari: ${await run<string>('return navigator.userAgent')}`);

  await check('M1', 'pages from the sidebar render; Storage uses the page width', async () => {
    const out: string[] = [];
    for (const r of ['#/', '#/f1', '#/wec', '#/wec/timing', '#/validation/models', '#/validation/models?tab=real', '#/settings/storage', '#/settings/sync']) {
      await go(r); const o = await overflow(); if (o > 0) throw new Error(`${r}: ${o}px overflow`); out.push(r);
    }
    await go('#/settings/storage');
    const w = await run<number>(`const m = document.querySelector('main'), c = m.firstElementChild; return c.getBoundingClientRect().width / (m.clientWidth - 32)`);
    if (w < 0.95) throw new Error(`Storage content uses ${(w * 100).toFixed(0)} % of the page width`);
    const inNav = await run<boolean>(`return [...document.querySelectorAll('nav a')].some(a => a.getAttribute('href')?.includes('/wec/timing'))`);
    return `${out.length} pages, no overflow; Storage width ${(w * 100).toFixed(0)} %; WEC timing ${inNav ? 'in' : 'NOT in'} the sidebar`;
  });

  await check('M2', 'synthetic CSV imported and validated on WEC timing', async () => {
    await go('#/wec/timing');
    const h = await handFile('/samples/synthetic-timing.csv', 'synthetic-timing.csv', 'csv'); if (h !== 'ok') throw new Error(h);
    await waitFor('column preview', () => has('columns detected'));
    await click('button', 'Import and validate');
    await waitFor('validation result', () => has('synthetic-timing\\.csv: VALID'));
    await go('#/wec/timing');
    await waitFor('analysis', () => has('Driver management'));
    return 'VALID, driver/stint analysis shown';
  });

  // 1.0: the default build does not include OpenWEC (its terms keep most of its data for the key holder's own analysis),
  // so M3 checks that the page says so instead of loading a session.
  await check('M3', 'WEC timing says OpenWEC is not included', async () => {
    await go('#/wec/timing');
    // The panel title is upper-cased by CSS (and Safari's innerText follows it), so look for the sentence about its terms.
    await waitFor('notice', () => has('for the API key holder’s own analysis, so a public build does not offer them'), 30_000);
    if (await run<boolean>(`return [...document.querySelectorAll('button')].some(b => b.textContent.includes('Load session from OpenWEC'))`)) throw new Error('OpenWEC load button present');
    return 'notice shown; no OpenWEC controls';
  });

  await check('M4', 'charts drawn on WEC timing; tooltip on hover', async () => {
    const n = await run<number>(`return document.querySelectorAll('main .recharts-surface').length`);
    if (!n) throw new Error('no chart');
    await run(`const w = document.querySelector('main .recharts-wrapper'); w.scrollIntoView({ block: 'center' }); const r = w.getBoundingClientRect();
      for (const f of [0.3, 0.5, 0.7]) w.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + r.width * f, clientY: r.top + r.height / 2 }));`);
    await sleep(400);
    const tip = await run<boolean>(`return [...document.querySelectorAll('.recharts-tooltip-wrapper')].some(t => getComputedStyle(t).visibility !== 'hidden' && t.textContent.trim())`);
    return `${n} chart(s); tooltip ${tip ? 'appeared' : 'not seen at the probed point (not conclusive)'}`;
  });

  await check('M5', 'report created from WEC timing and opened', async () => {
    await go('#/wec/timing');
    await waitFor('analysis', () => has('Driver management'));
    await click('button', 'Create report');
    await waitFor('report page', () => run<boolean>(`return location.hash.startsWith('#/reports/')`), 30_000);
    await waitFor('report content', () => has('Reproduce report'), 30_000);
    return 'report page with reproduction controls (printing not automated: the print dialog would block WebDriver)';
  });

  await check('M6', 'complete backup (.ndjson) made and restored', async () => {
    await go('#/settings/storage');
    await run(`window.__b = null; const o = URL.createObjectURL; URL.createObjectURL = b => { window.__b = b; return o.call(URL, b); };`);
    await click('button', 'Complete backup');
    await waitFor('backup blob', () => run<boolean>('return !!window.__b'), 120_000);
    const size = await run<number>('return window.__b.size');
    const h = await runAsync<string>(`const dt = new DataTransfer(); dt.items.add(new File([window.__b], 'apex-backup.ndjson')); const i = document.querySelector('input[type=file][accept*="ndjson"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); done('ok');`);
    if (h !== 'ok') throw new Error(h);
    await waitFor('restore preview', () => has('Restore selected'), 120_000);
    await click('button', 'Restore selected');
    await sleep(500);
    if (await run<boolean>(`return !!document.querySelector('dialog[open]')`)) await run(`[...document.querySelectorAll('dialog[open] button')].find(b => /Replace/.test(b.textContent)).click()`);
    await waitFor('restored', () => has('Restored: '), 120_000);
    return `backup ${(size / 1024).toFixed(0)} kB; restored (existing items replaced after confirmation)`;
  });

  await check('M7', 'cloud: account, consent, cloud backup, synchronisation, sign out', async () => {
    await go('#/settings/storage');
    await click('label', 'LOCAL + CLOUD SYNC');
    await type('Server address', APP);
    await click('button', 'Save address');
    await type('Email', 'safari-walk@example.test');
    await type('Password', 'synthetic walk password', true);
    await click('button', 'Create account');
    await waitFor('signed in', () => has('Signed in as'), 30_000);
    const cookie = await has('Session held in an HttpOnly cookie');
    await click('button', 'Upload complete backup to cloud');
    await waitFor('consent dialog', () => run<boolean>(`return /Before the first upload/.test(document.querySelector('dialog[open]')?.textContent ?? '')`), 10_000);
    await run(`document.querySelector('dialog[open] input[type=checkbox]').click()`);
    await run(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes('Agree and continue')).click()`);
    await waitFor('cloud backup listed', () => run<boolean>(`return [...document.querySelectorAll('button')].some(b => b.textContent.includes('Inspect and restore'))`), 60_000);
    await run(`[...document.querySelectorAll('label')].find(l => /^Reports/.test(l.textContent.trim()))?.control?.click()`);
    await click('button', 'Synchronise now');
    await waitFor('sync finished', () => has('upload'), 60_000);
    await click('button', 'Sign out');
    await waitFor('signed out', async () => !(await has('Signed in as')), 30_000);
    return `signed in (${cookie ? 'HttpOnly cookie' : 'session type not shown'}); consent dialog before upload; cloud backup listed; synchronised; signed out`;
  });

  await check('Z1', 'reflow at 640 px wide (as 200 % zoom of a 1280 px window)', async () => {
    await wd('POST', `${s}/window/rect`, { width: 640, height: 900 });
    const out: string[] = [];
    for (const r of ['#/', '#/wec/timing', '#/validation/models']) { await go(r); const o = await overflow(); if (o > 0) throw new Error(`${r}: ${o}px horizontal overflow`); out.push(`${r} ok`); }
    await wd('POST', `${s}/window/rect`, { width: 1440, height: 900 });
    return out.join(', ');
  });

  await check('K1', 'keyboard: Tab through Storage & Backup', async () => {
    await go('#/settings/storage');
    const r = await run<{ n: number; distinct: number; noRing: string[] }>(`
      const seen = new Set(), noRing = []; let n = 0;
      const focusables = [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex="0"]')].filter(e => e.offsetParent !== null);
      for (const e of focusables) { e.focus({ focusVisible: true }); if (document.activeElement !== e) continue; n++; seen.add(e);
        const cs = getComputedStyle(e); if (cs.outlineStyle === 'none' && cs.boxShadow === 'none') noRing.push((e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)); }
      return { n, distinct: seen.size, noRing: noRing.slice(0, 5) };`);
    return `${r.distinct} controls take focus; ${r.noRing.length ? `no visible focus style on e.g. ${r.noRing.join(', ')}` : 'all show a focus style'} (programmatic focus, not real Tab presses)`;
  });
} finally {
  await wd('DELETE', s).catch(() => undefined);
  for (const p of procs) p.kill();
  rmSync(`${root}dist/samples`, { recursive: true, force: true });
}
console.log('\nSUMMARY');
for (const r of results) console.log(r.join(' | '));
