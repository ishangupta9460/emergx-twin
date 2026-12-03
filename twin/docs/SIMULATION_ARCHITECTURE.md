# EmergX Twin: simulation architecture

The EmergX Twin is a static web app with no build step. It lives in `dist/twin/` and uses plain ES modules. Open `dist/twin/index.html` from any static server.

## Modules

| File | Role |
|---|---|
| `rng.mjs` | Randomness. Hash-keyed stateless draws `u(...key)` provide common random numbers. Stateful mulberry32 streams live inside agents, so snapshots capture them. Quantile functions cover fixed, uniform, normal, lognormal, triangular and Bernoulli distributions. |
| `params.mjs` | **Parameter registry.** 95 parameters, each with value, units, source, context, sample, period, quality, calibration note, uncertainty and evidence class. `P(id)` throws if an id has no provenance. |
| `network.mjs` | Representative road networks: urban Jaipur-type grid, NH-48-type highway, semi-urban town with a rail gate, rural village and hill settlement. It provides link geometry for left-hand traffic, junction movements, crosswalks, signal approach order, Dijkstra routing, walking paths and deterministic decoration. |
| `traffic.mjs` | Microscopic heterogeneous traffic: vehicles, signals, pedestrians, obstacles, yielding and gridlock recovery. |
| `ops.mjs` | Emergency operations: 45 milestones, call centre, dispatch, ambulances in live traffic, scene access, hospitals, referrals, interventions A–N and delay attribution. |
| `world.mjs` | Builds one world (warm-up, static obstacles, missions) and creates the **paired** baseline/EmergX worlds from one state. Also handles series sampling and summaries. |
| `scenarios.mjs` | Ten scenario families (A–J), 28 curated scenarios, a multidimensional generator and the taxonomy export. |
| `meso.mjs` + `batch.worker.mjs` | Journey-level batch engine (100–1,000,000 paired journeys), bootstrap CIs, ablation and validation, running in a Web Worker. |
| `render.mjs` | Canvas renderer: roads, lane and median markings, zebra crossings, stop lines, signal heads with countdowns, 19 vehicle sprites, pedestrians, crew, routes, buildings, trees, night lighting, rain and fog. |
| `charts.mjs`, `app.mjs`, `index.html`, `styles.css` | User interface with seven modules: Live twin, Scenario lab, Batch stats, Validation, Case replay, Evidence and Methods. |

## Time and determinism

- **Fixed step.** Every world advances in a fixed step `dt = 0.2 s`. Playback speed (0.25×–50×) only changes how many steps run per animation frame, so results do not depend on playback speed. If the CPU cannot keep up, the UI shows a "CPU-limited" badge instead of silently changing the step.
- **Snapshots and scrubbing.** World state contains no functions, so `structuredClone` snapshots it exactly. The app keeps a snapshot every 20 s. Scrubbing restores the nearest earlier snapshot and re-simulates forward; a test proves that a resumed snapshot equals an uninterrupted run.
- **Common random numbers.**
  - Vehicle streams are keyed by arrival (`'sp'+link+':'+n`) or seeding (`'sd'+link+':'+k`), not by creation order.
  - Mission draws are keyed `('m', missionId, key)`, and intervention-effect draws come from a separate key space `('x', …)`.
  - The two worlds are cloned from one warmed-up state. With all interventions off they are identical step for step (automated test).

## Traffic model (microscopic)

**Geometry (left-hand traffic).**

- A link from A to B has unit vector `u` and left normal `n = (u_y, −u_x)`, with screen y pointing down.
- A vehicle's position is `start + u·s + n·(median/2 + lat)`, where `lat = 0` is the median edge and `lat = width` is the kerb.
- On undivided roads a vehicle may use the opposing half. The opposing link is mirrored (`s' = len − s`, `lat' = −lat`) and acts as oncoming traffic.

**Longitudinal motion.**

