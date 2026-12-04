// Emergency operations engine: missions, call centre, dispatch, ambulances in live traffic, scene access,
// hospitals, referrals and EmergX interventions. Runs on the same clock as traffic (called every step).
import { P } from './params.mjs';
import { quantile, u, clamp, exp } from './rng.mjs';
import { getNet, route, linkPos, walkPath, polyLen, alongPoly } from './network.mjs';
import { makeVehicle, speedFactor, log, addObstacle, CLS, pullAside, startInDriveway } from './traffic.mjs';

export const MILESTONES = [
  ['occur', 'Emergency occurrence'], ['detect', 'Detection'], ['recog', 'Recognition'], ['request', 'Request for assistance'], ['callinit', 'Call initiation'],
  ['connect', 'Call connection'], ['queue', 'Call queue'], ['info', 'Information collection'], ['locconf', 'Location confirmation'], ['classify', 'Classification'],
  ['triage', 'Triage'], ['search', 'Resource search'], ['assign', 'Ambulance assignment'], ['ack', 'Acknowledgement'], ['prep', 'Vehicle preparation'],
  ['depart', 'Departure'], ['travel', 'Travel to incident area'], ['locsearch', 'Location search'], ['accesspt', 'Access point identification'], ['arrive', 'Vehicle arrival'],
  ['crewout', 'Crew leaves vehicle'], ['contact', 'Physical patient contact'], ['assess', 'Patient assessment'], ['stabilize', 'Stabilization'], ['rescue', 'Rescue coordination'],
  ['extractprep', 'Extraction preparation'], ['extract', 'Extraction'], ['tovehicle', 'Movement to vehicle'], ['load', 'Loading'], ['hospsel', 'Hospital selection'],
  ['notify', 'Hospital notification'], ['hack', 'Hospital acknowledgement'], ['departh', 'Departure toward hospital'], ['arriveh', 'Hospital arrival'], ['unload', 'Unloading'],
  ['hostart', 'Handover begins'], ['hoend', 'Handover completed'], ['htriage', 'Hospital triage'], ['dx', 'Diagnostics'], ['treat', 'Appropriate treatment begins'],
  ['referral', 'Additional referral'], ['clean', 'Cleaning and restocking'], ['doc', 'Documentation'], ['return', 'Return or repositioning'], ['avail', 'Ambulance available again'],
];
export const MS_LABEL = Object.fromEntries(MILESTONES);
export const DELAY_CATS = {
  'Call queue': { nec: 0, iv: 'B' }, 'Information collection': { nec: 0, iv: 'A' }, 'Resource unavailable': { nec: 0, iv: 'N' }, 'Vehicle preparation': { nec: 0, iv: 'M' },
  'Traffic congestion': { nec: 0, iv: 'E' }, 'Red signal': { nec: 0, iv: 'H' }, 'Queue spillback': { nec: 0, iv: 'E' }, 'Delayed yielding': { nec: 0, iv: 'H' }, 'Road obstruction': { nec: 0, iv: 'E' },
  'Pedestrian conflict': { nec: 0, iv: '' }, 'Junction conflict': { nec: 0, iv: 'H' }, 'Incorrect location': { nec: 0, iv: 'A' }, 'Route mismatch': { nec: 0, iv: 'A' }, 'Access limitation': { nec: 0, iv: 'F' },
  'Crew walking': { nec: 0, iv: 'F' }, 'Necessary clinical assessment': { nec: 1, iv: '' }, 'Necessary stabilization': { nec: 1, iv: '' }, 'Rescue': { nec: 1, iv: 'A' }, 'Extraction': { nec: 1, iv: 'G' },
  'Hospital selection': { nec: 0, iv: 'I' }, 'Communication': { nec: 0, iv: 'J' }, 'Hospital queue': { nec: 0, iv: 'I' }, 'Handover': { nec: 0, iv: 'J' }, 'Referral': { nec: 0, iv: 'K' },
  'Free-flow travel': { nec: 1, iv: '' }, 'Network-level travel': { nec: 1, iv: '' },
};
export const INTERVENTIONS = {
  A: 'Structured emergency reporting', B: 'Duplicate detection & verification', C: 'Ambulance capability matching', D: 'Location-aware resource dispatch', E: 'Predictive traffic routing',
  F: 'Last-mile accessibility intelligence', G: 'Advance entrance & extraction information', H: 'Authorised safe signal priority', I: 'Hospital capability & readiness matching',
  J: 'Advance hospital notification', K: 'Referral coordination', L: 'Structured digital passport', M: 'Readiness intelligence', N: 'Demand prediction & fleet positioning',
  O: 'Emergency yield beacon at signals',
};
export const PATHWAYS = {
  trauma: { label: 'Road trauma', need: 'trauma', als: 1 }, cardiac: { label: 'Suspected heart attack (STEMI)', need: 'pci', als: 1 }, arrest: { label: 'Cardiac arrest', need: 'ed', als: 1 },
  stroke: { label: 'Suspected stroke', need: 'stroke', als: 0 }, resp: { label: 'Respiratory distress / asthma', need: 'ed', als: 1 }, seizure: { label: 'Seizure', need: 'ed', als: 0 },
  unconscious: { label: 'Unconscious patient', need: 'ct', als: 1 }, diabetic: { label: 'Diabetic emergency', need: 'ed', als: 0 }, abdominal: { label: 'Acute abdomen', need: 'surgery', als: 0 },
  poison: { label: 'Poisoning', need: 'icu', als: 1 }, snake: { label: 'Snake bite', need: 'asv', als: 0 }, allergy: { label: 'Severe allergic reaction', need: 'ed', als: 1 }, heat: { label: 'Heatstroke', need: 'icu', als: 0 },
  maternal: { label: 'Obstetric emergency', need: 'obs', als: 0 }, neonatal: { label: 'Neonatal emergency', need: 'nicu', als: 1 }, transfer: { label: 'Inter-facility transfer', need: 'pci', als: 1 },
};
const UNIT_CLS = { ALS: 'ambulance', BLS: 'ambBLS', bike: 'bikeResponder', feeder: 'feederVeh', fire: 'fire', police: 'police' };
export const unitClass = type => UNIT_CLS[type];

const D = (w, m, key, dist) => quantile(dist, u(w.seed, 'm', m.id, key));
const X = (w, m, key, dist) => quantile(dist, u(w.seed, 'x', m.id, key)); // intervention effect draws
const on = (w, k) => !!w.iv[k];

// ───────────────────────── setup ─────────────────────────
export function initOps(w, scn) {
  const net = getNet(w.env);
  w.ops = { missions: [], units: [], hosp: {}, callQ: [], opBusy: 0, operators: scn.operators ?? P('E.operators').value, opTime: 0, maxCallQ: 0, fleetQ: [], maxFleetQ: 0, decisions: [], incidents: [], nextM: 1, closures: [] };
  let k = 0;
  for (const st of net.stations) for (const type of (scn.units?.[st.id] ?? st.units)) {
    if (scn.fleet && !scn.fleet.includes(type) && type !== 'fire' && type !== 'police') continue;
    w.ops.units.push({ id: `${st.id}-${type}-${++k}`, type, station: st.id, home: { ...st.place }, state: 'available', since: 0, busy: 0, mission: null, veh: null, broken: scn.breakdown && k === 1 });
  }
  for (const h of net.hospitals) {
    const rate = (P('E.ed.external')[h.kind] ?? 1) * (scn.edLoad ?? 1) / 3600;
    const ext = []; let t = -1800;
    for (let i = 0; i < 400 && t < 10800; i++) { t += exp(rate, u(w.seed, 'ext', h.id, i)); ext.push([t, quantile(P('E.handover'), u(w.seed, 'exth', h.id, i))]); }
    w.ops.hosp[h.id] = { id: h.id, bays: scn.bays?.[h.id] ?? h.bays, busy: [], queue: [], ext, extI: 0, served: 0, busyT: 0, held: 0, maxQ: 0, incoming: [], notified: [] };
  }
}

export function addMission(w, spec) {
  const id = spec.id ?? 'M' + w.ops.nextM++;
  const m = {
    id, primary: !!spec.primary, path: spec.path ?? 'trauma', sev: spec.sev ?? 'critical', pos: spec.pos, access: spec.access ?? { kind: 'road' }, tOcc: spec.tOcc ?? 0,
    rescue: !!spec.rescue, patients: spec.patients ?? 1, wrongSide: !!spec.wrongSide, dupCalls: spec.dupCalls, crash: spec.crash, start: spec.start, transfer: spec.transfer,
    phase: 'pre', ms: {}, del: [], drive: {}, driveSeg: null, unit: null, veh: null, hosp: null, crew: null, decisions: [], notes: [], done: false, firstResponder: null, rescueUnit: null,
  };
  w.ops.missions.push(m);
  return m;
}

// ───────────────────────── helpers ─────────────────────────
function begin(w, m, key, t = w.t, info = {}) { const r = (m.ms[key] ??= { t0: t, t1: null }); r.t0 = Math.min(r.t0, t); Object.assign(r, info); return r; }
function finish(w, m, key, t = w.t, info = {}) { const r = (m.ms[key] ??= { t0: t, t1: null }); r.t1 = t; Object.assign(r, info); if (m.primary && !info.quiet) log(w, 'ms', `${MS_LABEL[key]}`, { mission: m.id, ms: key }); return r; }
function instant(w, m, key, info = {}) { begin(w, m, key, w.t, info); finish(w, m, key, w.t, info); }
function delay(w, m, cat, t0, t1, why, extra = {}) { if (t1 - t0 < .5) return; m.del.push({ cat, t0, t1, dur: t1 - t0, why, ...extra }); }
function decide(w, m, text, iv) { const d = { t: w.t, text, iv, mission: m.id }; m.decisions.push(d); if (m.primary) log(w, 'decision', text, { mission: m.id, iv }); }
function hospById(net, id) { return net.hospitals.find(h => h.id === id); }
function xyOf(net, p) { return linkPos(net, p.link, p.s, net.links[p.link].width); }

