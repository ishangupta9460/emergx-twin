# Traffic corrections: safe gaps, queue discharge and yielding to sirens

Written for: maintainers and reviewers of the EmergX digital twin.
Audit baseline: `786c3405aa9010a3458ec1f373355c4692397631` (re-checked on the working revision before editing).

**Read this first.**
- The networks are representative and synthetic, not surveyed Jaipur geometry.
- Driver behaviour follows the Indian practice of keeping to the left edge when a siren approaches. It is not calibrated against observed encounter data, because no such data exists for these roads.
- Every threshold marked *assumed* below is a modelling choice. Its sensitivity is reported in §6.

## 1. Findings re-checked on the working revision

Fixture: `pair` / `makeVehicle` / `stepTraffic`, DT 0.2 s, `jaipur-peak-accident`, seed 42, warm-up 0, link 0.

| # | Finding | Before | After |
|---|---|---|---|
| 1 | A queued follower behind a static vehicle labelled `signal` never searches sideways | lat stays 2.00, no lateral decision | Starts a checked move (2.00 → 3.99 m by 20 s, target 4.48) and passes. A real red phase still keeps it behind the stop line (tests 1a, 1b). |
| 2 | Yield *intent* was counted as success, and `ys` was never cleared when no siren remained | `yields` incremented on intent; `ys` stuck after siren off | Success is counted only when verified space was created. The encounter is released on the first step after the siren goes off (tests 2a, 2c). |
| 3 | Overlap-guard corrections at t = 60 s | 345 / 346 | 0 / 0 (table §4) |

## 2. What changed (`twin/traffic.mjs` unless noted)

**Gap search and queue discharge**
- Lateral search now runs periodically for every vehicle. No signal label suppresses it any more.
- Every lateral candidate is capped at the stop line while its approach is red (`stopCap`). Railway gates, pedestrians on the crossing and a blocked exit stay binding.
- Vehicles may advance into legal upstream space. The opposing half of an undivided road is *not* legal space at a junction mouth, or behind a red signal or closed gate (`noOpp`). Nobody moves further into it there, and a vehicle already in it is pushed back to its own half. Without this, two-wheelers filtering into the opposing half caused head-on wait-for cycles.

**Reachability and safety** (`latSafe`, run only for a candidate that would win)
- Checks the full swept band the footprint newly enters, including claimed targets, against vehicle dimensions.
- Front and rear clearances include relative speed and the closing distance during the time the lateral move takes (`tMove`).
- Also checks obstacles (alongside: blocks; ahead: needs a front gap), pedestrians, and oncoming traffic when entering the opposing half.
- Competing claims: the vehicle that committed first keeps the space, and every vehicle is evaluated in a fixed order, so the result is deterministic.
- Two-wheelers use their own width, so they fit narrower gaps.
- Hysteresis: `LAT_HYST = 0.12`.
- `latSafe` and the per-step `sideFree` now use the same alongside band (±0.5 m) and the same 0.15 m minimum margin. Otherwise an accepted move could stall at its first step.
- Genuine gridlock stays visible. The vehicle's state names the blocker and the rejected target with its reason (inspector and overlay).

**Public yielding** (identical code in both worlds)
- Perception uses the ambulance's projected path: same link, its junction movement, and its next link (`sirenPathDist`).
- After the reaction time, the civilian is scored towards moving LEFT, out of the ambulance's band. It slows to 45% of desired speed, or stops, or shifts.
- On undivided roads it pulls continuously into modelled roadside space if a slot is free (`pullAside` → `asideGo`).
- When boxed in, it keeps looking every 0.6 s and is recorded as *blocked*, not as a success.
- Unwilling, late and blocked responses are separate outcomes.
- The ambulance holds its offside line while the vehicle ahead is reacting, and squeezes past slowly when lateral clearance is below 1 m.

**Release**
- Encounters are re-evaluated every step, including when the siren list is empty.
- An encounter is closed (`closeEnc`, 2 s cool-down) when:
  - the ambulance passes;
  - it turns away;
  - it stops signalling;
  - another siren takes precedence (*superseded*).
