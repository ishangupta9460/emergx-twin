// Road network: nodes + two-way roads, expanded into directed links with left-hand traffic geometry.
// Coordinates: metres, x east, y south (screen). A link's left normal n=(dy,-dx); its carriageway lies on
// that side of the road centreline (India drives on the left). lat=0 at the median edge, lat=width at the kerb.
import { P } from './params.mjs';
import { stream, next } from './rng.mjs';

const LW = () => P('T.lanewidth').value;
export const ROAD_KINDS = {
  arterial6: { label: '6-lane divided arterial', lanes: 3, median: 3, footpath: 3, speed: 'arterial6', ped: 'urban' },
  arterial4: { label: '4-lane divided arterial', lanes: 2, median: 2.4, footpath: 2.5, speed: 'arterial4', ped: 'urban' },
  undivided2: { label: '2-lane undivided road', lanes: 1, laneW: 3.6, median: 0, footpath: 1.8, speed: 'undivided2', ped: 'urban' },
  service: { label: 'Service road', lanes: 1, laneW: 3.5, median: 0, footpath: 1.5, speed: 'service', ped: 'urban' },
  residential: { label: 'Residential colony road', lanes: 1, laneW: 3.0, median: 0, footpath: 0, speed: 'residential', ped: 'colony' },
  gully: { label: 'Narrow gully', lanes: 1, laneW: 1.5, median: 0, footpath: 0, speed: 'gully', ped: 'colony' },
  market: { label: 'Market street', lanes: 1, laneW: 3.4, median: 0, footpath: 1.2, speed: 'market', ped: 'market' },
  highway: { label: '4-lane divided national highway', lanes: 2, laneW: 3.5, shoulder: 1.5, median: 4.5, footpath: 0, speed: 'highway', ped: 'highway', barrier: true },
  village: { label: 'Village road (paved, single lane)', lanes: 1, laneW: 1.9, median: 0, footpath: 0, speed: 'village', ped: 'village' },
  unpaved: { label: 'Unpaved track', lanes: 1, laneW: 1.6, median: 0, footpath: 0, speed: 'unpaved', ped: 'village', surface: 'unpaved' },
  mountain: { label: 'Hill road (single lane)', lanes: 1, laneW: 2.0, median: 0, footpath: 0, speed: 'mountain', ped: 'village' },
  sh2: { label: 'State highway (2-lane)', lanes: 1, laneW: 3.5, shoulder: .8, median: 0, footpath: 0, speed: 'undivided2', ped: 'village' },
};

function makeNet(env, label, meta = {}) {
  return { env, label, ...meta, nodes: [], roads: [], links: [], crossings: [], obstacles: [], hospitals: [], stations: [], places: {}, decor: [], areas: [], labels: [] };
}
function node(net, x, y, kind = 'pass', extra = {}) {
  const id = net.nodes.length; net.nodes.push({ id, x, y, kind, ...extra, roads: [] }); return id;
}
function road(net, a, b, kind, extra = {}) {
  const k = ROAD_KINDS[kind];
  const laneW = extra.laneW ?? k.laneW ?? LW();
  const lanes = extra.lanes ?? k.lanes;
  const width = lanes * laneW + (k.shoulder ?? 0);
  const id = net.roads.length;
  const r = { id, a, b, kind, name: extra.name ?? k.label, lanes, laneW, width, median: extra.median ?? k.median, footpath: extra.footpath ?? k.footpath, speedKey: k.speed, ped: k.ped, surface: extra.surface ?? k.surface ?? 'paved', barrier: !!k.barrier, divided: (extra.median ?? k.median) > 0, links: [], parking: extra.parking ?? 0, market: kind === 'market' };
  net.roads.push(r); net.nodes[a].roads.push(id); net.nodes[b].roads.push(id);
  return id;
}
const halfWidth = r => r.median / 2 + r.width;

