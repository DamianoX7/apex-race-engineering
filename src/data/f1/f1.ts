// Joins between the F1 sources: Jolpica races <-> OpenF1 meetings and sessions.
import { ms } from '../../lib/format.ts';
import { jolpica, type JRace } from './jolpica.ts';
import { openf1, type Meeting, type Session } from './openf1.ts';

export const OPENF1_FIRST_SEASON = 2023;
export const currentYear = () => new Date().getFullYear();

/** The OpenF1 meeting of a Jolpica race: same season, race day within the meeting's weekend. */
export async function meetingForRace(race: JRace): Promise<Meeting | null> {
  if (+race.season < OPENF1_FIRST_SEASON) return null;
  const raceDay = Date.parse(race.date);
  const meetings = await openf1.meetings(+race.season);
  return meetings.find(m => raceDay >= ms(m.date_start) - 86_400_000 && raceDay <= ms(m.date_start) + 5 * 86_400_000) ?? null;
}

export async function sessionsForMeeting(meeting_key: number): Promise<Session[]> {
  return (await openf1.sessions({ meeting_key })).sort((a, b) => ms(a.date_start) - ms(b.date_start));
}

/** Rounds whose race day has passed (results may still be pending for a few hours). */
export const pastRounds = (races: JRace[]) => races.filter(r => Date.parse(`${r.date}T${r.time ?? '23:59:59Z'}`) < Date.now());

/** Default round: the latest one already raced, else the first. */
export async function defaultRound(season: number): Promise<number> {
  const races = await jolpica.schedule(season);
  return +(pastRounds(races).at(-1)?.round ?? races[0]?.round ?? 1);
}

export const isRaceLike = (s: Pick<Session, 'session_name' | 'session_type'>) => s.session_type === 'Race';

/** Finished OpenF1 sessions of a season, newest first, for session pickers. */
export async function seasonSessions(year: number): Promise<Session[]> {
  const sessions = await openf1.sessions({ year });
  return sessions.filter(s => !s.is_cancelled && ms(s.date_end) + 3_600_000 < Date.now()).sort((a, b) => ms(b.date_start) - ms(a.date_start));
}

/** Session, meeting, drivers and laps: what every analysis tool needs first. */
export async function sessionBasics(key: number, signal?: AbortSignal) {
  const [session] = await openf1.sessions({ session_key: key }, signal);
  if (!session) throw new Error(`OpenF1 has no session ${key}`);
  const [meetings, drivers, laps] = await Promise.all([openf1.meetings(session.year, signal), openf1.drivers(key, signal), openf1.laps(key, signal)]);
  const meeting = meetings.find(m => m.meeting_key === session.meeting_key);
  return { session, meeting, drivers, laps, event: meeting?.meeting_name ?? session.location };
}
export type SessionBasics = Awaited<ReturnType<typeof sessionBasics>>;
