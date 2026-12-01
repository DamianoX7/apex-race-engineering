// Historical race-event frequency. F1: Safety Car / VSC deployments in OpenF1 race control (2023 onwards).
// WEC: SC/FCY laps in timing files the user imported. Frequencies describe the past sample only; they are not a
// forecast and assume nothing about future races.
import type { TimingLap } from '../data/wec/timing.ts';

export const MIN_FOR_FREQUENCY = 5, MIN_FOR_INTERVAL = 10;

/** Wilson score interval for k successes in n trials (default 95 %). */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

export type RaceRecord = { session: number; circuit: number; circuitName: string; year: number; date: string; name: string; sc: number; vsc: number; rain: boolean };

/** Deployments per session from race-control messages: "SAFETY CAR DEPLOYED" and "VIRTUAL SAFETY CAR / VSC DEPLOYED". */
export function countDeployments(msgs: { session_key: number; message: string }[]) {
  const out = new Map<number, { sc: number; vsc: number }>();
  for (const m of msgs) {
    const c = out.get(m.session_key) ?? { sc: 0, vsc: 0 };
    const t = m.message.trim().toUpperCase();
    if (t === 'SAFETY CAR DEPLOYED') c.sc++;
    else if (t === 'VIRTUAL SAFETY CAR DEPLOYED' || t === 'VSC DEPLOYED') c.vsc++;
    out.set(m.session_key, c);
  }
  return out;
}

export type Frequency = {
  n: number; from: string | null; to: string | null; withSc: number; withVsc: number; scDeployments: number; vscDeployments: number;
  status: 'ok' | 'counts only' | 'insufficient';
  /** Share of races with at least one deployment, only when n ≥ MIN_FOR_FREQUENCY; Wilson interval only when n ≥ MIN_FOR_INTERVAL. */
  pSc: number | null; pVsc: number | null; ciSc: [number, number] | null; ciVsc: [number, number] | null;
};

export function frequency(races: RaceRecord[]): Frequency {
  const n = races.length, withSc = races.filter(r => r.sc > 0).length, withVsc = races.filter(r => r.vsc > 0).length;
  const dates = races.map(r => r.date).sort();
  const enough = n >= MIN_FOR_FREQUENCY, interval = n >= MIN_FOR_INTERVAL;
  return {
    n, from: dates[0] ?? null, to: dates.at(-1) ?? null, withSc, withVsc,
    scDeployments: races.reduce((a, r) => a + r.sc, 0), vscDeployments: races.reduce((a, r) => a + r.vsc, 0),
    status: !n ? 'insufficient' : enough ? 'ok' : 'counts only',
    pSc: enough ? withSc / n : null, pVsc: enough ? withVsc / n : null,
    ciSc: interval ? wilson(withSc, n) : null, ciVsc: interval ? wilson(withVsc, n) : null,
  };
}

/**
 * WEC: neutralisation periods observed in one imported timing file — runs of consecutive laps of the car with the
 * most laps whose finish-line flag is FCY or SC.
 */
export function wecObserved(laps: TimingLap[]) {
  const byCar = new Map<string, TimingLap[]>();
  for (const l of laps) byCar.set(l.car, [...(byCar.get(l.car) ?? []), l]);
  const lead = [...byCar.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const sorted = [...lead].sort((a, b) => a.lap - b.lap);
  const periods = { fcy: 0, sc: 0 }, flagged = sorted.some(l => l.flag !== null);
  let prev: 'fcy' | 'sc' | null = null;
  for (const l of sorted) {
    const f = l.flag?.toUpperCase() ?? '';
    const k = /FCY/.test(f) ? 'fcy' : /\bSC\b|SAFETY/.test(f) ? 'sc' : null;
    if (k && k !== prev) periods[k]++;
    prev = k;
  }
  return { hasFlags: flagged, laps: sorted.length, ...periods };
}
