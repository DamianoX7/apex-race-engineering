# Architecture

APEX is a single-page application that runs entirely in the browser. It reads public motorsport data at run time,
analyses it with pure, versioned model functions and stores what the user keeps (datasets, reports, configurations)
in the browser's IndexedDB. An optional self-hosted server can back up and synchronise that data; it is off by default
and not deployed.

```mermaid
flowchart LR
  subgraph Sources["Data sources (read at run time)"]
    OF1["OpenF1<br/>timing, telemetry"]
    JOL["Jolpica F1<br/>results, laps, pit stops"]
    MV["MultiViewer<br/>corner positions"]
    WIKI["WEC snapshot<br/>(Wikipedia, built offline)"]
    CSV["WEC timing CSV<br/>(imported by the user)"]
    FF1["FastF1 export JSON<br/>(user's own script, imported)"]
    OWEC["OpenWEC API<br/>(local dev server only,<br/>which adds the owner's key)"]
  end
  subgraph App["Browser application"]
    LIB["lib/fetcher<br/>rate limits, sharing,<br/>cancellation, status"]
    DATA["data/<br/>f1 · wec · datasets · reports"]
    AN["analysis/<br/>pure, versioned models"]
    UI["pages · components<br/>charts with data tables"]
    ST["storage/<br/>IndexedDB, migrations,<br/>backups, sync"]
  end
  SRV["server/ (optional)<br/>backup and sync"]
  OF1 & JOL & MV --> LIB --> DATA
  OWEC -.-> LIB
  WIKI --> DATA
  CSV & FF1 --> DATA
  DATA --> AN --> UI
  DATA <--> ST
  ST <-.-> SRV
```

## Application map

| Area | Routes | What it is |
| --- | --- | --- |
| Overview | `/` | Command centre: what APEX is, F1 and WEC summaries, model validation counts, stored data, limitations |
| F1 environment | `/f1` (overview, drivers, constructors), `/f1/session/:key` (results, pit stops, replay) | Standings, results and sessions from Jolpica and OpenF1 |
| WEC environment | `/wec` (classification, entries, standings), `/wec/timing` | Calendars, entries and classifications from the Wikipedia snapshot; stint, driver, pit and caution analysis of imported timing files |
| Engineering tools | `/tools/telemetry`, `laps`, `track`, `corners`, `tyres`, `driver-style`, `strategy`, `index`; `/analysis/history` | Shared tools; the championship comes from the URL, and a tool without data or a model for it says so |
| Validation | `/validation`, `/validation/models`, `/compare`, `/compare/providers`, `/documentation/models`, `/configs` | Data checks, model status and evidence, source and provider comparison, model documentation, saved configurations |
| Reports | `/reports` | Saved engineering reports, reproduction, PDF, CSV and JSON export |
| Library | `/library/archive`, `circuits`, `drivers`, `teams` | Historical seasons and databases |
| System | `/settings`, `/settings/storage`, `/settings/sync`, `/about` | Theme and units, storage and backup, optional synchronisation, sources and licences |

## Layers

| Layer | Folder | Responsibility | Rules |
| --- | --- | --- | --- |
| Shell and routing | `src/app/` | Layout, sidebar, hash router, theme, data-status bar | Routes keep selector state in the URL, so analyses can be bookmarked and linked from reports |
| Pages | `src/pages/` (`f1/`, `wec/`, `tools/`) | One screen each: F1 and WEC environments, engineering tools, validation, reports, storage | Pages load data, call models, render; no calculations of their own beyond formatting |
| Components | `src/components/` | Shared UI: panels, tables, charts (`ChartFigure`), provenance and status badges, report controls | Championship-agnostic: render what they are given |
| Analysis | `src/analysis/` | Models and checks: lap statistics, tyres, corners, comparisons, validation of imports, the model registry | Pure functions, unit-tested; every calculation has an entry in `models.ts` with version and validation status |
| Data | `src/data/` (`f1/`, `wec/`, `sources/`) | Provider clients, adapters into APEX structures, dataset registry, reports and reproduction | Originals kept unchanged; processed copies are versioned transformations |
| Library | `src/lib/` | Fetching, provider-failure classification, statistics, units, telemetry geometry, strategy simulation, formatting | No UI, no storage |
| Translation | `src/i18n/` | English and Korean; Korean strings keyed by the English text | Every user-facing string goes through `t()` |
| Storage | `src/storage/` | IndexedDB stores, schema migrations, integrity checks, cloud sync protocol | Never deletes user data on failure; every migration keeps a verified backup first |
| Server (optional) | `server/` | Accounts, versioned records, backups, quotas, audit; Node built-ins and `node:sqlite` | Not deployed; local only unless the user configures it |
| Scripts | `scripts/` | Real-data validation runs, WEC snapshot build, contrast measurement, report generation, Safari automation | Network results cached locally; records hold derived metrics and dataset hashes |

## F1 and WEC: shared infrastructure, separate rules

