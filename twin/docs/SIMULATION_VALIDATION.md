# Validation

This document covers the EmergX Twin (`dist/twin`). The repository root's `SIMULATION_VALIDATION.md` describes the earlier observatory simulation.

The live Validation module recomputes these comparisons in the browser from 50,000 baseline journeys.

## Against published aggregates (baseline arm only)
| Comparison | Role | Observed | Model | Verdict |
|---|---|---|---|---|
| CAG-TN call → assignment bins | calibration target | 63/23/8/3/3% | 53/31/11/4/1% | Shape right, too few <2 min |
| CAG-TN call → scene bins | calibration target | 5/26/23/24/22% | 6/20/34/18/22% | Tails right, too concentrated in 10–20 min |
| CAG-TN missed 20-min benchmark | held-out | 46% | ≈40–57% (depends on fit; ~40% after calibration) | Roughly right |
| CAG-RJ urban ≤20 min | held-out, other state | 68–79% | ≈ lower | Model is slower than Rajasthan urban. Expected, because distances are fitted to Tamil Nadu. |
| CAG-RJ rural ≤30 min | held-out, other state | 79–86% | ≈ lower | Same caveat |

## Micro-model checks (automated, `tests/twin.test.mjs`)
- Determinism: same seed gives identical trajectories.
- Paired fairness: interventions off ⇒ the two worlds are identical step by step for 400 steps, including all mission milestones.
- Snapshot fidelity: resuming from `structuredClone` equals an uninterrupted run (scrubbing correctness).
- Left-hand traffic: northbound vehicles on the divided arterial are west of the median, southbound east.
- No overlap: overlapping same-link pairs ≤ 0.5% of vehicles (guard corrections are counted separately).
- Signal safety: never more than one non-red approach at a split-phase junction (600 steps).
- Provenance: every parameter has a known source, class and context; an unknown id throws.
- Batch engine: zero paired difference with interventions off; the calibration fit stays within tolerance.
- All 28 library scenarios and generated scenarios build and step.

## End-to-end mission (headless)
The Jaipur evening-peak arterial crash runs to hospital arrival in both worlds. Typical seed-42 sequence: the baseline unit takes a static route that forces a loop to reach the far carriageway, while EmergX re-routes live and pre-positions one unit. See `SIMULATION_PROGRESS.md` for the run log.

## Not yet validated
- **Saturation flow and start-up lost time** in the twin, against Kulakarni 2019 and Patel 2021.
- **Speed–flow relation** on the arterials.
- **Pedestrian crossing compliance rates** by junction type.
- **Ambulance yield rates.** `T.yield.p` = 0.62 is assumed.
- **Hospital process times** at Indian EDs.
- **Any effect of EmergX interventions.** Field evidence does not exist.
