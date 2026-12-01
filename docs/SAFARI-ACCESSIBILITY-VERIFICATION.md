# Safari and accessibility verification

> Commit hashes and GitHub Actions run numbers in this document refer to the private development repository. They cannot be
> looked up in a public copy made without that history; the stable identifiers are the release version, the model
> versions and the validation record IDs.

Automated results and manual results are kept apart. Automated checks were run by the developer (Claude); manual
checks are done by a person on real devices and recorded as theirs. A check that was not done is NOT TESTED.

| | Status |
| --- | --- |
| Implementation completed | Contrast measurement script, light-theme colour fixes, real-Safari checks extended: DONE |
| Automated tests passed | Real Safari 27.2 script, contrast measurement, accessibility checks of the browser suite: PASS (below) |
| Real-data validation completed | Not applicable |
| Manual verification completed | See "Manual checklist" (results recorded by the person who ran them) |

## Test environment

| Device | OS | Browser | Assistive technology |
| --- | --- | --- | --- |
| Mac (Apple silicon), automated | macOS 27.2.1 | Safari 27.2 (WebDriver, `safaridriver`) | — |
| Mac, manual | to be recorded | to be recorded | VoiceOver (macOS) |
| iPhone, manual | to be recorded | Safari | VoiceOver (iOS) |

## Automated results

