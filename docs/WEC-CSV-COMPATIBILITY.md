# WEC timing CSV compatibility

**Status (2026-11-19): not verified against a genuine export.** APEX does not claim official WEC CSV compatibility.

The official timing site (Al Kamel Systems) requires a login and blocks automated access, so no genuine file was available
during development. The importer was built from the commonly described "Analysis" column layout and tested only with
synthetic files.

## What the importer handles (tested with synthetic files)

| Case | Covered by |
| --- | --- |
| Delimiters `;` `,` tab `\|`, auto-detected or chosen by hand | `src/analysis/csv.test.ts` |
| Quoted fields with delimiters and `""` escapes; unterminated quotes reported per line | `csv.test.ts` |
| Encodings: UTF-8 (with or without BOM), UTF-16 LE/BE with BOM, Windows-1252 fallback with a warning, manual choice | `csv.test.ts`, browser test |
| Column names that differ from the standard layout: manual mapping in the import preview | `csv.test.ts`, browser test |
| Missing required columns (car, lap, lap time, driver name or number): import refused with the columns found | `validation.test.ts` |
| Unexpected columns: listed as ignored | `csv.test.ts` |
| Incomplete driver records (number without name): attributed to "Driver n", warned | `csv.test.ts` |
| Invalid car numbers, unknown class names, millisecond lap times, mph-looking speeds, bad timestamps, lap-number gaps, duplicates | `validation.test.ts`, `csv.test.ts` |
| Original bytes preserved; processed copy built separately; reproducible from the original | `reproduce.test.ts`, browser test |

Required fields: car number, lap number, lap time, and a driver name or driver number.
Optional fields: sectors 1–3, elapsed time, time of day, pit-lane crossing flag, pit-lane time, class, team, manufacturer, top speed, flag at the finish line.

## Record of genuine-file tests

None yet. When a genuine export is tested, add an entry:

```
Date tested:
File origin (event, session, where it was downloaded):
Export format (file name pattern, delimiter, encoding, header row):
Import result (VALID / VALID WITH WARNINGS / INVALID, with issue summary):
Columns recognised automatically:
Columns that needed manual mapping:
Unsupported or ignored fields:
Known limitations found:
APEX version:
```

Do not commit the genuine file itself: timing files are the rights holder's data and may contain personal information.

## 0.5.0 status

No new export formats were added: supporting a new format needs a genuine sample file, and none was available, so the
genuine-file test above is NOT PERFORMED. Each import now shows its provenance on the WEC Timing page: file name,
SHA-256 of the original bytes, import time, encoding, delimiter, column mapping, validation result and version. The
original bytes are stored unchanged, and imported data gets a status from `docs/DATA-PROVENANCE.md`; it is never labelled
official.

## 0.6.0 status

**Genuine-file test: NOT PERFORMED.** No genuine WEC timing export was available (the official timing site requires a
login and APEX never accesses it). No support is claimed for any genuine format.

### Tested formats

| Format | Provenance | SHA-256 | Tested fields | Recognised columns | Not used | Import result | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Synthetic file in the commonly described Al Kamel “Analysis” layout (`;`-separated, UTF-8, header row) | **Synthetic**, written for the tests (`e2e/fixtures/synthetic-timing.csv`, 303 laps); not official | `e3f535b5d0b002f90ac7de7bc19e77b5f18c20aea7f45b78ae553aa892045e06` | Encoding, delimiter, quoting, mapping, missing values, duplicates, several drivers and classes, stint boundaries, elapsed time, unit check (unit tests add UTF-16, Windows-1252, `,` / tab / `\|` delimiters and malformed rows) | NUMBER, LAP_NUMBER, LAP_TIME, DRIVER_NAME, DRIVER_NUMBER, S1_SECONDS (or S1), S2_SECONDS, S3_SECONDS, ELAPSED, HOUR, CROSSING_FINISH_LINE_IN_PIT, PIT_TIME, CLASS, TEAM, MANUFACTURER, TOP_SPEED, FLAG_AT_FL | LAP_IMPROVEMENT, S1/S2/S3_IMPROVEMENT, KPH, S1/S2/S3_LARGE, GROUP (listed as ignored in the import preview) | VALID (Playwright, Chromium, Firefox and WebKit); reproduced IDENTICAL after backup, restore and cloud synchronisation | Real files may differ in column names, units, encodings and quoting; untested |

### Provenance kept for every imported file (implemented)

Original bytes unchanged, SHA-256 (the dataset id), import time, encoding, delimiter, column mapping, validation
report, dataset identifier and parser version. Imported files are labelled user-provided (VALIDATED USER DATA at best),
never official. In 0.6 they can also be backed up to and synchronised through an APEX cloud server, only when the user
selects them; the original bytes and their SHA-256 travel unchanged.

### Large files

A synthetic race-length file (62 cars × 380 laps, 23,560 rows, 3.7 MB) validates in about 93 ms and parses in about
80 ms in Node 26 on the development Mac (three runs); hashing takes under 10 ms. No streaming parser was added.