- Rejoin from roadside space uses the same safety check as any other lateral entry, including closing speed.

**Junction admission** (`entryBlock`)
- Permission (signal, gate, priority) is checked separately from physical ability: box occupancy, pedestrians on the exit crossing, exit space.
- The siren bypasses were audited:
  - *junction occupied* no longer has a siren bypass;
  - the gate is binding for everyone;
  - an emergency red crossing needs an explicit low-speed clearance decision: box clear, no moving cross traffic, speed below 4.5 m/s, no pedestrian on the exit.
- A red crossing is counted once per traversal, at entry (`sirenRedCross`).
- H (signal priority) is kept distinct from civilian response.

**Physical consistency (finding 3)**
- Every guard correction is now classified by cause (`guardBy`) and its largest depth is recorded (`guardMax`). The guard itself remains, and stays visible in the Traffic tab.
- Upstream causes fixed:
  - the front-sorted early exit skipped long vehicles: exact suffix-minimum rear bound `arr.mr`;
  - spawning used stale occupancy and unsafe entry speed;
  - a +2 m jump on link entry;
  - side-by-side vehicles converging on one exit lateral: free-exit choice plus alongside follower rule;
  - units created on top of traffic: they now start in the station driveway (`startInDriveway`, `ops.mjs`).
- Wait-for cycle reporting counted the same cycle again for every vehicle queued behind it. Now each cycle is counted once.

**Diagnostics and UI** (`app.mjs`, `render.mjs`)
- The "Drivers who yielded" readout is replaced by measured encounter outcomes: detected, late, attempted, declined, not blocking, space created, blocked, passed, released, superseded.
- New rows: emergency red-signal crossings, and guard corrections with their largest depth.
- Inspector rows: *Blocked by*, *Lateral decision* (accepted, or rejected with reason), *Manoeuvre*, *Siren encounter*.
- Map overlay for the selected vehicle:
  - a line to its blocker;
  - a cyan target box;
  - a red dashed rejected target;
  - a line to the ambulance it is yielding to.
- A generated or custom scenario now applies its own seed. Its title, the seed box and Restart all use the same seed.

## 3. Test commands

```
node --test --test-reporter=tap tests/*.mjs                 # all suites (66 tests)
node --test tests/traffic-behaviour.test.mjs                # 17 acceptance fixtures (1a–1j, 2a–2g)
node scripts/twin-regression.mjs --workers 7 --horizon 3600 --wall 30   # full scenario matrix
node scripts/twin-regression.mjs --quick --only jaipur-peak-accident     # smoke run
node scripts/yield-sensitivity.mjs                          # §6 table
```

In the deployed repository, the same files are under `twin/tests/` and `twin/scripts/`, with paths relative to `twin/`. Run them from `twin/`:

```
node --test twin/tests/
node twin/scripts/twin-regression.mjs --quick
```

Every fixture checks, at every step and in both worlds, invariants that do not use the simulator's own collision code:
- footprints do not overlap (including the mirrored opposing half on undivided roads);
- every vehicle stays on its carriageway;
- zero guard corrections and zero diagnostic removals;
- no entry on red or through a closed gate, except a recorded emergency crossing or a legal free left;
- Baseline and EmergX traffic stay identical (fairness).

## 4. Before / after (seed 42, all interventions, configured warm-up)

Counts are per world (Baseline / EmergX).
- **Guard:** corrections by the overlap guard.
- **Overlap samples:** sampled every 5th step by the independent footprint check, including mirrored opposing traffic.
- **Cycles:** wait-for cycles detected / unresolved. The "before" column has the recount bug fixed in §2, so it understates nothing.

