# Data sources

What APEX reads, from where, how much of it, what is missing, and on what terms. Terms were read on the providers' own
pages on 2026-11-22 and again on 2026-12-01; quotes are exact, links are the pages they come from. This is a summary for the reader, not legal
advice. APEX is a non-commercial portfolio project and does not bypass any login, subscription or access control.

## Summary

| Source | Used for | Access | Terms (short) | What the repository contains |
| --- | --- | --- | --- | --- |
| [OpenF1](https://openf1.org) | F1 timing, telemetry, positions, stints, pit stops, race control, weather | Browser, at run time; free tier, no key | Site and project CC BY-NC-SA 4.0, not stated for the data (scope unverified); non-commercial; free tier "Personal use"; no credit required | No data or measured figures; only validation outcomes |
| [Jolpica F1](https://github.com/jolpica/jolpica-f1) | F1 schedules, results, qualifying, standings, laps (1996+), pit stops (2012+) | Browser, at run time; no key | Data CC BY-NC-SA 4.0; non-commercial; custom User-Agent required | No data or measured figures; only validation outcomes |
| [MultiViewer](https://multiviewer.app) | F1 corner positions and pit-loss estimates per circuit | Browser, at run time | No API terms published | Nothing |
| [Wikipedia](https://en.wikipedia.org) | WEC calendars, entries, race classifications, standings (2024+) | Snapshot built offline by `scripts/fetch-wec.ts` | CC BY-SA 4.0 | `public/data/wec/*.json`, with article revisions |
| WEC timing CSV (Al Kamel "Analysis" files) | WEC laps, sectors, pit crossings, drivers | Imported by the user from their own download | The user's own access; APEX never fetches it | A synthetic file for tests only |
| [FastF1](https://github.com/theOehrly/Fast-F1) | Provider comparison against OpenF1 | User runs `scripts/fastf1/export.py` and imports the JSON | Code MIT; data needs an F1TV subscription | A synthetic export for tests only |
| [OpenWEC](https://openwec.com) | The owner's own WEC analysis (APEX's integration is in the code, not in the default build) | Local dev server only, with the owner's API key | Written terms (2026-12-01): computed results may be published with attribution, raw responses may not; laps, stints and race control are for the key holder's own analysis | Nothing |

## Authority, attribution and testing

The sources are not equally authoritative. None is an official partner of APEX, and APEX does not read the official
results of the FIA, Formula 1 or the ACO directly; where two sources disagree, APEX shows the disagreement instead of
choosing one ([source comparison](ALGORITHMS.md#source-comparison-source-comparison-100-validated-with-limitations)).

| Source | Nature | Attribution required | In this repository | Real data tested in APEX |
| --- | --- | --- | --- | --- |
| OpenF1 | Unofficial API, not associated with the Formula 1 companies | Licence scope unverified (below); its FAQ says credits are not required; APEX credits it | No data or measured figures | Yes: recorded real-data validations on 2026 races and the live browser tests |
| Jolpica F1 | Community-maintained, Ergast-compatible database compiled from official results after each event | Licence CC BY-NC-SA (attribution) | No data or measured figures | Yes: recorded validations (pit stops, source comparison) and a live test (circuit history) |
| MultiViewer | Unofficial, fan-made application | None published | Nothing | Used by the app and the live tests; never checked against an independent reference |
| Wikipedia | Secondary source compiled by editors | CC BY-SA attribution and share-alike ([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md)) | The snapshot (CC BY-SA 4.0) | Real data, shown on the WEC pages; extraction covered by `scripts/wiki.test.ts`; not compared with official classifications |
| WEC timing files | The official timekeeper's export, when genuine | The user's own access | A synthetic file only | No: no genuine file has been available |
| FastF1 | Open-source library; its data needs an F1TV subscription | MIT notice for its code | A synthetic export only | No: the project has no F1TV subscription |
| OpenWEC | Unofficial; its data comes from Al Kamel Systems' public timing exports, and it is not affiliated with Al Kamel Systems, the ACO, the FIA or IMSA | Yes: exact wording in [DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md#other-sources) | Computed validation results (since 2026-12-02) | Yes, as API data: lap completeness and stint boundaries consistent, race-time sums failed ([OPENWEC-RACE-TIME-INVESTIGATION.md](OPENWEC-RACE-TIME-INVESTIGATION.md)) |

## OpenF1

- **Coverage:** F1 sessions from 2023. **Resolution:** lap times to the millisecond with sectors and speed traps; car
  data (speed, throttle, brake on/off, gear, rpm, DRS) at roughly 3–4 samples per second, varying by lap (the app
  shows each lap's sampling); positions every few seconds; pit-lane time, and stationary time where published.
- **Missing:** brake pressure (the brake channel is on/off), tyre temperatures and pressures, fuel, energy
  deployment, steering, GPS distance. APEX shows these as unavailable. **Not used:** team radio recordings
  ([Formula 1's guidelines](#formula-1s-guidelines)).
- **Restrictions:** free tier "Up to 3 requests per second and 30 requests per minute"; "Historical data (from 2023
  onwards) is free and accessible without authentication. Real-time data requires a paid subscription."
  ([docs](https://openf1.org/docs)). During a live session the free tier refuses all requests, past sessions included;
  "Data is considered live from 30 minutes before a session starts until 30 minutes after it ends." (FAQ,
  [openf1.org](https://openf1.org)). APEX explains this when it happens instead of showing a generic error.
- **Terms:** footer "© OpenF1. Licensed under CC BY-NC-SA 4.0."; "OpenF1 is intended for educational purposes,
  personal learning projects, research, and non-commercial fan engagement."; "No, credits are not required in your
  project." ([openf1.org](https://openf1.org)). "OpenF1 is an unofficial project and is not associated in any way with
  the Formula 1 companies." ([docs](https://openf1.org/docs)). Re-read on 2026-11-27: the same CC BY-NC-SA 4.0 licence is
  the LICENSE of OpenF1's GitHub repository (its code), and the site says the project "does not claim ownership of
  Formula 1 data" and that its data "is intended solely for non-commercial analysis and fan engagement". Read again on
  2026-12-01: the free tier is labelled "Historical data | Personal use", and the FAQ adds "For other use cases, please
  contact us to discuss appropriate licensing and ensure compliance with all applicable rights." Contact: the form on
  [openf1.org/contact](https://openf1.org/contact), or [GitHub Discussions](https://github.com/br-g/openf1/discussions).
- **Licence scope: unverified.** No OpenF1 statement says whether CC BY-NC-SA 4.0 covers the data the API serves, or
  what applies to screenshots or results derived from it. APEX treats them as non-commercial, attributed and
  share-alike; this is an assumption, not a verified licence ([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md)).

## Jolpica F1

- **Coverage:** Ergast-compatible F1 data from 1950; lap times from 1996, pit stops from 2012. Compiled from official
  results after the event, so the latest race can be missing for a while.
- **Resolution:** lap and pit times as text to the millisecond (`1:23.456`), converted to seconds by APEX.
- **Missing:** telemetry, sectors per lap, live data.
- **Restrictions:** "Burst Limit: 4 requests per second", "Sustained Limit: 500 requests per hour"
  ([rate limits](https://github.com/jolpica/jolpica-f1/blob/main/docs/rate_limits.md)); "We require a custom user agent
  to be set when using our API." ([docs](https://github.com/jolpica/jolpica-f1/blob/main/docs/README.md)). APEX sends
  `APEX-Engineering/<version>`. WebKit (Safari's engine) sends it after a CORS preflight, which Jolpica allows; Chromium
  ignores it (both tested on 2026-12-01 against a local server). The validation scripts send their own.
- **Terms:** "The API is freely available for non-commercial use." and "The data is licensed under Creative Commons
  Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)." Commercial use needs its agreement; the
  terms give the contact address ([TERMS.md](https://github.com/jolpica/jolpica-f1/blob/main/TERMS.md)). The jolpica-f1
  team confirmed by e-mail (2026-12-05) that use on this portfolio counts as non-commercial, under its standard terms
  ([DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md#openf1-and-jolpica-f1)).

## MultiViewer

- **Used for:** corner positions per circuit (the layout year is shown wherever it is used) and pit-loss estimates.
- **Terms:** no API terms or licence found. The site says "MultiViewer is a non-commercial, fan-made application. Data
  is used for non-commercial, fair use." and "MultiViewer is an unofficial app and is not associated in any way with
  the Formula 1 companies." ([multiviewer.app](https://multiviewer.app)). APEX reads it at run time and stores none of
  it in the repository. Corner positions can also be entered by hand.

## Formula 1's guidelines

OpenF1, Jolpica and MultiViewer are unofficial, so their terms are not the only ones. Formula 1's companies publish
their own [guidelines](https://www.formula1.com/en/information/guidelines.4EOKE9RRqevL4niTK9kWyt) (read on 2026-12-01).
Their "Other Intellectual Property Rights" include results and timing data, statistics, and audio:

- **Apps:** "Other Intellectual Property Rights cannot be used in apps."
- **Timing data:** "Our Statistics, Results and Timing Data is protected by copyright and database rights. Individual
  pieces of the data can be used incidentally within editorial material to genuinely inform but substantial pieces of
  the data may not be reproduced or used commercially through scraping or any other means."
- **Education:** limited use "may be acceptable where the use is justified, limited, and non-commercial. However,
  please note, this does not include public postings such as YouTube, websites and social media. It must be for a
  private, educational purpose only."
- **Audio:** "we do not permit the copying and reproduction of our Audio and Audio Visual Content."
- **Text and data mining:** the rights "cannot be used for text and data mining and in or with any artificial
  intelligence technology", among other things, "without an express licence from the Formula 1 companies".
- **Commercial use** may include using the rights "to build traffic and/or following to a website and/or social
  profiles in order to sell goods or services rather than genuinely provide a service for fellow fans".

**What APEX does.** This repository contains no F1 timing data, results, audio, logos, images or typefaces. Team radio
playback was removed on 2026-12-01. The home page shows the notice the guidelines ask unofficial websites for. The F1
tools are meant for private, non-commercial learning on your own computer. Only a separate build without F1 data is
hosted as a website ([PUBLIC-SITE.md](PUBLIC-SITE.md)).

**What stays open.** These are Formula 1's published statements, not a legal ruling, and this is not legal advice.
APEX analyses timing data, so whether even private use needs permission is Formula 1's to say; its guidelines give a
contact address. None of the terms says whether showing APEX to win paid work is commercial: ask Formula 1, OpenF1 and
Jolpica before using it that way.

## Wikipedia (WEC classifications)

- **Coverage:** WEC 2024–2026 calendars, entries, race classifications (overall and class position, car number, team,
  car, drivers, laps, winner's time or gap, status) and standings. No lap-by-lap data.
- **How:** `npm run data:wec` reads the season and race articles through the Wikipedia API (cached locally) and
  writes `public/data/wec/<year>.json` with each article's revision id; the app lists the revisions it uses.
- **Terms:** text and tables under CC BY-SA 4.0; attribution and share-alike apply to the snapshot
  ([licence](https://creativecommons.org/licenses/by-sa/4.0/)). Wikipedia is a secondary source, compiled by editors
  from official results.

## WEC timing files (Al Kamel)

The official timing site requires a login and blocks automated access, so APEX never fetches from it. A user can
import an "Analysis" CSV they downloaded themselves; it is parsed in the browser and stays there unless they choose a
backup or sync to their own server. **No genuine timing file has been available to the project**, so compatibility is
tested with synthetic files in several layouts only (`e2e/fixtures/synthetic-timing.csv`,
[WEC-CSV-COMPATIBILITY.md](WEC-CSV-COMPATIBILITY.md)).

## FastF1

"FastF1 requires an active F1TV Access/Pro/Premium subscription to access most of the available data."
([docs](https://docs.fastf1.dev/api_reference/accounts_auth.html)); its code is MIT-licensed
([LICENSE](https://github.com/theOehrly/Fast-F1/blob/main/LICENSE)). The project has no F1TV subscription, so FastF1
data was never loaded; the provider comparison is shown with a synthetic export, labelled as such
([FASTF1-INTEGRATION.md](FASTF1-INTEGRATION.md)).

## OpenWEC (not in the default build)

OpenWEC's written terms (an e-mail to the owner, recorded on 2026-12-01) are summarised in
[OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md#openwecs-terms). They also settle its two published licence statements, which
describe different things. MIT ([PyPI](https://pypi.org/project/openwec/): "License: MIT — data sourced from Al Kamel
Systems public timing exports.") covers the published SDK packages, which APEX does not use. "Proprietary — all rights
reserved. No use, copying or distribution without a separate written agreement."
([openapi.json](https://api.openwec.com/openapi.json), `info.license`, read 2026-12-01) covers the project's source.
Access to the API is permission to use the service. OpenWEC says it cannot grant rights to the source data, and Al Kamel
Systems' own terms have not been found.

The default build makes no OpenWEC requests and includes no OpenWEC data. Since 2026-12-02 it includes results computed
from OpenWEC data during development (0.8–0.9), with the attribution: the validation records of `openwec-adapter` and
`wec-stints` and the race-time investigation ([OPENWEC-RACE-TIME-INVESTIGATION.md](OPENWEC-RACE-TIME-INVESTIGATION.md)).

## When a source is unavailable

| Source | What APEX does |
| --- | --- |
| OpenF1 | The affected analysis explains the failure (live-session restriction, authorisation, rate limit, server error, no connection) and offers a manual retry; other tools keep working |
| Jolpica | The affected panels show the failure; no other source is substituted |
| MultiViewer | A copy of the same circuit and season retrieved earlier in this browser is used and labelled "cached copy" with its date; otherwise corners are unavailable (manual ranges still work) and pit loss must be entered |
| WEC snapshot | Shown as not built; rebuild with `npm run data:wec` |

The in-app registry of these sources is `src/data/sources/registry.ts` (Model Validation › Data sources).

## Trademarks

F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP and GRAND PRIX are trade marks of Formula One Licensing
B.V.; FIA WEC and the event names belong to their owners. They are used here only to name the series and events the
data describes. APEX is not affiliated with Formula 1, the FIA, the ACO, any team or any data provider, and contains
no logos.
