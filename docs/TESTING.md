# Testing

How APEX is tested, what each level proves, and the results of the release run. Automated results and manual results
are kept apart; a browser counts as tested only when tests actually ran in it.

## Commands

| Command | What it runs |
| --- | --- |
| `npm test` | Unit and integration tests (`node --test`): models with known answers, the worked examples of ALGORITHMS.md, adapters, storage and migrations, sync protocol, server, scripts, the generated model report and third-party notices against their sources, public-repository checks |
| `npm run typecheck` · `npm run lint` · `npm run build` | TypeScript, oxlint, production build |
| `npm run e2e` | Build, then the offline Playwright suite in Chromium, Firefox and WebKit (public APIs blocked or answered by the test), including the demonstrations of REPRODUCING.md (`e2e/demo.spec.ts`) and the check that the default build contains no OpenWEC code |
| `npm run e2e:site` | Builds the public website into `dist-site` and tests it in Chromium, Firefox and WebKit under the path GitHub Pages uses: no request to another address and none refused by the page policy on any tested page, the F1 notice, the synthetic example, the credits and the built files ([PUBLIC-SITE.md](PUBLIC-SITE.md)). Needs the normal build as well (`npm run build`) |
| `npm run e2e:openwec` | Builds with `VITE_OPENWEC=1` into `dist-openwec` and tests the OpenWEC panel in Chromium, Firefox and WebKit with synthetic answers only: no request reaches OpenWEC. The default suite checks that the default build contains no OpenWEC code |
| `npm run e2e:live` | A few workflows against the real public APIs, one worker; tests start 60 s apart so OpenF1 gets at most 30 requests a minute (about 9 minutes for two browsers); a failed test keeps its Playwright trace |
| `APEX_PERF=1 npx playwright test e2e/perf.spec.ts -g "large dataset"` | 120 MB synthetic dataset: restore from a v3 backup, persist, check, back up again |
| `npm run e2e:safari` · `npm run e2e:safari-checklist` | The Safari app over WebDriver (needs `sudo safaridriver --enable` once and "Allow remote automation") |
| `npm run test:fastf1` | Python tests of the FastF1 exporter (needs `scripts/fastf1/.venv`) |
| `npm run validation:real` · `validation:real08` · `validation:f1sources` | Real-data comparisons with pass rules fixed before the run; append records ([MODEL-VALIDATION.md](MODEL-VALIDATION.md)) |
| `npm run validation:record` | Runs the tests and appends an implementation-test run to `src/data/validation-runs.json` |
| `npm run a11y:contrast` · `npm run docs:models` | Contrast of the colour tokens; regenerate the model validation report |
| `npm audit` | Known vulnerabilities in dependencies |

## What each level proves

| Level | Proves | Does not prove |
| --- | --- | --- |
| Unit and integration | Calculations give known answers on synthetic inputs; storage, migrations and sync behave under failure | That a model is right about real racing (that needs a real-data record) |
| Offline browser | Every route renders without errors or horizontal overflow at 390–1920 px; accessible names, table semantics, keyboard paths; imports, backups, cancellation, provider failures, chart tables, contrast of rendered form fields | Behaviour against live provider responses; anything a person must judge |
| Live browser | Key workflows work against the real APIs at the time of the run | Anything after the run: providers change; OpenF1 refuses all requests during live F1 sessions, which makes these tests BLOCKED, not failed |
| Real Safari | The Safari app (not Playwright's WebKit) renders the routes, keeps sessions and storage, restores large datasets | iOS, VoiceOver, readability |
| Real-data validation | A model met (or missed) a pre-declared rule against an independent reference | More than the stated scope |

## Environment notes

- **Firefox:** Playwright's Firefox does not start on the development Mac ("Could not find profile folder"); Firefox
  runs in GitHub Actions on Linux (`.github/workflows/browsers.yml`).
- **Sleep:** on battery with the lid closed the Mac sleeps and freezes long runs, which shows up as timeouts. Run long
  suites on power with the lid open, or under `caffeinate -i`.
- **OpenF1 live sessions:** from 30 minutes before an F1 session until 30 minutes after it, OpenF1's free tier refuses
  every request; live tests during that window are BLOCKED.

## Manual checks

VoiceOver (macOS and iOS), iPhone Safari, keyboard-only use, zoom and the themes by eye need a person. The checklist,
with each line's status, is in [SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md) and
[ACCESSIBILITY.md](ACCESSIBILITY.md). A line is PASSED only when the person who ran it records it.

## Release run

Recorded for the release in [RELEASE-NOTES-1.0.0.md](RELEASE-NOTES-1.0.0.md), with the commit, environment and exact
counts of every suite above.
