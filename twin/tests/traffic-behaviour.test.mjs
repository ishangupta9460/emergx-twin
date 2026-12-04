// Acceptance tests for queue discharge / gap search, public yielding, and physical invariants.
// Every fixture runs in BOTH paired worlds — Baseline (no interventions) and EmergX with signal priority H on — and asserts
// that civilian behaviour is identical (H changes signal timing only; no fixture here has an ops layer requesting it).
// Geometry: urban directed link 0 (10.5 m, 3-lane divided arterial ending at signal node 1); urban link 28 (3.6 m half of
// an undivided 2-lane road, opposing link 29); semi-urban rail approach 12. Lateral position lat is measured from the
// median / centre line; larger lat = towards the LEFT kerb (left-hand traffic).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureWorlds, put2, obstacle2, checked, forceRed, forceGreen, sigState, DT } from './traffic-fixtures.mjs';

const IV = { H: true };
const both = (W, f) => { f(W.base, 0); f(W.emx, 1); };
const ok = fails => assert.deepEqual(fails, [], fails.slice(0, 3).join('\n'));

// ───────────────────────── 1. rear traffic, gap search, queue discharge ─────────────────────────
test('1a inherited-signal label: follower behind a parked car starts a safe lateral manoeuvre and passes (both worlds)', () => {
  const W = fixtureWorlds(IV);
  const [lb] = put2(W, 'hatch', 0, 75, 2, { parked: 1, leadKind: 'signal' }, 'lead');
  const F = put2(W, 'hatch', 0, 75 - lb.L - .2, 2, { filt: .15, latT: 0 }, 'fol');
  ok(checked(W, 5));
  for (const f of F) assert.ok(f.lat > 2.2, `lateral manoeuvre started (lat ${f.lat.toFixed(2)})`);
  // documented bound: standstill lateral creep (12 % of max lateral speed) to clear the parked car, then pass: ≤ 45 s
  ok(checked(W, 40));
  for (const f of F) assert.ok(f.s - f.L > 75 + 1, `follower passed the obstruction (s=${f.s.toFixed(1)})`);
});

test('1b real red phase: a queued motorcycle filters into upstream space beside the queue but never crosses the stop line', () => {
  const W = fixtureWorlds(IV); const L0 = W.net.links[0];
  both(W, w => forceRed(w, W.net, 0, 60));
  const front = put2(W, 'sedan', 0, L0.len - 7, 2, { route: [0, 2] }, 'q1');
  put2(W, 'sedan', 0, L0.len - 7 - 4.4 - 1.5, 2, { route: [0, 2] }, 'q2');
  const F = put2(W, 'moto', 0, L0.len - 7 - 2 * (4.4 + 1.5), 2, { latT: 0, route: [0, 2] }, 'qf');
  obstacle2(W, { link: 0, s0: L0.len - 40, s1: L0.len - 36, l0: 8.2, l1: 10.5, kind: 'parked vehicle' }); // separate obstruction at the kerb
  const s0 = F[0].s; let maxS = 0;
  ok(checked(W, 45, () => { for (const f of F) maxS = Math.max(maxS, f.s); }));
  for (const f of F) { assert.equal(sigState(f === F[0] ? W.base : W.emx, 1, 0), 'R'); assert.ok(f.lat > 3.1, `moved beside the queue (lat ${f.lat.toFixed(2)})`); }
  assert.ok(maxS > s0 + 3, `advanced into legal upstream space (${(maxS - s0).toFixed(1)} m)`);
  assert.ok(maxS <= L0.len - 6 + F[0].enc + .5, 'stop line respected');
  void front;
});

