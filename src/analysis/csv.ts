// CSV reading for imported timing files: encoding detection, delimiter detection, quote-aware splitting, and the
// mapping from file columns to the fields APEX understands. Pure functions; the original bytes are never modified.

export const DELIMITERS = [';', ',', '\t', '|'] as const;
export type Delimiter = (typeof DELIMITERS)[number];
export const DELIMITER_LABEL: Record<Delimiter, string> = { ';': 'semicolon (;)', ',': 'comma (,)', '\t': 'tab', '|': 'pipe (|)' };
export const ENCODINGS = ['utf-8', 'utf-16le', 'utf-16be', 'windows-1252', 'iso-8859-1'] as const;

/** Decode file bytes. A byte-order mark decides; otherwise strict UTF-8, falling back to Windows-1252 with a warning. */
export function decodeBytes(bytes: Uint8Array, encoding?: string): { text: string; encoding: string; warning?: string } {
  const strip = (t: string) => t.replace(/^﻿/, '');
  if (!encoding) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'utf-8';
    else if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
    else {
      try { return { text: strip(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), encoding: 'utf-8' }; } catch {
        return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252', warning: 'The file is not valid UTF-8 and was decoded as Windows-1252. Check accented names in the preview, or choose another encoding.' };
      }
    }
  }
  return { text: strip(new TextDecoder(encoding).decode(bytes)), encoding };
}

/** Split one line, honouring double quotes ("" is a literal quote). Reports an unterminated quote instead of guessing. */
export function splitLine(line: string, d: string): { cells: string[]; error?: string } {
  const cells: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"' && cur.trim() === '') { quoted = true; cur = ''; } else if (ch === d) { cells.push(cur.trim()); cur = ''; } else cur += ch;
  }
  cells.push(cur.trim());
  return quoted ? { cells, error: 'unterminated quoted field' } : { cells };
}

export function detectDelimiter(line: string): Delimiter {
  let best: Delimiter = ';', count = -1;
  for (const d of DELIMITERS) {
    const n = splitLine(line, d).cells.length - 1;
    if (n > count) { best = d; count = n; }
  }
  return best;
}

export type CsvRow = { line: number; raw: string; cells: string[] };
/** Line numbers are physical lines of the file (line 1 = header). Blank lines are skipped. */
export function parseCsv(text: string, delimiter?: Delimiter) {
  const all = text.replace(/^﻿/, '').split(/\r\n|\n|\r/).map((t, i) => ({ line: i + 1, text: t })).filter(l => l.text.trim());
  const d = delimiter ?? detectDelimiter(all[0]?.text ?? '');
  const header = all[0] ? splitLine(all[0].text, d).cells : [];
  const errors: { line: number; message: string }[] = [];
  const rows: CsvRow[] = [];
  for (const l of all.slice(1)) {
    const r = splitLine(l.text, d);
    if (r.error) errors.push({ line: l.line, message: r.error });
    rows.push({ line: l.line, raw: l.text.trim(), cells: r.cells });
  }
  return { delimiter: d, header, rows, errors };
}

export const WEC_FIELDS = [
  { key: 'car', label: 'Car number', required: true, aliases: ['NUMBER', 'CAR_NUMBER', 'CAR', 'CAR_NO', 'NO'] },
  { key: 'lap', label: 'Lap number', required: true, aliases: ['LAP_NUMBER', 'LAP', 'LAP_NO', 'LAPNUM'] },
  { key: 'time', label: 'Lap time', required: true, aliases: ['LAP_TIME', 'LAPTIME'] },
  { key: 'driver', label: 'Driver name', required: false, aliases: ['DRIVER_NAME', 'DRIVER'] },
  { key: 'driverNo', label: 'Driver number in crew', required: false, aliases: ['DRIVER_NUMBER', 'DRIVER_NO'] },
  { key: 's1', label: 'Sector 1', required: false, aliases: ['S1_SECONDS', 'S1'] },
  { key: 's2', label: 'Sector 2', required: false, aliases: ['S2_SECONDS', 'S2'] },
  { key: 's3', label: 'Sector 3', required: false, aliases: ['S3_SECONDS', 'S3'] },
  { key: 'elapsed', label: 'Elapsed race time', required: false, aliases: ['ELAPSED'] },
  { key: 'hour', label: 'Time of day', required: false, aliases: ['HOUR'] },
  { key: 'pitIn', label: 'Crossed line in pit lane', required: false, aliases: ['CROSSING_FINISH_LINE_IN_PIT'] },
  { key: 'pitTime', label: 'Pit-lane time', required: false, aliases: ['PIT_TIME'] },
  { key: 'cls', label: 'Class', required: false, aliases: ['CLASS'] },
  { key: 'team', label: 'Team', required: false, aliases: ['TEAM'] },
  { key: 'manufacturer', label: 'Manufacturer', required: false, aliases: ['MANUFACTURER'] },
  { key: 'topSpeed', label: 'Top speed (km/h)', required: false, aliases: ['TOP_SPEED'] },
  { key: 'flag', label: 'Flag at finish line', required: false, aliases: ['FLAG_AT_FL'] },
] as const;
export type FieldKey = (typeof WEC_FIELDS)[number]['key'];
/** Field -> column name in the file (null = not mapped). */
export type Mapping = Partial<Record<FieldKey, string | null>>;
export type ImportSettings = { encoding: string; delimiter: Delimiter; mapping: Mapping };

export function autoMap(header: string[]): Mapping {
  const upper = header.map(h => h.trim().toUpperCase());
  const used = new Set<number>();
  const m: Mapping = {};
  for (const f of WEC_FIELDS) {
    const i = f.aliases.map(a => upper.indexOf(a)).find(x => x >= 0 && !used.has(x));
    m[f.key] = i === undefined ? null : header[i];
    if (i !== undefined) used.add(i);
  }
  return m;
}

/** Problems with a mapping: unmapped required fields, a driver identifier, and columns used twice. */
export function mappingProblems(m: Mapping): string[] {
  const out: string[] = [];
  for (const f of WEC_FIELDS) if (f.required && !m[f.key]) out.push(`${f.label} is not mapped`);
  if (!m.driver && !m.driverNo) out.push('Map a driver name or a driver number');
  const cols = Object.values(m).filter((c): c is string => !!c);
  for (const c of new Set(cols)) if (cols.filter(x => x === c).length > 1) out.push(`Column ${c} is mapped to more than one field`);
  return out;
}

/** Column index of each mapped field, matching names case-insensitively. */
export function columnIndex(header: string[], m: Mapping): Record<FieldKey, number> {
  const upper = header.map(h => h.trim().toUpperCase());
  return Object.fromEntries(WEC_FIELDS.map(f => [f.key, m[f.key] ? upper.indexOf(m[f.key]!.trim().toUpperCase()) : -1])) as Record<FieldKey, number>;
}
