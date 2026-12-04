// Microscopic heterogeneous traffic engine (non-lane-based IDM + lateral gap seeking), signals, pedestrians.
// All state lives in plain objects on `w` so a snapshot is structuredClone(w).
import { P } from './params.mjs';
import { stream, next, quantile, pickWeighted, clamp, exp, u as ukey } from './rng.mjs';
import { getNet, linkPos, route } from './network.mjs';

export const CLS = {
  moto: { label: 'Motorcycle', g: '2W' }, scooter: { label: 'Scooter', g: '2W' }, bicycle: { label: 'Bicycle', g: 'NMT' },
  auto: { label: 'Auto-rickshaw', g: '3W' }, erick: { label: 'E-rickshaw', g: '3W' },
  hatch: { label: 'Hatchback', g: 'Car' }, sedan: { label: 'Sedan / taxi', g: 'Car' }, suv: { label: 'SUV', g: 'Car' },
  lcv: { label: 'Delivery van / LCV', g: 'Goods' }, truck: { label: 'Truck', g: 'Goods' }, tractor: { label: 'Tractor-trailer', g: 'Goods' },
  citybus: { label: 'City bus', g: 'Bus' }, schoolbus: { label: 'School bus', g: 'Bus' }, privbus: { label: 'Private bus', g: 'Bus' },
  ambulance: { label: 'ALS ambulance (Type D)', g: 'EMS' }, ambBLS: { label: 'BLS ambulance (Type B/C)', g: 'EMS' }, bikeResponder: { label: 'Motorcycle first responder', g: 'EMS' }, feederVeh: { label: 'Feeder bike-ambulance (stretcher sidecar)', g: 'EMS' },
  police: { label: 'Police vehicle', g: 'EMS' }, fire: { label: 'Fire & rescue tender', g: 'EMS' },
};
// Gridlock: vehicles are NEVER deleted by default. cfg.teleport = N (s) re-enables SUMO-style time-to-teleport as a
// diagnostic mode only; runs using it are flagged (w.stats.removed.teleport > 0) and excluded from validated claims.
const DEADLOCK_IDLE = 90; // s idle (not at red / gate) before a vehicle is checked for a wait-for cycle
const EMS = new Set(['ambulance', 'ambBLS', 'bikeResponder', 'feederVeh', 'police', 'fire']);
const BASEFLOW = { arterial6: 1200, arterial4: 640, undivided2: 420, service: 220, residential: 90, gully: 25, market: 260, highway: 900, sh2: 260, village: 35, unpaved: 12, mountain: 25 }; // veh/h per direction entering the modelled area at multiplier 1. shortcut: set so peak v/c ≈ 0.9 under 4-phase split signals (see SIMULATION_CALIBRATION.md); upgrade with link counts
const SEED_DENS = { arterial6: .035, arterial4: .022, undivided2: .02, service: .008, residential: .006, gully: .004, market: .03, highway: .009, sh2: .004, village: .002, unpaved: .001, mountain: .001 }; // veh/m/dir at multiplier 1

// ───────────────────────── vehicles ─────────────────────────
export function makeVehicle(w, cls, link, s, lat, extra = {}, key) {
  const id = w.nextId++;
  const rs = stream(w.seed, 'veh', key ?? id, cls);
  const [L, W] = P('T.dims')[cls];
  const [vm, vsd] = P('T.v0')[cls];
  const [tm, tsig] = P('T.T')[cls];
  const lc = P('T.latclear')[cls];
  const K = P('T.cal.sat'); // fitted to Indo-HCM saturation flow (see SIMULATION_CALIBRATION.md)
  const civ = !EMS.has(cls);
  if (civ) w.stats.made++;
  const v = {
    id, cls, L, W, a: P('T.accel')[cls] * K.a, b: P('T.decel')[cls], s0: P('T.s0')[cls] * K.s0,
    v0: Math.max(2, vm + vsd * quantile({ type: 'normal', mean: 0, sd: 1, min: -2.5, max: 2.5 }, next(rs))),
    T: quantile({ type: 'lognormal', median: tm * K.T, sigma: tsig, min: .2, max: 3 }, next(rs)),
    rt: quantile(P('T.reaction'), next(rs)), start: quantile(P('T.startup'), next(rs)),
    latV: P('T.latspeed')[cls], c0: lc[0] * K.c0, ck: lc[1] * K.ck,
    filt: P('T.filter')[cls], comp: P('T.lanecomp')[cls] * (w.cfg.laneCompliance ?? 1),
    redRun: civ && next(rs) < (P('T.redrun')[cls] ?? 0) * (w.cfg.signalViolation ?? 1),
    enc: civ ? next(rs) * (P('T.encroach')[cls] ?? 0) : 0,
    willYield: civ && next(rs) < (w.cfg.yieldP ?? P('T.yield.p').value),
    late: next(rs) < P('T.yield.late').value,
    aware: quantile(P('T.siren.range'), next(rs)),
    boxBlock: next(rs) < .35, gapAcc: 2 + next(rs) * 2.8,
    link, s, lat, v: 0, acc: 0, tLat: lat, latT: w.t + next(rs), mv: null, jn: null,
    x: 0, y: 0, h: 0, px: 0, py: 0, ph: 0, wait: 0, rs: rs.r, born: w.t,
    emerg: EMS.has(cls) ? 1 : 0, siren: 0, mission: null, route: null, ri: 0, dest: null,
    ys: 0, yt: 0, yAmb: -1, con: 'free', lead: -1, leadKind: '', blink: 0, brake: 0, stopUntil: 0, stopDone: [], lastCause: '', lastCauseT: -99, busy: 0,
    oi: 0, ranRed: 0, redCross: 0, yt2: undefined, startT: undefined, gone: 0, keep: 0, parked: 0, slowZone: 0, stopWhy: '', stuckT: 0, idleT: 0, teleported: 0, blockT: 0, qWhy: '', unit: null, hold: 0, aside: 0, dl: 0,
    // declared up front (not added later) so every vehicle keeps one hidden class
    latPrev: lat, enterT: -1e9, latInfo: null, yEnc: null, yLast: null, asideGo: null, asideLat: null, rejoin: 0, redOk: null, redRunPend: null,
    parkedAtScene: 0, plannedCost: 0, rerouteT: 0, target: null, nose: null,
    rlvd: civ && ukey(w.seed, 'rlvd', key ?? id) < P('T.yield.rlvd').value, // will not cross a red stop line for a siren (camera fine)
  };
  for (const k in extra) v[k] = extra[k]; // keep one hidden class for all vehicles (hot loop performance)
  v.v = extra.v ?? Math.min(v.v0 * speedFactor(w, getNet(w.env).links[link]) * .6, 12);
  w.veh.push(v);
  placeXY(w, v); v.px = v.x; v.py = v.y; v.ph = v.h;
  return v;
}
const rnd = v => { const o = { r: v.rs }; const x = next(o); v.rs = o.r; return x; };
// Longest vehicle footprint. Occupancy arrays are sorted by FRONT position, so a scan for the nearest REAR must not stop
// at the first rear beyond the current best gap: a longer vehicle further on can have a closer rear.
let MAXL = 0; const maxLen = () => MAXL || (MAXL = Math.max(...Object.values(P('T.dims')).map(d => d[0])));
const SF = new WeakMap(); // per-world-config memo of per-link speed factors (parameters are constant in a run)
export function speedFactor(w, L) {
  let a = SF.get(w.cfg); if (!a) { a = new Float64Array(getNet(w.env).links.length).fill(NaN); SF.set(w.cfg, a); }
  let r = a[L.id]; if (r !== r) r = a[L.id] = speedFactor0(w, L);
  return r;
}
function speedFactor0(w, L) {
  const f = P('T.road.speedfactor')[L.speedKey] ?? 1;
  const wx = P('T.weather')[w.cfg.weather ?? 'clear'][0];
  return f * wx * (L.surface === 'unpaved' ? .9 : 1) * (w.cfg.surfaceFactor ?? 1);
}
function clr(v, other) { const kmh = v.v * 3.6; return ((v.c0 + v.ck * kmh) + (other.c0 + other.ck * kmh)) / 2; }

export function placeXY(w, v) {
  const net = getNet(w.env);
  if (v.jn) {
    const j = v.jn, f = j.s / j.len, pts = j.pts, n = pts.length / 2 - 1;
    const k = Math.min(n - 1, Math.floor(f * n)), t = f * n - k;
    const x0 = pts[2 * k], y0 = pts[2 * k + 1], x1 = pts[2 * k + 2], y1 = pts[2 * k + 3];
    v.x = x0 + (x1 - x0) * t; v.y = y0 + (y1 - y0) * t; v.h = Math.atan2(y1 - y0, x1 - x0);
    return;
  }
  const L = net.links[v.link];
  const c = v.s - v.L / 2;
  [v.x, v.y] = linkPos(net, v.link, c, v.lat);
  v.h = Math.atan2(L.uy, L.ux) + Math.atan2(-(v.tLat - v.lat) * .25, Math.max(4, v.v * 2)) * (v.v > .3 ? 1 : 0);
}

