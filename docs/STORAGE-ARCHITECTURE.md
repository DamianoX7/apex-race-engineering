# Storage architecture (APEX 0.8.0)

Local operation is the default and needs nothing else: every analysis tool works in LOCAL ONLY mode with no account,
no network beyond the public data sources, and no cloud dependency.

## Layers

| Layer | Code | Status |
| --- | --- | --- |
| Application logic (tools, reports, configurations) | `src/pages`, `src/analysis`, `src/data/reports.ts`, `src/data/configs.ts` | Implemented; unchanged interfaces |
| Local storage | `src/lib/idb.ts` (IndexedDB), `src/lib/storage.ts` (localStorage), `src/data/datasets.ts` | Implemented |
| Backup and restore | `src/data/backup.ts`, `src/data/restoreGuard.ts`, Storage page | Implemented (format v2) |
| Migration | `src/storage/migrations.ts` | Implemented |
| Integrity check | `src/storage/integrity.ts` | Implemented (on demand) |
| Cloud provider adapter | `src/storage/provider.ts` (`CloudProvider` interface, `apexServer()` adapter) | Implemented |
| Synchronisation and conflict detection | `src/storage/sync.ts` (pure engine), `src/storage/localStore.ts` (browser records) | Implemented |
| Storage mode, account, consent, scheduling | `src/storage/cloud.ts` | Implemented |
| Cloud backend | `server/` (Node built-ins + SQLite) | Implemented and tested locally; **not deployed** |

No component outside `src/storage` knows which cloud provider is used. Another provider needs a new adapter that
implements `CloudProvider`; the sync engine, tools and reports stay as they are.

## What is stored where

| Data | Where | Notes |
| --- | --- | --- |
| Datasets: original (`orig:<sha256>`), processed copy (`proc:`), metadata (`meta:`) | IndexedDB `apex-engineering` / `datasets` | Written in **one transaction** since 0.6 (all or nothing); since 0.8 originals over 64 MiB are stored in parts `orig:<sha256>#0…n` (Chromium refuses single values over about 127 MiB) |
| Reports, configurations | IndexedDB `apex-engineering` / `datasets`, keys `report:<id>`, `config:<id>` (schema 3, 0.8) | Moved from localStorage at the first 0.8 start ([INDEXEDDB-MIGRATION.md](INDEXEDDB-MIGRATION.md)); before 0.8 in localStorage `apex.reports`, `apex.configs` |
| Preferences, language, last backup, storage mode, cloud settings | localStorage `apex.*` | |
| Cloud session token | HttpOnly cookie (same site) or page memory only (cross-site), since 0.7 | Never stored where page scripts can read it (see `docs/CLOUD-SECURITY.md`) |
| Sync base and conflicts | IndexedDB `sync:state` | Memory fallback for the visit when IndexedDB is unavailable |
| Sync history | IndexedDB `synclog:<time>:<random>` | One entry per operation, never rewritten |
| Pre-migration backup | IndexedDB `migration:backup:<schema>:<time>` | Kept until the user deletes it |
| Restore snapshot | IndexedDB `restore:snapshot` + marker `apex.restore.inProgress` | From 0.5 |
| Schema marker | localStorage `apex.schema` | `3` since 0.8, `2` since 0.6; absent = written by 0.5 or earlier |

## Local storage improvements in 0.6

- **Transaction handling.** `idbSet`, `idbDelete` and the new `idbWrite` resolve when the transaction commits, not
  when the request succeeds (a quota error can abort a transaction after its request succeeded).
- **Interrupted writes.** A dataset's original, processed copy and metadata are written in one transaction, so an
  interrupted import can no longer leave an original without metadata. Entries left by earlier versions are found by
  the integrity check and can be exported, then removed (never automatically).
- **Corrupted records.** A localStorage value that no longer parses is copied to `<key>.corrupt.<time>` before the
  app falls back to an empty list, so the next save cannot overwrite the only copy. The Storage page lists it with
  download and discard actions. If even the copy can't be written, saves to that key are refused.
- **Integrity verification.** "Check stored data" re-computes the SHA-256 of every stored original. Backups record
  the SHA-256 computed at backup time; a damaged dataset is reported when the backup is made and refused on restore.
- **Quota and usage.** Usage and quota come from `navigator.storage.estimate()`; warnings appear at 80 % of the
  quota and at 4 MB of localStorage, with the recovery steps. Nothing is deleted to free space.
- **Large datasets.** Originals are stored as raw bytes in IndexedDB; only reports and configurations live in
  localStorage. Measured parsing speed is in `docs/TESTING.md`; no streaming parser was added because the
  measurement did not show a need.

## Storage modes

| Mode | Behaviour | Status |
| --- | --- | --- |
| LOCAL ONLY (default) | No account, no uploads, no cloud requests. | Implemented |
| LOCAL + CLOUD BACKUP | Upload backups you choose (complete or selected items) to your APEX server; list, inspect (download, hash check, checksum and manifest verification, restore preview) and restore individual items. | Implemented; tested against a local server |
| LOCAL + CLOUD SYNC | Also synchronise reports and/or configurations and the datasets you select between devices. Offline-capable; conflicts are decisions (`docs/SYNC-CONFLICT-RESOLUTION.md`). | Implemented; tested against a local server |