| Scenario | t | Guard before | Guard after (max depth, cause) | Overlap samples before (max) | after (max) | Cycles before | after |
|---|---|---|---|---|---|---|---|
| jaipur-peak-accident | 60 s | 345 / 346 | 0 / 0 | 38 / 38 (1.65 m) | 0 / 0 | 0 / 0 | 0 / 0 |
| jaipur-peak-accident | 600 s | 3602 / 5313 | 2 / 1 (0.31 m, link entry) | 2106 / 1980 (2.34 m) | 1 / 1 (0.03 m) | 19/17 · 20/17 | 2/2 · 2/2 |
| junction-gridlock | 60 s | 509 / 511 | 0 / 0 | 145 / 145 (1.72 m) | 0 / 0 | 0 / 0 | 0 / 0 |
| junction-gridlock | 600 s | 7661 / 8834 | 3 / 4 (0.86 m, link entry) | 2713 / 2686 (1.84 m) | 3 / 3 (0.15 m) | 15/9 · 8/3 | 4/3 · 4/3 |

No diagnostic removals (teleports) and conservation holds in every run.

Siren encounters at 600 s (Baseline / EmergX), measured with the same civilian logic in both worlds:

| | detected | late | attempted | declined | space created | blocked | passed |
|---|---|---|---|---|---|---|---|
| Jaipur | 233 / 70 | 44 / 12 | 129 / 38 | 102 / 30 | 10 / 4 | 24 / 6 | 14 / 32 |
| Junction gridlock | 217 / 106 | 32 / 8 | 139 / 50 | 77 / 52 | 7 / 7 | 27 / 3 | 24 / 67 |

EmergX ambulances meet fewer civilians, because routing (E) and signal priority (H) keep them out of the worst queues. They are blocked less, and the encounters they do have end more often in *passed*.

Only a small share of encounters end in measured *space created* (4–10%). Most civilians were not in the ambulance's band (*not blocking*), or were boxed in. The old readout counted every *intent* as a yield.

Performance: 60–110 ms per paired step at peak load on this machine, measured while the scenario matrix used 7 cores. In isolation it was 36.7 ms (Jaipur, 60 s) against 34.3 ms before.

## 5. Full scenario matrix

The matrix covers:
- all 28 `LIBRARY` scenarios × seeds 42, 1 and 640, with all interventions;
- parity runs with no interventions, which must stay identical;
- targeted E / F / H / N runs;
- generated scenarios 101, 202 and 303.

Each run uses the configured warm-up and a simulation horizon of 3600 s. A run stops early once both primary missions reach treatment, and is killed after 30 minutes of wall-clock time (recorded as `WALL_TIMEOUT`).

Each row of the results gives the scenario, seed, mode, horizon, status (PASS / PARTIAL / HORIZON / FAIL / WALL_TIMEOUT), last milestone, the ambulance's blocking reason, encounter outcomes, red crossings, guard and overlap counts, civilian delay and speed, completed trips and the longest queue. The results are published as `docs/audit/SCENARIO_TEST_MATRIX.csv` and `regression-results.json`.

### Result (run finished 4 Dec 2026; 125 runs; 6 h wall clock)

| Status | all-on | parity (none) | only-E/F/H/N | total |
|---|---|---|---|---|
| PASS | 0 | 3 | 0 | 3 |
| PARTIAL (no defect blocks the run, but guard/overlap/cycle issues logged) | 0 | 25 | 0 | 25 |
| HORIZON (3600 s reached, missions not finished) | 33 | 0 | 1 | 34 |
| FAIL | 1 | 0 | 0 | 1 |
| WALL_TIMEOUT (killed at 30 min) | 53 | 0 | 9 | 62 |

What this shows, without softening:

- **Half the matrix did not finish.**
  - Urban all-on runs take 35–65 ms per step. A 3600 s horizon (18,000 steps) plus warm-up does not fit in 30 minutes of wall clock, so most dense-urban scenarios and nearly all targeted E/F/H/N runs are `WALL_TIMEOUT`. They have no result.
  - The spec asked for 5400 s; 3600 s was already a cap.
- **Parity holds.**
  - All 28 parity runs (no interventions, 900 s) give identical Baseline and EmergX traffic.
  - Every completed run conserves vehicles and shows 0 teleports.
