# OpenWEC race-time check: investigation (APEX 0.9.0)

> Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.
>
> Published on 2026-12-02 under OpenWEC's written terms of 2026-12-01, which allow results computed from its data
> with this attribution. Only computed figures are shown: differences, counts and lap or stint numbers. Raw values
> (lap sums, classified times, times of day) and OpenWEC's responses stay out of this repository.

The 0.8 check "lap times against the classified race time" (`openwec-adapter`, record
`real-20261119210047-wec-totaltime`) FAILED: 251 of 277 classified cars within 1 s (90.6 %, rule ≥ 95 %). This
document traces each of the 26 other cars. **Nothing was subtracted, no rule changed and no status changed**:
`openwec-adapter` stays VALIDATION FAILED. Official classification remains the source for race results.

## How it was done (reproducible)

In APEX 0.9 with an investigation script (per-car logic unit-tested). The scripts that read OpenWEC were taken out of
the source in 1.0, so this is a record of the 0.9 run:

1. Reads **only** the cached responses of the 0.8 run (local cache, never committed: OpenWEC's terms keep raw
   responses out of public repositories) and stops unless their dataset SHA-256 equals the recorded one
   (`f1db621670974ece3e24ce38145616f3729fbd9ff9df37761287a0c4d9996506`, 339 responses).
2. Recomputes the 0.8 check unchanged and stops unless it gives 251 of 277: **reproduced** (2026-11-22).
3. For every car outside 1 s, from the published fields only: lap rows, duplicated rows, missing lap numbers, laps
   without a time, the timing's own elapsed time at the last lap (`elapsed_raw`), the largest jump of that clock
   beyond a lap time (with the time of day, `hour_raw`), `gap_to_first_s` against the winner's time, and the APEX
   stint (`wec-stints`) that holds a clock jump.
