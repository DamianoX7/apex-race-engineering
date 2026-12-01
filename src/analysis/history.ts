// Historical performance from Jolpica (results 1950+, qualifying, lap times 1996+, pit stops 2012+) and OpenF1
// (2023+). Absolute lap times differ by circuit, so trends use relative measures: gap to pole in qualifying and
// race pace relative to the race winner, both in percent. F1 only; WEC history uses its own module.
import { parseTime, type JQualifying, type JResult } from '../data/f1/jolpica.ts';
import { median, sd } from '../lib/stats.ts';

export type StatusClass = 'finished' | 'lapped' | 'mechanical' | 'incident' | 'other';
const MECHANICAL = /engine|gearbox|transmission|hydraulic|power unit|turbo|ers|mgu|electric|electronics|battery|brake|suspension|clutch|driveshaft|fuel|oil|water|cooling|overheat|exhaust|throttle|wheel|steering|differential|mechanical|radiator|pneumatic|technical|vibration|halfshaft|power loss|retired/i;
const INCIDENT = /accident|collision|spun|damage|puncture|debris|crash|tyre/i;

/** Jolpica status text to a class. "Retired" with no reason counts as mechanical only when no incident word is present; documented heuristic. */
export function classifyStatus(status: string): StatusClass {
  if (/^finished$/i.test(status)) return 'finished';
  if (/^\+\d+ laps?$/i.test(status) || /^lapped$/i.test(status)) return 'lapped';
  if (/disqualified|did not|not classified|withdrew|excluded|107|not restarted|illness|injur/i.test(status)) return 'other';
  if (INCIDENT.test(status)) return 'incident';
  if (MECHANICAL.test(status)) return 'mechanical';
  return 'other';
}
export const classified = (c: StatusClass) => c === 'finished' || c === 'lapped';

/** Best of Q1–Q3 in seconds. */
export const bestQualifying = (q: Pick<JQualifying, 'Q1' | 'Q2' | 'Q3'>) => {
  const t = [q.Q1, q.Q2, q.Q3].map(x => parseTime(x)).filter((x): x is number => x !== null && x > 0);
  return t.length ? Math.min(...t) : null;
};
/** Percent slower than pole: (driver best / pole best − 1) × 100; null without both times. */
export const gapPct = (t: number | null, ref: number | null) => (t !== null && ref !== null && ref > 0 ? (t / ref - 1) * 100 : null);

/**
 * Approximate clean race laps from Jolpica lap times: lap 1, pit in- and out-laps and laps slower than 107 % of
 * the driver's median are removed. Jolpica has no Safety Car flags, so neutralised laps fall out only through the
 * 107 % rule (documented limitation).
 */
export function cleanRaceLaps(laps: { lap: number; time: number }[], pitLaps: number[]) {
  const pit = new Set(pitLaps.flatMap(l => [l, l + 1]));
  const base = laps.filter(l => l.lap > 1 && !pit.has(l.lap));
  const m = median(base.map(l => l.time));
  const clean = m === null ? [] : base.filter(l => l.time <= m * 1.07);
  const xs = clean.map(l => l.time);
  const med = median(xs);
  return { n: xs.length, median: med, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, best: xs.length ? Math.min(...xs) : null, sd: xs.length >= 2 ? sd(xs) : null, cv: med && xs.length >= 2 ? (sd(xs)! / med) * 100 : null };
}

export type RaceRow = {
  season: number; round: number; race: string; circuitId: string; date: string;
  grid: number | null; finish: number | null; positionText: string; status: string; statusClass: StatusClass; gained: number | null;
  qualiPos: number | null; qualiGap: number | null;
  pace: ReturnType<typeof cleanRaceLaps> | null; paceDelta: number | null; driver: string; constructor: string;
};

