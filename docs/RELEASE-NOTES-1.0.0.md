# APEX ENGINEERING 1.0.0 — Motorsport Data. Engineering Intelligence.

> Commit hashes and GitHub Actions run numbers in this document refer to the private development repository. They cannot be
> looked up in a public copy made without that history; the stable identifiers are the release version, the model
> versions and the validation record IDs.

Developed in a private repository from 2026-11-22 to 2026-12-01, starting from 0.9.0 (`794713e`). Version 1.0.0 since
`8a5b31d`; then test fixes (`e9125e8`, `bc3b263`, `662800b`), paced live tests (`e763713`), OpenWEC conditional loading
and licensing statements (`dfa59e0`), the portfolio work, OpenWEC's written terms (`ebee436`) and the publication
review of 2026-12-01. Dated statements describe the state on that date. The release is published as **source code**.
Only a separate build without F1 data is hosted, as a website ([PUBLIC-SITE.md](PUBLIC-SITE.md)).

Status words: **IMPLEMENTED**, **AUTOMATED-TESTED**, **INDEPENDENTLY VALIDATED**, **MANUALLY VERIFIED**, **NOT VERIFIED**,
**NOT PERFORMED**, **BLOCKED**. Passing automated tests do not make this release production-ready; the optional server
in particular is not a production service.

## 1. What changed in 1.0

| Phase | Change | Implemented | Automated-tested | Independently validated | Manually verified |
| --- | --- | --- | --- | --- | --- |
| A | OpenWEC sessions stored by an older adapter are flagged; reports built on them are REPRODUCIBLE WITH WARNINGS | Yes (`3aab9ca`) | Unit; browser (a session planted as 0.8 stored it) | — | NOT VERIFIED |
| A | The status bar repeats the explained OpenF1 failure | Yes (`3aab9ca`) | Unit; browser | Real OpenF1 lock observed in 0.9 | NOT VERIFIED |
| B | OpenWEC not used (no permission; licensing statements conflict): scripts removed, derived data removed, APEX's integration code kept | Yes (`bd20d1c`) | Browser: no request to OpenWEC; public-check test: nothing derived from OpenWEC | — | — |
| B | OpenF1's live window taken from OpenF1's own definition | Yes (`a7dbc5d`) | Unit (includes the observed 2026-11-22 lock) | Matches one observed lock end | — |
| B | F1 source validation, pre-registered (`cab1611`) | Yes (`468601c`) | — | **Comparison PASSED (every row); provider agreement FAILED (rule 99 %)** | — |
| C | Architecture, data sources, provenance, algorithms, validation and failures, limitations, reproduction guide; model validation report generated from the code | Yes (`b64b971`) | A unit test fails when the generated report is stale; links checked | — | — |
| D | ESTIMATED data kind (estimated braking points stored as estimated); home page purpose, validation summary, stored data and limitations; models and statuses in reports; light-theme chart contrast; data tables for the track map and replay | Yes (`b4ac5f6`) | Unit; browser (routes, chart tables, rendered contrast) | — | NOT VERIFIED (VoiceOver, iPhone, themes by eye) |
| E | MIT licence (copyright DamianoX7), NOTICE.md for data terms (now DATA_ATTRIBUTION.md), CONTRIBUTING, SECURITY, issue templates; automated public checks | Yes (`c495f02`) | `scripts/public-check.test.ts` | — | — |
| F | Screenshots (four in the public copy; those showing OpenF1 data are withheld); reproducible F1 and WEC examples (the F1 expected values are withheld from the public copy) | Yes (`ec23f27`) | Expected values read from the running app | — | — |
| Pre-merge | Page-error filter limited to WebKit's diagnostic for a blocked host (review found it too wide) | Yes (`662800b`) | Temporary review test in WebKit and Chromium; offline suite; CI | — | — |
| Pre-merge | Live tests 60 s apart (OpenF1: 30 requests a minute); a failed live test keeps its trace | Yes (`e763713`) | Paced live suite, 8 passed | — | — |
| Pre-merge | OpenWEC conditional loading: no OpenWEC code in the default build; `VITE_OPENWEC=1` builds it in, loaded on demand | Yes (`dfa59e0`) | Default-build file check (offline suite); enabled build: 4 browser tests with synthetic answers only | — | — |
| Pre-merge | OpenWEC documentation and UI: APEX's code, OpenWEC's SDK and the data rights told apart; both licensing statements quoted; no permission claimed | Yes (`dfa59e0`) | Unit (translations, generated report); Safari M3 | — | NOT VERIFIED |
| Portfolio | Analytical model documentation: nine models in full, every example computed by the code | Yes (`68a42b5`) | `algorithmExamples.test.ts` (9 tests) | — | — |
| Portfolio | Model validation report: evidence type, review dates, independent references | Yes (`180ca5e`) | Report checked against `models.ts` and the records | — | — |
| Portfolio | Architecture: application map, FastF1 and OpenWEC paths, validation framework, current tests | Yes (`d6482ca`) | Links checked | — | — |
| Portfolio | DATA_ATTRIBUTION.md (was NOTICE.md), generated THIRD_PARTY_NOTICES.md, provider matrix | Yes (`a3f03a0`) | Notices checked against `package-lock.json`; public checks | — | — |
| Portfolio | Reproducible F1 (real data) and WEC (synthetic) demonstrations | Yes (`a9ac70e`) | `demo.spec.ts` offline; a live demonstration test | — | — |
| Portfolio | README as a project introduction, eight screenshots, light-theme compound colours, stint marker shapes, time zones on WEC provenance | Yes (`796fd25`) | Compound contrast test; offline suite | — | Light theme reviewed by eye on one page |
| 2026-12-01 | OpenWEC's written terms: its attribution with OpenWEC data and in reports (page, print, CSV, JSON); OpenWEC loads only through the local dev server, which adds the owner's key; the APEX server's OpenWEC exception from `97cc9ac` removed | Yes | Unit (`openwec-proxy.test.ts`, `reproduce.test.ts`, `openwec.test.ts`); browser (default and OpenWEC-enabled builds, synthetic answers); one scripted check of the dev server with the real key (a key-only resource and the panel's availability check answered; another website and a false host name were refused; the key was in none of the answers checked). No full session was loaded with real data | — | NOT VERIFIED |
| 2026-12-01 | Publication review: Formula 1's guidelines, terms read again, team radio playback removed, home-page notice, remaining figures made from OpenF1 and OpenWEC data removed, new screenshots without provider data, Jolpica User-Agent, CI actions v7 | Yes | Unit (including a check for withheld figures); browser; the exported public copy on its own (section 4) | — | Screenshots checked by eye |
| 2026-12-01 | Public website without F1 data: F1 pages replaced by a notice, shared pages fixed to WEC, every provider request refused, a page policy that allows connections to its own address only, the synthetic example, credits on every page, deployment by hand after its tests | Yes | Unit (`site.test.ts`, deployment check); browser (`e2e:site`) | — | Screens checked by eye |

