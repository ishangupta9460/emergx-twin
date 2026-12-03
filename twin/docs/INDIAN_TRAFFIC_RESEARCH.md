# Indian traffic and emergency research used by the twin

This page summarises the evidence. The authoritative per-parameter record, with exact values, context and links, is `SIMULATION_EVIDENCE_MAP.md`, which is generated from the code. Every source with a verified URL lists it; sources without one are marked "URL not verified in this session". No citation was invented.

## Traffic composition and demand
- **JDA Comprehensive Mobility Plan (draft, 2026; RITES survey 2025).** This is a 16-hour classified count of 254,027 vehicles at the Gandhi Circle and Narayan Singh Circle junctions (Tonk Road / JLN Marg area). Two-wheelers make up about 50%, cars 33% and autos about 9%. It gives the urban composition (`T.comp.urban`, *observed*). The survey does not split motorcycle/scooter or hatch/sedan/SUV; those splits are *assumed*.
- **Jaipur Metro DPR traffic study (Wilbur Smith, 2010).** Screen-line composition used for the alternative "Ajmer Road" mix (*observed*).
- Peak demand levels and inflows are *assumed*. They are set so that peak volume/capacity ≈ 0.9 under four-phase split signals. Link counts would be needed to calibrate them.

## Driving behaviour in mixed traffic
- **Kashyap et al. 2023; Kashyap & Treiber 2024** (UAV trajectories, disordered traffic). These give IDM parameter ranges and class-specific headways in Indian conditions (`T.T`, `T.accel`, `T.decel`, `T.s0`).
- **VSE 2026** (trajectories at 5 Indian signalised intersections). Lateral clearance rises with speed: 0.2→0.8 m for two-wheelers and 0.6→1.2 m for heavy vehicles between 5 and 65 km/h (`T.latclear`). Car values are interpolated.
- **Budhkar & Maurya 2017** (6 cities, 6,016 vehicle pairs). Qualitative support for lateral gap behaviour. Lateral *speeds* are *assumed*.
- **Chandra & Bharti 2013; Rastogi et al. 2011.** Pedestrian walking and crossing speeds (`T.ped.cross`, `E.walk`).
- **Patel 2021; Radhakrishnan 2009; Kulakarni 2019.** Signal discharge, start-up lost time and saturation flow. Kulakarni reports 8,842 veh/h for a 3-lane mixed approach, a validation target that has not yet been measured in the twin.
- **Modi 2018; Bokare 2017; Ramireddy 2021.** Desired speeds, acceleration and deceleration by class.
- **IIT Hyderabad (2025) / TCS.** Order of magnitude of signal-related ambulance delay (minutes per trip). Used only to bound `M.sigdelay`.

## Emergency operations (India)
- **CAG Tamil Nadu (Report 5 of 2024).**
  - Call-to-assignment bins: 63/23/8/3/3% (<2, 2–5, 5–10, 10–20, >20 min).
  - Call-to-scene bins: 5/26/23/24/22% (<5, 5–10, 10–20, 20–30, >30 min).
  - 46% of calls missed the 20-minute benchmark.
  - 25.6% of calls had no GPS location (275k of 1,074k).
  - These figures give `E.call.assign` (*fitted*), `E.loc.uncertain` (*observed*) and `M.dist` (*fitted*), plus validation targets.
- **CAG Rajasthan.** Share of 108 responses within the local threshold, 2017–22: urban 20 min (68–79%), rural 30 min (79–86%), desert 40 min. Used as `E.threshold` (*observed*) and as held-out validation.
- **Seven-state trauma study** (PubMed 31761424). Urban injury-to-hospital P25/median/P75 of 24/38/60 min; rural 43/64/91 min. Context for the micro twin's end-to-end times.
- **Maternal inter-facility transfer study** (PubMed 28601830). Share of journeys that are transfers (`E.ift.share`, *observed*).
- **Indian Roads Congress IRC-93 and IRC-106; AIS-125 (ambulance standard); Motor Vehicles Act.** *Standard* values: amber/all-red timings, lane widths, ambulance dimensions and the duty to yield. URLs are not verified in this session.

## What is not evidenced (and therefore labelled *assumed*)
- **On-scene durations:** stabilisation, assessment, rescue.
- **Hospital processes:** handover, diagnostics, referral acceptance.
- **All intervention effect sizes (X.\*).** No EmergX deployment exists, so these are hypotheses to test, not findings.