function finalize(net) {
  // junction radii
  for (const n of net.nodes) {
    if (n.kind === 'pass' || n.kind === 'boundary' || n.kind === 'dead') { n.r = 0; continue; }
    let m = 0; for (const rid of n.roads) m = Math.max(m, halfWidth(net.roads[rid]));
    n.r = m + (n.kind === 'signal' ? 7 : n.kind === 'rail' ? 4 : 3);
  }
  for (const r of net.roads) {
    for (const [from, to] of [[r.a, r.b], [r.b, r.a]]) {
      const A = net.nodes[from], B = net.nodes[to];
      const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
      const x0 = A.x + ux * A.r, y0 = A.y + uy * A.r, x1 = B.x - ux * B.r, y1 = B.y - uy * B.r;
      const id = net.links.length;
      net.links.push({ id, road: r.id, from, to, x0, y0, x1, y1, ux, uy, nx: uy, ny: -ux, len: Math.hypot(x1 - x0, y1 - y0), width: r.width, inner: r.median / 2, divided: r.divided, kind: r.kind, speedKey: r.speedKey, surface: r.surface, twin: -1, outs: [], turn: {}, name: r.name, lanes: r.lanes, laneW: r.laneW, ped: r.ped, market: r.market, entry: A.kind === 'boundary', exit: B.kind === 'boundary', busStops: [] });
      r.links.push(id);
    }
    net.links[r.links[0]].twin = r.links[1]; net.links[r.links[1]].twin = r.links[0];
  }
  // movements
  for (const L of net.links) {
    const B = net.nodes[L.to];
    if (B.kind === 'boundary') continue;
    for (const rid of B.roads) for (const oid of net.roads[rid].links) {
      const O = net.links[oid];
      if (O.from !== B.id) continue;
      const cross = L.ux * O.uy - L.uy * O.ux, dot = L.ux * O.ux + L.uy * O.uy;
      let t = dot < -0.95 ? 'uturn' : Math.abs(cross) < 0.35 && dot > 0 ? 'through' : cross < 0 ? 'left' : 'right';
      if (oid === L.twin) { if (!(B.kind === 'uturn' || B.kind === 'dead' || B.uturn)) continue; t = 'uturn'; }
      // divided major road with closed median: minor approaches may only turn left; major road cannot turn right into minor
      if (B.closedMedian) {
        const lMajor = net.roads[L.road].divided, oMajor = net.roads[O.road].divided;
        if (t === 'right' || (t === 'through' && lMajor !== oMajor)) continue;
      }
      L.outs.push(oid); L.turn[oid] = t;
    }
  }
  // crosswalks at signalised & minor junction arms
  for (const n of net.nodes) {
    if (!(n.kind === 'signal' || (n.kind === 'minor' && n.zebra))) continue;
    for (const rid of n.roads) {
      const r = net.roads[rid]; if (r.kind === 'gully' || r.kind === 'highway') continue;
      const inL = r.links.map(i => net.links[i]).find(l => l.to === n.id), outL = net.links[inL.twin];
      net.crossings.push({ id: net.crossings.length, node: n.id, inL: inL.id, outL: outL.id, sIn: inL.len - 3, sOut: 3, wIn: inL.width, wOut: outL.width, med: r.median, arm: inL.id, signal: n.kind === 'signal', ped: r.ped });
    }
  }
  // signal approach order (clockwise by bearing of incoming arm)
  for (const n of net.nodes) {
    if (n.kind !== 'signal' && n.kind !== 'rail') continue;
    const ins = net.links.filter(l => l.to === n.id);
    ins.sort((a, b) => Math.atan2(net.nodes[a.from].y - n.y, net.nodes[a.from].x - n.x) - Math.atan2(net.nodes[b.from].y - n.y, net.nodes[b.from].x - n.x));
    n.approaches = ins.map(l => l.id);
  }
  net.bounds = net.nodes.reduce((b, n) => ({ x0: Math.min(b.x0, n.x), y0: Math.min(b.y0, n.y), x1: Math.max(b.x1, n.x), y1: Math.max(b.y1, n.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  decorate(net);
  return net;
}

// ───────── geometry helpers ─────────
export function linkPos(net, lid, s, lat) {
  const L = net.links[lid];
  const o = L.inner + lat;
  return [L.x0 + L.ux * s + L.nx * o, L.y0 + L.uy * s + L.ny * o];
}
export function roadOf(net, lid) { return net.roads[net.links[lid].road]; }
export function linkBetween(net, a, b) { return net.links.find(l => l.from === a && l.to === b)?.id; }
export function placeOn(net, a, b, frac, extra = {}) { // a point on the directed link a→b at fraction of length, kerb side
  const id = linkBetween(net, a, b); const L = net.links[id];
  return { link: id, s: L.len * frac, ...extra };
}

// ───────── routing (Dijkstra over links) ─────────
export function route(net, fromLink, fromS, toLink, toS, cost, opts = {}) {
  const n = net.links.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  if (fromLink === toLink && toS >= fromS) return { links: [fromLink], cost: (toS - fromS) / cost.speed(fromLink) };
  const startCost = (net.links[fromLink].len - fromS) / cost.speed(fromLink);
  dist[fromLink] = startCost;
  const heap = [[startCost, fromLink]];
  const push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return top; };
  let best = Infinity, bestEnd = -1;
  while (heap.length) {
    const [d, i] = pop();
    if (done[i]) continue; done[i] = 1;
    if (d >= best) break;
    const L = net.links[i];
    for (const o of L.outs) {
      if (opts.forbid?.(o)) continue;
      const nodePen = cost.node(L.to, i, o);
      if (o === toLink) {
        const total = d + nodePen + toS / cost.speed(o);
        if (total < best) { best = total; bestEnd = i; }
      }
      const nd = d + nodePen + net.links[o].len / cost.speed(o);
      if (nd < dist[o]) { dist[o] = nd; prev[o] = i; push(nd, o); }
    }
  }
  if (bestEnd < 0) return null;
  const path = [toLink]; let c = bestEnd; while (c >= 0) { path.push(c); if (c === fromLink) break; c = prev[c]; }
  if (path.at(-1) !== fromLink) return null;
  return { links: path.reverse(), cost: best };
}
export function pathLength(net, links, fromS, toS) {
  if (links.length === 1) return toS - fromS;
  let d = net.links[links[0]].len - fromS; for (let i = 1; i < links.length - 1; i++) d += net.links[links[i]].len; return d + toS;
}
// walking polyline between two road positions using undirected road graph (for crews)
export function walkPath(net, a, b) {
  const pa = linkPos(net, a.link, a.s, net.links[a.link].width + 0.6), pb = b.xy ?? linkPos(net, b.link, b.s, net.links[b.link].width + 0.6);
  if (net.links[a.link].road === net.links[b.link].road) return [pa, pb];
  const r = route(net, a.link, a.s, b.link, b.s, { speed: () => 1, node: () => 0 }, {});
  const tw = route(net, a.link, a.s, net.links[b.link].twin, net.links[b.link].len - b.s, { speed: () => 1, node: () => 0 }, {});
  const pick = (!r || (tw && tw.cost < r.cost)) ? tw : r;
  if (!pick) return [pa, pb];
  const pts = [pa];
  for (let i = 1; i < pick.links.length; i++) { const L = net.links[pick.links[i]]; pts.push(linkPos(net, L.id, 0, L.width + 0.6)); }
  pts.push(pb);
  return pts;
}
export const polyLen = pts => pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);
export function alongPoly(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= seg || i === pts.length - 1) { const f = seg ? Math.min(1, d / seg) : 1; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f, Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0])]; }
    d -= seg;
  }
  return [...pts.at(-1), 0];
}