The two championships have different data, different rules and different questions. They share the infrastructure
(fetching, storage, charts, reports, statistics) but never each other's data or rules:

- **Separate environments.** `/f1/*` and `/wec/*` are separate page trees with their own data modules
  (`src/data/f1/`, `src/data/wec/`). `championshipOf(route)` decides the context of shared tools from the URL.
- **Separate data models.** F1 uses OpenF1 sessions, laps and car data (`Lap`, `Session`, car samples); WEC uses a
  timing-lap structure (`TimingLap`: car, driver, lap, sectors, pit crossings, flags) built from imported files.
- **No cross-use.** WEC tools accept only WEC files (`wecTimingDatasets`, unit-tested to exclude F1 snapshots and
  invalid files); classes (Hypercar, LMGT3) are only compared within their own class; standings and results are never
  mixed.
- **Shared tools, explicit context.** Strategy, tyres, corners and the performance index take a championship
  parameter; a tool without a model for that championship says so (for example, no WEC telemetry exists).

## Data ingestion and normalisation

```mermaid
sequenceDiagram
  participant P as Page
  participant F as lib/fetcher
  participant S as Provider API
  participant R as Status registry
  P->>F: get(path, signal)
  F->>F: share an in-flight request for the same path
  F->>F: wait for a slot (spacing, windows, max in flight)
  F->>S: fetch
  alt answer 2xx
    S-->>F: JSON
    F->>R: source responding
    F-->>P: data
  else refused, failed or 429
    F->>R: source error
    F-->>P: error with source, status and provider message
    P->>P: ProviderFailure explains it (live lock, auth, rate limit, server, network)
  end
```

- **Per-provider limits** follow the published free tiers (OpenF1 3/s and 30/min, Jolpica 4/s and 500/h).
- **Request sharing and cancellation:** one request per path, reference-counted; leaving a page cancels what only it
  needed after a 500 ms grace period; outdated answers never replace current ones (`useAsync`).
- **Provider failures** are classified (`src/lib/providerFailure.ts`). OpenF1 refuses unauthenticated requests during
  live sessions with an answer the browser cannot read; APEX calls that a likely live-session restriction only when
  the host answered a no-cors check and an F1 session is scheduled (OpenF1's live window: 30 min before the start to
  30 min after the end).
- **Imported files:** WEC timing CSV is decoded (byte-order mark, strict UTF-8 or Windows-1252), split quote-aware,
  mapped to columns, validated (`src/analysis/validation.ts`) and stored twice: the original bytes, unchanged and
  content-addressed by SHA-256, and a processed copy made by a named, versioned parser.
- **WEC snapshot:** `scripts/fetch-wec.ts` builds `public/data/wec/*.json` from Wikipedia with the article revisions
  recorded; the app shows them.
- **FastF1 export:** `scripts/fastf1/export.py` (run by the user, who needs an F1TV subscription for the data) writes a
  JSON file that the Provider Comparison page imports and compares with OpenF1; only a synthetic export is in the
  repository.
- **Public website (separate build):** `npm run build:site` sets `SITE` (`src/lib/site.ts`). The F1-only pages are left
  out, shared pages show WEC, `createClient` refuses every provider request, and a policy in the page lets the browser
  connect to the website's own address only ([PUBLIC-SITE.md](PUBLIC-SITE.md)).
- **OpenWEC (optional module):** APEX's own OpenWEC client and panel (`src/data/wec/openwec.ts`,
  `src/components/wec/OpenWec.tsx`) are built in only when `VITE_OPENWEC=1` is set: `vite.config.ts` turns the flag
  into the build-time constant `__APEX_OPENWEC__`, and the WEC Timing page imports the panel lazily behind it, so the
  default build contains no OpenWEC code (`src/data/wec/openwecInfo.ts` keeps only the switch, the attribution and
  the check for stored sessions). The client asks its own origin (`/openwec/…`), and only the local dev server passes
  that on: `scripts/openwec-proxy.ts` adds the key to APEX's own requests from the same computer, so the key never
  reaches the browser and no deployed copy can load OpenWEC data ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)).

## Model layer

`src/analysis/models.ts` is the registry: every model has an id, version, inputs, assumptions, method, limitations,
unsupported conditions and a validation entry (status, intended use, reference, methodology, components). A test
enforces that every status that claims a real-data result points to a recorded comparison
(`src/data/real-validation-public.json`, the public index of the records) with that result. When a model's maths changes its version changes; reports record
the versions they used, and runners keep earlier versions where a report needs them to reproduce
(`src/analysis/runners.ts`). The consolidated report is generated from this registry
([MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md)).

## Validation framework

```mermaid
flowchart LR
  IN["Imported or fetched data"] --> DC["Data checks<br/>analysis/validation.ts,<br/>telemetryQuality.ts"]
  DC --> MOD["Models<br/>analysis/*, lib/strategy.ts"]
  SCR["Validation scripts<br/>scripts/validate-*.ts"] --> REC["Real-data records<br/>public index: data/real-validation-public.json"]
  MOD --- REG["Registry<br/>analysis/models.ts"]
  REC --> REG
  REG --> PAGE["Model Validation page"]
  REG --> DOC["Generated report<br/>docs/MODEL-VALIDATION-REPORT.md"]
  UT["Unit tests"] -.->|"a claimed status needs a matching record"| REG
```

