// Jolpica F1 (Ergast-compatible): schedules, results and standings from 1950.
import { createClient } from '../../lib/fetcher.ts';
import { APP_VERSION } from '../../version.ts';

// Published limits: 4 requests/s burst, 500/hour. Jolpica requires a custom User-Agent: WebKit sends it (after a CORS
// preflight, which Jolpica allows) and Chromium ignores it.
const get = createClient('jolpica', 'https://api.jolpi.ca/ergast/f1/', {
  spacing: 300,
  windows: [{ limit: 4, ms: 1000 }, { limit: 500, ms: 3_600_000 }],
  maxInFlight: 4,
}, { headers: { 'User-Agent': `APEX-Engineering/${APP_VERSION}` } });

export type JDriver = { driverId: string; permanentNumber?: string; code?: string; givenName: string; familyName: string; dateOfBirth?: string; nationality: string; url?: string };
export type JConstructor = { constructorId: string; name: string; nationality: string; url?: string };
export type JCircuit = { circuitId: string; circuitName: string; url?: string; Location: { lat: string; long: string; locality: string; country: string } };
export type JResult = {
  number: string; position: string; positionText: string; points: string; Driver: JDriver; Constructor: JConstructor;
  grid?: string; laps: string; status: string; Time?: { millis?: string; time: string };
  FastestLap?: { rank?: string; lap: string; Time?: { time: string } };
};
export type JQualifying = { number: string; position: string; Driver: JDriver; Constructor: JConstructor; Q1?: string; Q2?: string; Q3?: string };
export type JRace = {
  season: string; round: string; raceName: string; Circuit: JCircuit; date: string; time?: string;
  Results?: JResult[]; SprintResults?: JResult[]; QualifyingResults?: JQualifying[];
  // Session start times of the weekend (UTC); used to tell whether an F1 session is running (providerFailure.ts).
  FirstPractice?: { date: string; time?: string }; SecondPractice?: { date: string; time?: string }; ThirdPractice?: { date: string; time?: string };
  Qualifying?: { date: string; time?: string }; Sprint?: { date: string; time?: string }; SprintQualifying?: { date: string; time?: string };
};
export type JDriverStanding = { position?: string; positionText: string; points: string; wins: string; Driver: JDriver; Constructors: JConstructor[] };
export type JConstructorStanding = { position?: string; positionText: string; points: string; wins: string; Constructor: JConstructor };
export type JLap = { number: string; Timings: { driverId: string; position: string; time: string }[] };

type MR<T> = { MRData: T };
const json = (path: string) => `${path}${path.includes('?') ? '&' : '?'}format=json&limit=100`;

export const jolpica = {
  seasons: async () => (await get<MR<{ SeasonTable: { Seasons: { season: string }[] } }>>(json('seasons/'))).MRData.SeasonTable.Seasons.map(s => +s.season),
  schedule: async (season: number, signal?: AbortSignal) => (await get<MR<{ RaceTable: { Races: JRace[] } }>>(json(`${season}/races/`), signal)).MRData.RaceTable.Races,
  results: async (season: number, round: number) => (await get<MR<{ RaceTable: { Races: JRace[] } }>>(json(`${season}/${round}/results/`))).MRData.RaceTable.Races[0] ?? null,
  sprint: async (season: number, round: number) => (await get<MR<{ RaceTable: { Races: JRace[] } }>>(json(`${season}/${round}/sprint/`))).MRData.RaceTable.Races[0] ?? null,
  qualifying: async (season: number, round: number) => (await get<MR<{ RaceTable: { Races: JRace[] } }>>(json(`${season}/${round}/qualifying/`))).MRData.RaceTable.Races[0] ?? null,
  /** Every race of a season with only the finisher in `position` (1 = winners). */
  finishers: async (season: number, position: number) => (await get<MR<{ RaceTable: { Races: JRace[] } }>>(json(`${season}/results/${position}/`))).MRData.RaceTable.Races,
  poles: async (season: number) => (await get<MR<{ RaceTable: { Races: JRace[] } }>>(json(`${season}/qualifying/1/`))).MRData.RaceTable.Races,
  driverStandings: async (season: number, round?: number) =>
    (await get<MR<{ StandingsTable: { StandingsLists: { round: string; DriverStandings: JDriverStanding[] }[] } }>>(json(`${season}/${round ? `${round}/` : ''}driverstandings/`))).MRData.StandingsTable.StandingsLists[0] ?? null,
  constructorStandings: async (season: number, round?: number) =>
    (await get<MR<{ StandingsTable: { StandingsLists: { round: string; ConstructorStandings: JConstructorStanding[] }[] } }>>(json(`${season}/${round ? `${round}/` : ''}constructorstandings/`))).MRData.StandingsTable.StandingsLists[0] ?? null,
  circuits: async (season: number) => (await get<MR<{ CircuitTable: { Circuits: JCircuit[] } }>>(json(`${season}/circuits/`))).MRData.CircuitTable.Circuits,
  pitstops: async (season: number, round: number) =>
    (await get<MR<{ RaceTable: { Races: (JRace & { PitStops?: { driverId: string; lap: string; stop: string; duration: string }[] })[] } }>>(json(`${season}/${round}/pitstops/`))).MRData.RaceTable.Races[0]?.PitStops ?? [],
  /**
   * One driver's or constructor's results or qualifying for a season, or at one circuit across all seasons. Pages
   * through the API's 100-row limit; rows of a race split across pages are merged.
   */
  races: async (path: string) => {
    type Page = MR<{ total: string; RaceTable: { Races: JRace[] } }>;
    const first = await get<Page>(json(path));
    const total = Number(first.MRData.total) || 0, pages = [first];
    for (let off = 100; off < total; off += 100) pages.push(await get<Page>(`${json(path)}&offset=${off}`));
    const byKey = new Map<string, JRace>();
    for (const r of pages.flatMap(pg => pg.MRData.RaceTable.Races)) {
      const k = `${r.season}-${r.round}`, prev = byKey.get(k);
      byKey.set(k, prev ? { ...prev, Results: [...(prev.Results ?? []), ...(r.Results ?? [])], QualifyingResults: [...(prev.QualifyingResults ?? []), ...(r.QualifyingResults ?? [])] } : r);
    }
    return [...byKey.values()];
  },
  seasonDrivers: async (season: number) => (await get<MR<{ DriverTable: { Drivers: JDriver[] } }>>(json(`${season}/drivers/`))).MRData.DriverTable.Drivers,
  seasonConstructors: async (season: number) => (await get<MR<{ ConstructorTable: { Constructors: JConstructor[] } }>>(json(`${season}/constructors/`))).MRData.ConstructorTable.Constructors,
  allCircuits: async () => (await get<MR<{ CircuitTable: { Circuits: JCircuit[] } }>>(json('circuits/'))).MRData.CircuitTable.Circuits,
  laps: async (season: number, round: number, driverId: string) =>
    (await get<MR<{ RaceTable: { Races: (JRace & { Laps?: JLap[] })[] } }>>(json(`${season}/${round}/drivers/${driverId}/laps/`))).MRData.RaceTable.Races[0]?.Laps ?? [],
};

export const driverName = (d: JDriver) => `${d.givenName} ${d.familyName}`;

/** "1:23.456" -> 83.456 seconds; returns null for blanks. */
export function parseTime(t?: string): number | null {
  if (!t) return null;
  const parts = t.split(':').map(Number);
  if (parts.some(Number.isNaN)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}
