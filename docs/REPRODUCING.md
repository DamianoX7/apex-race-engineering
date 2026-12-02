# Reproducing APEX

Install it, run the two demonstrations below and compare with the expected output, then reproduce a validation record.
No account, key or subscription is needed. Both demonstrations are checked automatically
([section 4](#4-automated-checks-of-these-demonstrations)).

## 1. Install and run

Requirements: Node.js 26 and npm (macOS, Linux or Windows).

```bash
git clone <repository> apex-engineering
cd apex-engineering
npm install
npm run dev            # http://localhost:5173
```

`npm run build` writes a static site to `dist/`; `npm run preview` serves it. F1 data is fetched by your browser from
public APIs at run time, so the F1 demonstration needs an internet connection. The WEC demonstration runs offline.

## 2. F1 demonstration (real data)

**Dataset and provenance.** Real F1 timing and telemetry from [OpenF1](https://openf1.org), for private, non-commercial
learning ([Using F1 data](../README.md#using-f1-data)), fetched by your browser without a key:
the **2026 Mexico City Grand Prix race** (OpenF1 session 11404) and **2026 São
Paulo Grand Prix qualifying** (session 11408). Nothing is downloaded in advance, and **this public copy prints no
OpenF1 values**: OpenF1's licence for redistributing its data is not confirmed ([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md)).
The steps below say what each page shows; the values are the ones your browser receives. The expected values are kept
in the development repository and checked there by `e2e/live.spec.ts`. The Mexico City race was red-flagged: one of
its laps includes the suspension, and the clean-lap filter leaves it out.

### 2.1 Session selection, lap analysis and driver comparison

Open **Lap Time Analysis**, choose FORMULA 1, season 2026, session *Mexico City Grand Prix · Race*, driver RUS and
compare with NOR, or open `http://localhost:5173/#/tools/laps?c=f1&season=2026&s=11404&d=63&d2=1`. Expected, for
each driver (clean laps: lap 1, pit in- and out-laps, Safety Car and VSC laps and outliers left out): best lap, median
clean lap, mean, SD and MAD, trend in s/lap, clean laps of timed laps with the outlier count, and the personal-best
sectors with the ideal lap; above them the session best with driver and lap.

Lap times and sectors are MEASURED; medians, SDs and trends STATISTICAL; the ideal lap DERIVED. The trend includes
fuel burn and track evolution.

### 2.2 Telemetry

Open `http://localhost:5173/#/tools/telemetry?c=f1&season=2026&s=11408&d=63&l=18&d2=1&l2=23`: George Russell's fastest
lap (lap 18) against Lando Norris's fastest lap (lap 23) in São Paulo qualifying. Expected: both lap times with their
sectors (MEASURED), the time delta along the lap and at the finish line (DERIVED), the distance axis resampled every
5 m (DERIVED from integrated speed) and each lap's top speed (MEASURED).

Between laps of different cars, small differences along the lap are not resolved: the alignment failed validation, and
the chart marks the measured limit ([VALIDATION-AND-FAILURES.md](VALIDATION-AND-FAILURES.md)). **Data table** under
each chart shows the same values without hovering.

### 2.3 Tyres

Open `http://localhost:5173/#/tools/tyres?c=f1&season=2026&s=11404&d=63` (fuel correction 0). Expected: one row per
RUS stint with its compound, its clean-lap count, the linear slope with its standard error, the model chosen by AICc
(piecewise, linear or exponential; linear when a stint has fewer than 10 clean laps; INSUFFICIENT DATA when it has too
few) and the next 3 laps as ESTIMATED values.

Uncorrected slopes mix tyre wear, fuel burn and track evolution; predictions stop at 3 laps, the range the validation
supports ([ALGORITHMS.md](ALGORITHMS.md#2-tyre-degradation)).

### 2.4 Strategy (SIMULATED, illustrative inputs)

Open **Advanced Strategy** (`http://localhost:5173/#/tools/strategy?c=f1`), keep 57 race laps and the two default
scenarios, and enter these **illustrative** values (assumptions for the demonstration, not derived from data): base
pace 81, pit loss 22, fuel gain 0.05, stationary time 2.4; SOFT offset 0 and degradation 0.06, MEDIUM 0.3 and 0.04,
HARD 0.6 and 0.025. Expected:

| Scenario | Stints | Total | Stop losses |
| --- | --- | --- | --- |
| A · one stop | MEDIUM 1–26 → HARD 27–57 | 1:16:52.625 | 24.4 s |
| B · two stops | SOFT 1–17 → MEDIUM 18–37 → HARD 38–57 | 1:17:04.510 (+11.885 s) | 48.8 s |

Sensitivity (seconds against each scenario's own total): pit-lane loss ±2 s gives ±2.000 (A) and ±4.000 (B);
degradation ±25 % gives ±6.156 and ±5.127; +0.5 s/lap of traffic for 3 laps after each stop gives +1.500 and +3.000.
The one-stop plan stays fastest in every row. These totals are simulations from the inputs, never race results; the
model is NOT VALIDATED. *Pick a race* can instead derive the parameters from an OpenF1 race (a use of the data, not a
validation).

### 2.5 Report

On the Lap Time Analysis page of step 2.1 choose **Create report**. Expected: a *Driver comparison · RUS vs NOR* report,
status REPRODUCIBLE, with

- data provenance UNVERIFIED (public source data used as received, after format and range checks), source *OpenF1 laps
  + race_control + drivers*;
- dataset fingerprint (SHA-256) beginning `c8c2a423fdb3`; a different fingerprint means OpenF1's data changed;
- models used: F1 clean-lap filter 1.0.0 (NOT VALIDATED) and Lap statistics 1.0.0 (VERIFIED);
- findings: the values of step 2.1 and the median pace difference NOR − RUS.

*Reproduce report* recomputes from the stored copy; *Export PDF*, *CSV* and *JSON* export it.

**Limitations of this demonstration.** During a live F1 session (from 30 minutes before to 30 minutes after one) OpenF1
refuses every request and the pages say so; try again later. Public telemetry is coarse (about 3–4 samples per second,
brake on/off). The strategy uses illustrative inputs.

## 3. WEC demonstration (synthetic data)

**Dataset and provenance.** No genuine WEC timing file can be redistributed, so this demonstration uses
`e2e/fixtures/synthetic-timing.csv`, a **synthetic** file made for the tests in the layout of Al Kamel "Analysis"
exports: 304 laps of 3 invented cars (HYPERCAR and LMGT3), invented drivers and times, MIT-licensed with the code. It
demonstrates the workflow, not facts about a real race.

### 3.1 Import

Open **WEC Timing** (`http://localhost:5173/#/wec/timing`), choose `e2e/fixtures/synthetic-timing.csv` under *Import
official timing*, check the detected columns, then **Import and validate**. Expected: `synthetic-timing.csv: VALID. 0
error(s), 0 warning(s)`, fingerprint `e3f535b5d0b0`, 304 rows, labelled VALIDATED USER DATA (never official). Car #901
(TEST TEAM A, HYPERCAR) is selected.

### 3.2 Stints and drivers

| Driver | Laps | Driving time | Share | Stints | Best | Median clean | SD clean |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A. ALPHA | 56 | 1:36:29.551 | 53.5 % | 2 | 1:39.664 | 1:40.350 | 0.285 s |
| B. BRAVO | 49 | 1:23:58.472 | 46.5 % | 2 | 1:39.379 | 1:40.355 | 0.324 s |

Four stints: laps 1–28 and 29–56 (A. ALPHA), 57–84 and 85–105 (B. BRAVO); the first ends at 46:57.211. Tyre compounds
and changes are not in timing data and are shown as such.

### 3.3 Lap-time distribution

*Lap-time spread by stint* (clean laps, STATISTICAL): stint 1 (26 clean laps) P10 1:39.828, median 1:40.357, P90
1:40.605, IQR 0.2 s; stint 2 (22) 1:40.111 / 1:40.314 / 1:40.671, IQR 0.4 s; stint 3 (26) 1:39.845 / 1:40.383 / 1:40.693,
IQR 0.3 s; stint 4 (20) 1:39.890 / 1:40.243 / 1:40.548, IQR 0.4 s. The *Lap time by lap* chart has a data table with
one row per plotted lap; *Driver consistency* gives A. ALPHA 48 clean laps (SD 0.285 s, MAD 0.168 s) and B. BRAVO 45
plus one outlier (SD 0.296 s, MAD 0.160 s).

### 3.4 Pit stops

| In-lap | Pit-lane time (MEASURED) | Driver change | In-lap + out-lap | Time lost (ESTIMATED) |
| --- | --- | --- | --- | --- |
| 28 | 1:03.823 | no | 1:40.907 + 2:42.385 | 62.6 s |
| 56 | 1:00.270 | A. ALPHA → B. BRAVO | 1:40.450 + 2:41.747 | 61.5 s |
| 84 | 1:04.263 | no | 1:40.612 + 2:42.298 | 62.2 s |

Time lost = in-lap + out-lap − 2 × the car's median clean green-flag lap (1:40.350). Stationary, refuelling and
tyre-service times are not in timing files.

### 3.5 Caution analysis

95 green-flag laps (median 1:40.351) and 4 laps behind a caution flag at the line (median 2:05.609); 0 of 3 stops under
caution; median estimated loss of green stops 62.2 s. Safety Car and Full Course Yellow are not separated: the file
records only the flag at the finish line.

### 3.6 Report

Choose **Create report**. Expected: *Stint analysis · #901 TEST TEAM A*, status REPRODUCIBLE, provenance VALIDATED
USER DATA (`synthetic-timing.csv · e3f535b5d0b0`, imported file, VALID), models WEC timing parser and validation 1.1.0
(DATA NOT AVAILABLE) and WEC stint segmentation 1.0.0 (VALIDATED WITH LIMITATIONS, on OpenWEC API data).

![The WEC demonstration after importing the synthetic file](images/wec-timing.png)

**Limitations of this demonstration.** The data is invented; no WEC model is validated on a genuine timing file,
because none is available (stint segmentation is checked only against OpenWEC's own segmentation); real files may use layouts the parser refuses.

## 4. Automated checks of these demonstrations

| Check | Runs | Data |
| --- | --- | --- |
| `e2e/demo.spec.ts`: the WEC demonstration (sections 3.1–3.6) and the strategy of section 2.4 | `npm run e2e` and CI, Chromium, Firefox and WebKit | Synthetic file and illustrative inputs, public APIs blocked |
| `e2e/live.spec.ts`: the F1 demonstration (sections 2.1, 2.3 and 2.5) | `npm run e2e:live`, one worker, tests 60 s apart | Real OpenF1 data at the time of the run; the expected values are checked in the development repository, the public copy checks the workflow and the shape of each value |

A failing check means the application or the provider's data no longer gives the values above, and this document is
updated with the reason.

## 5. Reproduce a validation record

```bash
npm run validation:f1sources
```

This downloads OpenF1 and Jolpica data for the last four finished 2026 races that Jolpica has published (responses are
cached in `scripts/.cache/real`, not committed), runs the pre-declared checks and **appends** two records to
`private/data/real-validation.json` (created if absent). The complete records, with datasets and metrics, are kept in
the development repository; this copy carries only their public index (`src/data/real-validation-public.json`:
question, rule, method and result of `real-20261122103521-f1sources-*`), so your run's metrics cannot be compared here
with the recorded ones. Run `npm run docs:models` afterwards to refresh the index and the report.

The model validation report is regenerated from the code with `npm run docs:models`; `npm test` fails if the committed
report is out of date.

## 6. Run the tests

```bash
npm test                 # unit and integration
npm run e2e              # browser tests, public APIs blocked (installs nothing; run `npx playwright install` once)
```

Details and what each level proves: [TESTING.md](TESTING.md).

## Features that need something extra

| Feature | Needs | Without it |
| --- | --- | --- |
| Provider comparison with FastF1 | An F1TV subscription for FastF1 (`scripts/fastf1/export.py`) | A synthetic export shows the comparison, labelled as synthetic |
| Cloud backup and sync | Running the optional server yourself (`npm run server`) | Local only (the default) |
| OpenWEC | Your own OpenWEC API key and the local dev server ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md#local-use)) | Not in the default build; WEC uses imported files and the Wikipedia classifications |

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| F1 pages say OpenF1 data is unavailable during a live session | OpenF1's free tier refuses all requests during live F1 sessions; wait until 30 minutes after the session |
| "OpenF1 could not be reached" | No connection, a content blocker or a firewall, or the provider is down; the technical details say which check failed |
| The latest race is missing from results or source comparisons | Jolpica publishes after the event; try later |
| Stored reports or datasets disappeared | Clearing the site's data deletes the browser's IndexedDB; restore a backup from *Storage & Backup* |
| `npm run e2e` cannot start Firefox on macOS | A known Playwright issue on the development Mac; Firefox runs in CI |
| Long test runs time out on a laptop | The computer went to sleep; keep it on power with the lid open, or run under `caffeinate -i` (macOS) |
