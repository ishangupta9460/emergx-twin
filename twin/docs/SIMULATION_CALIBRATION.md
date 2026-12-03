# Calibration

| Target | Parameter(s) | Method | Result |
|---|---|---|---|
| CAG-TN 2021 call → assignment bins (63/23/8/3/3%) | `E.call.assign` (lognormal median 80 s, σ 1.22) | Fitted to the bins (carried over from the observatory) | Batch engine gives 53/31/11/4/1%. The baseline arm uses the fitted distribution directly; the gap comes from the clipping bounds (15 s–60 min). |
| CAG-TN 2021 call → scene bins (5/26/23/24/22%) | `M.dist` medians (urban/rural/highway), shared σ | Grid search, `scripts/calibrate-twin.mjs` (k ∈ 0.45–1.0 × prior medians, σ ∈ 0.6–1.05) | Best: medians 2.73 / 7.15 / 9.1 km, σ 1.05. Model gives 6/20/34/18/22% (sum of squared errors 193). One lognormal distance is too concentrated in the 10–20 min bin. |
| Area mix | `M.area.mix` 55/35/10 | *Assumed* (approximate urban population share) | Weakly identified together with distance. |
| Peak traffic in the micro twin | `BASEFLOW` (in `traffic.mjs`), `T.demand.levels` | Manual: lowered until 4-phase split signals stop gridlocking at peak (v/c ≈ 0.9). The original inflows (2,300 veh/h on the 6-lane arterial) produced unbounded queue growth. | Stable: about 1,200–1,850 vehicles in the urban network, queues bounded. |
| Ambulance routing in colony streets | `THRU_AVOID` (×0.4 effective speed on residential/gully/market) and a narrow two-way factor (×0.55) | Manual, so that navigation does not cut through parked-up lanes unless the address is there | *Assumed*; documented in code. |
| Signal delay per junction (batch) | `M.sigdelay` median 28 s | Order of magnitude from micro-twin runs and IIT-H reports | *Assumed*; a future step is to regress it from micro runs. |

**Re-run calibration:** `node scripts/calibrate-twin.mjs`. Paste the printed medians and σ into `M.dist` in `dist/twin/params.mjs`.