## 2. Model validation status changes

| Model | 0.9 | 1.0 | Evidence |
| --- | --- | --- | --- |
| Source comparison | NOT VALIDATED | **VALIDATED WITH LIMITATIONS** | `real-20261122103521-f1sources-impl`: every lap row of four 2026 races classified and differenced exactly as an independent implementation (rule 100 %, fixed before the run). It checks the computation, not which provider is right; classification, pit-stop and position comparisons stay NOT VALIDATED |
| OpenWEC adapter | VALIDATION FAILED | DATA NOT AVAILABLE | Its evidence was computed from OpenWEC data, which may not be published; the reason keeps visible that a development check (lap times against the classified race time) did not meet its pass rule |
| WEC stint segmentation | VALIDATED WITH LIMITATIONS | DATA NOT AVAILABLE | Its evidence was a comparison with OpenWEC's own segmentation, which may not be published |

No other status changed. Telemetry alignment and the speed-derived braking point stay VALIDATION FAILED; tyre
degradation stays limited to 3 laps ahead and is not described as tyre wear; F1 strategy, clean laps, WEC race
analysis, historical performance, race event frequency and telemetry quality stay NOT VALIDATED.

The provider-agreement record failed its rule (laps within 0.0005 s, rule 99 %). Looking at the cached data afterwards:
every disagreement is on lap 1, where OpenF1's time is longer than Jolpica's on every car; every later lap agrees.
(Measured figures withheld from this public copy: derived from OpenF1 data.) Neither provider documents how lap 1 is timed, so no cause is claimed.

## 3. Data rights

