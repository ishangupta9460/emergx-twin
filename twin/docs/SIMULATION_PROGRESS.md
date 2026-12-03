# Simulation progress log

## Built
- **Micro twin.** Left-hand, sublane, heterogeneous traffic (19 classes). It has signals, pedestrians, parked obstacles, crashes, a rail crossing, keep-clear junctions and gridlock recovery.
- **Emergency operations.** Call → dispatch → drive → scene → carry → hospital → turnaround, logged as milestones.
- **Paired baseline vs EmergX worlds.** Both are cloned from one warmed-up world and share common random numbers.
- **Interventions A–N.** Presets are available, and each one can be toggled.
- **28 library scenarios** in families A–J, plus a random generator and an editor.
- **Batch engine.** Journey level, 100 to 1M journeys, run in a Web Worker, with bootstrap CIs and ablation.
- **Validation page.** Compares the model against CAG-TN and CAG-RJ aggregates.
- **Case replay** (TN-AUDIT-02) in three modes.
- **Evidence registry** (95 parameters).
- **Playback.** 0.25–50×, scrubbing, next event and a follow camera.

## Acceptance run: Jaipur evening-peak arterial crash, seed 42 (headless, `run1.mjs`)
| t (s) | Baseline phase | EmergX phase |
|---|---|---|
| 300 | to scene | to scene |
| 600 | to scene | **on scene** |
| 1200 | **on scene** | on scene |
| 1500 | on scene | **at hospital** |
| 2100 | to hospital | turnaround |
| 2400 | **at hospital** | turnaround |

The baseline unit follows a static route and has to loop to reach the crash on the far carriageway. EmergX re-routes on live link costs and has one unit pre-positioned at a predicted hotspot. That hotspot is the bus stop, deliberately *not* the crash site.

Exact milestones, seconds after the call (existing → EmergX): scene arrival 1106 → 516, hospital arrival 2224 → 1315, handover 2735 → 1613, definitive treatment 4646 → 3525. Civilian delay per vehicle is about the same in both (261 vs 266 s).

**This is one seed.** For distributions, use Batch stats.

## Batch (10,000 paired journeys, all interventions, seed 42)
| Metric | Change (EmergX − baseline) |
|---|---|
| Response time, median | −3.1 min (95% CI −3.17 to −2.97) |
| Time to definitive care, median | −17.0 min |
| ≤20 min compliance | 68% → 78% |
| Inter-facility transfers | 21% → 0% |

Every intervention effect size here is *assumed*. These numbers show what the mechanism can do, not evidence that it works.
