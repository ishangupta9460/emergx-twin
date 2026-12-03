# Performance benchmarks

Machine: Intel Core i7-3612QM (2012, 4 cores, 2.1 GHz), Node 24 / Chrome. A current laptop should be roughly 2–3× faster.

| Workload | Time |
|---|---|
| Build + 90 s warm-up, urban peak (≈1,850 vehicles) | 1.4–3.6 s |
| One urban world step (0.2 s), 1,200–1,850 vehicles | 14–25 ms |
| Paired split view, effective playback | ≈3–5× real time (CPU-limited badge above that) |
| Batch engine, 100,000 paired journeys | ≈7 s (worker) |
| Batch validation, 50,000 journeys | ≈0.8 s |
| Twin test suite (11 tests) | ≈57 s |

## Optimisations applied (measured on the 50-step benchmark)
1. **One hidden class for vehicles.** Every vehicle object now has all fields declared up front, instead of `...extra` spread plus late field additions. 50 steps went from 2,547 ms to 664 ms (×3.8).
2. **Per-world speed-factor memo** (`WeakMap` keyed by config). This removed string-key building in the hot loop.
3. **Lateral search pruning:**
   - Free-flowing vehicles on divided links away from junctions keep their lane.
   - Queues behind a red light skip the search; the queue cause propagates back one vehicle per step.
   - Wide scans run only behind obstructions.
   - Cars use a coarser grid (0.7 m).
4. **Renderer:**
   - Pre-rendered glow sprites replace per-vehicle radial gradients.
   - View culling.
   - Headlights only at night.

## Next steps if more speed is needed
- **Run each world in its own Web Worker.** This doubles throughput on multi-core machines, with the main thread rendering compact transferred arrays.
- **Spatial bins per link** for leader searches, and typed arrays for hot vehicle fields.
