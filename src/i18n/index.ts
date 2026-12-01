// English/Korean UI. English strings are the keys; Korean comes from ko.ts. A missing translation shows the English
// text, so data values (names, events, messages from sources) pass through unchanged.
import { useSyncExternalStore } from 'react';
import { readJSON, writeJSON } from '../lib/storage.ts';
import { KO } from './ko.ts';

export type Lang = 'en' | 'ko';
const KEY = 'apex.lang';
const initial = (): Lang => {
  const saved = typeof localStorage === 'undefined' ? null : readJSON<Lang | null>(KEY, null);
  if (saved === 'en' || saved === 'ko') return saved;
  return typeof navigator !== 'undefined' && navigator.language?.startsWith('ko') ? 'ko' : 'en';
};
let lang: Lang = initial();
const listeners = new Set<() => void>();
const cache = new Map<string, string>();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const getLang = () => lang;
export function setLang(next: Lang) {
  lang = next;
  cache.clear();
  if (typeof localStorage !== 'undefined') writeJSON(KEY, next);
  if (typeof document !== 'undefined') document.documentElement.lang = next;
  listeners.forEach(l => l());
}
export const useLang = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => lang);

// Keys with {n} placeholders also translate strings that were built from the same template at run time
// (validation messages, notes): "Channel drs is not present…" matches "Channel {0} is not present…".
type Template = { prefix: string; re: RegExp; ko: string };
let templates: Template[] | null = null;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function compile(dict: Record<string, string>): Template[] {
  // Only templates with real words: '{0} · {1}' would split data such as team names.
  const out: Template[] = [];
  for (const [k, ko] of Object.entries(dict)) {
    if (!/\{\d+\}/.test(k) || (k.replace(/\{\d+\}/g, '').match(/[A-Za-z]/g)?.length ?? 0) < 3) continue;
    // A placeholder used twice must match the same text: the second use is a backreference.
    const seen = new Set<string>();
    const source = k.split(/\{(\d+)\}/).map((part, i) => {
      if (!(i % 2)) return escape(part);
      if (seen.has(part)) return `\\k<g${part}>`;
      seen.add(part);
      return `(?<g${part}>[\\s\\S]+?)`;
    }).join('');
    try { out.push({ prefix: k.slice(0, k.indexOf('{')), re: new RegExp(`^${source}$`), ko }); } catch { /* skip a key that cannot be a template */ }
  }
  return out.sort((a, b) => b.prefix.length - a.prefix.length);
}
function fromTemplate(s: string, dict: Record<string, string>): string | undefined {
  templates ??= compile(dict);
  for (const tpl of templates) {
    if (!s.startsWith(tpl.prefix)) continue;
    const m = tpl.re.exec(s);
    if (m) return tpl.ko.replace(/\{(\d+)\}/g, (_, n) => translate(m.groups?.[`g${n}`] ?? '', dict));
  }
  return undefined;
}
function translate(s: string, dict: Record<string, string>): string {
  const core = s.trim();
  if (!core || !/[A-Za-z]/.test(core)) return s;
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  const ko = dict[core] ?? fromTemplate(core, dict);
  const out = ko === undefined ? s : s.replace(core, () => ko);
  cache.set(s, out);
  return out;
}

/** Translate a UI string. `vars` fill {name} placeholders. Unknown strings come back unchanged. */
export function t(s: string, vars?: Record<string, unknown>): string {
  const out = lang === 'ko' && s ? (KO[s] ?? translate(s, KO)) : s;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : out;
}

/** Translate only plain strings; leave numbers and React elements alone. */
export const tn = <T,>(v: T): T => (typeof v === 'string' ? (t(v) as T) : v);

/** Run `fn` with the UI language set to `l` without notifying listeners: reports are written in canonical English. */
export function withLanguage<T>(l: Lang, fn: () => T): T {
  const saved = lang;
  lang = l;
  try { return fn(); } finally { lang = saved; }
}

let inverse: Map<string, string> | null = null;
const hangul = /[가-힣]/;
/**
 * Text of a stored report in the current language. Reports from 0.5 are stored in English and translated like any
 * UI text; reports created earlier in Korean are mapped back to English by exact match when the UI is English, and
 * shown as stored where no exact match exists. Numbers and other values pass through.
 */
export const rt = <T,>(v: T): T => {
  if (typeof v !== 'string') return v;
  if (!hangul.test(v)) return t(v) as T;
  if (lang === 'ko') return v;
  inverse ??= new Map(Object.entries(KO).filter(([k]) => !/\{\d+\}/.test(k)).map(([k, x]) => [x, k] as const).reverse());
  return (inverse.get(v.trim()) ?? v) as T;
};