// drivers (and navigation) avoid cutting through colony/market streets unless the address is there (ASSUMED ×0.4 effective speed)
const THRU_AVOID = { residential: .4, gully: .4, market: .35 };
export function costFns(w, net, live) {
  // narrow two-way links (parked vehicles, oncoming conflicts) are slower than their free speed suggests (ASSUMED ×0.55)
  const ff = l => { const L = net.links[l]; return Math.max(.8, 13.5 * speedFactor(w, L) * .8 * (!L.divided && L.width < 3.5 ? .55 : 1) * (THRU_AVOID[L.kind] ?? 1)); };
  if (!live) return { speed: ff, node: n => net.nodes[n].kind === 'signal' ? 30 : net.nodes[n].kind === 'rail' ? 90 : net.nodes[n].kind === 'minor' ? 5 : 0 };
  const sum = new Float64Array(net.links.length), cnt = new Uint16Array(net.links.length);
  for (const v of w.veh) if (!v.jn && !v.emerg) { sum[v.link] += v.v; cnt[v.link]++; }
  const closed = new Set(w.ops.closures);
  return {
    speed: l => closed.has(l) ? .01 : cnt[l] >= 3 ? Math.max(1, Math.min(ff(l) * 1.15, sum[l] / cnt[l] * 1.1)) : ff(l),
    node: (n, from) => {
      const N = net.nodes[n];
      if (N.kind === 'rail') { const s = w.sig[n]; return s?.ph === 'closed' ? s.closedUntil - w.t + 20 : 20; }
      if (N.kind !== 'signal') return N.kind === 'minor' ? 5 : 0;
      const s = w.sig[n], i = N.approaches.indexOf(from), q = s?.qlen[i] ?? 0;
      return (on(w, 'H') ? 8 : 26) + q * 1.1;
    },
  };
}

// ───────────────────────── dispatch ─────────────────────────
// where a unit is now: its home, or (while repositioning) its vehicle's live position
function unitPos(w, x) { if (x.state === 'repositioning') { const v = vehOf(w, x.veh); if (v) return v.jn ? { link: v.jn.to, s: 0 } : { link: v.link, s: v.s }; } return x.home; }
function chooseUnit(w, net, m, types) {
  const free = w.ops.units.filter(x => (x.state === 'available' || x.state === 'repositioning') && !x.broken && types.includes(x.type));
  if (!free.length) return null;
  const target = m.pos, txy = xyOf(net, target);
  const needALS = PATHWAYS[m.path].als;
  let pool = free;
  if (on(w, 'D')) {
    const cost = costFns(w, net, true);
    for (const x of free) { const p = unitPos(w, x); const r = route(net, p.link, p.s, target.link, target.s, cost); x._eta = r ? r.cost : 1e9; }
    if (on(w, 'C') && needALS) { const als = free.filter(x => x.type === 'ALS'), best = Math.min(...free.map(x => x._eta)); const a = als.sort((p, q) => p._eta - q._eta)[0]; if (a && a._eta - best < 480) { decide(w, m, `Capability matching: ALS unit ${a.id} chosen (ETA penalty ${Math.round(a._eta - best)} s)`, 'C'); return a; } }
    pool.sort((p, q) => p._eta - q._eta);
    return pool[0];
  }
  for (const x of free) { const p = xyOf(net, unitPos(w, x)); x._d = Math.hypot(p[0] - txy[0], p[1] - txy[1]); }
  if (on(w, 'C') && needALS) { const als = free.filter(x => x.type === 'ALS').sort((p, q) => p._d - q._d)[0]; if (als) { decide(w, m, `Capability matching: ALS unit ${als.id} chosen`, 'C'); return als; } }
  pool.sort((p, q) => p._d - q._d);
  return pool[0];
}
function planRoute(w, net, veh, to, live) {
  const r = route(net, veh.link, veh.s, to.link, to.s, costFns(w, net, live), { forbid: l => (veh.W > 1.9 && net.links[l].kind === 'gully' && on(w, 'F')) });
  return r;
}
function launch(w, net, m, unit, target, opts = {}) {
  const cls = UNIT_CLS[unit.type];
  const live = on(w, 'E') || (w.cfg.baselineLiveNav && !opts.noLive);
  let veh = unit.state === 'repositioning' || unit.state === 'assigned' && unit.repos ? vehOf(w, unit.veh) : null;
  if (veh) { // dispatched while repositioning: the same vehicle turns on its siren where it is
    veh.siren = 1; veh.mission = m.id; veh.mv = veh.jn ? veh.mv : null;
    const from = veh.jn ? { link: veh.jn.to, s: 0 } : { link: veh.link, s: veh.s };
    const r = route(net, from.link, from.s, target.link, target.s, costFns(w, net, live), { forbid: l => (veh.W > 1.9 && net.links[l].kind === 'gully' && on(w, 'F')) });
    veh.route = r ? (veh.jn ? [veh.link, ...r.links] : r.links) : [veh.link]; veh.ri = 0; veh.dest = r ? { link: target.link, s: target.s } : null;
    if (unit.repos) { unit.repos.t1 = w.t; unit.repos.interrupted = true; unit.repos = null; }
    decide(w, m, `${unit.id} dispatched while repositioning (from its current position)`, 'N');
    veh.target = target; veh.rerouteT = w.t + 45; veh.plannedCost = r?.cost; unit.veh = veh.id;
    return veh;
  }
  const L = net.links[unit.home.link];
  const lat = L.width - P('T.dims')[cls][1] / 2 - .3;
  veh = makeVehicle(w, cls, unit.home.link, unit.home.s, lat, { v: 0, siren: 1, mission: m.id, keep: 1, unit: unit.id }, 'unit:' + unit.id + ':' + m.id);
  startInDriveway(w, net, veh);
  veh.route = [veh.link]; veh.ri = 0;
  const r = planRoute(w, net, veh, target, live);
  if (r) { veh.route = r.links; veh.dest = { link: target.link, s: target.s }; }
  veh.target = target; veh.rerouteT = w.t + 45; veh.plannedCost = r?.cost;
  unit.veh = veh.id;
  return veh;
}
function vehOf(w, id) { return w.veh.find(v => v.id === id); }
function arrived(w, veh) { if (!veh?.dest || veh.link !== veh.dest.link || veh.jn) return false; const d = veh.dest.s - veh.s; return d > -4 && veh.v < .6 && (d < 4 || (d < 15 && veh.leadKind === 'crash')); } // scene may lie inside the crash footprint

// attribute every second of ambulance driving to exactly one cause (no double counting)
function attribute(w, net, m, veh, label) {
  const L = net.links[veh.link], vfree = Math.max(1, veh.v0 * speedFactor(w, L) * (veh.jn && veh.jn.t !== 'through' ? .5 : 1));
  const lost = w.dt * clamp(1 - veh.v / vfree, 0, 1), used = w.dt - lost;
  let cause;
  const c = veh.con || '';
  if (c === 'red signal' || c === 'railway gate') cause = 'Red signal';
  else if (c === 'cross traffic not yielding' || c === 'junction occupied' || c === 'giving way') cause = 'Junction conflict';
  else if (c === 'pedestrian in path') cause = 'Pedestrian conflict';
  else if (c.startsWith('obstruction') || c === 'oncoming vehicle' || c === 'bus stop') cause = 'Road obstruction';
  else if (c === 'following' && veh.lead >= 0) {
    const ld = vehOf(w, veh.lead);
    const node = net.nodes[L.to];
    const approachRed = (node.kind === 'signal' || node.kind === 'rail') && w.sig[node.id] && (L.len - veh.s) < 220 && !['G'].includes(sigStateLite(w, node, L.id));
    if (ld && (ld.ys === 1 || ld.ys === 3 || (ld.willYield === false && ld.ys !== 2 && !ld.emerg && ld.v > 1))) cause = 'Delayed yielding';
    else if (approachRed) cause = 'Red signal';
    else if (ld && ld.v < 1 && (L.len - veh.s) < 220 && (node.kind === 'signal')) cause = 'Queue spillback';
    else cause = 'Traffic congestion';
  } else if (veh.v < vfree * .9 && w.t - veh.lastCauseT < 15) cause = veh.lastCause || 'Traffic congestion';
  else cause = 'Traffic congestion';
  if (lost > w.dt * .05 && cause !== 'Traffic congestion') { veh.lastCause = cause; veh.lastCauseT = w.t; }
  m.drive[cause] = (m.drive[cause] ?? 0) + lost;
  m.drive['Free-flow travel'] = (m.drive['Free-flow travel'] ?? 0) + used;
  m.drive._leg = label;
  // segment log for clickable explanations
  const seg = m.driveSeg;
  if (lost > w.dt * .3) {
    if (seg && seg.cat === cause && w.t - seg.t1 < 3) { seg.t1 = w.t; seg.lost += lost; }
    else { if (seg && seg.lost > 3) m.del.push({ ...seg, dur: seg.lost, why: segWhy(seg) }); m.driveSeg = { cat: cause, t0: w.t, t1: w.t, lost, x: veh.x, y: veh.y, leg: label, link: net.links[veh.link].name, entity: veh.lead >= 0 ? `${CLS[vehOf(w, veh.lead)?.cls]?.label ?? 'vehicle'} #${veh.lead}` : veh.con }; }
  }
  // emergency yield beacon (EmergX O): connected signal heads within 150 m of the siren flash a yield cue and log a camera-fine
  // waiver for that approach, so front-row drivers no longer hesitate to edge past the stop line (traffic.mjs, redHesitant)
  if (on(w, 'O') && veh.siren && !veh.jn) {
    let dist = L.len - veh.s, lid = L.id, k = veh.ri;
    for (let hop = 0; hop < 3 && dist < 150; hop++) {
      const node = net.nodes[net.links[lid].to];
      if (node.kind === 'signal') { const s = w.sig[node.id]; if (s.beacon !== w.t) { if (!(s.beacon > w.t - 5)) log(w, 'signal', `Yield beacon on at ${node.name}`, { node: node.id, emergx: true, quiet: 1 }); s.beacon = w.t; } break; }
      k++; lid = veh.route?.[k]; if (lid === undefined) break; dist += net.links[lid].len;
    }
  }
  // signal priority requests (EmergX H)
  // Downstream-first flush: if the link beyond that signal is a standing queue at the NEXT signal on the route (≥ 4 vehicles
  // below 1 m/s within 160 m of its stop line), request green there too, so that queue discharges before the ambulance
  // reaches it instead of the ambulance being released onto a full link (green with nowhere to go). Same safeguards
  // (minimum green, pedestrian clearance, 35 s hold cap) apply at both signals.
  if (on(w, 'H') && !veh.jn) {
    let dist = L.len - veh.s, lid = L.id, k = veh.ri, first = null;
    for (let hop = 0; hop < 6 && dist < (first ? first.d + 600 : 260); hop++) {
      const node = net.nodes[net.links[lid].to];
      if (node.kind === 'signal') {
        const i = node.approaches.indexOf(lid), s = w.sig[node.id];
        if (i < 0) break;
        if (!first) { s.req = { i, veh: veh.id }; first = { d: dist }; }
        else { if (s.qlen[i] >= 4) { if (!s.req) { if (!(s.flushT > w.t - 30)) log(w, 'signal', `Downstream flush requested at ${node.name} (queue of ${s.qlen[i]} on the ambulance's onward link)`, { node: node.id, emergx: true, quiet: 1 }); s.flushT = w.t; s.req = { i, veh: veh.id, flush: 1 }; } } break; }
      }
      k++; lid = veh.route?.[k]; if (lid === undefined) break; dist += net.links[lid].len;
    }
  }
}
function sigStateLite(w, node, lid) { const s = w.sig[node.id]; if (!s) return 'G'; if (s.mode === 'rail') return s.ph === 'closed' ? 'R' : 'G'; return node.approaches.indexOf(lid) === s.gi && s.ph === 'G' ? 'G' : 'R'; }
function segWhy(seg) {
  const t = { 'Red signal': 'Ambulance held at a red signal or in the red-phase queue', 'Junction conflict': 'Cross traffic had not yielded; ambulance waited to cross safely', 'Delayed yielding': 'Vehicle ahead had not yet recognised the siren or was unwilling to yield', 'Queue spillback': 'Stationary queue on a green approach (downstream blockage)', 'Road obstruction': 'Parked vehicle, bus stop, crash debris or oncoming vehicle blocked the path', 'Pedestrian conflict': 'Pedestrian on carriageway', 'Traffic congestion': 'Slow mixed traffic with no room to pass' };
  return `${t[seg.cat] ?? seg.cat} on ${seg.link}${seg.entity ? ' — ' + seg.entity : ''}`;
}
function closeDrive(w, m) { if (m.driveSeg && m.driveSeg.lost > 3) m.del.push({ ...m.driveSeg, dur: m.driveSeg.lost, why: segWhy(m.driveSeg) }); m.driveSeg = null; }

