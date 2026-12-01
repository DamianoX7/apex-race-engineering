# Browser compatibility (APEX 0.6.0)

> Commit hashes and GitHub Actions run numbers in this document refer to the private development repository. They cannot be
> looked up in a public copy made without that history; the stable identifiers are the release version, the model
> versions and the validation record IDs.

Each browser is reported separately. Passing Playwright's WebKit is **not** a Safari result, and automated
accessibility checks are not proof of accessibility.

## Summary

| Browser | Environment | Result (offline suite, 18 tests) |
| --- | --- | --- |
| Chromium 159.0.8154.6 | Playwright 1.65.1; macOS 27.2.1 (development Mac) | 18 PASSED |
| Chromium 159.0.8154.6 | Playwright 1.65.1; Ubuntu 26.04.1 LTS, Node 26.13.1 (GitHub Actions) | 18 PASSED (run 44547175994); final run below |
| Firefox 159.0 | Playwright 1.65.1; Ubuntu 26.04.1 LTS (GitHub Actions) | 18 PASSED (run 44547175994); final run below. Earlier: 17/17 PASSED (run 44542809460); 16 PASSED, 1 FAILED, 1 not run (run 44545135745, a translation bug since fixed) |
| Firefox | macOS 27.2.1 (development Mac) | NOT PERFORMED: can't launch (below) |
| WebKit 27.2 | Playwright 1.65.1; macOS 27.2.1 | 18 PASSED |
| WebKit 27.2 | Playwright 1.65.1; Ubuntu 26.04.1 LTS (GitHub Actions) | 18 PASSED (run 44547175994); final run below |
| Safari on macOS | — | **NOT VERIFIED** (manual checklist below not yet run) |
| Safari on iOS | — | **NOT VERIFIED** |

Run history and the failures CI found are in `docs/TESTING.md` (0.6.0 section).

### Final CI run

GitHub Actions run 44547556662 on the last code commit (b48c510), Ubuntu 26.04.1 LTS, Node 26.13.1, Playwright 1.65.1:
unit tests 136 PASSED; Playwright 54 PASSED (Chromium 159.0.8154.6: 18, Firefox 159.0: 18, WebKit 27.2: 18), 0 FAILED,
0 SKIPPED. The documentation-only commit after it (273f570, run 44549130372) gave the same result.

### Firefox on the development Mac

Playwright's Firefox build exits at startup with "Could not find profile folder." on macOS 27.2.1 (investigated in
0.5.0, cause not found). As the 0.6.0 specification asks, Firefox is run in a supported environment instead: the
`Browser tests` GitHub Actions workflow (`.github/workflows/browsers.yml`) on `ubuntu-latest` in a private repository.

## What the automated browser suite covers

`npm run e2e` (or the CI workflow) builds the app and runs `e2e/` with the public data APIs blocked; the cloud test
uses a local APEX server started by `playwright.config.ts` with an in-memory database and a synthetic account.

- Every route (42 URLs, incl. the new storage, synchronisation and model validation pages and the F1 pit-stop tab):
  no uncaught errors, no horizontal overflow at 1280 px.
- Responsive layout on 16 pages at 390, 768, 1280 and 1920 px: no horizontal overflow; sidebar from 1024 px, drawer
  with Escape below.
- Accessible names for every visible button, link and field on 12 pages; table captions and scoped column headers;
  a description on every chart (found missing and fixed in 0.6); dialog focus moves into the dialog and returns to
  the control that opened it (WebKit didn't restore it; fixed by restoring focus explicitly).
- Keyboard: sidebar arrow keys, glossary focus/Escape, dialog Escape.
- CSV upload, report creation and reproduction, backup download and restore, damaged-backup refusal, report language.
- Storage: refused write reported; LOCAL ONLY default; consent before upload; cloud backup inspect-before-restore;
  synchronisation to a second browser context; reproduction there; account deletion keeping local data.
- Strategy calculations (F1 manual parameters, WEC synthetic inputs; a typed WEC duration kept when the event data
  arrives late — a bug found by the Linux WebKit run).

Not covered automatically: printing, real file-system download dialogs, screen readers, colour contrast, touch
gestures, real devices.

## Manual Safari checklist (macOS and iOS)

Run on real Safari (not WebKit), record the hardware, OS and Safari version, and mark each line PASSED / FAILED /
NOT TESTED. Status of every line today: **NOT TESTED**.

| # | Area | Steps | Expected |
| --- | --- | --- | --- |
| 1 | Navigation | Open every sidebar entry; use Back/Forward; open a deep link (`#/tools/strategy?c=wec&season=2026&round=1`) | Correct page each time; no blank screens |
| 2 | Layout | Check Home, Storage & Backup, Model Validation, WEC timing at full width, half width and (iOS) portrait/landscape | No horizontal scrolling, nothing clipped |
| 3 | Sidebar | macOS: collapse/expand. iOS: open the drawer, close with the button and by choosing a page | Drawer opens and closes; focus stays usable |
| 4 | CSV upload | WEC timing → import `e2e/fixtures/synthetic-timing.csv` (iOS: from Files) | Preview, mapping, VALID result |
| 5 | File downloads | Storage & Backup → Complete backup; a report's “Original” export | File saved (iOS: share sheet / Files); JSON opens |
| 6 | IndexedDB | Import a file, reload, close and reopen Safari | Dataset still listed |
| 7 | Backup and restore | Restore the downloaded backup into a private window | Preview with checksum verified; restore works |
| 8 | Report generation | Create a WEC timing report; Reproduce | IDENTICAL |
| 9 | Charts | Telemetry (live data), WEC lap chart, strategy gap chart | Rendered, tooltips work (iOS: tap) |
| 10 | Dialogs | Delete-dataset dialog, consent dialog, glossary popover | Open, focus inside, Escape/close returns focus |
| 11 | Keyboard (macOS) | Tab through Storage & Backup; enable “Press Tab to highlight each item” in Safari settings first | Visible focus, logical order |
| 12 | Storage persistence | Storage & Backup → request persistent storage; check the reported usage | Status shown truthfully |
| 13 | Online/offline | Sync mode with a server; switch to offline (macOS: Network Link Conditioner / iOS: airplane mode); edit a report; go online | “Server unreachable”, pending items, resumes |
| 14 | VoiceOver (macOS, iOS) | Navigate headings and landmarks on Storage & Backup and Model Validation; open and close a dialog; read a table and a chart description | Names, roles and announcements make sense |

Real Safari automation (`safaridriver`) needs `sudo safaridriver --enable` and “Allow Remote Automation”; it was not
enabled for 0.6.0, so nothing above was run automatically.

## Accessibility status

| Check | How | Result |
| --- | --- | --- |
| Accessible names, labels | Automated (12 pages, 3 engines) | See TESTING.md |
| Table semantics | Automated (captions, scoped headers) | One missing caption found and fixed |
| Chart descriptions | Automated (every Recharts chart needs a title) | Missing everywhere before 0.6; all 18 charts now have one |
| Dialog focus management | Automated (consent dialog) | WebKit did not restore focus; fixed |
| Keyboard navigation | Automated (sidebar, glossary, dialogs) | Passed |
| Focus visibility, colour contrast, screen-reader announcements | Not automated | **NOT VERIFIED** |
| VoiceOver | Manual checklist | **NOT VERIFIED** |
