# Data attribution and licences

The MIT licence in [LICENSE](LICENSE) covers APEX ENGINEERING's own code and documentation. It does **not** cover
third-party data. Data in this repository, and data the app reads at run time, keep their providers' terms. Software
licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Provider details and quotes of their terms:
[docs/DATA-SOURCES.md](docs/DATA-SOURCES.md). This is a record of the published terms, not legal advice.

## Data in this repository

| Files | Origin | Licence and conditions |
| --- | --- | --- |
| `public/data/wec/*.json` | Extracted from English Wikipedia articles on the FIA WEC seasons and races | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): attribution and share-alike (below) |
| `src/data/real-validation-public.json` | APEX's own description of each real-data validation: question, reference, method, pass rule, justification and result | MIT, as the code. It holds no data, metric, dataset, scope or threshold fitted to F1 data |
| `docs/images/f1-strategy.png` | Screenshot of the F1 strategy simulator with invented inputs (SIMULATED) | MIT, as the code |
| `docs/images/home.png` | Screenshot of the landing page: APEX's own text, the WEC summary (Wikipedia snapshot) and the F1 card reporting its source unavailable (providers blocked for the capture) | APEX content: MIT; WEC event details: CC BY-SA 4.0 |
| `docs/images/model-validation.png` | Screenshot of APEX's own model registry | MIT, as the code |
| `docs/images/wec-timing.png` | Screenshot of the synthetic WEC timing file | MIT, as the code |
| `e2e/fixtures/*` | Synthetic files made for the tests (invented cars, drivers and times) | MIT, as the code |
| `public/fonts/*` | Inter and JetBrains Mono, as served by Google Fonts | SIL Open Font License 1.1 (licence files next to the fonts; [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)) |

## Withheld from the public copy

OpenF1's data is under CC BY-NC-SA 4.0, Jolpica's data is for non-commercial use, and Formula 1 claims rights
in its results and timing data (all below). So this copy contains none of their data, and no measured figure or
screenshot made from it. It leaves out:

- the complete real-data validation records (datasets, scopes, error metrics, limitations) and the figures quoted
  from them in the documentation and the app's validation text, including the sizes of the alignment and braking errors
  and a braking threshold fitted to OpenF1 laps;
- the screenshots of the telemetry, lap, tyre and report pages (OpenF1 data) and of the standings (Jolpica data);
- the expected OpenF1 values of the F1 demonstration in [docs/REPRODUCING.md](docs/REPRODUCING.md).

They are kept in the private development repository. What stays public is whether each validation passed its rule, its
findings in words, and one limit the app applies: tyre predictions reach at most 3 laps. The app still reads the
providers at run time, for private, non-commercial learning on your own computer
([README](README.md#using-f1-data)).

## Wikipedia snapshot (CC BY-SA 4.0)

- **What it contains.** WEC calendars, entries, classifications and standings, extracted by `scripts/fetch-wec.ts`
  from English Wikipedia articles. Each `public/data/wec/<year>.json` lists its source articles in `sources` with
  title, URL and revision id; the WEC pages show the same list with links to those exact revisions.
- **Attribution.** "Contains information from the English Wikipedia articles listed in each file's `sources`, by
  Wikipedia contributors, licensed under CC BY-SA 4.0." The authors are listed in each article's history.
- **Changes.** The articles' tables were extracted and restructured into JSON; nothing was added. The files are
  therefore an adaptation.
- **Share-alike.** The JSON files are licensed under CC BY-SA 4.0. Anyone who redistributes or adapts them must keep
  this licence and the attribution. The MIT licence of the code does not apply to them, and no further restrictions
  are added.

## OpenF1 and Jolpica F1

Both are read by the browser at run time. The public copy holds no data from either, and no measured figure or
screenshot made from it (above).

- **Jolpica F1.** Its [TERMS.md](https://github.com/jolpica/jolpica-f1/blob/main/TERMS.md) states: "The data is licensed
  under Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)." Attribution:
  "Contains data derived from Jolpica F1 (github.com/jolpica/jolpica-f1), licensed under CC BY-NC-SA 4.0."
  Written permission: the jolpica-f1 team answered APEX's request by e-mail (recorded here on 2026-12-05): use on a
  portfolio website is fine and counts as non-commercial, under its standard terms for free use (no paid plans,
  donations without perks, revenue under 50 USD a month, its caching and versioned User-Agent conventions, no link to
  real-money gambling, attribution, and a commercial licence if anything changes). The app credits it next to its data
  in the wording the team suggested: "F1 data provided by jolpica-f1".
- **OpenF1: written permission (e-mail, 2026-12-09).** OpenF1 confirmed in writing that APEX may make its historical
  race-analysis features public, including as a developer portfolio shown to freelance clients, with no paid plan or
  separate licence. Its free historical API allows 3 requests/s and 30/min (APEX paces to exactly that), and fetching
  from visitors' browsers is fine. CC BY-NC-SA 4.0 applies to OpenF1's licensed material and adapted datasets;
  displaying statistics, charts and original analyses derived from the data does not put the whole application under
  that licence. OpenF1 approved this attribution: "Contains data derived from OpenF1 (openf1.org)." This permission
  covers OpenF1 only, not Formula 1's own rights (below).

Because this F1 data is limited to non-commercial use, the app and the results it derives from it are for
non-commercial use, whatever the code licence allows. Terms read on 2026-11-27 and again on 2026-12-01. OpenF1's FAQ
says to [contact it](https://openf1.org/contact) about any use other than education, personal learning, research and
non-commercial fan engagement, and its free tier is labelled "Personal use".

## Formula 1's guidelines

These providers are unofficial. Formula 1's companies claim rights in results, timing data, statistics and audio in
their own [guidelines](https://www.formula1.com/en/information/guidelines.4EOKE9RRqevL4niTK9kWyt), and do not allow
them in apps or in public educational postings. This copy contains none of it and plays no team radio. Quotes, and what
follows for using APEX: [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md#formula-1s-guidelines).

## Other sources

| Source | In this repository | Terms |
| --- | --- | --- |
| [MultiViewer](https://multiviewer.app) (corner positions, pit-loss estimates) | Nothing stored; read at run time | No API terms published; the site describes its data use as non-commercial fair use |
| WEC timing files (Al Kamel "Analysis" CSV) | A synthetic file only; a user's own files stay in their browser | The user's own access; APEX never fetches them |
| [FastF1](https://github.com/theOehrly/Fast-F1) | A synthetic export only | Code MIT; its data needs an F1TV subscription and is not included |
| [OpenWEC](https://openwec.com) | Computed validation results only (2026-12-02): the records of two models and the race-time investigation; no data or responses | Written terms (2026-12-01): computed results may be published with attribution, raw responses may not; laps, stints and race control are for the key holder's own analysis. OpenWEC says it cannot grant rights to the source data, which comes from Al Kamel Systems' public timing exports ([docs/OPENWEC-PROVIDER.md](docs/OPENWEC-PROVIDER.md)) |

Wherever OpenWEC data, or a result computed from it, appears (the app, its reports, or anything published later),
this attribution goes with it, word for word:

> Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.

## Trademarks

F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP and GRAND PRIX are trade marks of Formula One Licensing
B.V. FIA WEC, event, team and car names belong to their owners. They are used only to identify the series and events
the data describes. APEX ENGINEERING is not affiliated with or endorsed by Formula 1, the FIA, the ACO, any team or any
data provider, and includes no logos. The app's home page shows the notice Formula 1's guidelines ask for:

> This website is unofficial and is not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX and related marks are trade marks of Formula One Licensing B.V.
