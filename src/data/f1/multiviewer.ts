// MultiViewer circuit metadata (unofficial): corner numbers/positions and pit-loss estimates.
// Coordinates share the F1 live-timing frame used by OpenF1 location data, so they overlay directly.
import { createClient } from '../../lib/fetcher.ts';

const get = createClient('multiviewer', 'https://api.multiviewer.app/api/v1/', {
  spacing: 300,
  windows: [{ limit: 10, ms: 10_000 }],
  maxInFlight: 2,
});

export type CircuitInfo = {
  circuitName: string;
  /** Season whose layout the data describes; may be older than the season asked for. */
  year: number;
  rotation: number;
  corners: { number: number; letter?: string; angle: number; length: number; trackPosition: { x: number; y: number } }[];
  pitLoss?: { normal?: string; sc?: string; vsc?: string };
  x: number[];
  y: number[];
};

export const circuitInfo = (circuitKey: number, year: number) => get<CircuitInfo>(`circuits/${circuitKey}/${year}`);