/** One row per race from a result, its qualifying, the pole time and (optionally) the race pace analysis. */
export function raceRow(race: { season: string; round: string; raceName: string; date: string; Circuit: { circuitId: string } }, r: JResult, q: JQualifying | null, pole: number | null, pace: RaceRow['pace'], winnerMedian: number | null): RaceRow {
  const grid = r.grid ? Number(r.grid) : null, finish = /^\d+$/.test(r.positionText) ? Number(r.positionText) : null;
  const cls = classifyStatus(r.status);
  return {
    season: +race.season, round: +race.round, race: race.raceName, circuitId: race.Circuit.circuitId, date: race.date,
    grid: grid && grid > 0 ? grid : null, finish, positionText: r.positionText, status: r.status, statusClass: cls,
    // Grid 0 is a pit-lane start: positions gained are not defined against it.
    gained: grid && grid > 0 && finish !== null ? grid - finish : null,
    qualiPos: q ? Number(q.position) : null, qualiGap: q ? gapPct(bestQualifying(q), pole) : null,
    pace, paceDelta: pace?.median != null && winnerMedian ? (pace.median / winnerMedian - 1) * 100 : null,
    driver: r.Driver.code ?? r.Driver.familyName, constructor: r.Constructor.name,
  };
}

/** Season summary of race rows; medians for gaps so a single wet race does not dominate. */
export function seasonSummary(rows: RaceRow[]) {
  const by = new Map<number, RaceRow[]>();
  for (const r of rows) by.set(r.season, [...(by.get(r.season) ?? []), r]);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([season, rs]) => {
    const gains = rs.map(r => r.gained).filter((x): x is number => x !== null);
    const count = (c: StatusClass) => rs.filter(r => r.statusClass === c).length;
    return {
      season, starts: rs.length, classified: rs.filter(r => classified(r.statusClass)).length,
      completion: rs.length ? rs.filter(r => classified(r.statusClass)).length / rs.length : null,
      mechanical: count('mechanical'), incident: count('incident'), other: count('other'),
      meanGained: gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : null,
      medianQualiGap: median(rs.map(r => r.qualiGap).filter((x): x is number => x !== null)),
      medianPaceDelta: median(rs.map(r => r.paceDelta).filter((x): x is number => x !== null)),
      bestFinish: Math.min(...rs.map(r => r.finish ?? Infinity)),
    };
  });
}

/** Major F1 technical-regulation changes; comparisons across them cannot be normalised reliably. */
export const REGULATION_ERAS: { from: number; label: string }[] = [
  { from: 2014, label: '2014 hybrid power units' }, { from: 2017, label: '2017 wider cars and tyres' },
  { from: 2022, label: '2022 ground-effect cars' }, { from: 2026, label: '2026 new power units and chassis' },
];
export const eraOf = (season: number) => [...REGULATION_ERAS].reverse().find(e => season >= e.from)?.label ?? 'before 2014';

/** Sporting and tyre rule changes that also break comparisons across seasons (used for warnings only, never to adjust data). */
export const RULE_CHANGES: { from: number; label: string }[] = [
  { from: 2007, label: 'a single tyre supplier (Bridgestone) from 2007' }, { from: 2010, label: 'refuelling during races banned from 2010' },
  { from: 2011, label: 'Pirelli as single tyre supplier from 2011' }, { from: 2021, label: 'sprint weekends, a different session format, from 2021' },
  { from: 2022, label: '18-inch wheels and new tyre construction from 2022' },
];

/** Warnings for comparing results across these seasons. No normalisation is applied: the differences are only named. */
export function comparability(seasons: number[]): string[] {
  if (!seasons.length) return [];
  const lo = Math.min(...seasons), hi = Math.max(...seasons), eras = [...new Set(seasons.map(eraOf))];
  return [
    ...(eras.length > 1 ? [`Results span ${eras.length} regulation eras (${eras.join(', ')}): cars, tyres and lap times are not comparable across them.`] : []),
    ...RULE_CHANGES.filter(c => lo < c.from && hi >= c.from).map(c => `The seasons cross a rule change (${c.label}); race pace and strategy are not directly comparable across it.`),
  ];
}