// ───────── decoration (buildings, trees, fields) — deterministic, visual only ─────────
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function clearOfRoads(net, x, y, rad) {
  for (const r of net.roads) { const A = net.nodes[r.a], B = net.nodes[r.b]; if (distToSeg(x, y, A.x, A.y, B.x, B.y) < halfWidth(r) + r.footpath + rad) return false; }
  for (const d of net.decor) if (d.kind !== 'field' && Math.hypot(d.x - x, d.y - y) < (d.r ?? 8) + rad) return false;
  return true;
}
function decorate(net) {
  const rng = stream('decor', net.env);
  const style = net.decorStyle ?? 'urban';
  for (const a of net.areas) net.decor.push({ kind: a.kind, x: a.x, y: a.y, w: a.w, h: a.h, ang: 0, r: 0 });
  for (const r of net.roads) {
    const A = net.nodes[r.a], B = net.nodes[r.b], L = Math.hypot(B.x - A.x, B.y - A.y), ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, nx = uy, ny = -ux;
    const dense = r.kind === 'gully' || r.kind === 'market' || r.kind === 'residential' ? 1.6 : r.kind === 'highway' ? .25 : style === 'rural' ? .3 : 1;
    for (const side of [1, -1]) {
      for (let s = 25; s < L - 25; s += (12 + next(rng) * 16) / dense) {
        const rural = style === 'rural' || r.kind === 'highway' || r.kind === 'village' || r.kind === 'unpaved' || r.kind === 'mountain';
        const tree = rural ? next(rng) < .72 : next(rng) < .12;
        const w = tree ? 0 : (r.kind === 'gully' ? 6 + next(rng) * 6 : 9 + next(rng) * 16), d = tree ? 0 : (r.kind === 'gully' ? 7 + next(rng) * 5 : 10 + next(rng) * 14);
        const off = halfWidth(r) + r.footpath + 1.2 + (tree ? 2 + next(rng) * 6 : d / 2 + next(rng) * 2);
        const x = A.x + ux * s + nx * off * side, y = A.y + uy * s + ny * off * side;
        const rad = tree ? 3 : Math.max(w, d) / 2;
        if (!clearOfRoads(net, x, y, tree ? 2 : rad * .8)) continue;
        if (tree) net.decor.push({ kind: 'tree', x, y, r: 2.5 + next(rng) * 3.5 });
        else net.decor.push({ kind: 'bldg', x, y, w, h: d, ang: Math.atan2(uy, ux), r: rad, floors: r.kind === 'gully' || r.kind === 'market' ? 2 + Math.floor(next(rng) * 3) : 1 + Math.floor(next(rng) * 5), tone: Math.floor(next(rng) * 6) });
      }
    }
  }
}

