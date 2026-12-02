# Public website

<https://damianox7.github.io/apex-race-engineering/> is APEX **without F1 data**. It is a separate build. The normal build loads F1 data and must not be hosted
publicly ([DEPLOYMENT.md](../DEPLOYMENT.md)).

## What is on it

| Part | On the website |
| --- | --- |
| WEC calendars, entries, classifications and standings | Yes: the Wikipedia snapshot (CC BY-SA 4.0), credited on every page |
| WEC timing, lap, stint, pit-stop and caution analysis | Yes: of a timing file you import, which stays in your browser, or of the **synthetic** example (invented cars, drivers and times) |
| WEC strategy, reports, model documentation and validation | Yes. Documentation pages describe all of APEX, including its F1 models, but load no F1 data |
| F1 pages and tools | No: their addresses show a notice with the reason |
| OpenWEC, cloud backup and synchronisation | No |

## How F1 data is kept out

Each layer works on its own (`VITE_SITE=1` sets `SITE` in `src/lib/site.ts`):

1. **Pages.** The F1-only pages are left out of the build (`src/App.tsx`, `src/app/nav.ts`). Shared pages always show
   WEC, even if their address asks for F1 (`selectedChampionship` in `src/app/router.ts`).
2. **Requests.** `createClient` (`src/lib/fetcher.ts`) refuses every provider request. The only check that does not use
   it, whether OpenF1 can be reached (`src/lib/providerFailure.ts`), is off.
3. **Browser.** A Content-Security-Policy in the page (`vite.config.ts`) allows connections to the website's own address
   only, so the browser refuses any other data request.

`src/lib/site.test.ts` checks the second layer. `npm run e2e:site` serves the build under the path GitHub Pages uses and
opens the pages, also with addresses that ask for F1 data. It fails if anything is requested from another address or
refused by the policy. Other tests check that the browser refuses each data provider, that the example works and that
every page has its credits.

## Names and rights

The WEC data comes from Wikipedia, not from the websites of the FIA WEC or the ACO. The ACO's
[terms](https://www.24h-lemans.com/en/general-terms) (read on 2026-12-01) protect the content of its app and websites.
They also say that "24H LE MANS", "LE MANS" and "24" are its registered trademarks and that "any representation and/or
reproduction and/or exploitation and/or use, in whole or in part, of these trademarks, of any kind and on any medium
whatsoever, is totally prohibited". The website uses championship and event names only to identify what the data
describes. It has no logos, and no championship or event name in its name or address. These terms have no rule on
results or timing data like Formula 1's. No other FIA WEC policy on them was found, and its own terms page could not be
opened. This is not legal advice.

The home page also shows the notice that Formula 1's guidelines ask unofficial websites for
([DATA-SOURCES.md](DATA-SOURCES.md#formula-1s-guidelines)).

## Build, test and deploy

```bash
npm run build:site    # into dist-site/
npm run build         # the browser tests also serve the normal build
npm run e2e:site      # builds the website again and tests it in Chromium, Firefox and WebKit
```

`.github/workflows/site.yml` deploys the website. It is started by hand, runs only in the public repository, and uploads
the `dist-site/` that has just passed its tests. After deploying, it runs the same website tests against the live address
in Chromium, Firefox and WebKit (`APEX_SITE_URL=<address> npx playwright test --project=site-chromium` does the same
locally; the check of the local build files is skipped). Never host `dist/`: `scripts/public-check.test.ts` fails if a workflow
could deploy anything else. GitHub Pages serves the website; APEX has no analytics or accounts there, and imported files
and reports stay in the visitor's browser.