// ───────────────────────── hospital choice ─────────────────────────
function hospitalCaps(h, need) { return (h.caps[need] ?? 0) > 0 || need === 'ed' && h.caps.ed; }
function estTravel(w, net, from, h) {
  if (h.offmap) { const L = net.links[h.offmap.exit]; const r = route(net, from.link, from.s, L.id, L.len - 1, costFns(w, net, false)); return (r?.cost ?? 600) + h.offmap.km * 1000 / quantile(P('E.offmap.speed')[h.offmap.speed], .5); }
  const r = route(net, from.link, from.s, h.place.link, h.place.s, costFns(w, net, false)); return r?.cost ?? 1e9;
}
function pickHospital(w, net, m, from, exclude = []) {
  const need = PATHWAYS[m.path].need;
  const all = net.hospitals.filter(h => h.caps.ed && !exclude.includes(h.id));
  if (!all.length) return null;
  for (const h of all) h._eta = estTravel(w, net, from, h);
  const nearest = [...all].sort((a, b) => a._eta - b._eta)[0];
  const capable = all.filter(h => hospitalCaps(h, need)).sort((a, b) => a._eta - b._eta);
  if (on(w, 'I')) {
    const scored = capable.map(h => ({ h, sc: h._eta + (w.ops.hosp[h.id].queue.length + Math.max(0, w.ops.hosp[h.id].busy.length - w.ops.hosp[h.id].bays + 1)) * 420 })).sort((a, b) => a.sc - b.sc);
    const pick = scored[0]?.h ?? nearest;
    decide(w, m, `Capability & readiness matching → ${pick.name}`, 'I');
    return pick;
  }
  if (capable[0] && capable[0] !== nearest && u(w.seed, 'm', m.id, 'protocol') < P('E.base.capable').value) return capable[0];
  return nearest;
}

// ───────────────────────── main step ─────────────────────────
// ───────────────────────── fleet repositioning (pre-event policy N) ─────────────────────────
export function startReposition(w, unit, target, why) {
  const net = getNet(w.env), cls = UNIT_CLS[unit.type], L = net.links[unit.home.link];
  const veh = makeVehicle(w, cls, unit.home.link, unit.home.s, L.width - P('T.dims')[cls][1] / 2 - .3, { v: 0, siren: 0, keep: 1, unit: unit.id }, 'unit:' + unit.id + ':repos');
  startInDriveway(w, net, veh);
  const r = route(net, veh.link, veh.s, target.link, target.s, costFns(w, net, true));
  if (!r) { veh.gone = 1; veh.keep = 0; return null; }
  veh.route = r.links; veh.ri = 0; veh.dest = { ...target };
  unit.state = 'repositioning'; unit.veh = veh.id;
  unit.repos = { unit: unit.id, t0: w.t, from: { ...unit.home }, target: { ...target }, why, km: 0, t1: null };
  (w.ops.repos ??= []).push(unit.repos);
  w.ops.decisions.push({ t: w.t, text: `Fleet positioning (pre-event, ${why}): ${unit.id} leaves its station for a staging point — non-emergency drive, still dispatchable`, iv: 'N' });
  return veh;
}
function repositionStep(w, net) {
  for (const x of w.ops.units) {
    if (x.state !== 'repositioning') continue;
    const v = vehOf(w, x.veh); if (!v) { x.state = 'available'; continue; }
    if (x.repos) x.repos.km += v.v * w.dt / 1000;
    if (arrived(w, v) || (!v.jn && v.v < .2 && v.dest && v.link === v.dest.link && Math.abs(v.dest.s - v.s) < 10)) {
      x.home = { link: v.link, s: v.s }; x.state = 'available'; v.gone = 1; v.keep = 0; x.veh = null;
      if (x.repos) { x.repos.t1 = w.t; w.ops.decisions.push({ t: w.t, text: `${x.id} reached its staging point after ${Math.round((w.t - x.repos.t0) / 60)} min (${x.repos.km.toFixed(1)} km)`, iv: 'N' }); x.repos = null; }
    }
  }
}

export function stepOps(w) {
  const net = getNet(w.env);
  repositionStep(w, net);
  hospitalStep(w, net);
  releaseDups(w);
  transferTick(w);
  for (const ob of w.obst) if (ob.clearAt && w.t >= ob.clearAt && ob.on) { ob.on = false; for (const inc of w.ops.incidents) if (inc.m && ob.kind === 'crash') inc.on = false; log(w, 'ms', 'Crash site cleared', { quiet: 1 }); }
  for (const m of w.ops.missions) if (!m.done) missionStep(w, net, m);
  callCentre(w, net);
  // rubbernecking slow zone around active crash sites
  for (const inc of w.ops.incidents) {
    if (!inc.on) continue;
    for (const v of w.veh) { if (v.emerg || v.jn) { v.slowZone = 0; continue; } const L = net.links[v.link]; const near = (v.link === inc.link || v.link === net.links[inc.link].twin) && Math.abs((v.link === inc.link ? v.s : L.len - v.s) - inc.s) < 45; v.slowZone = near ? v.v0 * P('T.rubberneck').value * speedFactor(w, L) : 0; }
  }
  // head-on standoff in a narrow two-way lane: after a short wait the civilian pulls into roadside space (if any).
  // Vehicles are never deleted; if no space exists the standoff persists and deadlock detection reports it.
  for (const v of w.veh) if (!v.emerg && !v.aside && v.leadKind === 'oncoming' && v.v < .2) { v.stuckT = (v.stuckT ?? 0) + w.dt; const o = vehOf(w, v.lead); if (v.stuckT > (o?.emerg ? 6 : 25)) { v.stuckT = 0; if (!pullAside(w, net, v, o?.emerg ? 'head-on with emergency vehicle in narrow lane' : 'head-on standoff in narrow lane', o?.emerg ? 30 : 15) && o && !o.emerg) pullAside(w, net, o, 'head-on standoff in narrow lane', 15); } } else if (!v.emerg) v.stuckT = 0;
  // an emergency vehicle stopped >20 s behind a stationary civilian on an undivided road: the civilian pulls aside if
  // there is roadside space (ASSUMED threshold). Inside junctions or on divided carriageways nothing happens.
  for (const a of w.veh) {
    if (!a.siren || a.v > .3 || a.leadKind !== 'veh') { a.blockT = 0; continue; }
    const L = net.links[a.link]; if (a.jn || L.divided) continue;
    a.blockT = (a.blockT ?? 0) + w.dt; if (a.blockT < 20) continue;
    const c = vehOf(w, a.lead); if (!c || c.emerg || c.v > .3) continue;
    a.blockT = 0; pullAside(w, net, c, `to let ${CLS[a.cls].label} #${a.id} pass`, 30);
  }
}
function callCentre(w, net) {
  const o = w.ops;
  while (o.opBusy < o.operators && o.callQ.length) {
    const c = o.callQ.shift();
    o.opBusy++;
    c.startT = w.t;
    if (c.dup) { (o.dups ??= []).push(w.t + c.dur); o.opTime += c.dur; continue; }
    const m = c.m;
    finish(w, m, 'queue', w.t, { quiet: 1 });
    delay(w, m, 'Call queue', m.ms.queue.t0, w.t, `${o.operators} operators all busy`);
    m.phase = 'handling'; m.opRelease = null;
    const total = D(w, m, 'assign', P('E.call.assign'));
    const sp = P('E.call.split'), mA = on(w, 'A') ? X(w, m, 'A', P('X.A.info')) : 1;
    const ovh = (on(w, 'A') || on(w, 'L')) ? D(w, m, 'ovh', P('X.overhead')) : 0;
    let t = w.t;
    const seq = [['connect', total * sp.connect], ['info', total * sp.info * mA + ovh], ['locconf', total * sp.location * mA], ['classify', total * sp.classify], ['triage', total * sp.triage]];
    m.callPlan = seq.map(([k, d]) => { const r = [k, t, t + d]; t += d; return r; });
    m.searchDur = total * sp.search;
    c.endT = t; m.callEnd = t;
    o.opTime += t - w.t;
  }
}
function releaseDups(w) { const o = w.ops; if (!o.dups?.length) return; const keep = []; for (const e of o.dups) { if (e <= w.t) o.opBusy--; else keep.push(e); } o.dups = keep; }
function hospitalStep(w, net) {
  for (const id in w.ops.hosp) {
    const H = w.ops.hosp[id];
    while (H.extI < H.ext.length && H.ext[H.extI][0] <= w.t) { const [t, d] = H.ext[H.extI++]; H.queue.push({ ext: 1, t, dur: d }); }
    H.busy = H.busy.filter(b => b.end > w.t);
    while (H.busy.length < H.bays && H.queue.length) {
      const q = H.queue.shift();
      if (q.ext) H.busy.push({ end: w.t + q.dur, ext: 1 });
      else { const m = w.ops.missions.find(x => x.id === q.mid); m.hoStart = w.t; m.hoEnd = w.t + q.dur; H.busy.push({ end: m.hoEnd, m: m.id }); }
    }
    H.busyT += H.busy.length * w.dt;
    H.maxQ = Math.max(H.maxQ, H.queue.length);
  }
}