// ───────────────────────── signals ─────────────────────────
export function initSignals(w) {
  const net = getNet(w.env);
  w.sig = {};
  for (const n of net.nodes) {
    if (n.kind === 'signal') {
      const prog = P('T.sig.greens')[w.cfg.signalProgram ?? net.signalProgram ?? 'peak'];
      const greens = n.approaches.map((_, i) => prog[i % prog.length] * (net.links[n.approaches[i]].divided ? 1 : .8));
      w.sig[n.id] = { node: n.id, mode: w.cfg.signalMode ?? 'fixed', greens, gi: Math.floor(ukey(w.seed, 'sigoff', n.id) * n.approaches.length), ph: 'G', tIn: ukey(w.seed, 'sigt', n.id) * 20, cycle: 1, dur: 0, prio: null, prioLog: [], skip: [], served: n.approaches.map(() => 0), qlen: n.approaches.map(() => 0), redStart: n.approaches.map(() => -99), thr: 0, ext: 0, hist: [] };
      w.sig[n.id].dur = greens[w.sig[n.id].gi];
    } else if (n.kind === 'rail') {
      const g = net.railGate;
      w.sig[n.id] = { node: n.id, mode: 'rail', ph: 'open', closedUntil: 0, nextClose: g ? g.offset : 1e9, served: n.approaches.map(() => 0), qlen: n.approaches.map(() => 0), hist: [] };
    }
  }
}
const AMBER = () => P('T.sig.amber').value, ALLRED = () => P('T.sig.allred').value;
// state for approach link at node: 'G' | 'A' | 'R'
export function sigState(w, nodeId, linkId) {
  const s = w.sig[nodeId]; if (!s) return 'G';
  if (s.mode === 'rail') return s.ph === 'closed' ? 'R' : 'G';
  const n = getNet(w.env).nodes[nodeId];
  const i = n.approaches.indexOf(linkId);
  if (i !== s.gi) return 'R';
  return s.ph === 'G' ? 'G' : s.ph === 'A' ? 'A' : 'R';
}
// seconds remaining in the displayed colour for approach i (for countdown heads)
export function sigCountdown(w, nodeId, i) {
  const s = w.sig[nodeId]; if (!s || s.mode === 'rail') return s?.mode === 'rail' ? Math.max(0, (s.ph === 'closed' ? s.closedUntil : s.nextClose) - w.t) : 0;
  const n = getNet(w.env).nodes[nodeId], k = n.approaches.length;
  const rem = Math.max(0, s.dur - s.tIn);
  if (i === s.gi && s.ph !== 'R') return s.ph === 'G' ? rem + 0 : rem;
  // red: time until this approach's green begins
  let t = s.ph === 'G' ? rem + AMBER() + ALLRED() : s.ph === 'A' ? rem + ALLRED() : rem;
  for (let j = (s.gi + 1) % k; j !== i; j = (j + 1) % k) t += s.greens[j] + AMBER() + ALLRED();
  return t;
}
function stepSignals(w, net, occ) {
  const dt = w.dt;
  for (const key in w.sig) {
    const s = w.sig[key], n = net.nodes[s.node];
    if (s.mode === 'rail') {
      const g = net.railGate;
      if (s.ph === 'open' && w.t >= s.nextClose) { s.ph = 'closed'; s.closedUntil = w.t + g.closed; s.nextClose = w.t + g.cycle; log(w, 'signal', `Railway gate closed at ${n.name}`, { node: n.id }); }
      else if (s.ph === 'closed' && w.t >= s.closedUntil) { s.ph = 'open'; }
      continue;
    }
    s.tIn += dt;
    // queue measurement (vehicles slower than 1 m/s within 150 m of each stop line)
    n.approaches.forEach((lid, i) => {
      const arr = occ.link[lid]; let q = 0; const L = net.links[lid];
      if (arr) for (let j = arr.length - 1; j >= 0; j--) { const o = arr[j]; if (L.len - o.s > 160) break; if (o.v < 1) q++; }
      s.qlen[i] = q;
    });
    const k = n.approaches.length;
    // emergency priority request (EmergX H): set by ambulances each step
    const req = s.req; s.req = null;
    if (req) {
      const want = req.i;
      if (!s.prio) { s.prio = { i: want, t0: w.t, from: s.gi, served: false }; s.prioLog.push({ t: w.t, approach: want, event: 'request' }); log(w, 'signal', `Priority request at ${n.name} (approach ${want + 1})`, { node: n.id, emergx: true }); }
    }
    if (s.prio && !req && s.prio.served === false && w.t - s.prio.t0 > 3) { s.prio.served = true; s.prio.end = w.t; s.prioLog.push({ t: w.t, approach: s.prio.i, event: 'released' }); }
    if (s.ph === 'G') {
      const minG = P('T.sig.mingreen').value;
      if (s.prio && !s.prio.served) {
        if (s.gi === s.prio.i) { // hold green for the ambulance up to the cap
          if (s.tIn < s.dur) { /* normal */ } else if (w.t - s.prio.t0 < P('T.sig.maxhold').value) { s.dur = s.tIn + dt; s.ext += dt; }
        } else if (s.tIn >= minG && pedClear(w, net, n, s.prio.i)) { s.dur = s.tIn; } // truncate after minimum green and pedestrian clearance
      } else if (s.mode === 'actuated') {
        const i = s.gi, maxG = s.greens[i] * 1.5, minA = 8;
        const arr = occ.link[n.approaches[i]]; const L = net.links[n.approaches[i]];
        let demand = false; if (arr) for (let j = arr.length - 1; j >= 0; j--) { const o = arr[j]; if (L.len - o.s > 40) break; if (o.v > .5) { demand = true; break; } }
        if (s.tIn > minA && !demand) s.dur = Math.min(s.dur, s.tIn); else if (demand && s.tIn >= s.dur && s.tIn < maxG) s.dur = s.tIn + dt;
      }
      if (s.tIn >= s.dur) { s.ph = 'A'; s.tIn = 0; s.dur = AMBER(); }
    } else if (s.ph === 'A') {
      if (s.tIn >= s.dur) { s.ph = 'R'; s.tIn = 0; s.dur = ALLRED(); s.redStart[s.gi] = w.t; }
    } else if (s.ph === 'R' && s.tIn >= s.dur) {
      let ni = (s.gi + 1) % k;
      if (s.prio && !s.prio.served) ni = s.prio.i;
      else if (s.prio && s.prio.served && !s.prio.recovered) { s.prio.recovered = true; ni = (s.prio.from + 1) % k === s.prio.i ? (s.prio.i + 1) % k : (s.prio.from + 1) % k; if (ni === s.gi) ni = (ni + 1) % k; s.prioLog.push({ t: w.t, approach: ni, event: 'recovery' }); s.prio = null; }
      if (ni <= s.gi) s.cycle++;
      s.gi = ni; s.ph = 'G'; s.tIn = 0;
      if (s.mode === 'adaptive') { // re-split greens each phase start from measured queues (bounded)
        const tot = s.qlen.reduce((a, b) => a + b, 0) + k, base = P('T.sig.greens')[w.cfg.signalProgram ?? net.signalProgram ?? 'peak'], cyc = base.reduce((a, b) => a + b, 0);
        s.greens = s.qlen.map((q, j) => clamp(cyc * (q + 1) / tot, 10, base[j % base.length] * 1.6));
      }
      if (s.mode === 'tod') s.greens = n.approaches.map((_, i) => P('T.sig.greens')[todProgram(w)][i % 4] * (net.links[n.approaches[i]].divided ? 1 : .8));
      s.dur = s.greens[ni];
      if (s.hist.length > 400) s.hist.shift();
      s.hist.push([w.t, ni]);
    }
  }
}
function todProgram(w) { const h = ((w.cfg.hour ?? 18) + w.t / 3600) % 24; return h >= 23 || h < 6 ? 'night' : (h >= 8 && h < 11) || (h >= 17 && h < 21) ? 'peak' : 'offpeak'; }
function pedClear(w, net, n, i) { // no pedestrian on the inbound half of the arm that will receive green
  const lid = n.approaches[i];
  for (const p of w.peds) { if (p.state !== 'cross') continue; const c = crossingOf(w, net, p); if (c.inL === lid && p.u < c.wIn + .2) return false; }
  return true;
}

// ───────────────────────── pedestrians ─────────────────────────
function crossingOf(w, net, p) { return p.mid ? p.mid : net.crossings[p.cx]; }
function spawnPeds(w, net) {
  const rate = P('T.ped.rate'), wx = P('T.weather')[w.cfg.weather ?? 'clear'][1], mult = (w.cfg.pedVolume ?? 1) * wx;
  w.pedClock ??= {};
  for (const c of net.crossings) for (const side of [0, 1]) {
    const key = c.id + ':' + side, r = (rate[c.ped] ?? 60) * mult / 3600;
    if (r <= 0) continue;
    if (w.pedClock[key] === undefined) w.pedClock[key] = w.t + exp(r, ukey(w.seed, 'ped0', key));
    while (w.pedClock[key] <= w.t) {
      const n = Math.floor(w.pedClock[key] * 7);
      addPed(w, { cx: c.id, side }, ukey(w.seed, 'ped', key, n));
      w.pedClock[key] += exp(r, ukey(w.seed, 'pedgap', key, n));
    }
  }
  // informal mid-block crossings on market / urban undivided links
  w.midClock ??= w.t + 5;
  if (w.t >= w.midClock) {
    const cand = net.links.filter(l => (l.market || l.kind === 'undivided2' || l.kind === 'arterial4' || l.kind === 'arterial6') && !net.roads[l.road].barrier && l.len > 80);
    if (cand.length) {
      const k = Math.floor(w.midClock * 3), L = cand[Math.floor(ukey(w.seed, 'midL', k) * cand.length)], tw = net.links[L.twin];
      const s = 25 + ukey(w.seed, 'midS', k) * (L.len - 50);
      const mid = { mid: 1, inL: L.id, outL: tw.id, sIn: s, sOut: tw.len - s, wIn: L.width, wOut: tw.width, med: net.roads[L.road].median, signal: false, ped: L.ped };
      addPed(w, { mid, side: ukey(w.seed, 'midside', k) < .5 ? 0 : 1, jay: 1 }, ukey(w.seed, 'midp', k));
    }
    const midRate = (net.env === 'urban' ? 70 : net.env === 'semiurban' ? 90 : 10) * mult / 3600;
    w.midClock += exp(Math.max(midRate, 1e-4), ukey(w.seed, 'midgap', Math.floor(w.midClock * 3)));
  }
}
function addPed(w, base, uu) {
  const o = { r: Math.floor(uu * 4294967295) >>> 0 };
  const c = base.mid ?? getNet(w.env).crossings[base.cx];
  const Wt = c.wIn + c.med + c.wOut;
  w.peds.push({ id: w.nextPed++, ...base, u: base.side === 0 ? 0 : Wt, speed: quantile(P('T.ped.cross'), next(o)), state: 'wait', comply: next(o) < (w.cfg.pedCompliance ?? P('T.ped.comply').value), gap: quantile(P('T.ped.gap'), next(o)) * (base.jay ? .8 : 1), t0: w.t, waitT: 0, off: (next(o) - .5) * 2.4, tone: Math.floor(next(o) * 8), x: 0, y: 0 });
}
function halfClear(w, net, occ, c, half, gap) { // can a pedestrian enter this half? half 0 = inbound carriageway, 1 = outbound
  if (half === 0) {
    const arr = occ.link[c.inL]; if (!arr) return true;
    for (let j = arr.length - 1; j >= 0; j--) {
      const o = arr[j], d = c.sIn - 2.5 - o.s; if (d < -o.L - 2.5) continue; if (d > 90) break;
      if (d < -2.5) return false; // vehicle on the crossing
      if (o.v > .6 && d / o.v < gap) return false;
      if (o.v <= .6 && d < 1.5 && o.acc > .2) return false;
    }
    return true;
  }
  const arr = occ.link[c.outL];
  if (arr) for (const o of arr) { const d = c.sOut - o.s; if (o.s - o.L > c.sOut + 2.5) break; if (d < 2.5 && o.s > c.sOut - 2.5) return false; }
  if (!c.mid) { const jarr = occ.jn[net.links[c.outL].from]; if (jarr) for (const o of jarr) if (o.jn.to === c.outL) { const rem = o.jn.len - o.jn.s + c.sOut; if (o.v > .6 ? rem / o.v < gap : rem < 4) return false; } }
  else { const arr2 = occ.link[c.outL]; if (arr2) for (let j = arr2.length - 1; j >= 0; j--) { const o = arr2[j], d = c.sOut - 2.5 - o.s; if (d < -2.5) continue; if (d > 90) break; if (o.v > .6 && d / o.v < gap) return false; } }
  return true;
}
function stepPeds(w, net, occ) {
  spawnPeds(w, net);
  const dt = w.dt;
  for (const p of w.peds) {
    const c = crossingOf(w, net, p), Wt = c.wIn + c.med + c.wOut, dir = p.side === 0 ? 1 : -1;
    const halfAt = u => u < c.wIn ? 0 : u < c.wIn + c.med ? -1 : 1;
    if (p.state === 'wait' || p.state === 'refuge') {
      p.waitT += dt;
      const target = p.state === 'wait' ? (dir > 0 ? 0 : 1) : (dir > 0 ? 1 : 0);
      let walk = true;
      if (c.signal) { const st = sigState(w, c.node, c.arm); walk = st === 'R'; }
      const impatience = p.waitT > 60 ? .6 : 1;
      const ok = halfClear(w, net, occ, c, target, p.gap * impatience) && (!c.signal || walk || !p.comply || p.waitT > 150);
      if (ok) { p.state = 'cross'; if (!walk && c.signal) log(w, 'ped', 'Pedestrian crossing against signal', { ped: p.id, quiet: 1 }); }
    } else if (p.state === 'cross') {
      const before = halfAt(p.u);
      p.u += dir * p.speed * dt;
      const after = halfAt(p.u);
      if (before === -1 && after !== -1 && c.med > 1.2 && !halfClear(w, net, occ, c, after, p.gap)) { p.u -= dir * p.speed * dt; p.state = 'refuge'; }
      if (p.u <= -0.1 || p.u >= Wt + .1) p.state = 'done';
    }
    // world position
    const lid = p.u < c.wIn ? c.inL : c.outL, s = p.u < c.wIn ? c.sIn : c.sOut, lat = p.u < c.wIn ? c.wIn - p.u : p.u - c.wIn - c.med;
    if (p.u >= c.wIn && p.u < c.wIn + c.med) { const L = net.links[c.inL]; const [x, y] = linkPos(net, c.inL, c.sIn, -(p.u - c.wIn)); p.x = x + L.ux * p.off * .3; p.y = y + L.uy * p.off * .3; }
    else { const L = net.links[lid]; const [x, y] = linkPos(net, lid, s + p.off * .5, p.state === 'wait' ? (p.side === 0 ? c.wIn + .9 : c.wOut + .9) + Math.abs(p.off) * .3 : lat); p.x = x; p.y = y; void L; }
  }
  w.peds = w.peds.filter(p => p.state !== 'done' && w.t - p.t0 < 600);
}

