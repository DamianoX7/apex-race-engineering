// Provider comparison page with the SYNTHETIC FastF1 export and mocked, synthetic OpenF1 answers (offline: the real
// APIs stay blocked). Checks the refusal of foreign files, the synthetic label, provenance and the comparison tables.
import { readFileSync } from 'node:fs';
import { expect, settle, test } from './fixtures.ts';

const EXPORT = new URL('./fixtures/synthetic-fastf1-export.json', import.meta.url).pathname;
const x = JSON.parse(readFileSync(EXPORT, 'utf8'));

const openf1: Record<string, unknown[]> = {
  sessions: [{ session_key: 9999, session_name: 'Race', session_type: 'Race', date_start: '2026-11-08T17:00:00+00:00', date_end: '2026-11-08T19:00:00+00:00', year: 2026, meeting_key: 1, circuit_key: 1, circuit_short_name: 'Testville', location: 'Testville', country_name: 'Nowhere' }],
  laps: x.laps.filter((l: { lap: number; number: number }) => !(l.number === 4 && l.lap === 3)).map((l: Record<string, number | string | null>) => ({
    driver_number: l.number, lap_number: l.lap, date_start: l.start, lap_duration: l.lapTime, duration_sector_1: l.s1, duration_sector_2: l.s2, duration_sector_3: l.s3,
    i1_speed: l.i1, i2_speed: l.i2, st_speed: l.st, is_pit_out_lap: l.lap === 1 })),
  stints: [{ driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 3, compound: 'SOFT', tyre_age_at_start: 0 }, { driver_number: 4, stint_number: 1, lap_start: 1, lap_end: 3, compound: 'MEDIUM', tyre_age_at_start: 3 }],
  weather: [{ date: '2026-11-08T17:00:10+00:00', air_temperature: 25, track_temperature: 40, humidity: 50, pressure: 1010, rainfall: 0, wind_speed: 1.5, wind_direction: 180 }],
  race_control: [{ date: '2026-11-08T17:02:20+00:00', category: 'SafetyCar', message: 'SAFETY CAR DEPLOYED', flag: null, lap_number: 2, scope: null, sector: null, driver_number: null }],
  car_data: x.telemetry[0].samples.map((s: Record<string, number | boolean | null | string>) => ({ date: s.date, speed: (s.speed as number) + 1, throttle: s.throttle, n_gear: s.gear, rpm: s.rpm, brake: s.brake ? 100 : 0, drs: s.drs })),
};

test('provider comparison: foreign files refused with reasons; the synthetic export is labelled and compared', async ({ page, errors }) => {
  await page.route(/api\.openf1\.org\/v1\//, r => r.fulfill({ json: openf1[new URL(r.request().url()).pathname.split('/').pop()!] ?? [] }));
  await page.goto('#/compare/providers');
  await settle(page);
  await expect(page.getByText('DATA NOT AVAILABLE')).toBeVisible();
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"something-else"}') });
  await expect(page.getByRole('alert')).toContainText('Not an APEX FastF1 export');
  await input.setInputFiles(EXPORT);
  await expect(page.getByText('SYNTHETIC TEST FILE')).toBeVisible();
  await expect(page.getByText('not official, not FIA-certified')).toBeVisible();
  const table = page.getByRole('table', { name: 'Coverage and differences' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('row', { name: /Tyre age/ })).toContainText('bias 1.000 laps');
  await expect(page.getByRole('table', { name: 'Track status' }).getByRole('row', { name: /^Safety Car/ })).toContainText('1');
  await expect(page.getByText(/90 at the same time/)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Telemetry differences' }).getByRole('row', { name: /Speed/ })).toContainText('bias -1.00 km/h');
  await expect(page.getByText(/SYNTHETIC test file: nothing here is evidence/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('provider data cannot inject script: a javascript: link from an API is never rendered as one (XSS)', async ({ page, errors }) => {
  const evil = 'javascript:document.title="pwned"';
  await page.route(/api\.jolpi\.ca\//, r => {
    const standings = r.request().url().includes('/driverstandings/')
      ? [{ round: '1', DriverStandings: [{ position: '1', points: '10', wins: '0', Driver: { driverId: 'x', givenName: 'Evil', familyName: 'Link', nationality: 'None', url: evil }, Constructors: [{ constructorId: 'c', name: 'Team', nationality: 'None' }] }] }]
      : [];
    return r.fulfill({ json: { MRData: { total: '1', limit: '100', offset: '0', RaceTable: { Races: [] }, StandingsTable: { StandingsLists: standings } } } });
  });
  await page.goto('#/f1?tab=drivers&season=2026');
  const link = page.getByRole('link', { name: 'Evil Link' });
  await expect(link).toBeVisible();
  // Jolpica data carries the attribution the jolpica-f1 team asked for (e-mail, 2026-12-05).
  await expect(page.getByRole('link', { name: 'F1 data provided by jolpica-f1', exact: true })).toHaveAttribute('href', 'https://github.com/jolpica/jolpica-f1');
  // React 19 replaces it with "javascript:throw new Error('React has blocked a javascript: URL…')".
  expect(await link.getAttribute('href')).not.toContain('document.title');
  const title = await page.title();
  await link.click();
  await page.waitForTimeout(500);
  expect(await page.title()).toBe(title);
  expect(errors).toEqual([]);
});