// ───────── Environments ─────────
// All layouts are REPRESENTATIVE (synthetic) geometry inspired by the named corridor types — not surveyed maps.
export function buildUrban() {
  const net = makeNet('urban', 'Jaipur-type arterial grid (representative)', { city: 'Jaipur', synthetic: true, decorStyle: 'urban', note: 'Representative layout inspired by Tonk Road / JLN Marg corridor types. Not surveyed geometry; junction names are generic.' });
  const N = (x, y, k, e) => node(net, x, y, k, e);
  // Arterial A: Tonk Road-type 6-lane divided N–S at x=0
  const aN = N(0, -1250, 'boundary'), J1 = N(0, -800, 'signal', { name: 'Junction J1 (A × C1)' }), J2 = N(0, -250, 'signal', { name: 'Junction J2 (A × C2)' }), Mk = N(0, 40, 'minor', { closedMedian: true, name: 'Market lane mouth' }), J3 = N(0, 350, 'signal', { name: 'Junction J3 (A × C3)' }), J4 = N(0, 900, 'signal', { name: 'Junction J4 (A × C4)' }), aS = N(0, 1300, 'boundary');
  const A = [aN, J1, J2, Mk, J3, J4, aS];
  for (let i = 1; i < A.length; i++) road(net, A[i - 1], A[i], 'arterial6', { name: 'Arterial A — 6-lane divided (Tonk Road type)' });
  // Arterial B: JLN Marg-type 4-lane divided at x=950
  const bN = N(950, -1250, 'boundary'), J5 = N(950, -800, 'signal', { name: 'Junction J5 (B × C1)' }), T2 = N(950, -250, 'minor', { name: 'T-junction (B × C2)' }), J6 = N(950, 350, 'signal', { name: 'Junction J6 (B × C3)' }), T4 = N(950, 900, 'minor', { name: 'T-junction (B × C4)' }), bS = N(950, 1300, 'boundary');
  const B = [bN, J5, T2, J6, T4, bS];
  for (let i = 1; i < B.length; i++) road(net, B[i - 1], B[i], 'arterial4', { name: 'Arterial B — 4-lane divided (JLN Marg type)' });
  // Cross roads
  const c1W = N(-1100, -800, 'boundary'), c1E = N(1500, -800, 'boundary');
  road(net, c1W, J1, 'arterial4', { name: 'Cross road C1 — 4-lane divided' }); road(net, J1, J5, 'arterial4', { name: 'Cross road C1 — 4-lane divided' }); road(net, J5, c1E, 'arterial4', { name: 'Cross road C1 — 4-lane divided' });
  const c2W = N(-1100, -250, 'boundary'), cJ = N(-450, -250, 'minor', { name: 'Colony entrance (C2)' });
  road(net, c2W, cJ, 'undivided2', { name: 'Road C2 — 2-lane undivided' }); road(net, cJ, J2, 'undivided2', { name: 'Road C2 — 2-lane undivided' }); road(net, J2, T2, 'undivided2', { name: 'Road C2 — 2-lane undivided' });
  const c3W = N(-1100, 350, 'boundary'), cJ3 = N(-450, 350, 'minor', { name: 'Colony exit (C3)' }), c3E = N(1500, 350, 'boundary');
  road(net, c3W, cJ3, 'arterial4', { name: 'Cross road C3 — 4-lane divided' }); road(net, cJ3, J3, 'arterial4', { name: 'Cross road C3 — 4-lane divided' }); road(net, J3, J6, 'arterial4', { name: 'Cross road C3 — 4-lane divided' }); road(net, J6, c3E, 'arterial4', { name: 'Cross road C3 — 4-lane divided' });
  const c4W = N(-700, 900, 'boundary');
  road(net, c4W, J4, 'undivided2', { name: 'Road C4 — 2-lane undivided' }); road(net, J4, T4, 'undivided2', { name: 'Road C4 — 2-lane undivided' });
  // Colony: residential spine with gullies (Family B)
  const g1 = N(-450, -120, 'minor', { name: 'Gully G1 mouth' }), g2 = N(-450, 40, 'minor', { name: 'Gully G2 / market lane' }), g3 = N(-450, 200, 'minor', { name: 'Gully G3 mouth' });
  road(net, cJ, g1, 'residential', { name: 'Colony spine road' }); road(net, g1, g2, 'residential', { name: 'Colony spine road' }); road(net, g2, g3, 'residential', { name: 'Colony spine road' }); road(net, g3, cJ3, 'residential', { name: 'Colony spine road' });
  const g1a = N(-620, -120, 'pass'), g1e = N(-800, -120, 'dead', { name: 'Gully G1 end' });
  road(net, g1, g1a, 'gully', { name: 'Gully G1 (3.2 m)', laneW: 1.6 }); road(net, g1a, g1e, 'gully', { name: 'Gully G1 (2.8 m)', laneW: 1.4 });
  const g2a = N(-640, 40, 'pass'), g2e = N(-880, 40, 'dead', { name: 'Gully G2 end' });
  road(net, g2, g2a, 'gully', { name: 'Gully G2 (2.6 m)', laneW: 1.3 }); road(net, g2a, g2e, 'gully', { name: 'Gully G2 (2.4 m)', laneW: 1.2 });
  const g3e = N(-760, 200, 'dead', { name: 'Gully G3 end' });
  road(net, g3, g3e, 'gully', { name: 'Gully G3 (3.6 m)', laneW: 1.8 });
  road(net, g2, Mk, 'market', { name: 'Market lane (connects colony to Arterial A)' });
  // Bus stops (Family A17) — on Arterial A both directions
  net.busStopSpec = [[J1, J2, .55], [J2, J1, .45], [J3, J4, .4], [J4, J3, .5]];
  finalize(net);
  for (const [a, b, f] of net.busStopSpec) { const id = linkBetween(net, a, b); net.links[id].busStops.push(net.links[id].len * f); }
  // facilities
  const L = (a, b, f, e) => placeOn(net, a, b, f, e);
  net.hospitals.push(
    { id: 'H1', name: 'District Hospital (general ED, CT, no cath lab)', kind: 'district', caps: { ed: 1, trauma: 1, ct: 1, stroke: 0, pci: 0, obs: 1, nicu: 0, icu: 1, asv: 1, surgery: 1 }, bays: 2, place: L(J1, J5, .45) },
    { id: 'H2', name: 'Tertiary Trauma & Cardiac Centre (medical college)', kind: 'tertiary', caps: { ed: 1, trauma: 2, ct: 1, stroke: 1, pci: 1, obs: 2, nicu: 1, icu: 1, asv: 1, surgery: 1, burns: 1 }, bays: 4, place: L(J4, aS, .55) },
    { id: 'H3', name: 'Private multispeciality (cath lab, CT)', kind: 'private', caps: { ed: 1, trauma: 1, ct: 1, stroke: 1, pci: 1, obs: 1, nicu: 0, icu: 1, asv: 1, surgery: 1 }, bays: 2, place: L(J5, T2, .55) },
  );
  net.stations.push(
    { id: 'S1', name: '108 base — West (Colony side)', place: L(c3W, cJ3, .45), units: ['BLS', 'ALS'] },
    { id: 'S2', name: '108 base — South-East', place: L(T4, J6, .4), units: ['ALS'] },
    { id: 'S3', name: '108 base — North-East', place: L(J5, c1E, .55), units: ['BLS', 'bike'] },
    { id: 'F1', name: 'Fire & rescue station', place: L(c1W, J1, .35), units: ['fire'] },
    { id: 'P1', name: 'Traffic police post', place: L(J2, T2, .5), units: ['police'] },
  );
  net.sites = {
    arterialMid: L(J2, Mk, .5), arterialNearJ: L(Mk, J3, .75), afterJ: L(J3, J4, .12), beforeRed: L(J1, J2, .88), oppCarriageway: L(Mk, J2, .5),
    busStop: L(J1, J2, .55), crossing: L(Mk, J3, .93), construction: L(J3, J4, .55), crossRoad: L(J3, J6, .5), serviceLike: L(J2, T2, .5), c4: L(J4, T4, .4),
    gully1: L(g1, g1a, .6), gully1deep: L(g1a, g1e, .7), gully2: L(g2, g2a, .5), gully2deep: L(g2a, g2e, .8), gully3: L(g3, g3e, .55), colony: L(g1, g2, .5), market: L(g2, Mk, .5),
    tower: L(J3, J6, .35), towerEntrance: L(J3, J6, .35),
  };
  net.colonyMouth = { gully1: L(g1, g1a, .03), gully1deep: L(g1, g1a, .03), gully2: L(g2, g2a, .03), gully2deep: L(g2, g2a, .03), gully3: L(g3, g3e, .03), market: L(g2, Mk, .05) };
  net.signalProgram = 'peak';
  net.labels.push({ x: 0, y: -1200, text: 'ARTERIAL A (6-lane, Tonk Road type)', rot: -Math.PI / 2 }, { x: 950, y: -1200, text: 'ARTERIAL B (4-lane, JLN Marg type)', rot: -Math.PI / 2 }, { x: -650, y: 120, text: 'RESIDENTIAL COLONY', rot: 0 });
  return net;
}

