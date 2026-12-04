// Journey-level (mesoscopic) engine for batch statistics: 100 – 1,000,000 paired journeys.
// Uses the SAME parameter registry as the microscopic twin. Each journey draws every random quantity once from
// its own stream in a fixed order (common random numbers), then evaluates the baseline and the EmergX variant on
// those draws, so differences come only from intervention mechanisms. Intervention effects use a separate stream.
import { P } from './params.mjs';
import { hash, next, quantile, pickWeighted } from './rng.mjs';

const PATH_MIX = { trauma: .34, cardiac: .12, resp: .1, maternal: .14, stroke: .05, seizure: .06, abdominal: .07, unconscious: .05, poison: .03, snake: .02, arrest: .02 };
const COMPLEX = { trauma: .45, cardiac: 1, stroke: 1, arrest: .3, unconscious: .4, poison: .3, maternal: .15, resp: .1, seizure: .05, abdominal: .2, snake: .2 }; // P(needs capability not universal) — ASSUMED
const SPEED_KEY = { urban: 'urban', rural: 'rural', highway: 'highway' };
export const STAGES = ['Call handling', 'Location search', 'Dispatch & readiness', 'Signal delay', 'Driving', 'On scene', 'Transport', 'Handover', 'Diagnosis', 'Referral & transfer'];

