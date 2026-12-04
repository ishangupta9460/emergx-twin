import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, stepWorld, pair, primary, conservation, forecastStaging } from '../world.mjs';
import { validateMission, delayTotals } from '../ops.mjs';
import { getNet, linkPos } from '../network.mjs';
import { sigState } from '../traffic.mjs';
import { LIBRARY, byId, generate, ALL_IV } from '../scenarios.mjs';
import { PARAMS, SOURCES, CLASS_LABEL, P } from '../params.mjs';
import { runBatch, journey, validation } from '../meso.mjs';

const quick = (id, o = {}) => ({ ...byId(id), warmup: 6, ...o });
const sig = w => JSON.stringify(w.veh.map(v => [v.id, v.link, +v.s.toFixed(6), +v.lat.toFixed(6), +v.v.toFixed(6)]));
const civSig = w => JSON.stringify(w.veh.filter(v => !v.emerg).map(v => [v.id, v.link, +v.s.toFixed(6), +v.lat.toFixed(6), +v.v.toFixed(6)]));
const steps = (w, n) => { for (let i = 0; i < n; i++) stepWorld(w); return w; };

test('same seed ⇒ identical trajectories (determinism)', () => {
  const a = steps(buildWorld(quick('jaipur-peak-accident'), 5), 60), b = steps(buildWorld(quick('jaipur-peak-accident'), 5), 60);
  assert.equal(sig(a), sig(b));
});

test('interventions off ⇒ baseline and EmergX worlds stay identical (common random numbers)', () => {
  const { base, emx } = pair(quick('jaipur-peak-accident', { tOcc: 1 }), 9, {});
  for (let i = 0; i < 400; i++) { stepWorld(base); stepWorld(emx); }
  assert.equal(sig(base), sig(emx));
  assert.deepEqual(primary(base).ms, primary(emx).ms);
});

test('interventions on ⇒ worlds may diverge, but only after EmergX acts', () => {
  const { base, emx } = pair(quick('jaipur-peak-accident', { tOcc: 1 }), 9, ALL_IV);
  // civilian traffic identical at t=0; EmergX may only add its (physically driving) repositioned unit
  assert.equal(civSig(base), civSig(emx), 'identical at t=0');
  assert.ok(emx.veh.filter(v => v.emerg).length - base.veh.filter(v => v.emerg).length <= 1);
});

test('snapshot (structuredClone) resumes exactly — playback/scrubbing independence', () => {
  const a = buildWorld(quick('jaipur-peak-accident'), 3); steps(a, 40);
  const snap = structuredClone(a); steps(a, 40); steps(snap, 40);
  assert.equal(sig(a), sig(snap));
});

test('left-hand traffic: vehicles on a northbound divided link are west of the median', () => {
  const w = steps(buildWorld(quick('jaipur-peak-accident'), 4), 20), net = getNet('urban');
  let n = 0;
  for (const v of w.veh) {
    const L = net.links[v.link]; if (v.jn || !L.divided || Math.abs(L.ux) > .1) continue;
    const [x] = linkPos(net, v.link, v.s, v.lat), roadX = (L.x0 + L.x1) / 2 - L.nx * 0; // A road centre-line x
    if (L.uy < 0) { assert.ok(x < net.nodes[L.from].x + .01, `northbound vehicle ${v.id} on the right`); n++; }
    else { assert.ok(x > net.nodes[L.from].x - .01, `southbound vehicle ${v.id} on the right`); n++; }
    void roadX;
  }
  assert.ok(n > 50);
});

test('vehicles never overlap on the same link (beyond a counted correction tolerance)', () => {
  const w = steps(buildWorld(quick('jaipur-peak-accident'), 2), 150), net = getNet('urban');
  const by = {}; for (const v of w.veh) if (!v.jn) (by[v.link] ??= []).push(v);
  let overl = 0, n = 0;
  for (const k in by) { const a = by[k].sort((p, q) => p.s - q.s); for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length && a[j].s - a[j].L < a[i].s; j++) { n++; if (Math.abs(a[i].lat - a[j].lat) < (a[i].W + a[j].W) / 2 - .15) overl++; } }
  assert.ok(overl <= Math.max(2, w.veh.length * .005), `${overl} overlapping pairs`);
  void net; void n;
});

test('signal safety: never two approaches green/amber at once at a split-phase junction', () => {
  const w = buildWorld(quick('jaipur-peak-accident'), 6), net = getNet('urban');
  for (let i = 0; i < 600; i++) {
    stepWorld(w);
    for (const id in w.sig) { const n = net.nodes[id]; if (n.kind !== 'signal') continue; const on = n.approaches.filter(a => sigState(w, n.id, a) !== 'R').length; assert.ok(on <= 1, `node ${n.name} has ${on} non-red approaches`); }
  }
});

test('every parameter has provenance, a known source and a class; unknown ids throw', () => {
  for (const p of PARAMS) {
    assert.ok(SOURCES[p.source], `${p.id} cites unknown source ${p.source}`);
    assert.ok(CLASS_LABEL[p.cls], `${p.id} has no evidence class`);
    for (const k of ['name', 'units', 'quality', 'calib', 'unc']) assert.ok(p[k] != null, `${p.id} missing ${k}`);
  }
  assert.throws(() => P('NOT.A.PARAM'), /provenance/);
  for (const s of Object.values(SOURCES)) assert.ok(s.url === null ? s.note : /^(https?:\/\/|\.\.\/)/.test(s.url), s.title);
});

