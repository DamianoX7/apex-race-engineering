// Minimal Wikipedia HTML table reader for the WEC dataset script. Expands rowspan/colspan into a grid and keeps
// the first flag icon of each cell line (nationality).

export type Part = { text: string; flag?: string };
export type Cell = { text: string; parts: Part[]; html: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' };
export const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENTITIES[n] ?? m);

/** "…/Flag_of_the_United_States.svg/…" -> "United States". */
export function flagCountry(html: string): string | undefined {
  const m = html.match(/Flag_of_(?:the_)?([^./"]+?)\.svg/);
  // Variants such as "Switzerland_(Pantone)" name the same country.
  return m ? decodeURIComponent(m[1]).replace(/_/g, ' ').replace(/\s*\(.*\)$/, '') : undefined;
}

const strip = (html: string) => decode(html
  .replace(/<style[\s\S]*?<\/style>/g, '')
  .replace(/<sup[^>]*class="[^"]*reference[^"]*"[\s\S]*?<\/sup>/g, '')
  .replace(/<span[^>]*display:\s*none[\s\S]*?<\/span>/g, '')
  .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

export function cell(html: string): Cell {
  const parts = html.split(/<br\s*\/?>/i).map(h => ({ text: strip(h), flag: flagCountry(h) })).filter(p => p.text);
  return { text: parts.map(p => p.text).join(' / '), parts, html };
}

/** All tables in a page that carry the "wikitable" class, each as a grid of cells. */
export function wikitables(page: string): { heading: string; grid: Cell[][] }[] {
  const out: { heading: string; grid: Cell[][] }[] = [];
  const re = /<table class="[^"]*wikitable[^"]*"[^>]*>([\s\S]*?)<\/table>/g;
  for (let m; (m = re.exec(page)); ) {
    const before = page.slice(0, m.index);
    const headings = [...before.matchAll(/<h[234][^>]*id="([^"]+)"/g)];
    out.push({ heading: decode(headings.at(-1)?.[1] ?? '').replace(/_/g, ' '), grid: grid(m[1]) });
  }
  return out;
}

export function grid(tableHtml: string): Cell[][] {
  const carry: ({ cell: Cell; left: number } | null)[] = [];
  const rows: Cell[][] = [];
  for (const [, row] of tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const out: Cell[] = [];
    let col = 0;
    const fill = () => { while (carry[col] && carry[col]!.left > 0) { out[col] = carry[col]!.cell; carry[col]!.left--; col++; } };
    for (const [, , attrs, inner] of row.matchAll(/<(t[hd])([^>]*)>([\s\S]*?)<\/\1>/g)) {
      fill();
      const rs = +(attrs.match(/rowspan="?(\d+)/)?.[1] ?? 1), cs = +(attrs.match(/colspan="?(\d+)/)?.[1] ?? 1);
      const c = cell(inner);
      for (let k = 0; k < cs; k++) { out[col] = c; carry[col] = rs > 1 ? { cell: c, left: rs - 1 } : null; col++; }
    }
    fill();
    if (out.length) rows.push(out);
  }
  return rows;
}

/** Column index by header text (case-insensitive prefix match against the first rows). */
export function column(g: Cell[][], ...names: string[]): number {
  for (const row of g.slice(0, 3)) {
    const i = row.findIndex(c => names.some(n => c.text.toLowerCase().startsWith(n.toLowerCase())));
    if (i >= 0) return i;
  }
  return -1;
}

export const int = (s: string | undefined) => (s && /^\d+$/.test(s.trim()) ? +s.trim() : null);
export const number = (s: string | undefined) => {
  const m = s?.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? +m[0] : null;
};
