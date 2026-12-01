# FastF1 integration (APEX 0.7.0)

| Item | Status |
| --- | --- |
| FastF1 adapter (exporter `scripts/fastf1/export.py`, importer `src/data/f1/fastf1.ts`) | IMPLEMENTED, TESTED (synthetic session only) |
| Provider comparison, OpenF1 vs FastF1 (`src/analysis/providerCompare.ts`, page `#/compare/providers`) | IMPLEMENTED, TESTED (synthetic export only) |
| Real FastF1 data | DATA NOT AVAILABLE (F1TV subscription required since 2026) |
| Real OpenF1 vs FastF1 comparison | NOT PERFORMED |

## Why there is no real FastF1 data

FastF1 is a Python library that reads Formula 1's live-timing feed (`livetiming.formula1.com`). On 2026-11-19 the
feed's static files returned HTTP 401 without a signed-in F1TV account for every season tried
(`static/2023/Index.json`, `static/2025/Index.json`, `static/2026/Index.json`), and FastF1 3.9.2 logged "Failed to
authenticate with Formula 1 account" and loaded no laps. The owner of this project has no F1TV subscription, so FastF1
was built and tested with a synthetic session only. The login was not bypassed, and other sources were not used in
its place.

FastF1 and OpenF1 both read the same F1 feed. Agreement between them would show consistent processing, not an
independent validation of either.

## Environment (this Mac)

FastF1 3.9 needs Python 3.10 or later; macOS ships 3.9.6. Installed without touching the system Python:

- uv 0.13.9 in `~/.local/bin` (release binary, SHA-256 checked against the published checksum)
- Python 3.12.16 managed by uv, in the home folder
- `scripts/fastf1/.venv` (git-ignored): fastf1 3.9.2, pandas 2.3.3, numpy 2.5.5

Recreate it with:

```sh
~/.local/bin/uv python install 3.12
~/.local/bin/uv venv scripts/fastf1/.venv --python 3.12
~/.local/bin/uv pip install --python scripts/fastf1/.venv/bin/python fastf1==3.9.2
```

## Exporting a session

```sh
npm run fastf1:export -- 2025 "São Paulo" R --out sp-race.json [--drivers 1,4]
```

- Uses FastF1's own cache (`scripts/fastf1/.cache`, git-ignored) and its built-in request limits.
- Writes nothing and exits with status 2 when no laps load (DATA NOT AVAILABLE), printing why.
- Copies values as FastF1 gives them: no interpolation, resampling or filling. Missing values stay `null`.
- Telemetry is the raw car data of each driver's fastest lap (FastF1 `session.car_data`, cut to the lap's start and
  end). Laps, weather, results, track status and race-control messages are exported for the whole session.
- Exports stay on your computer. They are not committed: the timing data belongs to Formula 1, and F1TV's terms may
  restrict automated use. Check them before exporting.

### File format `apex-fastf1-export`, version 1

| Key | Content |
| --- | --- |
| `provider` | `{ name: "FastF1", version, upstream, official: false }`. FastF1 data is never labelled official or FIA-certified. |
| `retrievedAt` | UTC time of the export |
| `session` | year, event, round, session name, start date (UTC), location, country |
| `coverage` | `laps`, `telemetry`, `weather`, `results`, `trackStatus`, `raceControl`: true if loaded and non-empty |
| `notes` | why a part is missing (FastF1's error message) |
| `laps[]` | driver, car number, lap, start (UTC), lap and sector times (s), speed traps I1/I2/FL/ST (km/h), compound, tyre life, stint, pit in/out, track status, deleted, accurate |
| `telemetry[]` | car number, lap, samples: date (UTC, ms), speed, rpm, gear, throttle, brake (true/false), DRS |
| `weather[]`, `results[]`, `trackStatus[]`, `raceControl[]` | as FastF1 provides them; session-relative times converted with FastF1's `t0_date` |
| `synthetic` | `true` only for test files |

APEX reads the file as untrusted input: a wrong format, version, type or date refuses the whole file with its first
ten problems. Nothing is repaired.

## Provider comparison (`#/compare/providers`, method `provider-comparison` 1.0.0)

Choose an export; it is read in the page only (not stored, not uploaded). APEX finds the OpenF1 session with the same
year and session name starting within a day, fetches its laps, stints, weather and race control, and shows:

- **Coverage and differences per field**: lap time, sector times, speed traps I1/I2/ST, tyre compound and tyre age.
  Laps match on car and lap number. Counts per provider, laps with both values, matches (0.5 ms tolerance for times,
  none for speeds and tyre age), differences, and FastF1 − OpenF1 error metrics (MAE, max, bias). Laps in one provider
  only are counted, never filled in.
- **Timestamp alignment**: lap start times, FastF1 − OpenF1.
- **Weather**: samples paired within 60 s; air and track temperature differences; rainfall agreement.
- **Track status**: FastF1 status codes 4 (Safety Car), 6 (Virtual Safety Car) and 5 (red flag) against OpenF1
  race-control messages, paired within 60 s.
- **Telemetry** (one car at a time): OpenF1 car data for the same lap window; sampling rate of each provider; samples
  at the same time (±1 ms); nearest-sample offset; differences in speed, throttle, gear and RPM at identical
  timestamps only; brake on/off agreement (OpenF1 0/100, FastF1 true/false; neither is brake pressure); DRS agreement.
- **Compatibility warnings**: same upstream feed, tyre-age definitions, track-status mapping, missing laps, clock
  offsets, and a SYNTHETIC banner for test files.

Fields only in FastF1 (finish-line speed, deleted and accuracy flags, track status per lap, classification) and only in
OpenF1 (mini-sector segments) are listed, not compared. The two datasets are never merged.

## Tests

| Test | What | Where it runs |
| --- | --- | --- |
| `scripts/fastf1/test_export.py` (5) | exporter on a fake session: values copied without filling, telemetry cut to the fastest lap, a part that fails to load is recorded, driver filter, committed fixture equals the exporter's output | `npm run test:fastf1` on this Mac (needs the venv; not in CI) |
| `src/analysis/providerCompare.test.ts` (4) | importer refusals; per-field counts, differences, alignment, weather, track status; telemetry at identical timestamps; session matching | `npm test`, CI |
| `e2e/providers.spec.ts` | page: foreign file refused, synthetic banner, provenance, tables (OpenF1 answers mocked with synthetic data) | Chromium and WebKit locally, all three browsers in CI |

The fixture `e2e/fixtures/synthetic-fastf1-export.json` is synthetic and marked `"synthetic": true`. Regenerate it with
`APEX_WRITE_FIXTURE=1 npm run test:fastf1`.

## Limitations

- No real FastF1 export was available, so the comparison has never run on real data (model status DATA NOT AVAILABLE).
- Telemetry covers each driver's fastest lap only, to keep exports small.
- The exporter's handling of real FastF1 objects (pandas types, missing columns in older seasons) is tested only with
  a fake session built to FastF1 3.9.2's documented columns.