Every source's terms were read on its own pages ([DATA-SOURCES.md](DATA-SOURCES.md)). Jolpica's data is
CC BY-NC-SA 4.0 and OpenF1 limits its data to non-commercial use without stating which licence covers it; MultiViewer publishes no API terms and none of its data is stored; the WEC snapshot is
Wikipedia (CC BY-SA 4.0). OpenWEC's licensing statements conflict: its OpenAPI document states "Proprietary — all
rights reserved. No use, copying or distribution without a separate written agreement." (read 2026-11-22), while the
README of its Python SDK states "License: MIT — data sourced from Al Kamel Systems public timing exports." (`openwec`
0.3.0 on PyPI), without saying whether that covers the data. Earlier documentation said OpenWEC published no terms
because only a `termsOfService` field had been checked; that was wrong and is corrected. No written permission has been
obtained. On the owner's decision, APEX keeps its own OpenWEC integration code (MIT; built in only with
`VITE_OPENWEC=1`), makes no OpenWEC requests, publishes no OpenWEC data or derived figures, and keeps the 0.8–0.9
evidence unpublished in the private repository, whose history is not rewritten; a public repository would start from
the 1.0 tree without that history ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)). Until written permission OpenWEC is
not enabled on any public deployment.

**Update, 2026-12-01.** OpenWEC has since given written terms, which replace the earlier statements about its permission
in this document ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md#openwecs-terms)). Computed results may be published with
attribution, and raw responses may not. Laps, stints and race control are for the key holder's own analysis, so OpenWEC
stays out of every public build. This release still includes no figure computed from OpenWEC data, and the model statuses in section 2
have not changed. (Update, 2026-12-02: the owner published those figures with the attribution; `openwec-adapter` is
VALIDATION FAILED and `wec-stints` VALIDATED WITH LIMITATIONS again; see [CHANGELOG.md](../CHANGELOG.md).) The terms do not cover Al Kamel Systems' rights to the source data. This document mentions one result
from OpenWEC data, the failed check in section 2:

> Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.

