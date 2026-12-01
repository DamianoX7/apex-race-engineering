// Builds public/data/wec/*.json from Wikipedia (CC BY-SA 4.0): calendar, entries, race classifications, standings.
// Usage: npm run data:wec [-- 2024 2025 2026]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { column, int, number, wikitables, type Cell } from './wiki.ts';
import type { WecEntry, WecIndex, WecResult, WecRound, WecSeason, WecStanding } from '../src/data/wec/dataset.ts';

const UA = 'ApexEngineeringDatasetBuilder/0.1 (personal project; low volume)';
const OUT = new URL('../public/data/wec/', import.meta.url);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

// Pages are cached on disk so re-runs don't hit the API again; pass --refresh to fetch fresh revisions.
const CACHE = new URL('./.cache/', import.meta.url);
const REFRESH = process.argv.includes('--refresh');

async function page(title: string): Promise<{ html: string; revision: number; title: string } | null> {
  const file = new URL(`${encodeURIComponent(title)}.json`, CACHE);
  if (!REFRESH && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=text|revid&formatversion=2&format=json&redirects=1`;
  for (let attempt = 1; ; attempt++) {
    await wait(1500);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const body = await res.text();
    // Wikipedia answers throttled clients with plain text; back off and retry.
    if (!body.startsWith('{')) {
      if (attempt === 4) throw new Error(`Wikipedia refused ${title}: ${body.slice(0, 80)}`);
      console.warn(`  throttled on ${title}, waiting ${20 * attempt} s`);
      await wait(20_000 * attempt);
      continue;
    }
    const json = JSON.parse(body) as { parse?: { text: string; revid: number; title: string } };
    const out = json.parse ? { html: json.parse.text, revision: json.parse.revid, title: json.parse.title } : null;
    mkdirSync(CACHE, { recursive: true });
    if (out) writeFileSync(file, JSON.stringify(out));
    return out;
  }
}

const wikiUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

function isoDate(text: string, season: number): string | null {
  const m = text.toLowerCase().match(/(\d{1,2})(?:\s*[–-]\s*\d{1,2})?\s+([a-z]+)/);
  const month = m ? MONTHS.indexOf(m[2]) : -1;
  return m && month >= 0 ? `${season}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function duration(name: string): WecRound['duration'] {
  const h = name.match(/(\d+)\s*Hours/i), km = name.match(/(\d+)\s*km/i);
  return h ? { hours: +h[1] } : km ? { km: +km[1] } : {};
}

const rows = (g: Cell[][], from: number) => g.slice(from).filter(r => r.some(c => c.text));

function parseEntries(tables: ReturnType<typeof wikitables>): WecEntry[] {
  const entries = new Map<string, WecEntry>();
  for (const t of tables) {
    const cls = /hypercar/i.test(t.heading) ? 'Hypercar' : /lmgt3/i.test(t.heading) ? 'LMGT3' : null;
    const g = t.grid, no = column(g, 'No.'), drv = column(g, 'Drivers'), team = column(g, 'Entrant'), car = column(g, 'Car');
    if (!cls || no < 0 || drv < 0 || team < 0) continue;
    for (const r of rows(g, 1)) {
      const number = r[no]?.text.replace(/[^\dA-Z]/gi, '');
      if (!number || !/^\d+$/.test(number)) continue;
      const key = `${cls}-${number}`;
      const e = entries.get(key) ?? { number, class: cls, team: r[team].text, car: r[car]?.text ?? '', drivers: [] };
      for (const p of r[drv]?.parts ?? []) if (!e.drivers.some(d => d.name === p.text)) e.drivers.push({ name: p.text, nationality: p.flag });
      entries.set(key, e);
    }
  }
  return [...entries.values()];
}

function parseRace(html: string): WecResult[] | null {
  // The classification is the largest table with Pos, Class and Laps columns (Le Mans articles use other headings).
  const t = wikitables(html)
    .filter(x => column(x.grid, 'Pos') >= 0 && column(x.grid, 'Class') >= 0 && column(x.grid, 'Laps') >= 0 && column(x.grid, 'Hyperpole') < 0 && !/qualif/i.test(x.heading))
    .sort((a, b) => b.grid.length - a.grid.length)[0];
  if (!t) return null;
  const g = t.grid;
  const c = { pos: column(g, 'Pos'), cls: column(g, 'Class'), no: column(g, 'No'), team: column(g, 'Team'), drv: column(g, 'Driver'), car: column(g, 'Car', 'Chassis'), laps: column(g, 'Laps'), time: column(g, 'Time') };
  const seen = new Set<string>(), out: WecResult[] = [], perClass = new Map<string, number>();
  for (const r of rows(g, 1)) {
    const posText = r[c.pos]?.text ?? '', number = r[c.no]?.text.replace(/[^\d]/g, '') ?? '';
    const cls = (r[c.cls]?.parts ?? []).map(p => p.text).join(' ');
    if (!number || !cls || /^pos/i.test(posText) || /^class$/i.test(cls)) continue;
    const key = `${posText}|${number}`;
    if (seen.has(key)) continue; // second row of an entry (engine line) repeats the spanned cells
    seen.add(key);
    const position = int(posText);
    const classPosition = position === null ? null : (perClass.get(cls) ?? 0) + 1;
    if (position !== null) perClass.set(cls, classPosition!);
    out.push({
      position, classPosition, class: cls, number, team: r[c.team]?.text ?? '', car: r[c.car]?.text ?? '',
      // ‡ and † are footnote markers on class winners and penalties, not part of the time.
      drivers: (r[c.drv]?.parts ?? []).map(p => p.text), laps: int(r[c.laps]?.text), time: r[c.time]?.text.replace(/[‡†*]+$/, '').trim() || null,
      status: position === null ? posText || 'NC' : null,
    });
  }
  return out.length ? out : null;
}

function parseStandings(tables: ReturnType<typeof wikitables>): Record<string, WecStanding[]> {
  const out: Record<string, WecStanding[]> = {};
  for (const t of tables) {
    if (!/championship|trophy|cup/i.test(t.heading) || /^drivers'? championships$/i.test(t.heading)) continue;
    const g = t.grid, pos = column(g, 'Pos'), pts = column(g, 'Points');
    const name = column(g, 'Driver', 'Manufacturer', 'Team');
    if (pos < 0 || name < 0) continue;
    const detailCol = /driver/i.test(g[0]?.[name]?.text ?? '') ? column(g, 'Team') : column(g, 'Car');
    const list: WecStanding[] = [];
    for (const r of rows(g, 1)) {
      if (/^pos/i.test(r[pos]?.text ?? '')) continue;
      const points = number((pts >= 0 ? r[pts] : r.at(-1))?.text);
      for (const p of r[name]?.parts ?? []) {
        if (!p.text || list.some(s => s.name === p.text && s.points === points)) continue;
        list.push({ position: int(r[pos]?.text), name: p.text, nationality: p.flag, points, detail: detailCol >= 0 && detailCol !== name ? r[detailCol]?.text : undefined });
      }
    }
    if (list.length) out[t.heading] = list;
  }
  return out;
}

async function season(year: number): Promise<WecSeason | null> {
  const title = `${year} FIA World Endurance Championship`;
  const p = await page(title);
  if (!p) { console.warn(`no page for ${year}`); return null; }
  const tables = wikitables(p.html);
  const sources = [{ title: p.title, url: wikiUrl(p.title), revision: p.revision }];

  const cal = tables.find(t => /calendar/i.test(t.heading));
  const winners = tables.find(t => column(t.grid, 'Hypercar winner') >= 0 || /race results/i.test(t.heading));
  const reports = new Map<number, string>();
  if (winners) {
    const rc = column(winners.grid, 'Rnd'), rep = column(winners.grid, 'Report');
    for (const r of rows(winners.grid, 1)) {
      const rnd = int(r[rc]?.text), href = r[rep]?.html.match(/href="\/wiki\/([^"#]+)"/)?.[1];
      if (rnd && href && !reports.has(rnd)) reports.set(rnd, decodeURIComponent(href).replace(/_/g, ' '));
    }
  }

  const rounds: WecRound[] = [];
  if (cal) {
    const g = cal.grid, rc = column(g, 'Rnd'), race = column(g, 'Race'), circuit = column(g, 'Circuit'), loc = column(g, 'Location'), dt = column(g, 'Date');
    for (const r of rows(g, 1)) {
      const rnd = int(r[rc]?.text);
      if (!rnd || rounds.some(x => x.round === rnd)) continue;
      const article = reports.get(rnd);
      const name = r[race]?.text ?? '';
      let results: WecResult[] | null = null;
      if (article) {
        const a = await page(article);
        if (a) { results = parseRace(a.html); sources.push({ title: a.title, url: wikiUrl(a.title), revision: a.revision }); }
      }
      rounds.push({ round: rnd, name, circuit: r[circuit]?.text ?? '', country: r[loc]?.parts[0]?.flag ?? r[loc]?.text, date: isoDate(r[dt]?.text ?? '', year), duration: duration(name), article, results });
      console.log(`  ${year} R${rnd} ${name}: ${results ? `${results.length} classified rows` : 'no results'}`);
    }
  }
  return { season: year, generatedAt: new Date().toISOString(), sources, rounds, entries: parseEntries(tables), standings: parseStandings(tables) };
}

const years = process.argv.slice(2).filter(a => /^\d{4}$/.test(a)).map(Number);
const list = years.length ? years : [2024, 2025, new Date().getFullYear()].filter((y, i, a) => a.indexOf(y) === i);
mkdirSync(OUT, { recursive: true });
const index: WecIndex = { generatedAt: new Date().toISOString(), seasons: [] };
for (const y of list) {
  const s = await season(y);
  if (!s) continue;
  writeFileSync(new URL(`${y}.json`, OUT), JSON.stringify(s));
  index.seasons.push({ season: y, file: `${y}.json` });
  console.log(`${y}: ${s.rounds.length} rounds, ${s.entries.length} entries, ${Object.keys(s.standings).length} standings tables`);
}
writeFileSync(new URL('index.json', OUT), JSON.stringify(index, null, 1));
