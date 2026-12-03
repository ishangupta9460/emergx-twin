// Scenario taxonomy (families A–J), curated library and a multidimensional generator.
// Every scenario is a plain object consumed by world.buildWorld(). All scenarios are SYNTHETIC compositions of
// evidence-based parameters on representative (not surveyed) networks; none reproduces a real incident.
import { u } from './rng.mjs';
import { INTERVENTIONS } from './ops.mjs';

export const ALL_IV = Object.fromEntries(Object.keys(INTERVENTIONS).map(k => [k, true]));

export const FAMILIES = {
  A: 'Urban arterial & junction incidents', B: 'Residential lanes & last-mile access', C: 'High-rise / building extraction',
  D: 'Highway & intercity trauma', E: 'Semi-urban, rail-gate & market', F: 'Rural & hill access',
  G: 'Hospital capability, referral & handover', H: 'Dispatch & information failures', I: 'Resource stress & surge', J: 'Weather, night & special conditions',
};

// start.compressPre: the bystander-recognition interval before the call is shortened in the animation (its modelled
// value is still reported); all response metrics are measured from the call, so they are unaffected.
const base = { env: 'urban', seed: 42, warmup: 90, traffic: 'peak', hour: 18.25, weather: 'clear', path: 'trauma', sev: 'critical', tOcc: 10, start: { compressPre: 1 } };
const S = (id, fam, title, desc, o) => ({ ...base, id, family: fam, title, desc, ...o });