**Real Safari** (`npm run e2e:safari`; the Safari app, not Playwright's WebKit), 2026-11-20, macOS 27.2.1, Safari 27.2:

| Check | Result |
| --- | --- |
| 17 main routes render with a heading, no empty page, no horizontal overflow at 1280 px | PASS |
| Same-origin HttpOnly cookie session (invisible to `document.cookie`) | PASS |
| Cross-site deployment: bearer token from page memory accepted; cookies alone not signed in (0.8) | PASS |
| 1,500 reports moved from localStorage to IndexedDB; 4,500 listed after a reload; all deleted (0.8) | PASS |
| 120 MB synthetic dataset restored from a v3 backup, stored in 2 parts, checked, backed up again (fingerprint matches): restore 1.3 s, backup 1.9 s (0.8) | PASS |
| Same with 300 MB (5 parts): restore 2.6 s, backup 3.7 s (0.8) | PASS |

**1.0 release run** (2026-11-22, macOS 27.2.1, Safari 27.2, build of `8a5b31d`): `scripts/safari-real.ts` PASS (17
routes, both sessions, IndexedDB move and listing, 120 MB dataset). `scripts/safari-checklist.ts`: M1, M2, M4–M7, Z1, K1
PASS (automated); M3 now checks the "OpenWEC (not included)" notice and passed after a script fix (`e9125e8`). The
manual lines below stay NOT TESTED.

**0.9 re-run** (2026-11-22, macOS 27.2.1, Safari 27.2, build of `26d6fbf`; the later `08396b2` changes Korean unit labels only): `node
scripts/safari-real.ts` — all 17 routes, both sessions, the IndexedDB move of 1,500 reports, 4,500 listed, deletion,
and the 120 MB dataset (restore 1.3 s, backup 1.3 s, fingerprint matches): **PASS**. `node scripts/safari-checklist.ts`
— M1 (now with "WEC timing in the sidebar"), M2–M7, Z1, K1: **PASS (automated)**; M4 tooltip not seen at the probed
point (not conclusive), printing not automated. These are automated results; the manual lines below stay NOT TESTED.

**Browser suite** (Playwright Chromium and WebKit locally, Firefox in CI): accessible names of every control,
table captions and header scopes, chart labels, keyboard navigation of the sidebar and glossary, dialog focus
handling ([ACCESSIBILITY.md](ACCESSIBILITY.md)). Automated checks prove only what they test.

**Colour contrast** (`npm run a11y:contrast`: WCAG 2.2 ratios of every text colour token on every background token,
read from `src/styles/index.css`; tokens, not rendered pages):

| Theme | Before 0.8 | After 0.8 |
| --- | --- | --- |
| Dark | All 24 text/background pairs ≥ 4.5:1 (lowest: muted on panel-2, 4.90) | Unchanged |
| Light | 5 pairs below 4.5:1: lime 4.14–4.46, cyan 4.37, orange 4.08–4.40 on the page backgrounds | All 24 pairs ≥ 4.5:1: lime `#3B740A`, cyan `#0A6F8D`, orange `#A84D0E` (≥ 4.6 on every background) |
| Borders (`line` on panel) | Dark 1.28, light 1.41 | Unchanged in 0.8. **0.9:** form fields (whose border is their only boundary) use `--color-control`: ≥ 3:1 on every background (dark 3.45–4.43, light 3.35–4.09; rendered 3.75 and 4.09). Panel and table borders stay decorative (1.4.11 does not apply) |

Not covered by the measurement: text drawn with opacity, chart series colours on chart backgrounds, focus rings,
images.

## Automated walk of the Mac Safari checklist items

`npm run e2e:safari-checklist` (`scripts/safari-checklist.ts`) drives the Safari app through the Mac Safari items of
the checklist below, 2026-11-20, macOS 27.2.1, Safari 27.2. **These are automated results, not manual verification:**
they show the workflows complete in real Safari; they cannot judge readability, VoiceOver output or iOS.

| # | Result | What was checked |
| --- | --- | --- |
| M1 | PASS | 8 pages render without overflow; Storage & Backup uses the full width (after the fix below). WEC timing is not in the sidebar |
| M2 | PASS | Synthetic CSV imported and validated (VALID); driver and stint analysis shown |
| M3 | PASS (0.8) | The 0.8 check loaded a session from OpenWEC; OpenWEC is not used in 1.0, so the 1.0 walk checks the "OpenWEC (not included)" notice instead (PASS) |
| M4 | PASS (partly) | 24 charts drawn; a tooltip was not seen at the probed point — hover needs a person |
| M5 | PASS (partly) | Report created and opened with its reproduction controls; printing not automated (the print dialog blocks WebDriver) |
| M6 | PASS | Complete backup (.ndjson) made and restored, replacing existing items after confirmation |
| M7 | PASS | Server address saved, account created (HttpOnly cookie session), consent dialog before the first upload, cloud backup listed, reports synchronised, signed out |
| Z1 | PASS (proxy) | No horizontal overflow at 640 px wide (what 200 % zoom of a 1280 px window shows) on Home, WEC timing, Model Validation |
| K1 | PASS (partly) | 63 controls on Storage & Backup take focus and all show a focus style; focus set by script, not real Tab presses |
| V1–V4, I1–I7, C1 | NOT RUN | Need a person, VoiceOver or an iPhone |

## Manual checklist

Record versions in the table above. Mark each line PASS, FAIL or NOT TESTED, with a note for every FAIL.
The iPhone reaches the app over HTTPS on the local network (needed: browsers allow the hashing APEX uses only in secure
contexts); the certificate is self-signed for that session only.

| # | Where | Steps | Expected | Result |
| --- | --- | --- | --- | --- |
| M1 | macOS Safari | Open Home, F1, WEC, WEC timing, Model Validation, Storage & Backup from the sidebar | Each page loads; nothing cut off | FAIL (tester, 2026-11-20): Storage & Backup left the right side of a wide window empty — fixed in `4133066`; WEC timing cannot be reached from the sidebar — fixed in 0.9 (`7a5620a`). **Re-check: NOT TESTED** |
| M2 | macOS Safari | WEC timing › import the synthetic sample CSV › Import and validate | Validation result, then stints and pit stops | NOT TESTED |
| M3 | macOS Safari | WEC timing: read the "OpenWEC (not included)" panel; import the synthetic CSV and open the WEC race panels | Notice readable; analysis appears for the imported file | NOT TESTED |
| M4 | macOS Safari | Charts on WEC timing and Telemetry (if OpenF1 answers): hover, legend | Charts drawn, tooltips readable | NOT TESTED |
| M5 | macOS Safari | Create report › open it › print or save as PDF | Report complete; print preview usable | NOT TESTED |
| M6 | macOS Safari | Storage & Backup › Complete backup (downloads .ndjson) › Restore it | Download works; restore preview; restore succeeds | NOT TESTED |
| M7 | macOS Safari | Synchronisation › local server › create account › sync a report › sign out | Consent first; signed in; report on the server; signed out | NOT TESTED |
| V1 | VoiceOver, macOS (⌘F5) | Rotor › Headings and Landmarks on Home, Storage & Backup, Model Validation | One h1 per page; navigation and main landmarks | NOT TESTED |
| V2 | VoiceOver, macOS | Tab through buttons and inputs on Storage & Backup and WEC timing | Every control has a meaningful name | NOT TESTED |
| V3 | VoiceOver, macOS | Open and close the consent dialog and a delete dialog | Name read on open; focus stays inside; returns on close | NOT TESTED |
| V4 | VoiceOver, macOS | Read a data table and a chart (WEC lap chart) | Caption and headers read; chart description read | NOT TESTED |
| I1 | iOS Safari | Open the sidebar drawer, visit the pages of M1, close the drawer | Pages load; drawer opens and closes; no sideways scrolling | NOT TESTED |
| I2 | iOS Safari | Download the synthetic sample CSV to Files, import it on WEC timing | Validation result and analysis | NOT TESTED |
| I3 | iOS Safari | WEC timing on the phone: the "OpenWEC (not included)" panel and the imported-file analysis | As M3 | NOT TESTED |
| I4 | iOS Safari | Charts by touch; create and open a report | Charts drawn; tooltips by tap; report readable | NOT TESTED |
| I5 | iOS Safari | Complete backup (save to Files) and restore it | Saved; restore succeeds | NOT TESTED |
| I6 | iOS Safari | Synchronisation through the session's server: create account, sync, sign out | As M7 | NOT TESTED |
| I7 | VoiceOver, iOS | Swipe through Home and WEC timing; open the drawer; open a dialog | Every control reachable and named; drawer state announced | NOT TESTED |
| K1 | Keyboard, macOS Safari (enable "Press Tab to highlight each item") | Tab through Storage & Backup and Synchronisation | Visible focus, logical order, nothing unreachable | NOT TESTED |
| Z1 | macOS Safari | 200 % zoom on Home, WEC timing, Model Validation | No lost content; no two-direction scrolling for text | NOT TESTED |
| C1 | Both | Look at both themes (Settings › Theme): text, badges, borders | Text readable; note where borders or badges are hard to see | NOT TESTED |

## Accessibility issues and remediation

| Issue | Found by | Status |
| --- | --- | --- |
| Light theme: lime, cyan and orange text below 4.5:1 on page backgrounds | Contrast measurement (0.8) | FIXED: colours darkened |
| Light theme: chart series colours 1.31–3.00:1 on white panels; coloured scenario names below 4.5:1 | Contrast measurement (0.9) | FIXED (1.0): darker equivalents on the light theme, ≥ 4.65:1 (tokens and rendered lines measured) |
| Border tokens below 3:1 against panels (dark 1.28, light 1.41) | Contrast measurement (0.8) | FIXED where 1.4.11 applies (0.9, `ee9b23f`): form-field borders ≥ 3:1 in both themes; panel and table borders are decorative and unchanged |
| Chart descriptions are short titles; chart values need a pointer | Review (0.7) | FIXED (0.9, `79cae2a`): named figures, screen-reader summaries and data tables; automated tests only, VoiceOver not yet (V4) |
| Model Validation crashed the app on the 0.8 real-data records (any user, any browser) | Korean-language page scan (0.8) | FIXED; the route test now covers those pages |
| Storage & Backup, Synchronisation and Provider Comparison capped at a narrow width and left-aligned, leaving the right side empty | Manual check by the tester (M1) | FIXED (`4133066`) |
| WEC timing (OpenWEC, CSV import, WEC race analysis) is not in the sidebar; only small links lead to it | Manual check by the tester (M1) | FIXED (0.9, `7a5620a`): "WEC Timing" under Championships; browser test from the sidebar and the drawer. To be re-checked by the tester (M1, I1) |
| OpenF1 refusals during live F1 sessions looked like app failures ("Failed to fetch") | 0.8 live tests | FIXED (0.9, `bf275de`): the failure is explained; checked against the real lock in Chromium and WebKit (not in real Safari: the lock had ended before that run) |
| Backup description on Storage & Backup still described format v2 | Screenshot review (M1) | FIXED (`4133066`) |
