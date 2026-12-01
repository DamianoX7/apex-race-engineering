# Model validation framework

How APEX decides what a model may claim. Current statuses and evidence for every model:
[MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md) (generated from the code). Narrative of passes, failures and
investigations: [VALIDATION-AND-FAILURES.md](VALIDATION-AND-FAILURES.md). In the app: `#/validation/models`.

Statuses, criteria and evidence are defined in `src/analysis/models.ts` (`VALIDATION`, `VALIDATION_CRITERIA`);
implementation-test runs are in `src/data/validation-runs.json`. Real-data comparisons are recorded in
`private/data/real-validation.json`, kept in the development repository because their datasets and metrics are derived
from OpenF1 data; this copy has their public index, `src/data/real-validation-public.json` (question, reference,
method, rule, justification and result).

## Status criteria

| Status | Criteria |
| --- | --- |
| VERIFIED | A recorded comparison with an independent reference, on real data covering the intended use, met a pass rule fixed and justified before the run; implementation tests pass and reports reproduce. **Automated tests alone never qualify.** |
| VALIDATED WITH LIMITATIONS | As VERIFIED, but the comparison covers only part of the intended use, or the reference is not fully independent; the limits are stated. |
| VALIDATION IN PROGRESS | A validation is designed (dataset, method, pass rule) but no complete result is recorded. |
| VALIDATION FAILED | A recorded comparison missed the pass rule fixed for the intended use. Outputs stay visible and marked, and must not be relied on for that use. |
| NOT VALIDATED | Implementation tests only; an independent reference exists but no real-data comparison is recorded. |
| DATA NOT AVAILABLE | No independent reference is accessible (brake pressure, tyre wear, genuine WEC timing, FastF1 without F1TV), or this release includes no result from the only data that could be used. |

Pass rules are not universal accuracy thresholds: each is derived from the model's intended use and justified in its
record. Per-output results are listed as components of a model.

`src/analysis/models.test.ts` enforces that every model has a status from this list, a reason, a reference, existing
test files, and that a status claiming a real-data result points to a recorded comparison with that result (a passing
record for VERIFIED and VALIDATED WITH LIMITATIONS, a failing one for VALIDATION FAILED). Every model entry also
documents its intended use, inputs, outputs, calibration data, validation data, methodology, reference, limitations,
validation date and test files.

## Real-data records

| Command | Script | Records |
| --- | --- | --- |
| `npm run validation:real` | `scripts/validate-real.ts` | 0.7 F1 checks: telemetry alignment, braking estimate, tyre trend, pit-lane time, lap statistics |
| `npm run validation:real08` | `scripts/validate-real-08.ts` | 0.8 revalidation on new circuits: alignment (scaled), braking (current and candidate threshold), tyre horizon ([F1-MODEL-REVALIDATION-0.8.md](F1-MODEL-REVALIDATION-0.8.md)) |
| `npm run validation:f1sources` | `scripts/validate-f1-sources.ts` | 1.0 source comparison: implementation check and OpenF1–Jolpica agreement |
| `npm run validation:wec` | `scripts/validate-wec-file.ts` | WEC timing files; only `--genuine` records count as real-data evidence, and none exists ([WEC-REAL-DATA-VALIDATION.md](WEC-REAL-DATA-VALIDATION.md)) |

Each script fetches public data (cached locally in `scripts/.cache/`, not committed), applies the rules written in the
script before the run, and appends records with the SHA-256 of every response. Records are never replaced
(`appendRecords` refuses), so the history of a model's results stays visible.

## What the dashboard shows per model

Model version, status with its criterion, reason, independent reference, required inputs, test files and the results
of the recorded runs (with a warning when the model version changed since), dataset coverage (which real data it has
been run on, and that this is not validation), last review date, known limitations, a link to the formula
documentation, reproducibility of the reports stored in this browser, and the changes since the previous recorded run.
A "Data coverage" tab lists what each source offers, the datasets stored here with their provenance status, the
telemetry channels each championship has (measured, derived or not available) and missing data categories; a "Data
sources" tab shows the source registry.

## Implementation-test history

`npm run validation:record` runs the whole test suite with a custom reporter and appends one run to
`src/data/validation-runs.json`: id, date, commit (marked `+uncommitted` if the tree was dirty), app version,
environment, command, totals, and per model its version, test files, passed, failed and skipped counts and failed
checks. `appendRun` refuses to replace a run or append an older one. These are implementation tests, kept separate
from the real-data records.