Cloud features stay off until the user selects a cloud mode, enters a server address, signs in and agrees to the
upload terms. No user data is uploaded at startup: automatic synchronisation first runs 5 minutes after the page
loads and only in sync mode. "Connected" is shown only after the server has confirmed the session.

## Backup format v2

`format`, `formatVersion: 2`, `appVersion`, `createdAt`, `scope`, `manifest` (dataset ids with the SHA-256 of each
original, report ids with titles, types, app and model versions, configuration ids with versions, the model registry),
`contents` (datasets with original bytes, processed copies and metadata; configurations; reports) and `checksum`
(SHA-256 of the canonical JSON of manifest and contents). Restore checks structure, version, checksum, that the manifest
describes the contents, and every dataset fingerprint; incompatible files are refused with the reason; sections this
version can't restore are named and left in the file. Format v1 (APEX 0.3–0.5) still restores. APEX 0.5 refuses
format v2 files (newer than it supports).

## Synchronisation 2.0 (0.7)

The 0.6 engine ([SYNC-CONFLICT-RESOLUTION.md](SYNC-CONFLICT-RESOLUTION.md)) already covered simultaneous edits,
offline edits and reconnection, interrupted uploads and downloads, deleted-item and report conflicts, restore rollback
and corrupted backup files. 0.7 adds:

| Change | Why | Test |
| --- | --- | --- |
| A rejected upload (409) whose cloud copy has the same hash is recorded as an agreement | Two tabs or a retried request syncing at once produced a spurious conflict | `sync.integration.test.ts` › duplicate requests (fails on the 0.6 engine) |
| Conflict diagnostics: each resolution logs the conflict type, the local and cloud revisions as found, the choice and the time; shown under Synchronisation › Conflict diagnostics | Required record per conflict | › diagnostics |
| Size limits published by `/api/health` and checked before sending | A 413 sent mid-upload reached the browser as a dropped connection: an oversized item made every sync run stop there as if offline | › large backup (40 MB round trip; oversized backup and record refused, the run continues) |

## Reports and settings in localStorage: investigation (0.7)

Reports, configurations, preferences, sync settings and workflow state live in localStorage; datasets and sync state
are in IndexedDB. Measured with a real stint report (5.2 kB) in `e2e/perf.spec.ts`:

| Engine | Reports that fit | Why |
| --- | --- | --- |
| Chromium | 988 | about 5 M characters per site |
| WebKit (Safari) | 494 | about 5 MB counted as UTF-16, i.e. 2.5 M characters |

The Storage page warns at 4 MB counted as UTF-16, so the warning appears at about 390 such reports, before Safari's
limit. Writes are synchronous and rewrite the whole report list.

**Recommendation: move reports and configurations to IndexedDB in a later release, not in 0.7.** Reasons: the
current readers (`getReports`, `getConfigs`) are synchronous and used across the app, so the move changes every
caller; it needs a migration through the 0.6 migration framework (verified pre-migration backup, rollback on failure)
and its own tests; and 0.5/0.6 backups and synchronisation must keep working. No storage compatibility was removed in
0.7. Small settings (theme, language, units, navigation state) are fine in localStorage.

## IndexedDB records and backup format v3 (0.8)

| | Status |
| --- | --- |
| Implementation completed | Reports and configurations in IndexedDB (schema 3); streamed backups; parts storage: DONE |
| Automated tests passed | `records.test.ts`, `migrations.test.ts`, `backupStream.test.ts`, `datasets.test.ts`, `e2e/storage.spec.ts`, `e2e/perf.spec.ts` (on request and in CI): PASS |
| Real-data validation completed | Not applicable (synthetic data) |
| Manual verification completed | Real Safari 27.2 automated run: PASS; manual checklist in [SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md) |

- Reports and configurations moved to IndexedDB with a verified pre-migration backup, record-by-record read-back and
  rollback: [INDEXEDDB-MIGRATION.md](INDEXEDDB-MIGRATION.md). Real Safari lists 4,500 reports after a reload.
- Backups are written and restored as a stream (format v3, `.ndjson`); v1/v2 still restore:
  [BACKUP-MEMORY.md](BACKUP-MEMORY.md).

## Known limitations

- 0.8: reports and configurations are in IndexedDB (the 0.7 limit of about 500 reports in Safari no longer applies).
- 0.8: backups are streamed (format v3); memory grows with the file and the dataset being restored, not 10–15 × the
  file ([BACKUP-MEMORY.md](BACKUP-MEMORY.md)).
- The integrity check covers datasets; localStorage values are checked only for being readable JSON.
- Real Safari, Firefox desktop eviction behaviour and private-browsing quotas were not measured.