export function buildHighway() {
  const net = makeNet('highway', 'NH-48-type 4-lane highway with town junction (representative)', { city: 'Jaipur–Ajmer corridor type', synthetic: true, decorStyle: 'rural', note: 'Representative 12 km in-map section; hospitals beyond the edges are reached over network-level (off-map) segments.' });
  const N = (x, y, k, e) => node(net, x, y, k, e);
  const w = N(-6000, 0, 'boundary'), u1 = N(-3500, 0, 'uturn', { name: 'Median opening U1' }), sw = N(-900, 0, 'minor', { closedMedian: true, name: 'Service road merge (W)' }), tj = N(0, 0, 'uturn', { name: 'Town junction (median opening)', uturn: true }), se = N(900, 0, 'minor', { closedMedian: true, name: 'Service road merge (E)' }), u3 = N(3500, 0, 'uturn', { name: 'Median opening U3' }), e = N(6000, 0, 'boundary');
  const H = [w, u1, sw, tj, se, u3, e];
  for (let i = 1; i < H.length; i++) road(net, H[i - 1], H[i], 'highway', { name: 'NH — 4-lane divided (Jaipur–Ajmer type)' });
  const tn = N(0, -1500, 'boundary'), town = N(0, -650, 'minor', { name: 'Town market chowk', zebra: true }), ts = N(0, 900, 'boundary');
  road(net, tn, town, 'undivided2', { name: 'Town road (to district HQ)' }); road(net, town, tj, 'undivided2', { name: 'Town road' }); road(net, tj, ts, 'undivided2', { name: 'Village link road' });
  const sv1 = N(-900, 60, 'pass'), sv2 = N(900, 60, 'pass'), svm = N(0, 60, 'minor', { name: 'Service road × village road' });
  road(net, sw, sv1, 'service'); road(net, sv1, svm, 'service', { name: 'Service road (south side)' }); road(net, svm, sv2, 'service', { name: 'Service road (south side)' }); road(net, sv2, se, 'service');
  finalize(net);
  // the village road passes the service road: split is not modelled (village road crosses at junction tj); svm is a T onto service
  const L = (a, b, f, x) => placeOn(net, a, b, f, x);
  net.hospitals.push(
    { id: 'CHC', name: 'Community Health Centre (town; no CT/surgeon at night)', kind: 'chc', caps: { ed: 1, trauma: 0, ct: 0, stroke: 0, pci: 0, obs: 1, nicu: 0, icu: 0, asv: 1, surgery: 0 }, bays: 1, place: L(tn, town, .7) },
    { id: 'DH', name: 'District Hospital (off-map, 22 km via town road)', kind: 'district', caps: { ed: 1, trauma: 1, ct: 1, stroke: 0, pci: 0, obs: 1, nicu: 1, icu: 1, asv: 1, surgery: 1 }, bays: 2, offmap: { exit: linkBetween(net, town, tn), km: 22, speed: 'rural' } },
    { id: 'TC', name: 'Level-I Trauma & Cardiac Centre (off-map, 38 km west)', kind: 'tertiary', caps: { ed: 1, trauma: 2, ct: 1, stroke: 1, pci: 1, obs: 2, nicu: 1, icu: 1, asv: 1, surgery: 1, burns: 1 }, bays: 4, offmap: { exit: linkBetween(net, u1, w), km: 38, speed: 'highway' } },
  );
  net.stations.push(
    { id: 'S-NH', name: 'NHAI highway ambulance (1033) — lay-by at U1', place: L(w, u1, .93), units: ['ALS'] },
    { id: 'S-T', name: '108 base — Town', place: L(tn, town, .55), units: ['BLS'] },
    { id: 'P-NH', name: 'Highway patrol', place: L(u3, se, .1), units: ['police'] },
    { id: 'F-T', name: 'Fire & rescue (town)', place: L(tn, town, .45), units: ['fire'] },
  );
  net.sites = { nearCity: L(tj, se, .5), remote: L(u3, e, .55), remoteWB: L(e, u3, .45), exitRamp: L(sw, tj, .8), opposite: L(se, tj, .5), service: L(sv1, svm, .5), townRoad: L(town, tj, .5), uturnFar: L(se, u3, .7) };
  net.signalProgram = 'offpeak';
  return net;
}