- **The only FAIL is not a traffic defect.** Generated scenario 101 logs an EmergX hospital pre-alert timestamp (`E:P:hack`) before the notify timestamp. This is a protocol-ordering bug.
- **Residual physical defects are rare in most runs, but not everywhere.** Most runs log 0–14 guard corrections and 0–6 overlap samples per hour. The outliers are open defects:
  - `highway-remote` seed 1, Baseline: 252 overlap samples (all while the crew works at the scene on the NH).
  - `semi-railgate` seed 640, EmergX: 20 overlap samples.
  - `semi-market` seed 640: 13 overlap samples in both worlds, and guard max 3.03 m.
  - `highway-near-town` seed 1, EmergX: one guard correction of 21.67 m. This is a placement fault, not a gap-acceptance one.
- **Wait-for cycles still occur.** There are 1–9 unresolved cycles per run. The worst is `semi-market` (parking both sides plus oncoming traffic).

Paired scene arrival, in seconds after the call. These are the runs where at least one world reached the scene; "—" means it had not arrived by 3600 s.

| Scenario | Seed | Baseline | EmergX |
|---|---|---|---|
| gully-cardiac | 1 / 640 | 646 / 689 | 119 / 120 |
| heatwave | 1 / 42 / 640 | 1032 / 774 / 834 | 402 / — / 371 |
| monsoon-night | 42 / 640 | — / — | 352 / 238 |
| semi-railgate | 1 / 42 / 640 | 253 / 362 / — | 119 / 122 / 131 |
| rural-snake | 1 / 42 / 640 | 348 / 562 / 559 | 227 / 384 / 282 |
| hill-maternal | 1 / 42 / 640 | 297 / 277 / 260 | 303 / 287 / 269 |
| fog-highway | 1 / 42 | 1037 / 1135 | — / 1575 |
| highway-remote | 1 / 42 | 1096 / 767 | — / — |
| gen-202 / gen-303 | | 206 / 225 | 239 / 132 |

How the two worlds compare:

- **EmergX is faster in most urban, semi-urban and rural runs.** On a single-lane hill road it is about 6–10 s slower, from its additional pre-dispatch steps.
- **On the NH scenarios (`fog-highway`, `highway-remote`, `highway-near-town`, `highway-wrongside`), EmergX is slower or never arrives.** In `highway-near-town` and `highway-wrongside` neither world arrives within 3600 s; the ambulances are still "following" on the NH or town road.
- **Highway traffic is the main remaining realism problem.** On these roads, ambulances queue behind civilian traffic for tens of minutes. This result should not be presented as an EmergX benefit.

## 6. Sensitivity of assumed siren-response thresholds

Fixture (`scripts/yield-sensitivity.mjs`):
- 20 mixed civilian vehicles (seeded classes and positions) on a 3-lane divided arterial, link 0;
- an ambulance closing at 10 m/s from behind;
- metric: time to cover 300 m, plus encounter outcomes;
- both worlds must agree, and they do.

| label | t300 | detected | attempted | declined | spaceCreated | blocked | passed | guard |
|---|---|---|---|---|---|---|---|---|
| reference (registry values) | 20.4 s | 10 | 3 | 4 | 0 | 0 | 2 | 0 |
| willingness T.yield.p = 0 | 20.4 s | 10 | 0 | 7 | 0 | 0 | 2 | 0 |
| willingness T.yield.p = 0.3 | 20.4 s | 10 | 1 | 6 | 0 | 0 | 2 | 0 |
| willingness T.yield.p = 0.62 | 20.4 s | 10 | 3 | 4 | 0 | 0 | 2 | 0 |
| willingness T.yield.p = 0.8 | 20.2 s | 11 | 4 | 3 | 1 | 0 | 3 | 0 |
| willingness T.yield.p = 1 | 20.2 s | 11 | 7 | 0 | 1 | 0 | 5 | 0 |
| late share T.yield.late = 0 | 21.6 s | 10 | 3 | 4 | 0 | 1 | 2 | 0 |
| late share T.yield.late = 0.2 | 20.4 s | 10 | 3 | 4 | 0 | 0 | 2 | 0 |
| late share T.yield.late = 0.5 | 20.4 s | 10 | 3 | 4 | 0 | 0 | 2 | 0 |
| reaction time ×0.5 | 21.2 s | 10 | 3 | 4 | 0 | 1 | 2 | 0 |
| reaction time ×1 | 20.4 s | 10 | 3 | 4 | 0 | 0 | 2 | 0 |
| reaction time ×2 | 20.4 s | 10 | 2 | 4 | 0 | 0 | 2 | 0 |
| awareness range ×0.5 | 20.4 s | 5 | 2 | 2 | 0 | 0 | 2 | 0 |
| awareness range ×1 | 20.4 s | 10 | 3 | 4 | 0 | 0 | 2 | 0 |
| awareness range ×1.5 | 20.0 s | 15 | 6 | 8 | 1 | 0 | 3 | 0 |