- Motion follows the Intelligent Driver Model (IDM) with class-specific `v0`, `T`, `a`, `b` and `s0`, drawn per driver.
- The leader is the nearest object ahead **that overlaps the vehicle laterally**, with clearance `c0 + k·v` (from VSE-2026 trajectories). Candidate objects are:
  - vehicles,
  - mirrored oncoming vehicles,
  - obstacles such as parked vehicles, crashes and construction,
  - pedestrians on crosswalks.
- The search continues across the junction into the next link and its crosswalk.

**Lateral motion.**

- Every 0.6–2.2 s, depending on class and queue state, a driver scores candidate lateral positions on:
  - free gap ahead,
  - filtering propensity (two-wheelers are high),
  - lane compliance (cars are partial),
  - turn preparation,
  - kerb preference for slow vehicles,
  - yielding to sirens.
- A side-clearance check runs before every lateral step.
- Drivers blocked behind an obstruction scan the whole carriageway, which lets them merge past a crash.
- The cause of a queue ("signal" or "obstacle") is passed backwards one vehicle per step. Queues behind a red light therefore skip the search.

**Junctions.**

- Movements follow cubic Bézier paths.
- Two movements conflict when they share an exit, or when neither is a left turn and they come from different approaches.
- Free left turns on red are allowed.
- Keep-clear rule: a vehicle does not enter the box when its exit band has no room. 35% of drivers ignore this at signals (`boxBlock`).
- Unsignalised junctions use priority by road rank plus gap acceptance.

**Signals.**

- Split phasing with approaches ordered clockwise; amber 3 s and all-red 2 s (IRC-93); countdown timers.
- Modes: fixed, actuated, adaptive, time-of-day and rail gate.
- **EmergX H:**
  - The ambulance requests priority within 260 m.
  - A conflicting green is truncated only after the 7 s minimum green plus pedestrian clearance.
  - The ambulance's green is held for at most 35 s.
  - Every request and release is logged.

**Pedestrians.**

- They wait at kerbs, cross on the inbound red (55% comply), accept gaps of about 4.5 s, use median refuges, and jaywalk at mid-block.
- On the carriageway they are obstacles to vehicles.

**Sirens.**

- A civilian notices a siren within an individual range of 35–110 m.
- After a reaction time (normal or late), they yield if willing (p = 0.62).
- Drivers hold at junctions for a waiting ambulance.
- An ambulance may cross on red only when no conflicting vehicle is in the box and approaching green traffic within 28 m has stopped or is yielding.

**Recovery (never silent).**

- A non-overlap guard corrects numerical overlaps and counts them.
- A civilian motionless for 120 s away from a red light is removed and logged, like SUMO's time-to-teleport.
- In narrow roads, a civilian that has blocked a stopped ambulance for more than 20 s squeezes aside, which is also logged.

## Operations model

- **Phases.** `pre → precall → callq → handling → search → ack → toScene → (locsearch) → scene → toHosp → hospital → turnaround`.
  - `scene` covers crew out, walk-in, building, assessment, stabilisation, extraction, carry, loading and hospital selection.
  - `hospital` covers unloading, handover queue, handover, triage, diagnostics, referral acceptance and transfer.
- **Distant hospitals.** Hospitals beyond the map are reached over a network-level (off-map) segment, with speed drawn from `E.offmap.speed`.
- **Delay attribution.** For every step of ambulance driving, lost time relative to free-flow at that location is assigned to exactly one cause. The cause comes from the vehicle's constraint (red signal, non-yielding driver, queue spill-back, obstruction, pedestrian, junction conflict, …). Every other stage writes typed delay segments, and necessary clinical time is flagged separately.

## Batch engine (journey level)

`meso.mjs` draws the same quantities from the same registry, in a fixed order per journey. It evaluates both arms on those draws.

- **Travel time** = distance (`M.dist`, fitted) / speed (`E.offmap.speed`) × congestion, plus signal delay (`M.signals` × `M.sigdelay`).
- **Scene, transport, handover, diagnostics and referral** use the same E.* distributions as the micro twin.
- **Interventions** use their `X.*` effect parameters.
- **Outputs:** median, P10–P95, paired differences with bootstrap CIs, threshold compliance, stage means and ablation.
- **Speed:** 100k journeys take about 7 s on a 2012 i7.