export function buildSemiUrban() {
  const net = makeNet('semiurban', 'Semi-urban town edge (representative)', { city: 'Outer Jaipur settlement type', synthetic: true, decorStyle: 'urban', note: 'Representative settlement with market street, railway level crossing, narrow bridge and unpaved colony roads.' });
  const N = (x, y, k, e) => node(net, x, y, k, e);
  const w = N(-1400, 0, 'boundary'), m0 = N(-500, 0, 'minor', { name: 'Market west end', zebra: true }), j = N(0, 0, 'signal', { name: 'Main chowk (signal)' }), br0 = N(600, 0, 'pass'), br1 = N(700, 0, 'pass', { name: 'Narrow bridge' }), e = N(1400, 0, 'boundary');
  road(net, w, m0, 'undivided2', { name: 'Main road (2-lane)' }); road(net, m0, j, 'market', { name: 'Market street (parking both sides)' }); road(net, j, br0, 'undivided2', { name: 'Main road' }); road(net, br0, br1, 'undivided2', { name: 'Narrow nala bridge (5.2 m)', laneW: 2.6 }); road(net, br1, e, 'undivided2', { name: 'Main road (to district HQ)' });
  const n = N(0, -1100, 'boundary'), rail = N(0, 520, 'rail', { name: 'Railway level crossing (gated)' }), s = N(0, 1100, 'boundary');
  road(net, n, j, 'undivided2', { name: 'North road' }); road(net, j, rail, 'undivided2', { name: 'South road (to hospital side)' }); road(net, rail, s, 'undivided2', { name: 'South road' });
  const c0 = N(-500, 300, 'minor'), c1 = N(-500, 750, 'dead', { name: 'Unmapped settlement' }), c2 = N(-850, 300, 'dead', { name: 'Colony lane end' });
  road(net, m0, c0, 'unpaved', { name: 'Colony road (unpaved, 3.2 m)' }); road(net, c0, c1, 'unpaved', { name: 'Unmapped settlement track' }); road(net, c0, c2, 'gully', { name: 'Gully (2.8 m)', laneW: 1.4 });
  finalize(net);
  const L = (a, b, f, x) => placeOn(net, a, b, f, x);
  net.hospitals.push(
    { id: 'CLN', name: 'Private clinic (no emergency capability)', kind: 'phc', caps: { ed: 0, trauma: 0, ct: 0, stroke: 0, pci: 0, obs: 0, nicu: 0, icu: 0, asv: 0, surgery: 0 }, bays: 1, place: L(j, br0, .3) },
    { id: 'CHC', name: 'Community Health Centre (south of railway)', kind: 'chc', caps: { ed: 1, trauma: 0, ct: 0, stroke: 0, pci: 0, obs: 1, nicu: 0, icu: 0, asv: 1, surgery: 0 }, bays: 1, place: L(rail, s, .5) },
    { id: 'DH', name: 'District Hospital (off-map, 16 km east)', kind: 'district', caps: { ed: 1, trauma: 1, ct: 1, stroke: 0, pci: 0, obs: 1, nicu: 1, icu: 1, asv: 1, surgery: 1 }, bays: 2, offmap: { exit: linkBetween(net, br1, e), km: 16, speed: 'rural' } },
    { id: 'TC', name: 'Tertiary centre, Jaipur (off-map, 34 km north)', kind: 'tertiary', caps: { ed: 1, trauma: 2, ct: 1, stroke: 1, pci: 1, obs: 2, nicu: 1, icu: 1, asv: 1, surgery: 1, burns: 1 }, bays: 4, offmap: { exit: linkBetween(net, j, n), km: 34, speed: 'urban' } },
  );
  net.stations.push({ id: 'S-SU', name: '108 base — beyond railway', place: L(s, rail, .4), units: ['BLS', 'ALS'] }, { id: 'S-N', name: '108 base — north (shared district fleet)', place: L(n, j, .25), units: ['BLS'] });
  net.sites = { market: L(m0, j, .5), settlement: L(c0, c1, .75), colony: L(c0, c2, .7), bridge: L(br1, e, .2), north: L(n, j, .7), main: L(w, m0, .6) };
  net.colonyMouth = { settlement: L(m0, c0, .05), colony: L(c0, c2, .05) };
  net.railGate = { node: rail, cycle: 900, closed: 210, offset: 300 };
  net.signalProgram = 'offpeak';
  return net;
}

