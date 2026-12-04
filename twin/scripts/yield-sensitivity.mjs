// Sensitivity of the siren-response model to its ASSUMED parameters, on a deterministic corridor fixture:
// a seeded platoon of mixed civilian traffic on urban link 0 (3-lane divided arterial, 10.5 m) with an ambulance closing
// from behind. Metric: ambulance time to cover 300 m, plus encounter outcomes. Same fixture in both paired worlds (they
// must agree: civilian behaviour does not depend on interventions). Usage: node scripts/yield-sensitivity.mjs
import { fixtureWorlds, put, run } from '../tests/traffic-fixtures.mjs';
import { P } from '../params.mjs';
import { u } from '../rng.mjs';

const CLASSES = ['moto', 'moto', 'scooter', 'auto', 'hatch', 'hatch', 'sedan', 'suv', 'lcv', 'citybus'];
function corridor({ yieldP, lateShare, rtScale = 1, awareScale = 1, seed = 7 }) {
  const W = fixtureWorlds({ H: true }); const res = [];
  for (const w of [W.base, W.emx]) {
    w.cfg.yieldP = yieldP;
    for (let i = 0; i < 20; i++) {
      const cls = CLASSES[Math.floor(u(seed, 'cls', i) * CLASSES.length)], lat = 1.2 + u(seed, 'lat', i) * 8, s = 70 + i * 16 + u(seed, 's', i) * 4;
      const v = put(w, cls, 0, s, lat, { v: 6, route: [0, 2] }, 'sens:' + i);
      v.late = u(seed, 'late', i) < lateShare; v.aware *= awareScale;
    }
    const a = put(w, 'ambulance', 0, 20, 2, { v: 10, siren: 1, route: [0, 2] }, 'amb');
    const rt = P('T.yield.rt'), keep = [rt.normal.median, rt.late.median];
    rt.normal.median *= rtScale; rt.late.median *= rtScale;
    let t = null; const s0 = a.s;
    try { for (let k = 0; k < 600 && t == null; k++) { run(w, .2); if (a.link !== 0 || a.s - s0 >= 300) t = w.t; } }
    finally { rt.normal.median = keep[0]; rt.late.median = keep[1]; }
    res.push({ t, enc: w.stats.enc ?? {}, guard: w.stats.guard });
  }
  if (JSON.stringify(res[0]) !== JSON.stringify(res[1])) throw new Error('paired worlds disagree');
  return res[0];
}
const BASE = { yieldP: P('T.yield.p').value, lateShare: P('T.yield.late').value };
const rows = [];
const row = (label, o) => { const r = corridor({ ...BASE, ...o }); rows.push({ label, ...o, t300: r.t, ...r.enc, guard: r.guard }); };
row('reference (registry values)', {});
for (const p of [0, .3, .62, .8, 1]) row(`willingness T.yield.p = ${p}`, { yieldP: p });
for (const l of [0, .2, .5]) row(`late share T.yield.late = ${l}`, { lateShare: l });
for (const k of [.5, 1, 2]) row(`reaction time ×${k}`, { rtScale: k });
for (const k of [.5, 1, 1.5]) row(`awareness range ×${k}`, { awareScale: k });
const cols = ['label', 't300', 'detected', 'attempted', 'declined', 'spaceCreated', 'blocked', 'passed', 'guard'];
console.log('| ' + cols.join(' | ') + ' |\n|' + cols.map(() => '---').join('|') + '|');
for (const r of rows) console.log('| ' + cols.map(c => c === 't300' ? (r.t300 == null ? 'not reached in 120 s' : r.t300.toFixed(1) + ' s') : r[c] ?? 0).join(' | ') + ' |');