export const LIBRARY = [
  S('jaipur-peak-accident', 'A', 'Jaipur evening peak — arterial road crash', 'Two-wheeler vs car crash on a 6-lane Tonk-Road-type arterial at 18:15, blocking the kerb lane near a signalised junction. Primary acceptance scenario.',
    { site: 'arterialNearJ', crash: { lanes: 1 }, rescue: false, background: 2, predicted: 'busStop', featured: true }),
  S('arterial-two-lanes', 'A', 'Arterial crash blocking two lanes', 'Multi-vehicle crash closing two of three lanes; rubbernecking on the opposite carriageway.', { site: 'arterialMid', crash: { lanes: 2 }, rescue: true }),
  S('median-side', 'A', 'Median-side crash, U-turn needed', 'Patient on the opposite carriageway behind a closed median; ambulance must find a crossing point.', { site: 'oppCarriageway', crash: { lanes: 1, median: true }, wrongSide: true }),
  S('junction-gridlock', 'A', 'Severe peak with junction spill-back', 'Demand above capacity; queues spill back through the next junction.', { site: 'afterJ', traffic: 'severe', crash: { lanes: 1 } }),
  S('construction-zone', 'A', 'Crash near a construction zone', 'Metro-style works narrow the carriageway by one lane upstream of the incident.', { site: 'crossRoad', construction: [{ site: 'construction', len: 120, lanes: 1 }], crash: { lanes: 1 } }),
  S('stemi-cross-road', 'A', 'Suspected heart attack — needs cath lab', 'Chest pain at a shop on a 4-lane cross road; nearest hospital has no cath lab.', { site: 'crossRoad', path: 'cardiac', sev: 'critical' }),

  S('gully-cardiac', 'B', 'Cardiac arrest deep in a narrow lane', '3 m colony gully with parked two-wheelers; four-wheeler ambulance cannot pass.', { site: 'gully1deep', path: 'arrest', access: { kind: 'gully' }, parking: 1.4, traffic: 'moderate' }),
  S('gully-stroke', 'B', 'Stroke in a colony lane', 'Stroke symptoms in a residential lane; time to CT matters.', { site: 'gully2', path: 'stroke', access: { kind: 'gully' }, traffic: 'peak' }),
  S('market-lane', 'B', 'Collapse inside a crowded market lane', 'Encroached market lane with hand-carts and pedestrians.', { site: 'market', path: 'unconscious', access: { kind: 'gully' }, parking: 1.6, traffic: 'peak' }),

  S('tower-lift', 'C', 'High-rise, 11th floor, lift working', 'Patient on the 11th floor of a gated society tower.', { site: 'tower', path: 'cardiac', access: { kind: 'building', floor: 11, lift: true, gated: true } }),
  S('tower-nolift', 'C', 'High-rise, lift out of service', 'Stair carry from the 7th floor; crew requests extra hands.', { site: 'tower', path: 'resp', access: { kind: 'building', floor: 7, lift: false, gated: true, extraCrew: 1 } }),
  S('wrong-entrance', 'C', 'Gated complex — wrong entrance', 'Ambulance arrives at the closed rear gate of a large complex.', { site: 'towerEntrance', path: 'seizure', access: { kind: 'building', floor: 3, lift: true, gated: true, wrongEntrance: true } }),

  S('highway-remote', 'D', 'Highway crash far from town', 'Truck–car collision on a 4-lane national highway, 9 km from the nearest town.', { env: 'highway', site: 'remote', traffic: 'moderate', crash: { lanes: 1 }, rescue: true, hour: 22, patients: 2 }),
  S('highway-wrongside', 'D', 'Highway crash on the opposite carriageway', 'Ambulance approaches from the wrong side and must use a U-turn gap.', { env: 'highway', site: 'remoteWB', traffic: 'moderate', crash: { lanes: 1 }, wrongSide: true, hour: 15 }),
  S('highway-near-town', 'D', 'Highway crash near town junction', 'Crash near the town junction; the CHC cannot manage major trauma.', { env: 'highway', site: 'nearCity', traffic: 'peak', crash: { lanes: 1 }, hour: 18 }),

  S('semi-railgate', 'E', 'Rail level-crossing closed on route', 'Obstetric emergency in a semi-urban settlement; the level crossing closes during transport.', { env: 'semiurban', site: 'settlement', path: 'maternal', access: { kind: 'gully' }, traffic: 'moderate', hour: 11, rail: 'closing' }),
  S('semi-market', 'E', 'Weekly market day crash', 'Two-wheeler crash in the main bazaar on market day.', { env: 'semiurban', site: 'market', traffic: 'peak', crash: { lanes: 1 }, hour: 17 }),

  S('rural-snake', 'F', 'Snake bite in a village at night', 'Farm worker bitten; unpaved approach, CHC 14 km off-map.', { env: 'rural', site: 'farm', path: 'snake', access: { kind: 'feeder', feederBaseline: 0 }, traffic: 'light', hour: 21.5 }),
  S('hill-maternal', 'F', 'Hill settlement — obstetric emergency', 'Steep single-lane road; ambulance stages at the last motorable point.', { env: 'hill', site: 'village', path: 'maternal', access: { kind: 'feeder' }, traffic: 'free', hour: 4 }),

  S('referral-transfer', 'G', 'Inter-facility transfer for PCI', 'STEMI diagnosed at the District Hospital; needs transfer to a cath lab.', { site: 'crossRoad', path: 'transfer', transfer: { from: 'H1', to: 'H2' }, tOcc: 5 }),
  S('ed-crowded', 'G', 'Crowded emergency department', 'Tertiary ED at 1.8× normal arrivals; handover delay builds.', { site: 'arterialMid', crash: { lanes: 1 }, edLoad: 1.8 }),

  S('location-vague', 'H', 'Caller cannot describe the location', 'Bystander gives a landmark only; operators search for the address.', { site: 'colony', path: 'unconscious', access: { kind: 'road' }, start: { locVague: 1 } }),
  S('duplicate-calls', 'H', 'Many duplicate calls clog the line', 'A visible crash triggers many calls; others queue behind them.', { site: 'busStop', crash: { lanes: 1 }, dupCalls: 6, background: 3 }),

  S('fleet-stress', 'I', 'Fleet stretched — nearest unit busy', 'Several concurrent calls; nearest ALS is out.', { site: 'arterialMid', crash: { lanes: 1 }, background: 5, bgSpread: 120 }),
  S('breakdown', 'I', 'Assigned ambulance breaks down', 'First assigned vehicle is unavailable at check-out.', { site: 'afterJ', crash: { lanes: 1 }, breakdown: true }),

  S('monsoon-night', 'J', 'Monsoon night crash', 'Heavy rain at 21:30; lower speeds and visibility.', { site: 'arterialMid', weather: 'rain', hour: 21.5, traffic: 'moderate', crash: { lanes: 1 } }),
  S('fog-highway', 'J', 'Dense fog on the highway', 'Winter fog at 06:00 on the highway.', { env: 'highway', site: 'remote', weather: 'fog', hour: 6, traffic: 'light', crash: { lanes: 1 } }),
  S('heatwave', 'J', 'Heatstroke on a heatwave afternoon', 'Afternoon heatwave; heatstroke near a bus stop.', { site: 'busStop', path: 'heat', weather: 'heat', hour: 15, traffic: 'moderate' }),
];
export const byId = id => LIBRARY.find(s => s.id === id);
export const DEFAULT_SCENARIO = 'jaipur-peak-accident';

