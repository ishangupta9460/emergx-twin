// Deterministic traffic fixtures: an isolated, empty section of a real network link in both paired worlds.
// Built from the normal pair() / makeVehicle() / stepTraffic() entry points; only background demand, pedestrians and
// obstacles are removed so the fixture vehicles interact with each other and the real geometry / signals alone.
import { pair } from '../world.mjs';
import { getNet, linkPos } from '../network.mjs';
import { makeVehicle, stepTraffic, addObstacle, sigState } from '../traffic.mjs';
import { byId } from '../scenarios.mjs';

export const DT = 0.2;
export function fixtureWorlds(ivs = {}, { scn = 'jaipur-peak-accident', seed = 42 } = {}) {
  const { base, emx } = pair({ ...byId(scn), warmup: 0 }, seed, ivs);
  for (const w of [base, emx]) isolate(w);
  return { base, emx, net: getNet(base.env) };
}
export function isolate(w) {
  w.veh = []; w.peds = []; w.obst = [];
  w.cfg.demandScale = 0; w.cfg.pedVolume = 0;
  w.stats.made = 0; w.stats.active0 = 0; w.stats.guard = 0; w.stats.guardM = 0; w.stats.guardBy = {}; w.stats.guardLog = [];
  w.stats.enc = null; w.stats.yields = 0; w.stats.noYield = 0; w.stats.sirenRedCross = 0; w.stats.redRun = 0;
}
export function tick(w) { stepTraffic(w); w.tick++; w.t = w.t0 + w.tick * w.dt; }
export function run(w, seconds, each) { const n = Math.round(seconds / DT); for (let i = 0; i < n; i++) { tick(w); each?.(w); } }
// a vehicle at (link, s, lat) with explicit state; traits are seeded by key, so they are the same in both worlds
export function put(w, cls, link, s, lat, extra = {}, key = `fx:${cls}:${link}:${s}:${lat}`) {
  const v = makeVehicle(w, cls, link, s, lat, { v: 0, ...extra }, key);
  Object.assign(v, extra); v.tLat = v.lat; v.route = extra.route ?? null;
  return v;
}
// put the same vehicle into both worlds; returns [baseVehicle, emxVehicle]
export function put2(W, ...args) { return [put(W.base, ...args), put(W.emx, ...args)]; }
export function obstacle2(W, o) { return [addObstacle(W.base, { ...o }), addObstacle(W.emx, { ...o })]; }
// approach `link` shows red for at least `sec` seconds (the node cycles normally afterwards)
export function forceRed(w, net, link, sec) {
  // the approach served just before `link` is green for `sec` s, so `link` turns green after it (+ amber + all-red)
  const node = net.links[link].to, s = w.sig[node], n = net.nodes[node], k = n.approaches.length, i = n.approaches.indexOf(link);
  s.gi = (i - 1 + k) % k; s.ph = 'G'; s.tIn = 0; s.dur = sec; s.prio = null;
}
export function forceGreen(w, net, link, sec) {
  const node = net.links[link].to, s = w.sig[node], n = net.nodes[node];
  s.gi = n.approaches.indexOf(link); s.ph = 'G'; s.tIn = 0; s.dur = sec; s.prio = null;
}
export { addObstacle, linkPos, getNet, sigState };

