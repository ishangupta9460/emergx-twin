# Test report

Run with `node --test tests/*.mjs`.

| Suite | Tests | Result | Time |
|---|---|---|---|
| `tests/twin.test.mjs` (new twin) | 11 | 11 pass | ≈57 s |
| Existing observatory tests | 30 | 30 pass | — |
| **All** | **41** | **41 pass** | ≈71 s |

Twin tests:
1. Determinism
2. CRN equivalence with interventions off (400 steps, including milestones)
3. Worlds identical at t=0 with interventions on
4. Snapshot or scrub fidelity
5. Left-hand traffic
6. No overlap
7. Split-phase signal safety
8. Provenance (an unknown parameter id throws)
9. Batch zero difference with interventions off
10. Calibration within tolerance
11. All scenarios build and step

Manual browser checks used headless Chrome screenshots: the live split view, scenario lab, batch, validation, replay and evidence pages. No console errors.

**Not tested:** saturation-flow and speed–flow validation, mobile layouts, and browsers other than Chrome.
