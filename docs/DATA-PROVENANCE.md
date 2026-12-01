# Data provenance

Where every number in APEX comes from, and how a reader can trace a result back to its source. Sources and their
terms: [DATA-SOURCES.md](DATA-SOURCES.md). Model statuses (a separate vocabulary): [MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md).

## Lineage

```mermaid
flowchart LR
  S["Source<br/>API response or imported file"] --> O["Original<br/>stored unchanged,<br/>id = SHA-256"]
  O --> P["Processed copy<br/>named, versioned parser<br/>or adapter"]
  O --> V["Validation report<br/>named, versioned validator"]
  P --> A["Analysis<br/>model versions,<br/>configuration, parameters"]
  V --> A
  A --> R["Report<br/>snapshot fingerprint, outputs,<br/>reproducibility class"]
```

Each step records what produced it: the original's SHA-256 and retrieval or import time; the parser or adapter
version that made the processed copy (`processedBy`); the validator and its version; the model versions, configuration
id and version, and parameters of the analysis; the app version and creation time of the report. A restored or
synchronised report is checked again against its dataset identifiers and model versions before it is called
reproducible.

## Data statuses

The same text is in `src/data/provenance.ts` and is shown next to every status in the app. A format check alone never
makes data VERIFIED.

| Status | Criteria |
| --- | --- |
| VERIFIED | Passed APEX validation with no errors **and** was confirmed by an independent second source with no disagreement beyond tolerance (Source Comparison, e.g. OpenF1 vs Jolpica). |
| VALIDATED USER DATA | A file you imported that passed APEX validation with no errors and no warnings. Its origin is not verified by APEX, so it is never called official. |
| PARTIALLY VALIDATED | Validation passed with warnings, part of the data could not be checked, or a source comparison found disagreements. |
| UNVERIFIED | Public source data used as received: it passed APEX format and range checks, but no independent source confirmed it. Most API data (OpenF1, Jolpica, MultiViewer, the Wikipedia snapshot) is in this state. |
| ESTIMATED | Derived by a documented estimation from other measurements, e.g. braking points from the speed trace when no usable brake channel exists. |
| SIMULATED | Output of a simulation model from entered or derived parameters; never a measurement or a result. |
| DATA NOT AVAILABLE | The source does not provide the data (e.g. WEC car telemetry). |
| INSUFFICIENT DATA | The data exists but has too few observations for the calculation (thresholds are stated where used). |
| SOURCE REQUEST FAILED | The request to the source failed; nothing is known about the data. |

Telemetry metrics carry a value class as well: DIRECTLY MEASURED (a sample of a measured channel), DERIVED FROM
MEASURED DATA (interpolated or placed on the integrated distance axis), ESTIMATED and UNAVAILABLE.

## Source identification

Every dataset records the source name, a reference (the exact query, e.g.
`jolpica:drivers/hamilton/circuits/interlagos+laps`, or the imported file name), retrieval or import time, SHA-256,
data type, championship, season, event, session, units, validation status, completeness (records, coverage) and known
limitations. The Wikipedia snapshot records the revision id of every article it was built from.

## Import

- **API data** (OpenF1, Jolpica, MultiViewer) is read at run time and analysed in memory; it can be saved as a
  historical dataset, which stores the response with its reference ([HISTORICAL-DATA.md](HISTORICAL-DATA.md)).
- **Imported WEC timing files** are decoded (byte-order mark, strict UTF-8 or Windows-1252, or chosen by hand), split
  with quotes respected, and mapped to columns automatically or by hand. The original bytes are stored unchanged; the
  import settings (encoding, delimiter, column mapping) are recorded so the processed copy can be rebuilt.
- **FastF1 exports** carry the provider name and version, upstream feed, `official: false`, retrieval time, session
  identity, coverage per part and the reasons for missing parts ([FASTF1-INTEGRATION.md](FASTF1-INTEGRATION.md)).

## Normalisation

