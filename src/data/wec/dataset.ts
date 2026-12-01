// WEC dataset: static JSON built by scripts/fetch-wec.ts from Wikipedia (CC BY-SA 4.0), served from public/data/wec.
import { report } from '../../lib/fetcher.ts';

export type WecClass = 'Hypercar' | 'LMGT3';
export const WEC_CLASSES: WecClass[] = ['Hypercar', 'LMGT3'];

export type WecDriver = { name: string; nationality?: string };
export type WecEntry = { number: string; class: WecClass; team: string; car: string; drivers: WecDriver[] };
export type WecResult = {
  position: number | null; classPosition: number | null; class: string; number: string; team: string; car: string;
  drivers: string[]; laps: number | null; time: string | null; status: string | null;
};
export type WecRound = {
  round: number; name: string; circuit: string; country?: string; date: string | null;
  duration: { hours?: number; km?: number }; article?: string; results: WecResult[] | null;
};
export type WecStanding = { position: number | null; name: string; nationality?: string; points: number | null; detail?: string };
export type WecSeason = {
  season: number; generatedAt: string;
  sources: { title: string; url: string; revision: number | null }[];
  rounds: WecRound[]; entries: WecEntry[];
  /** Keyed by table, e.g. "Hypercar drivers", "Hypercar manufacturers", "LMGT3 drivers", "LMGT3 teams". */
  standings: Record<string, WecStanding[]>;
};
export type WecIndex = { generatedAt: string; seasons: { season: number; file: string }[] };

const cache = new Map<string, Promise<unknown>>();

function load<T>(file: string): Promise<T> {
  if (!cache.has(file)) {
    cache.set(file, fetch(`data/wec/${file}`)
      .then(async r => {
        if (!r.ok || !r.headers.get('content-type')?.includes('json')) {
          report('wec', false, r.ok ? 'not built' : `HTTP ${r.status}`);
          throw new Error(r.ok || r.status === 404 ? 'WEC dataset has not been built (npm run data:wec)' : `HTTP ${r.status}`);
        }
        const json = await r.json();
        report('wec', true);
        return json;
      })
      .catch(e => { cache.delete(file); throw e; }));
  }
  return cache.get(file) as Promise<T>;
}

export const wec = {
  index: () => load<WecIndex>('index.json'),
  season: (season: number) => load<WecSeason>(`${season}.json`),
};

export const durationLabel = (d: WecRound['duration']) => (d.hours ? `${d.hours} h` : d.km ? `${d.km} km` : '—');
