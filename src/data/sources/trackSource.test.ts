// Synthetic test data only: a stub source and invented corners.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackSource, validCorners } from './trackSource.ts';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) }, configurable: true });
const info = (year: number, corners: unknown) => async () => ({ circuitName: 'X', year, rotation: 90, corners, pitLoss: {}, x: [], y: [] }) as never;
const corner = { number: 1, angle: 0, length: 0, trackPosition: { x: 1, y: 2 } };

test('live data is validated, cached and flagged when the layout is older than the season', async () => {
  const live = await trackSource(7, 2026, info(2023, [corner]));
  assert.equal(live.status, 'live');
  assert.match(live.warnings.join(), /2023 layout, older than the 2026 season/);
  assert.equal((await trackSource(7, 2026, info(2026, [{ number: 1 }]))).status, 'unavailable', 'incomplete corners are rejected');
});

test('on failure the same circuit and season from the cache is used and labelled; otherwise failed', async () => {
  const failing = async () => { throw new Error('HTTP 503'); };
  const c = await trackSource(7, 2026, failing as never);
  assert.equal(c.status, 'cached');
  assert.match(c.warnings.join(), /HTTP 503.*copy of this circuit and season retrieved on/);
  assert.equal((await trackSource(8, 2026, failing as never)).status, 'failed', 'another circuit is never substituted');
  assert.equal(validCorners([]), false);
});