- **Units:** values are stored as the source gives them (canonical km/h, m, s, °C) and converted only for display;
  values without a known source unit are never converted; text written into reports keeps canonical units.
- **F1:** OpenF1 laps, car data, stints, pit stops and race control are used in their own structures; Jolpica times
  (`1:23.456`) are converted to seconds; drivers are matched by car number within one session.
- **WEC:** imported laps become `TimingLap` records (car, driver, lap, lap and sector times, elapsed time, pit-lane
  crossing, pit time, class, team, vehicle, flag), described in [WEC-DATA-SCHEMA.md](WEC-DATA-SCHEMA.md).

## Data-quality checks

| Validator | Checks |
| --- | --- |
| WEC timing (`wec-timing-parser`) | Required columns, missing values, duplicates, invalid numbers, suspicious units (mph, milliseconds), bad timestamps, lap-number gaps, missing identifiers, event and class mismatches, outliers. Result VALID, VALID WITH WARNINGS or INVALID with row references |
| F1 session (`f1-session` 1.0.0) | Missing sessions or drivers, invalid lap sequences, timestamp discontinuities (races), sector-time inconsistencies, invalid speeds, invalid pit records, stint overlaps and gaps, classification mismatches, identity conflicts |
| F1 laps and car data | Duplicates, unknown drivers, unreadable timestamps, lap and sector sums out of range, speed traps, lap gaps, outliers; missing channels, gaps, non-increasing timestamps |
| Telemetry quality | Sampling, gaps, duplicates, irregular intervals, invalid values, non-binary brake, lap coverage; metrics refused on FAIL ([ALGORITHMS.md](ALGORITHMS.md)) |

There is no single quality score: each check keeps its severity, so a critical failure cannot be averaged away. Only
data that cannot support a calculation is blocked; everything else is shown with its warnings.

## Missing data

Missing values stay missing: they are shown as "—" or UNAVAILABLE, never as zero, and charts leave gaps. Thresholds
for INSUFFICIENT DATA are stated where they apply (for example a fitted slope needs 4–5 clean laps, a variation needs
3 stops, a frequency share needs 5 races and an interval 10).

## Duplicates

- Identical content is stored once (the id is its SHA-256).
- Imported WEC files: duplicated rows are reported and dropped from the processed copy; the original keeps them.
- Historical datasets: the same reference with different content is kept as a new revision that names the earlier one.

## Versioning and reproducibility

- Processed copies are stored and **never rebuilt silently**. When a parser or adapter changes, data stored earlier
  keeps its copy and says which version made it; the app flags copies that an older adapter processed incorrectly.
- Reports store the dataset fingerprint, configuration, model versions and outputs. *Reproduce* re-runs the stored data
  with the recorded versions; older model versions are kept where a report needs them
  ([ARCHITECTURE.md](ARCHITECTURE.md)).
- Backups (format v3) list every dataset with the SHA-256 of its original, every report with its model versions, every
  configuration with its version, and the model registry, inside a hash chain ([BACKUP-MEMORY.md](BACKUP-MEMORY.md)).
- Synchronised items travel byte-identical (canonical JSON, checked by SHA-256 on upload and download).
- Real-data validation records name the model version, question, reference, method, pass rule fixed before the run,
  justification, scope, limitations, commit and the SHA-256 of every response used; raw responses stay in a local
  cache that is not committed. The complete records stay in the development repository (derived from OpenF1 data);
  this copy has their public index, `src/data/real-validation-public.json`.

## Limits of what provenance can show

- Most API data is UNVERIFIED: APEX checks format and ranges, but no second source confirms it except where Source
  Comparison is run.
- OpenF1 and Jolpica both derive from Formula 1's timing; agreement between them is not independent of that origin.
- Imported files are the user's; APEX cannot verify where they came from.
- No public source publishes suspension, ride height, accelerations, aerodynamic load, brake pressure or tyre
  temperatures, so nothing is derived for them.
