# IndexedDB migration and recovery (APEX 0.8.0)

Reports and analysis configurations moved from localStorage to IndexedDB (storage schema 3). In 0.7 they shared
localStorage's 5–10 MB with everything else: Safari held about 500 reports, Chromium about 988. Datasets were already
in IndexedDB. The move runs once, at the first start of 0.8, and cannot lose data: localStorage keeps its copy until
IndexedDB has been read back and compared record by record.

| | Status |
| --- | --- |
| Implementation completed | Schema 3 migration, record stores, recovery paths, Storage page diagnostics: DONE |
| Automated tests passed | `migrations.test.ts` (10 tests), `records.test.ts` (4), `e2e/storage.spec.ts` (2, Chromium and WebKit; Firefox in CI): PASS |
| Real-data validation completed | Not applicable (no external reference); real Safari 27.2 run: PASS (below) |
| Manual verification completed | Part of the manual checklist ([SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md)) |

## Where data lives (schema 3)

| Data | Store | Keys |
| --- | --- | --- |
| Reports | IndexedDB `apex-engineering` › `datasets` | `report:<id>` |
| Analysis configurations | same | `config:<id>` |
| Datasets | same | `meta:<id>`, `orig:<id>` (parts `orig:<id>#0…n` above 64 MiB), processed copy |
| Pre-migration backups | same | `migration:backup:<schema>:<time>` |
| Schema, language, theme, small settings | localStorage | `apex.schema`, `apex.lang`, … |

Each change writes only the records that changed (puts and deletes in one transaction); the list updates at once and
goes back to what is stored if IndexedDB refuses the write (the action then reports failure).

## What happens at the first 0.8 start

1. Interrupted earlier migration? (`apex.migration.inProgress` present) → restore its pre-migration backup, record
   `recovered`, continue.
2. Detect the stored schema: the marker, or 1 for 0.5 data without one, or 2 for a browser with no APEX data.
3. Build a **pre-migration backup** of reports, configurations and dataset metadata and verify it (`checkBackup`).
   Dataset originals are not copied, because this migration does not change datasets (copying every original into
   one in-memory backup could exhaust a tab with large datasets). The backup is kept in IndexedDB (memory only if
   IndexedDB is unavailable, and then not offered after a reload). A browser with no APEX data gets no backup.
4. Write the in-progress marker, then **move**: every report and configuration is written to IndexedDB, leftovers of an
   earlier attempt are removed, everything is read back and compared canonically with the original.
5. Check that no report, configuration, field or dataset went missing; store schema 3; remove the marker.
6. Only now delete the localStorage copies (`apex.reports`, `apex.configs`).

## Failure and recovery

| Situation | What APEX does | Tested by |
| --- | --- | --- |
| IndexedDB refuses the write (quota, private mode) | Migration fails, schema stays 2, data keeps working from localStorage; the next start retries | `migrations.test.ts` |
| A record does not read back identically | Switch stopped; nothing lost | `migrations.test.ts` |
| Tab closed after IndexedDB was written, before the switch | Next start: rolled back to the pre-migration backup and retried; leftovers replaced | `migrations.test.ts` |
| Tab closed after the switch, before localStorage was freed | Next start: freed once IndexedDB holds every record | `migrations.test.ts` |
| Schema 3 but IndexedDB unreadable later | Shown from what localStorage still holds; changes kept for this visit only; the Storage page says so | `migrations.test.ts` |
| Interrupted migration whose backup cannot be read | Nothing changed; the record says so | `migrations.test.ts` |
| Any failure | The Storage page shows the reason, what is affected and what to do, with **Download pre-migration backup** | `e2e/storage.spec.ts` (successful path), unit tests (failure paths) |

**Manual recovery.** Settings › Storage & Backup › Storage upgrade › *Download pre-migration backup* gives a backup
file that *Restore* accepts on any APEX 0.8 install. The backup stays in the browser until you delete it there.

## Results

- Unit: 0.5 data (schema 1) and 0.7 data (schema 2) migrate unchanged; every failure path above keeps the data.
- Browser (Chromium, WebKit): a 0.7 browser's data moves at the first start and localStorage is freed; 1,500 reports
  are restored, listed after a reload and deleted.
- Real Safari 27.2 on macOS (`npm run e2e:safari`): 1,500 reports moved from localStorage (schema 3, localStorage
  freed); 4,500 reports listed from IndexedDB after a reload (about 9 times the 0.7 Safari limit); all deleted through
  the Storage page, IndexedDB empty after a reload. PASS.

## Limitations

- IndexedDB in private windows and under storage pressure can be refused or evicted; the browser decides. Keep
  backups.
- A migration that fails keeps retrying at each start until it succeeds; the Storage page shows each failure.
- Rollback restores the data as it was before the migration; changes made in another tab during the migration are not
  merged.