test('1k crash in the kerb lane: a queued column behind it (two-wheelers bumper to bumper) merges into the flowing lanes', () => {
  const W = fixtureWorlds(IV);
  obstacle2(W, { link: 0, s0: 160, s1: 167, l0: 7, l1: 10.5, kind: 'crash' });
  // the column as observed at t = 5:20 in jaipur-peak-accident seed 42 (link 6): ~0.4 m bumper gaps, lat 9.2-9.9
  const col = [['suv', 159.4, 9.24], ['scooter', 154.4, 9.38], ['suv', 151.9, 9.38], ['moto', 146.9, 9.57], ['scooter', 144.5, 9.6], ['moto', 142.3, 9.75], ['scooter', 139.9, 9.91]];
  const F = col.map(([c, s, lat], i) => put2(W, c, 0, s, lat, { v: 0, latT: 0 }, 'kc' + i));
  // flowing traffic in the inner lanes
  for (let i = 0; i < 6; i++) put2(W, i % 2 ? 'hatch' : 'moto', 0, 60 + i * 18, 2 + (i % 3) * 1.6, { v: 5 }, 'fl' + i);
  ok(checked(W, 90));
  for (const pr of F) for (const f of pr) assert.ok(f.s - f.L > 167, `#${f.id} ${f.cls} got past the crash (s ${f.s.toFixed(1)}, lat ${f.lat.toFixed(2)}, ${f.con}, ${JSON.stringify(f.latInfo?.rejected)})`);
});

test('1c queue discharge after green starts front to rear', () => {
  const W = fixtureWorlds(IV); const L0 = W.net.links[0];
  both(W, w => forceRed(w, W.net, 0, 25));
  const Q = [0, 1, 2, 3, 4].map(k => put2(W, 'sedan', 0, L0.len - 6.5 - k * 6, 2, { route: [0, 2] }, 'd' + k));
  ok(checked(W, 20)); // the queue settles at jam spacing during red
  const start = Q.map(() => null);
  ok(checked(W, 40, () => Q.forEach(([v], k) => { if (start[k] == null && v.v > .5 && sigState(W.base, 1, 0) !== 'R') start[k] = W.base.t; })));
  assert.ok(start.every(t => t != null), 'every queued vehicle moved');
  for (let k = 1; k < start.length; k++) assert.ok(start[k] > start[k - 1], `vehicle ${k} starts after vehicle ${k - 1} (${start.map(t => t.toFixed(1)).join(', ')})`);
  test.diagnostic?.(`discharge start times after green: ${start.map(t => t.toFixed(1)).join(', ')} s`);
});

test('1d fast-closing rear vehicle in the target lane: the follower waits until it is safe', () => {
  const W = fixtureWorlds(IV);
  put2(W, 'hatch', 0, 120, 2, { parked: 1 }, 'p');
  const F = put2(W, 'hatch', 0, 120 - 3.75 - 1, 2, { filt: .15, latT: 0 }, 'f');
  const R = put2(W, 'sedan', 0, 60, 5.25, { v: 15, v0: 15 }, 'r');
  let minAcc = 0, passed = null;
  ok(checked(W, 30, () => { minAcc = Math.min(minAcc, R[0].acc); if (passed == null && R[0].s - R[0].L > F[0].s) passed = W.base.t; }));
  assert.ok(passed != null, 'rear vehicle passed');
  assert.ok(minAcc > -4, `rear vehicle never forced to brake hard (min acc ${minAcc.toFixed(2)})`);
});

test('1e too-narrow opening: a car waits with its reason; a motorcycle uses the narrower gap', () => {
  const W = fixtureWorlds(IV);
  obstacle2(W, { link: 0, s0: 100, s1: 106, l0: 0, l1: 9.4, kind: 'crash' }); // 1.1 m left at the kerb
  const C = put2(W, 'hatch', 0, 80, 5, {}, 'car');
  const M = put2(W, 'moto', 0, 70, 5, {}, 'moto');
  ok(checked(W, 60));
  for (const c of C) { assert.ok(c.s < 100.01, 'car did not pass'); assert.match(c.con, /obstruction|following/); }
  for (const m of M) assert.ok(m.s - m.L > 106, `motorcycle passed through the 1.1 m gap (s=${m.s.toFixed(1)})`);
});

