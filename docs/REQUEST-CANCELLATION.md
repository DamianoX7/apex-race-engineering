# API request cancellation (APEX 0.8.0)

Before 0.8, leaving a page did not cancel its queued API requests: they ran to the end, were cached, and could delay
the next page by up to the provider's rate limit (OpenF1: 30 requests per minute). A slow answer to an earlier input
could also replace a newer one. 0.8 cancels what nobody needs any more and never lets an outdated answer reach the
screen.

| | Status |
| --- | --- |
| Implementation completed | Shared, reference-counted requests; page scopes; `useAsync` signals: DONE |
| Automated tests passed | `fetcher.test.ts`, `e2e/cancellation.spec.ts` (page navigation, quick season switch; Chromium and WebKit locally, Firefox in CI): PASS |
| Real-data validation completed | Not applicable |
| Manual verification completed | Part of the manual checklist ([SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md)) |

## Design (`src/lib/fetcher.ts`, `src/lib/useAsync.ts`, `src/app/router.ts`)

**One request per resource, shared.** Each provider client keeps one entry per path: the promise, an
`AbortController`, a count of callers and whether it finished. A caller passes its `AbortSignal`; when that signal
aborts, the caller leaves. The request itself is aborted only when the **last** caller leaves before it finished; a
finished answer stays cached. Asking again after an abort starts a new request.

**Queue and rate limits.** Requests wait for a slot (spacing, per-window limits, maximum in flight). A request whose
callers have all left is dropped from the queue before it is sent and does not count against the limits. An aborted
fetch frees its slot.

**Page scopes.** A request made without its own signal belongs to the page that made it. When the route path changes,
the old page's scope is aborted after 500 ms: requests the new page also asks for gain a caller in that time and keep
running; the rest are dropped or aborted.

**`useAsync(fn, deps)`.** Each run gets a signal that aborts when the deps change or the component unmounts. An
outdated run never writes its data or error. If a run fails only because a shared request was aborted by others, it
retries once.

**Not failures.** A cancellation is not a network failure: it is not reported to the source-status indicator and
shows no error. Real failures (HTTP errors, network errors) are reported as before.

**OpenWEC** (not in the default build in 1.0, see [OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)): when enabled, loading a session shows
progress per car with **Cancel**, and a cancelled load stores nothing.

## Verification

| Requirement | Test | Result |
| --- | --- | --- |
| Cancellation during page navigation | `fetcher.test.ts`: leaving a page cancels what only it needed; a request the next page also asked for keeps running. `e2e/cancellation.spec.ts`: leaving an F1 session page sends nothing more from it after the grace period, and the next page is not held up | PASS |
| Stale responses cannot overwrite current results | `e2e/cancellation.spec.ts`: switching the season 2025 → 2024 quickly; the slower 2025 answer (1.5 s) never replaces the 2024 sessions. `useAsync` ignores outdated runs | PASS |
| Cancelled requests do not leave the UI in an incorrect state | `fetcher.test.ts`: a cancelled queued request is never sent and is not recorded as a source failure; no console errors in any browser test | PASS |
| Real failures still reported | `fetcher.test.ts`: real failures are still failures; `e2e/openf1-errors.spec.ts`: each kind of failure is explained | PASS |

The browser tests use mocked, synthetic API answers with delays, so cancellation and stale answers are observable.

## Limitations

- Aborting a fetch stops the browser from waiting; the provider may still process the request.
- Calculations already running (all under 0.2 s at measured sizes) and IndexedDB writes are not interrupted.
- The 500 ms grace period is a fixed choice; a page that asks for a shared resource later than that starts it again.
- OpenF1 locks all unauthenticated access during live F1 sessions; its 401 answer has no CORS headers, so the browser
  sees a network failure ("Failed to fetch"), not a cancellation.
