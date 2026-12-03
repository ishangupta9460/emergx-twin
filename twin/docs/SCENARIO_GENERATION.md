# Scenario generation

Scenarios are plain objects consumed by `buildWorld()`. Their source is `dist/twin/scenarios.mjs`, and the registries are `SCENARIO_REGISTRY.json` and `SCENARIO_TAXONOMY.json`.

## Families
| | Family | Examples |
|---|---|---|
| A | Urban arterial & junction | Jaipur evening-peak crash (**acceptance scenario**), two-lane blockage, median-side crash needing a U-turn, junction spill-back, construction zone, STEMI needing a cath lab |
| B | Residential lanes & last mile | Cardiac arrest deep in a 3 m gully, stroke in a colony lane, crowded market lane |
| C | High-rise / building | 11th floor with lift, lift out of service, wrong entrance in a gated complex |
| D | Highway & intercity | Remote crash with entrapment, opposite carriageway, crash near a town whose CHC cannot do major trauma |
| E | Semi-urban | Rail level crossing closing during transport, market-day crash |
| F | Rural & hill | Snake bite at night on an unpaved approach, hill obstetric emergency |
| G | Hospital & referral | Inter-facility STEMI transfer, crowded tertiary ED (1.8× load) |
| H | Dispatch & information | Vague location, duplicate calls clogging the line |
| I | Resource stress | Fleet stretched by concurrent calls, assigned ambulance breaks down |
| J | Weather & special | Monsoon night, highway fog, heatwave |

## Dimensions (editor and generator)
Each scenario is specified along these dimensions:
- environment and incident site
- clinical pathway (16)
- hour (sets day, evening or night light)
- traffic level (free → severe)
- weather (clear, rain, fog, heat)
- access (road, gully, building with floor and lift, feeder track)
- crash lanes or median side, entrapment
- concurrent background calls and ED load
- operators and fleet breakdown
- seed

`generate(seed, fixed)` samples a coherent combination. It makes night traffic light, derives access from the site type, and adds crash obstruction only for roadside trauma.

## Fairness rules
- **Shared start.** Each scenario builds **one** world, warms it up (90 s), then clones it into the baseline and EmergX worlds.
- **Same draws.** Common random numbers mean the same driver, patient and event draws in both worlds.
- **No extra resources for EmergX.** N moves an existing unit and never adds one. The baseline may also be given live navigation (`cfg.baselineLiveNav`) to test that E's gain is not just "has a phone".
