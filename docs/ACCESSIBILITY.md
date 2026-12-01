# Accessibility

**Accessibility is NOT VERIFIED.** Automated checks pass, but a passing automated check proves only what it tests.
No manual screen-reader review has been done; 0.9 measured contrast on tokens and on rendered form fields, not by eye.

| Check | How | Status |
| --- | --- | --- |
| Accessible names of interactive controls | Automated: every button, link, input and select on the main pages has a name (`e2e/routes.spec.ts`) | TESTED (Chromium, WebKit; Firefox in CI) |
| Form labels | Covered by the accessible-name check; the 0.7 password-change form uses labelled fields | TESTED (automated only) |
| Table semantics | Automated: data tables have captions and column headers with scope (`routes.spec.ts`) | TESTED (automated only) |
| Chart descriptions | Automated: every chart has a title or label (`interaction.spec.ts`, 0.6) | TESTED (presence only, not whether the text helps) |
| Chart values without a pointer (0.9; track map and race replay in 1.0) | Every chart, including the SVG track map and the replay speed trace, is a named figure with a summary read by screen readers (rows, ranges, values not available) and a "Data table" button with the same rows, units and value kinds (`ChartFigure`); `chartData.test.ts`, `e2e/chart-a11y.spec.ts` (table rows equal plotted points, keyboard toggle, Korean) | TESTED (automated only; nobody using a screen reader has judged it) |
| Keyboard navigation | Automated: sidebar by arrow keys and End; glossary popover opens on focus and closes with Escape (`interaction.spec.ts`) | TESTED (automated only) |
| Focus management in dialogs | Automated: the consent dialog opens from the keyboard, Escape closes it and focus returns to its button (`cloud.spec.ts`) | TESTED (automated only) |
| Dialog announcements | Needs a screen reader | NOT PERFORMED |
| Focus visibility | Needs a person | NOT PERFORMED |
| Colour contrast | Tokens in both themes (`npm run a11y:contrast`): text ≥ 4.5:1 (0.8); (0.9) form-field borders ≥ 3:1 on every background (dark 3.45–4.43, light 3.35–4.09), focus outline ≥ 4.68, selected markers ≥ 4.66; (1.0) chart series ≥ 4.65 on the chart panels in both themes (light theme 1.31–3.00 before); panel and table borders decorative (1.15–1.51, 1.4.11 does not apply). Rendered form fields measured with `getComputedStyle` in both themes (`e2e/contrast.spec.ts`: 3.75 dark, 4.09 light; 1.28 and 1.41 before), and rendered chart lines in the light theme (≥ 3:1) | MEASURED (tokens and rendered form fields); visual review NOT PERFORMED; WCAG compliance not claimed |
| VoiceOver on macOS | Manual | NOT PERFORMED |
| VoiceOver on iOS | Manual, needs an iPhone or iPad | NOT PERFORMED |
| Screen-reader navigation (headings, landmarks, tables) | Manual | NOT PERFORMED |

The automated checks run in the offline browser suite (`npm run e2e`) and in CI. 0.8: the manual checklist and its
results, recorded by the person who ran them, are in [SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md).

## Manual checklist (to be run by a person)

Record the device, OS, browser and screen-reader versions, and mark each line PASSED, FAILED or NOT TESTED.

| # | Area | Steps | Expected |
| --- | --- | --- | --- |
| 1 | VoiceOver, macOS (⌘F5) | Rotor › Headings and Landmarks on Home, Storage & Backup, Model Validation, Provider Comparison | One `h1` per page; navigation and main landmarks; sensible heading order |
| 2 | VoiceOver, macOS | Open and close the consent dialog, the delete-dataset dialog and the change-password form | Dialog name read on open; focus stays inside; focus returns on close |
| 3 | VoiceOver, macOS | Read a data table (Model Validation list, Conflict diagnostics) and a chart (WEC lap chart): its figure name and summary, then open its "Data table" | Caption and headers read; chart name and summary read; the table gives the values |
| 4 | VoiceOver, iOS | Same pages with swipe navigation; open the sidebar drawer and close it | Every control reachable and named; drawer announces state |
| 5 | Keyboard only | Tab through Storage & Backup, Synchronisation, Provider Comparison (file input); Safari needs "Press Tab to highlight each item" | Visible focus, logical order, nothing unreachable |
| 6 | Status messages | Import a WEC file; create a backup; trigger a refused FastF1 file | Results and errors announced (`role="status"` / `role="alert"`) |
| 7 | Contrast | Measure body text, muted text, badges and chart lines in the dark and light themes | WCAG 2.2 AA (4.5:1 text, 3:1 large text and graphics) |
| 8 | Zoom and reflow | 200 % zoom and 320 px width on Home, WEC timing, Model Validation | No loss of content; no two-direction scrolling for text |

Status of every line today: NOT TESTED.

## Known gaps

- Chart summaries and data tables (0.9) are tested automatically only; nobody using a screen reader has judged them.
  Tooltips still need a pointer (or Recharts' arrow keys); the values are in the tables.
- Team colours supplied by a provider (race replay, track lines) are drawn as published and are not adjusted for
  contrast; the values they mark are in the data tables.
- Rendered badges and text drawn with opacity were not measured; panel and table borders stay below 3:1 by design
  (decorative separators).
- No manual screen-reader, keyboard-only or zoom review has been done (checklist above: NOT TESTED).