export function buildRural(hill = false) {
  const net = makeNet(hill ? 'hill' : 'rural', hill ? 'Hilly tribal settlement (representative)' : 'Rural village cluster (representative)', { city: hill ? 'Aravalli hill settlement type' : 'Rural Rajasthan type', synthetic: true, decorStyle: 'rural', note: 'Representative rural geometry. Feeder vehicles hand over to road ambulances at the paved junction.' });
  const N = (x, y, k, e) => node(net, x, y, k, e);
  const w = N(-2600, 0, 'boundary'), vj = N(0, 0, 'minor', { name: 'Village junction (feeder handover point)' }), e = N(2200, 0, 'boundary');
  road(net, w, vj, 'sh2', { name: 'State highway (2-lane)' }); road(net, vj, e, 'sh2', { name: 'State highway (2-lane)' });
  let prev = vj, firstV = -1, beforeVc = vj; const pts = hill ? [[120, -300], [-80, -600], [160, -900], [-60, -1200], [100, -1450]] : [[0, -500], [0, -1000], [0, -1500]];
  pts.forEach(([x, y], i) => { const id = N(x, y, i === pts.length - 1 ? 'minor' : 'pass', i === pts.length - 1 ? { name: hill ? 'Upper hamlet' : 'Village centre' } : {}); road(net, prev, id, hill ? 'mountain' : 'village', { name: hill ? 'Hill road (single lane, gradient)' : 'Village road (paved, 3.8 m)' }); if (firstV < 0) firstV = id; beforeVc = prev; prev = id; });
  const vc = prev;
  const b0 = N(hill ? 400 : 500, hill ? -1600 : -1500, 'pass', { name: 'Seasonal stream causeway' }), f = N(hill ? 900 : 1300, hill ? -1900 : -1700, 'dead', { name: hill ? 'Tribal hamlet' : 'Farm settlement' });
  road(net, vc, b0, 'unpaved', { name: 'Unpaved track' }); road(net, b0, f, 'unpaved', { name: 'Unpaved track (restricted causeway)', laneW: 1.25 });
  net.areas.push({ kind: 'field', x: -900, y: -800, w: 700, h: 500 }, { kind: 'field', x: 800, y: -600, w: 600, h: 700 }, { kind: 'field', x: -1500, y: 400, w: 900, h: 300 });
  finalize(net);
  const L = (a, b, fr, x) => placeOn(net, a, b, fr, x);
  net.hospitals.push(
    { id: 'PHC', name: 'Primary Health Centre (village junction)', kind: 'phc', caps: { ed: 1, trauma: 0, ct: 0, stroke: 0, pci: 0, obs: 1, nicu: 0, icu: 0, asv: 1, surgery: 0 }, bays: 1, place: L(w, vj, .97) },
    { id: 'CHC', name: 'Community Health Centre (off-map, 14 km)', kind: 'chc', caps: { ed: 1, trauma: 0, ct: 0, stroke: 0, pci: 0, obs: 1, nicu: 0, icu: 0, asv: 1, surgery: 0 }, bays: 1, offmap: { exit: linkBetween(net, vj, e), km: 14, speed: 'rural' } },
    { id: 'DH', name: 'District Hospital (off-map, 42 km)', kind: 'district', caps: { ed: 1, trauma: 1, ct: 1, stroke: 0, pci: 0, obs: 1, nicu: 1, icu: 1, asv: 1, surgery: 1 }, bays: 2, offmap: { exit: linkBetween(net, vj, w), km: 42, speed: 'rural' } },
    { id: 'TC', name: 'Tertiary centre (off-map, 95 km)', kind: 'tertiary', caps: { ed: 1, trauma: 2, ct: 1, stroke: 1, pci: 1, obs: 2, nicu: 1, icu: 1, asv: 1, surgery: 1 }, bays: 4, offmap: { exit: linkBetween(net, vj, w), km: 95, speed: 'highway' } },
  );
  net.stations.push({ id: 'S-R', name: '108 base (shared, 3 km west on SH)', place: L(w, vj, .2), units: ['BLS', 'ALS'] }, { id: 'FD', name: 'Feeder bike-ambulance (village volunteer)', place: L(vj, firstV, .15), units: ['feeder'] });
  net.sites = { village: L(vj, firstV, .5), centre: L(beforeVc, vc, .9), farm: L(b0, f, .7), sh: L(w, vj, .6) };
  net.colonyMouth = { farm: L(vc, b0, .03) };
  net.signalProgram = 'night';
  return net;
}

export const ENVIRONMENTS = {
  urban: { label: 'Jaipur-type urban arterial grid', build: buildUrban },
  highway: { label: 'National highway (NH-48 type)', build: buildHighway },
  semiurban: { label: 'Semi-urban settlement', build: buildSemiUrban },
  rural: { label: 'Rural village cluster', build: () => buildRural(false) },
  hill: { label: 'Hilly / tribal settlement', build: () => buildRural(true) },
};
const cache = new Map();
export function getNet(env) { if (!cache.has(env)) cache.set(env, ENVIRONMENTS[env].build()); return cache.get(env); }
