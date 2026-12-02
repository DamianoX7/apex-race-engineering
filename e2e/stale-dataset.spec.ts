// A session stored before 0.9 (APEX 1.0): processed copies are never rebuilt silently, so an OpenWEC session that
// adapter 1.0.0 processed must say that its laps were counted twice. The session is SYNTHETIC: laps shaped like
// OpenWEC's schema, every lap sent twice, stored exactly as 0.8 stored it (meta, original, processed copy).
import { expect, settle, test } from './fixtures.ts';
import { toTimingFile, validateOpenWec, type OWLap, type OWResult } from '../src/data/wec/openwec.ts';
import { OPENWEC_ATTRIBUTION } from '../src/data/wec/openwecInfo.ts';

const lap = (n: number): OWLap => ({ car_number: '007', driver_name: 'A. ONE', lap_number: n, lap_time_s: 100, s1_s: 33, s2_s: 33, s3_s: 34, kph: 200, top_speed_kph: 300,
  lap_improvement: false, crossing_finish_in_pit: false, flag_at_fl: 'GF', pit_time_s: null, elapsed_raw: null, hour_raw: null });
const result: OWResult = { position: 1, car_number: '007', car_class: 'HYPERCAR', vehicle: 'Synthetic', team: 'Synthetic team', status: 'Classified', laps_completed: 10,
  total_time_s: 1000, gap_to_first_s: null, fl_lap_number: 1, fl_time_s: 100, fl_kph: 200, drivers: [] };
const raw = Array.from({ length: 10 }, (_, i) => lap(i + 1)).flatMap(l => [l, { ...l }]);

test('an OpenWEC session processed by adapter 1.0.0 is flagged where its provenance is shown', async ({ page, errors }) => {
  const id = 'a'.repeat(64);
  const file = toTimingFile('OpenWEC · synthetic', [result], { '007': raw });
  const proc = { ...file, laps: file.laps.flatMap(l => [l, { ...l }]), datasetId: id }; // 1.0.0 kept both rows
  const validation = { ...validateOpenWec([result], { '007': raw }), validator: { id: 'openwec-session', version: '1.0.0' } };
  const meta = { id, kind: 'api-snapshot', name: 'OpenWEC · synthetic stale session', championship: 'wec', source: 'OpenWEC (api.openwec.com)', season: 2025, event: 'Synthetic',
    session: 'Race', retrievedAt: '2026-11-20T00:00:00.000Z', version: 'api v1', fields: file.columns, records: raw.length, bytes: 1, endpoints: ['sessions/1/results'],
    validation, processedBy: 'openwec-adapter@1.0.0', importSettings: null, storage: 'indexeddb', sourceRef: 'openwec:wec/2025/1/1', schema: 1 };
  await page.goto('#/wec/timing');
  await settle(page);
  await page.evaluate(async ({ id, meta, proc, raw }) => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('apex-engineering');
      open.onsuccess = () => {
        const tx = open.result.transaction('datasets', 'readwrite'), s = tx.objectStore('datasets');
        s.put(meta, `meta:${id}`); s.put(proc, `proc:${id}`); s.put({ results: [], laps: raw }, `orig:${id}`);
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      open.onerror = () => reject(open.error);
    });
  }, { id, meta, proc, raw });
  await page.goto(`#/wec/timing?ds=${id}`);
  await page.reload();
  await settle(page);
  const note = page.getByRole('alert').filter({ hasText: 'Processed by openwec-adapter@1.0.0, which counted 10 lap rows that OpenWEC sends twice' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('Load the session from OpenWEC again to process it with openwec-adapter@1.1.0');
  // Its laps, or results from them, are on these pages also in the default build; each names OpenWEC and Al Kamel Systems.
  for (const path of ['#/wec/timing', '#/tools/laps?c=wec', '#/tools/tyres?c=wec', '#/analysis/history?tab=events']) {
    await page.goto(path);
    await expect(page.getByText(OPENWEC_ATTRIBUTION, { exact: true }).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});
