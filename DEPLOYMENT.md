# Deploying APEX Engineering

**Only the [public website](docs/PUBLIC-SITE.md) is hosted** (<https://damianox7.github.io/apex-race-engineering/>): a separate
build without F1 data. **Do not host the normal build publicly.** Its F1 pages load F1 data in every visitor's browser.
Formula 1's guidelines do not allow its timing data in apps or on public educational sites, and OpenF1's free tier is
labelled "Personal use" ([docs/DATA-SOURCES.md](docs/DATA-SOURCES.md#formula-1s-guidelines)). Hosting the normal
build needs their permission. The steps below are for private use, or for hosting with permission.

## Build

```bash
npm ci
npm test           # unit and integration tests (node --test, Node 26+ for TypeScript type stripping)
npm run lint       # oxlint
npm run e2e        # Playwright browser tests (install browsers once: npx playwright install chromium firefox webkit)
npm run build      # typecheck + production build into dist/
npm run preview    # serve dist/ locally on http://localhost:4173
```

`dist/` is a fully static site. The Vite `base` is `./` and routing uses the URL hash, so it works from any path
(for example `https://<user>.github.io/<repo>/`) without server rewrites.

## Environment

The static site needs no environment variables, secrets or API keys. All data sources are public and called from the browser:

| Source | Use | Notes |
| --- | --- | --- |
| OpenF1 (`api.openf1.org`) | F1 timing, telemetry, positions | Free tier is historical only, 3 req/s and 30 req/min per IP; CORS allowed |
| Jolpica F1 (`api.jolpi.ca`) | Results, standings, laps, pit stops | 4 req/s burst, 500 req/h |
| MultiViewer (`api.multiviewer.app`) | Corner positions, pit-loss estimates | Unofficial |
| `public/data/wec/*.json` | WEC calendar, entries, classifications, standings | Snapshot of Wikipedia (CC BY-SA 4.0), rebuilt with `npm run data:wec`; article revisions are listed in the app |

**Build flag `VITE_OPENWEC` (leave unset).** The default build does not include the OpenWEC integration. Leave the flag
unset for every deployment: OpenWEC's written terms keep laps, stints and race control for the API key holder's own
analysis, never for anonymous visitors. A build with `VITE_OPENWEC=1` includes the integration but cannot load its data:
only the local dev server adds the key. `OPENWEC_API_KEY` belongs only in the `.env` file of your own computer, never on
a server ([docs/OPENWEC-PROVIDER.md](docs/OPENWEC-PROVIDER.md)).

**Data terms.** Jolpica licenses its data CC BY-NC-SA 4.0; OpenF1 states CC BY-NC-SA 4.0 for its site and project and
limits its data to non-commercial use, without saying whether the licence covers the data. Both are for non-commercial
use only; other uses need the providers' permission, and Formula 1's guidelines apply as well
([docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)).

If the site is served with a Content-Security-Policy, allow `connect-src` to the three API hosts above. The fonts are
served from the site itself (`public/fonts/`), so `style-src` and `font-src` need only `'self'`.

## Hosting options

With the permission described at the top, any static host works (GitHub Pages, Netlify, Cloudflare Pages, S3). No workflow
deploys the normal build. The only deployment workflow, `.github/workflows/site.yml`, is started by hand and deploys
the website build.

## Optional cloud server (not deployed)

`server/` is a separate Node 26+ process (built-ins and SQLite only) for cloud backup and synchronisation. GitHub Pages
can't run it. Requirements and environment variables are in `docs/CLOUD-SECURITY.md` (HTTPS proxy, persistent disk,
`APEX_ALLOWED_ORIGINS`, `APEX_REQUIRE_HTTPS`, `APEX_TRUST_PROXY`, `APEX_DB`). If a server is deployed, add its origin to
the site's Content-Security-Policy `connect-src`. Without a server, the site works in LOCAL ONLY mode.

## CI

`.github/workflows/browsers.yml` runs unit tests, lint, build and the Playwright suite (Chromium, Firefox, WebKit) on
`ubuntu-latest` for pushes to `main` and `release-*`, for pull requests, and when started by hand. It deploys nothing. `site.yml` deploys the public website
([docs/PUBLIC-SITE.md](docs/PUBLIC-SITE.md)).

## Storage limitations (tell users)

- By default datasets, reports, configurations and preferences live only in the visitor's browser (IndexedDB and localStorage).
- Without an APEX cloud server nothing is synchronised or backed up server-side; clearing site data, private browsing or browser eviction deletes it.
- Storage & Backup in the app shows usage, can request persistent storage, exports/imports versioned JSON backups and, with a server, offers cloud backup and synchronisation.

## Known limitations

- WEC timing CSV import is untested with a genuine Al Kamel export (see `docs/WEC-CSV-COMPATIBILITY.md`).
- No WEC telemetry or car positions exist in public sources; those views show an unavailable state.
- F1 lap and pit-stop source comparisons are possible only for Grand Prix races (Jolpica coverage).
- F1 classifications are provisional live-timing results; later penalties can be missing.
- Strategy models are deterministic scenario tools with no confidence estimates.
- Corner Analysis, Driver Comparison and the Performance Index need car telemetry and work for F1 only; MultiViewer corner positions are unofficial, OpenF1 car data is ~3.7 Hz and its brake channel is on/off.
- The Driver Performance index is only computed for drivers of the same car; other indexes include driver and car effects.
- PDF export uses the browser print dialog; print output was verified in Chrome (headless) only.
- Browser tests run in Chromium and WebKit locally and in Chromium, Firefox and WebKit on Linux CI (Playwright's WebKit is the Safari engine, not Safari itself; see docs/BROWSER-COMPATIBILITY.md).
- Cloud backup and synchronisation need a deployed APEX cloud server; none is deployed. Real Safari (macOS, iOS) is not verified.