// scheduled completions: an event is recorded only once simulated time has reached it (no future timestamps)
// Stored as plain data [t, finishKey, beginKey] (not closures) so worlds stay structuredClone-able for snapshots.
function later(m, t, fin, beg) { (m.pend ??= []).push([t, fin, beg]); }
function runPending(w, m) { if (!m.pend?.length) return; const due = m.pend.filter(p => p[0] <= w.t + 1e-9); if (!due.length) return; m.pend = m.pend.filter(p => p[0] > w.t + 1e-9); due.sort((a, b) => a[0] - b[0]); for (const [t, fin, beg] of due) { if (fin) finish(w, m, fin, t, { quiet: 1 }); if (beg) begin(w, m, beg, t); } }
function missionStep(w, net, m) {
  const o = w.ops;
  runPending(w, m);
  hackStep(w, net, m);
  switch (m.phase) {
    case 'pre': {
      if (m.transfer) { if (w.t >= m.tOcc) startTransfer(w, net, m); return; }
      if (w.t < m.tOcc) return;
      instant(w, m, 'occur');
      if (m.crash) { const ob = addObstacle(w, { ...m.crash, kind: 'crash' }); m.crashObs = ob.id; o.incidents.push({ on: true, link: m.crash.link, s: (m.crash.s0 + m.crash.s1) / 2, m: m.id }); }
      const R = m.path === 'trauma' ? D(w, m, 'recog', { type: 'lognormal', median: P('E.recognition').trauma, sigma: .6, min: 20 }) : D(w, m, 'recog', { type: 'lognormal', median: P('E.recognition')[m.path] ?? 600, sigma: .6, min: 30 });
      // full modelled recognition interval (no animation compression); traffic, hospitals and fleet keep evolving meanwhile
      m.tCall = w.t + R; m.recogModelled = R;
      const tDet = w.t + Math.min(R * .2, 30), tRec = m.tCall - Math.min(20, R * .1);
      begin(w, m, 'detect', w.t);
      later(m, tDet, 'detect', 'recog');
      later(m, tRec, 'recog', 'request');
      later(m, m.tCall, 'request');
      m.phase = 'precall';
      return;
    }
    case 'precall': {
      if (w.t < m.tCall) return;
      instant(w, m, 'callinit');
      begin(w, m, 'queue');
      o.callQ.push({ m });
      const nd = m.dupCalls ?? (m.path === 'trauma' ? Math.floor(D(w, m, 'dup', P('E.dup'))) : 0);
      for (let i = 0; i < nd; i++) {
        if (on(w, 'B') && u(w.seed, 'm', m.id, 'dupf', i) < P('X.B.dup').value) { if (i === 0) decide(w, m, `Duplicate reports auto-linked (${nd} calls) — operator time saved`, 'B'); continue; }
        o.callQ.push({ dup: 1, dur: D(w, m, 'duph' + i, P('E.dup.handle')), m });
      }
      o.maxCallQ = Math.max(o.maxCallQ, o.callQ.length);
      m.phase = 'callq';
      return;
    }
    case 'callq': return;
    case 'handling': {
      for (const [k, t0, t1] of m.callPlan) { if (w.t >= t0 && !m.ms[k]) begin(w, m, k, t0); if (w.t >= t1 && !m.ms[k]?.t1) { finish(w, m, k, t1); if (k === 'info' || k === 'locconf') delay(w, m, 'Information collection', t0, t1, k === 'info' ? 'Collecting caller details and complaint' : 'Confirming location verbally / with landmarks', { ms: k }); } }
      if (w.t >= m.callEnd) {
        const locP = on(w, 'A') ? P('X.A.loc').value : (w.cfg.gpsUncertainty ?? P('E.loc.uncertain').value);
        m.locUncertain = u(w.seed, 'm', m.id, 'locu') < locP;
        if (m.wrongSide && !on(w, 'A')) m.reportedPos = m.wrongSide; else m.reportedPos = m.pos;
        if (m.wrongSide && on(w, 'A')) decide(w, m, 'Structured report with device GPS + heading resolved the correct carriageway', 'A');
        if (m.rescue && on(w, 'A')) { m.rescueKnown = w.t; decide(w, m, 'Entrapment flagged in structured report → rescue unit dispatched with the ambulance', 'A'); }
        begin(w, m, 'search'); m.searchT0 = w.t; m.phase = 'search';
        releaseOperator(w, m);
      }
      return;
    }
    case 'search': {
      if (w.t < m.searchT0 + m.searchDur) return;
      const need = m.access.kind === 'feeder' ? ['ALS', 'BLS'] : ['ALS', 'BLS'];
      const unit = chooseUnit(w, net, m, need);
      if (!unit) { if (!m.waitingUnit) { m.waitingUnit = w.t; o.fleetQ.push(m.id); o.maxFleetQ = Math.max(o.maxFleetQ, o.fleetQ.length); if (m.primary) log(w, 'ms', 'No ambulance available — waiting', { mission: m.id }); } return; }
      if (m.waitingUnit) { delay(w, m, 'Resource unavailable', m.waitingUnit, w.t, 'All suitable units committed to other emergencies'); o.fleetQ = o.fleetQ.filter(x => x !== m.id); }
      finish(w, m, 'search');
      unit.state = 'assigned'; unit.mission = m.id; unit.since = w.t; m.unit = unit.id;
      instant(w, m, 'assign', { agent: unit.id });
      if (PATHWAYS[m.path].als && unit.type !== 'ALS') m.notes.push('ALS-needed pathway served by BLS unit (capability gap)');
      const ack = D(w, m, 'ack', P('E.ack'));
      const pReady = on(w, 'M') ? P('X.M.ready').value : P('E.equipment.missing').value;
      const ready = u(w.seed, 'm', m.id, 'ready') < pReady ? D(w, m, 'readyd', P('E.equipment.delay')) : 0;
      if (on(w, 'M') && u(w.seed, 'm', m.id, 'ready') < P('E.equipment.missing').value && !ready) decide(w, m, 'Readiness alert resolved a missing-equipment issue before assignment', 'M');
      const prep = D(w, m, 'prep', P('E.prep')) + ready;
      begin(w, m, 'ack'); m.ackEnd = w.t + ack; m.prepEnd = m.ackEnd + prep;
      if (ready) delay(w, m, 'Vehicle preparation', m.ackEnd, m.prepEnd, 'Readiness problem (equipment/fuel/crew) delayed departure', { ms: 'prep' });
      // parallel units
      if (m.rescue && m.rescueKnown && !m.rescueUnit) dispatchSupport(w, net, m, 'fire');
      if ((m.access.kind === 'gully' || m.access.kind === 'building') && on(w, 'F')) dispatchSupport(w, net, m, 'bike');
      if (m.access.kind === 'feeder' && (on(w, 'F') || on(w, 'D') || m.access.feederBaseline)) dispatchSupport(w, net, m, 'feeder');
      m.phase = 'ack';
      return;
    }
    case 'ack': {
      if (w.t >= m.ackEnd && !m.ms.ack.t1) { finish(w, m, 'ack'); begin(w, m, 'prep', w.t); }
      if (w.t < m.prepEnd) return;
      finish(w, m, 'prep');
      const unit = o.units.find(x => x.id === m.unit);
      let target = m.reportedPos;
      if (m.access.kind === 'gully' || m.access.kind === 'feeder') {
        if (on(w, 'F')) { target = m.access.mouth; decide(w, m, `Last-mile intelligence: ${CLS[UNIT_CLS[unit.type]].label} cannot pass ${m.access.lane}; staging at ${m.access.kind === 'feeder' ? 'feeder rendezvous' : 'lane mouth'}`, 'F'); }
        else if (m.access.kind === 'feeder' && m.access.feederBaseline) target = m.access.mouth;
      }
      m.target = target;
      const veh = launch(w, net, m, unit, target);
      m.veh = veh.id; unit.state = 'enroute';
      instant(w, m, 'depart', { agent: unit.id });
      begin(w, m, 'travel', w.t, { agent: unit.id });
      m.phase = 'toScene'; m.legT0 = w.t;
      return;
    }
    case 'toScene': {
      const veh = vehOf(w, m.veh); if (!veh) return;
      attribute(w, net, m, veh, 'scene');
      reroute(w, net, m, veh);
      if (stuckCheck(w, net, m, veh)) return;
      if (!arrived(w, veh)) return;
      closeDrive(w, m);
      finish(w, m, 'travel');
      if (m.wrongSide && !on(w, 'A') && !m.sideFixed) {
        m.sideFixed = true; begin(w, m, 'accesspt', w.t, { note: 'Arrived on wrong carriageway' });
        decide(w, m, 'Crew finds patient on the opposite carriageway — re-routing via next median opening', '');
        veh.route = [veh.link]; veh.ri = 0; const r = planRoute(w, net, veh, m.pos, on(w, 'E')); if (r) { veh.route = r.links; veh.dest = { link: m.pos.link, s: m.pos.s }; }
        m.mismatchT0 = w.t; m.target = m.pos; return;
      }
      if (m.mismatchT0 != null && !m.mismatchDone) { m.mismatchDone = 1; delay(w, m, 'Route mismatch', m.mismatchT0, w.t, 'Wrong carriageway reported; detour through median opening'); }
      if (m.locUncertain && !m.locResolved) { m.locResolved = 1; const sm = on(w, 'G') ? X(w, m, 'G', P('X.G.search')) : 1; const d = D(w, m, 'locsearch', P('E.loc.search')) * sm; begin(w, m, 'locsearch'); m.locEnd = w.t + d; m.phase = 'locsearch'; return; }
      arriveScene(w, net, m, veh);
      return;
    }
    case 'locsearch': {
      if (w.t < m.locEnd) return;
      finish(w, m, 'locsearch'); delay(w, m, 'Incorrect location', m.ms.locsearch.t0, w.t, 'Caller location not GPS-confirmed; crew searched for the address', { ms: 'locsearch' });
      arriveScene(w, net, m, vehOf(w, m.veh));
      return;
    }
    case 'scene': return sceneStep(w, net, m);
    case 'feederWait': return feederStep(w, net, m);
    case 'toHosp': {
      const veh = vehOf(w, m.veh);
      if (m.offmapEnd) { if (w.t >= m.offmapEnd) hospitalArrival(w, net, m); return; }
      if (!veh) return;
      attribute(w, net, m, veh, 'hospital');
      reroute(w, net, m, veh);
      const H = hospById(net, m.hosp);
      if (H.offmap && veh.link === H.offmap.exit && net.links[veh.link].len - veh.s < 8) {
        closeDrive(w, m);
        const d = H.offmap.km * 1000 / D(w, m, 'offmap' + H.id, P('E.offmap.speed')[H.offmap.speed]);
        m.offmapEnd = w.t + d; m.drive['Network-level travel'] = (m.drive['Network-level travel'] ?? 0) + d; veh.gone = 1; veh.keep = 0;
        decide(w, m, `Ambulance leaves the simulated map; ${H.offmap.km} km network-level segment (${Math.round(d / 60)} min)`, '');
        return;
      }
      if (arrived(w, veh)) { closeDrive(w, m); hospitalArrival(w, net, m); }
      return;
    }
    case 'hospital': return hospitalPhase(w, net, m);
    case 'turnaround': {
      if (w.t >= m.cleanEnd && !m.ms.clean.t1) { finish(w, m, 'clean'); begin(w, m, 'doc'); }
      if (w.t >= m.docEnd && !m.ms.doc?.t1) { finish(w, m, 'doc'); begin(w, m, 'return'); }
      if (w.t >= m.returnEnd) { finish(w, m, 'return'); instant(w, m, 'avail'); const unit = o.units.find(x => x.id === m.unit); unit.state = 'available'; unit.busy += w.t - unit.since; unit.mission = null; m.unitFreed = w.t; m.phase = m.awaitTreat ? 'hospital' : 'closed'; if (!m.awaitTreat) m.done = true; }
      if (m.awaitTreat) hospitalPhase(w, net, m);
      return;
    }
  }
}
function releaseOperator(w, m) { w.ops.opBusy--; }
function reroute(w, net, m, veh) {
  if (!on(w, 'E') || veh.jn || w.t < veh.rerouteT || !veh.dest) return;
  veh.rerouteT = w.t + 40;
  const r = route(net, veh.link, veh.s, veh.dest.link, veh.dest.s, costFns(w, net, true));
  if (!r) return;
  const old = veh.route.slice(veh.ri);
  const same = r.links.length === old.length && r.links.every((x, i) => x === old[i]);
  if (same) return;
  const cOld = routeCost(w, net, old, veh.s, veh.dest.s);
  if (r.cost < cOld * .9 - 15) { veh.route = r.links; veh.ri = 0; veh.mv = null; decide(w, m, `Predictive routing: re-routed (saves ~${Math.round(cOld - r.cost)} s on current estimate)`, 'E'); }
}
function routeCost(w, net, links, s0, s1) {
  const c = costFns(w, net, true); let t = (net.links[links[0]].len - s0) / c.speed(links[0]);
  for (let i = 1; i < links.length; i++) t += c.node(net.links[links[i - 1]].to, links[i - 1], links[i]) + (i === links.length - 1 ? s1 : net.links[links[i]].len) / c.speed(links[i]);
  return t;
}
function stuckCheck(w, net, m, veh) {
  const L = net.links[veh.link];
  const narrow = ['gully', 'residential', 'unpaved', 'market', 'village', 'mountain'].includes(L.kind);
  if (narrow && veh.v < .2 && (veh.con.startsWith('obstruction') || veh.con === 'following' || veh.con === 'oncoming vehicle')) m.stuckT = (m.stuckT ?? 0) + w.dt; else m.stuckT = 0;
  if (m.stuckT > 14 && (m.access.kind === 'gully' || m.access.kind === 'feeder')) {
    closeDrive(w, m); finish(w, m, 'travel');
    begin(w, m, 'accesspt', w.t, { note: 'Vehicle could not proceed' });
    decide(w, m, `Ambulance cannot proceed in ${L.name} (effective width below vehicle width + clearance)`, '');
    m.stuckAt = { link: veh.link, s: veh.s };
    delay(w, m, 'Access limitation', w.t - m.stuckT, w.t, `Ambulance entered ${L.name} and was blocked by parked vehicles / width`, { ms: 'accesspt' });
    m.reverseOut = (veh.s + 5) / 1.6; // reversing out later at ~1.6 m/s
    arriveScene(w, net, m, veh, true);
    return true;
  }
  return false;
}
function arriveScene(w, net, m, veh, stuck = false) {
  if (!m.ms.accesspt) instant(w, m, 'accesspt', { note: m.target === m.access.mouth ? 'Pre-identified access point' : 'At reported location' });
  else finish(w, m, 'accesspt');
  instant(w, m, 'arrive', { agent: m.unit });
  veh.dest = null; veh.stopUntil = 1e9; veh.stopWhy = 'at scene (crew working)'; veh.siren = 0; veh.parkedAtScene = 1;
  const unit = w.ops.units.find(x => x.id === m.unit); unit.state = 'onscene';
  if (m.access.kind === 'feeder') { m.phase = 'feederWait'; begin(w, m, 'crewout'); m.crewOutEnd = w.t + D(w, m, 'crewout', P('E.crew.out')); return; }
  m.phase = 'scene'; m.sc = 'crewout';
  m.crewOutEnd = w.t + D(w, m, 'crewout', P('E.crew.out'));
  begin(w, m, 'crewout');
}
function dispatchSupport(w, net, m, type) {
  const unit = chooseUnit(w, net, m, [type]);
  if (!unit) { m.notes.push(`No ${type} unit available`); return; }
  unit.state = 'assigned'; unit.mission = m.id; unit.since = w.t;
  const target = type === 'fire' ? m.pos : type === 'feeder' ? m.access.feederPatient ?? m.pos : (m.access.bikeTarget ?? m.pos);
  const veh = launch(w, net, m, unit, target, { noLive: true });
  const rec = { unit: unit.id, veh: veh.id, t0: w.t, type, arrived: null };
  if (type === 'fire') m.rescueUnit = rec; else m.firstResponder = rec;
  decide(w, m, `${type === 'fire' ? 'Rescue unit' : type === 'feeder' ? 'Feeder bike-ambulance' : 'Motorcycle first responder'} ${unit.id} dispatched`, type === 'fire' ? 'A' : 'F');
}
function supportStep(w, net, m) {
  for (const rec of [m.rescueUnit, m.firstResponder]) {
    if (!rec || rec.arrived) continue;
    const v = vehOf(w, rec.veh); if (!v) continue;
    if (arrived(w, v) || (v.v < .2 && v.dest && v.link === v.dest.link && Math.abs(v.dest.s - v.s) < 12)) { rec.arrived = w.t; v.stopUntil = 1e9; v.siren = 0; v.dest = null; if (m.primary) log(w, 'ms', `${rec.type === 'fire' ? 'Rescue unit' : 'First responder'} on scene`, { mission: m.id }); }
  }
}
// crew walking geometry (positions are read by the renderer)
function startWalk(w, net, m, from, to, speed, carry) {
  const pts = walkPath(net, from, to);
  const L = polyLen(pts);
  m.crew = { pts, len: L, d: 0, speed, carry, t0: w.t, n: m.access.extraCrew ? 4 : 2 };
  return L / speed;
}
function crewPos(m) { if (!m.crew) return null; return alongPoly(m.crew.pts, Math.min(m.crew.d, m.crew.len)); }
export { crewPos };

