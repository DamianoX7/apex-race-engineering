// Track-position source layer. Corner positions come from MultiViewer (unofficial); when it fails, a copy of the
// same circuit and season retrieved earlier in this browser is used and labelled as such; otherwise none. Manual
// distance ranges always remain available. No other circuit or season is ever substituted.
import { circuitInfo } from '../f1/multiviewer.ts';
import { readJSON, writeJSON } from '../../lib/storage.ts';
import type { MapCorner } from '../../analysis/corners.ts';

export type TrackStatus = 'live' | 'cached' | 'unavailable' | 'failed';
export type TrackSource = { status: TrackStatus; corners: MapCorner[] | null; layoutYear: number | null; rotation: number | null; retrievedAt: string | null; warnings: string[] };
type Cached = { corners: MapCorner[]; layoutYear: number; rotation: number; retrievedAt: string };

const key = (c: number, y: number) => `apex.cache.multiviewer.${c}.${y}`;

/** Checks that corner data is complete enough to place corners: every corner needs a number and a position. */
export function validCorners(x: unknown): x is MapCorner[] {
  return Array.isArray(x) && x.length > 0 && x.every(c => c && typeof c.number === 'number' && typeof c.trackPosition?.x === 'number' && typeof c.trackPosition?.y === 'number');
}

export async function trackSource(circuitKey: number, year: number, fetcher = circuitInfo): Promise<TrackSource> {
  const cached = readJSON<Cached | null>(key(circuitKey, year), null);
  try {
    const ci = await fetcher(circuitKey, year);
    if (!ci || !validCorners(ci.corners)) return { status: 'unavailable', corners: null, layoutYear: null, rotation: null, retrievedAt: null, warnings: ['MultiViewer returned no usable corner positions for this circuit and season.'] };
    const corners = ci.corners.map(c => ({ number: c.number, letter: c.letter, angle: c.angle, trackPosition: c.trackPosition }));
    const retrievedAt = new Date().toISOString();
    writeJSON(key(circuitKey, year), { corners, layoutYear: ci.year, rotation: ci.rotation, retrievedAt } satisfies Cached);
    return { status: 'live', corners, layoutYear: ci.year, rotation: ci.rotation, retrievedAt, warnings: ci.year < year ? [`MultiViewer describes the ${ci.year} layout, older than the ${year} season: check for layout changes.`] : [] };
  } catch (e) {
    if (cached && validCorners(cached.corners)) return { status: 'cached', corners: cached.corners, layoutYear: cached.layoutYear, rotation: cached.rotation, retrievedAt: cached.retrievedAt,
      warnings: [`MultiViewer request failed (${(e as Error).message}); using the copy of this circuit and season retrieved on ${cached.retrievedAt.slice(0, 10)}.`] };
    return { status: 'failed', corners: null, layoutYear: null, rotation: null, retrievedAt: null, warnings: [`MultiViewer request failed (${(e as Error).message}) and no earlier copy exists; use manual corner sections.`] };
  }
}