test('1f pedestrian on the crossing blocks the lateral move until the pedestrian has gone', () => {
  const W = fixtureWorlds(IV); const L0 = W.net.links[0];
  both(W, w => forceGreen(w, W.net, 0, 200));
  put2(W, 'hatch', 0, 427, 2, { parked: 1 }, 'p');
  const F = put2(W, 'hatch', 0, 427 - 3.75 - .5, 2, { filt: .15, latT: 0 }, 'f');
  // a pedestrian standing on crossing 0 (link 0, s=428) in the next lane (lat ≈ 5)
  both(W, w => w.peds.push({ id: 900, cx: 0, side: 0, u: L0.width - 5, speed: 0, state: 'cross', comply: true, gap: 3, t0: w.t, waitT: 0, off: 0, x: 0, y: 0 }));
  ok(checked(W, 10));
  for (const f of F) assert.ok(f.lat < 3.2, `held clear of the pedestrian (lat ${f.lat.toFixed(2)})`);
  both(W, w => { w.peds = []; });
  ok(checked(W, 40));
  for (const f of F) assert.ok(f.lat > 3.2 || f.jn || f.link !== 0, 'moved once the pedestrian left');
});

test('1g undivided road: overtaking a parked car waits for the oncoming vehicle', () => {
  const W = fixtureWorlds(IV); const L = W.net.links[28];
  obstacle2(W, { link: 28, s0: 300, s1: 305, l0: 1.2, l1: 3.6, kind: 'parked vehicle' });
  const F = put2(W, 'hatch', 28, 296, 2.2, { filt: .15, latT: 0 }, 'f');
  const O = put2(W, 'sedan', 29, L.len - 420, 1.8, { v: 11, v0: 11 }, 'onc'); // oncoming, 120 m away
  let movedOut = null, oncPassed = null;
  // in link-28 coordinates the oncoming car's rear is at L.len - s + L; it has passed once that is behind the follower
  ok(checked(W, 70, () => { if (movedOut == null && F[0].lat - F[0].W / 2 < 0) movedOut = W.base.t; if (oncPassed == null && L.len - O[0].s + O[0].L < F[0].s - F[0].L) oncPassed = W.base.t; }));
  assert.ok(oncPassed != null && movedOut != null, `oncoming passed (${oncPassed}) and the follower then pulled out (${movedOut})`);
  assert.ok(movedOut >= oncPassed - 1, 'did not enter the opposing half before the oncoming vehicle had passed');
  for (const f of F) assert.ok(f.s - f.L > 305, 'passed the parked car');
});

test('1h full-width blockage stays blocked with a reason and clears once removed', () => {
  const W = fixtureWorlds(IV);
  const [ob, oe] = obstacle2(W, { link: 0, s0: 150, s1: 156, l0: 0, l1: 10.5, kind: 'crash' });
  const C = put2(W, 'sedan', 0, 100, 5, { v: 10 }, 'c');
  ok(checked(W, 30));
  for (const c of C) { assert.ok(c.s < 150.01); assert.equal(c.con, 'obstruction: crash'); }
  ob.on = false; oe.on = false;
  ok(checked(W, 20));
  for (const c of C) assert.ok(c.s - c.L > 156, 'proceeds after the obstruction is removed');
});

test('1i simultaneous claims on one gap are resolved deterministically without contact', () => {
  const W = fixtureWorlds(IV);
  put2(W, 'hatch', 0, 200, 2, { parked: 1 }, 'p1'); put2(W, 'hatch', 0, 200, 8.6, { parked: 1 }, 'p2');
  const A = put2(W, 'hatch', 0, 195, 2, { filt: .15, latT: 0 }, 'a'), B = put2(W, 'hatch', 0, 195, 8.6, { filt: .15, latT: 0 }, 'b');
  ok(checked(W, 80));
  for (const v of [...A, ...B]) assert.ok(v.s - v.L > 201, `#${v.id} got through the middle lane (s=${v.s.toFixed(1)})`);
});