function sceneStep(w, net, m) {
  supportStep(w, net, m);
  if (m.selParEnd && w.t >= m.selParEnd && !m.hosp) { const a = vehOf(w, m.veh); m.hosp = pickHospital(w, net, m, { link: a.link, s: a.s }).id; finish(w, m, 'hospsel', m.selParEnd, { agent: 'crew', note: 'Selected in parallel with on-scene care' }); notify(w, net, m, 'EmergX advance notification'); }
  const amb = vehOf(w, m.veh);
  if (m.crew) m.crew.d = Math.max(0, Math.min(m.crew.len, m.crew.d + m.crew.speed * w.dt * (m.crew.dir ?? 1) * (m.crewPause ? 0 : 1)));
  const A = m.access, crowd = A.market ? .7 : 1;
  switch (m.sc) {
    case 'crewout': {
      if (w.t < m.crewOutEnd) return;
      finish(w, m, 'crewout');
      const vpos = { link: amb.link, s: amb.s };
      const sp = D(w, m, 'walk', P('E.walk')) * crowd;
      const dist = startWalk(w, net, m, vpos, A.patientXY ? { link: m.pos.link, s: m.pos.s, xy: A.patientXY } : m.pos, sp, 0);
      m.walkIn0 = w.t; m.sc = 'walkin'; m.walkInEnd = w.t + dist / 1;
      if (dist > 15) begin(w, m, 'walkIn', w.t);
      return;
    }
    case 'walkin': {
      const fr = m.firstResponder;
      if (fr?.arrived && !m.ms.contact) { instant(w, m, 'contact', { agent: fr.unit, note: 'First responder reached patient first' }); begin(w, m, 'assess', w.t, { agent: fr.unit }); m.assessEarly = w.t; }
      if (m.crew.d < m.crew.len) return;
      const walked = w.t - m.walkIn0;
      if (walked > 8) delay(w, m, 'Crew walking', m.walkIn0, w.t, `Crew walked ${Math.round(m.crew.len)} m with equipment${A.market ? ' through crowded market' : ''}`, { ms: 'contact' });
      // building vertical access
      if (A.kind === 'building' && !m.inBuilding) {
        m.inBuilding = 1; const g = A.gated ? D(w, m, 'gate', P('E.gate')) * (on(w, 'G') ? X(w, m, 'Gg', P('X.G.search')) : 1) : 0;
        const wrongEntrance = A.wrongEntrance && !on(w, 'G') ? 90 + 120 * u(w.seed, 'm', m.id, 'we') : 0;
        const vert = A.floor > 0 ? (A.lift === 'none' ? A.floor * D(w, m, 'stairup', P('E.stairs').up) : D(w, m, 'liftw', P('E.elevator').wait) + A.floor * P('E.elevator').perFloor) : 0;
        const corridor = (A.corridor ?? 20) / D(w, m, 'walk', P('E.walk'));
        m.bldEnd = w.t + g + wrongEntrance + vert + corridor; m.bld = { g, wrongEntrance, vert, corridor, t0: w.t };
        if (g > 5) delay(w, m, 'Access limitation', w.t, w.t + g, 'Security gate / society entry procedure', { ms: 'contact' });
        if (wrongEntrance) delay(w, m, 'Incorrect location', w.t + g, w.t + g + wrongEntrance, 'Crew used wrong tower entrance', { ms: 'contact' });
        if (vert > 5) delay(w, m, 'Crew walking', w.t + g + wrongEntrance, w.t + g + wrongEntrance + vert, A.lift === 'none' ? `Climbing ${A.floor} floors with equipment` : `Waiting for and riding the lift to floor ${A.floor}`, { ms: 'contact' });
        m.sc = 'building'; return;
      }
      reachPatient(w, net, m); return;
    }
    case 'building': if (w.t >= m.bldEnd) reachPatient(w, net, m); return;
    case 'assess': {
      if (w.t < m.assessEnd) return;
      finish(w, m, 'assess'); delay(w, m, 'Necessary clinical assessment', m.ms.assess.t0, w.t, 'Primary survey and history — necessary clinical activity', { ms: 'assess' });
      if (on(w, 'I')) { m.hosp = pickHospital(w, net, m, { link: veh().link, s: veh().s }).id; instant(w, m, 'hospsel', { note: 'Selected by capability & readiness matching', agent: 'EmergX' }); }
      else if (on(w, 'J')) { begin(w, m, 'hospsel', w.t, { note: 'Crew selects destination in parallel with stabilisation' }); m.selParEnd = w.t + D(w, m, 'hospsel', P('E.hosp.select')); }
      if (on(w, 'J') && m.hosp) notify(w, net, m, 'EmergX advance notification');
      begin(w, m, 'stabilize'); m.stabEnd = w.t + D(w, m, 'stab', { type: 'lognormal', median: P('E.stabilize')[m.path], sigma: .4 }) * (PATHWAYS[m.path].als && w.ops.units.find(x => x.id === m.unit).type !== 'ALS' ? 1.25 : 1);
      if (m.rescue && !m.rescueKnown) { m.rescueKnown = w.t; dispatchSupport(w, net, m, 'fire'); decide(w, m, 'Entrapment recognised on scene → rescue unit requested now', ''); }
      m.sc = 'stabilize'; return;
    }
    case 'stabilize': {
      if (w.t < m.stabEnd) return;
      if (!m.ms.stabilize.t1) { finish(w, m, 'stabilize'); delay(w, m, 'Necessary stabilization', m.ms.stabilize.t0, w.t, 'Airway, bleeding control, immobilisation / monitoring — necessary', { ms: 'stabilize' }); }
      if (m.rescue) {
        if (!m.ms.rescue) begin(w, m, 'rescue');
        if (!m.rescueUnit?.arrived) return;
        if (!m.rescueEnd) { m.rescueEnd = Math.max(w.t, m.rescueUnit.arrived) + D(w, m, 'rescue', P('E.rescue')); const waitFrom = m.ms.rescue.t0; if (m.rescueUnit.arrived > waitFrom + 5) delay(w, m, 'Rescue', waitFrom, m.rescueUnit.arrived, 'Waiting for rescue unit to arrive', { ms: 'rescue' }); }
        if (w.t < m.rescueEnd) return;
        finish(w, m, 'rescue'); delay(w, m, 'Rescue', m.rescueEnd - D(w, m, 'rescue', P('E.rescue')), w.t, 'Extrication from vehicle (necessary)', { ms: 'rescue', nec: 1 });
      }
      begin(w, m, 'extractprep'); m.xpEnd = w.t + 60 + 90 * u(w.seed, 'm', m.id, 'xp') * (A.kind === 'building' ? 1.5 : 1) * (on(w, 'G') && A.kind !== 'road' ? .7 : 1); m.sc = 'xprep'; return;
    }
    case 'xprep': {
      if (w.t < m.xpEnd) return;
      finish(w, m, 'extractprep'); begin(w, m, 'extract');
      const down = A.kind === 'building' && A.floor > 0 ? (A.lift === 'stretcher' ? D(w, m, 'liftw2', P('E.elevator').wait) * .6 + A.floor * P('E.elevator').perFloor : A.floor * D(w, m, 'stairdown', P('E.stairs').down)) : 0;
      m.xEnd = w.t + down + (A.kind === 'building' ? (A.corridor ?? 20) / .6 : 20);
      if (down > 0) delay(w, m, 'Extraction', w.t, w.t + down, A.lift === 'stretcher' ? 'Stretcher lift descent' : A.lift === 'small' ? `Lift too small for stretcher — carried down ${A.floor} floors` : `Carried down ${A.floor} floors`, { ms: 'extract' });
      m.sc = 'extract'; return;
    }
    case 'extract': {
      if (w.t < m.xEnd) return;
      finish(w, m, 'extract'); begin(w, m, 'tovehicle');
      m.crew.dir = -1; m.crew.speed = D(w, m, 'carry', P('E.carry')) * crowd; m.crew.carry = 1; m.carry0 = w.t; m.sc = 'carry';
      return;
    }
    case 'carry': {
      if (m.crew.d > 0) return;
      finish(w, m, 'tovehicle'); if (w.t - m.carry0 > 8) delay(w, m, 'Extraction', m.carry0, w.t, `Patient carried ${Math.round(m.crew.len)} m to the ambulance`, { ms: 'tovehicle' });
      begin(w, m, 'load'); m.loadEnd = w.t + D(w, m, 'load', P('E.load')); m.sc = 'load'; return;
    }
    case 'load': {
      if (w.t < m.loadEnd) return;
      finish(w, m, 'load'); m.crew = null;
      if (!m.hosp && m.selParEnd) { m.sc = 'selwait'; m.selWait0 = w.t; return; }
      if (!m.hosp) { begin(w, m, 'hospsel'); m.selEnd = w.t + D(w, m, 'hospsel', P('E.hosp.select')); m.sc = 'select'; return; }
      return departHospital(w, net, m);
    }
    case 'selwait': {
      if (!m.hosp) return;
      delay(w, m, 'Hospital selection', m.selWait0, w.t, 'Loaded patient waiting for the destination decision', { ms: 'hospsel' });
      return departHospital(w, net, m);
    }
    case 'select': {
      if (w.t < m.selEnd) return;
      m.hosp = pickHospital(w, net, m, { link: veh().link, s: veh().s }).id;
      finish(w, m, 'hospsel', w.t, { agent: 'crew' }); delay(w, m, 'Hospital selection', m.ms.hospsel.t0, w.t, 'Crew identifies a receiving hospital by phone after loading', { ms: 'hospsel' });
      if (on(w, 'J')) notify(w, net, m, 'EmergX advance notification');
      else if (u(w.seed, 'm', m.id, 'prenote') < P('E.prenotify.base').value) notify(w, net, m, 'Crew phoned ahead (existing practice)');
      return departHospital(w, net, m);
    }
  }
  function veh() { return vehOf(w, m.veh); }
}
function reachPatient(w, net, m) {
  if (!m.ms.contact) instant(w, m, 'contact', { agent: m.unit });
  if (m.assessEarly) { m.assessEnd = Math.max(w.t + 30, m.assessEarly + D(w, m, 'assess', { type: 'lognormal', median: P('E.assess')[m.path], sigma: .4 })); }
  else { begin(w, m, 'assess'); m.assessEnd = w.t + D(w, m, 'assess', { type: 'lognormal', median: P('E.assess')[m.path], sigma: .4 }); }
  if (m.ms.walkIn) finish(w, m, 'walkIn', w.t, { quiet: 1 });
  m.sc = 'assess';
}
// Notification workflow: (1) a receiving facility must already be selected; (2) the message goes to that facility;
// (3) communication delay; (4) acknowledgement at its actual event time — accept, reject (facility saturated) or no
// response (timeout); (5) on rejection a new destination is selected and notified. Only an acceptance by the facility
// the ambulance actually reaches counts as pre-notification.
function notify(w, net, m, how) {
  if (!m.hosp || m.notifyPending) return false;
  const k = (m.notifyN = (m.notifyN ?? 0) + 1);
  m.notifyPending = { hosp: m.hosp, t0: w.t, how, at: w.t + D(w, m, 'hackd' + k, P('E.hack.delay')) };
  instant(w, m, 'notify', { note: `${how} → ${hospById(net, m.hosp).name}`, hosp: m.hosp });
  begin(w, m, 'hack', w.t, { hosp: m.hosp });
  return true;
}
function hackStep(w, net, m) {
  const p = m.notifyPending; if (!p || w.t < p.at) return;
  m.notifyPending = null;
  const H = w.ops.hosp[p.hosp], HS = hospById(net, p.hosp), k = m.notifyN;
  if (p.at - p.t0 > P('E.hack.timeout').value) { finish(w, m, 'hack', p.at, { note: `No response from ${HS.name} (timeout)`, hosp: p.hosp, result: 'timeout' }); return; }
  const saturated = H.queue.length + H.busy.length >= H.bays + 1;
  const pRej = saturated ? P('E.hack.reject').busy : P('E.hack.reject').base;
  if (u(w.seed, 'm', m.id, 'hrej' + k) < pRej && m.phase !== 'hospital' && m.phase !== 'turnaround') {
    finish(w, m, 'hack', p.at, { note: `${HS.name} declined (ED saturated)`, hosp: p.hosp, result: 'rejected' });
    (m.rejected ??= []).push(p.hosp);
    const from = vehOf(w, m.veh) ?? m.pos;
    const alt = pickHospital(w, net, m, { link: from.link, s: from.s }, m.rejected);
    if (alt && alt.id !== m.hosp) { m.hosp = alt.id; decide(w, m, `Destination changed to ${alt.name} after decline`, on(w, 'I') ? 'I' : ''); if (m.phase === 'toHosp') divert(w, net, m); notify(w, net, m, 'Re-notification after decline'); }
    return;
  }
  finish(w, m, 'hack', p.at, { note: `${HS.name} accepted`, hosp: p.hosp, result: 'accepted' });
  m.hackOk = { hosp: p.hosp, t: p.at }; H.notified.push(m.id);
}
function divert(w, net, m) {
  const veh = vehOf(w, m.veh), H = hospById(net, m.hosp); if (!veh) return;
  const target = H.offmap ? { link: H.offmap.exit, s: net.links[H.offmap.exit].len - 2 } : H.place;
  veh.route = [veh.link]; veh.ri = 0; veh.mv = null;
  const r = planRoute(w, net, veh, target, on(w, 'E') || w.cfg.baselineLiveNav);
  if (r) { veh.route = r.links; veh.dest = H.offmap ? { link: target.link, s: target.s + 10 } : { ...target }; veh.target = target; }
}
const preNotified = m => !!m.hackOk && m.hackOk.hosp === m.hosp;
function departHospital(w, net, m) {
  const veh = vehOf(w, m.veh), H = hospById(net, m.hosp);
  if (m.reverseOut) { decide(w, m, `Ambulance reverses out of the lane (${Math.round(m.reverseOut)} s)`, ''); delay(w, m, 'Access limitation', w.t, w.t + m.reverseOut, 'Reversing out of narrow lane', { ms: 'departh' }); veh.stopUntil = w.t + m.reverseOut; m.reverseOut = 0; }
  else veh.stopUntil = 0;
  veh.siren = 1; veh.parkedAtScene = 0;
  const target = H.offmap ? { link: H.offmap.exit, s: net.links[H.offmap.exit].len - 2 } : H.place;
  veh.route = [veh.link]; veh.ri = 0; veh.mv = null;
  const r = planRoute(w, net, veh, target, on(w, 'E') || w.cfg.baselineLiveNav);
  if (r) { veh.route = r.links; veh.dest = { ...target }; } else decide(w, m, 'No route to hospital found', '');
  if (H.offmap) veh.dest = { link: target.link, s: target.s + 10 };
  veh.target = target; veh.rerouteT = w.t + 45;
  instant(w, m, 'departh', { agent: m.unit, note: H.name });
  begin(w, m, 'transport', w.t);
  m.phase = 'toHosp'; m.crash && setTimeout0(w, m);
  if (m.ms.walkIn) delete m.ms.walkIn;
}
function setTimeout0(w, m) { const ob = w.obst.find(o => o.id === m.crashObs); if (ob) { ob.clearAt = w.t + 600; } }
function hospitalArrival(w, net, m) {
  finish(w, m, 'transport', w.t, { quiet: 1 });
  instant(w, m, 'arriveh', { note: hospById(net, m.hosp).name });
  const veh = vehOf(w, m.veh); if (veh) { veh.siren = 0; veh.stopUntil = 1e9; veh.stopWhy = 'at hospital'; veh.dest = null; }
  begin(w, m, 'unload'); m.unloadEnd = w.t + 60 + 60 * u(w.seed, 'm', m.id, 'unl');
  m.phase = 'hospital'; m.hp = 'unload';
}
function hospitalPhase(w, net, m) {
  const H = w.ops.hosp[m.hosp], HS = hospById(net, m.hosp);
  switch (m.hp) {
    case 'unload': {
      if (w.t < m.unloadEnd) return;
      finish(w, m, 'unload'); m.qT0 = w.t;
      const notified = preNotified(m); // acknowledged by THIS facility before arrival
      const f = (notified ? X(w, m, 'J', P('X.J.handover')) : 1) * (on(w, 'L') ? X(w, m, 'L', P('X.L.handover')) : 1);
      const dur = D(w, m, 'handover', P('E.handover')) * f;
      H.queue.push({ mid: m.id, dur });
      m.hp = 'hq'; return;
    }
    case 'hq': {
      if (m.hoStart == null) return;
      if (m.hoStart - m.qT0 > 5) { delay(w, m, 'Hospital queue', m.qT0, m.hoStart, `All ${H.bays} ED handover bays occupied — ambulance held at hospital`, { ms: 'hostart' }); H.held++; }
      instant(w, m, 'hostart'); m.hp = 'ho'; return;
    }
    case 'ho': {
      if (w.t < m.hoEnd) return;
      finish(w, m, 'hoend', w.t); m.ms.hoend.t0 = m.hoStart; delay(w, m, 'Handover', m.hoStart, w.t, preNotified(m) ? 'Handover to a pre-alerted team' : 'Verbal handover to ED team without prior notice', { ms: 'hoend' });
      H.served++;
      // ambulance turnaround runs in parallel with in-hospital care
      const veh = vehOf(w, m.veh); if (veh) { veh.gone = 1; veh.keep = 0; }
      begin(w, m, 'clean'); m.cleanEnd = w.t + D(w, m, 'clean', P('E.clean')) * .7; m.docEnd = m.cleanEnd + D(w, m, 'clean', P('E.clean')) * .3;
      const back = m.unit ? estReturn(w, net, m) : 0; m.returnEnd = m.docEnd + back;
      // patient
      begin(w, m, 'htriage'); m.triEnd = w.t + 180 + 240 * u(w.seed, 'm', m.id, 'tri');
      m.hp = 'tri'; m.awaitTreat = true; m.phase = 'turnaround';
      return;
    }
    case 'tri': {
      if (w.t < m.triEnd) return;
      finish(w, m, 'htriage'); begin(w, m, 'dx');
      const pre = preNotified(m) ? X(w, m, 'dxp', P('E.dx.prenotified')) : 1;
      m.dxEnd = w.t + D(w, m, 'dx', { type: 'lognormal', median: P('E.dx')[m.path], sigma: .45 }) * pre; m.hp = 'dx'; return;
    }
    case 'dx': {
      if (w.t < m.dxEnd) return;
      finish(w, m, 'dx');
      const need = PATHWAYS[m.path].need;
      if (hospitalCaps(HS, need)) { instant(w, m, 'treat', { note: HS.name }); return endPatient(w, m); }
      // referral to a capable facility
      begin(w, m, 'referral', w.t, { note: `${HS.name} lacks ${need}` });
      const k = on(w, 'K') ? X(w, m, 'K', P('X.K.accept')) : 1;
      m.accEnd = w.t + D(w, m, 'accept', P('E.referral.accept')) * k;
      const dest = net.hospitals.filter(h => hospitalCaps(h, need) && h.id !== HS.id).sort((a, b) => estTravel(w, net, HS.place ?? { link: HS.offmap.exit, s: 1 }, a) - estTravel(w, net, HS.place ?? { link: HS.offmap.exit, s: 1 }, b))[0];
      m.refTo = dest?.id; m.hp = 'accept';
      decide(w, m, `Referral required: ${HS.name} cannot provide ${need}${dest ? ' → ' + dest.name : ''}`, on(w, 'K') ? 'K' : '');
      return;
    }
    case 'accept': {
      if (w.t < m.accEnd) return;
      const dest = hospById(net, m.refTo);
      const travel = dest ? (HS.place ? estTravel(w, net, HS.place, dest) : (HS.offmap.km + (dest.offmap?.km ?? 0) * .6) * 1000 / 12) : 3600;
      const ward = D(w, m, 'ward', P('E.ward.handover'));
      m.refEnd = w.t + ward + travel + 900;
      delay(w, m, 'Referral', m.ms.referral.t0, m.refEnd, `Acceptance pending ${Math.round((w.t - m.ms.referral.t0) / 60)} min, transfer ${Math.round(travel / 60)} min to ${dest?.name ?? 'higher centre'}`, { ms: 'referral' });
      m.hp = 'transfer'; return;
    }
    case 'transfer': {
      if (w.t < m.refEnd) return;
      finish(w, m, 'referral'); instant(w, m, 'treat', { note: 'After referral' }); return endPatient(w, m);
    }
  }
}
function endPatient(w, m) { m.awaitTreat = false; if (m.ms.avail) { m.done = true; m.phase = 'closed'; } }
function estReturn(w, net, m) { const unit = w.ops.units.find(x => x.id === m.unit), H = hospById(net, m.hosp); const from = H.place ?? { link: H.offmap.exit, s: 1 }; return estTravel(w, net, unit.home, H.offmap ? { ...H, offmap: H.offmap } : { place: from, caps: {} }) * .8 + (H.offmap ? 0 : 0); }

