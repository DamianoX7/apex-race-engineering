// Stable dataset identifiers: SHA-256 of canonical JSON (object keys sorted), so the same data always gets the same id.

export function canonical(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().filter(k => obj[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
}

export async function sha256(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Fingerprint of any value: raw bytes (original files) and strings as-is, everything else as canonical JSON. */
export const fingerprint = (value: unknown) =>
  sha256(value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : typeof value === 'string' ? value : canonical(value));

export const shortId = (fp: string) => fp.slice(0, 12);
