# Analytical models

How APEX computes what it shows, written from the code: each section names the file and function it describes. The
nine models a reader is most likely to act on are documented in full; the others briefly at the end. Status and
evidence of every model, generated from the code: [MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md).

**Worked examples** use small inputs chosen so the arithmetic can be followed by hand; they are not race data. Every
number in them is what the actual function returns for those inputs, checked by
`src/analysis/algorithmExamples.test.ts`, so the examples cannot drift from the code.

**Value classes.** Every output carries one of these labels, and estimates are never shown as measurements:

| Label | Meaning | Example |
| --- | --- | --- |
| MEASURED | Recorded by the timing system or a car sensor, as published | lap time, speed trace, pit-lane time |
| DERIVED | Computed from measured values by a fixed rule, no model | distance from integrated speed, stint boundaries |
| ESTIMATED | Inferred from indirect evidence; can be wrong in known ways | braking point from the speed trace, WEC time lost per stop |
| STATISTICAL | A summary of several values | median, standard deviation, fitted slope |
| SIMULATED | Output of a scenario model from user inputs | strategy totals |
| UNAVAILABLE | No source provides it; shown as unavailable, never as zero | brake pressure, tyre temperature, WEC telemetry |

| # | Model | Version | Status |
| --- | --- | --- | --- |
| 1 | [Engineering performance index](#1-engineering-performance-index) | 2.0.0 | DATA NOT AVAILABLE |
| 2 | [Tyre degradation](#2-tyre-degradation) | 2.0.0 | VALIDATED WITH LIMITATIONS |
| 3 | [F1 race strategy](#3-f1-race-strategy) | 2.1.0 | NOT VALIDATED |
| 4 | [WEC strategy and sensitivity](#4-wec-strategy-and-sensitivity) | 2.0.0 | DATA NOT AVAILABLE |
| 5 | [Telemetry distance and time delta](#5-telemetry-distance-and-time-delta) | 1.0.0 | VALIDATION FAILED |
| 6 | [Braking point](#6-braking-point) (part of corner analysis) | 1.1.0 | VALIDATION FAILED |
| 7 | [F1 pit stops](#7-f1-pit-stops) | 1.0.0 | VALIDATED WITH LIMITATIONS |
| 8 | [WEC stints and driving time](#8-wec-stints-and-driving-time) | 1.0.0 | VALIDATED WITH LIMITATIONS |
| 9 | [WEC stop loss, stint spread and caution impact](#9-wec-stop-loss-stint-spread-and-caution-impact) | 1.0.0 | NOT VALIDATED |

## 1. Engineering performance index

`performance-index` 2.0.0 · `src/analysis/perfIndex.ts` (`METRICS`, `INDEXES`, `ratio`, `computeIndex`, `compatibility`)

**Purpose and question.** Relative to a chosen baseline driver or car in the same session, is an entity faster or
slower in lap time, corners, braking, acceleration, consistency or long runs, and by how much? An entity is one
driver's laps in one session.

**Inputs and sources.** OpenF1 laps (lap, sector and speed-trap values), car data of the selected lap (speed,
throttle, brake, gear), stints and race control (for the clean-lap filter) and weather; corner sections from
MultiViewer corner positions or distance ranges entered by hand; the baseline entity and the component weights.

**Metrics.** 19 metrics in seven categories, each with a unit, a direction ("lower is better" or "higher is better")
and a valid range. MEASURED: selected lap time, best sector times, top speed. DERIVED: time through corners, mean
minimum and exit corner speed, mean braking deceleration and duration, time to full throttle, apex-to-exit
acceleration. STATISTICAL: median clean lap, lap-time SD, mean sector SD, speed-trap SD, braking-point SD over the
steadiest five-lap run, long-run pace (stints of at least 8 clean laps) and pace retention (last 3 / first 3 clean laps
of the longest stint).

**Indexes and default weights (%).**

| Index | Components |
| --- | --- |
| Driver Performance | selected lap time 30, time through corners 20, braking deceleration 15, time to full throttle 15, lap-time SD 20 |
| Vehicle Performance | top speed 40, mean minimum corner speed 30, apex-to-exit acceleration 30 |
| Lap Consistency | lap-time SD 40, mean sector SD 30, speed-trap SD 15, braking-point SD 15 |
| Corner Performance | time through corners 50, mean minimum corner speed 25, mean exit speed 25 |
| Tyre Performance | long-run pace 60, pace retention 40 |

**Formulation and steps.**

1. Weights must be non-negative and total 100; otherwise the index is not computed.
2. Per metric $i$, entity value $x_i$ and baseline value $b_i$, the performance ratio is
   $R_i = b_i / x_i$ when lower is better and $R_i = x_i / b_i$ when higher is better, so $R_i > 1$ means better than
   the baseline. A value outside the metric's valid range gives no ratio.
3. The component set $C$ keeps the metrics that are available and in range for **every** entity; the others are
   listed with the reason. Coverage $c = \sum_{i\in C} w_i / 100$. Below $c = 0.5$ the result is INSUFFICIENT DATA.
4. $$I = \exp\!\left(\frac{\sum_{i\in C} w_i \ln R_i}{\sum_{i\in C} w_i}\right),\qquad \text{shown as } (I-1)\times 100\,\%$$
5. Compatibility: different circuits, the driver index across different cars and the vehicle index across seasons are
   NOT COMPARABLE; different seasons, sessions or session types, track temperatures more than 5 °C apart, rain on some
   laps only, unknown weather, unknown or different tyre compounds (except for consistency) and car-data sampling
   intervals more than 25 % apart give VALID WITH WARNINGS.

**Assumptions.** Ratios of positive, ratio-scale values are comparable across metrics; the weights express what the user
considers important, not a measured truth.

**Output.** One percentage per index relative to the baseline, the component ratios, the excluded components with
their reasons, and the status. Component values keep their own class; the index itself is a constructed comparison,
not a measurement.

**Validation.** DATA NOT AVAILABLE: a constructed index has no independent ground truth. Tests cover normalisation,
weights, exclusion, compatibility, zero, negative, missing and extreme inputs, and reproducibility
(`perfIndex.test.ts`, `runners.test.ts`).

**Limitations.** Relative to the chosen baseline and entities, never an absolute rating. Telemetry cannot separate
driver from car, hence the same-car rule for the driver index; the vehicle index includes the driver; the tyre index
includes fuel burn and track evolution.

**Example.** Corner Performance with its default weights. Baseline: 30.0 s through the corners, 150 km/h mean minimum
speed, 200 km/h mean exit speed; entity: 29.4 s, 148.5 km/h, 210 km/h. Ratios 30.0 / 29.4 = 1.0204, 148.5 / 150 = 0.9900,
210 / 200 = 1.0500, so $I = \exp((50 \ln 1.0204 + 25 \ln 0.99 + 25 \ln 1.05)/100) = 1.0200$: **+2.0 %**. A 90.9 s lap
against a 90.0 s baseline gives $R = 0.9901$ (−1.0 %).

## 2. Tyre degradation

`tyre-degradation` 2.0.0 · `src/analysis/tyres.ts` (`fitStints`, `predictAhead`), `src/analysis/tyreModels.ts`
(`fitLinear`, `fitPiecewise`, `fitExponential`, `selectModel`, `rateAt`)

**Purpose and question.** How fast does lap time change with tyre age within a stint, and what can be said about the
next few laps?

**Inputs and sources.** OpenF1 laps and stints (compound, tyre age at the stint start, lap range), race control for
the clean-lap filter, weather (the track-temperature range is shown); an optional fuel correction $f$ in s/lap (user
input, default 0).

**Formulation and steps.**

1. The stint's clean laps (section 10), without outliers: $|t-\tilde t| / (1.4826\cdot\mathrm{MAD}) > 3$.
2. Tyre age $a = a_0 + (\text{lap} - \text{lap}_\text{start})$, with $a_0$ the age at the stint start.
3. Fuel-corrected time $t' = t + f\,(\text{lap} - \text{lap}_\text{start})$, adding back the gain from burnt fuel.
4. Stint slope: ordinary least squares $t' = \beta_0 + \beta_1 a$, from 4 laps, with the slope's standard error and $R^2$.
5. Model choice, from 5 laps: the linear fit; from 10 laps also a continuous piecewise-linear fit
   $t' = \alpha + s_1 a + (s_2 - s_1)\max(0, a - b)$ (break $b$ at an age with at least 4 laps on each side) and an
   exponential fit $t' = \alpha + c\,(e^{r a} - 1)$ ($r$ searched from 0.005 to 0.5 per lap in steps of 0.005). Each is
   scored by $\mathrm{AICc} = n\ln(\mathrm{RSS}/n) + 2k + \frac{2k(k+1)}{n-k-1}$, with $k$ = fitted coefficients + 1; the
   linear fit is kept unless another lowers AICc by at least 2.
6. Rate at age $a$: $\beta_1$ (linear), $s_1$ or $s_2$ (piecewise), $c\,r\,e^{r a}$ (exponential).
7. Prediction: at most 3 laps beyond the last fitted lap (ESTIMATED); further ahead NOT SUPPORTED; without a fit
   INSUFFICIENT DATA.

**Assumptions.** Laps of a stint differ mainly through tyre age once fuel is corrected; clean laps are free of
traffic and neutralisations.

**Output.** Slope (s/lap) with standard error, the selected model with the reason, and predictions up to 3 laps ahead.
The fitted trend is STATISTICAL; predictions are ESTIMATED.

**Validation.** VALIDATED WITH LIMITATIONS. Predicting the whole rest of a stint from its first laps FAILED in 0.7 (the
selected model did not beat constant pace in more than half of the stints). The 0.8 horizon study, with its rule fixed
before the run, PASSED for 1–3 laps ahead: better than constant pace in more than half of the stints, but not beyond.
Held-out laps were never used for fitting. Measured figures are withheld from this copy (derived from OpenF1 data).

**Limitations.** Without a fuel correction the slope mixes tyre wear, fuel burn (laps get faster as fuel burns, so
$\beta_1$ understates wear) and track evolution: it is **not a tyre-wear measurement**. Traffic and driver management
are not modelled; no tyre temperature or pressure data exists in the public sources.

**Example.** Ages 1–6 with laps 92.00, 92.08, 92.15, 92.25, 92.31, 92.40 s: $\beta_1 = 0.0797$ s/lap (standard error
0.0020, $R^2$ = 0.997). With $f = 0.04$ s/lap the corrected slope is 0.1197 s/lap. Six laps are fewer than 10, so only
the linear model is fitted.

## 3. F1 race strategy

`f1-strategy` 2.1.0 · `src/lib/strategy.ts` (`simulateF1`, `stopTemplates`, `f1Sensitivity`)

**Purpose and question.** With the parameters the user gives, how do the total race times of stint plans compare, and
does the ranking survive changes to the uncertain inputs?

**Inputs and sources.** User inputs: race laps, base pace $b$, pit-lane loss, stationary time, fuel gain $f$ (s/lap),
per compound an offset $o_c$ and degradation $g_c$ with an optional cliff, stint plans, and optionally Safety Car or
VSC periods (lap time and stop loss), traffic after stops and a weather lap-time change. Parameters can be filled from
an OpenF1 race in the browser, which is a use of the data, not a validation.

**Formulation and steps.** For lap $\ell$ with tyre age $a$ (0 on a stint's first lap):

$$t_\ell = b + o_c + g_c\,a - f\,(\ell-1) + \underbrace{g'_c\,(a - A_c)}_{\text{cliff, if } a > A_c} + \text{traffic} + \text{weather}$$

1. Traffic adds its loss to the first $n$ laps of every stint after the first; weather adds $\delta$ to the laps in its
   range.
2. A lap inside a user-placed SC or VSC period takes $\max(t_\ell, t_\text{SC})$ or $\max(t_\ell, t_\text{VSC})$.
3. The first lap of every stint after the first carries the stop: pit-lane loss + stationary time, or the user's SC/VSC
   stop loss when that lap is neutralised.
4. Total $T = \sum_\ell (t_\ell + \text{stop}_\ell)$.
5. Checks: stints must add up to the race distance, each stint needs a lap, a dry race uses at least two different dry
   compounds, every compound needs a model, SC/VSC periods need their lap time and stop loss. A plan with an issue gets
   no total.
6. Templates with 1, 2 and 3 stops and evenly split stints are offered as starting points; none is assumed optimal.
7. Sensitivity, one input at a time: pit-lane loss ±2 s, degradation ±25 %, traffic ±0.5 s/lap (or +0.5 s/lap for 3
   laps after each stop when none was entered), weather ±1 s/lap and SC timing ±5 laps when entered, and optionally the
   25th/75th percentiles of observed stint slopes per compound. Each row gives every plan's total and whether the
   fastest plan changes.

**Assumptions.** Deterministic laps; the user's parameters describe the race; no overtaking or position model.

**Output.** SIMULATED lap times and totals, never race results.

**Validation.** NOT VALIDATED: no out-of-sample backtest (parameters from one race, actual times from another) has been
recorded. Stint degradation slopes did not predict held-out laps better than constant pace in the 0.7 tyre validation,
which weakens parameters derived from them.

**Limitations.** Degradation over whole stints goes beyond the 3 laps the tyre fit supports; traffic and weather are
user assumptions; no tyre temperature, wear physics or competitor interaction.

**Example.** A 10-lap race, $b$ = 90.000 s, $f$ = 0.05 s/lap, MEDIUM ($o$ = 0, $g$ = 0.08 s/lap) for 5 laps then HARD
($o$ = 0.30 s, $g$ = 0.04 s/lap) for 5 laps, pit-lane loss 20.0 s + stationary time 2.5 s. Laps: 90.000, 90.030, 90.060,
90.090, 90.120, then 112.550 (90.050 + 22.5 s stop), 90.040, 90.030, 90.020, 90.010; **total 922.950 s**, one stop. A
MEDIUM cliff of 0.2 s/lap after age 3 makes lap 5 90.320 s. Against a two-stop plan (MEDIUM 3, HARD 4, MEDIUM 3; total
944.670 s), pit-lane loss ±2 s gives 920.950 / 940.670 and 924.950 / 948.670 s, degradation ±25 % gives
922.650 / 944.490 and 923.250 / 944.850 s: the one-stop plan stays fastest in every row.

## 4. WEC strategy and sensitivity

`wec-strategy` 2.0.0 · `src/lib/strategy.ts` (`simulateWec`, `timeAtLap`, `wecSensitivity`)

**Purpose and question.** In a race of fixed duration, how many laps does a plan of stints, driver rotation and tyre
changes complete, how is driving time shared, and how robust is the ranking of plans?

**Inputs and sources.** User inputs: duration (the selected event's duration from the WEC snapshot when nothing is
typed), maximum stint laps, stop, fuel-service, driver-change and tyre-change times, driver lap times, optional
minimum and maximum drive times, traffic loss per green lap, SC/FCY periods with their lap times and stop saving. The
class (Hypercar or LMGT3) is a label; no class rules are built in.

**Formulation and steps.**

1. Stint length $L = \min(\text{stint laps}, \text{maximum stint laps})$; drivers follow the rotation list.
2. Before every stint after the first:
   $\text{stop} = t_\text{pit} + t_\text{fuel/lap}\cdot L + t_\text{driver}\,[\text{driver changes}] + t_\text{tyres}\,[\text{every }k\text{-th stint}]$,
   reduced by the stop saving (not below 0) when the stop starts inside an SC/FCY period.
3. Each lap takes the driver's lap time plus the traffic loss on green laps; a lap starting inside an SC/FCY period
   takes $\max(\text{green}, t_\text{SC/FCY})$.
4. The race ends with the lap in progress when the duration expires.
5. Drive times outside the minimum or maximum are reported.
6. Plans are ranked by laps completed, then by the time at which they reach the common lap count.
7. Sensitivity, one input at a time: stop time ±10 s, all driver lap times ±0.5 s, traffic loss ±0.5 s/lap and, when
   placed, SC/FCY timing ±0.5 h. Each row gives the laps completed, the time at the common lap count, the fastest plan
   and whether it changes.

**Assumptions.** Constant lap times per driver; constant traffic loss per green lap; stops at stint ends only.

**Output.** SIMULATED laps, stops, stints, driving time per driver and tyre sets.

**Validation.** DATA NOT AVAILABLE: checking laps completed and stop timing needs genuine whole-race WEC lap timing.
The official timing site requires a login and no genuine export has been available.

**Limitations.** No Balance of Performance, energy or fuel-limit rules, no class-specific regulations beyond the
inputs, no tyre wear; deterministic.

**Example.** A 1-hour race with two drivers (100.0 and 101.0 s laps), stop 60 s, driver change 10 s, tyre change 20 s.
Plan A, 12-lap stints with tyres every stint: 35 laps, 2 stops (180 s stationary), 3 tyre sets, driving 2,300 s and
1,212 s. Plan B, 18-lap stints with tyres every second stint: **36 laps**, 1 stop (70 s), 1 tyre set, driving 1,800 s
and 1,818 s. At the common 35 laps A takes 3,692 s and B 3,587 s. With stop time +10 s the plans complete 34 and 36
laps, with lap times +0.5 s 34 and 35 laps: B stays ahead in every row.

## 5. Telemetry distance and time delta

`telemetry-alignment` 1.0.0 · `src/lib/telemetry.ts` (`lapTrace`, `resample`, `compareLaps`)

**Purpose and question.** Where on the lap does one car gain or lose time against another?

**Inputs and sources.** OpenF1 car data of each lap (about 3–4 samples per second: speed, throttle, brake, rpm, gear,
DRS) and the lap's start time and duration from OpenF1 laps.

**Formulation and steps.**

1. The samples inside the timed lap that carry a speed (at least 10), extended to the timed start and end with the
   nearest values, so the trace spans the official lap time.
2. Distance by trapezoidal integration of speed: $d_i = d_{i-1} + \tfrac{1}{2}\,(v_{i-1}+v_i)/3.6\cdot\Delta t_i$ (m).
3. The comparison lap is scaled to the reference lap's length: $d' = d\cdot L_\text{ref}/L_\text{cmp}$.
4. Both laps are resampled on a 5 m grid from 0 to $L_\text{ref}$: linear interpolation for time and continuous
   channels, the previous sample for gear and DRS.
5. $\Delta(d) = t_\text{cmp}(d) - t_\text{ref}(d)$; positive means the comparison lap is behind.

**Assumptions.** Both cars drive the same line, so scaling to one length aligns positions on the track.

**Output.** DERIVED distance, channels over distance and the time delta; the chart says that small differences between cars are not resolved.

**Validation.** VALIDATION FAILED twice against the official sector times: 0.7 on raw integrated distance (São Paulo
2026); 0.8 on the scaled alignment the chart uses (Austin and Mexico City 2026), where two of four sessions stayed
within 0.10 s and laps with car-data gaps were distorted. **Between laps of different cars, small differences are not
resolved, and the chart says so.** Measured figures are withheld from this copy (derived from OpenF1 data).

**Limitations.** No GPS distance; coarse sampling; gaps in car data distort a lap when it is scaled; the integration
drifts with speed errors.

**Example.** A reference lap at a constant 180 km/h for 20 s is 1,000.0 m long; a comparison lap at 175 km/h for 21 s
is 1,020.8 m and is scaled to 1,000 m. On the 5 m grid (201 points) the delta is +0.500 s at 500 m and +1.000 s at the
line. One integration step: two samples 0.27 s apart at 252 and 270 km/h (70 and 75 m/s) add
$\tfrac{1}{2}(70+75)\cdot 0.27 = 19.6$ m.

## 6. Braking point

Part of `corner-analysis` 1.1.0 · `src/analysis/corners.ts` (`cornerMetrics`, `CORNER_DEFAULTS`, `EST_BRAKE_DECEL`),
`src/analysis/telemetryQuality.ts` (`brakeValidated`)

**Purpose and question.** Where does braking start before a corner, and how does it differ between laps?

**Inputs and sources.** Car data (speed and brake) of the lap on the reference lap's distance axis; corner sections
from MultiViewer corner positions or ranges entered by hand. The apex is the lowest speed in the section.

**Formulation and steps** (default thresholds, all configurable and saved with reports):

1. Apex searched from 150 m before to 100 m after the mapped corner position; section from 150 m before to 150 m after
   the apex.
2. **MEASURED BRAKE INPUT** when the brake channel validates as on/off (at least 99 % of its values are 0 or 100): the
   last run of brake-on samples that starts before the apex and reaches into the 350 m before it. Braking starts at the
   run's first sample.
3. **ESTIMATED BRAKING** otherwise: deceleration per interval $a_i = (v_{i-1}-v_i)/3.6/(t_i-t_{i-1})$; the last run of
   at least two consecutive intervals with $a_i \ge 8$ m/s² before the apex that reaches into the 350 m before it.
   Braking starts at the sample before the run's first interval.
4. Neither: no braking point (UNAVAILABLE).
5. Reported: start and end, duration, speeds, distance before the apex, sample spacing, and the mean deceleration when
   braking lasts at least 0.3 s.

**Assumptions.** Hard deceleration means braking (lifting and coasting also slow the car, which is why the estimate
failed).

**Output.** Braking start labelled MEASURED BRAKE INPUT or ESTIMATED BRAKING, never presented the other way round.

**Validation.** VALIDATION FAILED for the estimate against the measured brake channel of the same laps: 0.7 São Paulo
and 0.8 Austin and Mexico City, each with fewer starts within two sample spacings than the rule's 80 %; a
threshold chosen on the São Paulo laps failed too. The measured channel validates on most OpenF1 laps, so the estimate
is used rarely and, where it is, says that it failed validation. Measured figures are withheld from this copy (derived from OpenF1 data).

**Limitations.** The public brake channel is on/off only (no pressure); at about 3–4 samples per second one sample
spacing is tens of metres at speed.

**Example.** 300 → 275 km/h in 0.25 s: $\Delta v$ = 6.94 m/s, $a$ = 27.8 m/s² ≥ 8, so the interval counts towards an
estimated braking run (two consecutive intervals are needed).

## 7. F1 pit stops

`pit-stops-f1` 1.0.0 · `src/analysis/pitStops.ts` (`pitAnalysis`)

**Purpose and question.** How long are each team's stops in the pit lane and at the box, and how consistent are they?

**Inputs and sources.** OpenF1 pit records of a race (lap, pit-lane duration, stationary duration where published)
and the session's drivers and teams. F1 rules only: no refuelling, no driver changes.

**Formulation and steps.**

1. Stops are numbered per driver in time order.
2. Pit-lane time = the published pit-lane duration; stationary time = the published stop duration, used exactly as
   published. Where no stationary time is published it is DATA NOT AVAILABLE, never estimated.
3. A pit-lane time outside 8–60 s or a stationary time outside 1–30 s (red flag, penalty, drive-through, repair) is
   flagged, shown, and left out of the statistics.
4. Per team, over unflagged stops: median pit-lane time and median stationary time; the sample SD from 3 stops.
5. Coverage: stops, stops with each time, flagged stops.

**Assumptions.** The plausibility ranges separate ordinary stops from exceptional ones.

**Output.** MEASURED times per stop; STATISTICAL team medians and SDs.

**Validation.** VALIDATED WITH LIMITATIONS: OpenF1 pit-lane times agree with Jolpica's within 0.1 s for every matched stop
of four 2026 races (rule: at least 95 % within 0.1 s). That is agreement between two publications, possibly of the
same upstream timing, not an independent measurement; stationary time has no independent reference.

**Limitations.** Stationary time is often unpublished; the ranges are heuristics.

**Example.** One team's five stops with pit-lane times 21.8, 22.6, 22.1, 65.2, 22.4 s and stationary times 2.4, 2.9,
2.2, 30.8, 2.5 s. The 65.2 s stop is flagged and left out; from the other four, median pit-lane time **22.25 s** (SD
0.35 s) and median stationary time **2.45 s** (SD 0.29 s).

## 8. WEC stints and driving time

`wec-stints` 1.0.0 · `src/data/wec/timing.ts` (`stints`, `pitStops`, `driverTotals`)

**Purpose and question.** How did a car's race divide into stints, stops and driver turns?

**Inputs and sources.** The processed laps of an imported timing file (car, driver, lap, lap time, elapsed time,
pit-in flag, pit time, flag at the finish line). On the owner's computer it can also be an OpenWEC
session ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)); the validation below used OpenWEC data.

**Formulation and steps.**

1. A car's laps in order; a stint ends at a lap that crosses the line in the pit lane, or before a lap with another
   driver.
2. A stint's clean laps: timed, not its first lap (the out-lap), not a final pit-in lap (the in-lap), not behind a
   caution flag (any flag other than GF or GREEN).
3. Stint duration = elapsed time at its last lap − (elapsed time − lap time of its first lap).
4. Stops: laps that cross the line in the pit lane; the pit-lane time from the file (the next lap's, or the in-lap's);
   a driver change when the next lap has another driver.
5. Driving time per driver = the sum of that driver's lap times; stints per driver are counted.

**Assumptions.** The file's pit-in, driver and flag columns are correct.

**Output.** MEASURED lap and pit-lane times as recorded in the file; DERIVED stints and driving times.

**Validation.** VALIDATED WITH LIMITATIONS: on OpenWEC API data for the eight WEC 2025 races, all 4,330 of OpenWEC's
stints match an APEX stint exactly (rule ≥ 95 %). Both segment the same laps, so this is consistency between two
methods, not an independent truth; no genuine timing export has been tested. Synthetic timing files with known stints,
stops and driver changes test the implementation. Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel
Systems public timing exports.

**Limitations.** Tyre compounds and changes, stationary and refuelling times are not in timing data.

**Example.** Synthetic car #7: laps 1–5 by driver A (lap 5 enters the pits), laps 6–11 by driver B with a Full Course
Yellow at the line on laps 8–9. Stint 1 = laps 1–5 with clean laps 2–4; stint 2 = laps 6–11 with clean laps 7, 10 and
11; durations 534.1 s and 714.1 s.

## 9. WEC stop loss, stint spread and caution impact

`wec-race-analysis` 1.0.0 · `src/data/wec/timing.ts` (`pitLosses`, `stintDistribution`, `cautionImpact`)

**Purpose and question.** How much time did each stop cost, how spread is the pace within a stint, and how did caution
periods change lap times and stop costs?

**Inputs and sources.** As for stints (section 8); caution comes from the flag at the finish line.

**Formulation and steps.**

1. **Time lost per stop** (ESTIMATED, no pit-lane timing used):
   $$L = t_\text{in} + t_\text{out} - 2\,t_\text{ref},\qquad t_\text{ref} = \text{median clean lap of the car}$$
   It holds pit-lane transit, stationary time and any driver change together. A stop is under caution when its in-lap
   or out-lap carries a caution flag.
2. **Stint spread** (STATISTICAL): 10th, 50th and 90th percentile (linear interpolation between ordered values) and the
   interquartile range of the stint's clean laps.
3. **Caution impact** (STATISTICAL), per car: timed laps without pit-in laps and the laps after them, split into green
   and caution laps (count and median); stops made under caution; median stop loss of green and of caution stops.

**Assumptions.** A car's median clean lap represents a lap without a stop.

**Output.** Stop losses labelled ESTIMATED; spreads and caution comparisons labelled STATISTICAL.

**Validation.** NOT VALIDATED: tested on synthetic laps with known answers; no independent pit-lane timing or Race
Control caution records are available to APEX.

**Limitations.** Safety Car and Full Course Yellow are not distinguished (only finish-line flags exist); a caution that
starts mid-lap shows at the next crossing; the stop loss mixes refuelling, tyres and the driver change.

**Example.** The synthetic car of section 8: $t_\text{ref}$ = median(100.2, 100.4, 100.1, 100.6, 100.3, 100.5) =
100.35 s; the stop on lap 5 costs $L = 128.4 + 151.2 - 2 \times 100.35 = 78.9$ s (with a driver change, under green).
Stint 1's clean laps (100.1, 100.2, 100.4 s) give P10 100.12 s, median 100.20 s, P90 100.36 s, IQR 0.15 s. Caution
impact: 7 green laps (median 100.40 s) and 2 caution laps (median 130.75 s); one stop, none under caution.

## 10. Other models

Documented briefly; full status and evidence in the generated report.

### Lap statistics (`lap-statistics` 1.0.0, VERIFIED)

**Question.** How fast and how consistent is a driver over clean laps?

For clean lap times $t_1 \dots t_n$ (s):

$$\bar t = \frac{1}{n}\sum t_i,\qquad s = \sqrt{\frac{1}{n-1}\sum (t_i-\bar t)^2},\qquad \mathrm{MAD} = \operatorname{median}_i\,|t_i - \tilde t|$$

with $\tilde t$ the median. Trend = least-squares slope of $t_i$ against lap number (s/lap). A lap is an outlier when
$|t_i-\tilde t| / (1.4826\cdot\mathrm{MAD}) > k$ (default $k = 3$; 1.4826 makes the MAD comparable to an SD for
normal data).

**Example.** Laps 91.20, 91.45, 91.30, 91.80, 91.35 s: mean 91.42 s, median 91.35 s, SD 0.231 s, MAD 0.10 s, trend
+0.065 s/lap. The 91.80 s lap scores $0.45 / 0.148 = 3.04 > 3$, so it is an outlier.

**Validation.** VERIFIED: the computation equals an independent implementation on real lap data (rule 1e-9). That says the
numbers are computed correctly, not that a low SD means a better driver: traffic, fuel and tyres all affect it.

### Clean laps, F1 (`clean-laps-f1` 1.0.0, NOT VALIDATED)

**Question.** Which laps represent green-flag pace?

Excluded, each switchable: untimed laps, lap 1, out-laps, in-laps, laps under Safety Car, VSC or red flag (from
OpenF1 race control). Every excluded lap is listed with its reason. **Assumption:** race-control messages cover every
neutralisation. Not validated: no independent list of "representative" laps exists.
### Source comparison (`source-comparison` 1.0.0, VALIDATED WITH LIMITATIONS)

**Question.** Where do two providers disagree about the same session?

Records are aligned by a reliable key (car number, lap number). For a numeric field with tolerance $\tau$:

$$\text{status} = \begin{cases}\text{MISSING} & \text{one side lacks the record or the value}\\ \text{MATCH} & |b-a| \le \tau\\ \text{DIFFERENCE} & \text{otherwise}\end{cases}$$

A percentage is given only for ratio-scale values with a non-zero base (never for positions). Neither source is
assumed correct.

**Example.** OpenF1 92.345 s, Jolpica 92.345 s, $\tau = 0.0005$ s: MATCH. OpenF1 95.120 s, Jolpica 94.700 s:
DIFFERENCE of −0.420 s.

**Validation.** On real lap rows of four 2026 races the comparison matched an independent implementation on every row
(rule 100 %). The data check found that the providers agree on every lap after lap 1, while lap 1 differs on every car
(OpenF1 longer); neither provider documents how it times lap 1.

### Race event frequency (`race-event-frequency` 1.0.0, NOT VALIDATED)

Counts of races with at least one Safety Car (or rain). The share is shown from 5 races, a Wilson 95 % interval from 10:

$$\frac{\hat p + \frac{z^2}{2n} \pm z\sqrt{\frac{\hat p(1-\hat p)}{n}+\frac{z^2}{4n^2}}}{1+\frac{z^2}{n}},\quad z = 1.96$$

**Example.** 6 of 10 races: 31 % to 83 %. A frequency in the sample, not the probability of the next race.

### Telemetry data quality (`telemetry-quality` 1.0.0, NOT VALIDATED)

Before any metric: sample count, median interval and frequency, gaps, duplicate timestamps, irregular intervals
(coefficient of variation > 0.5), invalid values (speed 0–400 km/h, throttle 0–100 %, gear 0–8, rpm 0–20 000),
non-binary brake, implausible top speed, session or driver mismatch, lap-edge coverage (> 2 s). PASS, WARN or FAIL per
check; metrics are refused on FAIL.

## Code

| Model | Code |
| --- | --- |
| Lap statistics, clean laps | `src/analysis/laps.ts`, `src/lib/stats.ts` |
| Tyre degradation | `src/analysis/tyres.ts`, `src/analysis/tyreModels.ts` |
| Telemetry alignment | `src/lib/telemetry.ts` |
| Corner analysis, driver style | `src/analysis/corners.ts`, `src/analysis/driverStyle.ts` |
| Pit stops | `src/analysis/pitStops.ts` |
| Source and provider comparison | `src/analysis/compare.ts`, `src/analysis/providerCompare.ts` |
| WEC stints and race analysis | `src/data/wec/timing.ts` |
| Strategy | `src/lib/strategy.ts` |
| Performance index | `src/analysis/perfIndex.ts` |
| Event frequency | `src/analysis/eventFrequency.ts` |
| Telemetry quality | `src/analysis/telemetryQuality.ts` |
| Registry of models, statuses and evidence | `src/analysis/models.ts` |