// ───────────────────────── feeder (rural) ─────────────────────────
function feederStep(w, net, m) {
  supportStep(w, net, m);
  if (!m.ms.crewout.t1 && w.t >= m.crewOutEnd) finish(w, m, 'crewout');
  const fr = m.firstResponder;
  if (!fr) { // no feeder: crew walks the whole track
    if (!m.walkStart) { m.walkStart = 1; const sp = D(w, m, 'walk', P('E.walk')); const d = startWalk(w, net, m, { link: vehOf(w, m.veh).link, s: vehOf(w, m.veh).s }, m.pos, sp, 0); void d; m.walkIn0 = w.t; }
    m.crew.d += m.crew.speed * w.dt * (m.crew.dir ?? 1);
    if (!m.reached && m.crew.d >= m.crew.len) { m.reached = 1; delay(w, m, 'Crew walking', m.walkIn0, w.t, `No feeder vehicle: crew walked ${Math.round(m.crew.len)} m along the track`, { ms: 'contact' }); m.phase = 'scene'; reachPatient(w, net, m); }
    return;
  }
  const fv = vehOf(w, fr.veh);
  if (fr.arrived && !m.feederLoaded) {
    if (!m.ms.contact) { instant(w, m, 'contact', { agent: fr.unit, note: 'Feeder crew' }); begin(w, m, 'assess'); m.fAssess = w.t + D(w, m, 'assess', { type: 'lognormal', median: P('E.assess')[m.path] * .6, sigma: .4 }); }
    if (w.t < m.fAssess) return;
    if (!m.ms.assess.t1) { finish(w, m, 'assess'); begin(w, m, 'load'); m.fLoad = w.t + D(w, m, 'fload', P('E.feeder.load')); }
    if (w.t < m.fLoad) return;
    finish(w, m, 'load', w.t, { note: 'Patient on feeder vehicle' });
    m.feederLoaded = 1; fv.stopUntil = 0; fv.siren = 1; fv.route = [fv.link]; fv.ri = 0; fv.mv = null;
    const r = planRoute(w, net, fv, m.access.mouth, false); if (r) { fv.route = r.links; fv.dest = { ...m.access.mouth, s: m.access.mouth.s + 8 }; }
    fr.arrived = null; fr.back = 1;
    return;
  }
  if (fr.back && fv && (arrived(w, fv) || (fv.v < .2 && fv.link === fv.dest?.link && Math.abs(fv.dest.s - fv.s) < 10))) {
    fr.back = 0; fv.stopUntil = 1e9;
    begin(w, m, 'tovehicle', w.t, { note: 'Feeder-to-ambulance transfer' }); m.xferEnd = w.t + D(w, m, 'xfer', P('E.feeder.transfer'));
  }
  if (m.xferEnd && w.t >= m.xferEnd && !m.ms.tovehicle.t1) {
    finish(w, m, 'tovehicle'); instant(w, m, 'stabilize', { note: 'In ambulance' });
    m.phase = 'scene'; m.sc = 'select'; m.selEnd = w.t + (on(w, 'I') ? 0 : D(w, m, 'hospsel', P('E.hosp.select'))); begin(w, m, 'hospsel');
    if (on(w, 'I')) { m.hosp = pickHospital(w, net, m, m.access.mouth).id; m.selEnd = w.t; }
    if (fv) { fv.gone = 1; fv.keep = 0; const un = w.ops.units.find(x => x.id === fr.unit); un.state = 'available'; un.busy += w.t - un.since; }
  }
}

