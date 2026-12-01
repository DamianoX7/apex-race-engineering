# F1 model improvement and revalidation (APEX 0.8.0)

The three F1 models that failed real-data validation in 0.7 were investigated and validated again on data they had
never been checked on. Pass rules were written into `scripts/validate-real-08.ts` before the runs and were not changed
afterwards. Record ids are below; their public index is `src/data/real-validation-public.json`.

> **Public copy.** The data counts, error tables and measured figures of these runs are withheld: they are derived from
> OpenF1 data, whose licence for redistribution is not confirmed ([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md)). They
> are kept in the development repository. Questions, methods, rules, results and statuses below are unchanged.

| | Status |
| --- | --- |
| Implementation completed | Studies, the horizon limit for tyre predictions and the uncertainty notes in the tools: DONE |
| Automated tests passed | `realValidation.test.ts` (studies on synthetic laps), `tyres.test.ts` (`predictAhead`), `models.test.ts` (every status backed by a record): PASS |
| Real-data validation completed | Yes, 2026 OpenF1 data: tyre horizon PASSED; alignment FAILED; braking FAILED (current and candidate threshold) |
| Manual verification completed | Not applicable beyond reviewing the notes in the tools (done while building them) |

Reproduce: `npm run validation:real08` (OpenF1 without a key; responses cached in `scripts/.cache/real`, not
committed). OpenF1 refuses all unauthenticated requests, past sessions included, while a live F1 session runs.

## Summary

| Model | 0.7 | 0.8 result | What changed in the app | Status now |
| --- | --- | --- | --- | --- |
| Telemetry alignment (time delta between laps) | FAILED: raw distance, São Paulo | FAILED: two of the four sessions within 0.10 s with the method the chart uses | Delta uncertainty note: small differences between different cars are not resolved | VALIDATION FAILED |
| ESTIMATED BRAKING (speed-derived braking point) | FAILED: too few starts within two sample spacings | FAILED at 8 m/s²; a candidate fitted to the São Paulo laps also failed | Estimated braking findings say that the estimate failed validation; threshold unchanged | VALIDATION FAILED (component of corner analysis) |
| Tyre degradation (lap-time trend over a stint) | FAILED: worse than constant pace over the last 40 % of stints | PASSED: better than constant pace up to 3 laps beyond the fitted laps | Predictions limited to 3 laps ahead (ESTIMATED); NOT SUPPORTED beyond; strategy warning | VALIDATED WITH LIMITATIONS |

## 1. Telemetry alignment — `real-20261120030342-alignment08`, FAILED

**Investigation.** The time-delta chart scales the comparison lap's integrated distance to the reference lap's length
(`compareLaps`). The 0.7 check measured unscaled distance, which the chart never uses. 0.8 validates the method as
drawn, on circuits it had not been tuned on, and compares it with two alternatives.

**Data.** Austin and Mexico City 2026 (qualifying and race), OpenF1 car data: the two fastest clean qualifying laps
and the race laps nearest laps 15, 30 and 45 of each driver.

**Method.** Per session, the official sector loops are located as the median over laps of each lap's position at its
official S1 and S1+S2 times. Per-lap error = time to reach the loop − official time; pair error = difference of two
laps' errors at the same loop. Alignments: raw integrated distance (0.7), distance scaled to the session's median lap
length (the chart), fraction of lap time. The scaled method was also run at half the sampling rate.

**Rule (fixed before the run).** Scaled method: RMSE ≤ 0.10 s at both sector boundaries in every session.

**Result: FAILED.** Austin qualifying and the Mexico City race pass; the Austin race and Mexico City qualifying do not.
In Mexico City qualifying, laps with gaps in the car data have integrated lengths far apart and scaling distorts them.
Time-fraction alignment is worse in races. Half the sampling rate changes little. Same-car and cross-car pairs err
alike, so small differences between laps of different cars are not resolved.

**In the app.** The method is unchanged (no alternative passed in every session). The Telemetry page says that
small differences between cars are not resolved, with the record id; the size of the error is withheld.

## 2. ESTIMATED BRAKING — `real-20261120030342-braking08` and `real-20261120030342-brakecand08`, FAILED

**Data.** Braking zones at Austin and Mexico City 2026, found with the measured on/off brake channel on laps where it
validates.

**Rule (unchanged from 0.7).** Estimated start within ±2 sample spacings of the measured start in ≥ 80 % of detected
zones, and ≥ 90 % of zones detected.

**Current threshold (8 m/s²): FAILED.** Detection met its rule; too few starts were within two spacings. The large
errors are early starts: speed falls without the brake (lift-and-coast, engine braking, energy recovery), which speed
alone cannot tell apart from braking.

**Candidate threshold: FAILED.** Thresholds 5–12 m/s² were evaluated on the 0.7 São Paulo laps; the best (withheld:
it was fitted to OpenF1 data) was then applied to the new circuits and met neither rule. Calibration and validation used different data, so the
threshold could not be fitted to the result. The app keeps 8 m/s².

**In the app.** The estimate is used only where the measured brake channel does not validate (rare on OpenF1 laps).
Corner Analysis labels it ESTIMATED BRAKING and says that it failed validation, with the record id.

## 3. Tyre degradation — `real-20261120030342-tyrehorizon08`, PASSED

**Question.** How far beyond the laps it was fitted on does the selected stint model predict lap times better than
assuming constant pace?

**Data.** Dry stints of the last eight finished 2026 races (OpenF1 laps, stints, race control, weather, intervals);
wet, short and neutralised stints and traffic laps and outliers excluded. No fuel correction (the app's default).

**Method.** As in 0.7, the first 60 % of a stint's clean laps are fitted with the app's model selection; later laps
are grouped by laps after the last fitted lap (1–3, 4–6, 7–10, 11 or more). Per stint and horizon: mean absolute error
of the model and of constant pace (mean of the fitted laps).

**Rule (fixed before the run).** Supported range = the horizons, nearest first, in which the model beats constant pace
in more than half of the stints, stopping at the first that fails. PASSED if the range reaches at least 3 laps.

**Result: PASSED** with a supported range of 3 laps: the model beat constant pace in more than half of the stints for
1–3 laps ahead, and not in any longer horizon.

**In the app.** `predictAhead` returns ESTIMATED lap times for 1–3 laps after the last fitted lap and NOT SUPPORTED
further out (no number shown). Tyres shows a "Next laps (ESTIMATED)" column; Strategy warns that stint-long slopes are
an assumption beyond 3 laps. The trend mixes tyre wear with fuel burn, track evolution and traffic: it is not a
measurement of tyre wear.

## What these results allow

- Time deltas: read between laps of the same session; between different cars, treat small differences as
  unresolved, and distrust laps with car-data gaps.
- Braking points: trust the measured brake channel; the speed estimate is a rough location only.
- Tyre trends: describe a stint and predict at most 3 laps ahead; longer predictions are not supported by the data.