test('1j closed railway gate is binding for civilians and sirens', () => {
  const W = fixtureWorlds(IV, { scn: 'semi-railgate' }); const L = W.net.links[12];
  both(W, w => { const s = w.sig[7]; s.ph = 'closed'; s.closedUntil = w.t + 40; s.nextClose = w.t + 1e4; });
  const C = put2(W, 'sedan', 12, L.len - 60, 1.8, { v: 8 }, 'c');
  const A = put2(W, 'ambulance', 12, L.len - 90, 1.8, { v: 8, siren: 1 }, 'a');
  ok(checked(W, 35));
  for (const v of [...C, ...A]) assert.equal(v.link, 12, 'nobody entered through the closed gate');
  ok(checked(W, 40));
  for (const v of C) assert.ok(v.jn || v.link !== 12, 'crossed after the gate opened');
});

// ───────────────────────── 2. public yielding (identical in both worlds) ─────────────────────────
const enc = w => w.stats.enc ?? {};
test('2a divided arterial: a willing driver moves left, space is verified, the ambulance passes safely', () => {
  const W = fixtureWorlds(IV); both(W, w => { w.cfg.yieldP = 1; });
  const C = put2(W, 'hatch', 0, 80, 2, { v: 8, v0: 9, willYield: true, late: false, aware: 120 }, 'c');
  const A = put2(W, 'ambulance', 0, 30, 2, { v: 12, siren: 1 }, 'a');
  ok(checked(W, 40));
  both(W, w => { const e = enc(w); assert.equal(e.detected, 1); assert.equal(e.attempted, 1); assert.equal(e.spaceCreated, 1); assert.equal(e.passed, 1); assert.equal(e.released, 1); assert.equal(e.blocked, 0); });
  for (const c of C) { assert.equal(c.ys, 0, 'encounter closed'); assert.ok(c.yLast.space && c.yLast.tSpace < c.yLast.t1); assert.ok(c.yLast.lat0 < 2.5 && Math.max(...[c.lat]) > c.yLast.lat0 + .3, `moved LEFT (from ${c.yLast.lat0} to ${c.lat.toFixed(2)})`); }
  void A;
});

test('2b undivided road with a reachable roadside: the civilian keeps left, the ambulance passes', () => {
  const W = fixtureWorlds(IV);
  const C = put2(W, 'hatch', 28, 200, 1.8, { v: 7, v0: 8, willYield: true, late: false, aware: 120 }, 'c');
  const A = put2(W, 'ambulance', 28, 150, 1.8, { v: 10, siren: 1 }, 'a');
  ok(checked(W, 45));
  both(W, w => { assert.equal(enc(w).spaceCreated, 1); assert.equal(enc(w).passed, 1); });
  for (const c of C) assert.ok(c.lat > 1.8 + .3, 'kept left');
  void A;
});

test('2c boxed-in civilian: willing but no feasible manoeuvre ⇒ blocked, success stays zero; siren off ⇒ prompt release', () => {
  const W = fixtureWorlds(IV);
  put2(W, 'hatch', 0, 104.5, 2, { parked: 1 }, 'front'); put2(W, 'suv', 0, 100.5, 4.1, { parked: 1 }, 'side1'); put2(W, 'citybus', 0, 109, 6.6, { parked: 1 }, 'side2');
  put2(W, 'truck', 0, 104, 9.2, { parked: 1 }, 'side3');
  const C = put2(W, 'hatch', 0, 100, 2, { willYield: true, late: false, aware: 120 }, 'c');
  const A = put2(W, 'ambulance', 0, 80, 2, { siren: 1, stopUntil: 1e9 }, 'a');
  ok(checked(W, 15));
  both(W, w => { const e = enc(w); assert.equal(e.attempted, 1); assert.equal(e.spaceCreated, 0); assert.equal(e.blocked, 1); assert.equal(w.stats.yields, 0); });
  for (const a of A) a.siren = 0;
  ok(checked(W, 1));
  for (const c of C) { assert.notEqual(c.ys, 2, 'released promptly'); assert.equal(c.yLast.why, 'siren off'); }
  both(W, w => assert.equal(enc(w).released, 1));
});