// ───────────────────────── transfers (Family I) ─────────────────────────
function startTransfer(w, net, m) {
  const T = m.transfer, from = hospById(net, T.from);
  instant(w, m, 'occur', { note: 'Referral decision at ' + from.name });
  begin(w, m, 'referral', w.t, { note: 'Acceptance pending' });
  const k = on(w, 'K') ? X(w, m, 'K', P('X.K.accept')) : 1;
  m.accEndT = w.t + D(w, m, 'accept', P('E.referral.accept')) * k * (T.acceptFactor ?? 1);
  m.pos = from.place; m.access = { kind: 'road' };
  m.phase = 'xferAccept';
  m.hosp = null;
  w.ops.missions.find(x => x === m).phase = 'xferAccept';
  m.transferSpec = T;
  m.phaseFn = 'transfer';
  m.tCall = m.accEndT;
  m.phase = 'precall2';
  m.xferWait = true;
}
export function transferTick(w) { // separate small machine reusing dispatch & driving
  const net = getNet(w.env);
  for (const m of w.ops.missions) {
    if (m.phase !== 'precall2' || w.t < m.tCall) continue;
    finish(w, m, 'referral', w.t, { note: 'Accepted' });
    delay(w, m, 'Referral', m.ms.referral.t0, w.t, 'Receiving hospital acceptance pending', { ms: 'referral' });
    instant(w, m, 'callinit'); instant(w, m, 'connect'); m.ms.queue = { t0: w.t, t1: w.t };
    m.callPlan = []; m.callEnd = w.t; m.searchT0 = w.t; m.searchDur = 60; m.phase = 'search'; begin(w, m, 'search');
    m.hosp = m.transferSpec.to; m.access = { kind: 'road', transfer: 1 }; m.reportedPos = m.pos;
    m.path = m.path === 'transfer' ? 'transfer' : m.path;
  }
  void net;
}