// ───── independent physical invariants (they do not use the simulator's own collision code) ─────
// Footprints (length × width rectangles in link coordinates) of two vehicles must never intersect: same link, and on an
// undivided road also against the opposing direction (mirrored). Vehicles in a junction box or pulled aside are excluded.
export function overlaps(w, net) {
  const out = [], by = new Map();
  const add = (link, v, s0, s1, l0, l1) => (by.get(link) ?? by.set(link, []).get(link)).push({ v, s0, s1, l0, l1 });
  for (const v of w.veh) {
    if (v.jn || v.aside) continue;
    add(v.link, v, v.s - v.L, v.s, v.lat - v.W / 2, v.lat + v.W / 2);
    const L = net?.links[v.link];
    if (L && !L.divided) { const T = net.links[L.twin]; add(T.id, v, T.len - v.s, T.len - v.s + v.L, -v.lat - v.W / 2, -v.lat + v.W / 2); }
  }
  for (const arr of by.values()) {
    arr.sort((a, b) => a.s0 - b.s0);
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const a = arr[i], b = arr[j]; if (b.s0 >= a.s1) break; if (a.v === b.v) continue;
      const ds = Math.min(a.s1, b.s1) - b.s0, dl = Math.min(a.l1, b.l1) - Math.max(a.l0, b.l0);
      if (ds > 1e-6 && dl > 1e-6) out.push({ a: a.v.id, b: b.v.id, depth: +Math.min(ds, dl).toFixed(3), t: w.t });
    }
  }
  // dedupe mirrored duplicates
  const seen = new Set(); return out.filter(o => { const k = Math.min(o.a, o.b) + ':' + Math.max(o.a, o.b); if (seen.has(k)) return false; seen.add(k); return true; });
}
// every vehicle stays on its paved carriageway (own half, or the opposing half of an undivided road), except while a
// pull-aside / rejoin manoeuvre puts it (partly) in modelled roadside space
export function offRoad(w, net) {
  const bad = [];
  for (const v of w.veh) {
    if (v.jn || v.aside || v.asideGo || v.rejoin || v.parked) continue;
    const L = net.links[v.link], lo = L.divided ? 0 : -net.links[L.twin].width;
    if (v.lat - v.W / 2 < lo - .05 || v.lat + v.W / 2 > L.width + .05) bad.push({ id: v.id, lat: v.lat, W: v.W, link: L.id });
  }
  return bad;
}
// Step both worlds together for `sec` seconds and check, every tick: no footprint overlap, no guard correction, no
// diagnostic removal, nobody off-road, no entry into a junction on red (unless a recorded emergency red crossing) or
// through a closed railway gate, and (fairness) identical vehicle states in the two worlds.
export function checked(W, sec, each, { identical = true } = {}) {
  const net = W.net, fails = [];
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) {
    for (const w of [W.base, W.emx]) {
      const before = new Map(w.veh.filter(v => !v.jn).map(v => [v.id, { link: v.link, st: sigState(w, net.links[v.link].to, v.link), node: net.nodes[net.links[v.link].to] }]));
      const rc0 = w.stats.sirenRedCross ?? 0;
      tick(w);
      for (const v of w.veh) {
        const b = before.get(v.id);
        if (v.jn && b && v.jn.from === b.link && b.st === 'R' && (b.node.kind === 'rail' || !(v.siren && (w.stats.sirenRedCross ?? 0) > rc0) && !(v.jn.t === 'left' && (w.cfg.freeLeft ?? true))) && !v.ranRed) // free left on red is legal
          fails.push(`t=${w.t.toFixed(1)} ${w.label}: #${v.id} entered ${b.node.kind} node ${b.node.id} on ${b.node.kind === 'rail' ? 'closed gate' : 'red'}`);
      }
      const o = overlaps(w, net); if (o.length) fails.push(`t=${w.t.toFixed(1)} ${w.label}: overlap ${JSON.stringify(o[0])}`);
      const r = offRoad(w, net); if (r.length) fails.push(`t=${w.t.toFixed(1)} ${w.label}: off-road ${JSON.stringify(r[0])}`);
      if (w.stats.guard) fails.push(`t=${w.t.toFixed(1)} ${w.label}: ${w.stats.guard} guard corrections ${JSON.stringify(w.stats.guardLog?.[0])}`);
      if (w.stats.removed.teleport) fails.push(`${w.label}: diagnostic removal`);
    }
    if (identical) {
      const sg = w => w.veh.map(v => `${v.id}:${v.link}:${v.s.toFixed(5)}:${v.lat.toFixed(5)}:${v.ys}`).join('|');
      if (sg(W.base) !== sg(W.emx)) fails.push(`t=${W.base.t.toFixed(1)}: Baseline and EmergX traffic diverged`);
    }
    if (fails.length) break;
    each?.(W);
  }
  return fails;
}
