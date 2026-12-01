# Performance and large datasets (APEX 0.7.0; updated in 0.8.0)

Measured on 2026-11-20 on this Mac (Apple silicon, Node 26.13.0; Playwright Chromium and WebKit). **All inputs are
synthetic**, sized like the largest real cases. Rerun with `npm run perf` (Node) and `npm run e2e:perf` (browsers).

## Results

### Computation (Node, `scripts/perf-large.ts`)

| Step | Size | Time | Heap growth |
| --- | --- | --- | --- |
| WEC 24 h: validate | 23,560 laps (62 cars × 380), 2.4 MB | 84 ms | 33 MB |
| WEC 24 h: parse | 23,560 laps | 70 ms | 51 MB |
| WEC 24 h: stints and pit stops | 62 cars | 22 ms | 2 MB |
| Telemetry: 80 laps traced | 26,640 samples (2 h at 3.7 Hz) | 11 ms | 11 MB |
| Telemetry: one trace | 1,000,000 samples | 118 ms | 230 MB |
| Backup: make and serialise | 10 / 40 / 80 MB dataset | 0.5 / 1.9 / 3.8 s | up to 0.5 GB |
| Backup: parse and verify | 13 / 53 / 107 MB file | 0.3 / 1.4 / 2.7 s | up to 0.8 GB |

The benchmark fails if any row is lost between the file and the parsed laps.

### In the browser (`e2e/perf.spec.ts`)

| Measurement | Chromium | WebKit |
| --- | --- | --- |
| Import and validate the 24 h file (2.4 MB) | 325 ms | 324 ms |
| WEC timing analysis render, 62 cars | 54 ms (JS heap 61 MB) | 1,014 ms |
| Size of one stint report | 5.2 kB | 5.2 kB |
| Reports of that size that fit in localStorage | **988** (5.0 M characters) | **494** (2.5 M characters) |
| Reports list with 500 (Chromium) / 494 (WebKit) reports, page load included | 860 ms | 412 ms |

### Network and synchronisation (`src/storage/sync.integration.test.ts`)

- A 40 MB backup uploads to a local APEX server, downloads byte for byte and validates in about 2.7 s.
- Bodies over the server's limits (25 MB per synchronised item, 100 MB per backup) are refused before sending, with
  "larger than the server accepts". Before 0.7 the server's mid-upload 413 reached the browser as a dropped
  connection, and a synchronisation run stopped at that item as if offline (fixed in 0.7).

## Evaluation against the 0.7 requirements

| Requirement | Status | Notes |
| --- | --- | --- |
| Large telemetry files | TESTED | Linear; 1 M samples in 0.12 s. |
| Long race sessions | TESTED | 24 h WEC file under 0.4 s to import; analysis renders in at most about 1 s. |
| Multiple historical datasets | NOT PERFORMED | Not measured. Each dataset is a separate IndexedDB entry and lists read metadata only. |
| Large report collections | TESTED | 0.8: reports are in IndexedDB; 4,500 listed after a reload in real Safari (0.7: about 500 fitted in Safari's localStorage). See [INDEXEDDB-MIGRATION.md](INDEXEDDB-MIGRATION.md). |
| Large backup files | TESTED | 0.8: streamed format v3; 120 and 300 MB datasets restored and backed up again in Chromium, WebKit and real Safari, 120 MB in Firefox (CI). See [BACKUP-MEMORY.md](BACKUP-MEMORY.md). 0.7: about 10–15 × the file size in memory. |
| Synchronisation of large datasets | TESTED | 25 MB per item limit, refused before sending. |
| Efficient data loading | Existing | Cached, rate-limited API requests; pages load on demand. |
| Pagination or virtualisation | NOT IMPLEMENTED | Not needed at measured sizes: 500 reports render in under 1 s. |
| Cancellation of long-running calculations | PARTIALLY IMPLEMENTED (0.8) | Queued and running API requests are cancelled when no page needs them any more ([REQUEST-CANCELLATION.md](REQUEST-CANCELLATION.md)); calculations (under 0.2 s at the largest sizes tested) are not interrupted. |
| Progress indicators | IMPLEMENTED | Loading states existed; backups now show "Creating the backup…" and disable the buttons. |
| Memory usage monitoring | NOT IMPLEMENTED | No cross-browser API (`performance.memory` is Chromium-only and non-standard). The Storage page shows storage use; backups over 40 MB of datasets show a size and memory note. |
| Clear failure recovery | IMPLEMENTED | A failed backup now says so, changes nothing and suggests per-dataset backups (before, the error was silent). Oversized uploads say why. |
| No silent truncation | TESTED | Row counts are asserted in the benchmark; the import preview's 5 rows are labelled as a preview. |
