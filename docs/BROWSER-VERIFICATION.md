# Browser verification (APEX 0.8.0)

> Commit hashes and GitHub Actions run numbers in this document refer to the private development repository. They cannot be
> looked up in a public copy made without that history; the stable identifiers are the release version, the model
> versions and the validation record IDs.

Each environment is reported separately. **Playwright's WebKit is not Safari**: it is the WebKit engine in
Playwright's own build, without Safari's networking, storage policies, extensions or settings. A passing WebKit run is
never reported as a Safari result. Automated accessibility checks are listed in [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Results (0.8.0)

| Browser | Environment | Result |
| --- | --- | --- |
| Chromium 159.0.8154.6 | Playwright 1.65.1, macOS 27.2.1 | Offline suite: 28 PASSED, 2 SKIPPED (large-dataset measurements, run on request), 2026-11-20 on `3f355cd` |
| WebKit 27.2 | Playwright 1.65.1, macOS 27.2.1 | Offline suite: 28 PASSED, 2 SKIPPED (same) |
| Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2 | Playwright 1.65.1, GitHub Actions, Ubuntu 26.04.1 LTS, Node 26.13.1 | 84 PASSED (28 each), 6 SKIPPED (large-dataset measurements); separate 120 MB large-dataset step PASSED in all three; unit tests 196 PASSED. Run 44671788110 on `608db35` |
| Firefox | macOS 27.2.1 | NOT PERFORMED: cannot launch on this Mac (as before) |
| **Safari 27.2 on macOS 27.2.1** | `npm run e2e:safari`, 2026-11-20 | **PASSED**: 17 routes; same-origin cookie session; cross-site memory session; 1,500 reports migrated to IndexedDB, 4,500 listed, all deleted; 120 MB and 300 MB datasets restored, checked and backed up again |
| **Safari on iOS** | manual | Results by the person who ran them: [SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md) |

Offline tests added in 0.8–1.0 include page-navigation cancellation and stale answers, storage migration and 1,500
reports, provider-data script links, the real-data tab and model pages of Model Validation, OpenF1 failure
explanations, chart data tables, form-field contrast, WEC Timing navigation and out-of-date OpenWEC sessions. Results:
[TESTING.md](TESTING.md).

## Results (0.7.0)

| Browser | Environment | Result (offline suite) |
| --- | --- | --- |
| Chromium 159.0.8154.6 | Playwright 1.65.1, macOS 27.2.1 (development Mac) | 21 PASSED, 1 SKIPPED (the large-dataset measurements, run on request), 2026-11-20 on commit 7adc667 |
| WebKit 27.2 | Playwright 1.65.1, macOS 27.2.1 | 21 PASSED, 1 SKIPPED (same), 2026-11-20 on commit 7adc667 |
| Chromium, Firefox, WebKit | Playwright 1.65.1, GitHub Actions `ubuntu-latest` | 63 PASSED (21 each: Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2), 3 SKIPPED (perf measurements); unit tests 167 PASSED. Run 44600181847 on `c0c2963`, Ubuntu 26.04.1 LTS, Node 26.13.1. Earlier runs on this branch: 44598526069 (`b30c6eb`) FAILED at the build's type check (a test file); 44598854372 (`cfb571b`) 62 PASSED, 1 FAILED (Firefox logged the rejected cross-site cookie), fixed in `c0c2963` |
| Firefox | macOS 27.2.1 (development Mac) | NOT PERFORMED: Playwright's Firefox exits at startup ("Could not find profile folder."), as in 0.5 and 0.6 |
| **Safari 27.2 (22625.2.8.11.9) on macOS 27.2.1** | `npm run e2e:safari` (WebDriver through `safaridriver`), 2026-11-20, code of `c0c2963` | **Smoke test PASSED**: 17 of 17 routes rendered (heading, content, no horizontal overflow at 1280 px) and the same-origin HttpOnly cookie session worked, invisible to page scripts. The full offline suite and the manual checklist were NOT PERFORMED in Safari. |
| **Safari on iOS** | — | **NOT PERFORMED**: no device or simulator automation available |

The offline suite blocks the public APIs and tests the app itself (routes at four widths, accessible names, tables,
keyboard, CSV import and reports, backups, cloud backup and synchronisation against a local server, cookie and
cross-site sessions, CSP, provider comparison). The large-dataset measurements (`e2e/perf.spec.ts`) are skipped there
and run separately (`npm run e2e:perf`, [PERFORMANCE.md](PERFORMANCE.md)).

Live suite (real OpenF1 and Jolpica, `npm run e2e:live`, one engine at a time): Chromium 4 PASSED, WebKit 4 PASSED on 2026-11-20 (telemetry comparison, corner analysis, circuit history, pit stops). Firefox live: NOT PERFORMED (cannot launch on this Mac; CI runs the offline suite only).

## Real Safari smoke test (`npm run e2e:safari`)

Added in 0.7: `scripts/safari-real.ts` drives the Safari app itself over W3C WebDriver with no extra dependency. It
serves the built app from the APEX server on one origin, visits 17 routes (heading rendered, main not empty, no
horizontal overflow at 1280 px) and checks that a same-origin HttpOnly cookie session works while staying invisible to
page scripts. Exit code 2 means Safari automation is unavailable and the result is NOT PERFORMED.

To run it, once, in your own terminal:

1. `sudo safaridriver --enable`
2. Safari ▸ Settings ▸ Advanced ▸ "Show features for web developers", then Safari ▸ Settings ▸ Developer ▸
   "Allow remote automation"
3. `npm run e2e:safari`

First attempts on 2026-11-20 were refused until "Allow remote automation" was on, then timed out until
`sudo safaridriver --enable` had been run and Safari was quit; after that the run passed (output above). The smoke test
checks rendering and the cookie session only: imports, downloads, IndexedDB persistence, charts and dialogs are in the
manual checklist in [BROWSER-COMPATIBILITY.md](BROWSER-COMPATIBILITY.md) (14 items, macOS and iOS), which remains NOT
TESTED.

## Distinguishing the results

| Claim | Evidence needed | 0.7 status |
| --- | --- | --- |
| Works in the WebKit engine | Playwright WebKit run | TESTED |
| Works in Safari on macOS | `npm run e2e:safari` or the manual checklist on real Safari | Smoke test PASSED (17 routes, cookie session); manual checklist NOT PERFORMED |
| Works in Safari on iOS | Manual checklist on a device | NOT PERFORMED |
| Works in Firefox | Playwright Firefox run (CI, Linux) | TESTED: 21 PASSED (Linux only) |