export function journey(seed, i, ivs, opt = {}) {
  const o = { r: hash(seed, 'J', i) }, x = { r: hash(seed, 'JX', i) };
  const U = () => next(o), XU = () => next(x);
  const area = opt.area && opt.area !== 'mix' ? opt.area : pickWeighted(P('M.area.mix'), U());
  const path = opt.path && opt.path !== 'mix' ? opt.path : pickWeighted(PATH_MIX, U());
  const traffic = opt.traffic && opt.traffic !== 'mix' ? opt.traffic : area === 'urban' ? pickWeighted({ free: .1, light: .2, moderate: .3, peak: .3, severe: .1 }, U()) : pickWeighted({ free: .3, light: .4, moderate: .25, peak: .05 }, U());
  const D = d => quantile(d, U()), XD = d => quantile(d, XU());
  // shared draws (identical for both arms)
  const assign = D(P('E.call.assign')), split = P('E.call.split');
  const locBad = U(), locSearch = D(P('E.loc.search'));
  const dups = D(P('E.dup')), dupH = D(P('E.dup.handle'));
  const ack = D(P('E.ack')), prep = D(P('E.prep')), equipU = U(), equipDelay = D(P('E.equipment.delay'));
  const nearer = U() < .6; // ≥2 free units (ASSUMED utilisation)
  const distDraw = D(P('M.dist')[area]), dist = (opt.distKm ?? distDraw) * 1000; // draw always consumed (keeps CRN order)
  const speed = D(P('E.offmap.speed')[SPEED_KEY[area]]) / P('M.congestion')[traffic];
  const sigPerKm = area === 'urban' ? D(P('M.signals')) : area === 'highway' ? .05 : .1;
  const nSig = Math.round(dist / 1000 * sigPerKm);
  let sigDelay = 0; for (let k = 0; k < Math.min(nSig, 30); k++) sigDelay += D(P('M.sigdelay')) * (traffic === 'peak' || traffic === 'severe' ? 1.3 : traffic === 'free' ? .5 : 1);
  const crewOut = D(P('E.crew.out')), walk = D(P('E.walk')), accessU = U();
  const access = accessU < (area === 'urban' ? .28 : .15) ? 'lane' : accessU < (area === 'urban' ? .4 : .18) ? 'building' : 'road';
  const accessWalk = access === 'lane' ? 60 + 160 * U() : access === 'building' ? 40 : 15 + 25 * U();
  const gate = access === 'building' ? D(P('E.gate')) : 0, floors = access === 'building' ? Math.floor(1 + U() * 12) : 0, liftWait = D(P('E.elevator').wait);
  const assess = quantile({ type: 'lognormal', median: P('E.assess')[path] ?? 300, sigma: .4 }, U());
  const stab = quantile({ type: 'lognormal', median: P('E.stabilize')[path] ?? 240, sigma: .4 }, U());
  const load = D(P('E.load')), select = D(P('E.hosp.select'));
  const hospDist = (area === 'urban' ? 5 + 6 * U() : area === 'highway' ? 20 + 25 * U() : 12 + 25 * U()) * 1000, hospSpeed = D(P('E.offmap.speed')[SPEED_KEY[area]]) / Math.sqrt(P('M.congestion')[traffic]);
  const needsSpecial = U() < (COMPLEX[path] ?? .2), capableU = U();
  const handover = D(P('E.handover')), dx = quantile({ type: 'lognormal', median: P('E.dx')[path] ?? 900, sigma: .45 }, U());
  const accept = D(P('E.referral.accept')), iftDist = (area === 'urban' ? 4 + 6 * U() : 25 + 30 * U()) * 1000, iftSpeed = D(P('E.offmap.speed')[area === 'urban' ? 'urban' : 'highway']);
  const recog = quantile({ type: 'lognormal', median: P('E.recognition')[path] ?? 600, sigma: .8 }, U());
  // intervention-effect draws (separate stream; drawn in fixed order regardless of which are on)
  const xA = XD(P('X.A.info')), xAo = XD(P('X.overhead')), xD = XD(P('X.D.dist')), xE = XD(P('X.E.route')), xH = XD(P('X.H.sig')), xG = XD(P('X.G.search'));
  const xJ = XD(P('X.J.handover')), xL = XD(P('X.L.handover')), xK = XD(P('X.K.accept')), xDx = XD(P('E.dx.prenotified'));

  const run = iv => {
    const on = k => !!iv[k], seg = {};
    // call handling: info + location part of the fitted assignment time shrink under A; data entry overhead added
    const infoShare = split.info + split.location;
    let call = on('A') ? assign * (1 - infoShare) + assign * infoShare * xA + xAo : assign;
    if (on('B')) call = Math.max(5, call - dups * dupH / P('E.operators').value * P('X.B.dup').value); // duplicate-call queueing is already inside the fitted baseline
    seg['Call handling'] = call;
    seg['Location search'] = locBad < (on('A') ? P('X.A.loc').value : P('E.loc.uncertain').value) ? locSearch : 0;
    const equipP = on('M') ? P('X.M.ready').value : P('E.equipment.missing').value;
    seg['Dispatch & readiness'] = ack + prep + (equipU < equipP ? equipDelay : 0);
    const d = dist * (on('D') && nearer ? xD : 1);
    seg['Driving'] = d / speed * (on('E') && (traffic === 'peak' || traffic === 'severe') ? xE : 1);
    seg['Signal delay'] = sigDelay * (d / dist) * (on('H') ? xH : 1);
    let scene = crewOut + accessWalk * 2 / walk + assess + stab + load;
    if (access === 'lane') scene += (on('F') ? 0 : 90 * accessU / .28);
    if (access === 'building') scene += gate * (on('G') ? xG : 1) + liftWait + floors * 3.5 + floors * 3.5;
    scene += on('I') ? 0 : select;
    seg['On scene'] = scene;
    const capable = on('I') || !needsSpecial || capableU < P('E.base.capable').value;
    seg['Transport'] = hospDist / hospSpeed;
    seg['Handover'] = handover * (on('J') ? xJ : 1) * (on('L') ? xL : 1);
    seg['Diagnosis'] = dx * (on('J') ? xDx : 1);
    seg['Referral & transfer'] = capable ? 0 : accept * (on('K') ? xK : 1) + iftDist / iftSpeed + handover * .6;
    const response = seg['Call handling'] + seg['Location search'] + seg['Dispatch & readiness'] + seg['Signal delay'] + seg['Driving'];
    const toHosp = response + seg['On scene'] + seg['Transport'];
    const definitive = toHosp + seg['Handover'] + seg['Diagnosis'] + seg['Referral & transfer'];
    return { assign: call, response, toHosp, definitive, occurToDefinitive: recog + definitive, seg, capable };
  };
  return { area, path, traffic, access, base: run({}), emx: run(ivs) };
}

