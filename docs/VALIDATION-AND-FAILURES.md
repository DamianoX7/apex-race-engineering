# Validation and failures

What was checked against real data, what passed, what failed, what could not be tested, and what changed after each
investigation. Failures stay visible: a model that failed is still shown in the app and marked as
failed, never upgraded quietly. Per-model evidence (generated from the code):
[MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md).

## How a validation is run

1. **Question and reference.** What the output is used for, and an independent reference to compare it with.
2. **Rule fixed first.** The pass rule and its justification are written into the validation script and committed
   before the run.
3. **Run and record.** `npm run validation:*` fetches the data (cached locally), runs the comparison and appends a
   record: model version, question, reference, method, rule, justification, metrics, result, scope, limitations,
   commit and the SHA-256 of every response. Records are never replaced. The complete records are kept in the
   development repository; this copy carries their public index (`src/data/real-validation-public.json`).
4. **Status from evidence.** VERIFIED and VALIDATED WITH LIMITATIONS need a passing record, VALIDATION FAILED a
   failing one; a unit test enforces it. Unit tests alone never validate a model.

All real data below is F1 data from OpenF1 and Jolpica. **Measured figures are withheld from this public copy**: they
are derived from OpenF1 data, whose licence for redistribution is not confirmed
([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md)). Results are stated against their pass rules; statuses are unchanged.

## Passed

| Model | Check | Result | Record |
| --- | --- | --- | --- |
| Lap statistics | Mean, median, SD, MAD and trend against an independent implementation, clean laps of four 2026 races | Every value within the rule (≤ 10⁻⁹) | `real-20261119160734-lapstats` |
| F1 pit stops | OpenF1 pit-lane time against Jolpica's, four 2026 races | Every matched stop within 0.1 s (rule ≥ 95 %) | `real-20261119160734-pits` |
| Tyre degradation | Prediction error by horizon against constant pace, eight 2026 races | Better than constant pace in more than half of the stints for 1–3 laps ahead, not beyond (rule: more than half, reaching 3 laps) | `real-20261120030342-tyrehorizon08` |
| Source comparison | Lap-by-lap classification against an independent implementation, four 2026 races | Every row identical (rule 100 %) | `real-20261122103521-f1sources-impl` |

Limits of these passes: the lap-statistics and source-comparison checks show that the computation is right, not that
the inputs mean what an engineer wants them to mean; the pit-stop reference may share upstream timing with OpenF1; the
tyre result holds only up to 3 laps ahead.

## Failed

| Model | Check | Result | Record | What changed after investigation |
| --- | --- | --- | --- | --- |
| Telemetry alignment | Lap time at the official sector loops from integrated speed, São Paulo 2026 (0.7) | Qualifying outside the rule at both sector loops (rule ≤ 0.10 s in every session) | `real-20261119160734-alignment` | Laps scaled to a common length (0.8) |
| Telemetry alignment | Same with scaled laps, Austin and Mexico City 2026 (0.8) | Austin qualifying and the Mexico City race within 0.10 s; the Austin race and Mexico City qualifying not | `real-20261120030342-alignment08` | The chart says that small deltas between different cars are not resolved |
| Corner analysis | Speed-derived braking start against the measured brake channel, São Paulo (0.7) | Detection met its rule; too few starts within two sample spacings (rule 80 % and 90 %) | `real-20261119160734-braking` | Measured channel preferred whenever it validates; estimate labelled ESTIMATED |
| Corner analysis | Same, at Austin and Mexico City (0.8) | Detection met its rule; too few starts within two spacings; the large errors are mostly early starts | `real-20261120030342-braking08` | Investigated: lifting and coasting cut speed without braking |
| Corner analysis | Candidate threshold (value withheld), calibrated on São Paulo, tested on the new circuits (0.8) | Below both rules | `real-20261120030342-brakecand08` | Rejected; 8 m/s² kept |
| Tyre degradation | Predicting the rest of a stint from its first laps (0.7) | Worse than constant pace (rule: better in more than half of the stints, and a positive median gain) | `real-20261119160734-tyres` | Predictions limited to 3 laps ahead (0.8 horizon study above) |
| Source comparison (data property) | OpenF1 and Jolpica lap times agree within 0.0005 s, four 2026 races (1.0) | Below the rule (99 %) | `real-20261122103521-f1sources-agreement` | Looked at afterwards: every disagreement is on lap 1, where OpenF1's time is longer on every car; every later lap agrees. The clean-lap filter leaves lap 1 out by default |

