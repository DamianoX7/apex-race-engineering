# Backup memory optimisation and limitations (APEX 0.8.0)

0.7 backups were one JSON document with every dataset original inside as one base64 string. Making or restoring one
needed about 10–15 times the file size in memory, so backups over about 100 MB could fail in a browser tab. 0.8 writes
and reads backups as a stream (format v3) and stores large originals in parts.

| | Status |
| --- | --- |
| Implementation completed | Format v3 writer and reader, Storage page and cloud backups on v3, parts storage, pre-migration backups without originals: DONE |
| Automated tests passed | `backupStream.test.ts` (3), `datasets.test.ts` (parts), `backup.test.ts`, `sync.integration.test.ts` (v3 to the server and back), `security.test.ts` (NDJSON upload checks), `e2e/data.spec.ts`: PASS. CI runs a 120 MB restore and backup in Chromium, Firefox and WebKit |
| Real-data validation completed | Not applicable: all large-file tests use synthetic data |
| Manual verification completed | Not performed for > 100 MB files beyond the automated real-Safari run below |

## Format v3 (`src/data/backupStream.ts`)

One JSON object per line (`.ndjson`, `application/x-ndjson`):

1. Header: `format`, `formatVersion: 3`, `layout: "ndjson"`, app version, creation time, scope, chunk size.
2. One line per configuration and per report.
3. Per dataset: a `dataset` line (metadata, encoding, number of chunks, byte length), its `chunk` lines (at most
   3 MiB of base64 each, 2.25 MiB of original bytes), and a `processed` line if it has a processed copy.
4. End line: number of lines, checksum and manifest (datasets with SHA-256 fingerprints, reports, configurations,
   model versions).

The checksum is a hash chain: h = SHA-256(previous h + "\n" + line) over every line before the end line, so a changed,
missing, reordered or cut-off line is detected.

**Writing** keeps one dataset original in memory at a time, encodes it chunk by chunk (raw bytes never become one long
base64 string) and turns each line into a Blob at once; the download is that Blob.

**Restoring** reads the file twice as a stream: once to check the chain and line count and list what is inside
(metadata only), then once per selected dataset to rebuild its original directly into a byte array of its exact size.
Each original must match its fingerprint before anything is stored; on any mismatch nothing is restored.

**Storing.** Chromium refuses IndexedDB values above about 127 MiB (`max=133169152`). Before 0.8 such a dataset was
silently kept in memory for the visit only. Originals over 64 MiB are now written as a small parts record plus parts
`orig:<id>#0…n`, generated one at a time, rebuilt at their exact size on reading and deleted together.

**Other uses.** Cloud backups are uploaded and downloaded as v3 Blobs (the server stores them byte for byte and checks
the header). The pre-migration backup holds dataset metadata only when no migration step changes datasets.
v1/v2 JSON backups still restore (with their old memory use). APEX 0.7 and earlier cannot read v3 files.

## Measurements (synthetic data, 2026-11-20, this Mac: Apple silicon)

**Node 26.13.0** (`PERF_V3_MB=<size> node --expose-gc scripts/perf-large.ts`, a fresh process per size). Peak RSS is
above the starting RSS, which already includes the original; it covers the backup file held in memory as a Blob and,
on restore, the rebuilt original.

| Dataset | File | Write | Stream check | Restore one dataset | Peak RSS above start (write · check · restore) | Heap growth |
| ---: | ---: | ---: | ---: | ---: | --- | ---: |
| 40 MB | 53 MB | 516 ms | 53 ms | 86 ms | 204 · 232 · 279 MB | 21–65 MB |
| 120 MB | 160 MB | 1,520 ms | 144 ms | 246 ms | 305 · 364 · 473 MB | 22–28 MB |
| 300 MB | 400 MB | 3,875 ms | 355 ms | 628 ms | 554 · 614 · 895 MB | 22–58 MB |

Memory now grows with what has to exist anyway (the file and, on restore, the original) plus about 150–200 MB; v2
needed up to 0.8 GB of heap for a 107 MB file.

**Browsers** (`APEX_PERF=1 APEX_PERF_MB=<size> npx playwright test e2e/perf.spec.ts -g "large dataset"`, and
`SAFARI_PERF_MB=<size> npm run e2e:safari` for the Safari app): restore from a v3 file through the Storage page,
reload, check stored data, complete backup again; the backup's manifest fingerprint must match.

| Browser | 120 MB: restore · backup | 300 MB: restore · backup | Stored as |
| --- | --- | --- | --- |
| Chromium (Playwright) | 783 ms · 1,915 ms | 1,698 ms · 4,706 ms | 2 / 5 parts |
| WebKit (Playwright) | 795 ms · 486 ms | 2,623 ms · 1,380 ms | 2 / 5 parts |
| Safari 27.2 (macOS app, WebDriver) | 1,310 ms · 1,896 ms | 2,557 ms · 3,748 ms | 2 / 5 parts |
| Firefox 159.0 (Linux, GitHub Actions run 44671788110) | 7,712 ms · 13,556 ms | not run | 2 parts |

The CI runner is slower than this Mac (the same 120 MB step there: Chromium 3,318 · 7,099 ms, WebKit 3,865 ·
2,565 ms), so compare Firefox with those rather than with the Mac rows. Browser memory could not be measured reliably: Safari and Firefox expose no JS heap size, and Chromium's
`performance.memory` is quantised and refreshed rarely without a command-line flag (its readings ranged from 82 to
326 MB across runs) and excludes ArrayBuffers and Blobs. Times are reliable; memory is inferred from Node.

## Limitations

- Restoring reads the file twice; a 400 MB file takes a few seconds per pass.
- Memory still grows with the backup file (held as a Blob while it is written) and with the dataset being restored.
  Whether a browser keeps large Blobs in memory or on disk is up to the browser.
- Tested up to one 300 MB dataset; several large datasets in one backup and iOS Safari were not tested. IndexedDB
  quota and eviction are decided by the browser.
- Cloud backups are limited to 100 MB by default (server `maxBackupBody`); larger ones are refused before upload with
  "larger than the server accepts". Synchronised items are limited to 25 MB.
