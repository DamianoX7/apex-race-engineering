# Known limitations

What APEX cannot do, or does only partly. Each limitation is also shown in the app where it applies.

## Data

- **No WEC lap data from a real source.** No genuine timing export has been available. OpenWEC, the only API with
  WEC laps, keeps them for the API key holder's own analysis, so the default build leaves it out; only validation results computed from its data in 0.8–0.9
  are published (2026-12-02, with its attribution). WEC classifications come from a Wikipedia snapshot; WEC lap,
  stint and pit analyses run on files the user imports and are demonstrated with labelled synthetic files.
- **No WEC telemetry** exists in any public source; WEC telemetry, corner and driver-style views say so.
- **OpenF1 free tier:** historical data only, 3 requests per second and 30 per minute; during a live F1 session (from
  30 minutes before to 30 minutes after) it refuses every request, so F1 analyses are unavailable then.
- **Telemetry resolution:** car data at roughly 3–4 samples per second; the brake channel is on/off; no brake pressure,
  tyre temperatures or pressures, fuel, energy deployment, steering or GPS distance.
- **Jolpica** publishes results after the event; the latest race can be missing for a while.
- **Wikipedia** is a secondary source compiled by editors; **MultiViewer** is unofficial and may use an older circuit
  layout (the year is shown).
- **Lap 1** differs between OpenF1 and Jolpica on every car (cause unknown); clean-lap analyses leave
  lap 1 out by default.

## Models

- **Failed validation, and marked as failed:** cross-car telemetry alignment (small deltas are not resolved; the chart
  says so), the speed-derived braking point (fewer starts within two sample spacings than the rule's
  80 %), and tyre predictions beyond 3 laps (not offered). The measured figures are withheld from this public copy
  (derived from OpenF1 data).
- **Tyre trends are not tyre wear:** fuel burn and track evolution are in them unless a fuel correction is entered.
- **Strategy is simulated** and not calibrated against race outcomes; WEC strategy cannot be validated without timing data.
- **WEC time lost per stop is estimated** from lap times; Safety Car and Full Course Yellow are not distinguished.
- **Not validated** (implementation tests only): F1 strategy, clean-lap filter, WEC race analysis, historical
  performance, race event frequency, telemetry quality, and the classification, pit-stop and position comparisons.
- **Cannot be validated** with accessible data: WEC timing parser and stints, provider comparison with FastF1 (needs
  F1TV), driver style, performance index.

Full list with evidence: [MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md).

## Product

- **Browser storage:** data lives in one browser's IndexedDB; clearing site data deletes it unless a backup was made.
- **Optional cloud server:** implemented and tested locally, not deployed, and not reviewed by an external security
  auditor; it is not a production service.
- **Browsers:** automated tests run in Chromium and WebKit locally and in Firefox in CI; real Safari on macOS runs a
  WebDriver smoke test. Safari on iOS, VoiceOver, keyboard-only use and zoom have not been checked by a person.
- **Accessibility:** automated checks pass (contrast of text, form fields, focus, selection and chart series measured
  in both themes); no WCAG compliance is claimed. Team colours from providers are drawn as published.
- **Languages:** English and Korean.

## Terms

Jolpica's data is licensed CC BY-NC-SA 4.0; OpenF1 limits its data to non-commercial use without stating which licence
covers it. APEX and the results it derives from them are for non-commercial use ([DATA-SOURCES.md](DATA-SOURCES.md)).

Formula 1's guidelines do not allow its timing data in apps, or educational use of it on websites. The F1 tools are for
private learning on your own computer, and hosting them publicly needs permission, so the public website has none of
them ([PUBLIC-SITE.md](PUBLIC-SITE.md)); whether private use does is
Formula 1's to say ([DATA-SOURCES.md](DATA-SOURCES.md#formula-1s-guidelines)).
