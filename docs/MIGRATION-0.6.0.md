# Migration from 0.5.0 to 0.6.0

**What changes in stored data: nothing.** Reports, configurations, datasets, report model versions, dataset
identifiers and user configurations are kept exactly as 0.5.0 stored them. The 0.6.0 step records the storage schema
version (`apex.schema = 2`) so later versions can migrate reliably. Old reports are not recalculated.

## How migration runs (`src/storage/migrations.ts`)

1. At startup, before the first render, the stored dataset list is read and the schema detected: the `apex.schema`
   value, or `1` when APEX data exists without a marker (0.5.0 or earlier), or the current schema for a browser with
   no APEX data (nothing to migrate, no backup).
2. A complete backup of the local data (format v2, originals included) is created and **verified** with the same checks
   as a restore. If it fails verification, nothing is changed.
3. The backup is kept in IndexedDB (`migration:backup:<schema>:<time>`) and a marker (`apex.migration.inProgress`) is
   written. Without IndexedDB the backup is kept in memory for an immediate rollback only, and no marker is written.
4. The migration steps run. Afterwards every report and configuration must still exist with all of its fields, and
   every dataset id must still exist; otherwise the migration is treated as failed.
5. On success the schema marker is written and the marker removed. The result is recorded (`apex.migration.last`).
6. On failure the backup is restored, the old schema stays, and the Storage page explains what happened. The app keeps
   working with the data as it was.
7. If the tab closed during a migration, the next start finds the marker, restores the backup, and runs the migration
   again.

The pre-migration backup stays until the user deletes it on the Storage page (where it can also be downloaded).
No cloud account is needed for anything here; LOCAL ONLY remains the default.

## Other compatibility notes

- Backups: 0.6.0 writes format v2 (manifest added) and reads v1. APEX 0.5.0 refuses v2 files as newer than it supports.
- Routes: every 0.5.0 route still works. `#/storage` shows the same page as the new `#/settings/storage`.
- Report model versions are unchanged; no model's maths changed in 0.6.0, so no model version was bumped.

## Tests

`src/storage/migrations.test.ts` (synthetic 0.5-style data): migration to schema 2 with the data unchanged and the
backup kept; a failing step restored; a step that drops a field or record rejected and rolled back; an interrupted
migration rolled back and retried; an unreadable backup reported without changes; a browser with no data starting at the
current schema.