test('2d junction: the ambulance waits at red for crossing traffic and a pedestrian, then crosses once at low speed', () => {
  const W = fixtureWorlds(IV); const L0 = W.net.links[0], L25 = W.net.links[25];
  both(W, w => forceRed(w, W.net, 0, 120)); // approach 25 green next (cycle order 0 → 25)
  both(W, w => forceGreen(w, W.net, 25, 120));
  const A = put2(W, 'ambulance', 0, L0.len - 30, 2, { v: 6, siren: 1, route: [0, 2] }, 'a');
  const X = put2(W, 'sedan', 25, L25.len - 60, 2, { v: 10, v0: 10, route: [25, 23], willYield: false }, 'x'); // unwilling: does not stop
  both(W, w => w.peds.push({ id: 901, cx: 1, side: 0, u: 10.5 + 3 + 2, speed: 0, state: 'cross', comply: true, gap: 3, t0: w.t, waitT: 0, off: 0, x: 0, y: 0 }));
  let enteredAt = null, xClearAt = null;
  ok(checked(W, 25, () => { if (enteredAt == null && A[0].jn) enteredAt = W.base.t; if (xClearAt == null && X[0].link === 23) xClearAt = W.base.t; }));
  assert.equal(enteredAt, null, 'ambulance waits while a pedestrian stands on its exit crossing');
  for (const a of A) assert.match(a.con, /pedestrian|cross traffic|red/);
  both(W, w => { w.peds = []; });
  ok(checked(W, 30, () => { if (enteredAt == null && A[0].jn) enteredAt = W.base.t; }));
  assert.ok(xClearAt != null && enteredAt != null && enteredAt > xClearAt - 1, `entered (${enteredAt}) only after the crossing car cleared (${xClearAt})`);
  both(W, w => assert.equal(w.stats.sirenRedCross, 1, 'counted once, at actual entry'));
});

test('2h red signal: a yielding front-row driver edges onto the crossing apron (never into the box); a camera-fearing one stays at the stop line unless the EmergX yield beacon (O) is lit', () => {
  const W = fixtureWorlds(IV); const L0 = W.net.links[0];
  both(W, w => forceRed(w, W.net, 0, 200));
  const brave = put2(W, 'hatch', 0, L0.len - 6.5, 2, { willYield: true, late: false, aware: 120, rlvd: false, route: [0, 2] }, 'b');
  const shy = put2(W, 'hatch', 0, L0.len - 6.5, 6, { willYield: true, late: false, aware: 120, rlvd: true, route: [0, 2] }, 's');
  put2(W, 'ambulance', 0, L0.len - 60, 4, { siren: 1, stopUntil: 1e9 }, 'a');
  const beacon = w => { w.sig[1].beacon = w.t; }; // EmergX world only: what ops sets when intervention O is on
  ok(checked(W, 20, () => beacon(W.emx), { identical: false }));
  for (const b of brave) assert.ok(b.s > L0.len - 6.5 + 3 && b.s <= L0.len, `edged onto the apron (s ${b.s.toFixed(1)} of ${L0.len.toFixed(1)})`);
  assert.ok(shy[0].s < L0.len - 6 + shy[0].enc + .3, 'Baseline: camera-fearing driver held at the stop line');
  assert.ok(shy[1].s > L0.len - 6.5 + 3, 'EmergX with the beacon: the same driver edges forward');
  assert.equal(enc(W.base).cameraHesitant, 1); assert.equal(enc(W.emx).cameraHesitant ?? 0, 0);
});

