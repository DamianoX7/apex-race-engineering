// OpenF1 (https://openf1.org): F1 timing and telemetry, 2023 onwards. Free tier is historical only.
import { createClient } from '../../lib/fetcher.ts';
import { ms } from '../../lib/format.ts';

// Free tier: 3 req/s and 30 req/min. 500 ms spacing absorbs network jitter; HTTP/1.1 means the browser would
// otherwise queue requests past 6 per host and release them in a burst, so in-flight requests are capped too.
const get = createClient('openf1', 'https://api.openf1.org/v1/', {
  spacing: 500,
  windows: [{ limit: 3, ms: 1000 }, { limit: 30, ms: 60_000 }],
  maxInFlight: 4,
});

export type Meeting = {
  meeting_key: number; meeting_name: string; meeting_official_name: string | null; location: string;
  country_name: string; country_code: string; circuit_key: number; circuit_short_name: string;
  circuit_type?: string; date_start: string; year: number; gmt_offset: string;
};
export type Session = {
  session_key: number; session_type: string; session_name: string; date_start: string; date_end: string;
  meeting_key: number; circuit_key: number; circuit_short_name: string; location: string; country_name: string;
  year: number; is_cancelled?: boolean;
};
export type Driver = {
  driver_number: number; broadcast_name: string; full_name: string; name_acronym: string;
  team_name: string | null; team_colour: string | null; first_name: string; last_name: string; country_code?: string | null;
};
export type Lap = {
  driver_number: number; lap_number: number; date_start: string | null; lap_duration: number | null;
  duration_sector_1: number | null; duration_sector_2: number | null; duration_sector_3: number | null;
  i1_speed: number | null; i2_speed: number | null; st_speed: number | null; is_pit_out_lap: boolean;
};
export type CarSample = { date: string; rpm: number | null; speed: number | null; n_gear: number | null; throttle: number | null; brake: number | null; drs: number | null };
export type LocationSample = { date: string; x: number; y: number; z: number };
export type Stint = { driver_number: number; stint_number: number; lap_start: number; lap_end: number | null; compound: string | null; tyre_age_at_start: number | null };
export type Pit = { date: string; driver_number: number; lap_number: number; pit_duration: number | null; lane_duration?: number | null; stop_duration?: number | null };
export type RaceControl = { session_key?: number; date: string; lap_number: number | null; category: string; flag: string | null; scope: string | null; sector: number | null; driver_number: number | null; message: string };
export type Weather = { date: string; air_temperature: number; track_temperature: number; humidity: number; pressure: number; rainfall: number; wind_speed: number; wind_direction: number };
export type Position = { date: string; driver_number: number; position: number };
export type Interval = { date: string; driver_number: number; gap_to_leader: number | string | null; interval: number | string | null };
export type SessionResult = {
  position: number | null; driver_number: number; number_of_laps: number | null; points?: number | null;
  dnf: boolean; dns: boolean; dsq: boolean;
  duration: number | (number | null)[] | null; gap_to_leader: number | string | (number | string | null)[] | null;
};
export type ChampionshipDriver = { driver_number: number; position_current: number | null; points_current: number | null; points_start: number | null };

const q = (params: Record<string, string | number>) => new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
/** OpenF1 date filters take UTC timestamps without a zone suffix. */
const iso = (t: number) => new Date(t).toISOString().slice(0, 23);

export const openf1 = {
  meetings: (year: number, signal?: AbortSignal) => get<Meeting[]>(`meetings?${q({ year })}`, signal),
  sessions: (params: { year?: number; meeting_key?: number; session_key?: number; circuit_key?: number }, signal?: AbortSignal) => get<Session[]>(`sessions?${q(params)}`, signal),
  drivers: (session_key: number, signal?: AbortSignal) => get<Driver[]>(`drivers?${q({ session_key })}`, signal),
  laps: (session_key: number, signal?: AbortSignal) => get<Lap[]>(`laps?${q({ session_key })}`, signal),
  stints: (session_key: number, signal?: AbortSignal) => get<Stint[]>(`stints?${q({ session_key })}`, signal),
  pit: (session_key: number, signal?: AbortSignal) => get<Pit[]>(`pit?${q({ session_key })}`, signal),
  raceControl: (session_key: number, signal?: AbortSignal) => get<RaceControl[]>(`race_control?${q({ session_key })}`, signal),
  weather: (session_key: number, signal?: AbortSignal) => get<Weather[]>(`weather?${q({ session_key })}`, signal),
  position: (session_key: number, signal?: AbortSignal) => get<Position[]>(`position?${q({ session_key })}`, signal),
  intervals: (session_key: number, signal?: AbortSignal) => get<Interval[]>(`intervals?${q({ session_key })}`, signal),
  sessionResult: (session_key: number, signal?: AbortSignal) => get<SessionResult[]>(`session_result?${q({ session_key })}`, signal),
  championshipDrivers: (session_key: number, signal?: AbortSignal) => get<ChampionshipDriver[]>(`championship_drivers?${q({ session_key })}`, signal),
  /** Every race and sprint session OpenF1 holds (one request). */
  raceSessions: (signal?: AbortSignal) => get<Session[]>('sessions?session_type=Race', signal),
  /** Every Safety Car / VSC race-control message since 2023 (one request). */
  safetyCarMessages: (signal?: AbortSignal) => get<RaceControl[]>('race_control?category=SafetyCar', signal),
  /** Every weather sample with rainfall recorded, all sessions (one request). */
  rainSamples: (signal?: AbortSignal) => get<(Weather & { session_key: number })[]>('weather?rainfall>0', signal),
  carData: (session_key: number, driver_number: number, from: number, to: number, signal?: AbortSignal) => get<CarSample[]>(`car_data?${q({ session_key, driver_number })}&date>=${iso(from)}&date<=${iso(to)}`, signal),
  location: (session_key: number, driver_number: number, from: number, to: number, signal?: AbortSignal) => get<LocationSample[]>(`location?${q({ session_key, driver_number })}&date>=${iso(from)}&date<=${iso(to)}`, signal),
};

/** Start and end (epoch ms) of a timed lap, or null when the feed did not time it. */
export function lapWindow(lap: Lap): [number, number] | null {
  if (!lap.date_start || !lap.lap_duration) return null;
  const start = ms(lap.date_start);
  return [start, start + lap.lap_duration * 1000];
}

/** Sessions that have finished at least an hour ago (newer data is live, which the free tier does not serve). */
export const finished = (s: Session) => !s.is_cancelled && ms(s.date_end) + 3600_000 < Date.now();

export const teamColour = (d?: { team_colour?: string | null } | null) => (d?.team_colour && /^[0-9a-f]{6}$/i.test(d.team_colour) ? `#${d.team_colour}` : '#8795A5');

export const COMPOUND_COLOUR: Record<string, string> = { SOFT: '#FF5D62', MEDIUM: '#F5D04C', HARD: '#E8EDF2', INTERMEDIATE: '#4FBF6A', WET: '#4C8DE8' };
