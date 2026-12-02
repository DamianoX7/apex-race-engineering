# WEC real-data validation

| Item | Status |
| --- | --- |
| Validation with a genuine WEC timing file | **NOT PERFORMED** (0.7 to 1.0): no genuine file available (the project owner confirmed on 2026-11-20 that none can be provided) |
| WEC lap data from an API | OpenWEC, WEC 2025 races (API data, not a timing file): results computed in 0.8–0.9, published since 2026-12-02 with the attribution ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)) |
| Recording procedure (`npm run validation:wec`) | IMPLEMENTED, TESTED (synthetic file, recorded as a software check) |
| WEC lap-level historical analysis (§5.2) | NOT IMPLEMENTED: needs genuine timing data |
| WEC timing parser model (`wec-timing-parser`) | DATA NOT AVAILABLE |

## Status in 1.0

No genuine timing file was obtained, and none was downloaded by bypassing a login, paywall, access control or provider
restriction (the official timing site needs a login and Turnstile). Synthetic files are used for software tests only
and are never described as real-data validation. OpenWEC's written terms (2026-12-01) allow results
computed from its laps to be published with attribution; the results of 0.8–0.9 are published since 2026-12-02
([OPENWEC-RACE-TIME-INVESTIGATION.md](OPENWEC-RACE-TIME-INVESTIGATION.md)). They are API data and do not stand in for a
genuine timing file. WEC race analytics
have no independent reference. When a genuine file becomes available, the procedure below applies unchanged.

## Why nothing was performed

The official timing site (Al Kamel Systems) needs a login and a Turnstile check, so APEX never accesses it
automatically. The project owner confirmed on 2026-11-19 that no genuine timing CSV is available. No synthetic file is
presented as real evidence: the synthetic file used by the tests (`e2e/fixtures/synthetic-timing.csv`) only checks the
software. Its coverage is listed in [WEC-CSV-COMPATIBILITY.md](WEC-CSV-COMPATIBILITY.md).

## Procedure for a genuine file

1. Obtain the file yourself from an official or legitimately accessible source (for example your own Al Kamel account).
   Do not edit it.
2. Run the recorder from a clean commit:

   ```sh
   npm run validation:wec -- path/to/file.csv --source "Al Kamel Analysis CSV, 2025 6 Hours of Spa, race, downloaded 2026-…" --genuine
   ```

   `--delimiter` and `--encoding` override the auto-detection if needed.
3. Commit `src/data/wec-file-validation.json`. Records are appended, never changed. Do not commit the timing file
   itself: the data belongs to its owner.
4. Import the same file in the app (WEC › Timing) and review the Data Validation report. The recorder and the app run
   the same code (`validateWecTiming`, `parseTiming`).
5. Update the `wec-timing-parser` entry in `src/analysis/models.ts` with the result and the record, then run
   `npm run validation:record`.

Only records with `"genuine": true` and a source description count as real-data evidence. Without `--genuine`, a run
is recorded as a software check.

## What each record holds

| Field | Content |
| --- | --- |
| `file` | name, size in bytes, SHA-256 of the original bytes |
| `source` | your description of where the file came from (required) |
| `importSettings` | detected or chosen encoding (with any decoding warning), delimiter, column mapping |
| `processing` | validator (`wec-timing@…`) and parser (`wec-timing-parser@…`) versions, app version, commit |
| `results` | status, record counts, missing and duplicate records, issues per check and severity, cars, classes, laps, stints, pit stops, driver changes, laps per finish-line flag, parse error if any |

## Checklist: where each required test shows up in a record

| Test (spec §5.1) | Record field / check name |
| --- | --- |
| Encoding | `importSettings.encoding`, `encodingWarning` |
| Delimiters | `importSettings.delimiter` |
| Quoted fields | check "Unexpected data types" (unterminated quoted fields) |
| Column mapping | `importSettings.mapping`; checks "Missing columns", "Unexpected columns" |
| Driver identification | checks "Missing identifiers", "Incomplete driver records" |
| Car identification | checks "Missing identifiers", "Invalid car numbers"; `results.cars` |
| Class identification | check "Unknown class identifiers"; `results.classes` |
| Lap sequences | checks "Inconsistent lap numbers", "Invalid timestamps" |
| Stint boundaries | `results.stints` (a stint ends at a pit-lane crossing or a driver change) |
| Pit-stop records | `results.pitStops`; pit-lane time checks |
| Driver changes | `results.driverChanges` |
| Race interruptions | `results.flags` (laps per finish-line flag, e.g. FCY, SC, RED) when the file has a flag column |
| Missing and duplicate records | `results.missingValues`, `results.duplicateRecords`; checks "Missing values", "Duplicate records" |

A genuine run must be reviewed by a person: the record shows what APEX found, not whether that is correct. For
example, a stint count can only be confirmed against the official classification or the team's own records.

## Lap-level historical analysis (§5.2)

Not implemented. Lap-by-lap history, driver stints, Hypercar/LMGT3 comparisons and pit-stop analysis across events
need genuine timing files for several events; APEX's WEC history comes from Wikipedia classifications only
([HISTORICAL-DATA.md](HISTORICAL-DATA.md)). Single imported files are analysed in WEC › Timing, and nothing about
tyres or fuel is inferred from them.