4. Writes one record per car to a local file (not published: it repeats OpenWEC's own values per car). The table
   below gives its computed columns.

The cause categories were written after the 0.8 summary had been seen; they describe the data and are not a pass
rule. What the categories can and cannot show:

| Category | What the data shows | What it does not show |
| --- | --- | --- |
| Classified time above the timing, multiple of 5 s | Lap times add up exactly to OpenWEC's own elapsed time at the finish; the classified time is a multiple of 5 s above it | That the difference is a penalty: OpenWEC publishes no penalties or stewards' decisions, and no official document was consulted (the official timing site needs a login and Turnstile) — **penalty NOT VERIFIED** |
| Classified time above the timing, whole seconds | Same, by a whole number of seconds that is not a multiple of 5 | Any cause — **UNKNOWN** |
| Long stop left out of the lap times | The classified time equals the elapsed clock; one lap has a normal lap time while the clock moves on by hours | Why the lap time excludes the stop (a timing convention of the source; not documented by OpenWEC) |

## Results

| Category | Cars |
| --- | ---: |
| Classified time above the timing, multiple of 5 s (penalty not verified) | 18 |
| Classified time above the timing, 53 or 58 s (cause unknown; all at Fuji) | 5 |
| Long stop left out of the lap times | 3 |
| Unknown | 0 |

Every one of the 26 cars:

| # | Race (session) | Car | Class | Lap sum − classified (s) | Lap sum − elapsed at finish (s) | Classified − elapsed (s) | Lap rows / duplicates / missing / null times | Category |
| ---: | --- | --- | --- | ---: | ---: | ---: | --- | --- |
| 1 | LOSAIL (752) | #60 | LMGT3 | -10699.441 | -10699.441 | 0 | 194 / 0 / 0 / 0 | Long stop left out of the lap times (timing clock jump) |
| 2 | IMOLA (762) | #50 | HYPERCAR | -45 | 0 | 45 | 211 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 3 | IMOLA (762) | #61 | LMGT3 | -5 | 0 | 5 | 191 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 4 | SPA FRANCORCHAMPS (772) | #83 | HYPERCAR | -5225.874 | -5225.874 | 0 | 111 / 0 / 0 / 0 | Long stop left out of the lap times (timing clock jump) |
| 5 | LE MANS (789) | #93 | HYPERCAR | -5 | 0 | 5 | 379 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 6 | LE MANS (789) | #15 | HYPERCAR | -4504.298 | -4504.298 | 0 | 361 / 0 / 0 / 0 | Long stop left out of the lap times (timing clock jump) |
| 7 | SAO PAULO (799) | #60 | LMGT3 | -40 | 0 | 40 | 214 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 8 | CIRCUIT OF THE AMERICAS (809) | #5 | HYPERCAR | -5 | 0 | 5 | 120 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 9 | CIRCUIT OF THE AMERICAS (809) | #15 | HYPERCAR | -45 | 0 | 45 | 119 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 10 | CIRCUIT OF THE AMERICAS (809) | #36 | HYPERCAR | -5 | 0 | 5 | 116 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 11 | CIRCUIT OF THE AMERICAS (809) | #54 | LMGT3 | -5 | 0 | 5 | 115 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 12 | CIRCUIT OF THE AMERICAS (809) | #88 | LMGT3 | -10 | 0 | 10 | 115 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 13 | CIRCUIT OF THE AMERICAS (809) | #31 | LMGT3 | -45 | 0 | 45 | 115 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 14 | CIRCUIT OF THE AMERICAS (809) | #78 | LMGT3 | -45 | 0 | 45 | 114 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 15 | CIRCUIT OF THE AMERICAS (809) | #61 | LMGT3 | -45 | 0 | 45 | 85 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 16 | FUJI SPEEDWAY (819) | #94 | HYPERCAR | -53 | 0 | 53 | 202 / 0 / 0 / 0 | Classified time above the timing, whole seconds (cause unknown) |
| 17 | FUJI SPEEDWAY (819) | #50 | HYPERCAR | -58 | 0 | 58 | 202 / 0 / 0 / 0 | Classified time above the timing, whole seconds (cause unknown) |
| 18 | FUJI SPEEDWAY (819) | #51 | HYPERCAR | -53 | 0 | 53 | 201 / 0 / 0 / 0 | Classified time above the timing, whole seconds (cause unknown) |
| 19 | FUJI SPEEDWAY (819) | #21 | LMGT3 | -5 | 0 | 5 | 185 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 20 | FUJI SPEEDWAY (819) | #54 | LMGT3 | -5 | 0 | 5 | 185 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 21 | FUJI SPEEDWAY (819) | #33 | LMGT3 | -10 | 0 | 10 | 184 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 22 | FUJI SPEEDWAY (819) | #87 | LMGT3 | -5 | 0 | 5 | 184 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 23 | FUJI SPEEDWAY (819) | #60 | LMGT3 | -53 | 0 | 53 | 183 / 0 / 0 / 0 | Classified time above the timing, whole seconds (cause unknown) |
| 24 | FUJI SPEEDWAY (819) | #10 | LMGT3 | -53 | 0 | 53 | 183 / 0 / 0 / 0 | Classified time above the timing, whole seconds (cause unknown) |
| 25 | BAHRAIN INTERNATIONAL CIRCUIT (829) | #007 | HYPERCAR | -5 | 0 | 5 | 472 / 236 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |
| 26 | BAHRAIN INTERNATIONAL CIRCUIT (829) | #77 | LMGT3 | -5 | 0 | 5 | 216 / 0 / 0 / 0 | Classified time above the timing, multiple of 5 s (penalty unverified) |

Notes: "elapsed at finish" is `elapsed_raw` of the car's last lap. The three cars with a gap to the winner published
(`gap_to_first_s`) satisfy classified = winner + gap exactly. Bahrain #007 has every lap twice in OpenWEC's data
(identical rows); the check counts distinct laps, so this does not affect its −5 s.

Fuji: four cars (#94, #51, #60, #10) are 53 s above the timing and one (#50) 58 s. The same value in four cars of one
race, and 58 = 53 + 5, are observations only; no published field explains them.

## The three large differences (separate records)

**Losail (session 752) #60, LMGT3.** The classified time equals the timing's elapsed time at the finish. Lap 81 has a
normal lap time, but between laps 80 and 81 the time of day moves on 10,699.441 s more than the lap time (about
2 h 58 min). The lap is not marked as a crossing in the pit. APEX stint 6 starts at lap 81 (laps 81–107; its duration
equals its lap-time sum): the stop falls between stints.

**Spa-Francorchamps (session 772) #83, Hypercar.** The classified time equals the elapsed time at the finish. Lap 30:
the time of day moves on 5,225.874 s beyond its lap time (about 1 h 27 min). APEX stint 3 starts at lap 30 (laps 30–46;
its duration equals its lap-time sum).

**Le Mans (session 789) #15, Hypercar.** The classified time equals the elapsed time at the finish. Lap 359 of 361:
the time of day moves on 4,504.298 s beyond its lap time (about 1 h 15 min). APEX stint 33 starts at lap 359
(laps 359–361; its duration equals its lap-time sum).

In all three, the classification includes the stop and the lap times do not, so summing lap times cannot give the
race time. The likely reading is a long stop in the garage, but the data does not say so.

## What this means

- **Origin of the failures:** none of the 26 comes from missing, duplicated or mis-timed laps, wrong aggregation or
  wrong car matching in APEX: lap completeness is 314 of 314, and in 23 cases the lap times match the timing's own
  clock exactly. 23 differences sit in the classified time (adjustments the lap data cannot show; penalties likely but
  not verified); 3 are stops that the source's lap times leave out (a timing convention).
- **Effect on APEX's analyses:** stints and driving time are not affected by the three stops (the stop falls between
  stints; driving time excludes it). Race times must come from the classification, never from summed laps (as the
  0.8 reason already said).
- **Status:** unchanged, VALIDATION FAILED. The rule is unchanged, nothing was subtracted, and no independent source
  confirms the causes. A revised check would need its rule fixed before the run and an independent reference
  (official classifications with penalties); neither exists in the project today.

## Found on the way: laps sent twice (fixed in adapter 1.1.0)

OpenWEC sends every lap of some cars twice: in the 2025 races the 22 cars with three-digit numbers (#007 and #009 at
every race; #101, #150, #183, #193, #199 and #311 at Le Mans), 5,267 of 73,191 lap rows, all with identical timing
(777 with the driver's name in another case). The 0.8 adapter kept them, so APEX counted those laps twice (Losail
#009: 590 laps instead of 295, 148 stints, one driver split in two by the name's case). Adapter 1.1.0 keeps each lap
once (see [OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md)); the checks were re-run on the same cached responses (records
`real-20261122065653-*`): lap completeness and race time unchanged (both already used distinct laps), stint
boundaries 4,330 of 4,330 (96.7 % before).