// ───────────────────────── occupancy ─────────────────────────
function buildOcc(w, net) {
  const link = new Array(net.links.length), jn = {}, xin = new Array(net.links.length), sirens = [];
  for (const v of w.veh) {
    if (v.aside) continue; // pulled into roadside space: not on the carriageway
    if (v.jn) { (jn[net.links[v.link].to] ??= []).push(v); }
    else (link[v.link] ??= []).push(v);
    if (v.siren) sirens.push(v);
  }
  // sorted by FRONT position; mr[j] = smallest REAR position among vehicles j.. (exact early-exit bound for scans ahead)
  for (const a of link) if (a) { a.sort((p, q) => p.s - q.s); const mr = new Float64Array(a.length); let m = Infinity; for (let i = a.length - 1; i >= 0; i--) { a[i].oi = i; m = Math.min(m, a[i].s - a[i].L); mr[i] = m; } a.mr = mr; }
  for (const p of w.peds) {
    if (p.state !== 'cross' && p.state !== 'refuge') continue;
    const c = crossingOf(w, net, p);
    if (p.u < c.wIn) (xin[c.inL] ??= []).push({ s: c.sIn, lat: c.wIn - p.u, p });
    else if (p.u >= c.wIn + c.med) (xin[c.outL] ??= []).push({ s: c.sOut, lat: p.u - c.wIn - c.med, p });
  }
  const obs = new Array(net.links.length);
  for (const o of w.obst) {
    if (!o.on) continue;
    (obs[o.link] ??= []).push({ s0: o.s0, s1: o.s1, l0: o.l0, l1: o.l1, o });
    const L = net.links[o.link];
    if (!L.divided) { const T = net.links[L.twin]; (obs[T.id] ??= []).push({ s0: T.len - o.s1, s1: T.len - o.s0, l0: -o.l1, l1: -o.l0, o }); }
  }
  // wrong-side intruders: vehicles of an undivided road whose footprint reaches into the opposing half, mirrored into the
  // opposing link's coordinates (s0..s1 = rear..front as seen there, lat from that link's centre line)
  const intr = new Array(net.links.length);
  for (const a of link) if (a) for (const o of a) { const L = net.links[o.link]; if (L.divided || o.lat - o.W / 2 >= 0) continue; const T = net.links[L.twin]; (intr[T.id] ??= []).push({ s0: T.len - o.s, s1: T.len - o.s + o.L, lat: -o.lat, W: o.W, o }); }
  return { link, jn, xin, obs, sirens, intr, nodeOf: net.nodeOf ??= net.links.map(l => l.to) };
}

// ───────────────────────── leader search ─────────────────────────
function overlapsBand(lat, W, oLat, oW, c) { return Math.abs(lat - oLat) < (W + oW) / 2 + c; }
// nearest obstruction ahead at lateral position lat; returns gap (front→obstacle), speed, kind, id
function leaderAt(w, net, occ, v, lat, look, out) {
  let gap = Infinity, vl = 0, kind = '', id = -1, lo = null;
  const L = net.links[v.link], arr = occ.link[v.link];
  if (arr) for (let j = v.oi + 1; j < arr.length; j++) {
    const o = arr[j]; if (arr.mr[j] - v.s > Math.min(look, gap)) break;
    const d = o.s - o.L - v.s; if (d >= gap || d > look) continue;
    if (overlapsBand(lat, v.W, o.lat, o.W, clr(v, o)) || o.nose !== null && d >= 0 && overlapsBand(lat, v.W, o.nose, o.W, .1)) { gap = d; vl = o.v; kind = 'veh'; id = o.id; lo = o; } // a nosing-in merger is a leader for the band it signals
  }
  if (!L.divided) { const T = net.links[L.twin], ta = occ.link[L.twin]; if (ta) for (let j = ta.length - 1; j >= 0; j--) { const o = ta[j], sf = T.len - o.s, d = sf - v.s; if (d < -o.L) continue; if (d > Math.min(look, gap)) break; if (d >= 0 && overlapsBand(lat, v.W, -o.lat, o.W, clr(v, o)) && d < gap) { gap = d; vl = -o.v; kind = 'oncoming'; id = o.id; } } }
  const ob = occ.obs[v.link]; if (ob) for (const o of ob) { const d = o.s0 - v.s; if (d < -1 - v.L || d > gap) continue; const oc = (o.l0 + o.l1) / 2, ow = o.l1 - o.l0; if (overlapsBand(lat, v.W, oc, ow, Math.min(v.c0, .12 + v.ck * v.v * 3.6))) { if (o.s1 < v.s - v.L) continue; /* static obstacles: drivers creep past with ~10 cm at walking speed */ gap = Math.max(d, 0); vl = 0; kind = o.o.kind; id = o.o.id; } }
  const xp = occ.xin[v.link]; if (xp) for (const q of xp) { const d = q.s - 1.6 - v.s; if (d < -1.2 || d > gap) continue; if (overlapsBand(lat, v.W, q.lat, .7, .3)) { gap = Math.max(d, 0); vl = 0; kind = 'ped'; id = q.p.id; } }
  if (out) { out.gap = gap; out.vl = vl; out.kind = kind; out.id = id; out.lo = kind === 'veh' ? lo : null; }
  return gap;
}
// look past the link end into the junction and the next link
function downstream(w, net, occ, v, out) {
  const L = net.links[v.link], rem = L.len - v.s;
  if (!v.mv || rem > 90) return Infinity;
  const to = v.mv.to, node = L.to;
  let gap = Infinity, vl = 0, kind = '', id = -1;
  const jl = occ.jn[node]; const plen = v.mv.plen ?? 14;
  if (jl) for (const o of jl) if (o.jn.to === to) { const d = rem + plen - (o.jn.len - o.jn.s) - o.L; if (d >= 0 && d < gap && Math.abs(o.jn.lat1 - v.mv.lat1) < (o.W + v.W) / 2 + .3) { gap = d; vl = o.v; kind = 'veh'; id = o.id; } }
  const arr = occ.link[to]; if (arr) for (let j = 0; j < arr.length; j++) { const o = arr[j]; if (rem + plen + arr.mr[j] > gap) break; const d = rem + plen + o.s - o.L; if (d < gap && Math.abs(o.lat - v.mv.lat1) < (o.W + v.W) / 2 + .35) { gap = d; vl = o.v; kind = 'veh'; id = o.id; } }
  const xp = occ.xin[to]; if (xp) for (const q of xp) { const d = rem + plen + q.s - 1.6; if (d < gap && Math.abs(q.lat - v.mv.lat1) < v.W / 2 + .8) { gap = d; vl = 0; kind = 'ped'; id = q.p.id; } }
  const ix = occ.intr[to]; if (ix) for (const q of ix) { const d = rem + plen + q.s0; if (d < gap && Math.abs(q.lat - v.mv.lat1) < (q.W + v.W) / 2 + .3) { gap = Math.max(d, 0); vl = -q.o.v; kind = 'oncoming'; id = q.o.id; } }
  const ob = occ.obs[to]; if (ob) for (const o of ob) { const d = rem + plen + o.s0; if (d < gap && overlapsBand(v.mv.lat1, v.W, (o.l0 + o.l1) / 2, o.l1 - o.l0, .3)) { gap = d; vl = 0; kind = o.o.kind; id = o.o.id; } }
  if (gap < out.gap) { out.gap = gap; out.vl = vl; out.kind = kind; out.id = id; out.lo = null; }
  return gap;
}
function idm(v, v0, gap, vl) {
  const sstar = v.s0 + Math.max(0, v.v * v.T + v.v * (v.v - vl) / (2 * Math.sqrt(v.a * v.b)));
  const free = 1 - Math.pow(v.v / Math.max(v0, .1), 4);
  const inter = gap === Infinity ? 0 : (sstar / Math.max(gap, .05)) ** 2;
  return v.a * (free - inter);
}

