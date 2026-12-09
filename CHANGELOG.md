# Changelog

All versions were developed in November 2026. Detailed reports of the development versions are kept in the private
development repository; this file summarises what each version added.

## Unreleased (2026-12-02)

- **OpenWEC validation results published** (owner's decision), under OpenWEC's written terms of 2026-12-01 and with its
  attribution: the six validation records of 0.8–0.9 (lap completeness 314 of 314 cars, race-time sums 251 of 277 cars
  within 1 s, stint boundaries 4,330 of 4,330) and the race-time investigation, with computed differences only. The
  model statuses return to what that evidence shows: `openwec-adapter` VALIDATION FAILED, `wec-stints` VALIDATED WITH
  LIMITATIONS. No OpenWEC data or response is included, and the default build still makes no OpenWEC requests.
- **Jolpica F1's written permission (2026-12-05):** the jolpica-f1 team confirmed that use on this portfolio counts as
  non-commercial, under its standard terms ([DATA_ATTRIBUTION.md](DATA_ATTRIBUTION.md#openf1-and-jolpica-f1)). The F1
  pages' source notes for Jolpica now read "F1 data provided by jolpica-f1", the wording the team suggested. The public
  website still loads no F1 data: Formula 1's own permission is a separate question.

## 1.0.0 — portfolio release

- **Data rights:** every source's terms reviewed ([docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)). OpenWEC's licensing
  statements conflict (API description: proprietary; SDK README: MIT) and no written permission has been obtained, so
  APEX makes no OpenWEC requests: its scripts are removed, no OpenWEC-derived data or result is included, and the two
  models that depended on it are marked DATA NOT AVAILABLE. APEX's own integration code stays and is loaded only by
  builds made with `VITE_OPENWEC=1`; the default build contains none of it (earlier 1.0 builds bundled it unused).
- **OpenWEC's written terms (2026-12-01, after the entry above):** results computed from its data may be published with
  its attribution, its raw responses may not, and laps, stints and race control are for the key holder's own analysis.
  The attribution now appears with OpenWEC data and in reports (page, print, CSV, JSON; CSV exports list every report's
  sources). OpenWEC loads only through the local dev server, which adds the key, and the APEX server's temporary
  OpenWEC exception is gone. The default build still contains no OpenWEC code, and no OpenWEC result is included.
- **Publication review (2026-12-01):** terms read again, and Formula 1's own guidelines added. The F1 tools are for
  private, non-commercial learning, and the app is not to be hosted publicly as it is. Team radio playback is removed,
  and the home page shows the notice those guidelines ask for. The last figures made from OpenF1 or OpenWEC data, also
  some in unused translations and comments, and the Jolpica screenshot are out of the public copy; a test keeps them
  out. Jolpica gets APEX's User-Agent where the browser allows it. CI actions updated to v7.
- **Public website (2026-12-01):** a separate build without F1 data (<https://damianox7.github.io/apex-race-engineering/>).
  It has the WEC tools, the Wikipedia data and a synthetic example. F1 pages are replaced by a notice, every provider
  request is refused, and the browser may connect only to the website's own address. It is deployed by hand, after its
  tests ([docs/PUBLIC-SITE.md](docs/PUBLIC-SITE.md)).
- **F1 source validation:** APEX's source comparison matched an independent implementation on every lap row of
  four 2026 races (VALIDATED WITH LIMITATIONS); OpenF1 and Jolpica agree on every lap except lap 1, which differs on
  every car (data check FAILED, rule 99 %).
- **Honest state of stored data:** sessions processed by an older adapter are flagged; the status bar repeats the
  explained provider failure; OpenF1's live window follows OpenF1's own definition.
- **Documentation:** architecture, data sources, provenance, algorithms with worked examples, validation and failures,
  and a model validation report generated from the code.
- See [docs/RELEASE-NOTES-1.0.0.md](docs/RELEASE-NOTES-1.0.0.md).

## 0.9.0 — reliability, WEC navigation, accessibility

- WEC Timing in the sidebar; OpenF1 failures explained (live-session lock, authorisation, rate limit, server, network)
  with a manual retry.
- Every chart is a named figure with a screen-reader summary and a data table; form-field borders reach 3:1 in both
  themes.

## 0.8.0 — reliability and data integrity

- Reports and configurations moved to IndexedDB with a verified backup, read-back comparison and rollback; backups in a
  streamed format (v3, NDJSON) with chunked originals and a hash chain; large originals stored in parts.
- Request sharing and cancellation; stale answers never replace current ones.
- Revalidation of the failed F1 models on new circuits (tyre trend passed up to 3 laps ahead; alignment and braking
  failed again and are shown with their measured uncertainty).
- WEC race analysis (estimated time lost per stop, stint spread, caution impact); security review; contrast fixes.

## 0.7.0 — data validation and engineering accuracy

- Real-data validation records with pass rules fixed before the run (lap statistics VERIFIED; pit-lane times
  validated with limitations; alignment, braking estimate and stint extrapolation failed).
- Model validation framework 2.0; value classes for telemetry metrics; F1 session-consistency checks.
- FastF1 exporter, importer and provider comparison (synthetic data only: FastF1 needs F1TV); WEC timing-file recorder.
- Cloud security 2.0 (cookie sessions, CSRF checks, audit hash chain, CSP) and synchronisation 2.0; real Safari smoke test.

## 0.6.0 — validation and data infrastructure

- Storage modes (local only by default; optional backup or sync to the self-hosted server in `server/`, not deployed).
- Synchronisation by content hash with decisions for conflicts; local-storage hardening and versioned migrations.
- Model Validation page with explicit statuses and evidence; versioned historical datasets; pit stops and stints.

## 0.5.0 — reliability and engineering intelligence

- Performance index 2.0 (weighted geometric mean of ratios), telemetry quality checks, tyre models chosen by AICc,
  strategy 2.1 with sensitivity, historical analysis, reproducibility classes for reports, model documentation.

## 0.4.0 — engineering tools

- Corner analysis, driver comparison, advanced F1 and WEC strategy, performance indexes.

## 0.1.0–0.3.0 — foundations

- Separate F1 (OpenF1, Jolpica) and WEC (Wikipedia snapshot) environments; telemetry, lap, track and tyre tools;
  reports; data validation of imports; canonical units; backup and restore; English and Korean interface.
