# APEX ENGINEERING

**Motorsport Data. Engineering Intelligence.**

APEX ENGINEERING is a motorsport engineering analysis platform built around real-world Formula 1 and World Endurance
Championship data. It provides tools for analysing vehicle performance, driver performance, lap times, telemetry,
tyres, race strategy, pit stops, stints and endurance race conditions.

**Website:** <https://damianox7.github.io/apex-race-engineering/> has the WEC tools and a synthetic example, and no F1 data
([docs/PUBLIC-SITE.md](docs/PUBLIC-SITE.md)).

## Project overview

APEX is a non-commercial portfolio project. Its purpose is to show, in code that can be inspected and results that can be reproduced,
how real and imperfect race data is acquired, normalised, analysed with transparent models and checked against
independent references, including the models that failed those checks. It runs entirely in the browser, needs no
account or key, and labels every number with where it comes from and how far it can be trusted.

What is implemented, and what is not:

| Implemented | Not implemented |
| --- | --- |
| F1 analysis on real OpenF1 and Jolpica data (2023 onwards, results back to 1950) | Live timing (OpenF1's free tier is historical only) |
| WEC calendars, entries, classifications and standings from a Wikipedia snapshot | WEC lap data from a real source: no genuine timing file has been available, so WEC lap analyses are shown on a synthetic file |
| WEC stint, driver, pit-stop and caution analysis of timing files the user imports | WEC telemetry (no public source exists) |
| Versioned models with a validation status, reports that reproduce, backups | A production cloud service: the optional server is tested locally and not deployed |
| An OpenWEC integration in the code for the owner's local use, left out of the default build | OpenWEC laps for visitors: its terms keep them for the API key holder's own analysis |

## Key capabilities

| Area | What you can do | Data |
| --- | --- | --- |
| **Telemetry** | Speed, throttle, brake, gear and rpm over distance; two-lap comparison with a time delta and a note on what it cannot resolve | OpenF1 car data |
| **Laps** | Lap-time distribution, consistency, sectors and ideal laps; two-driver comparison | OpenF1 laps |
| **Tyres** | Stint trends against tyre age with model selection (linear, piecewise, exponential) and short-range predictions | OpenF1 laps and stints |
| **Corners and drivers** | Entry, minimum and exit speed, braking and throttle points per corner; neutral driver comparisons | OpenF1, MultiViewer corner positions |
| **Strategy** | F1 and WEC scenario simulators with Safety Car, traffic and weather inputs and one-at-a-time sensitivity | Your inputs (SIMULATED) |
| **Pit stops and stints** | F1 pit-lane and stationary times; WEC stints, driving time, estimated time lost per stop, caution impact | OpenF1; imported timing files |
| **Validation** | Data checks of every import, comparison of two providers, model status and evidence | All of the above |
| **Reports** | Freeze an analysis with its data fingerprint, configuration and model versions; reproduce it later; print to PDF | Stored in your browser |

Every number is labelled **MEASURED**, **DERIVED**, **ESTIMATED**, **STATISTICAL**, **SIMULATED** or **UNAVAILABLE**.
Missing data is shown as missing, never as zero, and estimates are never shown as measurements.

## F1 and WEC analysis environments

The two championships share infrastructure (fetching, storage, charts, reports, statistics) but never each other's
data or rules.

- **Formula 1** (`/f1`): standings, results and session pages from Jolpica and OpenF1, a race replay, and the
  engineering tools (telemetry, laps, track, corners, tyres, driver comparison, strategy, performance index) on any
  OpenF1 session.
- **WEC** (`/wec`, `/wec/timing`): calendars, entries, overall and class classifications and standings from a
  Wikipedia snapshot; lap, stint, driver, pit-stop and caution analysis of an imported timing file (Al Kamel "Analysis"
  layout), classes compared only within themselves. WEC strategy simulates races of fixed duration.

## Screenshots

Captured from the public build of this repository on 2026-12-01 (1440 × 900, dark theme). All data providers were
blocked, so no screenshot shows OpenF1, Jolpica or MultiViewer data.

| Landing page | F1 strategy |
| --- | --- |
| ![Command centre: what APEX is, the F1 card reporting that its source could not be reached, the WEC summary, model validation counts and limitations](docs/images/home.png) | ![F1 strategy simulator: two plans compared, with a sensitivity analysis](docs/images/f1-strategy.png) |
| Command centre. The F1 card shows how APEX reports an unavailable source (blocked for the capture) | Two race plans from **invented** inputs, the ones of the demonstration in [docs/REPRODUCING.md](docs/REPRODUCING.md), labelled SIMULATED |
| **WEC analysis** | **Model validation** |
| ![WEC Timing on the synthetic test file](docs/images/wec-timing.png) | ![Model validation: status of every model and the corner-analysis entry](docs/images/model-validation.png) |
| Drivers, stints and pit stops of the **synthetic** timing file: its cars, drivers and times are invented | Status of all 19 models; the failed corner-analysis entry with its criteria |

<sub>Screenshots of pages with real F1 data are not part of this copy
([DATA_ATTRIBUTION.md](DATA_ATTRIBUTION.md#withheld-from-the-public-copy)).</sub>

## Architecture overview

A single-page application (React, TypeScript, Vite) that runs in the browser: providers are read through a
rate-limited, cancellable fetch layer; imported files are validated and stored twice (original and processed copy);
models are pure, versioned functions registered with their validation status; results go into IndexedDB as datasets,
reports and configurations. An optional Node server can back up and synchronise that data. Diagrams, layers and data
flows: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Analytical models

Nineteen models, each with a version, inputs, assumptions, method, limitations and a validation entry. The ones a
reader is most likely to act on are documented with their formulas, calculation steps and worked examples in
[docs/ALGORITHMS.md](docs/ALGORITHMS.md):

| Model | What it answers |
| --- | --- |
| Engineering performance index 2.0 | Weighted ratios against a baseline driver or car, with compatibility rules |
| Tyre degradation 2.0 | Lap-time trend against tyre age, model selection by AICc, at most 3 laps of prediction |
| F1 race strategy 2.1 | Simulated race totals of stint plans, with a tyre cliff, SC/VSC, traffic and weather |
| WEC strategy 2.0 | Laps completed in a fixed-duration race, driver rotation, tyre changes, sensitivity |
| Telemetry alignment | Distance from integrated speed and the time delta between two laps |
| Braking point | Measured from the brake channel, or estimated from deceleration when the channel is unusable |
| F1 pit stops | Team pit-lane and stationary times with plausibility ranges |
| WEC stints, stop loss and caution impact | Stints, driving time, time lost per stop and the effect of cautions |

## Data sources and provenance

| Source | Used for | Terms |
| --- | --- | --- |
| [OpenF1](https://openf1.org) | F1 timing, telemetry, positions, stints, pit stops, race control, weather (2023+) | Non-commercial; CC BY-NC-SA 4.0 stated for the site, not explicitly for the data |
| [Jolpica F1](https://github.com/jolpica/jolpica-f1) | F1 results, standings, laps (1996+), pit stops (2012+) | Data CC BY-NC-SA 4.0, non-commercial |
| [MultiViewer](https://multiviewer.app) | F1 corner positions, pit-loss estimates | No API terms published; read at run time only |
| [Wikipedia](https://en.wikipedia.org) | WEC calendars, entries, classifications, standings (2024+) | CC BY-SA 4.0; snapshot with article revisions |
| Timing files you import | WEC laps, sectors, pit crossings, drivers | Your own download; never fetched by APEX |
| [OpenWEC](https://openwec.com) | Not in the default build | Written terms (2026-12-01): computed results may be published with attribution, raw responses may not; laps, stints and race control are for the key holder's own analysis |

The sources are not equally authoritative and none is affiliated with APEX. Nothing behind a login, paywall or
subscription is accessed. Coverage, restrictions, attribution and what each source has been tested with:
[docs/DATA-SOURCES.md](docs/DATA-SOURCES.md); lineage from source to report:
[docs/DATA-PROVENANCE.md](docs/DATA-PROVENANCE.md).

## Using F1 data

This repository contains no F1 data. The app fetches it while you use it, so use it **privately, on your own computer,
for non-commercial learning**:

- **Providers:** OpenF1 is for "educational purposes, personal learning projects, research, and non-commercial fan
  engagement", and its free tier is labelled "Personal use". Jolpica's data is CC BY-NC-SA 4.0, for non-commercial use.
- **Formula 1:** its [guidelines](https://www.formula1.com/en/information/guidelines.4EOKE9RRqevL4niTK9kWyt) claim rights in
  results, timing data, statistics and audio, and say these "cannot be used in apps". They say limited educational use
  may be acceptable if it is private, but not on websites. APEX plays no team radio for this reason.

The [public website](docs/PUBLIC-SITE.md) is a separate build without F1 data. Do not host a site that shows F1 data,
and do not use that data to sell or promote goods or services, without
permission from Formula 1 and the providers. The MIT licence covers APEX's own code, not the data. This summarises
published terms (read on 2026-12-01) and is not legal advice; whether private use needs permission is Formula 1's to
say. Exact quotes and contacts: [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md#formula-1s-guidelines).

## Model validation summary

| Model | Status | Evidence |
| --- | --- | --- |
| Lap statistics | VERIFIED | Equal to an independent implementation on real lap data (rule 1e-9) |
| Source comparison (lap times) | VALIDATED WITH LIMITATIONS | Equal to an independent implementation on every real lap row |
| F1 pit-lane times | VALIDATED WITH LIMITATIONS | Every matched stop within 0.1 s of a second provider |
| Tyre trend, 1–3 laps ahead | VALIDATED WITH LIMITATIONS | Better than constant pace in most stints; nothing offered further ahead |
| Cross-car telemetry alignment | **VALIDATION FAILED** | Small deltas between different cars are not resolved; the chart says so |
| Braking point from speed | **VALIDATION FAILED** | Fewer braking starts within two sample spacings of the measured brake than the rule's 80 % |

The measured figures behind these results come from OpenF1 data and are withheld from this copy
([DATA_ATTRIBUTION.md](DATA_ATTRIBUTION.md#withheld-from-the-public-copy)); the statuses, pass rules and methods are
unchanged.

Of the nineteen models, one is VERIFIED, four are VALIDATED WITH LIMITATIONS, three FAILED, six are NOT VALIDATED
(implementation tests only) and five are DATA NOT AVAILABLE (no usable independent reference). Unit tests are never
counted as validation. Generated from the code: [docs/MODEL-VALIDATION-REPORT.md](docs/MODEL-VALIDATION-REPORT.md);
narrative: [docs/VALIDATION-AND-FAILURES.md](docs/VALIDATION-AND-FAILURES.md).

## Known limitations

- No real WEC lap data: no genuine timing export has been available, and OpenWEC's laps are for its API key holders'
  own analysis.
- OpenF1's free tier is historical only and refuses all requests during live F1 sessions; APEX explains this when it
  happens.
- Public telemetry is coarse (about 3–4 Hz, brake on/off): no brake pressure, tyre temperatures, fuel or GPS distance.
- Two F1 models failed validation and are marked as failed; tyre trends are not tyre wear.
- F1 tools are for private, non-commercial learning. A site that shows F1 data needs permission, so the public website
  has none ([Using F1 data](#using-f1-data)).
- The optional cloud server is not deployed and not externally reviewed. Accessibility checks by a person (VoiceOver,
  iPhone) are outstanding.

All of them: [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md).

## Technology stack

React 19, TypeScript 7, Vite 8, Tailwind CSS 4, Recharts 3 and Lucide icons; IndexedDB for storage; `node:test` and
Playwright 1.65 (Chromium, Firefox, WebKit) for tests; oxlint for linting; an optional server on Node 26 built-ins and
`node:sqlite`; a Python exporter for FastF1 (optional, needs an F1TV subscription for the data).

## Installation and local execution

Requirements: Node.js 26 (the version CI uses) and npm.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck and production build in dist/
npm run preview    # serve the build
```

No account, key or environment variable is needed.

## Reproducible demonstrations

[docs/REPRODUCING.md](docs/REPRODUCING.md) walks through two demonstrations with exact steps and expected output:

- **F1, real data:** session selection, lap analysis and driver comparison (2026 Mexico City GP), telemetry (2026 São
  Paulo GP qualifying), tyre fits, a strategy with illustrative inputs, and a report whose dataset fingerprint shows
  whether the provider's data changed. The data is fetched from OpenF1 when you run it; the expected OpenF1 values are
  not printed in this copy.
- **WEC, synthetic data:** importing the synthetic timing file, stints and drivers, lap-time spread, pit stops, caution
  analysis and a report.

Both are checked automatically: the WEC demonstration and the strategy in the offline browser suite, the F1
demonstration in the live suite.

## Testing

```bash
npm test           # unit and integration: models, documented examples, storage, server, generated documents
npm run e2e        # browser tests in Chromium, Firefox and WebKit with the public APIs blocked
npm run e2e:site   # the public website: no request to any other address (build first: npm run build)
npm run e2e:live   # a few workflows against the real public APIs, paced to their limits
```

CI runs the unit tests, lint, build, the offline browser suite in three browsers, a 120 MB backup test, and the tests
of the OpenWEC-enabled build (synthetic answers only) and of the public website. What each level proves, and what is checked by a person only:
[docs/TESTING.md](docs/TESTING.md).

## Licensing and attribution

| What | Licence |
| --- | --- |
| APEX's own code and documentation | [MIT](LICENSE) |
| Third-party software | Each package's own licence ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); fonts: SIL Open Font License 1.1 |
| WEC snapshot (`public/data/wec/`), extracted from Wikipedia | CC BY-SA 4.0 |
| F1 data (OpenF1, Jolpica F1, MultiViewer) | Not included, nor any measured figure or screenshot made from it. The app fetches it at run time: see [Using F1 data](#using-f1-data) |
| Synthetic test files (`e2e/fixtures/`) and the WEC screenshot made from one | MIT, as the code: invented data |

Details and attribution: [DATA_ATTRIBUTION.md](DATA_ATTRIBUTION.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules the code relies on (model entries, statuses from evidence, value
labels, F1/WEC separation, translations, data terms) and [SECURITY.md](SECURITY.md) for reporting a vulnerability.

## Disclaimer

Unofficial project. Not affiliated with Formula 1, the FIA, the FIA WEC, the ACO, any team or any data provider. F1,
FORMULA ONE, FORMULA 1 and GRAND PRIX are trade marks of Formula One Licensing B.V.; other names belong to their owners.
F1 data is for private, non-commercial use ([Using F1 data](#using-f1-data)). The app's home page shows:

> This website is unofficial and is not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX and related marks are trade marks of Formula One Licensing B.V.