// ───────────────────────── movement decisions ─────────────────────────
const TURNW = { through: .7, left: .15, right: .13, uturn: .02 };
function decideMove(w, net, v) {
  const L = net.links[v.link];
  if (L.exit) { v.mv = { to: -1, t: 'exit' }; return; }
  let to;
  if (v.route) { to = v.route[v.ri + 1]; if (to === undefined) { v.mv = { to: -1, t: 'end' }; return; } }
  else {
    const wts = {};
    for (const o of L.outs) {
      const O = net.links[o], t = L.turn[o];
      let wgt = TURNW[t] ?? .1;
      if (O.kind === 'gully') wgt *= v.W < 1 ? .25 : v.W < 1.8 ? .03 : 0;
      if (O.kind === 'residential' || O.kind === 'market' || O.kind === 'unpaved') wgt *= v.W < 1.4 ? .5 : .2;
      if (O.width * 2 < v.W + .8 && !O.divided) wgt = 0;
      if (O.kind === 'service' && v.W > 2.2) wgt *= .2;
      if (t === 'uturn' && (v.W > 1.9 || v.L > 6)) wgt = 0;
      if (wgt > 0) wts[o] = wgt;
    }
    const keys = Object.keys(wts);
    if (!keys.length) { to = L.twin; } else to = +pickWeighted(wts, rnd(v));
  }
  const O = net.links[to], t = L.turn[to] ?? 'uturn';
  const lat1 = t === 'left' ? O.width - v.W / 2 - .3 - rnd(v) * Math.min(2, O.width / 3) : t === 'right' || t === 'uturn' ? Math.min(O.width - v.W / 2 - .1, v.W / 2 + .4 + rnd(v) * 1.5) : clamp(v.lat * O.width / L.width, v.W / 2 + .2, O.width - v.W / 2 - .2);
  const node = net.nodes[L.to];
  const p0 = linkPos(net, L.id, L.len, v.lat), p3 = linkPos(net, to, 0, lat1);
  v.mv = { to, t, lat1, node: node.id, plen: node.kind === 'pass' ? 0 : Math.max(2, Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * (t === 'through' ? 1 : t === 'uturn' ? 1.9 : 1.25)) };
}
function enterJunction(w, net, v, overflow, occ) {
  const L = net.links[v.link], O = net.links[v.mv.to];
  // exit position: keep the planned one unless a vehicle already in the box will reach the same exit band alongside;
  // then take the nearest free lateral position on the receiving carriageway (vehicles entering this step included)
  if (occ) {
    const node = L.to, est = Math.hypot(...[0, 1].map(k => linkPos(net, O.id, 0, v.mv.lat1)[k] - linkPos(net, L.id, L.len, v.lat)[k])) * 1.1;
    const others = (occ.jn[node] ?? []).filter(o => o !== v && o.jn && o.jn.to === O.id && Math.abs((o.jn.len - o.jn.s) - est) < Math.max(o.L, v.L) + 2);
    const ix = (occ.intr[O.id] ?? []).filter(q => q.s0 < v.L + est + 3);
    const ok = lat => others.every(o => Math.abs(o.jn.lat1 - lat) >= (o.W + v.W) / 2 + .3) && ix.every(q => Math.abs(q.lat - lat) >= (q.W + v.W) / 2 + .3);
    if (!ok(v.mv.lat1)) { let best = null; for (let c = v.W / 2 + .2; c <= O.width - v.W / 2 - .2 + 1e-9; c += .25) if (ok(c) && (best == null || Math.abs(c - v.mv.lat1) < Math.abs(best - v.mv.lat1))) best = c; if (best != null) v.mv.lat1 = best; }
  }
  const p0 = linkPos(net, L.id, L.len, v.lat), p3 = linkPos(net, O.id, 0, v.mv.lat1);
  const d = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]), k = v.mv.t === 'uturn' ? Math.max(6, d * .9) : d * .45;
  const p1 = [p0[0] + L.ux * k, p0[1] + L.uy * k], p2 = [p3[0] - O.ux * k, p3[1] - O.uy * k];
  const pts = []; let len = 0, px = p0[0], py = p0[1];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, c = 3 * (1 - t) * t * t, e = t ** 3;
    const x = a * p0[0] + b * p1[0] + c * p2[0] + e * p3[0], y = a * p0[1] + b * p1[1] + c * p2[1] + e * p3[1];
    if (i) len += Math.hypot(x - px, y - py); pts.push(x, y); px = x; py = y;
  }
  v.jn = { from: L.id, to: O.id, t: v.mv.t, s: overflow, len: Math.max(len, 1), pts, lat1: v.mv.lat1, t0: w.t };
  if (occ) (occ.jn[L.to] ??= []).push(v);
}
// do not enter a junction box whose exit has no room in the target band (keep-clear behaviour)
function exitBlocked(occ, v) {
  const arr = occ.link[v.mv.to]; if (!arr) return false;
  const lat1 = v.mv.lat1;
  for (let j = 0; j < arr.length; j++) { const o = arr[j]; if (arr.mr[j] > v.L + 2) break; if (o.s - o.L > v.L + 2) continue; if (o.v < 1 && Math.abs(o.lat - lat1) < (o.W + v.W) / 2 + .2) return true; }
  for (const q of occ.intr[v.mv.to] ?? []) if (q.s0 < v.L + 2 && Math.abs(q.lat - lat1) < (q.W + v.W) / 2 + .2) return true;
  for (const o of occ.jn[occ.nodeOf[v.link]] ?? []) if (o.jn.to === v.mv.to && o.v < .5 && Math.abs(o.jn.lat1 - v.mv.lat1) < (o.W + v.W) / 2 + .2) return true;
  return false;
}
function pedOnExit(occ, v) { const xp = occ.xin[v.mv.to]; return !!xp && xp.some(q => q.s < 10 && Math.abs(q.lat - v.mv.lat1) < v.W / 2 + 1.2); }
// an emergency vehicle may pick another exit position across the receiving carriageway if its planned one is jammed
function exitRoom(net, occ, v) {
  if (!exitBlocked(occ, v)) return true;
  const O = net.links[v.mv.to], keep = v.mv.lat1;
  for (let c = v.W / 2 + .2; c <= O.width - v.W / 2 - .2; c += .5) { v.mv.lat1 = c; if (!exitBlocked(occ, v)) return true; }
  v.mv.lat1 = keep; return false;
}
function conflict(a, b) { if (a.to === b.to) return true; if (a.t === 'left' || b.t === 'left') return false; return a.from !== b.from; }
// may the vehicle enter the junction from the end of its link now? returns '' (yes) or reason
function entryBlock(w, net, occ, v) {
  const L = net.links[v.link], node = net.nodes[L.to];
  if (node.kind === 'pass' || !v.mv || v.mv.to < 0) return '';
  const me = { from: L.id, to: v.mv.to, t: v.mv.t };
  const jl = occ.jn[node.id] ?? [];
  // civilians hold (any junction type) for a siren that is waiting to cross from another approach, after their reaction time
  if (!v.emerg && v.willYield) for (const a of occ.sirens) if (!a.jn && a.link !== L.id && net.links[a.link].to === node.id && net.links[a.link].len - a.s < 45 && Math.hypot(a.x - v.x, a.y - v.y) < v.aware + 20) { if ((v.yt2 ??= w.t + v.rt * 1.5) <= w.t) return 'yielding to ambulance'; }
  if (node.kind === 'signal' || node.kind === 'rail') {
    const st = sigState(w, node.id, L.id);
    let go = st === 'G';
    if (st === 'A') go = v.v * v.v / (2 * Math.max(v.b, 2.5)) > L.len - v.s - 1 - v.enc;
    if (st === 'R' && node.kind === 'signal') {
      const s = w.sig[node.id], i = node.approaches.indexOf(L.id);
      if (v.mv.t === 'left' && (w.cfg.freeLeft ?? true)) go = !jl.some(o => o.jn.to === me.to && o.jn.s / o.jn.len < .9);
      else if (v.redRun && w.t - s.redStart[i] < 2.5 && L.len - v.s < 15) { go = true; v.redRunPend = node.id; }
    }
    if (v.siren && !go) { // emergency vehicle may proceed against red only when conflicting flow has yielded
      const blocked = jl.some(o => o.jn.from !== L.id && o.jn.s / o.jn.len < .9);
      let moving = false;
      if (!blocked) for (const a of node.approaches) { if (a === L.id || sigState(w, node.id, a) === 'R') continue; const arr = occ.link[a]; const LA = net.links[a]; if (arr) for (let j = arr.length - 1; j >= 0; j--) { const o = arr[j]; if (LA.len - o.s > 28) break; if (o.v > 1.5 && o.ys !== 2) { moving = true; break; } } if (moving) break; }
      // explicit low-speed clearance decision: box clear, no moving cross traffic, crossing pedestrian-free, slow approach.
      // Railway gates are never crossed. The crossing is counted when the vehicle actually enters (once per traversal).
      if (!blocked && !moving && v.v < 4.5 && node.kind === 'signal' && !pedOnExit(occ, v)) { go = true; v.redOk = node.id; }
      else return node.kind === 'rail' ? 'railway gate' : blocked ? 'junction occupied' : moving ? 'cross traffic not yielding' : 'red signal';
    }
    if (!go) return node.kind === 'rail' ? 'railway gate' : 'red signal';
    // permission granted; now physical ability to enter: swept conflicts in the box, pedestrians, receiving-link space
    if (jl.some(o => o.jn.from !== L.id && conflict(me, o.jn) && o.jn.s / o.jn.len < .85)) return 'junction occupied';
    if (pedOnExit(occ, v)) return 'pedestrian on crossing';
    if (v.siren ? !exitRoom(net, occ, v) : !v.boxBlock && exitBlocked(occ, v)) return 'exit blocked'; // some civilians block the box anyway
    return '';
  }
  // unsignalised: major road (divided or wider) has priority; minor yields with gap acceptance
  if (v.siren ? !exitRoom(net, occ, v) : exitBlocked(occ, v)) return 'exit blocked';
  const rank = l => net.roads[net.links[l].road].divided ? 3 : net.links[l].width >= 3 ? 2 : 1;
  const myR = rank(L.id);
  for (const o of jl) if (o.jn.from !== L.id && conflict(me, o.jn) && o.jn.s / o.jn.len < .8) return 'junction occupied';
  if (pedOnExit(occ, v)) return 'pedestrian on crossing';
  // a siren claims priority but still needs a physically safe gap: conflicting vehicles about to enter (and not stopping
  // for it) must be clear; civilians give way by the usual major/minor rule and gap acceptance
  if (v.siren) {
    for (const a of node.approaches ?? net.links.filter(l => l.to === node.id).map(l => l.id)) { if (a === L.id) continue; const LA = net.links[a], arr = occ.link[a]; if (arr) for (let j = arr.length - 1; j >= 0; j--) { const o = arr[j], d = LA.len - o.s; if (d > 40) break; if (o.mv && !conflict(me, { from: a, to: o.mv.to, t: o.mv.t })) continue; if (o.v > .8 && d / o.v < 3 && o.con !== 'yielding to ambulance') return 'cross traffic not yielding'; } }
    return '';
  }
  for (const rid of node.roads) for (const a of net.roads[rid].links) {
    const LA = net.links[a]; if (LA.to !== node.id || a === L.id || rank(a) < myR || (rank(a) === myR && v.mv.t !== 'right')) continue;
    const arr = occ.link[a]; if (!arr) continue;
    for (let j = arr.length - 1; j >= 0; j--) { const o = arr[j], d = LA.len - o.s; if (d > 70) break; if (o.mv && !conflict(me, { from: a, to: o.mv.to, t: o.mv.t })) continue; if ((o.v > .8 && d / o.v < v.gapAcc) || (d < 6 && o.v > .2)) return 'giving way'; }
  }
  return '';
}