// Generator: sample a coherent scenario from the dimension space (environment × site × pathway × time × traffic × weather × access).
const DIM = {
  urban: { sites: ['arterialMid', 'arterialNearJ', 'afterJ', 'busStop', 'crossRoad', 'gully1', 'gully2deep', 'tower', 'colony', 'market'] },
  highway: { sites: ['remote', 'nearCity', 'remoteWB', 'townRoad', 'service'] },
  semiurban: { sites: ['market', 'settlement', 'colony', 'north', 'main'] },
  rural: { sites: ['village', 'centre', 'farm', 'sh'] },
  hill: { sites: ['village', 'centre', 'farm'] },
};
const PATHS = ['trauma', 'trauma', 'trauma', 'cardiac', 'stroke', 'resp', 'maternal', 'seizure', 'unconscious', 'arrest', 'snake', 'heat'];
const TRAF = ['free', 'light', 'moderate', 'peak', 'severe'];
export function generate(seed, fix = {}) {
  const r = k => u(seed, 'gen', k);
  const pick = (k, a) => a[Math.floor(r(k) * a.length)];
  const env = fix.env ?? pick('env', ['urban', 'urban', 'urban', 'highway', 'semiurban', 'rural', 'hill']);
  const site = fix.site ?? pick('site', DIM[env].sites);
  const path = fix.path ?? pick('path', PATHS);
  const hour = fix.hour ?? Math.round(r('hour') * 24 * 4) / 4;
  const traffic = fix.traffic ?? (hour > 22 || hour < 6 ? pick('tr', ['free', 'light']) : pick('tr', TRAF));
  const weather = fix.weather ?? pick('wx', ['clear', 'clear', 'clear', 'rain', 'fog', 'heat']);
  const access = /gully|market|colony|settlement/.test(site) ? { kind: 'gully' } : site === 'tower' ? { kind: 'building', floor: 2 + Math.floor(r('fl') * 14), lift: r('lift') > .25, gated: true } : /farm|village/.test(site) && env !== 'urban' ? { kind: 'feeder' } : { kind: 'road' };
  const crash = path === 'trauma' && access.kind === 'road' ? { lanes: 1 + Math.floor(r('lanes') * 2) } : null;
  return { ...base, id: 'gen-' + seed, family: 'GEN', title: `Generated #${seed}: ${path} · ${env}/${site} · ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round(hour % 1 * 60)).padStart(2, '0')}`, desc: 'Sampled from the scenario dimension space (synthetic).', env, site, path, hour, traffic, weather, access, crash, seed, background: Math.floor(r('bg') * 3) };
}
export function taxonomyJSON() { return { families: FAMILIES, scenarios: LIBRARY.map(({ id, family, title, desc, env, site, path, traffic, weather, hour }) => ({ id, family, title, desc, env, site, path, traffic, weather, hour })) }; }