export function summarize(xs) {
  const a = Float64Array.from(xs).sort(), n = a.length, q = p => a[Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))))];
  let s = 0; for (const v of a) s += v;
  return { n, mean: s / n, p10: q(.1), p25: q(.25), median: q(.5), p75: q(.75), p90: q(.9), p95: q(.95) };
}
// bootstrap CI of the median paired difference (shortcut: 200 resamples on ≤20k subsample; upgrade to BCa if needed)
export function bootCI(diffs, seed = 1) {
  const m = Math.min(diffs.length, 20000), o = { r: hash('boot', seed) }, meds = [];
  for (let b = 0; b < 200; b++) { const s = new Float64Array(m); for (let i = 0; i < m; i++) s[i] = diffs[Math.floor(next(o) * diffs.length)]; s.sort(); meds.push(s[m >> 1]); }
  meds.sort((x, y) => x - y); return [meds[5], meds[194]];
}
export function runBatch({ n = 1000, seed = 7, ivs = {}, opt = {}, onProgress } = {}) {
  const metrics = ['assign', 'response', 'toHosp', 'definitive'];
  const B = Object.fromEntries(metrics.map(k => [k, new Float64Array(n)])), E = Object.fromEntries(metrics.map(k => [k, new Float64Array(n)]));
  const segB = {}, segE = {}; for (const s of STAGES) { segB[s] = 0; segE[s] = 0; }
  const thr = P('E.threshold'); let inB = 0, inE = 0, transfersB = 0, transfersE = 0;
  for (let i = 0; i < n; i++) {
    const j = journey(seed, i, ivs, opt);
    for (const k of metrics) { B[k][i] = j.base[k]; E[k][i] = j.emx[k]; }
    for (const s of STAGES) { segB[s] += j.base.seg[s]; segE[s] += j.emx.seg[s]; }
    const t = (j.area === 'urban' ? thr.urban : thr.rural) * 60; if (j.base.response <= t) inB++; if (j.emx.response <= t) inE++;
    if (!j.base.capable) transfersB++; if (!j.emx.capable) transfersE++;
    if (onProgress && i % 20000 === 0 && i) onProgress(i / n);
  }
  const out = { n, metrics: {}, stages: {}, compliance: { base: inB / n, emx: inE / n }, transfers: { base: transfersB / n, emx: transfersE / n } };
  for (const k of metrics) { const d = new Float64Array(n); for (let i = 0; i < n; i++) d[i] = E[k][i] - B[k][i]; let better = 0; for (let i = 0; i < n; i++) if (d[i] < 0) better++; out.metrics[k] = { base: summarize(B[k]), emx: summarize(E[k]), diff: summarize(d), ci: bootCI(d, seed), better: better / n, hist: { base: hist(B[k], k === 'definitive' || k === 'toHosp' ? 600 : 240), emx: hist(E[k], k === 'definitive' || k === 'toHosp' ? 600 : 240) } }; }
  for (const s of STAGES) out.stages[s] = { base: segB[s] / n, emx: segE[s] / n };
  return out;
}
function hist(a, w = 240) { const bins = new Array(30).fill(0); for (const v of a) bins[Math.min(29, Math.floor(v / w))]++; return { w, bins }; } // 30 bins: 4-min (to 2 h) or 10-min (to 5 h)
// Shared intervention support spec: which interventions each engine represents. The batch (journey) engine has no
// mechanism for C (capability-matched hospital choice beyond the pathway) or N (pre-event fleet positioning), so they are
// reported as UNSUPPORTED rather than as a zero effect.
export const BATCH_SUPPORT = { A: 1, B: 1, C: 0, D: 1, E: 1, F: 1, G: 1, H: 1, I: 1, J: 1, K: 1, L: 1, M: 1, N: 0, O: 0 };
export function ablation({ n = 5000, seed = 7, opt = {} } = {}) {
  const res = {}; for (const k of Object.keys(BATCH_SUPPORT)) { if (!BATCH_SUPPORT[k]) { res[k] = { unsupported: true }; continue; } const r = runBatch({ n, seed, ivs: { [k]: true }, opt }); res[k] = { response: r.metrics.response.diff.median, definitive: r.metrics.definitive.diff.median }; }
  return res;
}
// validation against published aggregates (baseline arm only)
export function validation({ n = 50000, seed = 11 } = {}) {
  const asg = [], resp = [], rjU = [], rjR = [];
  for (let i = 0; i < n; i++) { const j = journey(seed, i, {}, {}); asg.push(j.base.assign / 60); resp.push(j.base.response / 60); if (j.area === 'urban') rjU.push(j.base.response / 60); else rjR.push(j.base.response / 60); }
  const bins = (a, edges) => { const c = new Array(edges.length + 1).fill(0); for (const v of a) { let k = 0; while (k < edges.length && v >= edges[k]) k++; c[k]++; } return c.map(x => 100 * x / a.length); };
  return {
    assign: { model: bins(asg, [2, 5, 10, 20]), observed: [63, 23, 8, 3, 3], labels: ['<2', '2–5', '5–10', '10–20', '>20'], source: 'CAG-TN 2021, Exhibit 3.15' },
    response: { model: bins(resp, [5, 10, 20, 30]), observed: [5, 26, 23, 24, 22], labels: ['<5', '5–10', '10–20', '20–30', '>30'], source: 'CAG-TN 2021, Exhibit 3.16' },
    missed20: { model: 100 * resp.filter(v => v > 20).length / n, observed: 46, source: 'CAG-TN 2021 §3.3.5.3' },
    rjUrban: { model: 100 * rjU.filter(v => v <= 20).length / rjU.length, observed: [67.8, 79.0], source: 'CAG-RJ Table 3.8 (2017–22 range, urban 20-min threshold)' },
    rjRural: { model: 100 * rjR.filter(v => v <= 30).length / rjR.length, observed: [78.9, 86.2], source: 'CAG-RJ Table 3.8 (2017–22 range, rural 30-min threshold)' },
  };
}