// ───────────────────────── main step ─────────────────────────
export function stepTraffic(w) {
  const net = getNet(w.env), dt = w.dt;
  let occ = buildOcc(w, net);
  stepSignals(w, net, occ);
  stepPeds(w, net, occ);
  occ = buildOcc(w, net);
  const tmp = { gap: 0, vl: 0, kind: '', id: -1, lo: null };
  for (const v of w.veh) {
    v.px = v.x; v.py = v.y; v.ph = v.h; v.latPrev = v.lat;
    if (v.parked) { v.acc = 0; continue; }
    if (v.aside) { v.acc = 0; v.v = 0; if (w.t >= v.aside) rejoin(w, net, occ, v); continue; }
    const L = net.links[v.link];
    let v0 = v.v0 * speedFactor(w, L);
    if (v.ys === 2) v0 *= .45;
    if (v.asideGo) v0 = Math.min(v0, 1.5); else if (v.rejoin) v0 = Math.min(v0, 3);
    if (v.slowZone) v0 = Math.min(v0, v.slowZone);
    if (v.jn) {
      tmp.gap = Infinity; tmp.kind = '';
      const rem = v.jn.len - v.jn.s;
      const jl = occ.jn[L.to] ?? [];
      for (const o of jl) if (o !== v && o.jn.to === v.jn.to) { const ro = o.jn.len - o.jn.s, d = rem - ro - o.L; if ((d >= 0 || ro < rem) && Math.max(d, 0) < tmp.gap && Math.abs(o.jn.lat1 - v.jn.lat1) < (o.W + v.W) / 2 + .25) { tmp.gap = Math.max(d, 0); tmp.vl = o.v; tmp.kind = 'veh'; tmp.id = o.id; } }
      const arr = occ.link[v.jn.to]; if (arr) for (let j = 0; j < arr.length; j++) { const o = arr[j]; if (rem + arr.mr[j] > tmp.gap) break; const d = rem + o.s - o.L; if (d < tmp.gap && Math.abs(o.lat - v.jn.lat1) < (o.W + v.W) / 2 + .3) { tmp.gap = d; tmp.vl = o.v; tmp.kind = 'veh'; tmp.id = o.id; } }
      const ix = occ.intr[v.jn.to]; if (ix) for (const q of ix) { const d = rem + q.s0; if (d < tmp.gap && Math.abs(q.lat - v.jn.lat1) < (q.W + v.W) / 2 + .25) { tmp.gap = Math.max(d, 0); tmp.vl = -q.o.v; tmp.kind = 'oncoming'; tmp.id = q.o.id; } }
      const xp = occ.xin[v.jn.to]; if (xp) for (const q of xp) { const d = rem + q.s - 1.6; if (d < tmp.gap && d > -1 && Math.abs(q.lat - v.jn.lat1) < v.W / 2 + .8) { tmp.gap = Math.max(0, d); tmp.vl = 0; tmp.kind = 'ped'; tmp.id = q.p.id; } }
      v.acc = idm(v, Math.min(v0, v.jn.t === 'through' ? v0 : 7, v.jn.slow ?? Infinity), tmp.gap, tmp.vl);
      v.lead = tmp.id; v.leadKind = tmp.kind; v.con = tmp.kind === 'ped' ? 'pedestrian in path' : tmp.kind ? 'following' : 'turning';
      continue;
    }
    // movement decision ahead of the junction
    if (!v.mv && (L.len - v.s < 140 || L.len < 140)) decideMove(w, net, v);
    // siren awareness (civilians)
    // re-evaluated every tick while an encounter is open, even when no siren is active any more
    if (!v.emerg && (occ.sirens.length || v.ys)) yieldLogic(w, net, occ, v);
    // lateral decision: every vehicle, queued ones included, periodically re-inspects reachable space. An inherited queue
    // label ('signal') only lowers the score of pointless weaving; it never suppresses the search (see latSafe).
    if (v.asideGo || v.rejoin) { if (v.asideGo && w.t - v.asideGo.t0 > 15 && v.lat < v.asideGo.goal - .3) { v.asideGo = null; v.tLat = v.lat; } }
    else if (w.t >= v.latT) { const queued = v.v < .3 && v.leadKind === 'veh' && !v.siren && v.ys !== 1 && v.ys !== 2; if (v.leadKind || L.len - v.s < 120 || v.ys || v.siren || v.dest || !L.divided) lateral(w, net, occ, v); v.latT = w.t + (v.ys === 2 || v.filt > .6 ? .6 : queued ? 2 : 1.5) + rnd(v) * .5; }
    // longitudinal: leader at current lateral position + downstream
    const look = Math.max(50, v.v * 5);
    tmp.gap = Infinity; tmp.kind = ''; tmp.id = -1; tmp.vl = 0;
    leaderAt(w, net, occ, v, v.lat, look, tmp);
    downstream(w, net, occ, v, tmp);
    if (v.siren) { const sc = sideClear(net, occ, v); if (sc < 1) v0 = Math.min(v0, 2.5 + 6 * Math.max(0, sc - .2)); } // squeeze past slowly
    let acc = idm(v, v0, tmp.gap, tmp.vl), con = tmp.kind === 'veh' ? 'following' : tmp.kind === 'oncoming' ? 'oncoming vehicle' : tmp.kind === 'ped' ? 'pedestrian in path' : tmp.kind ? 'obstruction: ' + tmp.kind : 'free flow';
    v.lead = tmp.id; v.leadKind = tmp.kind;
    // why is the queue ahead stopped? propagated back one vehicle per step: 'signal' queues need no lane search
    // derived from the CURRENT observation of the leader: a parked / long-stopped leader is a static obstruction whatever
    // label it carries; otherwise the label propagates back one vehicle per step
    { const lo = tmp.lo; v.qWhy = tmp.kind === 'veh' ? (lo && lo.v < 1 ? (lo.parked || lo.aside || lo.stopUntil > w.t + 3 ? 'static' : lo.leadKind === 'signal' ? 'signal' : lo.leadKind === 'hold' ? 'hold' : lo.qWhy || 'veh') : '') : tmp.kind; }
    // stop line / junction entry
    const toEnd = L.len - v.s;
    if (v.mv && v.mv.to >= 0 && toEnd < 120) {
      const why = entryBlock(w, net, occ, v);
      if (why) {
        const stopAt = why === 'red signal' && yieldCreep(w, v, L.to) ? toEnd - .5 : (net.nodes[L.to].kind === 'signal' || net.nodes[L.to].kind === 'rail') ? toEnd - 6 + v.enc : toEnd - .3;
        const a2 = idm(v, v0, Math.max(stopAt, 0), 0);
        if (stopAt > -.5 && a2 < acc) { acc = a2; con = why; v.leadKind = why === 'red signal' || why === 'railway gate' ? 'signal' : 'hold'; v.lead = -1; } // 'hold' (exit blocked / giving way / yielding): followers may still steer round
      } else v.yt2 = undefined;
    }
    // destination stop (ambulances, buses)
    if (v.dest && v.dest.link === v.link && v.dest.s >= v.s - 1) { const a3 = idm(v, v0, Math.max(0, v.dest.s - v.s), 0); if (a3 < acc) { acc = a3; con = 'arriving'; } }
    if (v.cls.endsWith('bus') && !v.emerg && L.busStops.length) busStop(w, v, L, (a, c) => { if (a < acc) { acc = a; con = c; } });
    if (v.stopUntil > w.t) { acc = Math.min(acc, -v.b); con = v.stopWhy ?? 'stopped'; }
    v.acc = clamp(acc, -9, v.a * 1.3);
    v.con = con;
  }
  // integrate
  for (const v of w.veh) {
    if (v.parked || v.aside) continue;
    const nv = v.v + v.acc * dt;
    let ds = nv < 0 ? -v.v * v.v / (2 * v.acc) : (v.v + nv) / 2 * dt;
    if (!Number.isFinite(ds) || ds < 0) ds = 0;
    const startGreen = v.v < .05 && v.acc > 0 && v.startT === undefined;
    if (startGreen) v.startT = w.t + (v.leadKind === '' || v.leadKind === 'signal' || v.leadKind === 'hold' ? v.start : v.rt * .35);
    if (v.startT !== undefined && w.t < v.startT && v.v < .05) { ds = 0; v.v = 0; continue; }
    v.startT = v.v > .5 ? undefined : v.startT;
    v.brake = v.acc < -1.5 ? 1 : 0;
    v.v = Math.max(0, nv);
    if (v.v < .5) v.wait += dt;
    if (v.jn) { v.jn.s += ds; }
    else {
      v.s += ds;
      const dl = v.tLat - v.lat; const lv = v.latV * Math.min(1, v.v / (v.filt > .6 ? 1.2 : 3) + (v.filt > .6 ? .45 : .12));
      if (Math.abs(dl) > .01) { const step = clamp(dl, -lv * dt, lv * dt); if (sideFree(w, net, occ, v, v.lat + step)) v.lat += step; else if (!v.asideGo && !v.rejoin) v.tLat = v.lat; v.blink = Math.abs(dl) > .6 ? Math.sign(dl) : 0; } else v.blink = 0;
      if (v.asideGo && v.lat >= v.asideGo.goal - .02) { v.aside = v.asideGo.until; v.asideLat = v.asideGo.lat0; v.asideGo = null; v.v = 0; v.blink = 0; }
      else if (v.rejoin && v.lat <= v.tLat + .02) { v.rejoin = 0; v.idleT = 0; }
    }
  }
  // non-overlap guard (recovery events are counted, never silent)
  for (const v of w.veh) {
    if (v.jn || v.parked || v.aside) continue;
    const arr = occ.link[v.link]; if (!arr) continue;
    for (let j = v.oi + 1; j < arr.length; j++) { if (arr.mr[j] - v.s >= 0) break; const o = arr[j]; if (o.jn || o.link !== v.link) continue; const d = o.s - o.L - v.s; if (d < 0 && overlapsBand(v.lat, v.W, o.lat, o.W, 0)) { guardEvent(w, net, v, o, -d); v.s = o.s - o.L - .02; v.v = Math.min(v.v, o.v); break; } }
  }
  // transitions
  for (const v of w.veh) {
    if (v.parked) continue;
    if (v.aside) { placeXY(w, v); continue; }
    if (v.jn) {
      if (v.jn.s >= v.jn.len) { const over = v.jn.s - v.jn.len; v.link = v.jn.to; v.enterT = w.t; v.s = over; v.lat = v.jn.lat1; v.tLat = v.lat; v.jn = null; v.mv = null; if (v.route) v.ri++; v.ranRed = 0; v.stopDone = []; }
    } else {
      const L = net.links[v.link];
      if (v.s >= L.len) {
        if (!v.mv) decideMove(w, net, v);
        if (v.mv.to < 0) { v.gone = 1; continue; }
        const node = net.nodes[L.to];
        if (node.kind === 'pass') { const O = net.links[v.mv.to]; v.s -= L.len; v.link = O.id; v.enterT = w.t; v.lat = clamp(v.lat, -O.width + v.W / 2, O.width - v.W / 2); v.tLat = v.lat; v.mv = null; if (v.route) v.ri++; }
        else {
          const sig = w.sig[node.id]; if (sig?.served) { const i = node.approaches?.indexOf(L.id); if (i >= 0) sig.served[i]++; }
          enterJunction(w, net, v, v.s - L.len, occ);
          if (v.redOk === node.id) { v.redCross++; w.stats.sirenRedCross = (w.stats.sirenRedCross ?? 0) + 1; v.jn.slow = 4.5; v.redOk = null; log(w, 'info', `${CLS[v.cls].label} #${v.id} crossed against red at low speed after conflicting flow had stopped`, { veh: v.id, quiet: 1 }); }
          if (v.redRunPend === node.id) { v.redRunPend = null; if (!v.ranRed) { v.ranRed = 1; w.stats.redRun++; log(w, 'violation', `${CLS[v.cls].label} #${v.id} entered on red`, { veh: v.id, quiet: 1 }); } }
        }
      }
    }
    placeXY(w, v);
  }
  // gridlock: idle time is tracked; persistent wait-for cycles are detected and reported (vehicles stay in the network)
  for (const v of w.veh) {
    if (v.parked || v.emerg || v.aside) continue;
    if (v.v > .3 || v.con === 'red signal' || v.con === 'railway gate' || v.stopUntil > w.t) { v.idleT = 0; v.dl = 0; continue; }
    v.idleT += dt;
    if (w.cfg.teleport && v.idleT > w.cfg.teleport) { v.gone = 1; v.teleported = 1; w.stats.removed.teleport++; if (w.stats.recoveryEvents.length < 500) w.stats.recoveryEvents.push({ t: w.t, text: `DIAGNOSTIC teleport: ${CLS[v.cls].label} #${v.id} removed after ${w.cfg.teleport} s idle (${v.con})` }); }
  }
  if (w.tick % 25 === 0) detectDeadlock(w, net);
  w.veh = w.veh.filter(v => { if (v.gone && !v.emerg && !v.teleported) { w.stats.exited++; w.stats.tripTime += w.t - v.born; w.stats.tripWait += v.wait; } return !v.gone || v.keep; });
  spawn(w, net, occ);
}
// Every guard correction is counted and (up to a cap) logged with the data needed to reproduce and attribute it.
function guardEvent(w, net, v, o, depth) {
  const st = w.stats; st.guard++; st.guardM += depth; st.guardMax = Math.max(st.guardMax ?? 0, depth);
  const L = net.links[v.link], cause = guardCause(w, v, o);
  (st.guardBy ??= {})[cause] = (st.guardBy[cause] ?? 0) + 1;
  const g = (st.guardLog ??= []); if (g.length < 400) g.push({ t: +w.t.toFixed(1), a: v.id, b: o.id, aCls: v.cls, bCls: o.cls, link: L.id, road: L.kind, depth: +depth.toFixed(3), aV: +v.v.toFixed(2), bV: +o.v.toFixed(2), aLat: +v.lat.toFixed(2), bLat: +o.lat.toFixed(2), aTLat: +v.tLat.toFixed(2), aCon: v.con, aAge: +(w.t - (v.enterT ?? -1e9)).toFixed(1), bAge: +(w.t - (o.enterT ?? -1e9)).toFixed(1), cause });
}
function guardCause(w, v, o) {
  if (w.t - (o.enterT ?? -1e9) < 1 || w.t - (v.enterT ?? -1e9) < 1) return 'link entry';
  if (v.born > w.t - 1 || o.born > w.t - 1) return 'spawn';
  if (Math.abs(v.lat - (v.latPrev ?? v.lat)) > 1e-4 || Math.abs(o.lat - (o.latPrev ?? o.lat)) > 1e-4) return 'lateral move';
  if (v.lead !== o.id) return 'undetected leader';
  return 'longitudinal overshoot';
}
function busStop(w, v, L, take) {
  for (const sp of L.busStops) {
    if (v.stopDone.includes(sp)) continue;
    const d = sp - v.s;
    if (d < -2) { v.stopDone.push(sp); continue; }
    if (d < 70) { v.tLat = L.width - v.W / 2 - .2; take(idm(v, v.v0, Math.max(0, d), 0), 'bus stop'); }
    if (d < 1.5 && v.v < .3) { v.stopDone.push(sp); v.stopUntil = w.t + 15 + rnd(v) * 30; v.stopWhy = 'boarding at bus stop'; }
    return;
  }
}
// o shares v's current band but not its length (bumper-to-bumper ahead or behind): a purely lateral move cannot make the
// footprints overlap, and the longitudinal gap to it is already governed by car-following. Such a vehicle is no reason to
// refuse a sideways move (otherwise a packed column of two-wheelers at the kerb never leaves it).
function inLine(v, o) { return Math.abs(o.lat - v.lat) < (o.W + v.W) / 2 && (o.s - o.L >= v.s + .05 || v.s - v.L >= o.s + .05); }
function sideFree(w, net, occ, v, nl) {
  const arr = occ.link[v.link]; if (!arr) return true;
  const L = net.links[v.link], edge = v.asideGo || v.rejoin ? L.width + v.W / 2 + .25 : L.width - v.W / 2 + .05;
  if (nl < (L.divided ? v.W / 2 + .05 : -net.links[L.twin].width + v.W / 2) || nl > edge) return false;
  if (!L.divided && nl - v.W / 2 < 0) { // own footprint in the opposing half: the opposing carriageway's vehicles, mirrored
    const T = net.links[L.twin], ta = occ.link[L.twin];
    if (ta) for (const o of ta) { const f = T.len - o.s; if (f > v.s + .5 || f + o.L < v.s - v.L - .5 || o.jn) continue; const after = Math.abs(nl + o.lat), need = (v.W + o.W) / 2 + .15; if (after < need && after < Math.abs(v.lat + o.lat)) return false; }
  }
  const ix = occ.intr[v.link]; if (ix) for (const q of ix) { if (q.s0 > v.s + .5 || q.s1 < v.s - v.L - .5) continue; const after = Math.abs(nl - q.lat), need = (v.W + q.W) / 2 + .15; if (after < need && after < Math.abs(v.lat - q.lat)) return false; }
  return !around(arr, v, v.s - v.L - .5, v.s + .5, o => {
    if (o.s - o.L > v.s + .5 || o.s < v.s - v.L - .5) return false;
    if (nl - v.W / 2 >= 0 && inLine(v, o)) return false; // within the own half only: no easier exits into oncoming traffic
    const before = Math.abs(v.lat - o.lat), after = Math.abs(nl - o.lat), need = (v.W + o.W) / 2 + .15;
    return after < need && after < before;
  });
}
// Visit the vehicles of a link array (sorted by FRONT position) whose front lies in [sBack, sFwd + longest length],
// walking outwards from v's own index; stops early and returns true when fn returns true.
function around(arr, v, sBack, sFwd, fn) {
  const i0 = arr[v.oi] === v ? v.oi : arr.indexOf(v), ML = maxLen();
  if (i0 < 0) { for (const o of arr) if (o.s >= sBack && o.s - ML <= sFwd && !o.jn && fn(o)) return true; return false; }
  for (let j = i0 - 1; j >= 0; j--) { const o = arr[j]; if (o.s < sBack) break; if (!o.jn && fn(o)) return true; }
  for (let j = i0 + 1; j < arr.length; j++) { const o = arr[j]; if ((arr.mr ? arr.mr[j] : o.s - ML) > sFwd) break; if (!o.jn && fn(o)) return true; }
  return false;
}
function lateral(w, net, occ, v) {
  const L = net.links[v.link];
  if (v.stopUntil > w.t) return;
  const toEnd = L.len - v.s;
  const twinW = L.divided ? 0 : net.links[L.twin].width;
  const narrow = !L.divided && L.width * 2 < v.W + 1.2;
  const lo = L.divided ? v.W / 2 + .15 : -twinW + v.W / 2 + .1, hi = L.width - v.W / 2 - .1;
  if (hi < lo) { v.tLat = (lo + hi) / 2; return; }
  // blocked behind a slow/stopped obstruction: look across the whole carriageway for a way round (merging past a crash, parked car)
  // a siren vehicle scans the whole carriageway for the corridor civilians are opening; others look near their position
  const reach0 = v.siren ? hi - lo : Math.max(.6, v.latV * 1.6) * (v.v < 4 && v.qWhy && v.qWhy !== 'signal' && v.qWhy !== 'veh' && v.qWhy !== 'ped' ? 3 : 1);
  // impatience / yielding: a stuck or yielding driver scans further across its OWN half (the opposing half keeps reach0)
  const reach = v.siren ? reach0 : Math.max(v.ys === 2 ? 3 : 0, reach0 * (v.idleT > 15 ? 4 : v.idleT > 5 ? 2 : 1));
  const tmp = { gap: 0, vl: 0, kind: '', id: -1 };
  const look = Math.max(40, v.v * 4.5);
  let best = v.lat, bestScore = -Infinity, curScore = -Infinity, tgtScore = -Infinity, rejWhy = '', rejAt = null;
  const amb = v.ys === 2 ? w.veh.find(a => a.id === v.yAmb) : null;
  const ambLat = amb ? (amb.link === v.link && !amb.jn ? amb.lat : amb.jn ? amb.jn.lat1 : amb.mv?.lat1 ?? amb.lat) : 0;
  const staticBlock = v.v < 3 && (v.qWhy && !['veh', 'oncoming', 'ped', 'signal', 'hold'].includes(v.qWhy));
  // legal upstream space ends at the stop line while the own approach is red / the gate is closed
  const nd = net.nodes[L.to], stopCap = (nd.kind === 'signal' || nd.kind === 'rail') && toEnd < 150 && v.mv && !v.emerg && sigState(w, nd.id, L.id) === 'R' ? Math.max(0, yieldCreep(w, v, nd.id) ? toEnd - .5 : toEnd - 6 + v.enc) : Infinity;
  const queued = v.v < .3;
  const noOpp = !L.divided && !v.emerg && (toEnd < 30 + v.v * 4 || stopCap < Infinity || toEnd < 150 && (v.qWhy === 'signal' || v.qWhy === 'hold')); // a queue held by the junction ahead: the opposing half leads only to its mouth
  // a siren vehicle holds its (offside) line while the vehicle ahead is reacting / moving left, instead of undertaking it;
  // undertaking on the left stays possible as a last resort once it is close (< 15 m)
  let holdLine = false; if (v.siren) { leaderAt(w, net, occ, v, v.lat, look, tmp); holdLine = !!tmp.lo && (tmp.lo.ys === 1 || tmp.lo.ys === 2) && tmp.gap > 15; }
  const cands = [v.lat]; if (Math.abs(v.tLat - v.lat) > .05 && v.tLat >= lo && v.tLat <= hi) cands.push(v.tLat);
  for (let c = Math.max(lo, v.lat - reach); c <= Math.min(hi, v.lat + reach) + 1e-6; c += v.W > 1.2 ? .7 : .5) if (Math.abs(c - v.lat) >= .2 && (c - v.W / 2 >= 0 || Math.abs(c - v.lat) <= reach0 + 1e-6)) cands.push(c);
  for (const cc of cands) {
    leaderAt(w, net, occ, v, cc, look, tmp); if (tmp.gap > stopCap) { tmp.gap = stopCap; tmp.vl = 0; }
    const g = Math.min(tmp.gap, look) / look, gs = tmp.gap === Infinity ? 1 : Math.min(1, (tmp.gap + (tmp.vl > 0 ? tmp.vl * 3 : 0)) / look);
    // behind a static obstruction the alternative to moving is waiting indefinitely, so lateral distance costs less
    // a standing vehicle's lateral move costs time rather than risk (the move itself is checked by latSafe)
    let sc = g * (.4 + 1.8 * v.filt) + gs * .4 - Math.abs(cc - v.lat) * (.45 / (1 + v.filt)) * (staticBlock ? .35 : queued ? .5 : 1);
    if (v.comp > 0 && L.lanes > 1) { const lw = L.laneW, dev = Math.abs(((cc % lw) + lw) % lw - lw / 2) / lw; sc -= v.comp * dev * 1.2; }
    // crossing the centre line: strongly discouraged, except to pass a static obstruction (parked vehicle, stall, crash) —
    // oncoming traffic still shows up as a short gap at that position, so drivers only pull out when the other half is clear
    // the opposing half is not legal upstream space at a junction mouth (exiting traffic enters there) or behind a red
    // signal / closed gate: nobody moves (further) into it there, and a vehicle already in it is pushed back to its own half
    if (cc - v.W / 2 < 0 && noOpp) { if (cc !== v.lat && cc <= v.lat + .05) continue; sc -= 3 * (v.W / 2 - cc + .5); }
    if (cc - v.W / 2 < 0 && !narrow) { if (staticBlock && !v.emerg && tmp.kind === 'oncoming' && tmp.gap < 80) continue; sc -= (v.emerg ? .35 : v.filt > .6 ? 1.2 : 3) * (staticBlock ? .1 : 1) * (v.W / 2 - cc + .5); }
    if (narrow) sc -= Math.abs(cc) * .3;
    if (v.v0 < 10 && !v.emerg) sc += .3 * cc / L.width;
    if (v.qWhy === 'signal' && !v.emerg) sc -= .1 * Math.abs(cc - v.lat); // a signal queue discharges anyway: only clearly better space is worth a move
    if (v.mv && toEnd < 110) { if (v.mv.t === 'right' || v.mv.t === 'uturn') sc -= .9 * cc / L.width; else if (v.mv.t === 'left') sc -= .9 * (1 - cc / L.width); }
    if (v.dest && v.dest.link === v.link && v.dest.s - v.s < 60 && !v.emerg) sc += 1.2 * cc / L.width;
    // yielding: Indian practice is to move LEFT (towards the kerb / roadway edge, larger lat here) and out of the siren's band
    if (amb) sc += 2.2 * Math.min(Math.abs(cc - ambLat), 3) / 3 + .5 * cc / L.width;
    if (v.emerg && v.siren) sc += g * 1.2 - .5 * cc / L.width - (holdLine && cc > v.lat + .2 ? 1.5 : 0); // passes on the RIGHT (median / centre side) while civilians keep left
    if (cc === v.lat) { curScore = sc; if (sc > bestScore) { bestScore = sc; best = cc; } continue; }
    if (cc === v.tLat) sc += LAT_HYST; // commitment to a manoeuvre already under way
    if (sc <= bestScore) continue;
    const why = latSafe(w, net, occ, v, cc); // full swept path, gaps, closing speeds, claims; only for a candidate that would win
    if (why) { if (sc > curScore + LAT_HYST) { rejWhy = why; rejAt = cc; } continue; }
    if (cc === v.tLat) tgtScore = sc;
    bestScore = sc; best = cc;
  }
  // hysteresis: a new lateral position must beat staying put by a margin (prevents oscillation)
  if (best !== v.lat && bestScore < curScore + LAT_HYST && best !== v.tLat) best = v.lat;
  void tgtScore;
  // nose-in: stuck behind a static obstruction and refused only by traffic beside / behind in the better band, the driver
  // signals and edges its intention into that band; drivers approaching in it then stop behind it (leaderAt), the gap opens
  v.nose = best === v.lat && staticBlock && !v.emerg && v.idleT > 5 && rejAt != null && /alongside|rear vehicle closing|claimed/.test(rejWhy) ? rejAt : null;
  v.tLat = best;
  v.latInfo = { t: w.t, from: +v.lat.toFixed(2), target: +best.toFixed(2), accepted: best !== v.lat, rejected: rejAt != null ? { at: +rejAt.toFixed(2), why: rejWhy } : null };
  if (amb && Math.abs(best - ambLat) < (v.W + amb.W) / 2) v.con = 'cannot yield (boxed in)';
}
const LAT_HYST = .12;
// Is the lateral manoeuvre from v.lat to cc safe and reachable now? Returns '' or the reason it is rejected.
// Checks every vehicle that the swept band would newly overlap (the current leader / follower in the own band are not
// affected by moving away from them), with front and rear clearances that include relative speed and the closing
// distance during the time the lateral move takes; targets other vehicles are already moving into (claims, resolved by
// who committed first); static obstacles, pedestrians and oncoming traffic when the sweep enters the opposing half.
function latSafe(w, net, occ, v, cc) {
  const L = net.links[v.link], arr = occ.link[v.link] ?? [];
  const lo = Math.min(v.lat, cc), hi = Math.max(v.lat, cc);
  const lv = Math.max(.05, v.latV * Math.min(1, v.v / (v.filt > .6 ? 1.2 : 3) + (v.filt > .6 ? .45 : .12)));
  const tMove = (hi - lo) / lv, c = (v.W < 1 ? .16 : .2) + .01 * v.v * 3.6; // never below sideFree's .15 m, or an accepted move stalls at its first step
  // only the region the footprint newly enters matters (vehicles beside the old footprint are being moved away from)
  const up = cc > v.lat, nLo = up ? v.lat + v.W / 2 : cc - v.W / 2 - c, nHi = up ? cc + v.W / 2 + c : v.lat - v.W / 2;
  const sL = v.s - v.L - 12 - 6 * tMove, sF = v.s + 6 + v.v * tMove;
  let why = '';
  around(arr, v, sL, sF, o => {
    const oLo = Math.min(o.lat, o.tLat) - o.W / 2, oHi = Math.max(o.lat, o.tLat) + o.W / 2;
    if (oHi <= nLo || oLo >= nHi) return false; // outside the newly swept region (its claimed target included)
    if (cc - v.W / 2 >= 0 && inLine(v, o) && Math.abs(o.tLat - o.lat) < .05) return false; // already ahead / behind in the own band, not moving across
    const front = o.s - o.L - v.s, rear = v.s - v.L - o.s;
    if (front < .5 && rear < .5) why = Math.abs(o.tLat - o.lat) > .05 ? `space claimed by #${o.id}` : `vehicle alongside (#${o.id})`;
    else if (front >= 0) { const need = v.s0 * .5 + Math.max(0, v.v * .5 + (v.v * v.v - o.v * o.v) / 8) + Math.max(0, v.v - o.v) * tMove; if (front < need) why = `front gap too short (#${o.id})`; }
    else {
      // nose-in merge: the follower sees the merger as soon as its footprint enters the follower's band, so the closing
      // that matters is up to that moment (not the whole, slow, standstill sideways creep), plus a comfortable stop (2.5 m/s²)
      const tIn = Math.max(0, up ? oLo - (v.lat + v.W / 2) : (v.lat - v.W / 2) - oHi) / lv;
      const need = o.s0 * .5 + Math.max(0, o.v * .6 + (o.v * o.v - v.v * v.v) / 5) + Math.max(0, o.v - v.v) * Math.min(tMove, tIn + 1);
      if (rear < need) why = `rear vehicle closing (#${o.id})`;
    }
    return !!why;
  });
  if (why) return why;
  // static obstructions: alongside blocks; ahead needs the same front gap as a stopped vehicle; behind is irrelevant
  const ob = occ.obs[v.link]; if (ob) for (const o of ob) {
    if (o.l1 <= nLo || o.l0 >= nHi || o.s1 <= v.s - v.L || o.s0 > sF) continue;
    if (o.s0 < v.s) return `obstruction alongside (${o.o.kind})`;
    if (o.s0 - v.s < v.s0 * .5 + v.v * .5 + v.v * v.v / 8 + v.v * tMove) return `obstruction ahead (${o.o.kind})`;
  }
  const xp = occ.xin[v.link]; if (xp) for (const q of xp) if (q.s > v.s - v.L - 1 && q.s < v.s + 4 + v.v * tMove && q.lat > nLo - .5 && q.lat < nHi + .5) return 'pedestrian';
  const ix = occ.intr[v.link]; if (ix) for (const q of ix) if (q.s1 > v.s - v.L - 1 && q.s0 < sF + q.o.v * tMove && q.lat + q.W / 2 > nLo && q.lat - q.W / 2 < nHi) return `wrong-side vehicle (#${q.o.id})`;
  if (!L.divided && nLo < 0) {
    const T = net.links[L.twin], ta = occ.link[L.twin]; if (ta) for (const o of ta) { const d = T.len - o.s - v.s; if (d < -o.L - v.L) continue; if (-o.lat + o.W / 2 > nLo && d / (o.v + v.v + .1) < tMove + 6) return `oncoming traffic (#${o.id})`; }
  }
  return '';
}
// smallest lateral clearance to a vehicle the (emergency) vehicle is about to pass alongside
function sideClear(net, occ, v) {
  const arr = occ.link[v.link]; if (!arr || v.jn) return Infinity; let m = Infinity;
  for (let j = v.oi + 1; j < arr.length; j++) { const o = arr[j]; if (arr.mr[j] > v.s + 10) break; if (o.s - o.L > v.s + 10 || o.s < v.s - v.L) continue; const g = Math.abs(o.lat - v.lat) - (o.W + v.W) / 2; if (g >= 0 && g < m) m = g; }
  return m;
}
// Public response to a siren. Identical rules in both worlds (intervention H only changes signal timing).
// Behavioural reference: the Indian left-edge rule (move to the left / kerb side and slow down). An encounter is opened
// when the siren is perceived along the ambulance's projected path (same link, its junction movement, or its next link);
// outcomes are counted once per encounter: detected, late, attempted (willing after reaction), declined (unwilling),
// spaceCreated (only after the civilian physically cleared the siren's band by its own move), blocked (willing but no
// feasible manoeuvre for 3 s), passed (the siren passed it), released (encounter closed, any reason), superseded.
export const ENC_KEYS = ['detected', 'late', 'attempted', 'declined', 'notBlocking', 'spaceCreated', 'blocked', 'cameraHesitant', 'passed', 'released', 'superseded'];
function sirenPathDist(net, a, v) {
  if (a.jn) return a.jn.to === v.link ? (a.jn.len - a.jn.s) + v.s - v.L : null;
  if (a.link === v.link) return a.s - a.L < v.s ? Math.max(0, v.s - v.L - a.s) : null;
  const nx = a.mv ? a.mv.to : a.route?.[a.ri + 1];
  if (nx === v.link) return net.links[a.link].len - a.s + (a.mv?.plen ?? 14) + v.s - v.L;
  return null;
}
// A driver yielding to a siren while held at a red signal may edge past the stop line onto the crossing apron (up to the
// junction edge, never into the box) to open space behind it — unless it fears a red-light-camera fine (v.rlvd) and no
// EmergX yield beacon (intervention O) is lit at that junction. Pedestrians on the apron still stop it (leader search).
function yieldCreep(w, v, nodeId) {
  if (v.ys !== 2 || v.emerg) return false;
  const s = w.sig[nodeId]; if (!s || s.mode === 'rail') return false;
  if (v.rlvd && !(s.beacon >= w.t - 1)) { if (v.yEnc && !v.yEnc.cam && v.leadKind === 'signal') { v.yEnc.cam = 1; const E = encStats(w); E.cameraHesitant = (E.cameraHesitant ?? 0) + 1; } return false; } // counted once, front row only
  return true;
}
const encStats = w => w.stats.enc ??= Object.fromEntries(ENC_KEYS.map(k => [k, 0]));
function closeEnc(w, v, why) {
  const E = encStats(w), e = v.yEnc;
  if (e) { e.t1 = w.t; e.why = why; v.yLast = e; }
  E.released++; v.ys = 4; v.yt = w.t + 2; v.yEnc = null; v.latT = w.t; // resume via a normal (safety-checked) lateral decision
}
function yieldLogic(w, net, occ, v) {
  const E = encStats(w);
  let best = null, bd = Infinity;
  for (const a of occ.sirens) { const d = sirenPathDist(net, a, v); if (d != null && d < bd) { bd = d; best = a; } }
  if (v.ys === 4) { if (w.t < v.yt) return; v.ys = 0; }
  if (v.ys) {
    const a = w.veh.find(x => x.id === v.yAmb), e = v.yEnc;
    if (a && !a.jn && a.link === v.link && a.s - a.L > v.s) { if (!e.passed) { e.passed = 1; E.passed++; } return closeEnc(w, v, 'ambulance passed'); }
    if (!a || !a.siren || a.gone) return closeEnc(w, v, 'siren off');
    const d = sirenPathDist(net, a, v);
    if (d == null) return closeEnc(w, v, 'ambulance turned away');
    if (best && best !== a && bd < d - 5) { E.superseded++; closeEnc(w, v, `ambulance #${best.id} takes precedence`); v.ys = 0; }
    else if (w.t - e.t0 > 90) return closeEnc(w, v, 'time-out');
    else {
      if (v.ys === 1 && w.t >= v.yt) { if (v.willYield) { v.ys = 2; E.attempted++; e.tAttempt = w.t; v.latT = w.t; } else { v.ys = 3; E.declined++; } }
      if (v.ys === 2) {
        const aLat = a.link === v.link && !a.jn ? a.lat : a.jn ? a.jn.lat1 : a.mv?.lat1 ?? a.lat;
        const clear = !overlapsBand(v.lat, v.W, aLat, a.W, .3);
        if (e.blocking && !e.space && clear && Math.abs(v.lat - e.lat0) >= .3) { e.space = 1; e.tSpace = w.t; E.spaceCreated++; w.stats.yields++; }
        if (e.blocking && !e.space && !clear && Math.abs(v.tLat - v.lat) < .05) { e.boxedT += w.dt; if (e.boxedT >= 3 && !e.blocked) { e.blocked = 1; E.blocked++; } }
      }
      return;
    }
  }
  if (best && bd < v.aware) {
    const aLat = best.link === v.link && !best.jn ? best.lat : best.jn ? best.jn.lat1 : best.mv?.lat1 ?? best.lat;
    v.ys = 1; v.yAmb = best.id; v.yt = w.t + quantile(P('T.yield.rt')[v.late ? 'late' : 'normal'], rnd(v));
    v.yEnc = { amb: best.id, t0: w.t, late: v.late ? 1 : 0, lat0: v.lat, blocking: overlapsBand(v.lat, v.W, aLat, best.W, .3) ? 1 : 0, space: 0, blocked: 0, passed: 0, boxedT: 0 };
    E.detected++; if (v.late) E.late++; if (!v.yEnc.blocking) E.notBlocking++;
    if (v.ys === 1 && !v.willYield) w.stats.noYield++;
  }
}