**Reading the table.**
- On a lightly loaded multi-lane arterial, the ambulance mostly finds its own gaps. Time over 300 m varies only between 20.0 and 21.6 s across the full range of willingness, late share, reaction time and awareness.
- Yield parameters mainly change who makes room and how many get boxed in, not the travel time.
- Their effect is expected to be larger in dense, narrow or undivided traffic. The full matrix (§5) shows encounter outcomes for those scenarios.
- These thresholds are assumed:
  - willingness 0.62;
  - late share 0.2;
  - reaction times (median 1.6 s, or 5 s for late recognisers);
  - awareness range 35–110 m;
  - `LAT_HYST` 0.12;
  - hold-line distance 15 m;
  - lateral safety margins 0.15–0.2 m + 0.036 m per km/h;
  - squeeze speed 2.5 m/s + 6 × (clearance − 0.2 m).

## 7. Browser verification (local and GitHub Pages)

Automated through headless Chrome (`browsercheck*.js` driving the real UI):
1. **Served revision:** fetch `twin/traffic.mjs` and confirm it contains `noOpp`, `function latSafe` and `ENC_KEYS`.
2. **Views:** Split, Existing and EmergX each show the right map(s). Single step advances both worlds by 1 s, in step.
3. **Play:** play at 50× for 150 s while recording a hash of every vehicle state per tick. Then click the scrub bar at 4 earlier times. Each seek restores a snapshot and replays; all 4 hashes equalled the uninterrupted run.
4. **Inspector and Traffic tab:** select a queued vehicle. The inspector shows *Blocked by*, *Lateral decision*, *Manoeuvre* and *Siren encounter*. The Traffic tab shows encounter outcomes, and no "Drivers who yielded" row.
5. **Next event:** it jumps ahead, rewinds to 6 s before the milestone, shows the banner, plays at 1× and pauses 5 s after.
6. **Controls:** Follow, Link and the event log (time-ordered) work.
7. **Generated scenario:** the scenario lab generates `Generated #N`. Loading it applies seed N (seed box N), and Restart keeps seed N.
8. **Yielding:** scenario change back to Jaipur, then Next event until both ambulances drive, then 12 s at 1×. Encounter outcomes are populated, and the inspector shows the selected vehicle's lateral decision and encounter.

Manual steps:
1. Open `…/twin/#twin` (Jaipur evening peak, seed 42).
2. Press **next event** until "Driving to scene".
3. Click a civilian near the ambulance. The inspector shows the encounter, and the map shows its target (cyan) or rejected target (red dashed).
4. Open **Traffic** to see the encounter outcomes for both worlds.

## 8. Remaining gaps (honest list)

