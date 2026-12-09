// Central registry of every data source APEX uses, and of the telemetry channels each championship actually has.
// Only sources APEX can legitimately access are listed; none is reached by bypassing a login, access control, rate
// limit or licence. docs/DATA-SOURCES.md describes these sources and their terms.
export type SourceEntry = {
  id: string; name: string; championship: 'f1' | 'wec'; categories: string[]; seasons: string; events: string;
  access: string; auth: string; format: string; retrieval: string; limitations: string[]; licence: string;
};

export const SOURCE_REGISTRY: SourceEntry[] = [
  {
    id: 'openf1', name: 'OpenF1', championship: 'f1',
    categories: ['Sessions', 'Drivers', 'Laps and sectors', 'Car data (speed, throttle, brake on/off, RPM, gear, DRS)', 'Car positions', 'Stints and compounds', 'Pit stops', 'Race control', 'Weather'],
    seasons: '2023 onwards', events: 'Every championship weekend: practice, sprint, qualifying and race sessions',
    access: 'Public REST API over HTTPS (api.openf1.org), called from the browser', auth: 'None for historical data (free tier); live data needs a paid account and is not used',
    format: 'JSON', retrieval: 'When an analysis runs; reports store the exact responses as snapshots with their retrieval time',
    limitations: ['Unofficial; not associated with Formula 1', 'Car data sampled irregularly, about 3.7 Hz; the brake channel is on/off only', 'Free tier: 3 requests/s and 30/min per address; historical sessions only', 'Classifications are provisional live-timing results'],
    licence: 'Written permission from OpenF1 (e-mail, 2026-12-09): historical race-analysis features may be public, portfolio use included, no paid plan or separate licence. CC BY-NC-SA 4.0 applies to the material OpenF1 licenses and adapted datasets; statistics, charts and original analyses derived from the data do not put the app under it. Unofficial. Source: OpenF1 (openf1.org)',
  },
  {
    id: 'jolpica', name: 'Jolpica F1 (Ergast-compatible)', championship: 'f1',
    categories: ['Schedules', 'Race results', 'Qualifying', 'Sprint results', 'Lap times', 'Pit stops', 'Standings'],
    seasons: 'Results 1950 onwards; lap times 1996 onwards; pit stops 2012 onwards', events: 'Grand Prix races (pit stops not published for sprints)',
    access: 'Public REST API over HTTPS (api.jolpi.ca), called from the browser', auth: 'None',
    format: 'JSON (Ergast schema)', retrieval: 'When an analysis runs; stored only when a report or a saved historical dataset snapshots it',
    limitations: ['Community-maintained; later penalties or corrections can be missing', 'Rate limits: 4 requests/s burst, 500/hour'],
    licence: 'Data CC BY-NC-SA 4.0 (Jolpica TERMS.md): non-commercial use; a custom User-Agent is requested',
  },
  {
    id: 'multiviewer', name: 'MultiViewer', championship: 'f1',
    categories: ['Corner positions and numbers per circuit and season', 'Pit-loss estimates (green flag, SC, VSC)'],
    seasons: 'Circuits on the current and recent calendars', events: 'Per circuit layout',
    access: 'Public API over HTTPS (api.multiviewer.app), called from the browser', auth: 'None',
    format: 'JSON', retrieval: 'When Track or Corner Analysis runs; the last copy per circuit and season is kept in this browser as a labelled fallback',
    limitations: ['Unofficial', 'A layout can be older than the season (the layout year is shown)', 'Pit-loss values are estimates, not measurements'],
    licence: 'No API terms published; read at run time only, nothing stored by APEX',
  },
  {
    id: 'wec-wikipedia', name: 'Bundled WEC snapshot (Wikipedia)', championship: 'wec',
    categories: ['Calendars', 'Entry lists', 'Overall and class classifications (Hypercar, LMGT3)', 'Championship standings'],
    seasons: '2024, 2025 and 2026 (built 2026-11-18)', events: 'Every round of those seasons; 2026 classifications for completed rounds only',
    access: 'Static JSON in public/data/wec, built by scripts/fetch-wec.ts from the Wikipedia API (cached, throttled)', auth: 'None',
    format: 'JSON, with the article revision of every source page', retrieval: 'At build time (npm run data:wec); the build date is shown',
    limitations: ['Encyclopedia tables, not official timing: no lap times, sectors, stints or pit stops', 'Can lag behind or differ from official classifications'],
    licence: 'Wikipedia text and tables, CC BY-SA 4.0, attributed per article',
  },
  {
    id: 'wec-timing-import', name: 'WEC timing files you import', championship: 'wec',
    categories: ['Laps', 'Sectors', 'Driver per lap', 'Pit-lane crossings and time', 'Class', 'Flags at the finish line'],
    seasons: 'Whatever you import', events: 'Whatever you import',
    access: 'File upload in the browser; the original bytes are kept unchanged with their SHA-256', auth: 'Getting the files is up to you; APEX never accesses the official timing site (it requires a login)',
    format: 'CSV (Al Kamel “Analysis” column layout; other layouts through manual column mapping)', retrieval: 'Import time, recorded per file',
    limitations: ['Labelled user-provided: APEX cannot verify where a file came from', 'Importer tested on synthetic files only; no genuine export has been available (docs/WEC-CSV-COMPATIBILITY.md)'],
    licence: 'Timing data belongs to its rights holder; APEX stores it only in your browser (or your cloud server if you choose to synchronise it)',
  },
];