test('batch engine: no interventions ⇒ zero paired difference; deterministic', () => {
  const r = runBatch({ n: 2000, seed: 4, ivs: {} });
  for (const k in r.metrics) assert.equal(r.metrics[k].diff.median, 0);
  assert.deepEqual(journey(4, 17, ALL_IV), journey(4, 17, ALL_IV));
});

test('batch engine: calibration targets reproduced within tolerance', () => {
  const v = validation({ n: 20000 });
  const mae = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
  assert.ok(mae(v.assign.model, v.assign.observed) < 6, 'assignment bins');
  assert.ok(mae(v.response.model, v.response.observed) < 7, 'scene-arrival bins');
});

test('every library scenario and a generated one build and step', () => {
  for (const s of [...LIBRARY, generate(123), generate(456)]) {
    const w = buildWorld({ ...s, warmup: 2 }, 1);
    steps(w, 10);
    assert.ok(primary(w), s.id);
  }
});

// ───────── audit regression tests (P0) ─────────
test('P0-A: no vehicle is deleted to relieve congestion; vehicle conservation holds', () => {
  const w = buildWorld(quick('market-lane'), 11); steps(w, 1500);
  const c = conservation(w);
  assert.ok(c.ok, JSON.stringify(c));
  assert.equal(w.stats.removed.teleport, 0);
});

test('P0-B/P0-D: milestones never end before they start or in the future; order and notification target are valid', () => {
  const { base, emx } = pair(quick('jaipur-peak-accident', { traffic: 'light', tOcc: 1 }), 21, ALL_IV);
  for (let i = 0; i < 6000; i++) {
    stepWorld(base); stepWorld(emx);
    if (i % 250 === 0) for (const w of [base, emx]) for (const m of w.ops.missions) assert.deepEqual(validateMission(m, w.t), [], `${w.label} ${m.id} t=${w.t}`);
  }
  const m = primary(base);
  assert.ok(m.recogModelled > 0 && m.ms.callinit.t0 - m.ms.occur.t0 >= m.recogModelled - 0.2 - 1e-6, 'full recognition interval simulated');
});

test('P0-C: fleet staging point comes from a static forecast, independent of the incident; unit starts at its station', () => {
  const net = getNet('urban');
  const a = forecastStaging(net), b = forecastStaging(net);
  assert.deepEqual(a, b);
  const { emx } = pair(quick('jaipur-peak-accident'), 3, { N: true }), { emx: emx2 } = pair(quick('arterial-two-lanes'), 3, { N: true });
  const u1 = emx.ops.units.find(x => x.state === 'repositioning'), u2 = emx2.ops.units.find(x => x.state === 'repositioning');
  if (u1) { const v = emx.veh.find(x => x.id === u1.veh); assert.equal(v.link, u1.repos.from.link); assert.deepEqual(u1.repos.target, a); }
  if (u2) assert.deepEqual(u2.repos.target, a);
});

test('delay accounting does not double-count overlapping intervals', () => {
  const m = { del: [{ cat: 'Crew walking', t0: 0, t1: 100, dur: 100 }, { cat: 'Access limitation', t0: 50, t1: 150, dur: 100 }, { cat: 'Necessary clinical assessment', t0: 140, t1: 200, dur: 60 }], drive: {} };
  const t = delayTotals(m);
  const sum = Object.entries(t).filter(([k]) => !['Free-flow travel', 'Network-level travel'].includes(k)).reduce((a, [, v]) => a + v, 0);
  assert.equal(sum, 200);
  assert.equal(t._overlap, 60);
  assert.equal(t['Necessary clinical assessment'], 60);
});

test('P0-E: feeder patient vehicle is its own class, distinct from the motorcycle first responder', async () => {
  const dims = P('T.dims'), v0 = P('T.v0');
  assert.ok(dims.feederVeh && dims.feederVeh[1] > dims.bikeResponder[1], 'feeder is wider (stretcher sidecar)');
  assert.ok(v0.feederVeh[0] < v0.bikeResponder[0], 'feeder is slower when carrying a patient');
  const { unitClass } = await import('../ops.mjs');
  assert.equal(unitClass('feeder'), 'feederVeh'); assert.equal(unitClass('bike'), 'bikeResponder');
  assert.equal(P('E.feeder.load').type, 'lognormal');
});

test('P0-F: interventions the batch engine cannot represent are reported as unsupported, not zero', async () => {
  const { ablation, BATCH_SUPPORT } = await import('../meso.mjs');
  const a = ablation({ n: 200 });
  for (const k of Object.keys(BATCH_SUPPORT)) if (!BATCH_SUPPORT[k]) assert.equal(a[k].unsupported, true, k);
  assert.equal(BATCH_SUPPORT.C, 0); assert.equal(BATCH_SUPPORT.N, 0);
});

test('worlds stay snapshot-able (structuredClone) throughout the pre-call interval and the mission', () => {
  const { base, emx } = pair(quick('jaipur-peak-accident', { tOcc: 1 }), 4, ALL_IV);
  for (let i = 0; i < 1500; i++) { stepWorld(base); stepWorld(emx); if (i % 50 === 0) { structuredClone(base); structuredClone(emx); } }
  // a clone resumed from mid-pre-call reproduces the original
  const c = structuredClone(base); for (let i = 0; i < 200; i++) { stepWorld(base); stepWorld(c); }
  assert.equal(sig(base), sig(c));
});
