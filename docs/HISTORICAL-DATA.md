# Historical data (APEX 0.6.0)

Route: `#/analysis/history`. F1 and WEC stay separate: F1 history comes from Jolpica (and OpenF1 for conditions),
WEC history from the bundled Wikipedia snapshot. Nothing missing is filled in.

## Implemented

| Capability | Source | Notes |
| --- | --- | --- |
| Driver and constructor performance by season (≤ 5 seasons per query) | Jolpica | Finishing, qualifying gap to pole, race pace relative to the winner (lap times from 1996, at most 30 races per query) |
| Circuit history for a driver or constructor | Jolpica, OpenF1 (conditions 2023+) | Track temperature, rain and compounds where OpenF1 has them |
| Long-term tyre analysis | OpenF1 (2023+) | Per stint observed trend and selected model |
| Race events (SC/VSC frequency; WEC FCY from imported files) | OpenF1 race control, imported timing | Counts below 5 races, share from 5, Wilson interval from 10 |
| WEC class history (Hypercar, LMGT3 separately) | Bundled snapshot | Class position and distance vs class winner per round; classes never mixed |
| Coverage per race (results, qualifying, lap times, pit stops, conditions) | All | Shown with every query |

## Saved historical datasets (new in 0.6)

“Save as historical dataset” stores the exact source responses of a driver, team or circuit query in this browser's
dataset store with: dataset id (SHA-256 of the content), schema version (`1`), source (`Jolpica F1`), source reference
(the query, e.g. `jolpica:constructors/ferrari/seasons/2023,2024+laps`), retrieval time, championship, season (or several),
event (season range or circuit), session (`Race`) and validation status (`UNVERIFIED`: public data, not cross-checked).

Deduplication is deterministic:
- identical content (same SHA-256) is never stored twice — saving again reports “already saved”;
- the same source reference with different content (the source changed its data) is stored as a **new revision** that
  names the earlier one; both are kept.

Saved datasets are listed under “Data availability” and in Storage & Backup, back up and synchronise like any dataset,
and can be deleted there (with the usual dependency check).

## Comparison warnings (extended in 0.6)

Shown on driver, team and circuit history whenever they apply:
- regulation eras crossed (2014 hybrid power units, 2017 wider cars, 2022 ground-effect cars, 2026 new rules);
- rule changes crossed: single tyre supplier from 2007, refuelling banned from 2010, Pirelli from 2011, sprint weekends
  (different session format) from 2021, 18-inch wheels from 2022;
- circuit layout changes are not recorded by the source;
- conditions (OpenF1) and results (Jolpica) are two independent sources matched by race date;
- track temperature spread and rain where OpenF1 has data; no condition data before 2023.

No normalised ranking across seasons is produced: differences are named, not adjusted.

## Not implemented / not available

- WEC lap-level history (stints, pit stops, driver pace, tyre trends): needs genuine timing files, which are only
  available if you import them (DATA NOT AVAILABLE otherwise).
- WEC team and manufacturer comparisons beyond class positions and distance: not built (the snapshot has no timing).
- F1 sector and stint history before 2023 (OpenF1 starts in 2023); circuit layout history.
- Re-running a saved historical dataset into the history views offline (the saved snapshot is for provenance and
  backup; the views query the source again).
