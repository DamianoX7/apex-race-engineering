# OpenWEC integration (in the code, not in the default build)

[OpenWEC](https://openwec.com) is an unofficial API for endurance racing (WEC, ELMS, ALMS, Le Mans Cup, IMSA). APEX
contains its own integration for it: a client, an adapter with data checks, and a panel on the WEC Timing page. The
integration is **disabled by default**: the default build does not include it and makes no OpenWEC requests. The owner
uses it on their own computer with their own API key ([Local use](#local-use)).

## OpenWEC's terms

OpenWEC answered APEX's questions in writing (an e-mail to the owner, recorded here on 2026-12-01). This is a summary
of that answer, not legal advice.

| Subject | OpenWEC's answer |
| --- | --- |
| Results computed from its data (average pace, pit loss, stints, charts, screenshots, conclusions) and the code that computes them | May be published in the repository and its documentation |
| API responses and cached payloads | May not be republished as data in their own right. Fetched data stays out of the repository; a git-ignored cache is enough |
| A public demo | Only on the open endpoints: series, seasons, events, sessions, results, drivers and teams |
| Laps, stints, pace, gaps, pit windows, driver consistency and race control | For the key holder's own analysis; a key is personal and should not serve them to anonymous visitors |
| Caching and limits | Any amount of caching for own use; 60 requests per minute per key, no daily or monthly cap |
| Attribution, wherever the data or results appear | Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports. |

**The e-mail is stricter than the API.** OpenWEC's OpenAPI document (read 2026-12-01) makes the key optional for
per-car laps, stints, gaps and race control, so they can be called without one. APEX follows the e-mail.

**What OpenWEC cannot grant.** It says the racing data is not its own: it comes from Al Kamel Systems' public timing
exports, and OpenWEC is not affiliated with Al Kamel Systems, the ACO, the FIA or IMSA. Al Kamel Systems' own terms
have not been found, so the rights to the source data remain an open question, with or without the attribution.

## Three separate things

| | What it is | Licence | In APEX |
| --- | --- | --- | --- |
| **APEX's integration code** | `src/data/wec/openwec.ts` (client, adapter, data checks), `src/components/wec/OpenWec.tsx` (panel), `scripts/openwec-proxy.ts` (adds the key), tests on synthetic responses | Written for APEX; MIT, copyright DamianoX7 ([LICENSE](../LICENSE)). It contains no OpenWEC code: it calls the API's endpoints and reads its field names | In the repository; the app part is built in only with `VITE_OPENWEC=1` |
| **OpenWEC's SDK** | The Python package `openwec` on PyPI, 0.1.0 to 0.3.0 | MIT for the copies already published, which OpenWEC confirmed cannot be withdrawn. Its README adds: "data sourced from Al Kamel Systems public timing exports" | Not used and not included |
| **OpenWEC's API, its source and its data** | api.openwec.com | The project's source is proprietary since 2026-11-17; that is what the OpenAPI document states (`info.license`: "Proprietary — all rights reserved. No use, copying or distribution without a separate written agreement."). Access to the API is permission to use the service under the terms above, not a licence to anything behind it | Owner's own use only; no data or result in the repository |

## What APEX does

- **Default build and tests:** the default build contains no OpenWEC code (a browser test reads every built file). The
  tests of the enabled build answer every OpenWEC request with synthetic data and fail if one goes to OpenWEC itself.
- **Requests:** the app asks its own origin (`/openwec/…`). Only the local dev server answers, and it adds the key, so
  the key never reaches the browser. Builds, `vite preview` and the APEX server pass nothing on, so no deployed copy
  can load OpenWEC data. The APEX server is left out on purpose: behind a reverse proxy every visitor looks local, and
  the key would serve them all.
- **Attribution:** shown with every stored OpenWEC session's laps (WEC Timing, lap analysis, tyres, observed SC/FCY
  periods), in the OpenWEC panel, and in reports (page, print, CSV and JSON), word for word in both languages.
- **Responses** stay in the browser's storage and the git-ignored `scripts/.cache`.
- **Published results (owner's decision, 2026-12-02):** the figures computed from OpenWEC data in development
  versions 0.8 and 0.9, with the attribution: six validation records (lap completeness, race-time sums, stint
  boundaries; [MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md)) and the race-time investigation
  ([OPENWEC-RACE-TIME-INVESTIGATION.md](OPENWEC-RACE-TIME-INVESTIGATION.md)). No OpenWEC data or response is published.
  Those versions used the endpoints that work without a key before the licence statement had been noticed (only a
  `termsOfService` field had been checked, and there is none).
- **Model status:** `openwec-adapter` is VALIDATION FAILED: lap data is complete against the classification, but lap
  times do not add up to the classified race time for 26 of 277 cars (rule: at most 5 %).

## Local use

1. Put your own key in `.env` (not committed): `OPENWEC_API_KEY=…`
2. Put `VITE_OPENWEC=1` in `.env.development.local` (not committed). Only development mode reads that file, so
   `npm run build` still leaves OpenWEC out; do not put the flag in `.env`.
3. Run `npm run dev`, open the `localhost` address it prints, then **WEC Timing** in the sidebar.

The dev server (`scripts/openwec-proxy.ts`) passes on only GET requests to OpenWEC's API that APEX itself makes on this
computer. It refuses other devices, even when started with `--host`, and other websites. It sends OpenWEC the key and
none of the browser's headers or cookies, and follows no redirect. Without a usable key it sends nothing, and the page
shows API KEY REQUIRED.

## Builds

| Build | OpenWEC | How |
| --- | --- | --- |
| Default (`npm run build`) | Not included; the WEC Timing page says why | `__APEX_OPENWEC__` is false at build time (`vite.config.ts`), so the bundler leaves `openwec.ts` and `OpenWec.tsx` out; `openwecInfo.ts` (build switch, attribution, out-of-date check for stored sessions) has no client and no endpoints |
| Dev server (`npm run dev`) with the two local files above | Included; the only way to load OpenWEC data | [Local use](#local-use) |
| Enabled (`VITE_OPENWEC=1 npm run build`) | Included, but cannot load OpenWEC data | For the automated tests (`npm run e2e:openwec`); never deploy it |

Builds of APEX 1.0 before conditional loading (up to commit `e763713`) contained the OpenWEC client in the default
bundle, although nothing called it and no request was sent; the documentation then said the integration was "built
only with `VITE_OPENWEC=1`", which was wrong for those builds.

## What the code does when enabled

- Every request goes through the dev server, which adds the key; requests are spaced, shared and cancellable, and one without an answer fails after 30 seconds. A car whose laps fail is reported as missing.
- The original responses are stored unchanged; `toTimingFile` maps them into APEX's `TimingLap` structure
  ([WEC-DATA-SCHEMA.md](WEC-DATA-SCHEMA.md)) as a versioned transformation (`openwec-adapter@1.1.0`).
- A row that repeats a lap with identical timing is kept once, and driver names that differ only in case are written
  as first seen; rows of one lap with different timing are kept and reported as an error.
- `validateOpenWec` (`openwec-session` 1.1.0) checks duplicates, lap-number gaps, missing lap times and drivers,
  sectors against lap time, lap counts and classified times against the classification, missing cars, implausible pit
  times (below 10 s) and unknown classes.
- Sessions stored by an older adapter are flagged as out of date rather than rebuilt silently.
- OpenWEC's all-car laps, pace, gaps, pit windows and driver consistency are not used.

Model statuses stay as they are until real-data checks are run and recorded again.