The lap-1 finding came from looking at the cached data after the run; it is reported as an observation, not as a new
pass rule, and the record keeps its FAILED result. Neither provider documents how lap 1 is timed, so no cause is
claimed.

## Could not be tested

| Model or output | Why |
| --- | --- |
| WEC timing parser, WEC strategy | No genuine WEC timing export is available; synthetic files only (WEC stints: checked against OpenWEC's own segmentation only, below) |
| Provider comparison (OpenF1 vs FastF1) | FastF1 needs an F1TV subscription the project does not have; synthetic export only |
| Driver style, performance index | No public reference exists for "driving style" or a constructed index |
| F1 stationary pit time | No independent source publishes it |
| Brake pressure, tyre temperatures, fuel, suspension, aerodynamic load | No public source publishes these channels; shown as unavailable |

## Implementation tests only (NOT VALIDATED)

F1 strategy (no out-of-sample backtest), the F1 clean-lap filter, WEC race analysis (pit loss is ESTIMATED; Safety Car
and Full Course Yellow are not distinguished), historical performance, race event frequency, telemetry quality, and
the classification, pit-stop and position comparisons of the Source Comparison page.

## OpenWEC (published again on 2026-12-02)

Development versions 0.8–0.9 validated APEX's WEC data integration against OpenWEC, an unofficial API, on the eight
WEC 2025 races. Without permission those results were removed from 1.0; OpenWEC's written terms (2026-12-01) allow
computed results with attribution, and the owner published them on 2026-12-02 ([DATA-SOURCES.md](DATA-SOURCES.md)):

- **Lap completeness:** all 314 cars have exactly the laps the classification counts (rule ≥ 98 %). Laps and
  classification come from the same provider, so this is consistency, not independent truth.
- **Lap times against the classified race time: FAILED.** 251 of 277 classified cars within 1 s (90.6 %, rule ≥ 95 %).
  Every one of the 26 was traced ([OPENWEC-RACE-TIME-INVESTIGATION.md](OPENWEC-RACE-TIME-INVESTIGATION.md)): 23 are
  differences in the classified time (penalties likely, not verified) and 3 are long stops the lap times leave out. The
  rule was not changed, so `openwec-adapter` stays VALIDATION FAILED: take race times from the classification.
- **Stint boundaries:** all 4,330 of OpenWEC's stints match an APEX stint (rule ≥ 95 %; 96.7 % before laps OpenWEC
  sends twice were dropped). Both segment the same laps: `wec-stints` is VALIDATED WITH LIMITATIONS.

Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.

## Unresolved

- **Lap-1 timing offset** between OpenF1 and Jolpica: systematic, cause unknown.
- **Braking point from speed alone**: needs better car-data coverage or GPS distance to tell braking from lifting.
- **Cross-car telemetry alignment**: limited by integrated distance; small differences cannot be resolved.
- **Tyre wear versus fuel and track evolution**: no fuel data is published; the trend is not a wear measurement.
- **WEC lap data**: no genuine timing export, and OpenWEC's laps are for its API key holders' own analysis; WEC lap analytics are demonstrated with
  labelled synthetic files.

## Reproducing a record

Each record names its command ([REPRODUCING.md](REPRODUCING.md#5-reproduce-a-validation-record)). Running it again
fetches from the provider (or uses the local cache) and appends new records; old ones never change. Provider data can
change, so a fresh download may differ; in the development repository the dataset hash shows whether it did.
