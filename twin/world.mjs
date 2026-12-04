// World = one synchronised digital-twin instance (traffic + operations) on a fixed-step clock.
// Two worlds (baseline, EmergX) are created from ONE warmed-up state via structuredClone, so they start
// identical; afterwards each evolves independently. Playback speed only changes how many steps run per frame.
import { getNet, linkPos } from './network.mjs';
import { initSignals, seedTraffic, stepTraffic, addObstacle } from './traffic.mjs';
import { initOps, addMission, stepOps, missionMetrics, startReposition } from './ops.mjs';
import { u } from './rng.mjs';
import { P } from './params.mjs';

export const DT = 0.2;
export function buildWorld(scn, seed = scn.seed ?? 42) {
  const net = getNet(scn.env);
  const w = {
    env: scn.env, seed, tick: 0, t0: -(scn.warmup ?? 90), t: -(scn.warmup ?? 90), dt: DT, scn: scn.id, title: scn.title,
    cfg: { traffic: scn.traffic ?? 'peak', weather: scn.weather ?? 'clear', hour: scn.hour ?? 18, light: scn.light ?? lightFor(scn.hour ?? 18), ...scn.cfg },
    iv: {}, veh: [], peds: [], obst: [], log: [], series: [], nextId: 1, nextPed: 1,
    stats: { exited: 0, tripTime: 0, tripWait: 0, recovery: 0, recoveryEvents: [], redRun: 0, yields: 0, noYield: 0, entryWait: 0, pedWaitSum: 0, pedServed: 0, made: 0, guard: 0, guardM: 0, deadlocks: 0, deadlockUnresolved: 0, removed: { teleport: 0, aside: 0 } },
  };
  initSignals(w);
  seedTraffic(w);
  placeStatic(w, net, scn);
  initOps(w, scn);
  for (const m of missionsFor(net, scn, w)) addMission(w, m);
  while (w.t < 0) stepWorld(w);
  w.tick = 0; w.t0 = 0; w.t = 0; w.log = []; w.series = [];
  for (const k of ['exited', 'tripTime', 'tripWait', 'recovery', 'redRun', 'yields', 'noYield', 'entryWait', 'made', 'guard', 'guardM', 'deadlocks', 'deadlockUnresolved']) w.stats[k] = 0;
  w.stats.removed = { teleport: 0, aside: 0 }; w.stats.active0 = w.veh.filter(v => !v.emerg).length;
  w.stats.recoveryEvents = [];
  w.stats.enc = null; w.stats.guardBy = {}; w.stats.guardLog = []; w.stats.guardMax = 0; w.stats.sirenRedCross = 0;
  return w;
}
export const lightFor = h => h >= 19.5 || h < 5.5 ? 'night' : h >= 17.5 ? 'evening' : 'day';
export function pair(scn, seed, ivs) {
  const base = buildWorld(scn, seed);
  const emx = structuredClone(base);
  base.label = 'Existing system'; emx.label = 'EmergX';
  emx.iv = { ...ivs };
  if (emx.iv.N) applyFleetPositioning(emx, scn);
  return { base, emx };
}
// EmergX N is a PRE-EVENT fleet policy, separate from the post-call interventions. One idle unit relocates to a staging
// point chosen from a STATIC demand forecast (road-class demand weights over the whole network). The forecast never sees
// the scenario's incident location or time. The relocation is a physical non-emergency drive through live traffic; the
// unit remains dispatchable from wherever it is. No resources are added.
const DEMAND_W = { arterial6: 3, arterial4: 2.5, undivided2: 1.5, market: 2, residential: 1.2, service: 1, gully: .6, highway: 1, sh2: 1, village: .8, unpaved: .3, mountain: .5 }; // ASSUMED relative call density by road class
const STAGE_KINDS = new Set(['arterial6', 'arterial4', 'undivided2', 'highway', 'sh2', 'village', 'service']);
export function forecastStaging(net) {
  let sx = 0, sy = 0, sw = 0;
  for (const L of net.links) { const wt = L.len * (DEMAND_W[L.kind] ?? 1), [x, y] = linkPos(net, L.id, L.len / 2, 0); sx += x * wt; sy += y * wt; sw += wt; }
  if (!sw) return null;
  const cx = sx / sw, cy = sy / sw; let best = null, bd = Infinity;
  for (const L of net.links) { if (!STAGE_KINDS.has(L.kind) || L.len < 40) continue; const [x, y] = linkPos(net, L.id, L.len / 2, 0), d = Math.hypot(x - cx, y - cy); if (d < bd) { bd = d; best = { link: L.id, s: L.len / 2 }; } }
  return best;
}
function applyFleetPositioning(w, scn) {
  const net = getNet(w.env), stage = forecastStaging(net); void scn;
  if (!stage) return;
  const amb = w.ops.units.filter(x => x.state === 'available' && !x.broken && (x.type === 'BLS' || x.type === 'ALS'));
  const perStation = {}; for (const x of amb) perStation[x.station] = (perStation[x.station] ?? 0) + 1;
  const [tx, ty] = linkPos(net, stage.link, stage.s, 0), dist = x => { const [hx, hy] = linkPos(net, x.home.link, x.home.s, 0); return Math.hypot(hx - tx, hy - ty); };
  // relocate from a station that keeps at least one other unit (coverage), choosing the one farthest from the staging point
  const pool = amb.filter(x => perStation[x.station] > 1);
  const unit = (pool.length ? pool : amb).sort((a, b) => dist(b) - dist(a) || a.id.localeCompare(b.id))[0];
  if (!unit || dist(unit) < 150) return; // already near the forecast demand centre: nothing to do
  startReposition(w, unit, stage, 'static demand forecast');
}
function placeStatic(w, net, scn) {
  // parked vehicles on narrow lanes / market (obstacles), construction, closures
  for (const L of net.links) {
    let rate = 0, kinds = ['moto'];
    if (L.kind === 'gully') { rate = (scn.parking ?? 1) * .035; kinds = scn.parkCars ? ['moto', 'moto', 'hatch'] : ['moto', 'moto', 'scooter']; }
    if (L.kind === 'market') { rate = (scn.parking ?? 1) * .05; kinds = ['moto', 'scooter', 'auto', 'hatch']; }
    if (L.kind === 'residential') { rate = (scn.parking ?? 1) * .008; kinds = ['moto', 'hatch']; }
    if (!rate) continue;
    // ASSUMED: junction mouths (15 m) kept free of parking (Indian parking rules prohibit it; enforcement varies — see REMAINING_LIMITATIONS.md)
    let s = 15 + u(w.seed, 'park0', L.id) * 12, k = 0;
    while (s < L.len - 15) {
      const cls = kinds[Math.floor(u(w.seed, 'parkc', L.id, k) * kinds.length)];
      const [len, wid] = P('T.dims')[cls];
      addObstacle(w, { kind: 'parked ' + cls, cls, link: L.id, s0: s, s1: s + len, l0: L.width - wid - .05, l1: L.width - .05, ang: (u(w.seed, 'parka', L.id, k) - .5) * .5 });
      s += len + 4 + (-Math.log(1 - u(w.seed, 'parkg', L.id, k++)) / rate);
    }
  }
  for (const c of scn.construction ?? []) { const p = net.sites[c.site]; const L = net.links[p.link]; addObstacle(w, { kind: 'construction', link: p.link, s0: p.s - c.len / 2, s1: p.s + c.len / 2, l0: L.width - c.lanes * L.laneW, l1: L.width + .2 }); }
}
function missionsFor(net, scn, w) {
  const out = [];
  const pos = scn.transfer ? null : (scn.pos ?? net.sites[scn.site]);
  const L = pos ? net.links[pos.link] : null;
  const access = { ...(scn.access ?? { kind: 'road' }) };
  if (access.kind === 'gully' || access.kind === 'feeder') { access.mouth = net.colonyMouth?.[scn.site] ?? pos; access.lane = L?.name; }
  if (L?.market) access.market = 1;
  let crash = null;
  if (scn.crash) {
    const lanes = scn.crash.lanes === 'all' ? L.width / L.laneW : scn.crash.lanes ?? 1;
    crash = { link: pos.link, s0: pos.s - 3, s1: pos.s + 4, l0: Math.max(scn.crash.median ? 0 : L.width - lanes * L.laneW, -.1), l1: L.width - (scn.crash.median ? L.width - lanes * L.laneW : 0) };
    if (scn.crash.median) { crash.l0 = 0; crash.l1 = lanes * L.laneW; }
  }
  const wrongSide = scn.wrongSide && L ? { link: L.twin, s: net.links[L.twin].len - pos.s } : null;
  out.push({ id: 'M1', primary: true, path: scn.path ?? 'trauma', sev: scn.sev ?? 'critical', pos, access, tOcc: scn.tOcc ?? 15, rescue: scn.rescue, patients: scn.patients ?? 1, crash, wrongSide, start: scn.start, transfer: scn.transfer, dupCalls: scn.dupCalls });
  const bg = scn.background ?? 0;
  if (bg) {
    const cand = net.links.filter(l => !['gully', 'highway', 'unpaved'].includes(l.kind) && l.len > 60);
    const paths = ['trauma', 'cardiac', 'resp', 'maternal', 'seizure', 'abdominal', 'stroke', 'unconscious'];
    for (let i = 0; i < bg; i++) {
      const l = cand[Math.floor(u(scn.seed ?? 42, 'bgL', i) * cand.length)];
      out.push({ id: 'B' + (i + 1), primary: false, path: paths[Math.floor(u(scn.seed ?? 42, 'bgP', i) * paths.length)], pos: { link: l.id, s: 15 + u(scn.seed ?? 42, 'bgS', i) * (l.len - 30) }, access: { kind: 'road' }, tOcc: (scn.bgSpread ?? 600) * u(scn.seed ?? 42, 'bgT', i) });
    }
  }
  return out;
}
export function stepWorld(w) {
  stepTraffic(w);
  if (w.t >= 0) stepOps(w);
  w.tick++;
  w.t = w.t0 + w.tick * w.dt;
  if (w.t >= 0 && w.tick % 5 === 0) sample(w);
}
export function primary(w) { return w.ops.missions.find(m => m.primary); }
function sample(w) {
  const m = primary(w), amb = m?.veh != null ? w.veh.find(v => v.id === m.veh) : null;
  let sv = 0, n = 0, stopped = 0; for (const v of w.veh) if (!v.emerg && !v.parked) { sv += v.v; n++; if (v.v < .5) stopped++; }
  let q = 0; for (const k in w.sig) q += (w.sig[k].qlen ?? []).reduce((a, b) => a + b, 0);
  let pw = 0; for (const p of w.peds) if (p.state === 'wait' || p.state === 'refuge') pw++;
  const net = getNet(w.env);
  let dist = null;
  if (amb && amb.route && amb.dest) { dist = net.links[amb.link].len - amb.s; for (let i = amb.ri + 1; i < amb.route.length; i++) dist += net.links[amb.route[i]].len; if (amb.link === amb.dest.link) dist = amb.dest.s - amb.s; }
  w.series.push({ t: w.t, amb: amb ? amb.v * 3.6 : null, civ: n ? sv / n * 3.6 : 0, n, stopped, q, pw, dist, units: w.ops.units.filter(x => x.state === 'available' && ['ALS', 'BLS'].includes(x.type)).length, hq: Object.values(w.ops.hosp).reduce((a, h) => a + h.queue.length, 0) });
  if (w.series.length > 9000) w.series.shift();
}
export function worldSummary(w) {
  const m = primary(w), net = getNet(w.env);
  let civDelay = w.stats.exited ? w.stats.tripWait / w.stats.exited : 0;
  let thr = 0, ext = 0; for (const k in w.sig) { thr += (w.sig[k].served ?? []).reduce((a, b) => a + b, 0); ext += w.sig[k].ext ?? 0; }
  const last = w.series.slice(-60);
  return {
    t: w.t, vehicles: w.veh.length, peds: w.peds.length, metrics: m ? missionMetrics(m) : {}, civDelay, throughput: thr, priorityHold: ext,
    meanQueue: last.length ? last.reduce((a, s) => a + s.q, 0) / last.length : 0, civSpeed: last.length ? last.reduce((a, s) => a + s.civ, 0) / last.length : 0,
    redRun: w.stats.redRun, recovery: w.stats.recovery, yields: w.stats.yields, noYield: w.stats.noYield, entryWait: w.stats.entryWait, net: net.label,
  };
}
// vehicle conservation: civilians present at t=0 + created since = active + completed trips + explicit removals
export function conservation(w) {
  const active = w.veh.filter(v => !v.emerg).length, st = w.stats;
  const lhs = (st.active0 ?? 0) + st.made, rhs = active + st.exited + st.removed.teleport;
  return { ok: lhs === rhs, generated: lhs, active, completed: st.exited, removed: st.removed.teleport, aside: w.veh.filter(v => v.aside).length };
}
export { linkPos };
