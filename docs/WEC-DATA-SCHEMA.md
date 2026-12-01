# WEC data schema and mapping

Every WEC analysis in APEX reads one structure, `TimingFile` with `TimingLap` rows (`src/data/wec/timing.ts`), whether
the laps come from an imported timing CSV or, on the owner's computer, from an OpenWEC session
([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md#local-use)). The original bytes or API responses are stored
unchanged next to the processed copy, so the processed copy can always be rebuilt and checked.

| | Status |
| --- | --- |
| Implementation completed | Schema, CSV mapping (0.4–0.7), OpenWEC mapping (0.8, `openwec-adapter@1.1.0` since 0.9; not in the default build in 1.0): DONE |
| Automated tests passed | `timing.test.ts`, `openwec.test.ts`, `datasets.test.ts` (F1/WEC separation): PASS |
| Real-data validation completed | NOT PERFORMED: no genuine timing file, and no OpenWEC laps in this release ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)) |
| Manual verification completed | Not applicable |

## TimingLap

| Field | Type, unit | Meaning |
| --- | --- | --- |
| `car` | text | Car number; identifies a car within one session |
| `driver` | text | Driver at the wheel on this lap |
| `lap` | integer | Lap number of the car |
| `time` | seconds or null | Lap time; null when the source has none |
| `s1`, `s2`, `s3` | seconds or null | Sector times |
| `elapsed` | seconds or null | Elapsed race time at the line, when the source has it |
| `pitIn` | boolean | The lap ended in the pit lane |
| `pitTime` | seconds or null | Pit-lane time as published; implausible values are left out (see below) |
| `cls` | text | Class (HYPERCAR, LMGT3, LMP2, …) |
| `team`, `manufacturer` | text | Team and vehicle |
| `topSpeed` | km/h or null | Top speed on the lap |
| `flag` | text or null | Flag recorded at the finish line; anything other than green (`GF`, `GREEN`) is a caution lap |

`TimingFile` = `{ name, laps, cars, classes, columns, hasElapsed, datasetId? }`.

## OpenWEC → TimingLap (`openwec-adapter@1.1.0`, not in the default build)

| TimingLap | OpenWEC | Notes |
| --- | --- | --- |
| `car` | `laps/{car}` → `car_number` | Cars ordered as in the classification, then any car with laps but no classification row |
| `driver` | `driver_name` | Empty text when missing (reported by the quality check); names that differ only in case are written as first seen (1.1.0) |
| `lap` | `lap_number` | Laps sorted by number per car; a row repeating a lap with identical timing is kept once (1.1.0) |
| `time`, `s1`–`s3` | `lap_time_s`, `s1_s`, `s2_s`, `s3_s` | Copied; nothing is filled in |
| `elapsed` | `elapsed_raw` | Parsed like timing files ("1:02:41.234"); null when absent |
| `pitIn` | `crossing_finish_in_pit` | |
| `pitTime` | `pit_time_s` | Kept only when ≥ 10 s (`MIN_PIT_TIME_S`): shorter values cannot be pit-lane times |
| `cls`, `team`, `manufacturer` | `results` → `car_class`, `team`, `vehicle` | From the classification of the same session |
| `topSpeed` | `top_speed_kph` | |
| `flag` | `flag_at_fl` | Safety Car and Full Course Yellow are not distinguished |

Not mapped: `kph` (average speed), `lap_improvement`, `hour_raw`. Classification fields `laps_completed` and
`total_time_s` are used by the quality checks, not copied into laps. Recognised classes: HYPERCAR, LMGT3, LMP2, LMP2
PRO/AM, LMGTE (PRO, AM), LMP1, INNOVATIVE CAR, GTE (PRO, AM); any other value is reported as a warning.

## Imported timing CSV → TimingLap

Unchanged since 0.7: semicolon or comma separated, encoding and column mapping detected and stored with the dataset
(`importSettings`) so the processed copy can be reproduced. Column names and variants:
[WEC-CSV-COMPATIBILITY.md](WEC-CSV-COMPATIBILITY.md).

## Dataset metadata of an OpenWEC session

| Field | Value |
| --- | --- |
| `id` | SHA-256 fingerprint of the original responses |
| `kind` | `api-snapshot` |
| `championship` | `wec` |
| `source` | `OpenWEC (api.openwec.com)` |
| `season`, `event`, `session` | As OpenWEC names them (events by circuit) |
| `sourceRef` | `openwec:wec/{year}/{eventId}/{sessionId}` |
| `version` | `api v1` |
| `processedBy` | `openwec-adapter@1.1.0` (sessions stored by 1.0.0 are flagged as out of date) |
| `endpoints` | Resource paths fetched (results, one per car, stints, race-control) |
| `validation` | Report of validator `openwec-session` 1.1.0 |
| `retrievedAt`, `records`, `bytes`, `schema` | Retrieval time, lap count, size, payload schema 1 |

The original is `{ provider, base, api, retrievedAt, identifiers: { series, year, event, session }, responses: { [path]:
body } }` with every response body exactly as received; the processed copy is the `TimingFile`.

## Derived structures

| Structure | Function | From |
| --- | --- | --- |
| Stints, pit stops, driving time per driver (`wec-stints`) | `stints`, `pitStops` | Pit-lane crossings, driver changes, lap times |
| Time lost per stop, ESTIMATED (`wec-race-analysis`) | `pitLosses` | In-lap + out-lap − 2 × the car's median clean green-flag lap |
| Lap-time spread per stint | `stintDistribution` | Clean laps (no out-, in- or caution laps): 10th/50th/90th percentile and IQR |
| Caution impact | `cautionImpact` | Medians of green and caution laps, and of the estimated loss for stops under green and under caution |

No tyre, fuel, weather or telemetry fields exist in WEC timing data: those analyses show DATA NOT AVAILABLE.