**Publication review, 2026-12-01.** Formula 1's guidelines claim rights in its results, timing data, statistics and
audio, and do not allow them in apps or in public educational postings
([DATA-SOURCES.md](DATA-SOURCES.md#formula-1s-guidelines)). The F1 tools are for private, non-commercial learning;
hosting them needs permission, and whether private use does is Formula 1's to say. This copy contains no F1 data, and
no measured figure or screenshot made from it.

## 4. Tests executed

Environment: macOS 27.2.1, Node 26.13.0, Playwright 1.65.1 (Chromium and WebKit), Safari 27.2. Commit `8a5b31d`
unless noted; times UTC.

| Suite | Result |
| --- | --- |
| `npm test` (unit, integration, server, scripts, generated docs, public checks) | 220 passed, 0 failed |
| `npm run typecheck`, `npm run lint`, `npm run build` | Passed; 0 lint findings |
| Offline browser suite, Chromium and WebKit (11:17) | 82 passed, 4 not run by design (`APEX_PERF`), 0 failed, 0 flaky |
| Live browser suite, one worker (real OpenF1, Jolpica, MultiViewer) | First run: Chromium 4 of 4 passed; WebKit telemetry passed, corner analysis **failed** (metrics not shown within 60 s) and the two tests after it did not run (serial). Rerun of those three WebKit tests (11:25): 3 passed. The first failure's cause is not confirmed (no trace was kept); a possible explanation is OpenF1's 30 requests per minute shared by back-to-back tests. Investigated before merge: alone, the test passed 4 of 4 times; the back-to-back suite had sent about 43 OpenF1 requests in 30–40 s before it (documented limit 30 a minute), the likely cause, not confirmed. The suite is now paced (`e763713`): 8 passed in 7.8 min |
| 120 MB backup and restore (v3), Chromium and WebKit | Passed: restore 951 / 828 ms, backup 2,033 / 478 ms, fingerprints match |
| Real Safari (`scripts/safari-real.ts`) | Passed: 17 routes, cookie and cross-site sessions, IndexedDB move of 1,500 reports, 4,500 listed, deletion, 120 MB dataset |
| Safari checklist walk (`scripts/safari-checklist.ts`) | M1, M2, M4–M7, Z1, K1 passed (automated). M3 failed on a script bug (Safari's `innerText` follows CSS upper-casing); fixed in `e9125e8`, rerun passed |
| `npm run test:fastf1` | 5 passed |
| `npm audit` | 0 vulnerabilities |
| Implementation-test run recorded | `src/data/validation-runs.json` (see the last run) |
| CI: GitHub Actions run 45017657863 on `7840a47` (11:30) | Unit, lint and build passed. Offline suite: 122 passed, **1 failed** (WebKit: the strategy chart-table test recorded a page error), 6 not run by design; the 120 MB step did not run after the failure. The page error was WebKit's own log line for a request the suite blocks on purpose ("Fetch API cannot load https://api.openf1.org/… due to access control checks."), which Playwright's WebKit backend reports as a page error. The test fixture now ignores exactly that shape (`bc3b263`) and still reports real exceptions, unhandled rejections and other hosts (checked in WebKit and Chromium with a temporary test) |
| CI: run 45018689525 on `bc3b263` (11:43) | **All steps passed.** Ubuntu 26.04.1 LTS, Node 26.13.1, Playwright 1.65.1: unit 220 passed; lint 0 warnings, 0 errors; build; offline suite 123 passed, 6 not run by design, 0 failed, 0 flaky, in Chromium 159.0.8154.6, **Firefox 159.0** and WebKit 27.2; 120 MB backup and restore passed in all three (restore 2,682 / 6,340 / 3,478 ms, backup 6,726 / 10,434 / 2,032 ms, fingerprints match) |
| CI: run 45039979331 on `e763713` (15:44) | **All steps passed**: unit 220; lint 0 warnings, 0 errors; build; offline suite 123 passed, 6 not run by design, 0 failed, in Chromium, Firefox and WebKit; 120 MB passed in all three (restore 2,641 / 6,844 / 3,509 ms) |
| Local, `dfa59e0` content (15:54) | Unit 220 passed; lint 0; offline suite (Chromium, WebKit) 84 passed, 4 not run by design, 0 failed, 0 flaky, including the default-build file check; enabled build (`VITE_OPENWEC=1`): 8 passed (4 tests in Chromium and WebKit), every OpenWEC answer synthetic, none from a server; real Safari M3 passed. In CI with `c9bd7be` (next row) |
| CI: run 45042373218 on `c9bd7be` (16:10) | **All steps passed**: unit 220; lint 0; build; offline suite 126 passed, 6 not run by design, 0 failed (42 passed in each of Chromium, Firefox and WebKit), including the default-build OpenWEC check; 120 MB passed in all three; OpenWEC-enabled build 12 passed (4 tests in each browser, synthetic answers only) |
| Live suite, real APIs, on `c9bd7be` (16:11) | 8 passed (Chromium 4, WebKit 4), paced |
| Portfolio branch, local, on `62f312d` (2026-11-22 17:09–17:24 UTC) | Typecheck and lint pass; unit 233 passed, 0 skipped; build: no OpenWEC code in the default bundle; offline suite (Chromium, WebKit) 88 passed, 4 not run by design, 0 failed, 0 flaky, including the demonstrations and the default-build check; OpenWEC-enabled build 8 passed (synthetic answers); live suite on real OpenF1, Jolpica and MultiViewer data 10 passed (5 tests in Chromium and WebKit, paced, including the F1 demonstration); a `git archive` export of the tree: one commit, no `.env`, no caches, public checks pass. Not in CI (not pushed) |
| CI: run 46424223448 on `97cc9ac` (2026-11-30) | **All steps passed**: unit 239; offline suite 150 passed, 6 not run by design (Chromium, Firefox, WebKit); 120 MB passed in all three; OpenWEC-enabled build 12 passed |
| CI: run 46648357504 on `ebee436` (2026-12-01) | **All steps passed**: unit 244; offline suite 150 passed, 6 not run by design (Chromium, Firefox, WebKit); 120 MB passed in all three; OpenWEC-enabled build 15 passed |
| Publication review, local (2026-12-01) | Development tree: typecheck and lint pass, unit 246 passed. Exported public copy on its own, after a fresh `npm ci`: unit 242 passed and 4 skipped (they need private records), lint and build pass, offline suite 100 passed and 4 not run by design (Chromium, WebKit), OpenWEC-enabled build 10 passed (synthetic answers). Only documents changed after that. With real data: the replay of one 2026 race loaded and played in Chromium without a team-radio request, and Jolpica answered pages that set a User-Agent (Chromium, WebKit) |
| CI: run 46654808387 on `6d3cbb4` (2026-12-01) | **All steps passed**: unit 246; offline suite 150 passed, 6 not run by design (Chromium, Firefox, WebKit); 120 MB passed in all three; OpenWEC-enabled build 15 passed |
| Public repository, first CI run (46667691046, 2026-12-01) | **All steps passed**: unit 242 passed, 4 skipped (they need private records); offline suite 150 passed, 6 not run by design; 120 MB passed in all three browsers; OpenWEC-enabled build 15 passed |
| Public website, local (2026-12-01) | Typecheck and lint pass; unit 249 passed. Chromium and WebKit: offline suite 100 passed and 4 not run by design, OpenWEC-enabled build 10 passed, website 12 passed. The website tests open 41 addresses, some of which ask for F1 data: no request to another address, and none refused by the page policy |

Baseline at the start of 1.0 (`794713e`): 225 unit tests passed; offline browser suite 80 passed after a rerun (the
first run had 6 WebKit timeouts caused by the Mac sleeping on battery, confirmed with `pmset`). Unit tests now number
220: the 14 tests of two deleted OpenWEC script test files went with the scripts, one live-window test was rewritten,
and nine tests were added; line coverage of the remaining code rose from 94.7 % to 94.8 % (measured at `b957838`).

## 5. Not performed or blocked

| Item | Status | Why |
| --- | --- | --- |
| Live suite (real APIs) in Firefox | NOT PERFORMED | CI runs the offline suite only, and Firefox does not start on the development Mac |
| VoiceOver (macOS, iOS), iPhone Safari, keyboard-only, zoom, themes by eye | NOT PERFORMED | Need a person ([SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md)) |
| OpenF1 live lock in Firefox and real Safari | NOT PERFORMED | Only Chromium and WebKit met a real lock (0.9); browser tests simulate it |
| WEC timing-file validation | BLOCKED | No genuine timing export available |
| WEC lap data from an API | NOT INCLUDED | OpenWEC's laps are for its API key holders' own analysis (terms of 2026-12-01) |
| Public hosting of the F1 tools | BLOCKED | Needs permission for F1 data ([DEPLOYMENT.md](../DEPLOYMENT.md)); the website has none |
| Real Safari for the portfolio changes | NOT PERFORMED | The Safari scripts were not re-run in this phase |
| FastF1 real data | BLOCKED | Needs an F1TV subscription |
| External security review, penetration test, production deployment of the server | NOT PERFORMED | Out of scope for the portfolio release |

## 6. Release impact

- Version 1.0.0 (app and server). No storage schema change (IndexedDB schema 3, backup format v3): stored data and
  backups need no migration.
- OpenWEC sessions stored by 0.8 are flagged as processed by an older adapter; they are not rebuilt silently.
- Reports reproduce as before: reproduction compares values and units, and only the label of estimated braking points
  changed (estimated instead of derived).
- Documentation reflects the 1.0 implementation; the generated model report is checked by a unit test.

## 7. Known issues and technical debt

- `shortcut:` comments: the OpenF1 live window uses scheduled session lengths, not actual ones
  (`src/lib/providerFailure.ts`); the live-test pacing assumes one live run at a time (`e2e/live.spec.ts`).
- One live WebKit failure, likely OpenF1's rate limit but not confirmed (above); the live suite is now paced and keeps
  traces of failures.
- Limitations of data and models: [KNOWN-LIMITATIONS.md](KNOWN-LIMITATIONS.md).

## 8. Security

No secrets, credential files or personal e-mail addresses in tracked files (automated check, plus a one-off scan for the
owner's address in files and commit messages: none). The app and the server read no API key; only the local dev server
reads the owner's OpenWEC key, from the git-ignored `.env`, which is not part of any commit. `npm audit`: 0.
The optional server is not deployed and not externally reviewed ([SECURITY.md](../SECURITY.md)).

## Publication

The public repository began on 2026-12-01 with one commit made from this tree. It has no earlier development history and
does not contain the material withheld from the public copy
([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md#withheld-from-the-public-copy)). OpenWEC stays out of every public build
([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md#openwecs-terms)). Only the website build without F1 data is hosted
([PUBLIC-SITE.md](PUBLIC-SITE.md)).