test('2e civilian on the next link detects the siren on the ambulance\'s projected path; turning away releases it', () => {
  const W = fixtureWorlds(IV); const L0 = W.net.links[0];
  both(W, w => forceGreen(w, W.net, 0, 200));
  const C = put2(W, 'hatch', 2, 25, 9, { v: 0, stopUntil: 1e9, willYield: true, late: false, aware: 120 }, 'c');
  const A = put2(W, 'ambulance', 0, L0.len - 60, 9, { v: 0, stopUntil: 1e9, siren: 1, route: [0, 2] }, 'a');
  ok(checked(W, 1));
  for (const a of A) assert.equal(a.link, 0);
  both(W, w => assert.equal(enc(w).detected, 1, 'detected via the projected path'));
  for (const a of A) { a.route = [0, 24]; a.mv = null; } // re-routed: turns left instead
  ok(checked(W, 1));
  for (const c of C) { assert.equal(c.ys, 4); assert.equal(c.yLast.why, 'ambulance turned away'); }
});

test('2f unwilling and late drivers; multiple sirens; a siren-off repositioning vehicle is not yielded to', () => {
  const W = fixtureWorlds(IV);
  const U = put2(W, 'hatch', 0, 150, 2, { stopUntil: 1e9, willYield: false, aware: 200 }, 'u');
  const Lt = put2(W, 'hatch', 0, 150, 5.5, { stopUntil: 1e9, willYield: true, late: true, aware: 200 }, 'l');
  put2(W, 'ambulance', 0, 60, 8.5, { siren: 1, stopUntil: 1e9 }, 'far');
  put2(W, 'ambulance', 0, 30, 8.5, { siren: 0, stopUntil: 1e9 }, 'repos'); // siren off: not an emergency run
  ok(checked(W, 15));
  both(W, w => { const e = enc(w); assert.equal(e.detected, 2); assert.equal(e.declined, 1); assert.equal(e.late, 1); });
  for (const u of U) assert.equal(u.ys, 3);
  for (const l of Lt) assert.ok(l.yEnc.tAttempt - l.yEnc.t0 >= 2.5 - DT, 'late recogniser reacted ≥ 2.5 s after detection');
  // a second siren much closer takes precedence
  put2(W, 'ambulance', 0, 135, 8.5, { siren: 1, stopUntil: 1e9 }, 'near');
  ok(checked(W, 1));
  both(W, w => assert.equal(enc(w).superseded, 2));
  for (const l of Lt) assert.equal(W.base.veh.find(x => x.id === l.yAmb)?.s ?? W.emx.veh.find(x => x.id === l.yAmb).s, 135);
});

test('2g continuous pull-aside into a free roadside slot; competing claims; safe rejoin', async () => {
  const { pullAside } = await import('../traffic.mjs');
  const W = fixtureWorlds(IV);
  const P1 = put2(W, 'hatch', 28, 200, 1.8, { stopUntil: 6 }, 'p1'), P2 = put2(W, 'hatch', 28, 200 - 3.75 - .5, 1.8, { stopUntil: 6 }, 'p2');
  const r1 = [pullAside(W.base, W.net, P1[0], 'test', 10), pullAside(W.emx, W.net, P1[1], 'test', 10)];
  assert.deepEqual(r1, [true, true]);
  // the second car's roadside slot overlaps the first one's: its claim is refused (deterministically, in both worlds)
  assert.deepEqual([pullAside(W.base, W.net, P2[0], 'test', 10), pullAside(W.emx, W.net, P2[1], 'test', 10)], [false, false]);
  let maxStep = 0, prev = P1[0].lat;
  ok(checked(W, 12, () => { maxStep = Math.max(maxStep, Math.abs(P1[0].lat - prev)); prev = P1[0].lat; }));
  assert.ok(maxStep < .25, `continuous lateral motion (max ${maxStep.toFixed(3)} m per step)`);
  for (const p of P1) assert.ok(p.aside > 0, 'reached the roadside');
  ok(checked(W, 20));
  for (const p of P1) assert.ok(!p.aside && p.lat <= W.net.links[28].width - p.W / 2, 'rejoined the carriageway');
});