// ───────────────────────── pull-aside & deadlock ─────────────────────────
// A civilian on an undivided / narrow road may pull into roadside space (driveway, shop front, shoulder) to let an
// emergency vehicle pass or to break a head-on standoff. ASSUMED behaviour (observed informally in Indian lanes; no
// measured rate). The vehicle stays in the simulation, waits, and rejoins when its lane position is free.
// A unit leaving its station starts in the station driveway (off the carriageway) and pulls out through the normal,
// safety-checked rejoin decision, instead of being created on top of whatever occupies the road there.
export function startInDriveway(w, net, v) {
  const L = net.links[v.link]; v.asideLat = v.lat; v.lat = v.tLat = L.width + v.W / 2 + .15; v.aside = w.t; v.v = 0; placeXY(w, v); v.px = v.x; v.py = v.y;
}
export function pullAside(w, net, v, why, minWait = 25) {
  if (v.jn || v.aside || v.asideGo || v.rejoin || v.emerg || v.parked) return false;
  const L = net.links[v.link];
  if (L.divided && L.kind !== 'service') return false; // no frontage on divided arterial carriageways in this model
  const s0 = v.s - v.L - 1, s1 = v.s + 1;
  // the roadside slot must be free over the vehicle's length: no stall / parked vehicle / crash at the kerb, no vehicle
  // already pulled aside there, no pedestrian crossing; and the sweep to the kerb must not cross another vehicle
  if (w.obst.some(o => o.on && o.link === v.link && o.s0 < s1 && o.s1 > s0 && o.l1 > L.width - .6)) return false;
  for (const o of w.veh) {
    if (o === v || o.link !== v.link || o.jn) continue;
    if (o.s > s0 && o.s - o.L < s1) { if (o.aside || o.asideGo || o.rejoin || o.parked) return false; if (o.lat > v.lat && o.lat - o.W / 2 < L.width) return false; }
  }
  if ((net.crossings ?? []).some(c => c.inL === v.link && c.sIn > s0 - 2 && c.sIn < s1 + 2)) return false;
  v.asideGo = { t0: w.t, until: w.t + minWait, why, lat0: v.lat, goal: L.width + v.W / 2 + .15 }; v.tLat = v.asideGo.goal;
  w.stats.removed.aside++;
  if (w.stats.recoveryEvents.length < 500) w.stats.recoveryEvents.push({ t: w.t, text: `${CLS[v.cls].label} #${v.id} pulling aside (${why})` });
  return true;
}
function rejoin(w, net, occ, v) {
  const L = net.links[v.link], lat = Math.min(v.asideLat ?? L.width - v.W / 2 - .2, L.width - v.W / 2 - .15);
  const arr = occ.link[v.link] ?? [];
  // same checks as any lateral entry: the target band must be clear over the length, and a vehicle approaching from behind
  // must be far enough given its speed; no siren approaching
  const busy = arr.some(o => o.s > v.s - v.L - 8 - o.v * 3 && o.s - o.L < v.s + 6 && Math.abs(o.lat - lat) < (o.W + v.W) / 2 + .3) || occ.sirens.some(a => a.link === v.link && a.s < v.s + 5 && a.s > v.s - 80)
    || w.veh.some(o => o !== v && o.link === v.link && o.rejoin && Math.abs(o.s - v.s) < o.L + v.L + 2);
  if (busy) { v.aside = w.t + 2; return; }
  v.aside = 0; v.rejoin = 1; v.tLat = lat; v.idleT = 0;
}
function detectDeadlock(w, net) {
  const byId = new Map(); for (const v of w.veh) byId.set(v.id, v);
  for (const v of w.veh) {
    if (v.emerg || v.aside || v.dl || v.idleT < DEADLOCK_IDLE) continue;
    const seen = new Set([v.id]); let c = v, cyc = null;
    for (let k = 0; k < 60; k++) { if (c.leadKind !== 'veh' && c.leadKind !== 'oncoming') break; const n = byId.get(c.lead); if (!n || n.v > .3 || n.dl) break; /* queued behind a cycle already reported */ if (seen.has(n.id)) { cyc = n; break; } seen.add(n.id); c = n; }
    if (!cyc) continue;
    const members = []; let x = cyc; for (let k = 0; k < 60; k++) { members.push(x); x.dl = 1; x = byId.get(x.lead); if (!x || x === cyc) break; }
    w.stats.deadlocks++;
    // physical resolution only: a member with roadside space pulls aside; otherwise the deadlock persists and is reported
    const freed = members.find(m => !m.emerg && pullAside(w, net, m, 'deadlock resolution', 20));
    if (w.stats.recoveryEvents.length < 500) w.stats.recoveryEvents.push({ t: w.t, text: `Wait-for cycle of ${members.length} vehicles detected${freed ? ` — #${freed.id} pulled aside` : ' — UNRESOLVED (persists)'}` });
    if (!freed) w.stats.deadlockUnresolved++;
    const L0 = net.links[members[0].link], dl = (w.stats.dlList ??= []); if (dl.length < 200) dl.push({ t: w.t, ids: members.map(m => m.id), freed: freed?.id ?? null, x: members[0].x, y: members[0].y, road: L0.name ?? 'link ' + L0.id, kind: members.some(m => m.leadKind === 'oncoming') ? 'head-on standoff' : 'queue loop' });
  }
}

// ───────────────────────── trips (origin → destination) ─────────────────────────
// Civilians follow a route to a destination instead of turning at random at every junction (a random walk overloads the
// inner grid with circulating vehicles). shortcut: no O-D survey exists for these representative networks — destinations
// are boundary exits weighted by road class (no immediate U-turn back out), plus LOCAL_SHARE of trips ending inside the
// area (colony / market / service streets). Upgrade with an O-D matrix from the Jaipur CMP household survey.
const LOCAL_SHARE = .08; // ASSUMED share of trips ending inside the area
const KIND_V = { arterial6: 12, arterial4: 11, undivided2: 9, service: 7, residential: 5, gully: 3, market: 3.5, highway: 18, sh2: 12, village: 6, unpaved: 4, mountain: 6 };
const AVOID = { residential: .4, gully: .25, market: .35 };
const THRU_BAN = new Set(['residential', 'gully', 'market']); // through trips do not cut through colony / market lanes
function tripCost(net) { return net._tc ??= { speed: l => (KIND_V[net.links[l].kind] ?? 8) * (AVOID[net.links[l].kind] ?? 1), node: n => net.nodes[n].kind === 'signal' ? 25 : net.nodes[n].kind === 'rail' ? 40 : 3 }; }
function assignTrip(w, net, v, key) {
  const exits = net._exits ??= net.links.filter(l => l.exit).map(l => l.id);
  const locals = net._locals ??= net.links.filter(l => ['residential', 'market', 'service'].includes(l.kind) && l.len > 60).map(l => l.id);
  const local = v.W < 2.2 && locals.length && ukey(w.seed, 'dstk', key) < LOCAL_SHARE;
  let to;
  if (local) to = locals[Math.floor(ukey(w.seed, 'dst', key) * locals.length)];
  else { const wts = {}; for (const e of exits) if (e !== net.links[v.link].twin) wts[e] = BASEFLOW[net.links[e].kind] ?? 50; if (!Object.keys(wts).length) return; to = +pickWeighted(wts, ukey(w.seed, 'dst', key)); }
  if (to === v.link) return;
  const wide = v.W > 1.4 ? 1 : 0, ck = (v.link * 4096 + to) * 2 + wide, cache = (net._rc ??= new Map());
  let r = cache.get(ck);
  if (r === undefined) { const R = route(net, v.link, 0, to, net.links[to].len - 1, tripCost(net), { forbid: l => l !== to && l !== net.links[to].twin && THRU_BAN.has(net.links[l].kind) && !THRU_BAN.has(net.links[v.link].kind) || wide && net.links[l].kind === 'gully' }); r = R ? R.links : null; cache.set(ck, r); }
  if (r) { v.route = r; v.ri = 0; }
}

// ───────────────────────── demand ─────────────────────────
function compFor(w, L) {
  const env = w.env;
  if (env === 'highway') return L.kind === 'highway' ? P('T.comp.highway') : P('T.comp.semiurban');
  if (env === 'rural' || env === 'hill') return P('T.comp.village');
  if (env === 'semiurban') return P('T.comp.semiurban');
  return w.cfg.composition === 'ajmer' ? P('T.comp.ajmer') : P('T.comp.urban');
}
export function demandMult(w) { return (P('T.demand.levels')[w.cfg.traffic ?? 'peak'] ?? .85) * (w.cfg.demandScale ?? 1); }
function spawn(w, net, occ) {
  const m = demandMult(w);
  w.spawnClock ??= {};
  for (const L of net.links) {
    if (!L.entry) continue;
    const rate = (BASEFLOW[L.kind] ?? 100) * m / 3600; if (rate <= 0) continue;
    const key = L.id;
    if (w.spawnClock[key] === undefined) w.spawnClock[key] = w.t + exp(rate, ukey(w.seed, 'sp0', key));
    let guard = 0;
    while (w.spawnClock[key] <= w.t && guard++ < 4) {
      const n = Math.round(w.spawnClock[key] * 10);
      const cls = pickWeighted(compFor(w, L), ukey(w.seed, 'cls', key, n));
      const [len, wid] = P('T.dims')[cls];
      if (wid > L.width - .2) { w.spawnClock[key] += exp(rate, ukey(w.seed, 'spg', key, n)); continue; }
      const lat = wid / 2 + .2 + ukey(w.seed, 'lat', key, n) * (L.width - wid - .4);
      const arr = occ.link[L.id] ??= [];
      const blocked = arr.some(o => o.s - o.L < len + 3 && Math.abs(o.lat - lat) < (o.W + wid) / 2 + .3);
      if (blocked) { w.stats.entryWait++; break; }
      const nv = makeVehicle(w, cls, L.id, len, lat, {}, 'sp' + key + ':' + n);
      // enter no faster than allows a comfortable stop behind the nearest vehicle in the entry band
      let g = Infinity, gv = 0; for (const o of arr) { const d = o.s - o.L - len; if (d < g && Math.abs(o.lat - lat) < (o.W + wid) / 2 + .3) { g = d; gv = o.v; } }
      if (g < Infinity) nv.v = Math.min(nv.v, gv + Math.sqrt(2 * 2.5 * Math.max(0, g - nv.s0)));
      arr.push(nv);
      assignTrip(w, net, nv, 'sp' + key + ':' + n);
      w.spawnClock[key] += exp(rate, ukey(w.seed, 'spg', key, n));
    }
  }
}
export function seedTraffic(w) {
  const net = getNet(w.env), m = demandMult(w);
  for (const L of net.links) {
    const dens = (SEED_DENS[L.kind] ?? .005) * m * (L.width / 3.5) ** .5;
    let s = 8 + ukey(w.seed, 'seed0', L.id) * 10, k = 0;
    while (s < L.len - 12) {
      const cls = pickWeighted(compFor(w, L), ukey(w.seed, 'seedc', L.id, k));
      const [len, wid] = P('T.dims')[cls];
      if (wid < L.width * (L.divided ? 1 : 2) - .4) {
        const lo = L.divided ? wid / 2 + .2 : (L.width * 2 < wid + 1.2 ? -L.width + wid / 2 + .1 : wid / 2 + .15), hi = L.width - wid / 2 - .2;
        const lat = lo + ukey(w.seed, 'seedl', L.id, k) * Math.max(0, hi - lo);
        const v = makeVehicle(w, cls, L.id, s + len, lat, {}, 'sd' + L.id + ':' + k);
        v.v = v.v0 * speedFactor(w, L) * .5; assignTrip(w, net, v, 'sd' + L.id + ':' + k);
      }
      s += len + 2 + exp(Math.max(dens, 1e-4) * Math.max(1, L.width / 3.5), ukey(w.seed, 'seedg', L.id, k++)) * (L.width > 6 ? .45 : 1);
    }
  }
}
export function addObstacle(w, o) { const id = 'O' + (w.obst.length + 1); const ob = { id, on: true, ...o }; w.obst.push(ob); return ob; }
export function log(w, kind, text, extra = {}) { if (kind === 'ms' && !extra.quiet) w.msN = (w.msN || 0) + 1; w.log.push({ t: w.t, kind, text, ...extra }); if (w.log.length > 4000) w.log.splice(0, 1000); }
