# Contributing

Thank you for looking. APEX is a portfolio project, so changes are reviewed for analytical correctness first.

## Before opening a pull request

```bash
npm test && npm run typecheck && npm run lint && npm run build
npm run e2e        # Chromium, Firefox, WebKit; public APIs blocked
```

## Rules the code relies on

- **Every calculation has a model entry** in `src/analysis/models.ts` with version, inputs, assumptions, method,
  limitations and a validation entry. Change the version whenever the maths changes; reports record the versions they
  used. `npm run docs:models` regenerates `docs/MODEL-VALIDATION-REPORT.md` (a test fails if you forget). When a
  formula in `docs/ALGORITHMS.md` changes, update its worked example: `src/analysis/algorithmExamples.test.ts`
  recomputes every example.
- **Statuses follow evidence.** VERIFIED and VALIDATED WITH LIMITATIONS need a passing real-data record, VALIDATION
  FAILED a failing one (`private/data/real-validation.json` in the development repository, appended by
  `npm run validation:*`, never edited; its public index `src/data/real-validation-public.json` is written by
  `npm run docs:models`). Write the
  pass rule into the script and commit it before running it. Unit tests never validate a model.
- **Label every value**: measured, derived, estimated, statistical or simulated; show missing data as missing, never
  as zero.
- **F1 and WEC stay separate**: shared tools take the championship from the route; WEC code never reads F1 data.
- **The public website has no F1 data** ([docs/PUBLIC-SITE.md](docs/PUBLIC-SITE.md)): leave a new page that needs F1 data
  out of it (`src/App.tsx` and `src/app/nav.ts`), use `useParams` or `selectedChampionship` for shared pages, add the
  page to `e2e/site.spec.ts`, and run `npm run e2e:site`.
- **User-facing text** goes through `t()`/`tx()`; add the Korean string to `src/i18n/ko.ts`, keyed by the English.
- **Documentation follows the code**: the demonstrations in `docs/REPRODUCING.md` are checked by `e2e/demo.spec.ts`
  (offline) and `e2e/live.spec.ts` (real APIs); after a dependency change run `npm run docs:notices` to regenerate
  `THIRD_PARTY_NOTICES.md` (a test fails if it is stale).
- **Data terms**: no data behind a login, paywall or subscription; OpenWEC only through the local dev server with
  your own key (tests answer it with synthetic data), and no result computed from it without the owner's agreement and its
  [attribution](DATA_ATTRIBUTION.md#other-sources); no raw
  provider responses, no measured figures or screenshots made from F1 data, and no Formula 1 audio, images or logos
  ([DATA_ATTRIBUTION.md](DATA_ATTRIBUTION.md)); no secrets or personal data.

## Reporting problems

Use the issue templates. For a security problem, see [SECURITY.md](SECURITY.md).