- **Data checks** run before any analysis: imported files are validated (`src/analysis/validation.ts`; the checks are
  listed in [DATA-PROVENANCE.md](DATA-PROVENANCE.md)) and invalid files never reach the analysis tools; telemetry
  quality is checked per lap (`src/analysis/telemetryQuality.ts`) and a failed check refuses the metric.
- **Model statuses** live in the registry. Only a recorded comparison with an independent reference can make a model
  VERIFIED, VALIDATED WITH LIMITATIONS or VALIDATION FAILED; `models.test.ts` enforces this.
- **Real-data records** are appended by `npm run validation:*` scripts whose pass rules are committed before the run;
  each holds the dataset's SHA-256, the rule, the result and the commit.
- **Implementation-test runs** are recorded by `npm run validation:record` (`src/data/validation-runs.json`).
- **The generated report** and the in-app Model Validation page read the same registry; a unit test fails when the
  report differs from it.

## Storage

| Store | Content |
| --- | --- |
| `datasets` (IndexedDB) | `orig:<sha256>` original bytes (large ones in parts), `proc:<sha256>` processed copy, `meta:<sha256>` provenance and validation |
| Records (IndexedDB, schema 3) | Reports and analysis configurations, versioned |
| `localStorage` | Small items only: preferences (theme, language, units, sidebar), schema and migration markers, last backup and integrity-check times, cloud settings and sync state, and quarantined copies of unreadable entries |

Migrations run once, after a verified backup, with read-back comparison and rollback
([INDEXEDDB-MIGRATION.md](INDEXEDDB-MIGRATION.md)). Backups are streamed NDJSON (format v3) with chunked originals, a
manifest of fingerprints and a hash chain ([BACKUP-MEMORY.md](BACKUP-MEMORY.md), [STORAGE-ARCHITECTURE.md](STORAGE-ARCHITECTURE.md)).

## Optional cloud server

`server/` (Node built-ins and `node:sqlite`) offers accounts (scrypt password hashes), sessions (an HttpOnly cookie on
the same origin, or a token kept in page memory across sites), versioned records, backups, quotas and an audit log,
behind a strict Content-Security-Policy. The app stays LOCAL ONLY until the user signs in and consents to an upload.
It is tested locally and not deployed ([CLOUD-SECURITY.md](CLOUD-SECURITY.md),
[SYNC-CONFLICT-RESOLUTION.md](SYNC-CONFLICT-RESOLUTION.md)).

## Visualisation

Charts use Recharts inside `ChartFigure`: each chart is a named figure with a screen-reader summary (rows, ranges,
values not available) and a data table built from the same rows. Units and value kinds (measured, derived, estimated,
statistical, simulated) are in the column headers. The track map and race replay are SVG.

## Reporting and reproducibility

A report freezes an analysis: input snapshot (SHA-256 fingerprint of the dataset), configuration, model versions,
output values, findings labelled by kind, tables and charts. *Reproduce* re-runs the stored data with the recorded
model versions; *Re-run* fetches the source again and says whether the data changed; *Compare* attributes differences
to data, configuration or methods. Reports print to PDF and export as CSV or JSON (`src/data/reports.ts`,
`src/data/reproduce.ts`).

## Testing

| Level | Tooling | What it covers |
| --- | --- | --- |
| Unit and integration | `node --test` (`npm test`) | Models with known answers, the documented examples (`algorithmExamples.test.ts`), adapters, storage and migrations, sync protocol, server, scripts, the generated report against its source, public-repository checks |
| Browser (offline) | Playwright, Chromium and WebKit locally, plus Firefox in CI | Every route, layout widths, accessibility checks, imports, backups, cancellation, provider failures, and that the default build contains no OpenWEC code; public APIs blocked or answered by the test |
| Browser (OpenWEC build) | Playwright, `npm run e2e:openwec` | The `VITE_OPENWEC=1` build with synthetic OpenWEC answers only: loading, cancellation, on-demand loading; no response comes from a server |
| Browser (live) | Playwright, one worker, tests 60 s apart | A few F1 workflows against the real public APIs (OpenF1, Jolpica, MultiViewer) |
| Real Safari | WebDriver scripts (`npm run e2e:safari`) | Routes, sessions, storage and large datasets in the Safari app (not Playwright's WebKit) |
| Real data | `npm run validation:*` | Recorded comparisons with independent references, rules fixed before the run |

The GitHub Actions workflow (`.github/workflows/browsers.yml`) runs the unit tests, lint, build, the offline suite in
Chromium, Firefox and WebKit, the 120 MB backup test and the OpenWEC-build tests; it deploys nothing. Details:
[TESTING.md](TESTING.md).
