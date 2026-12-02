// Registry of every calculation method and simulation model, with versions. Reports record the versions they used.
// Bump a version whenever the maths of an entry changes, so reproduced reports can tell a method change from a data change.

export type VariableStatus = 'implemented' | 'user-entered' | 'not modelled' | 'partial';
export type ModelInfo = {
  id: string; name: string; version: string; kind: 'simulation' | 'method'; championship: 'f1' | 'wec' | 'shared';
  description: string; inputs: string[]; assumptions: string[]; method: string; limitations: string[];
  unsupported: string[]; dataRequirements: string[];
  /** For simulations: what is and isn't modelled. */
  variables?: { name: string; status: VariableStatus; note: string }[];
  uncertainty: string;
  /** How to read the output (documentation page). */
  interpretation?: string;
};

export const MODELS: ModelInfo[] = [
  {
    id: 'f1-strategy', name: 'F1 strategy model', version: '2.1.0', kind: 'simulation', championship: 'f1',
    description: 'Estimates total race time for a sequence of stints so plans can be compared, optionally with Safety Car / VSC periods, traffic after stops and a weather lap-time change.',
    inputs: ['Race laps', 'Base pace (s)', 'Pit-lane loss per stop (s)', 'Stationary time per stop (s)', 'Fuel gain (s/lap)', 'Per compound: offset (s) and degradation (s/lap)', 'Scenarios: compound and laps per stint (1, 2, 3 stops or custom)', 'Optional: SC/VSC periods with their lap time and stop loss', 'Optional: traffic loss after stops', 'Optional: weather lap-time change for a lap range'],
    assumptions: ['Lap time = base + compound offset + degradation × tyre age − fuel gain × (lap − 1).', 'Degradation is linear in tyre age, plus an optional cliff (model 2.1): after the cliff age the lap time grows by an extra amount per lap; no warm-up phase.', 'A green-flag stop costs pit-lane loss + stationary time; a stop on a neutralised lap costs the SC or VSC stop loss instead.', 'Neutralised laps take the SC/VSC lap time when it is longer than the modelled lap; tyres still age and the fuel term still applies.', 'Traffic adds a fixed loss to the first laps after each stop; weather adds a fixed change to a lap range on the same tyres.', 'Tyres start each stint new (age 0).'],
    method: 'Sum of modelled lap times plus stop losses; deterministic. Scenarios with Safety Car periods are compared with the same periods applied to every scenario that enables them.',
    limitations: ['Parameters derived from one race inherit its conditions (weather, track evolution, Safety Car laps removed only where race control flags them).', 'Derived degradation is not fuel-corrected unless you enter a fuel gain.', 'Pit loss comes from MultiViewer when published, otherwise from your input; MultiViewer also publishes SC and VSC stop losses for some circuits.', 'Positions, gaps and the field bunching up behind the Safety Car are not modelled: only this car’s own race time.', 'Traffic and weather are single user-entered numbers, not models of the field or of grip.', 'No probability of a Safety Car is estimated; periods are scenarios you place.'],
    unsupported: ['Overtaking difficulty and track position', 'Changing to wet or intermediate tyres when it rains', 'Tyre allocation limits per weekend', 'Penalties', 'Red flags and free tyre changes'],
    dataRequirements: ['A finished race with stint data (OpenF1) to derive parameters, or manually entered parameters.'],
    variables: [
      { name: 'Linear tyre degradation', status: 'implemented', note: 'Single slope per compound, plus an optional user-entered cliff.' },
      { name: 'Fuel effect', status: 'user-entered', note: 'Only through the fuel gain parameter; 0 means not modelled.' },
      { name: 'Pit lane loss and stationary time', status: 'user-entered', note: 'Constant per stop; no variation with traffic in the pit lane.' },
      { name: 'Safety Car / VSC', status: 'user-entered', note: 'Periods, lap times and stop losses you enter; no probability.' },
      { name: 'Traffic', status: 'user-entered', note: 'Fixed loss on the first laps after each stop; 0 = not modelled.' },
      { name: 'Weather', status: 'user-entered', note: 'Lap-time change for a lap range; compound changes are not modelled.' },
      { name: 'Two dry compounds rule', status: 'implemented', note: 'Checked: a dry race must use at least two different dry compounds.' },
      { name: 'Other sporting regulations', status: 'not modelled', note: 'Not verified automatically.' },
    ],
    uncertainty: 'No confidence figure: the model has not been calibrated against race outcomes. One-at-a-time sensitivity shows how totals and the ranking move with user-defined ranges; only the interquartile range of observed stint degradation slopes is evidence-based.',
  },
  {
    id: 'wec-strategy', name: 'WEC strategy model', version: '2.0.0', kind: 'simulation', championship: 'wec',
    description: 'Estimates laps completed and finishing time in a timed endurance race for a driver rotation and stint plan, optionally with fuel service time, traffic and Safety Car / Full Course Yellow periods.',
    inputs: ['Class (Hypercar or LMGT3; label only, no class rules are built in)', 'Race duration (h)', 'Maximum stint length (laps)', 'Stop time (s)', 'Fuel service time per lap of fuel (s/lap)', 'Driver change time (s)', 'Tyre change time (s)', 'Driver lap times (s)', 'Optional min/max drive time (h)', 'Optional: traffic loss per lap', 'Optional: SC/FCY periods with lap times and stop saving', 'Scenarios: rotation, stint laps, tyre change interval, with or without neutralisations'],
    assumptions: ['Each driver laps at a constant pace, plus a fixed traffic loss on green laps.', 'Each stop costs the stop time, fuel service for the next stint, and a driver change and a tyre change when they happen; services are added one after another.', 'Laps starting inside a SC/FCY period take that lap time when it is longer; a stop made during one saves the entered time.', 'The race ends with the lap in progress when the duration expires.'],
    method: 'Step through stints until the duration expires; deterministic.',
    limitations: ['Fuel and energy limits are represented only by the maximum stint length you enter.', 'Lap times derived from imported timing are medians of clean laps and ignore tyre and fuel phases.', 'Traffic is one number for the whole race, not a model of the other classes.', 'Regulatory values (drive times, stint limits, minimum stop times) are entered by hand with their source; none is built in for any season.'],
    unsupported: ['Slow zones', 'Class-specific regulations (Balance of Performance, energy allocation, minimum stop times)', 'Night/day pace differences', 'Weather', 'Position and gaps to other cars'],
    dataRequirements: ['Driver lap times and a maximum stint length, entered or derived from an imported timing file.'],
    variables: [
      { name: 'Driver stint duration', status: 'user-entered', note: 'Maximum stint length in laps.' },
      { name: 'Minimum / maximum driving time', status: 'user-entered', note: 'Checked only when you enter values from the event regulations.' },
      { name: 'Fuel service', status: 'user-entered', note: 'Time per lap of fuel added; 0 = included in the stop time.' },
      { name: 'Fuel and energy constraints', status: 'partial', note: 'Only as the stint length you enter; no energy model.' },
      { name: 'Pit stop time', status: 'user-entered', note: 'Fixed per stop; can be derived from imported timing (median pit-lane time).' },
      { name: 'Driver change time', status: 'user-entered', note: 'Added when consecutive stints have different drivers.' },
      { name: 'Safety Car / Full Course Yellow', status: 'user-entered', note: 'Periods, lap times and stop saving you enter.' },
      { name: 'Traffic and multiclass interactions', status: 'user-entered', note: 'Fixed loss per green lap; 0 = not modelled.' },
      { name: 'Class-specific regulations', status: 'not modelled', note: 'Not verified automatically.' },
    ],
    uncertainty: 'None given. Deterministic and not calibrated against race outcomes.',
  },
  {
    id: 'tyre-degradation', name: 'Tyre degradation fit', version: '2.0.0', kind: 'method', championship: 'shared',
    description: 'Lap time against tyre age within a stint: linear, piecewise linear and exponential fits compared by AICc.',
    inputs: ['Clean, non-outlier laps of a stint (age, lap time)', 'Fuel correction (s/lap)', 'Outlier threshold'],
    assumptions: ['Linear: lap time = a + b·age. Piecewise linear: a + s₁·age + (s₂ − s₁)·max(0, age − break), continuous at the break. Exponential: a + c·(e^{r·age} − 1).', 'Fuel effect is constant per lap when corrected; without a fuel correction the fit describes the observed lap-time trend, not tyre wear alone.'],
    method: 'Ordinary least squares (piecewise: break searched over interior ages with at least 4 laps each side; exponential: rate searched 0.005–0.5 per lap). Fits need at least 5 clean laps; the piecewise and exponential models need at least 10. Model choice by AICc (k = coefficients + 1): the linear model is kept unless another lowers AICc by at least 2. Fit quality: R² and residual SD; outliers: residuals beyond 3 × 1.4826 × MAD of the selected fit. The linear slope keeps its standard error. Model 1.0.0 (linear only) is kept to reproduce reports created with it.',
    limitations: ['Any fitted trend mixes tyre wear, fuel burn, track evolution, traffic and driver management unless corrected; only fuel can be corrected here, with your assumption.', 'Short stints give unstable fits; with fewer than 5 clean laps only a description is shown (INSUFFICIENT DATA).', 'A lower AICc means a better trade-off between fit and complexity for this stint, not a physical mechanism.'],
    unsupported: ['Traffic', 'Driver management (lift and coast)', 'Temperature effects beyond the reported range'],
    dataRequirements: ['Stint data with compound and lap numbers; timed laps.'],
    uncertainty: 'Standard error of the linear slope and residual SD per fit; no confidence interval for the complex models.',
  },
  {
    id: 'lap-statistics', name: 'Lap statistics', version: '1.0.0', kind: 'method', championship: 'shared',
    description: 'Central tendency, spread, trend and outliers of lap times.',
    inputs: ['Clean lap times', 'Outlier threshold k'],
    assumptions: ['Outliers are laps far from the median relative to the MAD.'],
    method: 'Mean; median; sample SD (n − 1); MAD (unscaled); trend = least-squares slope (s/lap); outliers: |x − median| / (1.4826·MAD) > k.',
    limitations: ['Mixed conditions (wet to dry) inflate spread and trend.'],
    unsupported: ['Causal attribution of lap-time changes'],
    dataRequirements: ['At least two clean laps for SD, three for a trend.'],
    uncertainty: 'Descriptive statistics only.',
  },
  {
    id: 'clean-laps-f1', name: 'F1 clean-lap filter', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Selects laps that represent green-flag pace.',
    inputs: ['OpenF1 laps', 'OpenF1 race control', 'Enabled exclusions'],
    assumptions: ['A lap overlapping a Safety Car, VSC or red-flag period is neutralised.', 'The lap before a pit out-lap is an in-lap.'],
    method: 'Exclude untimed laps, lap 1, out-laps, in-laps and neutralised laps (each exclusion can be switched off).',
    limitations: ['Yellow flags in single sectors are not excluded.'],
    unsupported: ['Traffic detection'],
    dataRequirements: ['Lap start times and durations; race control messages.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'telemetry-alignment', name: 'Telemetry distance alignment', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Puts two laps on a common distance axis and computes the time delta.',
    inputs: ['Car data samples of each lap', 'Lap start time and duration'],
    assumptions: ['Speed is constant between samples (trapezoidal integration).', 'Integrated lap lengths differ only by sampling error, so the comparison lap is scaled to the reference length.'],
    method: 'Trapezoidal integration of speed; samples extended to the timed lap start and end; linear resampling on a 5 m grid (previous sample for gear and DRS); delta = comparison time − reference time per grid point.',
    limitations: ['About 3.7 Hz sampling smooths short events.', 'Integrated delta can differ from the official lap-time difference by a few hundredths.'],
    unsupported: ['GPS-based distance', 'Laps without a recorded lap time'],
    dataRequirements: ['At least 10 speed samples inside the lap.'],
    uncertainty: 'Not quantified.',
  },
  {
    id: 'wec-stints', name: 'WEC stint segmentation', version: '1.0.0', kind: 'method', championship: 'wec',
    description: 'Splits imported timing into stints, pit stops and driving time.',
    inputs: ['Processed timing laps of a car'],
    assumptions: ['A stint ends when a lap crosses the line in the pit lane or the driver changes.', 'Pit-lane time is read from the in-lap or the following lap.'],
    method: 'Sequential scan per car; driving time = sum of that driver’s lap times; clean laps exclude out/in-laps and caution flags. Shown per stint since 0.6 (display only, no change to the segmentation): median and sample SD of clean laps (SD from 3 laps), and pit-lane time medians and SDs for stops with and without a driver change.',
    limitations: ['Tyre compounds and tyre changes are not in the timing data.', 'Pit-lane time combines fuel, tyres, a driver change and any repair; stationary and service times are not in timing files.'],
    unsupported: ['Stationary time vs pit-lane time split', 'Refuelling volume'],
    dataRequirements: ['Car number, lap number, lap time and driver; pit-lane crossing flag for stops.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'pit-stops-f1', name: 'F1 pit stop analysis', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Pit-lane time and stationary time per stop and per team, with stop-to-stop variation, from published pit records.',
    inputs: ['OpenF1 pit records of a race (lap, pit-lane duration, stationary duration where published)', 'Session drivers and teams'],
    assumptions: ['Pit-lane time is used as published (lane duration, else pit duration); stationary time only where the source publishes it.', 'Stops with a pit-lane time outside 8–60 s or a stationary time outside 1–30 s are red-flag stops, penalties, drive-throughs or repairs: listed, but left out of medians and SDs.', 'F1 rules only: no refuelling and no driver changes.'],
    method: 'Stops numbered per driver in time order. Per team: median pit-lane time and median stationary time over the plausible stops; stop-to-stop variation = sample SD (n − 1), shown from 3 stops. Coverage counts how many stops have each value.',
    limitations: ['Pit-lane time depends on the circuit’s pit lane and speed limit: compare teams within one race only.', 'Total pit loss (time lost against staying out) is not measured; Advanced Strategy uses the MultiViewer estimate, labelled as an estimate.', 'Stationary time is published for recent seasons only; elsewhere it is DATA NOT AVAILABLE, never estimated.'],
    unsupported: ['Tyre-service and jack timings', 'Unsafe releases and pit-lane incidents', 'WEC stops (analysed separately from imported timing)'],
    dataRequirements: ['An F1 race session with OpenF1 pit records.'],
    uncertainty: 'Descriptive statistics only; no confidence intervals.',
  },
  {
    id: 'wec-timing-parser', name: 'WEC timing parser and validation', version: '1.1.0', kind: 'method', championship: 'wec',
    description: 'Reads Al Kamel “Analysis” CSV files and checks them before analysis.',
    inputs: ['Original CSV text'],
    assumptions: ['Column names follow the commonly used Analysis layout unless you map them by hand; no genuine Al Kamel export has been tested.'],
    method: 'Encoding from byte-order mark or strict UTF-8 (fallback Windows-1252, or chosen by hand); delimiter detected or chosen; quote-aware splitting; columns mapped automatically by known names or by hand. Files without required columns are refused; the processed copy drops duplicates and unreadable rows; the original bytes are never changed.',
    limitations: ['Unknown layouts are refused rather than guessed.'],
    unsupported: ['PDF timing documents'],
    dataRequirements: ['NUMBER, LAP_NUMBER, LAP_TIME and DRIVER_NAME or DRIVER_NUMBER columns.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'source-comparison', name: 'Source comparison', version: '1.0.0', kind: 'method', championship: 'shared',
    description: 'Aligns two datasets of the same session and compares matching fields.',
    inputs: ['Two datasets with compatible measurement definitions'],
    assumptions: ['Records match on reliable identifiers (driver or car number within one session).'],
    method: 'Key-based alignment; numeric differences with a tolerance; percentage only for ratio-scale values with a non-zero base.',
    limitations: ['Neither source is assumed correct when they disagree.'],
    unsupported: ['Fuzzy name matching', 'Cross-session comparison'],
    dataRequirements: ['Both datasets for the same championship, event and session.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'provider-comparison', name: 'Provider comparison (OpenF1 vs FastF1)', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Compares OpenF1 with a FastF1 export of the same session: coverage and differences per field, sampling rates, timestamp alignment, weather and track status.',
    inputs: ['OpenF1 laps, stints, weather, race control and car data', 'A FastF1 export made with scripts/fastf1/export.py'],
    assumptions: ['Laps match on car number and lap number within one session.', 'Telemetry samples are compared only at identical timestamps (±1 ms).', 'Weather samples and track-status events are paired within 60 s.'],
    method: 'Key-based lap alignment with the source-comparison method (tolerance 0.5 ms for times, none for speeds and tyre age); error metrics of FastF1 − OpenF1; nearest-sample offsets; on/off agreement for the brake.',
    limitations: ['Both providers read the same F1 live-timing feed, so agreement is not independent validation.', 'Tyre-age definitions differ between the providers.', 'No interpolation: telemetry samples at different times are not compared.'],
    unsupported: ['Merging the two providers', 'Deciding which provider is correct'],
    dataRequirements: ['A FastF1 export of a session OpenF1 also holds (2023 onwards). Since 2026 FastF1 needs an F1TV subscription to load timing data.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'openwec-adapter', name: 'OpenWEC adapter and data checks', version: '1.1.0', kind: 'method', championship: 'wec',
    description: 'Turns OpenWEC classification and per-car laps into APEX’s WEC lap structure and checks the session’s data quality (validator openwec-session 1.1.0).',
    inputs: ['OpenWEC classification, per-car laps, stints and caution periods of one WEC session'],
    assumptions: ['Car numbers identify cars within one session.', 'Lap values are OpenWEC’s copy of the timing; nothing is filled in.', 'pit_time_s below 10 s is not a pit-lane time and is dropped.', 'Two rows of one car and lap with identical timing are one crossing (1.1.0); driver names that differ only in case are one driver.'],
    method: 'Field-by-field copy into TimingLap, dropping rows that repeat a lap with identical timing and writing driver names that differ only in case as first seen (1.1.0), with class, team and vehicle from the classification; checks of duplicates, lap gaps, sectors against lap time, lap count and total time against the classification, missing drivers and cars, implausible pit times and unknown classes.',
    limitations: ['Not in the default build (APEX 1.0). A build made with VITE_OPENWEC=1 includes it, but OpenWEC data loads only through the local development server, which adds the owner’s API key: OpenWEC’s written terms (2026-12-01) keep laps, stints and race control for the key holder’s own analysis.', 'OpenWEC is unofficial; its source data are Al Kamel Systems’ public timing exports.', 'API data, not a timing file: it does not stand in for the timing-file validation.', 'No tyre data; OpenWEC’s tyre_age_laps is counted from the stint.'],
    unsupported: ['Other OpenWEC series (ELMS, ALMS, IMSA)', 'OpenWEC’s all-car laps, pace, gaps, pit windows and driver consistency'],
    dataRequirements: ['A WEC session on OpenWEC with a classification and per-car laps.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'wec-race-analysis', name: 'WEC race analysis', version: '1.0.0', kind: 'method', championship: 'wec',
    description: 'Time lost per pit stop (estimated from lap times), lap-time spread per stint and the effect of caution periods, for WEC lap data.',
    inputs: ['WEC laps with lap times, pit-lane crossings, drivers and finish-line flags (imported file or OpenWEC)'],
    assumptions: ['A lap is a caution lap when the flag recorded at the line is not green.', 'The car’s median clean green-flag lap is its reference pace for the pit-loss estimate.'],
    method: 'Pit loss = in-lap + out-lap − 2 × reference (ESTIMATED); spread = 10th, 50th, 90th percentile and IQR of each stint’s clean laps; caution impact = medians of green and caution laps and of the estimated loss for stops under green and under caution.',
    limitations: ['Pit loss combines pit-lane transit, stationary time and the driver change; it is not a measured pit-lane time.', 'Safety Car and Full Course Yellow are not separated: the data does not say which it was.', 'Spread mixes driver, traffic, fuel load and track evolution; no tyre effect is inferred.'],
    unsupported: ['Tyre analysis (no tyre data)', 'Fuel analysis (no fuel data)'],
    dataRequirements: ['Lap times for in-laps, out-laps and clean laps of the car.'],
    uncertainty: 'Not applicable.',
  },
  {
    id: 'corner-analysis', name: 'Corner analysis', version: '1.1.0', kind: 'method', championship: 'f1',
    description: 'Corner sections on a reference lap and per-lap corner metrics from car telemetry on a distance axis.',
    inputs: ['Car data of the selected laps (speed, throttle, brake, gear)', 'Position data of the reference lap', 'MultiViewer corner positions, or distance ranges entered by hand', 'Configurable thresholds'],
    assumptions: ['A published corner lies at the reference-lap distance of the position sample nearest to its corner point.', 'The apex is the lowest speed within the search window around that distance (default 150 m before to 100 m after).', 'Entry and exit are fixed distances before and after the apex (default 150 m each); every lap uses the reference lap’s section boundaries.', 'Comparison laps are scaled to the reference lap’s length before any distance is compared.'],
    method: 'Entry/exit speed: speed interpolated at the section boundaries. Minimum speed: lowest sample in the section. Braking start (MEASURED BRAKE INPUT): first sample of the last brake-on run that starts before the apex and reaches into the brake window (default 350 m), used only when the brake channel validates as on/off (≥ 99 % of values 0 or 100); otherwise (ESTIMATED BRAKING, model 1.1) the start of the last run of at least two sample intervals with deceleration ≥ 8 m/s² from the speed trace; otherwise DATA UNAVAILABLE; duration from its first to its last brake-on sample; deceleration = speed drop / 3.6 / duration when the run lasts ≥ 0.3 s. Throttle application: first crossing of the "on" level (default 20 %) after the lowest throttle in the corner; full throttle: first crossing of the "full" level (default 98 %) after it, searched up to 300 m past the exit. Time through the corner: elapsed time at exit minus at entry. Corner time delta: comparison minus reference over the same section. Speed loss: comparison minus reference speed on the 5 m grid inside the section. Classes: slow below 120 km/h, medium below 200 km/h, high-speed above (minimum speed); heavy braking when ≥ 100 km/h is scrubbed from brake start to apex; acceleration zone when ≥ 80 km/h is gained from apex to exit. All thresholds are configurable.',
    limitations: ['OpenF1 car data is sampled irregularly, typically around 3.7 Hz (the measured median interval is shown with every analysis): at 300 km/h samples are about 20 m apart, so braking points are located to about one sample spacing (shown per corner).', 'The OpenF1 brake channel is on/off: brake pressure, and so braking intensity from the pedal, is not available; deceleration is always ESTIMATED BRAKING from the speed trace.', 'Estimated braking points (no usable brake channel) are less precise than brake-channel points and can miss gentle braking below 8 m/s².', 'Model 1.0.0 (no estimated braking) is kept to reproduce reports created with it.', 'MultiViewer corner positions are unofficial and may describe an older layout (the layout year is shown).', 'Distance is integrated from speed, not measured by GPS.'],
    unsupported: ['WEC: no public car telemetry or positions', 'Lateral acceleration and steering', 'Racing-line comparison beyond the map overlay'],
    dataRequirements: ['Car data with speed for every lap; brake and throttle channels for the braking and throttle metrics; position data for published corners.'],
    uncertainty: 'Sampling resolution only (shown); no statistical uncertainty is computed for single laps.',
  },
  {
    id: 'driver-style', name: 'Driver style comparison', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Measurable differences in braking, throttle and cornering between laps of two to four drivers.',
    inputs: ['Corner metrics of each selected lap (corner analysis 1.0.0)', 'Clean lap times, sector times and speed traps of each driver', 'Car data of the steadiest five consecutive clean laps (optional consistency)'],
    assumptions: ['Driver metrics are compared only over corners where every selected lap has the metric.', 'Statements are made only for differences of at least 10 m (and at least both laps’ sample spacing) for distances, 3 km/h for speeds, 0.05 s for times and 0.05 s for lap-time SD with at least 5 clean laps each.'],
    method: 'Per corner metrics from corner analysis, averaged (or summed for time) over the common corners. Driving-pattern consistency: SD across laps of the braking start and minimum speed per corner, averaged over corners with data in at least 3 laps.',
    limitations: ['Car and driver effects are not separated; only teammates share a car.', 'Different sessions differ in fuel, tyres and track conditions; compatibility warnings are shown, never corrected.', 'No subjective labels (aggressive, smooth) are produced: no validated metric exists for them.'],
    unsupported: ['Steering, lateral acceleration, brake pressure', 'WEC drivers (no public telemetry)'],
    dataRequirements: ['Car data of each selected lap; the same circuit for every slot.'],
    uncertainty: 'Thresholds above sampling resolution; no confidence intervals are computed.',
  },
  {
    id: 'performance-index', name: 'Engineering performance index', version: '2.0.0', kind: 'method', championship: 'f1',
    description: 'Separate indexes summarising measurable performance relative to a chosen baseline, as performance ratios.',
    inputs: ['Metric values per entity (laps, clean laps, corner metrics, stints)', 'Baseline entity', 'Component weights (must total 100 %)', 'Entity context: car, circuit, session, season, weather, tyre compound, sampling interval'],
    assumptions: ['Only ratio-scale metrics with positive values inside a documented valid range are combined; values outside the range are excluded, never clamped.', 'Performance ratio R = baseline / value when lower is better, value / baseline when higher is better; R = 1 is the baseline.'],
    method: 'Index = exp(Σ wᵢ·ln Rᵢ / Σ wᵢ), the weighted geometric mean of the ratios over components valid for every entity. The percent shown is (R − 1) × 100, which is always above −100 %. Components missing or out of range for any entity are excluded for all entities and listed; the remaining weights are rescaled. Below 50 % of the original weight the index is INSUFFICIENT DATA. Compatibility: different circuits, different cars (driver index) and different seasons (vehicle index) make a comparison NOT COMPARABLE; different seasons, sessions, session types, weather, tyre compounds and sampling intervals give VALID WITH WARNINGS. Model 1.0.0 (percent differences, unbounded below −100 %) is kept only to reproduce reports created with it.',
    limitations: ['Scores are relative to the baseline and the entities compared; they are not absolute ratings.', 'The Driver Performance index is computed only for the same car; the others include both driver and car effects.', 'Warnings flag differing conditions; nothing is corrected for them.', 'Valid ranges are plausibility limits for F1 data, not regulatory values.'],
    unsupported: ['Combining unrelated categories into one overall score', 'WEC entities (no public telemetry)'],
    dataRequirements: ['The same circuit for every entity; enough clean laps for the statistical components (shown per metric).'],
    uncertainty: 'Not computed; the number of observations is shown for every metric.',
  },
  {
    id: 'historical-performance', name: 'Historical performance', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Driver, team and circuit history across seasons with measures that are comparable between circuits.',
    inputs: ['Jolpica results, qualifying, pole times', 'Optional Jolpica lap times (1996+) and pit stops (2012+)', 'OpenF1 weather and stints (2023+) for circuit conditions'],
    assumptions: ['Qualifying gap = best of Q1–Q3 / pole time − 1.', 'Race pace = median of approximate clean laps / the race winner’s − 1; clean laps exclude lap 1, pit in- and out-laps and laps over 107 % of the driver’s median.', 'Status text is classed by documented keyword rules (finished, lapped, mechanical, incident, other).'],
    method: 'Per race rows; season summaries use medians for gaps and counts for completion and DNF classes. Circuit history flags regulation eras (2014, 2017, 2022, 2026), unknown layout changes and, from 2023, track temperature, rain and compounds. Lap analysis is limited to the latest 30 races per query.',
    limitations: ['Jolpica has no Safety Car flags: neutralised laps fall out only through the 107 % rule.', 'Finishing positions mix driver, car, strategy, incidents and reliability.', 'Status classes are keyword rules on free text and can misclass unusual statuses.', 'Conditions before 2023 are unknown; layout changes are not recorded.'],
    unsupported: ['Sector history before 2023', 'Normalising across regulation eras', 'WEC (separate module from the WEC dataset)'],
    dataRequirements: ['Jolpica coverage for the chosen seasons; lap times from 1996, pit stops from 2012.'],
    uncertainty: 'Not computed; per-race values and medians are shown with coverage.',
  },
  {
    id: 'race-event-frequency', name: 'Race event frequency', version: '1.0.0', kind: 'method', championship: 'shared',
    description: 'Historical frequency of Safety Car and VSC deployments (F1, OpenF1 2023+) and observed SC/FCY periods in imported WEC timing.',
    inputs: ['OpenF1 race sessions, race-control Safety Car messages, rainfall samples', 'Imported WEC timing files (finish-line flag)'],
    assumptions: ['A deployment is a “SAFETY CAR DEPLOYED” or “VIRTUAL SAFETY CAR / VSC DEPLOYED” message.', 'A race counts as wet when any rainfall sample was recorded during the session.', 'WEC periods are runs of consecutive laps of the car with most laps flagged FCY or SC.'],
    method: 'Counts always; share of races with at least one deployment only from 5 races; Wilson 95 % interval only from 10 races. WEC frequency only from 5 imported files.',
    limitations: ['The Wilson interval assumes independent races with one common probability, which circuits, seasons and weather violate; it is indicative.', 'Historical frequency is not a forecast.', 'No documented historical WEC dataset exists; imported files are user data.'],
    unsupported: ['Predicting future neutralisations', 'Red flags and slow zones'],
    dataRequirements: ['OpenF1 race control (2023+); WEC timing files with a flag column.'],
    uncertainty: 'Wilson score interval (two-sided, z = 1.96) for the share when at least 10 races exist; nothing for single races or forecasts.',
  },
  {
    id: 'telemetry-quality', name: 'Telemetry data quality', version: '1.0.0', kind: 'method', championship: 'f1',
    description: 'Checks car data before analysis and measures its actual sampling.',
    inputs: ['OpenF1 car data of a lap', 'Lap start time and duration', 'Expected session and driver'],
    assumptions: ['A gap is an interval over twice the median and over 1 s.', 'The brake channel is valid when at least 99 % of its values are 0 or 100.'],
    method: 'Sampling statistics from the timestamps inside the lap (samples, median interval, frequency, range, gaps, duplicates, coefficient of variation, lead and trail). Checks: missing samples, duplicate timestamps, irregular intervals (CV > 0.5), invalid values (speed 0–400 km/h, throttle 0–100 %, gear 0–8, rpm 0–20000), non-binary brake, top speed below 120 km/h on a timed lap (unit problem), session or driver mismatch, lap coverage (edges over 2 s).',
    limitations: ['Plausibility ranges are for F1 cars; they cannot detect values that are wrong but plausible.'],
    unsupported: ['Sensor calibration', 'WEC (no telemetry)'],
    dataRequirements: ['Car data with timestamps.'],
    uncertainty: 'Not applicable.',
  },
];

export const model = (id: string) => MODELS.find(m => m.id === id);
export const methodRefs = (...ids: string[]) => ids.map(id => ({ id, version: model(id)?.version ?? 'unknown' }));

/** Recorded versions whose behaviour the current code reproduces: legacy paths in the runners, or proven equivalence (strategy models without the newer inputs). */
export const REPRODUCIBLE_VERSIONS: Record<string, string[]> = {
  'performance-index': ['1.0.0'], 'corner-analysis': ['1.0.0'], 'tyre-degradation': ['1.0.0'], 'f1-strategy': ['1.0.0', '2.0.0'], 'wec-strategy': ['1.0.0'],
};

/** Model validation statuses (APEX 0.7). Passing automated tests never makes a model VERIFIED. */
export type ValidationStatus = 'VERIFIED' | 'VALIDATED WITH LIMITATIONS' | 'VALIDATION IN PROGRESS' | 'VALIDATION FAILED' | 'NOT VALIDATED' | 'DATA NOT AVAILABLE';
export const VALIDATION_CRITERIA: Record<ValidationStatus, string> = {
  VERIFIED: 'A recorded comparison with an independent reference, on real data covering the intended use, met a pass rule that was fixed and justified before the run; the implementation tests pass and reports reproduce. Automated tests alone never qualify.',
  'VALIDATED WITH LIMITATIONS': 'As VERIFIED, but the recorded comparison covers only part of the intended use (named sessions, circuits or conditions) or the reference is not fully independent; the limits are stated.',
  'VALIDATION IN PROGRESS': 'A validation against an independent reference has been designed (dataset, method and pass rule defined) but no complete result is recorded yet.',
  'VALIDATION FAILED': 'A recorded comparison with an independent reference did not meet the pass rule fixed for the intended use. The outputs are still shown and marked, but must not be relied on for that use.',
  'NOT VALIDATED': 'Implementation tests only (synthetic data with known answers). An independent reference exists, but no comparison on real data has been recorded.',
  'DATA NOT AVAILABLE': 'No independent reference is available to APEX (for example brake pressure, tyre wear or genuine WEC timing files), or this release includes no result from the only data that could be used, so the model has no published validation.',
};
export type ModelValidation = {
  status: ValidationStatus; date: string; reason: string; tests: string[]; realData: string[]; reference: string;
  /** What the outputs are for; pass rules are defined against this use. */
  intendedUse: string;
  outputs: string[];
  /** Data used to fit or calibrate the model; validation must use other data. */
  calibration: string;
  /** Independent data used (or needed) for validation, and how. */
  validationData: string; methodology: string;
  /** Status of individual outputs when they differ; each claim needs a record in private/data/real-validation.json; public index src/data/real-validation-public.json. */
  components?: { name: string; status: ValidationStatus; note: string }[];
};

/**
 * Evidence per model. Implementation tests are re-run by scripts/record-validation.ts (src/data/validation-runs.json);
 * real-data comparisons by scripts/validate-real.ts (private/data/real-validation.json; public index src/data/real-validation-public.json). VERIFIED, VALIDATED WITH LIMITATIONS
 * and VALIDATION FAILED must point to such a record (checked in models.test.ts).
 */
export const VALIDATION: Record<string, ModelValidation> = {
  'f1-strategy': { status: 'NOT VALIDATED', date: '2026-11-20', tests: ['src/lib/strategy.test.ts'], realData: ['Parameters derived from OpenF1 2026 races in the browser (a use, not a validation)'], reference: 'Actual race times and stint plans (Jolpica, OpenF1)',
    intendedUse: 'Compare entered race plans with each other under stated assumptions.', outputs: ['Estimated race time per scenario', 'Gap to the best entered scenario by lap', 'Sensitivity of totals and ranking'],
    calibration: 'Parameters entered by the user or derived from one race (degradation slopes, pit loss).', validationData: 'None recorded. An out-of-sample backtest would need parameters from one race and actual times from another.', methodology: 'Not performed.',
    reason: 'Implementation tests only. Real race times exist, but no out-of-sample comparison has been recorded. Note: degradation slopes derived from stints did not predict held-out laps better than constant pace in the 0.7 real-data validation (tyre-degradation), which weakens derived parameters.' },
  'wec-strategy': { status: 'DATA NOT AVAILABLE', date: '2026-11-20', tests: ['src/lib/strategy.test.ts'], realData: [], reference: 'Genuine WEC lap timing for whole races (not accessible)',
    intendedUse: 'Compare entered stint and driver plans for a timed endurance race.', outputs: ['Laps completed', 'Finishing time and time at equal distance', 'Driving time per driver'],
    calibration: 'Parameters entered by the user or derived from an imported timing file.', validationData: 'Genuine whole-race WEC timing would be needed; none is accessible.', methodology: 'Not possible with accessible data.',
    reason: 'Validating laps completed and stop timing needs genuine lap timing for whole races; the official timing site requires a login and no genuine export has been available.' },
  'tyre-degradation': { status: 'VALIDATED WITH LIMITATIONS', date: '2026-11-20', tests: ['src/analysis/tyreModels.test.ts', 'src/analysis/realValidation.test.ts', 'src/analysis/tyres.test.ts'], realData: ['Dry stints of the last four finished 2026 races (OpenF1), held-out laps (0.7)', 'Dry stints of the last eight finished 2026 races, errors by horizon (0.8)'], reference: 'Observed lap times of the later laps of each stint, never used for fitting',
    intendedUse: 'Describe how lap times evolve over a stint (trend per lap of tyre age) and predict at most 3 laps beyond the fitted laps.', outputs: ['Fitted lap-time trend per stint (linear, piecewise, exponential)', 'Selected model by AICc', 'Rate at the end of the stint', 'Lap times for the next 3 laps (ESTIMATED)'],
    components: [
      { name: 'Prediction 1–3 laps after the last fitted lap', status: 'VALIDATED WITH LIMITATIONS', note: '0.8: better than constant pace in more than half of the stints, as the pass rule requires; dry 2026 races only. The measured figures are withheld from the public copy.' },
      { name: 'Prediction 4 or more laps ahead (extrapolation)', status: 'VALIDATION FAILED', note: '0.8: not better than constant pace in more than half of the stints at 4–6, 7–10 or 11+ laps; 0.7: worse than constant pace over the last 40 % of stints. The app gives no number there (NOT SUPPORTED).' },
    ],
    calibration: 'Each stint’s own clean laps (in the tool). In the validation: the first 60 % of each stint.', validationData: 'The last 40 % of each stint, never used for fitting; dry compounds, traffic, SC/VSC, in/out-laps and outliers removed.',
    methodology: 'Predict the held-out laps from the fit and compare with a constant-pace baseline (scripts/validate-real.ts).',
    reason: 'The 0.8 horizon study (rule fixed before the run) found the selected model better than constant pace up to 3 laps beyond the laps it was fitted on, and not beyond; the 0.7 check of the whole remaining stint failed. The app predicts at most 3 laps ahead and says NOT SUPPORTED further out. The trend mixes tyre wear with fuel burn, track evolution and traffic; tyre wear itself is not measured.' },
  'lap-statistics': { status: 'VERIFIED', date: '2026-11-20', tests: ['src/lib/stats.test.ts', 'src/analysis/realValidation.test.ts'], realData: ['Clean-lap sets of the last four finished 2026 races (OpenF1)'], reference: 'Python standard library statistics module, run on the same laps',
    intendedUse: 'Summarise a set of clean lap times (centre, spread, trend).', outputs: ['Mean', 'Median', 'Sample SD', 'MAD (unscaled)', 'Least-squares trend (s/lap)'],
    calibration: 'None (no parameters).', validationData: 'The same real lap sets given to an independent implementation.', methodology: 'Largest absolute difference over every statistic and set; rule ≤ 1e-9.',
    reason: 'Every value on the real lap sets equals Python’s statistics module within the rule (1e-9). This verifies the computation; whether a statistic is meaningful for mixed laps is a separate question. The outlier rule is APEX’s own definition and is not covered.' },
  'clean-laps-f1': { status: 'NOT VALIDATED', date: '2026-11-20', tests: ['src/data/f1/laps.test.ts'], realData: [], reference: 'An independent classification of green-flag laps (race control and timing)',
    intendedUse: 'Choose laps that represent green-flag pace.', outputs: ['Clean or excluded per lap, with the reason'], calibration: 'None (rules).', validationData: 'None available as an independent labelled set.', methodology: 'Not performed.',
    reason: 'Exclusion rules tested on synthetic laps; not compared with an independent classification of real laps.' },
  'telemetry-alignment': { status: 'VALIDATION FAILED', date: '2026-11-20', tests: ['src/lib/telemetry.test.ts', 'src/analysis/realValidation.test.ts'], realData: ['Laps of the 2026 São Paulo GP qualifying and race (0.7, raw distance)', 'Laps of the 2026 Austin and Mexico City qualifying and races (0.8, scaled as the chart draws)'], reference: 'Official sector times (timing loops at fixed positions)',
    intendedUse: 'Compare two laps over distance and show where time is gained or lost (time delta).', outputs: ['Integrated distance', 'Channels on a common distance grid', 'Time delta between laps'],
    calibration: 'None (integration of the speed channel).', validationData: 'Official sector times of the same laps, not used by the method except as the lap boundaries.', methodology: 'Telemetry time to reach each sector loop (session median position) minus the official cumulative sector time (scripts/validate-real.ts).',
    reason: 'Failed twice at the 0.10 s limit. 0.7 measured raw integrated distance; 0.8 measured the scaled alignment the chart actually uses on new circuits: Austin qualifying and the Mexico City race passed, the Austin race and Mexico City qualifying did not, and laps with car-data gaps are distorted by scaling. Time-fraction alignment is worse in races; halving the sampling rate changes little; same-car and cross-car pairs err alike. Between different cars, small deltas are not resolved; the chart marks the measured limit.' },
  'wec-stints': { status: 'VALIDATED WITH LIMITATIONS', date: '2026-12-02', tests: ['src/data/wec/timing.test.ts', 'src/data/wec/openwec.test.ts'], realData: ['4,330 OpenWEC stints of the eight WEC 2025 races'], reference: 'OpenWEC’s own stint segmentation of the same laps (not independent); genuine timing exports are not accessible',
    intendedUse: 'Split WEC timing into stints, stops and driving time.', outputs: ['Stints', 'Pit stops and driver changes', 'Driving time per driver'], calibration: 'None (rules).', validationData: 'OpenWEC /stints for the WEC 2025 races; genuine timing exports still not available.', methodology: 'Each OpenWEC stint’s first and last lap compared with APEX’s stints of the same car; rule ≥ 95 % fixed before the run (validation script of 0.8–0.9, not in the 1.0 source).',
    reason: 'On OpenWEC API data for the eight WEC 2025 races, all 4,330 of OpenWEC’s stints match an APEX stint exactly with adapter 1.1.0 (rule ≥ 95 %; 96.7 % in 0.8, where laps OpenWEC sends twice were counted twice). Both segment the same laps, so this shows consistency between two methods, not an independent truth; genuine timing files remain untested. Published under OpenWEC’s written terms (2026-12-01). Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.' },
  'pit-stops-f1': { status: 'VALIDATED WITH LIMITATIONS', date: '2026-11-20', tests: ['src/analysis/pitStops.test.ts', 'src/analysis/realValidation.test.ts'], realData: ['Matched stops of the last four finished 2026 races (OpenF1 and Jolpica)'], reference: 'Jolpica F1 pit-stop durations for the same races',
    intendedUse: 'Show pit-lane and stationary time per stop and team within one race.', outputs: ['Pit-lane time per stop', 'Stationary time per stop (where published)', 'Team medians and stop-to-stop SD'],
    calibration: 'None.', validationData: 'Jolpica pit-stop durations, matched by car number and lap.', methodology: 'Difference OpenF1 − Jolpica per matched stop; rule ≥ 95 % within 0.1 s.',
    components: [
      { name: 'Pit-lane time', status: 'VALIDATED WITH LIMITATIONS', note: 'Every matched stop within 0.1 s of Jolpica (the rule). Both may come from the same official timing: this shows consistent publication, not measurement accuracy.' },
      { name: 'Stationary time', status: 'DATA NOT AVAILABLE', note: 'No independent source publishes stationary times.' },
    ],
    reason: 'Pit-lane times agree with Jolpica for every matched stop in four 2026 races (scope limited to those races; agreement of two publications, not an independent measurement). Stationary time has no independent reference.' },
  'wec-timing-parser': { status: 'DATA NOT AVAILABLE', date: '2026-11-20', tests: ['src/analysis/csv.test.ts', 'src/analysis/validation.test.ts', 'scripts/validate-wec-file.test.ts'], realData: [], reference: 'Genuine Al Kamel exports (not accessible)',
    intendedUse: 'Read and validate imported WEC timing files.', outputs: ['Validation report', 'Processed copy'], calibration: 'None.', validationData: 'Genuine exports; none available.', methodology: 'Run npm run validation:wec -- <file> --source "…" --genuine on a genuine file; the record (hash, source, settings, versions, results) is appended to src/data/wec-file-validation.json. No genuine file has been run.',
    reason: 'Parser and validation tested with synthetic files only (docs/WEC-REAL-DATA-VALIDATION.md); genuine-file test NOT PERFORMED.' },
  'source-comparison': { status: 'VALIDATED WITH LIMITATIONS', date: '2026-11-22', tests: ['src/analysis/compare.test.ts'], realData: ['Lap rows of four 2026 races (Singapore, United States, Mexico City, Brazil): OpenF1 against Jolpica (1.0)'], reference: 'An independent implementation of the same comparison rule (validation script); which provider is right is not judged',
    intendedUse: 'Show where two sources disagree for the same session.', outputs: ['MATCH, DIFFERENCE or MISSING per record'], calibration: 'None.', validationData: 'OpenF1 and Jolpica F1 lap times of four 2026 races (non-commercial use; licences in DATA_ATTRIBUTION.md).', methodology: 'scripts/validate-f1-sources.ts: compareSources with the Source Comparison page’s lap-time field (tolerance 0.0005 s) against an independent implementation; rules fixed before the run and recorded with the validation records.',
    components: [
      { name: 'Lap-time comparison on real data', status: 'VALIDATED WITH LIMITATIONS', note: 'Every lap row classified (MATCH, DIFFERENCE, MISSING) and differenced exactly as the independent implementation does (rule 100 %).' },
      { name: 'Classification, pit-stop and position comparisons', status: 'NOT VALIDATED', note: 'Not covered by the real-data check; tested on synthetic records.' },
    ],
    reason: 'On real OpenF1 and Jolpica lap data the comparison computes exactly what its rule says, on every row. This checks the computation, not which provider is right. About the data: the providers agree on every lap after lap 1; the disagreements are all on lap 1, where OpenF1’s time is longer than Jolpica’s, so the data check (99 % agreement) failed. Neither provider documents how it times lap 1, so the cause is not known; APEX’s clean-lap filter leaves lap 1 out by default.' },
  'provider-comparison': { status: 'DATA NOT AVAILABLE', date: '2026-11-20', tests: ['src/analysis/providerCompare.test.ts', 'scripts/fastf1/test_export.py'], realData: [], reference: 'A real FastF1 export of a session OpenF1 also holds (needs F1TV; not available)',
    intendedUse: 'Show where OpenF1 and FastF1 differ for the same session before either is used.', outputs: ['Counts, matches, differences and error metrics per field', 'Sampling rates and timestamp offsets', 'Weather and track-status pairing'],
    calibration: 'None.', validationData: 'None: no real FastF1 export could be obtained without an F1TV subscription.', methodology: 'Not performed on real data; the arithmetic is tested on a synthetic export.',
    reason: 'Tested only on a synthetic export generated from a fake FastF1 session. Since 2026 FastF1 needs an F1TV subscription to load any timing data; none was available, so no real comparison was run.' },
  'openwec-adapter': { status: 'VALIDATION FAILED', date: '2026-12-02', tests: ['src/data/wec/openwec.test.ts'], realData: ['WEC 2025: 8 races, 314 cars from OpenWEC’s public endpoints (API data)'], reference: 'The classification of the same WEC races (laps completed, total time), published separately by OpenWEC',
    intendedUse: 'Bring WEC lap data into APEX without missing, duplicated or mis-timed laps (only where OpenWEC may be used).', outputs: ['Transformed laps (TimingLap)', 'Data-quality report'],
    calibration: 'None.', validationData: 'WEC 2025 races from OpenWEC’s public endpoints (API data, not timing files).', methodology: 'Lap completeness and lap-time sums against the classification, pass rules fixed before the run (validation script of 0.8–0.9, not in the 1.0 source). 0.9 traced each failed car in the same responses (docs/OPENWEC-RACE-TIME-INVESTIGATION.md); no rule or record changed.',
    components: [
      { name: 'Lap completeness against the classification', status: 'VALIDATED WITH LIMITATIONS', note: 'All 314 cars have exactly the laps the classification counts (rule ≥ 98 %, 0.8 and again with 1.1.0); laps and classification come from the same provider. 22 cars’ laps arrive twice from OpenWEC; 1.1.0 keeps each lap once.' },
      { name: 'Lap times against the classified race time', status: 'VALIDATION FAILED', note: '251 of 277 classified cars within 1 s (90.6 %, rule ≥ 95 %; reproduced in 0.9 from the same responses and unchanged with adapter 1.1.0). 0.9 investigation: in 23 of the 26 the lap times add up exactly to OpenWEC’s own elapsed time at the finish and the classified time is above it, by a multiple of 5 s in 18 cars (consistent with time penalties; OpenWEC publishes none, so not verified) and by 53 or 58 s in 5 Fuji cars (cause unknown). In the other 3 (Losail #60, Spa #83, Le Mans #15) one lap carries a normal lap time while the timing clock moves on 1.3–3.0 h: a long stop the lap times leave out and the classification includes. APEX stints are not affected (the stop falls between stints).' },
    ],
    reason: 'Lap data is complete against the classification, but lap times do not add up to the classified race time for 26 of 277 cars, more than the 5 % allowed. The 0.9 investigation traced every case: 23 differences are in the classified time (penalties likely, not verified) and 3 are long stops that lap times leave out. The status stays failed: the rule is unchanged and no independent source confirms the causes. Take race times from the classification, not from summed laps. The integration is not in the default build; a build made with VITE_OPENWEC=1 loads its data only through the local development server, with the owner’s API key. Published under OpenWEC’s written terms (2026-12-01). Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.' },
  'wec-race-analysis': { status: 'NOT VALIDATED', date: '2026-11-20', tests: ['src/data/wec/openwec.test.ts'], realData: [], reference: 'Official pit-lane timing and Race Control caution records (not available to APEX)',
    intendedUse: 'Compare stops, stint pace spread and caution effects within one WEC race.', outputs: ['ESTIMATED time lost per stop', 'Lap-time spread per stint', 'Caution impact'],
    calibration: 'None.', validationData: 'None: no independent pit-lane timing or caution records exist for APEX.', methodology: 'Not performed.',
    components: [
      { name: 'Time lost per stop (ESTIMATED)', status: 'DATA NOT AVAILABLE', note: 'No independent pit-lane timing; the estimate comes from lap times.' },
      { name: 'Lap-time spread per stint', status: 'NOT VALIDATED', note: 'Descriptive statistics of the wec-stints clean laps; tested on synthetic laps.' },
      { name: 'Caution impact', status: 'NOT VALIDATED', note: 'Caution laps come from finish-line flags; Safety Car and FCY are not distinguished.' },
    ],
    reason: 'Tested on synthetic laps with known answers. There is no independent reference for pit losses or caution periods.' },
  'corner-analysis': { status: 'VALIDATION FAILED', date: '2026-11-20', tests: ['src/analysis/corners.test.ts', 'src/analysis/realValidation.test.ts'], realData: ['Braking zones of the 2026 São Paulo GP (0.7)', 'Braking zones at Austin and Mexico City 2026 (0.8)'], reference: 'Measured on/off brake channel for the estimated braking point; nothing public for the other metrics',
    intendedUse: 'Compare corner entry, minimum and exit speeds, braking and throttle points between laps.', outputs: ['Entry, minimum and exit speed', 'Braking start, duration, deceleration', 'Throttle application', 'Corner time and delta'],
    calibration: 'None (thresholds are configurable settings).', validationData: 'Braking points: the measured brake channel of the same laps. Other metrics: none available.', methodology: 'Corner metrics computed with and without the brake channel over the same sections (scripts/validate-real.ts).',
    components: [
      { name: 'ESTIMATED BRAKING start (speed-derived)', status: 'VALIDATION FAILED', note: '0.7 (São Paulo) and 0.8 (Austin, Mexico City): fewer zones within two sample spacings than the rule requires (80 %); the large errors are early starts where speed falls without braking (lift, coasting, engine braking). A threshold chosen on São Paulo failed on the new circuits too, so 8 m/s² stays.' },
      { name: 'MEASURED BRAKE INPUT start (on/off channel)', status: 'DATA NOT AVAILABLE', note: 'Directly measured on/off channel; no independent reference for its timing.' },
      { name: 'Speeds, throttle, corner time', status: 'DATA NOT AVAILABLE', note: 'Derived from measured channels; no public reference (GPS distance, team data) to compare with.' },
    ],
    reason: 'The speed-derived braking estimate failed against the measured brake channel twice, on different circuits. The measured channel validates on most OpenF1 laps, so the estimate is used rarely; where it is, it is labelled ESTIMATED and says that it failed validation. Other metrics have no independent reference.' },
  'driver-style': { status: 'DATA NOT AVAILABLE', date: '2026-11-20', tests: ['src/analysis/perfIndex.test.ts'], realData: ['OpenF1 2026 laps (run without a reference)'], reference: 'Team data or video review (not available)',
    intendedUse: 'Neutral statements of measured differences between drivers’ laps.', outputs: ['Braking, throttle and cornering differences above thresholds'], calibration: 'None.', validationData: 'None available.', methodology: 'Not possible with accessible data.',
    reason: 'Statement thresholds and neutrality tested on synthetic laps; no public reference for driving-style differences exists. It builds on corner metrics, whose speed-derived braking estimate failed validation (used only without a valid brake channel).' },
  'performance-index': { status: 'DATA NOT AVAILABLE', date: '2026-11-20', tests: ['src/analysis/perfIndex.test.ts', 'src/analysis/runners.test.ts'], realData: [], reference: 'None exists for a constructed index',
    intendedUse: 'Relative comparison against a chosen baseline within stated compatibility.', outputs: ['Five component indexes as performance ratios'], calibration: 'None (weights are user settings).', validationData: 'None can exist for a constructed index.', methodology: 'Internal consistency and edge-case tests only (zero, negative, missing, extreme values).',
    reason: 'A constructed index has no independent ground truth. It is checked for internal consistency (normalisation, weights, exclusion, compatibility, zero/negative/missing/extreme inputs) and reproducibility only.' },
  'historical-performance': { status: 'NOT VALIDATED', date: '2026-11-20', tests: ['src/analysis/history.test.ts'], realData: ['Jolpica and OpenF1 queries run in the browser'], reference: 'Official FIA classifications',
    intendedUse: 'Trends of relative measures across races.', outputs: ['Status classes', 'Gap to pole', 'Race pace relative to the winner'], calibration: 'None.', validationData: 'None recorded.', methodology: 'Not performed.',
    reason: 'Status classes, gaps and clean-lap pace tested on synthetic data; Jolpica results not compared with official FIA classifications.' },
  'race-event-frequency': { status: 'NOT VALIDATED', date: '2026-11-20', tests: ['src/analysis/eventFrequency.test.ts'], realData: ['OpenF1 race control 2023–2026 (counted, not cross-checked)'], reference: 'FIA race documents',
    intendedUse: 'How often Safety Cars and VSCs happened in a sample of races.', outputs: ['Counts', 'Share and Wilson interval'], calibration: 'None.', validationData: 'FIA documents (not machine-readable for APEX).', methodology: 'Not performed.',
    reason: 'Deployment counting and the Wilson interval tested on synthetic messages; counts from real race control not compared with an independent record.' },
  'telemetry-quality': { status: 'NOT VALIDATED', date: '2026-11-20', tests: ['src/analysis/telemetryQuality.test.ts'], realData: [], reference: 'Real samples with independently known faults',
    intendedUse: 'Flag sampling problems before telemetry metrics are calculated.', outputs: ['PASS, WARN or FAIL per check'], calibration: 'None.', validationData: 'None labelled.', methodology: 'Not performed.',
    reason: 'Checks tested on synthetic samples with injected gaps, duplicates and invalid values; not compared with independently known faults in real data.' },
};

/** How to read each model's output. */
/**
 * What the 0.8 revalidation found, for the outputs it applies to. The sizes of the alignment and braking errors are
 * withheld: they are computed from OpenF1 data (DATA_ATTRIBUTION.md). models.test.ts checks this against the records.
 */
export const MEASURED_UNCERTAINTY = {
  alignmentRecord: 'real-20261120030342-alignment08',
  brakingRecord: 'real-20261120030342-braking08',
  /** Laps beyond the last fitted lap for which the selected stint model beat constant pace in most stints. */
  tyreSupportedAhead: 3, tyreRecord: 'real-20261120030342-tyrehorizon08',
} as const;

export const INTERPRETATION: Record<string, string> = {
  'f1-strategy': 'Estimated total race time per entered plan; compare plans with each other, never with real race times. The fastest entered scenario is not an optimum.',
  'wec-strategy': 'Laps completed and time at equal distance per entered plan under the stated inputs.',
  'tyre-degradation': 'Observed lap-time trend per stint; fuel-corrected values are estimates. A selected model is the best AICc trade-off for that stint, not a physical mechanism.',
  'lap-statistics': 'Spread and trend of clean lap times; lower SD and MAD mean more consistent laps.',
  'clean-laps-f1': 'Which laps represent green-flag pace; excluded laps are listed with the reason.',
  'telemetry-alignment': 'Positive delta: the comparison lap is behind the reference at that distance.',
  'wec-stints': 'Stints, stops and driving time per driver from imported timing.',
  'wec-timing-parser': 'VALID, VALID WITH WARNINGS or INVALID, with every issue listed by row.',
  'source-comparison': 'MATCH, DIFFERENCE or MISSING per record; neither source is assumed correct.',
  'provider-comparison': 'Counts, matches and differences per field between OpenF1 and FastF1 for one session; a difference shows the providers disagree, not which one is right.',
  'openwec-adapter': 'Laps as OpenWEC publishes them, in APEX’s WEC structure, with a data-quality report; API data, never official.',
  'wec-race-analysis': 'Estimated time lost per stop (not a measured pit-lane time), stint pace spread and caution effects within one race.',
  'corner-analysis': 'Per corner speeds, braking and throttle points and time; differences are comparison minus reference over the same section.',
  'driver-style': 'Neutral statements of measured differences above stated thresholds; no ranking and no subjective labels.',
  'performance-index': 'Performance ratio to the baseline: 1.05× = 5 % better on the weighted components; valid only within the stated compatibility.',
  'historical-performance': 'Trends of relative measures across races; absolute lap times are per race only.',
  'race-event-frequency': 'How often an event happened in the sample; not the probability of the next race.',
  'telemetry-quality': 'PASS, WARN or FAIL per check before any metric is calculated.',
  'pit-stops-f1': 'Lower median stationary time = quicker tyre service in this race; pit-lane time includes it and depends on the circuit. Flagged stops are not service performance.',
};
