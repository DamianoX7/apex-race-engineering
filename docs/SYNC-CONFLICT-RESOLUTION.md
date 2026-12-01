# Synchronisation and conflict resolution (APEX 0.6.0)

**Status: implemented; tested with two simulated devices against a real local server (unit/integration) and with two
browser contexts (Playwright, Chromium, Firefox and WebKit). Not tested across real devices or networks.**

## Records

Each synchronised item is a record: `type` (`report`, `config`, `dataset`), `id`, body (canonical JSON, so equal
content gives equal bytes), content hash (SHA-256 of the body), body schema version and, on the server, the user id,
a version number that increases on every change, update time and a deletion flag (tombstone). Datasets keep their
content-addressed id (SHA-256 of the original); their body holds metadata, the original bytes and the processed copy.

Each device keeps a **base** per record: the hash and server version both sides last agreed on (IndexedDB
`sync:state`). Timestamps are never used to decide anything.

## Decisions

| Local (vs base) | Cloud (vs base) | Action |
| --- | --- | --- |
| unchanged | unchanged | nothing |
| changed | unchanged | upload |
| unchanged | changed | download (after re-checking that the local copy did not change meanwhile) |
| changed | changed, same content | record the agreement |
| changed | changed, different | **conflict: both changed** |
| deleted | unchanged | delete in the cloud (tombstone) |
| deleted | changed | **conflict: deleted here, changed in the cloud** |
| unchanged | deleted | **decision: deleted in the cloud** (never applied silently) |
| changed | deleted | **conflict: changed here, deleted in the cloud** |
| deleted | deleted | forget |
| new here | absent | upload |
| absent here | new in the cloud | download |
| present | present, never synced, different | **conflict: first synchronisation differs** |
| any | cloud body schema newer than this app reads | **left untouched: needs a newer APEX** |

Uploads send the expected cloud version; if another device changed the record meanwhile, the server answers 409 and the
record becomes a conflict instead of being overwritten.

## Choices

- **Keep this device's version**: upload it (or, if it was deleted here, delete it in the cloud).
- **Keep the cloud version**: download it (or, if deleted in the cloud, delete it here).
- **Keep both**: this device's version is saved under a new id (title marked "conflict copy") and uploaded at the next
  synchronisation; the cloud version stays under the original id.
- **Reports whose calculation inputs or outputs differ** (analysis, parameters, configuration, datasets, model versions,
  outputs, tables, charts, app version) offer **only "Keep both"**, so no engineering result is lost.
- **Datasets** offer keep-local or keep-cloud only: two versions with one content-addressed id can't coexist (their
  original bytes are identical by construction; only metadata differs).

Both sides are re-read when a choice is applied; a change made meanwhile turns the choice back into a decision.

## Offline and failures

- Pending changes are derived from the base without the network (no queue that could be lost or corrupted).
- A failed run keeps everything already stored and the base saved so far; the next run continues. An upload whose answer
  was lost is recognised as identical content on both sides (no duplicate, no conflict). An interrupted download wrote
  nothing.
- Downloads are checked against their SHA-256 before anything is stored; a dataset must also match its fingerprint. A
  browser that refuses the write leaves the record pending with a recovery hint.
- Automatic runs: every 5 minutes while the tab is visible, never at startup, backing off after failures (30 s, 1, 2,
  4 … at most 15 minutes) and retrying soon after the connection returns. Analysis tools never wait for synchronisation.
- Expired sessions and sign-outs stop synchronisation with a status; local data is untouched.

## Selection

Reports and configurations are enabled per type; datasets per item. Nothing is uploaded unless selected, and never
before the consent dialog has been accepted for that server. Datasets already in the cloud are downloaded to every
synchronising device; unselecting a dataset stops this device from uploading changes to it (its base is forgotten, so a
later local deletion is not sent).

## History

Every operation is logged in this browser (`synclog:` entries): time, item, operation, local version (first 12
characters of the content hash), cloud version, result, failure reason and recovery action. Conflicts are logged once
when found. The server keeps its own audit log of sensitive operations, shown on the same page.

## Not implemented

- Merging two versions field by field (a choice is always one of the versions or both).
- Synchronising preferences, workflow progress or the language setting.