- **Slow start from standstill:** a stopped vehicle's lateral creep is 12% of its maximum lateral speed (about 0.1 m/s), with no forward creep. Pulling out round a stalled vehicle therefore takes about 20 s.
- **Group behaviour is not modelled:** one driver opening space by persuading a neighbour, or a platoon shifting together, is missing. Each civilian yields individually.
- **Roadside space is generic:** it exists only on undivided and service roads, with no surveyed driveways or shoulders.
- **Rare guard events in long runs:** a few guard corrections still occur. They are classified as *link entry* or *longitudinal overshoot*, usually under 0.5 m deep, about 0–5 per 600 s per world (against thousands before). The independent overlap check finds a few touching footprints (≤ 0.2 m in the final runs).
- **Real wait-for cycles remain:** a handful per 600 s in the gridlock scenarios, from two-wheelers already deep in the opposing half when their own queue closed up. They are reported as unresolved, with the vehicles left in place; nothing is deleted.
- **EmergX can be slower:** in some scenarios its routing (E) or staging (N) sends the ambulance through denser traffic. Paired results in §5 are reported as they are.
- **No calibration data:** none of the siren-response parameters are calibrated against observed Indian encounters, and §6 shows which ones matter.
- **Open defects from the full matrix (§5):**
  - Overlap bursts while the crew works at an NH scene (`highway-remote` s1: 252 samples).
  - Market streets with parking on both sides (`semi-market`, `semi-railgate` s640: up to 20 samples; guard max 3 m).
  - One 21.67 m guard correction at placement (`highway-near-town` s1, EmergX).
  - Ambulances stuck behind NH traffic for the whole hour.
  - A protocol-timestamp ordering bug in generated scenario 101.
- **Matrix coverage:**
  - 62 of 125 runs hit the 30-minute wall-clock cap and have no result. These include most dense-urban all-on runs and nearly all targeted E/F/H/N runs.
  - To complete them, the simulation needs to run faster, or the runs need a longer limit on a dedicated machine.

## 9. Follow-up (live-inspection report, Jaipur seed 42 at 5:20)

Each claim was reproduced headless before changing code.

- **Packed kerb column beside empty lanes (confirmed).** Two-wheelers sat 150–255 s behind the crash with 50+ m of open road beside them. Two causes:
  - A bike 0.3 m directly ahead was counted as "alongside", but a sideways move cannot hit it. This now applies within the own half only.
  - A merge's rear-gap need assumed the follower ignores the merger for the whole ~30 s standstill creep. It now counts closing only until the nose enters the follower's band, plus a 2.5 m/s² stop.
  - Test `1k` fails on the old engine and passes now.
- **Nose-in negotiation.** A driver stuck behind a static obstruction for more than 5 s, refused only by traffic beside or behind it, signals its intended position. Approaching drivers in that band stop behind it, which opens the gap.
- **Impatience.** After 5 s or 15 s stuck, a driver scans 2× or 4× further across its own half. A yielding driver scans at least 3 m.
- **Wrong-side riders.** They are now visible to the other direction's sideways-move checks and junction-exit placement. This removed the overlaps found during the change.
- **Opposing half closed for held queues.** It is no longer used within 150 m of a junction that is holding the queue.
- **Red-signal yielding.** A yielding front-row driver may edge onto the crossing apron, up to the junction edge and never into the box. An ASSUMED 45 % (`T.yield.rlvd`, no measured Indian rate) refuse for fear of a red-light-camera fine.
  - New EmergX intervention **O, emergency yield beacon**: connected signals within 150 m of the siren lift that fear.
  - Test `2h` covers this.
- **EmergX H downstream flush.** If the link beyond the next signal is a standing queue at the following signal (≥ 4 stopped vehicles), green is requested there too, under the same safeguards. Its effect on arrival time is not yet measured.
- **Next event.**
  - It still replays from 6 s before the event at 1×; the banner now says so.
  - A second click during the replay moves on to the following event.
  - The play/pause state and speed from before the click are restored.
- **UI.**
  - The header fits at 1350 px, with icon-only buttons below 1700 px.
  - Validation, batch and replay charts redraw when shown or resized. They were blank if the run finished while you were on another page.
  - Unresolved wait-for cycles are listed in the Traffic tab with Jump camera, and in the Inspector.
- **Not changed.**
  - Signal cycles stay at 124 s: major Indian junctions commonly run 120–180 s, and actuated mode already exists.
  - The simulation is not moved to a Web Worker: physics cost, not rendering, limits speed.

After the change (600 s, per world):

| Scenario | Overlap samples | Guard corrections | Unresolved cycles |
|---|---|---|---|
| Jaipur | 0 | 1 | 0–3 |
| junction-gridlock | 0 | 2 | 2 |

All 67 tests pass.