export type ChannelState = 'MEASURED' | 'DERIVED' | 'DATA NOT AVAILABLE';
/** What each championship's public data actually contains. Nothing marked unavailable is inferred anywhere in APEX. */
export const CHANNELS: { channel: string; f1: ChannelState; wec: ChannelState; note: string }[] = [
  { channel: 'Speed', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: OpenF1 car data in km/h, irregular sampling (median about 3.7 Hz; the actual interval is computed for every lap).' },
  { channel: 'Throttle', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: 0–100 %.' },
  { channel: 'Brake', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: on/off only (0 or 100). Braking intensity is ESTIMATED BRAKING from the speed trace.' },
  { channel: 'Engine speed and gear', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: RPM and gear number.' },
  { channel: 'DRS state', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: state code as published.' },
  { channel: 'Car position (x, y, z)', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: OpenF1 location, about 3.7 Hz, circuit coordinates (not GPS).' },
  { channel: 'Distance along the lap', f1: 'DERIVED', wec: 'DATA NOT AVAILABLE', note: 'Integrated from speed.' },
  { channel: 'Longitudinal acceleration', f1: 'DERIVED', wec: 'DATA NOT AVAILABLE', note: 'From the speed trace; used only for estimated braking points.' },
  { channel: 'Lateral acceleration', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published. Deriving it from 3.7 Hz positions would be too coarse, so APEX does not.' },
  { channel: 'Vertical acceleration', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published.' },
  { channel: 'Ride height and suspension travel', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published; no suspension or vehicle-dynamics module exists because of this.' },
  { channel: 'Steering angle', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published.' },
  { channel: 'Brake pressure and temperatures', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published.' },
  { channel: 'Tyre temperatures and pressures', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published; only compound and tyre age (F1 stints).' },
  { channel: 'Fuel load and energy use', f1: 'DATA NOT AVAILABLE', wec: 'DATA NOT AVAILABLE', note: 'Not published; strategy models take them as user inputs.' },
  { channel: 'Lap and sector times', f1: 'MEASURED', wec: 'MEASURED', note: 'F1: OpenF1/Jolpica timing. WEC: only from timing files you import.' },
  { channel: 'Pit-lane time', f1: 'MEASURED', wec: 'MEASURED', note: 'F1: OpenF1 and Jolpica. WEC: imported timing files (pit-lane time column).' },
  { channel: 'Stationary time at the pit box', f1: 'MEASURED', wec: 'DATA NOT AVAILABLE', note: 'F1: OpenF1 stop duration where the source publishes it (recent seasons); otherwise unavailable. WEC timing files have no stationary time, refuelling or tyre-service durations.' },
];

/**
 * What a suspension or vehicle-dynamics module would need (APEX 0.7). None of it is in public F1 or WEC data, so no
 * such module exists and nothing below is derived from other channels. Rates are minimums for the motion each channel
 * describes (about ten samples per cycle of the fastest relevant mode).
 */
export const VEHICLE_DYNAMICS_INPUTS: { channel: string; unit: string; minHz: number; why: string }[] = [
  { channel: 'Damper position, each corner', unit: 'mm', minHz: 200, why: 'Damper velocity is its derivative; wheel-hop modes reach 10–20 Hz.' },
  { channel: 'Ride height, front and rear (laser)', unit: 'mm', minHz: 100, why: 'Body heave and pitch (1–5 Hz) and kerb strikes.' },
  { channel: 'Accelerations, three axes (IMU)', unit: 'g', minHz: 100, why: 'Lateral and vertical load transfer; cannot be rebuilt from 3.7 Hz positions.' },
  { channel: 'Yaw rate', unit: '°/s', minHz: 100, why: 'Balance (under- and oversteer) against steering input.' },
  { channel: 'Steering angle', unit: '°', minHz: 50, why: 'Driver inputs and corrections.' },
  { channel: 'Wheel speeds, each corner', unit: 'km/h', minHz: 50, why: 'Lock-ups and wheelspin last about 0.1 s.' },
  { channel: 'Brake pressure, front and rear', unit: 'bar', minHz: 50, why: 'Braking intensity and balance; the public brake channel is on/off only.' },
  { channel: 'Pushrod or wheel load', unit: 'N', minHz: 200, why: 'The only direct route to aerodynamic load; never inferred from speed.' },
  { channel: 'Car setup: springs, motion ratios, damper curves', unit: '—', minHz: 0, why: 'Needed to turn damper position into wheel travel and force.' },
];
