// Scenario regression matrix for the micro twin (paired worlds: Baseline vs EmergX, common random numbers).
// Every LIBRARY scenario (enumerated from code) × seeds 42, 1, 640 with ALL interventions; parity runs with NO
// interventions (worlds must stay identical); targeted single-intervention runs (E, F, H, N); generated scenarios with
// fixed seeds. Configured warm-up is used. A run continues until BOTH primary missions reach treatment, or stops at the
// simulation HORIZON (recorded with the last milestone and the ambulance's blocking reason), or is killed at the
// wall-clock limit (recorded as WALL_TIMEOUT). Outputs:
//   docs/audit/SCENARIO_TEST_MATRIX.csv  one row per run (both worlds as columns)
//   docs/audit/regression-results.json   full records
// Usage: node scripts/twin-regression.mjs [--quick] [--workers N] [--horizon S] [--wall MIN] [--only id,id]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const here = fileURLToPath(import.meta.url);
const ROOT = new URL('..', import.meta.url);

if (isMainThread) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const quick = process.argv.includes('--quick');
  const horizon = +arg('--horizon', quick ? 900 : 5400), wallMin = +arg('--wall', 40);
  const nW = +arg('--workers', Math.max(1, os.cpus().length - 1));
  const only = arg('--only', '') ? new Set(arg('--only').split(',')) : null;
  const { LIBRARY } = await import(new URL('scenarios.mjs', ROOT));
  const { INTERVENTIONS } = await import(new URL('ops.mjs', ROOT));
  const ALL = Object.keys(INTERVENTIONS), SEEDS = quick ? [42] : [42, 1, 640];
  const lib = LIBRARY.filter(s => !only || only.has(s.id));
  const jobs = [];
  for (const s of lib) for (const seed of SEEDS) jobs.push({ scn: s.id, seed, cfg: 'all', ivs: ALL, horizon });
  for (const s of lib) jobs.push({ scn: s.id, seed: 42, cfg: 'none (parity)', ivs: [], horizon: Math.min(horizon, 900), parity: true });
  if (!quick && !only) {
    const tgt = { E: ['jaipur-peak-accident', 'junction-gridlock'], F: ['gully-cardiac', 'market-lane', 'rural-snake'], H: ['jaipur-peak-accident', 'junction-gridlock', 'stemi-cross-road'], N: ['jaipur-peak-accident', 'fleet-stress'] };
    for (const [k, ids] of Object.entries(tgt)) for (const id of ids) jobs.push({ scn: id, seed: 42, cfg: 'only-' + k, ivs: [k], horizon });
    for (const g of [101, 202, 303]) jobs.push({ scn: 'gen:' + g, seed: g, cfg: 'all', ivs: ALL, horizon });
  }
  console.log(`${jobs.length} runs on ${nW} workers · horizon ${horizon} s simulated · wall limit ${wallMin} min per run`);
  const out = []; let next = 0, done = 0; const t0 = Date.now();
  await new Promise(res => {
    const spawn = () => {
      if (next >= jobs.length) return;
      const job = jobs[next++], started = Date.now();
      const wk = new Worker(here, { workerData: job }); let got = false;
      const kill = setTimeout(() => wk.terminate(), wallMin * 60000);
      wk.on('message', r => { got = true; out.push(r); });
      wk.on('error', e => { got = true; out.push(row0(job, 'FAIL', 'exception: ' + e.message)); });
      wk.on('exit', () => {
        clearTimeout(kill);
        if (!got) out.push(row0(job, 'WALL_TIMEOUT', `killed after ${wallMin} min wall clock`));
        const r = out.at(-1); r.wallMin = +((Date.now() - started) / 60000).toFixed(1); done++;
        console.log(`[${done}/${jobs.length}] ${r.status.padEnd(12)} ${r.scenario} s${r.seed} ${r.config} ${r.issues ?? ''} (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
        if (done >= jobs.length) res(); else spawn();
      });
    };
    for (let i = 0; i < nW; i++) spawn();
  });
  out.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.config.localeCompare(b.config) || a.seed - b.seed);
  const dir = new URL('docs/audit/', ROOT); mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('regression-results.json', dir), JSON.stringify({ horizon, wallMin, generated: new Date().toISOString(), runs: out }, null, 1));
  const W = ['lastMs', 'arrive', 'treat', 'blockReason', 'guard', 'guardMax', 'overlaps', 'deadlocks', 'deadlockUnresolved', 'aside', 'encDetected', 'encAttempted', 'encSpace', 'encBlocked', 'encDeclined', 'encPassed', 'sirenRedCross', 'civDelay', 'civSpeed', 'tripsDone', 'maxQueue'];
  const cols = ['scenario', 'family', 'config', 'seed', 'status', 'horizon', 'simT', 'msPerStep', 'wallMin', 'conservationOk', 'teleported', 'validateErrors', 'parityIdentical', ...W.map(k => 'base_' + k), ...W.map(k => 'emx_' + k), 'issues'];
  const q = v => v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  const flat = r => ({ ...r, ...Object.fromEntries(W.flatMap(k => [['base_' + k, r.base?.[k]], ['emx_' + k, r.emx?.[k]]])) });
  writeFileSync(new URL('SCENARIO_TEST_MATRIX.csv', dir), [cols.join(','), ...out.map(flat).map(r => cols.map(c => q(r[c])).join(','))].join('\n') + '\n');
  const tally = out.reduce((a, r) => (a[r.status] = (a[r.status] ?? 0) + 1, a), {});
  console.log('summary', JSON.stringify(tally));
  function row0(job, status, issues) { return { scenario: job.scn, config: job.cfg, seed: job.seed, horizon: job.horizon, status, issues }; }
} else {
  const { pair, stepWorld, primary, conservation, worldSummary } = await import(new URL('world.mjs', ROOT));
  const { byId, generate } = await import(new URL('scenarios.mjs', ROOT));
  const { validateMission, missionMetrics, MS_LABEL } = await import(new URL('ops.mjs', ROOT));
  const { getNet } = await import(new URL('network.mjs', ROOT));
  const { overlaps } = await import(new URL('tests/traffic-fixtures.mjs', ROOT));
  const j = workerData, scn = j.scn.startsWith('gen:') ? generate(+j.scn.slice(4)) : byId(j.scn);
  const ivs = Object.fromEntries(j.ivs.map(k => [k, true]));
  const r = { scenario: j.scn, family: scn.family, config: j.cfg, seed: j.seed, horizon: j.horizon };
  const issues = [];
  try {
    const { base, emx } = pair(scn, j.seed, ivs); const net = getNet(base.env);
    const tEnd = base.t + j.horizon, errs = new Set(); let steps = 0, parity = true; const ov = [0, 0], maxQ = [0, 0];
    const sig = w => w.veh.map(v => `${v.id}:${v.link}:${v.s.toFixed(4)}:${v.lat.toFixed(4)}`).join('|');
    const t0 = performance.now();
    while (base.t < tEnd) {
      stepWorld(base); stepWorld(emx); steps++;
      if (steps % 50 === 0) {
        [base, emx].forEach((w, k) => { for (const m of w.ops.missions) for (const e of validateMission(m, w.t)) errs.add(`${k ? 'E' : 'B'}:${m.primary ? 'P' : m.id}:${e}`); ov[k] += overlaps(w, net).length; maxQ[k] = Math.max(maxQ[k], w.series.at(-1)?.q ?? 0); });
        if (j.parity && parity && sig(base) !== sig(emx)) parity = false;
        if (!j.parity && primary(base)?.ms.treat && primary(emx)?.ms.treat) break;
      }
    }
    r.msPerStep = +((performance.now() - t0) / steps / 2).toFixed(2); r.simT = Math.round(base.t);
    const per = (w, k) => {
      const m = primary(w), mm = m ? missionMetrics(m) : {}, st = w.stats, e = st.enc ?? {}, sm = worldSummary(w);
      let last = null; for (const [key, x] of Object.entries(m?.ms ?? {})) { const t = x.t1 ?? x.t0; if (last == null || t >= last.t) last = { key, t }; }
      const amb = m?.veh != null ? w.veh.find(v => v.id === m.veh) : null;
      return {
        lastMs: last ? MS_LABEL[last.key] ?? last.key : '', arrive: mm.arrive != null ? Math.round(mm.arrive) : null, treat: mm.treat != null ? Math.round(mm.treat) : null,
        blockReason: m?.ms.treat ? '' : amb ? `${amb.con} @ ${net.links[amb.link].name ?? amb.link}` : `phase ${m?.phase}`,
        guard: st.guard, guardMax: +(st.guardMax ?? 0).toFixed(2), overlaps: ov[k], deadlocks: st.deadlocks, deadlockUnresolved: st.deadlockUnresolved, aside: st.removed.aside,
        encDetected: e.detected ?? 0, encAttempted: e.attempted ?? 0, encSpace: e.spaceCreated ?? 0, encBlocked: e.blocked ?? 0, encDeclined: e.declined ?? 0, encPassed: e.passed ?? 0, sirenRedCross: st.sirenRedCross ?? 0,
        civDelay: +sm.civDelay.toFixed(1), civSpeed: +sm.civSpeed.toFixed(1), tripsDone: st.exited, maxQueue: maxQ[k], guardLog: (st.guardLog ?? []).slice(0, 5),
      };
    };
    r.base = per(base, 0); r.emx = per(emx, 1);
    r.validateErrors = errs.size; if (errs.size) issues.push('timestamps: ' + [...errs].slice(0, 3).join('; '));
    r.conservationOk = conservation(base).ok && conservation(emx).ok; if (!r.conservationOk) issues.push('conservation');
    r.teleported = base.stats.removed.teleport + emx.stats.removed.teleport; if (r.teleported) issues.push('teleport');
    if (j.parity) { r.parityIdentical = parity; if (!parity) issues.push('parity: worlds diverged with no intervention'); }
    if (r.base.overlaps + r.emx.overlaps) issues.push(`overlap samples ${r.base.overlaps}/${r.emx.overlaps}`);
    if (r.base.guard + r.emx.guard) issues.push(`guard ${r.base.guard}/${r.emx.guard} (max ${r.base.guardMax}/${r.emx.guardMax} m)`);
    const fail = errs.size || !r.conservationOk || r.teleported || (j.parity && !parity);
    const horizonHit = !j.parity && (r.base.treat == null || r.emx.treat == null);
    if (horizonHit) issues.push(`HORIZON: base last "${r.base.lastMs}" (${r.base.blockReason}); emx last "${r.emx.lastMs}" (${r.emx.blockReason})`);
    if (r.base.deadlockUnresolved + r.emx.deadlockUnresolved) issues.push(`unresolved wait-for cycles ${r.base.deadlockUnresolved}/${r.emx.deadlockUnresolved}`);
    r.status = fail ? 'FAIL' : horizonHit ? 'HORIZON' : (r.base.guard + r.emx.guard + r.base.overlaps + r.emx.overlaps + r.base.deadlockUnresolved + r.emx.deadlockUnresolved) ? 'PARTIAL' : 'PASS';
  } catch (e) { r.status = 'FAIL'; issues.push('exception: ' + (e.stack ?? e).toString().split('\n').slice(0, 3).join(' ')); }
  r.issues = issues.join(' | ');
  parentPort.postMessage(r);
}