// ───────────────────────── summaries ─────────────────────────
export function missionMetrics(m) {
  const t = k => m.ms[k]?.t1 ?? m.ms[k]?.t0;
  const c = m.ms.callinit?.t0 ?? m.ms.occur?.t0;
  const rel = k => (t(k) != null && c != null ? t(k) - c : null);
  // three clocks: from the call (dispatch performance), from onset (patient experience; for transfers this includes the
  // referral-acceptance wait), and from hospital arrival (handover / treatment)
  const on0 = m.ms.occur?.t0, fromOnset = k => (t(k) != null && on0 != null ? t(k) - on0 : null);
  const h0 = t('arriveh'), fromHosp = k => (t(k) != null && h0 != null ? t(k) - h0 : null);
  return { assign: rel('assign'), arrive: rel('arrive'), contact: rel('contact'), load: rel('load'), arriveh: rel('arriveh'), handover: rel('hoend'), treat: m.ms.treat ? m.ms.treat.t0 - (m.ms.occur?.t0 ?? 0) : null, occurToHosp: t('arriveh') != null ? t('arriveh') - m.ms.occur.t0 : null,
    onsetToCall: fromOnset('callinit'), onsetToArrive: fromOnset('arrive'), onsetToHosp: fromOnset('arriveh'), hospToHandover: fromHosp('hoend'), hospToTreat: fromHosp('treat') };
}
// Event-timestamp validation (used by tests, the regression suite and the Inspector). Returns a list of violations.
export function validateMission(m, now) {
  const errs = [], T = k => m.ms[k]?.t1 ?? m.ms[k]?.t0, eps = 1e-6;
  for (const [k, r] of Object.entries(m.ms)) {
    if (r.t1 != null && r.t1 < r.t0 - eps) errs.push(`${k}: ends (${r.t1.toFixed(1)}) before it starts (${r.t0.toFixed(1)})`);
    if (r.t0 > now + eps) errs.push(`${k}: start time in the future`);
    if (r.t1 != null && r.t1 > now + eps) errs.push(`${k}: completed in the future`);
  }
  const order = [['occur', 'callinit'], ['callinit', 'assign'], ['assign', 'depart'], ['depart', 'arrive'], ['load', 'departh'], ['departh', 'arriveh'], ['arriveh', 'hostart'], ['hostart', 'hoend'], ['hoend', 'avail'], ['arriveh', 'treat'], ['notify', 'hack']];
  for (const [a, b] of order) if (T(a) != null && T(b) != null && T(b) < T(a) - eps) errs.push(`${b} precedes ${a}`);
  if (m.ms.notify && !m.ms.notify.hosp) errs.push('notification sent without a selected receiving hospital');
  if (m.ms.contact && m.ms.arrive && T('contact') < T('arrive') - eps && !m.firstResponder) errs.push('patient contact before any unit arrived');
  if (m.ms.departh && !m.ms.load?.t1 && !m.ms.tovehicle?.t1) errs.push('transport began before loading');
  return errs;
}
// Interval-based delay accounting: overlapping delay intervals are not double-counted. Each elementary time slice is
// attributed to ONE active cause (necessary clinical activity first, then the order of DELAY_CATS).
export function delayTotals(m) {
  const tot = {}, cats = Object.keys(DELAY_CATS), rank = c => (DELAY_CATS[c]?.nec ? -1 : cats.indexOf(c));
  const ev = []; for (const d of m.del) if (d.t1 > d.t0) ev.push([d.t0, 1, d.cat], [d.t1, -1, d.cat]);
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const act = new Map(); let tp = null, raw = 0, union = 0;
  for (const d of m.del) raw += Math.max(0, d.t1 - d.t0);
  for (const [t, k, c] of ev) {
    if (tp != null && t > tp && act.size) { let best = null; for (const cc of act.keys()) if (best == null || rank(cc) < rank(best)) best = cc; tot[best] = (tot[best] ?? 0) + (t - tp); union += t - tp; }
    act.set(c, (act.get(c) ?? 0) + k); if (act.get(c) <= 0) act.delete(c); tp = t;
  }
  Object.defineProperty(tot, '_overlap', { value: raw - union, enumerable: false });
  for (const k in m.drive) if (!k.startsWith('_') && k !== 'Free-flow travel' && k !== 'Network-level travel') tot[k] = Math.max(tot[k] ?? 0, m.drive[k]);
  tot['Free-flow travel'] = m.drive['Free-flow travel'] ?? 0; tot['Network-level travel'] = m.drive['Network-level travel'] ?? 0;
  return tot;
}
export function stageLabel(m) {
  if (!m) return '—';
  const order = MILESTONES.map(x => x[0]);
  let last = null; for (const k of order) if (m.ms[k]) last = k;
  if (m.phase === 'toScene') return 'Driving to scene';
  if (m.phase === 'toHosp') return m.offmapEnd ? 'Off-map transport' : 'Transporting to hospital';
  if (m.phase === 'scene') return { crewout: 'Crew leaving vehicle', walkin: 'Crew walking to patient', building: 'Inside building', assess: 'Assessing patient', stabilize: m.rescue && m.ms.stabilize?.t1 ? 'Rescue / extrication' : 'Stabilising', xprep: 'Preparing extraction', extract: 'Extracting patient', carry: 'Carrying patient to vehicle', load: 'Loading', select: 'Selecting hospital' }[m.sc] ?? MS_LABEL[last];
  if (m.phase === 'callq') return 'Waiting in call queue';
  if (m.phase === 'handling') return 'Call handling';
  if (m.phase === 'search') return m.waitingUnit ? 'Waiting for free ambulance' : 'Resource search';
  if (m.phase === 'hospital') return { unload: 'Unloading', hq: 'Waiting for handover bay', ho: 'Handover', tri: 'Hospital triage', dx: 'Diagnostics', accept: 'Referral acceptance pending', transfer: 'Inter-facility transfer' }[m.hp] ?? 'In hospital';
  if (m.phase === 'turnaround') return m.awaitTreat ? 'Patient in hospital care' : 'Ambulance turnaround';
  if (m.phase === 'closed') return 'Complete';
  return MS_LABEL[last] ?? 'Not started';
}
