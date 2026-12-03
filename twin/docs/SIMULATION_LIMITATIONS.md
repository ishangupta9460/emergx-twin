# Limitations: read before quoting numbers

1. **Representative networks.** The Jaipur-type grid, highway, semi-urban, rural and hill networks are synthetic layouts inspired by real corridor types. They are not surveyed geometry, and junction names are generic.
2. **Assumed intervention magnitudes.** All 14 EmergX mechanisms have *assumed* effect sizes (`X.*`). The twin shows the mechanism and a plausible range, not evidence of benefit.
3. **No outcome claims.** The twin estimates changes in time to milestones. It does not convert them into mortality, morbidity or lives saved.
4. **Demand.** Inflows are set for stable peak operation under four-phase split signals, not calibrated to link counts. Network vehicle counts drift down over the first ~20 min after the 90 s warm-up, because the seeded density is above the steady state.
5. **Signals.** All signalised junctions use split (approach-wise) phasing. Real Jaipur junctions often use two- or three-phase plans with permitted right turns.
6. **Gridlock recovery.** Vehicles stuck for 120 s (not at a red light) are removed, as in SUMO. Narrow-lane blockers squeeze aside for ambulances after 20 s. Both are counted and shown, and frequent recoveries mean the scenario is over-saturated.
7. **Delay attribution** assigns each lost step to a single dominant cause. Joint causes (for example, a red light *and* a non-yielding car) are not split.
8. **Batch engine** is journey-level. Micro-only mechanisms (C capability matching, N fleet positioning) have no effect there. Its single lognormal distance cannot reproduce the full shape of the Tamil Nadu response distribution.
9. **Performance.** On a 2012 quad-core laptop one urban world step takes about 14–25 ms with 1,200–1,800 vehicles, so the split view runs at roughly 3–5× real time. The "CPU-limited" badge appears when playback cannot keep up. "Next event" and scrubbing run without rendering.
10. **Case replay.** Only TN-AUDIT-02 has usable timestamps. Its reconstruction uses a representative semi-urban network and a journey-level model conditioned on the verified 6.4 km distance, not the real roads.
11. **Pre-call interval.** In demo scenarios the bystander-recognition interval before the call is compressed in the animation (`start.compressPre`). All response metrics are measured from the call.
