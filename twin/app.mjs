// EmergX Twin — application controller. Two worlds (existing system vs EmergX) built from one warmed-up state
// step in lock-step on a fixed 0.2 s clock; playback speed changes only how many steps run per animation frame.
import { pair, stepWorld, primary, worldSummary, DT, conservation } from './world.mjs';
import { getNet, linkPos, ENVIRONMENTS } from './network.mjs';
import { Renderer } from './render.mjs';
import { CLS, sigState, sigCountdown, ENC_KEYS } from './traffic.mjs';
import { MILESTONES, MS_LABEL, DELAY_CATS, INTERVENTIONS, PATHWAYS, delayTotals, stageLabel, missionMetrics } from './ops.mjs';
import { LIBRARY, FAMILIES, byId, DEFAULT_SCENARIO, generate, ALL_IV } from './scenarios.mjs';
import { PARAMS, SOURCES, CLASS_LABEL, used, P } from './params.mjs';
import { line, bars, histo, compare, COL } from './charts.mjs';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmss = s => s == null || !isFinite(s) ? '—' : `${s < 0 ? '−' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')}`;
const mins = s => s == null ? '—' : (s / 60).toFixed(1) + ' min';
const SPEEDS = [.25, .5, 1, 2, 5, 10, 20, 50];
const IV_DESC = {
  A: 'Structured caller questions + GPS/what3words-style location capture. Shortens information collection; reduces unverified locations. Adds data-entry overhead.',
  B: 'Clusters repeat calls about the same incident so operators are freed sooner.', C: 'Sends ALS when the pathway needs it instead of the nearest unit of any type.',
  D: 'Chooses the unit by live road ETA instead of straight-line/base proximity.', E: 'Routes on live link speeds and re-routes every 40 s.',
  F: 'Knows lane widths and parking: stages a 4-wheeler at the lane mouth and sends a bike responder in.', G: 'Shares gate, tower and lift details before arrival; speeds entry and extraction.',
  H: 'Requests priority at signals within 260 m; truncates conflicting green only after minimum green + pedestrian clearance; hold capped at 35 s.',
  I: 'Selects a hospital that can actually treat the pathway, using live bay status.', J: 'Pre-notifies the receiving team so handover and diagnostics start sooner.',
  K: 'Coordinates referral acceptance when a transfer is needed.', L: 'Structured digital patient passport shortens handover.', M: 'Readiness checks cut equipment/fuel/crew problems at departure.', O: 'Connected signal heads within 150 m of the siren flash a yield cue and log a red-light-camera fine waiver, so front-row drivers edge onto the crossing apron instead of freezing. Driver behaviour is otherwise identical in both worlds.', N: 'Moves ONE idle unit toward the predicted demand hotspot (no extra vehicles).',
};
const KEY_MS = ['callinit', 'assign', 'depart', 'arrive', 'contact', 'load', 'departh', 'arriveh', 'hoend', 'treat'];

// ───────────── state ─────────────
const S = { scn: byId(DEFAULT_SCENARIO), seed: 42, ivs: { ...ALL_IV }, base: null, emx: null, snaps: [], playing: false, speed: 2, view: 'split', follow: true, acc: 0, last: 0, sel: null, tab: 'mission', busy: false, logFilter: new Set(['ms', 'decision', 'signal']), maxT: 3600, lagUntil: 0 };
globalThis.__S = S; // debugging / automated-test hook
const RB = new Renderer($('#vpB canvas')), RE = new Renderer($('#vpE canvas'));
const views = [['base', RB, $('#vpB')], ['emx', RE, $('#vpE')]];
RB.follow = RE.follow = true; // each map has its own camera and follows its own world's ambulance
const SNAP_EVERY = 20; // s

// ───────────── worlds ─────────────
function loading(on, text = 'Building paired worlds…', stop = false) { $('#loading').hidden = !on; $('#loadingText').textContent = text; $('#loadingStop').hidden = !stop; }
function build() {
  S.playing = false; updPlay(); loading(true, `Warming up traffic for “${S.scn.title}”… (both worlds start from the same state)`);
  setTimeout(() => {
    const t0 = performance.now();
    const { base, emx } = pair(S.scn, S.seed, S.ivs);
    S.base = base; S.emx = emx; S.snaps = []; snap(); S.acc = 0; S.sel = null; S.maxT = 3600;
    const net = getNet(base.env);
    for (const [, R] of views) { R.resize(); const m = primary(base); if (m.pos) { const [x, y] = linkPos(net, m.pos.link, m.pos.s, 0); R.cam.x = x; R.cam.y = y; R.cam.z = 3.2; } else R.fit(net); }
    loading(false); renderPanels(true); renderIV(); toast(`Built in ${((performance.now() - t0) / 1000).toFixed(1)} s · ${base.veh.length} vehicles per world · seed ${S.seed}`);
  }, 40);
}
function snap() { S.snaps.push({ t: S.base.t, b: structuredClone(S.base), e: structuredClone(S.emx) }); if (S.snaps.length > 220) S.snaps.splice(1, 1); }
function stepBoth() {
  stepWorld(S.base); stepWorld(S.emx);
  if (S.base.tick % Math.round(SNAP_EVERY / DT) === 0) snap();
  if (S.base.t > S.maxT - 300) S.maxT += 1800;
}
async function seek(t) {
  if (S.show) { setSpeed(S.show.speed); S.show = null; }
  if (S.busy || !S.base) return; S.busy = true; const wasPlaying = S.playing; S.playing = false; updPlay();
  t = Math.max(0, t); let sn = null; for (const s of S.snaps) if (s.t <= t + 1e-6) sn = s;
  if (!sn || (S.base.t <= t && S.base.t >= sn.t)) sn = null;
  if (sn) { S.base = structuredClone(sn.b); S.emx = structuredClone(sn.e); }
  loading(true, `Seeking to ${mmss(t)}…`);
  while (S.base.t < t - 1e-6) { const tEnd = performance.now() + 40; while (S.base.t < t - 1e-6 && performance.now() < tEnd) stepBoth(); loading(true, `Seeking to ${mmss(t)}… ${mmss(S.base.t)}`); await frame0(); }
  loading(false); S.acc = 0; S.busy = false; renderPanels(true); if (wasPlaying) { S.playing = true; updPlay(); }
}
// Earliest scheduled timer of the primary missions (for the countdown only; the run itself stops on the milestone).
function nextDue(w) {
  let t = Infinity;
  for (const m of w.ops.missions) if (m.primary) {
    for (const p of m.pend ?? []) t = Math.min(t, p[0]);
    for (const k of ['tCall', 'crewOutEnd', 'selEnd', 'selParEnd', 'fAssess', 'fLoad', 'xferEnd']) if (m[k] > w.t) t = Math.min(t, m[k]);
  }
  return t;
}
const PRE_ROLL = 6, POST_ROLL = 5; // s of simulated time shown before / after the event
// Jump to the next milestone in either world: run headless to it, rewind (deterministically, from a snapshot) to a few
// seconds before it, centre both maps on the patient's mission and play the event at 1x, pausing just after it.
async function nextEvent() {
  if (S.busy) { S.cancel = true; return; }
  if (!S.base) return;
  // clicked again while an event is being replayed: that event counts as seen — finish it headless, then look further
  let wasPlaying = S.playing;
  if (S.show) { wasPlaying = S.show.wasPlaying; setSpeed(S.show.speed); const until = S.show.until; S.show = null; while (S.base.t < until - 1e-6) stepBoth(); }
  S.busy = true; S.cancel = false; S.playing = false; updPlay();
  const nB = S.base.msN || 0, nE = S.emx.msN || 0, t0 = S.base.t, tLim = t0 + 3600;
  const start = { t: t0, b: structuredClone(S.base), e: structuredClone(S.emx) };
  const hit = () => (S.base.msN || 0) > nB || (S.emx.msN || 0) > nE;
  try {
    while (S.base.t < tLim && !hit() && !S.cancel) {
      const tEnd = performance.now() + 150; // long work slices: the jump is CPU-bound, frames only update the countdown
      while (performance.now() < tEnd && S.base.t < tLim && !hit()) stepBoth();
      const due = Math.min(nextDue(S.base), nextDue(S.emx));
      loading(true, `Jumping to the next event… ${mmss(S.base.t)}${isFinite(due) ? ` → ${mmss(due)}` : ''}`, true);
      await frame0();
    }
    if (!hit()) { toast(S.cancel ? `Stopped at ${mmss(S.base.t)}` : `No milestone within the next hour of simulated time. Paused at ${mmss(S.base.t)}`); return; }
    const tHit = S.base.t, ev = w => w.log.filter(l => l.kind === 'ms' && !l.quiet && l.t > t0 - 1e-9);
    const evB = ev(S.base), evE = ev(S.emx);
    // rewind to just before the event so it plays out on screen (same seed => identical replay)
    const tPre = Math.max(t0, tHit - PRE_ROLL);
    let sn = start; for (const x of S.snaps) if (x.t <= tPre + 1e-6 && x.t > sn.t) sn = x;
    S.snaps = S.snaps.filter(x => x.t <= tPre + 1e-6);
    S.base = structuredClone(sn.b); S.emx = structuredClone(sn.e);
    while (S.base.t < tPre - 1e-6) stepBoth();
    for (const [k, R] of views) { const p = focusPoint(S[k]); if (p) { R.cam.x = p[0]; R.cam.y = p[1]; R.cam.z = Math.max(R.cam.z, 2.6); } }
    const line = [...evE.map(l => 'EmergX: ' + l.text), ...evB.map(l => 'Existing: ' + l.text)].slice(0, 3).join(' · ');
    banner(`Replaying from ${mmss(S.base.t)} at 1× — event at ${mmss(tHit)}: ${line}`);
    S.lastEvent = { t: tHit, text: line };
    S.show = { until: tHit + POST_ROLL, speed: S.speed, wasPlaying }; setSpeed(1); S.playing = true;
  } finally { loading(false); S.busy = false; S.acc = 0; updPlay(); renderPanels(true); }
}
function setSpeed(v) { S.speed = v; $$('#speeds button').forEach(x => x.classList.toggle('on', +x.dataset.s === v)); }
function banner(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; el.classList.add('event'); clearTimeout(toast.h); toast.h = setTimeout(() => { el.hidden = true; el.classList.remove('event'); }, 9000); }
// rAF alone never fires in a background tab; the timeout keeps long runs moving
const frame0 = () => new Promise(r => { requestAnimationFrame(r); setTimeout(r, 50); });

// ───────────── main loop ─────────────
function loop(now) {
  const dt = Math.min(.1, (now - (S.last || now)) / 1000); S.last = now;
  if (S.base && S.playing && !S.busy) {
    S.acc += dt * S.speed; const tEnd = performance.now() + 30; let n = 0;
    while (S.acc >= DT) { stepBoth(); S.acc -= DT; n++; if (S.show && S.base.t >= S.show.until) { S.playing = S.show.wasPlaying; setSpeed(S.show.speed); S.show = null; S.acc = 0; updPlay(); break; } /* back to the speed and play / pause state of before the click */ if (performance.now() > tEnd) { if (S.acc > DT * 3) { S.acc = DT; S.lagUntil = now + 1500; } break; } }
  }
  // while seeking / running to a milestone, redraw twice a second so the CPU goes to stepping
  if (S.base && !(S.busy && now - (S.busyDraw ?? 0) < 500)) {
    S.busyDraw = now;
    const alpha = Math.min(1, S.acc / DT), rt = now / 1000;
    for (const [k, R, el] of views) { if (el.offsetParent === null) continue; const w = S[k]; if (R.follow) follow(R, w); R.selected = S.sel?.world === k || S.view !== 'split' ? S.sel : S.sel; R.draw(w, S.playing ? alpha : 1, rt); }
    hud(); scrub();
    if (now - (S.panelT ?? 0) > 280) { S.panelT = now; renderPanels(); }
    $('#lag').hidden = now > S.lagUntil;
  }
  requestAnimationFrame(loop);
}
function focusPoint(w) {
  const m = primary(w); if (!m) return null; const net = getNet(w.env);
  const a = m.veh != null ? w.veh.find(v => v.id === m.veh) : null;
  if (a) return [a.x, a.y]; if (m.crew) return m.crew.pts[0]; if (m.pos) return linkPos(net, m.pos.link, m.pos.s, 0); return null;
}
function follow(R, w) { const p = focusPoint(w); if (!p) return; R.cam.x += (p[0] - R.cam.x) * .12; R.cam.y += (p[1] - R.cam.y) * .12; }
function hud() {
  const tb = S.base.t, hr = (S.base.cfg.hour ?? 18) * 3600 + tb; $('#clock').textContent = `${String(Math.floor(hr / 3600) % 24).padStart(2, '0')}:${String(Math.floor(hr / 60) % 60).padStart(2, '0')}:${String(Math.floor(hr % 60)).padStart(2, '0')}`;
  $('#simT').textContent = `t = ${mmss(tb)} · ${S.speed}×`;
  for (const [k, , el] of views) {
    const w = S[k], m = primary(w), c = m.ms.callinit?.t0, arr = m.ms.arrive?.t1 ?? m.ms.arrive?.t0;
    const resp = c == null ? null : (arr ?? w.t) - c;
    el.querySelector('[data-k=resp]').textContent = c == null ? '—' : mmss(resp);
    el.querySelector('[data-k=resp]').style.color = arr != null ? (k === 'emx' ? 'var(--emx)' : 'var(--base)') : '#f8fafc';
    el.querySelector('[data-k=stage]').textContent = stageLabel(m);
    const a = m.veh != null ? w.veh.find(v => v.id === m.veh) : null;
    const unit = m.unit ? w.ops.units.find(x => x.id === m.unit) : null;
    el.querySelector('[data-k=sub]').textContent = c == null ? `Emergency at ${mmss(m.tOcc ?? 0)}; awaiting call` : `${arr != null ? 'Response time (call → arrival)' : 'Since call'} · ${unit ? unit.id + ' (' + unit.type + ')' : 'no unit yet'}${m.hosp ? ' · → ' + m.hosp : ''}${a ? ' · ' + (a.v * 3.6).toFixed(0) + ' km/h' : ''}`;
    const why = el.querySelector('[data-k=why]');
    if (a && a.siren && a.v < 2.5 && a.con && a.con !== 'free flow') { why.className = 'why'; why.textContent = '⚠ ' + a.con; } else if (a && a.siren && a.v >= 2.5) { why.className = 'why ok'; why.textContent = `▶ ${a.con === 'free flow' ? 'clear road' : a.con} · ${(a.v * 3.6).toFixed(0)} km/h`; } else why.textContent = '';
  }
}
function scrub() {
  const c = $('#scrub'), r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  if (c.width !== (r.width * d | 0)) { c.width = r.width * d | 0; c.height = r.height * d | 0; }
  const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height);
  const W = r.width, H = r.height, X = t => 10 + t / S.maxT * (W - 20);
  g.fillStyle = '#0d1430'; g.fillRect(10, 6, W - 20, H - 12);
  g.fillStyle = 'rgba(56,189,248,.18)'; g.fillRect(10, 6, X(S.base.t) - 10, H - 12);
  for (const s of S.snaps) { g.fillStyle = '#1e293b'; g.fillRect(X(s.t), H - 8, 1, 3); }
  g.font = '10px Inter,sans-serif';
  for (let t = 0; t <= S.maxT; t += 600) { g.fillStyle = '#64748b'; g.fillText(mmss(t), X(t) + 2, H - 9); }
  for (const [k, y, col] of [['base', 9, COL.base], ['emx', 21, COL.emx]]) for (const l of S[k].log) if (l.kind === 'ms') { g.fillStyle = col; g.fillRect(X(l.t) - 1, y, 2, 9); }
  g.fillStyle = '#f8fafc'; g.fillRect(X(S.base.t) - 1, 2, 2, H - 4);
}
$('#scrub').onclick = e => { const r = e.target.getBoundingClientRect(); seek((e.clientX - r.left - 10) / (r.width - 20) * S.maxT); };

// ───────────── side panels ─────────────
function renderPanels(force) {
  if (!S.base) return;
  const t = S.tab;
  if (t === 'mission') pMission(); else if (t === 'delays') pDelays(); else if (t === 'traffic') pTraffic(); else if (t === 'inspect') pInspect(); else if (t === 'log' && (force || !S.logHover)) pLog();
}
function cell(v, ref) { return `<td class="n">${v == null ? '—' : mmss(v)}</td>`; }
function pMission() {
  const mb = primary(S.base), me = primary(S.emx), o = mb.ms.callinit?.t0 ?? Infinity;
  const at = (m, k) => { const r = m.ms[k], c = m.ms.callinit?.t0; return r && c != null ? (r.t1 ?? r.t0) - c : null; }; void o;
  const mB = missionMetrics(mb), mE = missionMetrics(me);
  const card = (cls, label, m, mm) => `<div class="card ${cls}"><div class="k">${label}</div><div class="v">${mm.arrive != null ? mmss(mm.arrive) : '…'}</div><div class="s">call → arrival${mm.arriveh != null ? ` · call → hospital ${mmss(mm.arriveh)}` : ''}</div><div class="s mut">${esc(stageLabel(m))}</div></div>`;
  let rows = '';
  for (const k of KEY_MS) { const b = at(mb, k), e = at(me, k); const d = b != null && e != null ? e - b : null; rows += `<tr><td>${esc(MS_LABEL[k])}</td>${cell(b)}${cell(e)}<td class="n ${d == null ? '' : d < -1 ? 'pos' : d > 1 ? 'neg' : 'mut'}">${d == null ? '' : (d > 0 ? '+' : '') + mmss(d)}</td></tr>`; }
  const scn = S.scn, net = getNet(S.base.env);
  const decs = [...me.decisions.filter(d => d.iv).slice(-6)].reverse();
  $('#t-mission').innerHTML = `
    <h2>${esc(scn.title)}</h2><div class="note">${esc(scn.desc ?? '')}<br><span class="mut">${esc(net.label)} · ${esc(PATHWAYS[mb.path]?.label ?? mb.path)} · ${esc(S.base.cfg.traffic)} traffic · ${esc(S.base.cfg.weather)} · seed ${S.seed}</span></div>
    <h3>Live race</h3><div class="cards">${card('base', 'Existing system', mb, mB)}${card('emx', 'EmergX', me, mE)}</div>
    <h3>Milestones (time since the call)</h3>
    <table><tr><th>Milestone</th><th style="text-align:right;color:var(--base)">Existing</th><th style="text-align:right;color:var(--emx)">EmergX</th><th style="text-align:right">Δ</th></tr>${rows}</table>
    <h3>What EmergX did differently</h3>${decs.length ? decs.map(d => `<div class="small" style="margin:4px 0"><span class="badge b-fitted">${d.iv}</span> <span class="mut">${mmss(d.t)}</span> ${esc(d.text)}</div>`).join('') : '<div class="note">No intervention decisions yet.</div>'}
    <div class="note" style="margin-top:12px">Outcome is not predetermined: both worlds share the same random draws (seed ${S.seed}); differences arise only from the enabled mechanisms. Try another seed — EmergX can lose (e.g. data-entry overhead, priority truncation limits).</div>`;
}
function pDelays() {
  const mb = primary(S.base), me = primary(S.emx), tb = delayTotals(mb), te = delayTotals(me);
  const cats = [...new Set([...Object.keys(tb), ...Object.keys(te)])].filter(c => (tb[c] ?? 0) + (te[c] ?? 0) > 1).sort((a, b) => ((te[b] ?? 0) + (tb[b] ?? 0)) - ((te[a] ?? 0) + (tb[a] ?? 0)));
  const segs = [...mb.del.map(d => ({ ...d, w: 'b' })), ...me.del.map(d => ({ ...d, w: 'e' }))].sort((a, b) => a.t0 - b.t0);
  const live = (w) => { const m = primary(w), a = m.veh != null ? w.veh.find(v => v.id === m.veh) : null; return a && m.driveSeg ? `${esc(m.driveSeg.cause ?? a.con)}` : a ? esc(a.con) : '—'; };
  $('#t-delays').innerHTML = `<h2>Delay explanation</h2><div class="note">Every 0.2 s of lost ambulance time is attributed to exactly one cause (vs. free-flow at the same location). Necessary clinical time is shown separately from avoidable delay. Click a row to jump there.</div>
    <div class="key"><span><i style="background:var(--base)"></i>Existing</span><span><i style="background:var(--emx)"></i>EmergX</span></div>
    <canvas class="chart tall" id="cDel" style="height:${Math.max(160, cats.length * 24 + 10)}px"></canvas>
    <div class="cards"><div class="card base"><div class="k">Ambulance now</div><div class="s">${live(S.base)}</div></div><div class="card emx"><div class="k">Ambulance now</div><div class="s">${live(S.emx)}</div></div></div>
    <h3>Delay segments</h3><div class="log">${segs.slice(-120).map(d => `<div class="row" data-t="${d.t0}"><span class="t">${mmss(d.t0)}</span><span class="dot ${d.w}"></span><span><b>${esc(d.cat)}</b> ${mmss(d.dur)}${DELAY_CATS[d.cat]?.nec ? ' <span class="badge b-standard">necessary</span>' : ''}<br><span class="mut">${esc(d.why)}</span></span></div>`).join('') || '<div class="note">No delays recorded yet.</div>'}</div>`;
  bars($('#cDel'), cats.map(c => ({ label: c, base: tb[c] ?? 0, emx: te[c] ?? 0 })), { fmt: v => mmss(v) });
  $$('#t-delays .row').forEach(r => r.onclick = () => seek(+r.dataset.t));
}
// wait-for cycles still in place (members still flagged and present), per world, with camera jump / inspect
function dlTable() {
  const rows = [];
  for (const [k, w, lab] of [['base', S.base, 'Existing'], ['emx', S.emx, 'EmergX']]) {
    const by = new Map(w.veh.map(v => [v.id, v]));
    for (const c of (w.stats.dlList ?? []).filter(c => !c.freed && c.ids.some(i => by.get(i)?.dl))) rows.push(`<tr><td>${lab}</td><td>${mmss(c.t)}</td><td>${esc(c.kind)} · ${c.ids.length} vehicles · ${esc(c.road)}</td><td><button class="small dlgo" data-w="${k}" data-x="${c.x}" data-y="${c.y}" data-id="${c.ids[0]}">Jump camera</button></td></tr>`);
  }
  return `<h3>Unresolved wait-for cycles now</h3>${rows.length ? `<table><tr><th>World</th><th>Since</th><th>What</th><th></th></tr>${rows.join('')}</table>` : '<div class="note">None at the moment.</div>'}`;
}
function jumpTo(k, x, y, id) {
  for (const [kk, R] of views) if (kk === k || S.linked) { R.follow = false; R.cam.x = x; R.cam.y = y; R.cam.z = Math.max(R.cam.z, 4); }
  updFollow(); if (S.view !== 'split' && S.view !== k) document.querySelector(`#viewSeg button[data-v="${k}"]`).click();
  S.sel = { type: 'veh', id, world: k }; document.querySelector('.tabs button[data-t="inspect"]').click(); renderPanels(true);
}
function pTraffic() {
  const sb = S.base.series, se = S.emx.series, A = (s, f) => s.map(x => [x.t, f(x)]);
  const sum = w => worldSummary(w), b = sum(S.base), e = sum(S.emx);
  const row = (l, vb, ve, fmt = x => x, better = 'lower') => { const d = ve - vb; const good = better === 'lower' ? d < 0 : d > 0; return `<tr><td>${l}</td><td class="n">${fmt(vb)}</td><td class="n">${fmt(ve)}</td><td class="n ${Math.abs(d) < 1e-9 ? 'mut' : good ? 'pos' : 'neg'}">${d > 0 ? '+' : ''}${fmt(d)}</td></tr>`; };
  const pr = w => Object.values(w.sig).reduce((a, s) => a + (s.prioLog?.filter(p => p.event === 'request').length ?? 0), 0);
  const cb = conservation(S.base), ce = conservation(S.emx), st = k => [S.base.stats[k], S.emx.stats[k]];
  $('#t-traffic').innerHTML = `<h2>Traffic & civilian impact</h2><div class="key"><span><i style="background:var(--base)"></i>Existing</span><span><i style="background:var(--emx)"></i>EmergX</span></div>
    <h3>Ambulance speed (km/h)</h3><canvas class="chart" id="cAmb"></canvas>
    <h3>Mean civilian speed (km/h)</h3><canvas class="chart" id="cCiv"></canvas>
    <h3>Vehicles queued at signals</h3><canvas class="chart" id="cQ"></canvas>
    <h3>Civilian impact (this run so far)</h3>
    <table><tr><th></th><th style="text-align:right;color:var(--base)">Existing</th><th style="text-align:right;color:var(--emx)">EmergX</th><th style="text-align:right">Δ</th></tr>
    ${row('Mean stopped time per finished trip (s)', b.civDelay, e.civDelay, x => x.toFixed(1))}
    ${row('Vehicles completed trips', S.base.stats.exited, S.emx.stats.exited, x => x.toFixed(0), 'higher')}
    ${row('Mean civilian speed, last 5 min (km/h)', b.civSpeed, e.civSpeed, x => x.toFixed(1), 'higher')}
    ${row('Signal priority requests', pr(S.base), pr(S.emx), x => x.toFixed(0))}
    ${row('Green extended for priority (s)', b.priorityHold, e.priorityHold, x => x.toFixed(0))}
    <tr><th colspan="4" style="text-align:left">Siren encounters (same public behaviour in both worlds; measured outcomes)</th></tr>
    ${ENC_KEYS.map(k => row(ENC_LABEL[k], S.base.stats.enc?.[k] ?? 0, S.emx.stats.enc?.[k] ?? 0, x => x.toFixed(0), k === 'spaceCreated' || k === 'passed' ? 'higher' : 'lower')).join('')}
    ${row('Emergency red-signal crossings (counted at entry)', S.base.stats.sirenRedCross ?? 0, S.emx.stats.sirenRedCross ?? 0, x => x.toFixed(0))}
    ${row('Red-light entries by civilians', b.redRun, e.redRun, x => x.toFixed(0))}
    ${row('Pull-aside manoeuvres (narrow roads)', S.base.stats.removed.aside, S.emx.stats.removed.aside, x => x.toFixed(0))}
    ${row('Wait-for cycles (deadlocks) detected', ...st('deadlocks'), x => x.toFixed(0))}
    ${row('…of which unresolved', ...st('deadlockUnresolved'), x => x.toFixed(0))}
    ${row('Position corrections (overlap guard)', ...st('guard'), x => x.toFixed(0))}
    ${row('…largest correction depth (m)', S.base.stats.guardMax ?? 0, S.emx.stats.guardMax ?? 0, x => x.toFixed(2))}
    </table>${dlTable()}<div class="note">Vehicle conservation: generated = active + completed + removed. Existing ${cb.generated} = ${cb.active} + ${cb.completed} + ${cb.removed} ${cb.ok ? '✓' : '✗'} · EmergX ${ce.generated} = ${ce.active} + ${ce.completed} + ${ce.removed} ${ce.ok ? '✓' : '✗'}. Vehicles are never deleted to relieve congestion: gridlock persists until it clears physically (pull-aside into roadside space on undivided roads only). Removal (SUMO-style teleport) exists only as a flagged diagnostic mode.</div>`;
  document.querySelectorAll('#t-traffic .dlgo').forEach(b => b.onclick = () => jumpTo(b.dataset.w, +b.dataset.x, +b.dataset.y, +b.dataset.id));
  line($('#cAmb'), [{ data: A(sb, x => x.amb), color: COL.base }, { data: A(se, x => x.amb), color: COL.emx }], { yMax: 60 });
  line($('#cCiv'), [{ data: A(sb, x => x.civ), color: COL.base }, { data: A(se, x => x.civ), color: COL.emx }]);
  line($('#cQ'), [{ data: A(sb, x => x.q), color: COL.base }, { data: A(se, x => x.q), color: COL.emx }]);
}
const ENC_LABEL = { detected: 'Drivers who perceived a siren', late: '…of which late recognisers', attempted: 'Willing drivers who tried to make room', declined: 'Drivers who declined (unwilling)', notBlocking: 'Perceived but not in the siren’s path', spaceCreated: 'Space verifiably created (counted once, after clearance)', blocked: 'Willing but physically blocked (boxed in)', cameraHesitant: 'Held at a red stop line by camera-fine fear', passed: 'Ambulance passed the driver', released: 'Encounters closed', superseded: 'Switched to a nearer siren' };
function renderIV() {
  const keys = Object.keys(INTERVENTIONS);
  $('#t-iv').innerHTML = `<h2>EmergX interventions</h2><div class="note">Toggle mechanisms, then rebuild. The existing-system world never uses them. Effects are <b>hypotheses</b> with assumed magnitudes (see Evidence).</div>
    <div class="btnrow"><button data-p="all">All</button><button data-p="none">None</button><button data-p="dispatch">Dispatch (A–D)</button><button data-p="road">Road (E,H)</button><button data-p="access">Access (F,G)</button><button data-p="hospital">Hospital (I–L)</button></div>
    ${keys.map(k => `<div class="ivrow"><input type="checkbox" class="switch" data-iv="${k}" ${S.ivs[k] ? 'checked' : ''} aria-label="${k}: ${esc(INTERVENTIONS[k])}"><div><b>${k} · ${esc(INTERVENTIONS[k])}</b><p>${esc(IV_DESC[k])}</p></div></div>`).join('')}
    <div class="btnrow"><button class="primary" id="ivApply">Apply & rebuild paired run</button></div>`;
  const P0 = { all: keys, none: [], dispatch: ['A', 'B', 'C', 'D'], road: ['E', 'H'], access: ['F', 'G'], hospital: ['I', 'J', 'K', 'L'] };
  $$('#t-iv [data-p]').forEach(b => b.onclick = () => { const on = new Set(P0[b.dataset.p]); $$('#t-iv [data-iv]').forEach(c => c.checked = on.has(c.dataset.iv)); });
  $('#ivApply').onclick = () => { S.ivs = Object.fromEntries($$('#t-iv [data-iv]').filter(c => c.checked).map(c => [c.dataset.iv, true])); build(); };
}
function pInspect() {
  const el = $('#t-inspect'), s = S.sel;
  if (!s) { el.innerHTML = '<h2>Inspector</h2><div class="note">Click any vehicle, signal or hospital in either view. Drag to pan, scroll to zoom, double-click to centre.</div>'; return; }
  const w = S[s.world], net = getNet(w.env);
  const kv = rows => `<table>${rows.map(([k, v]) => `<tr><td class="mut">${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>`;
  if (s.type === 'veh') {
    const v = w.veh.find(x => x.id === s.id); if (!v) { el.innerHTML = '<div class="note">Vehicle has left the network.</div>'; return; }
    const L = net.links[v.link], R = net.roads[L.road];
    el.innerHTML = `<h2>${esc(CLS[v.cls].label)} #${v.id} <span class="mut small">(${s.world === 'base' ? 'existing' : 'EmergX'} world)</span></h2>` + kv([
      ['Road', esc(R.name)], ['State', esc(v.con)], ['Speed', `${(v.v * 3.6).toFixed(1)} km/h (desired ${(v.v0 * 3.6).toFixed(0)})`], ['Lateral position', `${v.lat.toFixed(2)} m from median (target ${v.tLat.toFixed(2)})`],
      ['Size', `${v.L.toFixed(1)} × ${v.W.toFixed(2)} m`], ['Time headway T', v.T.toFixed(2) + ' s'], ['Reaction time', v.rt.toFixed(2) + ' s'], ['Filtering propensity', v.filt.toFixed(2)], ['Lane compliance', v.comp.toFixed(2)],
      ['Will yield to siren', v.emerg ? '—' : (v.willYield ? 'yes' + (v.late ? ' (late)' : '') : 'no') + (v.rlvd ? ' · will not cross a red stop line (camera fine) unless a yield beacon is lit' : '')], ['Siren awareness range', v.aware.toFixed(0) + ' m'], ['Red-light runner', v.redRun ? 'yes' : 'no'], ['Movement', v.jn ? `in junction (${v.jn.t})` : v.mv ? v.mv.t : '—'], ['Blocked by', v.leadKind ? `${esc(v.leadKind)} ${v.lead >= 0 ? '#' + v.lead : ''}${v.qWhy ? ` · queue reason: ${esc(v.qWhy)}` : ''} <span class="small mut">(yellow/orange line)</span>` : '—'], ['Stopped time', v.wait.toFixed(0) + ' s'],
      ['Lateral decision', v.latInfo ? `${mmss(v.latInfo.t)}: ${v.latInfo.accepted ? `moving ${v.latInfo.from.toFixed(2)} → ${v.latInfo.target.toFixed(2)} m (cyan box)` : 'stays'}${v.latInfo.rejected ? ` · rejected ${v.latInfo.rejected.at.toFixed(2)} m: ${esc(v.latInfo.rejected.why)} (red box)` : ''}` : '—'],
      ['Wait-for cycle', v.dl ? `<b class="neg">member of a deadlock</b> — ${esc((w.stats.dlList ?? []).filter(c => c.ids.includes(v.id)).map(c => `${c.kind} detected ${mmss(c.t)} with #${c.ids.filter(i => i !== v.id).join(', #')}`).at(-1) ?? 'detected')}` : '—'],
      ['Manoeuvre', v.asideGo ? `pulling aside (${esc(v.asideGo.why)})` : v.aside ? 'in roadside space' : v.rejoin ? 'rejoining carriageway' : '—'],
      ['Siren encounter', v.yEnc ? `${['', 'perceived, reacting', 'making room', 'declined'][v.ys] ?? v.ys} · siren #${v.yAmb}${v.yEnc.blocking ? ' · in its path' : ''}${v.yEnc.space ? ' · space created' : ''}${v.yEnc.blocked ? ' · boxed in' : ''} <span class="small mut">(blue line)</span>` : v.yLast ? `last: ${v.yLast.space ? 'space created' : v.yLast.blocked ? 'boxed in' : 'no space needed/created'} · closed ${mmss(v.yLast.t1)} (${esc(v.yLast.why)})` : '—'],
    ]) + '<div class="note">Parameters drawn from the registry (T.dims, T.T, T.reaction, T.filter, T.lanecomp, T.yield.p…). See Evidence for sources.</div>';
  } else if (s.type === 'sig') {
    const n = net.nodes[s.id], sg = w.sig[n.id];
    el.innerHTML = `<h2>${esc(n.name)}</h2>` + kv([['Control', esc(sg.mode)], ['Phase', `approach ${sg.gi + 1} · ${sg.ph}`], ['Greens (s)', sg.greens.map(g => g.toFixed(0)).join(' / ')], ['Green extended for priority', sg.ext.toFixed(0) + ' s'], ...n.approaches.map((a, i) => [`Approach ${i + 1}: ${net.roads[net.links[a].road].name.split('—')[0]}`, `${sigState(w, n.id, a)} · ${Math.ceil(sigCountdown(w, n.id, i))} s · queue ${sg.qlen[i]} · served ${sg.served[i]}`])]) +
      `<h3>Priority log</h3>${sg.prioLog.slice(-8).map(p => `<div class="small">${mmss(p.t)} ${esc(p.event)} (approach ${p.approach + 1})</div>`).join('') || '<div class="note">None.</div>'}`;
  } else if (s.type === 'hosp') {
    const h = net.hospitals.find(x => x.id === s.id), H = w.ops.hosp[h.id];
    el.innerHTML = `<h2>${esc(h.name)}</h2>` + kv([['Type', esc(h.kind)], ['Capabilities', Object.entries(h.caps).filter(([, v]) => v).map(([k]) => k).join(', ')], ['Handover bays', `${H.busy.length} busy / ${H.bays}`], ['Ambulances waiting', H.queue.length], ['Max queue so far', H.maxQ], ['Patients served', H.served]]);
  } else el.innerHTML = '<div class="note">Pedestrian selected.</div>';
}
function pLog() {
  const items = [...S.base.log.map(l => ({ ...l, w: 'b' })), ...S.emx.log.map(l => ({ ...l, w: 'e' }))].filter(l => S.logFilter.has(l.kind) && !l.quiet).sort((a, b) => b.t - a.t).slice(0, 250);
  const kinds = [['ms', 'Milestones'], ['decision', 'Decisions'], ['signal', 'Signals'], ['violation', 'Violations']];
  $('#t-log').innerHTML = `<h2>Event log</h2><div class="chips">${kinds.map(([k, l]) => `<button data-k="${k}" class="${S.logFilter.has(k) ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="log">${items.map(l => `<div class="row" data-t="${l.t}"><span class="t">${mmss(l.t)}</span><span class="dot ${l.w}"></span><span>${l.iv ? `<span class="badge b-fitted">${l.iv}</span> ` : ''}${esc(l.text)}</span></div>`).join('') || '<div class="note">Nothing yet.</div>'}</div>`;
  $$('#t-log .chips button').forEach(b => b.onclick = () => { const k = b.dataset.k; S.logFilter.has(k) ? S.logFilter.delete(k) : S.logFilter.add(k); pLog(); });
  $$('#t-log .row').forEach(r => r.onclick = () => seek(+r.dataset.t));
  $('#t-log').onmouseenter = () => S.logHover = 1; $('#t-log').onmouseleave = () => S.logHover = 0;
}

// ───────────── interaction ─────────────
function updPlay() { $('#btnPlay').textContent = S.playing ? '⏸' : '▶'; }
$('#btnPlay').onclick = () => { if (S.show) { setSpeed(S.show.speed); S.show = null; } S.playing = !S.playing; updPlay(); };
$('#btnStep').onclick = () => { if (S.busy) return; for (let i = 0; i < 1 / DT; i++) stepBoth(); renderPanels(true); };
$('#btnNext').onclick = nextEvent; $('#loadingStop').onclick = () => { S.cancel = true; };
$('#btnRestart').onclick = () => { S.seed = +$('#seed').value || 42; build(); };
$('#speeds').innerHTML = SPEEDS.map(s => `<button data-s="${s}" class="${s === S.speed ? 'on' : ''}">${s}×</button>`).join('');
$$('#speeds button').forEach(b => b.onclick = () => { S.show = null; S.speed = +b.dataset.s; $$('#speeds button').forEach(x => x.classList.toggle('on', x === b)); });
$$('#viewSeg button').forEach(b => b.onclick = () => { S.view = b.dataset.v; $$('#viewSeg button').forEach(x => x.classList.toggle('on', x === b)); $('#stage').className = 'stage' + (S.view === 'split' ? '' : ' only-' + S.view); requestAnimationFrame(() => views.forEach(([, R]) => R.resize())); });
function updFollow() { for (const [k, R] of views) $(`.vfollow[data-v="${k}"]`).classList.toggle('on', R.follow); S.follow = views.every(([, R]) => R.follow); $('#btnFollow').classList.toggle('on', S.follow); }
$('#btnFollow').onclick = () => { const on = !views.every(([, R]) => R.follow); for (const [, R] of views) R.follow = on; updFollow(); };
$$('.vfollow').forEach(b => b.onclick = e => { e.stopPropagation(); const R = views.find(([k]) => k === b.dataset.v)[1]; R.follow = !R.follow; if (S.linked) for (const [, R2] of views) R2.follow = R.follow; updFollow(); });
$('#btnLink').onclick = () => { S.linked = !S.linked; $('#btnLink').classList.toggle('on', S.linked); if (S.linked) { const A = views[0][1], B = views[1][1]; B.cam.x = A.cam.x; B.cam.y = A.cam.y; B.cam.z = A.cam.z; B.follow = A.follow; updFollow(); } };
$('#btnLayers').onclick = () => { $('#layersPop').hidden = !$('#layersPop').hidden; };
$$('#layersPop input').forEach(i => i.onchange = () => views.forEach(([, R]) => R.opts[i.dataset.l] = i.checked));
$$('.tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.t; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.tabpane').forEach(p => p.hidden = p.id !== 't-' + S.tab); renderPanels(true); });
for (const [k, R, el] of views) {
  const c = R.c; let drag = null;
  const targets = () => S.linked ? views.map(v => v[1]) : [R];
  c.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, cams: targets().map(T => [T, T.cam.x, T.cam.y]), moved: 0 }; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4 && !drag.moved) { drag.moved = 1; for (const [T] of drag.cams) T.follow = false; updFollow(); } if (drag.moved) for (const [T, cx, cy] of drag.cams) { T.cam.x = cx - dx / R.cam.z; T.cam.y = cy - dy / R.cam.z; } });
  c.addEventListener('pointerup', e => { if (drag && !drag.moved && S.base) { const r = c.getBoundingClientRect(); const hit = R.pick(S[k], e.clientX - r.left, e.clientY - r.top); S.sel = hit ? { ...hit, world: k } : null; if (hit) { S.tab = 'inspect'; $$('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === 'inspect')); $$('.tabpane').forEach(p => p.hidden = p.id !== 't-inspect'); } pInspect(); } drag = null; });
  c.addEventListener('wheel', e => { e.preventDefault(); const f = Math.exp(-e.deltaY * .0015); const r = c.getBoundingClientRect(); const [wx, wy] = R.toWorld(e.clientX - r.left, e.clientY - r.top); const z = Math.max(.08, Math.min(14, R.cam.z * f)); for (const R2 of targets()) { R2.cam.z = z; if (!R2.follow) { R2.cam.x = wx - (e.clientX - r.left - R.W / 2) / z; R2.cam.y = wy - (e.clientY - r.top - R.H / 2) / z; } } }, { passive: false });
  c.addEventListener('dblclick', e => { const r = c.getBoundingClientRect(); const [wx, wy] = R.toWorld(e.clientX - r.left, e.clientY - r.top); for (const R2 of targets()) { R2.follow = false; R2.cam.x = wx; R2.cam.y = wy; R2.cam.z = Math.min(14, R.cam.z * 1.6); } updFollow(); });
  void el;
}
addEventListener('resize', () => views.forEach(([, R]) => R.resize()));
addEventListener('keydown', e => { if (e.target.matches('input,select,textarea')) return; if (e.code === 'Space') { e.preventDefault(); $('#btnPlay').click(); } else if (e.key === 'n') nextEvent(); else if (e.key === 'Escape') S.cancel = true; else if (e.key === 'l') $('#btnLink').click(); else if (e.key === 'f') $('#btnFollow').click(); else if (/^[1-8]$/.test(e.key)) $$('#speeds button')[+e.key - 1]?.click(); });
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => el.hidden = true, 3500); }

// scenario selector
function fillScenarioSelect() {
  const opts = Object.entries(FAMILIES).map(([f, label]) => `<optgroup label="${f} · ${esc(label)}">${LIBRARY.filter(s => s.family === f).map(s => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</optgroup>`).join('');
  $('#scnSel').innerHTML = opts + (S.scn.family === 'GEN' || S.scn.family === 'CUSTOM' ? `<option value="${S.scn.id}">${esc(S.scn.title)}</option>` : '');
  $('#scnSel').value = S.scn.id;
}
$('#scnSel').onchange = () => { S.scn = byId($('#scnSel').value) ?? S.scn; build(); };

// ───────────── module router ─────────────
const rendered = {}, redraw = {};
// page charts are sized from their on-screen box: (re)draw them whenever their page is visible (a long batch run may finish
// after the user navigated away, which used to leave 0×0, blank canvases) and on resize
const curPage = () => (location.hash.slice(1) || 'twin').split('?')[0];
function paint(m, f) { redraw[m] = f; if (curPage() === m) f(); }
addEventListener('resize', () => redraw[curPage()]?.());
function route() {
  const m = (location.hash.slice(1) || 'twin').split('?')[0];
  $$('.module').forEach(x => x.hidden = x.id !== 'm-' + m);
  $$('.rail a[data-m]').forEach(a => a.classList.toggle('on', a.dataset.m === m));
  if (m === 'twin') requestAnimationFrame(() => views.forEach(([, R]) => R.resize()));
  else if (rendered[m]) requestAnimationFrame(() => redraw[m]?.());
  else if (!rendered[m]) { rendered[m] = 1; ({ scenarios: pageScenarios, batch: pageBatch, validation: pageValidation, replay: pageReplay, evidence: pageEvidence, methods: pageMethods })[m]?.(); }
  if (m !== 'twin') S.playing = false, updPlay();
}
addEventListener('hashchange', route);

// ───────────── Scenario lab ─────────────
function loadScenario(s) { S.scn = s; if (s.family === 'GEN' || s.family === 'CUSTOM') { S.seed = s.seed; $('#seed').value = s.seed; } /* the seed shown in its title is the seed applied, also after Restart */ fillScenarioSelect(); location.hash = '#twin'; build(); }
function pageScenarios() {
  const el = $('#m-scenarios');
  const card = s => `<div class="scard ${s.featured ? 'feat' : ''}"><h4>${esc(s.title)}</h4><p>${esc(s.desc)}</p><div class="meta">${esc(ENVIRONMENTS[s.env].label)} · ${esc(PATHWAYS[s.path]?.label ?? s.path)} · ${String(Math.floor(s.hour)).padStart(2, '0')}:${String(Math.round(s.hour % 1 * 60)).padStart(2, '0')} · ${esc(s.traffic)} · ${esc(s.weather)}</div><button data-load="${s.id}">${s.featured ? '★ ' : ''}Run in twin</button></div>`;
  const sites = env => Object.keys(getNet(env).sites);
  el.innerHTML = `<h1>Scenario lab</h1><p class="lead">${LIBRARY.length} curated scenarios across ten families (A–J), a generator that samples the full dimension space, and an editor. Every scenario is a <b>synthetic composition</b> on representative networks — none reproduces a real incident.</p>
    <div class="panel"><h2>Scenario editor</h2><div class="form" id="edForm">
      <label>Environment<select name="env">${Object.entries(ENVIRONMENTS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
      <label>Incident site<select name="site"></select></label>
      <label>Clinical pathway<select name="path">${Object.entries(PATHWAYS).filter(([k]) => k !== 'transfer').map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
      <label>Hour of day <input name="hour" type="number" min="0" max="23.75" step=".25" value="18.25"></label>
      <label>Traffic<select name="traffic">${['free', 'light', 'moderate', 'peak', 'severe'].map(x => `<option ${x === 'peak' ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label>Weather<select name="weather">${['clear', 'rain', 'fog', 'heat'].map(x => `<option>${x}</option>`).join('')}</select></label>
      <label>Access<select name="access"><option value="road">Roadside</option><option value="gully">Narrow lane</option><option value="building">High-rise building</option><option value="feeder">Unpaved / feeder track</option></select></label>
      <label>Floor (building)<input name="floor" type="number" min="0" max="30" value="8"></label>
      <label>Lift<select name="lift"><option value="true">Working</option><option value="none">Out of service</option><option value="small">Too small for stretcher</option></select></label>
      <label>Crash lanes blocked<select name="crash"><option value="0">No crash obstruction</option><option value="1" selected>1 lane</option><option value="2">2 lanes</option></select></label>
      <label>Entrapment (rescue needed)<select name="rescue"><option value="">No</option><option value="1">Yes</option></select></label>
      <label>Concurrent background calls<input name="background" type="number" min="0" max="12" value="2"></label>
      <label>ED load multiplier<input name="edLoad" type="number" min=".5" max="3" step=".1" value="1"></label>
      <label>Call-centre operators<input name="operators" type="number" min="1" max="10" value="3"></label>
      <label>First ambulance breaks down<select name="breakdown"><option value="">No</option><option value="1">Yes</option></select></label>
      <label>Seed<input name="seed" type="number" value="42"></label>
    </div><div class="btnrow"><button class="primary" id="edRun">Run custom scenario</button><button id="genBtn">🎲 Generate random scenario</button></div><div id="genOut"></div></div>
    ${Object.entries(FAMILIES).map(([f, label]) => `<div class="fam">${f} · ${esc(label)}</div><div class="grid">${LIBRARY.filter(s => s.family === f).map(card).join('')}</div>`).join('')}`;
  const form = $('#edForm'), fsite = form.querySelector('[name=site]');
  const fillSites = () => { fsite.innerHTML = sites(form.querySelector('[name=env]').value).map(s => `<option>${s}</option>`).join(''); };
  form.querySelector('[name=env]').onchange = fillSites; fillSites(); fsite.value = 'arterialNearJ';
  $$('#m-scenarios [data-load]').forEach(b => b.onclick = () => loadScenario(byId(b.dataset.load)));
  $('#edRun').onclick = () => {
    const f = Object.fromEntries([...form.querySelectorAll('[name]')].map(i => [i.name, i.value]));
    const access = f.access === 'building' ? { kind: 'building', floor: +f.floor, lift: f.lift === 'true' ? true : f.lift, gated: true } : { kind: f.access };
    const s = { env: f.env, seed: +f.seed || 42, warmup: 90, id: 'custom-' + Date.now(), family: 'CUSTOM', title: `Custom: ${PATHWAYS[f.path].label} · ${f.env}/${f.site}`, desc: 'Built in the scenario editor (synthetic).', site: f.site, path: f.path, hour: +f.hour, traffic: f.traffic, weather: f.weather, access, crash: +f.crash && f.access === 'road' ? { lanes: +f.crash } : null, rescue: !!f.rescue, background: +f.background, edLoad: +f.edLoad, operators: +f.operators, breakdown: !!f.breakdown, sev: 'critical', tOcc: 15 };
    S.seed = s.seed; $('#seed').value = s.seed; loadScenario(s);
  };
  $('#genBtn').onclick = () => { const g = generate(1 + Math.floor(Math.random() * 99999)); $('#genOut').innerHTML = `<div class="grid" style="margin-top:10px">${card(g).replace(`data-load="${g.id}"`, 'id="genLoad"')}</div>`; $('#genLoad').onclick = () => loadScenario(g); };
}

// ───────────── Batch statistics ─────────────
let worker = null, jobId = 0; const jobs = {};
function work(kind, args, onProgress) { worker ??= new Worker(new URL('./batch.worker.mjs', import.meta.url), { type: 'module' }); worker.onmessage = e => { const j = jobs[e.data.id]; if (!j) return; if (e.data.progress != null) j.p?.(e.data.progress); else { delete jobs[e.data.id]; e.data.error ? j.rej(e.data.error) : j.res(e.data); } }; return new Promise((res, rej) => { const id = ++jobId; jobs[id] = { res, rej, p: onProgress }; worker.postMessage({ id, kind, args }); }); }
function pageBatch() {
  const el = $('#m-batch');
  el.innerHTML = `<h1>Batch statistics</h1><p class="lead">The journey-level engine evaluates thousands of paired emergencies (same random draws in both arms) using the same parameter registry as the micro twin. It answers “how often, and by how much?”, which a single animated run cannot. Runs in a background worker.</p>
    <div class="panel"><div class="form" style="margin:0;border:0;padding:0">
      <label>Journeys<select id="bN"><option>100</option><option>1000</option><option selected>10000</option><option>100000</option><option value="1000000">1,000,000</option></select></label>
      <label>Area<select id="bArea"><option value="mix">Statewide mix</option><option value="urban">Urban</option><option value="rural">Rural</option><option value="highway">Highway</option></select></label>
      <label>Traffic<select id="bTraffic"><option value="mix">Time-of-day mix</option>${['free', 'light', 'moderate', 'peak', 'severe'].map(x => `<option>${x}</option>`).join('')}</select></label>
      <label>Pathway<select id="bPath"><option value="mix">Case mix</option>${Object.entries(PATHWAYS).filter(([k]) => k !== 'transfer').map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
      <label>Seed<input id="bSeed" type="number" value="7"></label>
    </div><div class="note" style="margin-top:8px">Interventions: uses the set chosen in the Live twin → Interventions tab (<span id="bIv"></span>).</div>
    <div class="btnrow"><button class="primary" id="bRun">Run batch</button><button id="bAbl">Run ablation (each intervention alone, 5,000 journeys)</button></div><div class="progress"><i id="bProg"></i></div><div id="bOut"></div><div id="bAblOut"></div></div>`;
  const ivTxt = () => $('#bIv').textContent = Object.keys(S.ivs).join(', ') || 'none'; ivTxt();
  $('#bRun').onclick = async () => {
    ivTxt(); $('#bOut').innerHTML = '<div class="note">Running…</div>'; $('#bProg').style.width = '2%';
    const n = +$('#bN').value, opt = { area: $('#bArea').value, traffic: $('#bTraffic').value, path: $('#bPath').value };
    const { result: r, ms } = await work('batch', { n, seed: +$('#bSeed').value, ivs: S.ivs, opt }, p => $('#bProg').style.width = (p * 100).toFixed(0) + '%');
    $('#bProg').style.width = '100%';
    const mrow = (k, label) => { const m = r.metrics[k]; return `<tr><td>${label}</td><td class="n">${mins(m.base.median)}</td><td class="n">${mins(m.emx.median)}</td><td class="n ${m.diff.median < 0 ? 'pos' : 'neg'}">${(m.diff.median / 60).toFixed(2)} min</td><td class="n">[${(m.ci[0] / 60).toFixed(2)}, ${(m.ci[1] / 60).toFixed(2)}]</td><td class="n">${mins(m.base.p90)} → ${mins(m.emx.p90)}</td><td class="n">${(m.better * 100).toFixed(0)}%</td></tr>`; };
    $('#bOut').innerHTML = `<div class="note">${n.toLocaleString()} paired journeys in ${(ms / 1000).toFixed(1)} s.</div>
      <div class="cards" style="grid-template-columns:repeat(4,1fr);margin:10px 0"><div class="card emx"><div class="k">Median change, call → arrival</div><div class="v">${(r.metrics.response.diff.median / 60).toFixed(1)} min</div></div><div class="card emx"><div class="k">Median change, call → definitive care</div><div class="v">${(r.metrics.definitive.diff.median / 60).toFixed(1)} min</div></div><div class="card base"><div class="k">Within local response threshold</div><div class="v">${(r.compliance.base * 100).toFixed(0)}% → ${(r.compliance.emx * 100).toFixed(0)}%</div></div><div class="card base"><div class="k">Journeys needing a second transfer</div><div class="v">${(r.transfers.base * 100).toFixed(0)}% → ${(r.transfers.emx * 100).toFixed(0)}%</div></div></div>
      <table><tr><th>Metric</th><th>Existing median</th><th>EmergX median</th><th>Median paired Δ</th><th>95% bootstrap CI</th><th>P90</th><th>EmergX faster in</th></tr>${mrow('assign', 'Call → assignment')}${mrow('response', 'Call → scene arrival')}${mrow('toHosp', 'Call → hospital arrival')}${mrow('definitive', 'Call → definitive care')}</table>
      <div class="two" style="margin-top:12px"><div><h3>Call → arrival distribution (min)</h3><div class="key"><span><i style="background:var(--base)"></i>Existing</span><span><i style="background:var(--emx)"></i>EmergX</span></div><canvas class="chart tall" id="bH1"></canvas></div><div><h3>Call → definitive care (min)</h3><canvas class="chart tall" id="bH2"></canvas></div></div>
      <h3>Mean time per stage</h3><canvas class="chart tall" id="bSt" style="height:280px"></canvas>
      <div class="warn">These are model outputs under assumed intervention magnitudes (class “assumed” in Evidence). They estimate potential time changes, not lives saved, and are not validated against any EmergX deployment.</div>`;
    paint('batch', () => { histo($('#bH1'), r.metrics.response.hist, { marks: [{ x: 1200, label: '20 min', color: '#ef4444' }] }); histo($('#bH2'), r.metrics.definitive.hist);
      bars($('#bSt'), Object.entries(r.stages).map(([k, v]) => ({ label: k, ...v })), { fmt: v => mmss(v) }); });
  };
  $('#bAbl').onclick = async () => {
    $('#bAblOut').innerHTML = '<div class="note">Running 14 × 5,000 journeys…</div>';
    const opt = { area: $('#bArea').value, traffic: $('#bTraffic').value, path: $('#bPath').value };
    const { result: a } = await work('ablation', { n: 5000, seed: +$('#bSeed').value, opt });
    $('#bAblOut').innerHTML = `<h3>Ablation: each intervention on its own (median paired change)</h3><table><tr><th>Intervention</th><th>Call → arrival</th><th>Call → definitive care</th></tr>${Object.entries(a).map(([k, v]) => `<tr><td><b>${k}</b> ${esc(INTERVENTIONS[k])}</td>${v.unsupported ? '<td class="mut" colspan="2">not modelled in batch — see the micro twin</td></tr>' : `<td class="n ${v.response < -1 ? 'pos' : v.response > 1 ? 'neg' : 'mut'}">${(v.response / 60).toFixed(2)} min</td><td class="n ${v.definitive < -1 ? 'pos' : v.definitive > 1 ? 'neg' : 'mut'}">${(v.definitive / 60).toFixed(2)} min</td></tr>`}`).join('')}</table><div class="note">Positive values mean the intervention made that metric slower (e.g. A’s data-entry overhead can outweigh its gain). C (capability matching) and N (fleet positioning) act only in the micro twin and are marked unsupported here, not shown as zero.</div>`;
  };
}

// ───────────── Validation ─────────────
async function pageValidation() {
  const el = $('#m-validation');
  el.innerHTML = `<h1>Validation & calibration</h1><p class="lead">Baseline (existing-system) model outputs compared with published Indian aggregates. Grey = observed (or published range), cyan = model. Calibration targets are marked; held-out comparisons are not used in fitting.</p><div id="vOut"><div class="note">Running 50,000 baseline journeys…</div></div>`;
  const { result: v } = await work('validation', { n: 50000 });
  const sse = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
  $('#vOut').innerHTML = `<div class="two">
    <div class="panel"><h2>Call → assignment <span class="badge b-fitted">calibration target</span></h2><canvas class="chart tall" id="v1"></canvas><div class="note">${v.assign.source}. E.call.assign is a lognormal fitted to these bins. Mean absolute error ${sse(v.assign.model, v.assign.observed).toFixed(1)} pp. Labels: minutes.</div></div>
    <div class="panel"><h2>Call → scene arrival <span class="badge b-fitted">calibration target</span></h2><canvas class="chart tall" id="v2"></canvas><div class="note">${v.response.source}. Fitted by grid search over M.dist (scripts/calibrate-twin.mjs). Mean absolute error ${sse(v.response.model, v.response.observed).toFixed(1)} pp. A single lognormal distance cannot reproduce TN's broad shape exactly — the model is too concentrated in 10–20 min.</div></div>
    <div class="panel"><h2>Missed 20-minute benchmark <span class="badge b-observed">held-out</span></h2><div class="big">${v.missed20.model.toFixed(0)}% <span class="mut" style="font-size:16px">model</span> vs ${v.missed20.observed}% <span class="mut" style="font-size:16px">observed</span></div><div class="note">${v.missed20.source}. Not used in fitting.</div></div>
    <div class="panel"><h2>Rajasthan response within threshold <span class="badge b-observed">held-out, different state</span></h2><canvas class="chart" id="v3"></canvas><div class="note">${v.rjUrban.source}; ${v.rjRural.source}. Grey bar = range across 2017–22. The model uses Tamil Nadu-fitted distances, so a gap is expected: Rajasthan urban compliance is higher than the model predicts.</div></div>
  </div>
  <div class="panel"><h2>Microscopic traffic checks</h2><table><tr><th>Check</th><th>Target / evidence</th><th>Status</th></tr>
    <tr><td>Left-hand traffic, sub-lane positions</td><td>Vehicles keep left of the median; position = link + left normal × lateral offset</td><td class="pos">automated test</td></tr>
    <tr><td>No overlap</td><td>Leader search by lateral overlap; non-overlap guard counts every correction</td><td class="pos">automated test (counted)</td></tr>
    <tr><td>Signal safety</td><td>Never two conflicting greens at a node; amber 3 s, all-red 2 s (IRC-93)</td><td class="pos">automated test</td></tr>
    <tr><td>Determinism & common random numbers</td><td>Same seed ⇒ identical trajectories; interventions off ⇒ both worlds identical</td><td class="pos">automated test</td></tr>
    <tr><td>Playback independence</td><td>Results identical at any playback speed (fixed 0.2 s step)</td><td class="pos">by construction + test</td></tr>
    <tr><td>Saturation flow (mixed traffic)</td><td>~2,900 veh/h/lane-equivalent at Indian signals (Kulakarni 2019: 8,842 veh/h, 3-lane approach)</td><td class="mut">not yet measured in the twin — see SIMULATION_VALIDATION.md</td></tr>
    <tr><td>Composition</td><td>Jaipur 16-h classified counts (JDA CMP 2026)</td><td class="pos">input (observed)</td></tr></table></div>`;
  paint('validation', () => { compare($('#v1'), v.assign.labels, v.assign.model, v.assign.observed);
    compare($('#v2'), v.response.labels, v.response.model, v.response.observed);
    compare($('#v3'), ['Urban ≤20 min', 'Rural ≤30 min'], [v.rjUrban.model, v.rjRural.model], [v.rjUrban.observed, v.rjRural.observed]); });
}

// ───────────── Case replay ─────────────
async function pageReplay() {
  const el = $('#m-replay');
  const cases = await fetch('cases.json').then(r => r.json()).catch(() => []);
  const tn2 = cases.find(c => c.id === 'TN-AUDIT-02');
  el.innerHTML = `<h1>Historical case replay</h1><p class="lead">Published individual cases are sparse. Only cases with timestamps can be replayed; the rest are shown as narratives. Three modes: <b>as recorded</b>, <b>model-conditioned reconstruction</b> (where does the recorded time fall in the existing-system model for the same distance?), and <b>EmergX counterfactual</b> (same draws, interventions on).</p><div id="rOut"></div>`;
  if (!tn2) { $('#rOut').innerHTML = '<div class="warn">cases.json missing.</div>'; return; }
  const t0 = Date.parse(tn2.events[0][1]);
  const evs = tn2.events.map(([k, ts]) => ({ k, t: (Date.parse(ts) - t0) / 1000 }));
  const rec = evs.at(-1).t;
  const { result: rB } = await work('batch', { n: 20000, seed: 3, ivs: S.ivs, opt: { area: 'rural', distKm: 6.4, path: 'abdominal', traffic: 'moderate' } });
  const pct = (h, x) => { let c = 0, tot = 0; h.bins.forEach((b, i) => { tot += b; if ((i + 1) * h.w <= x) c += b; }); return 100 * c / tot; };
  const pB = pct(rB.metrics.response.hist.base, rec);
  el.querySelector('#rOut').innerHTML = `
    <div class="panel"><h2>${esc(tn2.id)} — ${esc(tn2.type)} <span class="badge b-observed">observed timestamps</span></h2><div class="note">${esc(tn2.region)} · ${esc(tn2.date)} · source: ${esc(tn2.source)} · verified location-to-location distance 6.4 km. ${esc(tn2.notes)}</div>
      <h3>Mode 1 · As recorded</h3><div class="timeline">${evs.map(e => `<div class="ev" style="left:${4 + 92 * e.t / rec}%">${esc(e.k)}<br><b>+${mmss(e.t)}</b></div>`).join('')}</div>
      <h3>Mode 2 · Model-conditioned reconstruction (existing system, rural, 6.4 km)</h3><div class="two"><div><div class="big">${mmss(rec)} <span class="mut" style="font-size:15px">recorded call → arrival</span></div><div class="note">Model median ${mins(rB.metrics.response.base.median)}, P10–P90 ${mins(rB.metrics.response.base.p10)}–${mins(rB.metrics.response.base.p90)}. The recorded time sits at about the <b>${pB.toFixed(0)}th percentile</b> of the model distribution for this distance — i.e. ${pB > 80 ? 'slower than most modelled journeys' : pB < 20 ? 'faster than most modelled journeys' : 'within the typical range'}.</div></div><canvas class="chart tall" id="rH"></canvas></div>
      <h3>Mode 3 · EmergX counterfactual (same draws, current intervention set)</h3><div class="note">Median call → arrival ${mins(rB.metrics.response.base.median)} → ${mins(rB.metrics.response.emx.median)} (paired median Δ ${(rB.metrics.response.diff.median / 60).toFixed(1)} min, 95% CI ${(rB.metrics.response.ci[0] / 60).toFixed(1)} to ${(rB.metrics.response.ci[1] / 60).toFixed(1)}). This is a model counterfactual, not a claim about what would have happened to this patient.</div>
      <div class="btnrow"><button id="rTwin" class="primary">Reconstruct a comparable journey in the micro twin</button></div></div>
    <div class="panel"><h2>Cases that cannot be replayed</h2><table><tr><th>Case</th><th>Type</th><th>Why not replayable</th></tr>${cases.filter(c => c.id !== 'TN-AUDIT-02').map(c => `<tr><td>${esc(c.id)}</td><td>${esc(c.type)}</td><td class="small">${esc(c.notes)}</td></tr>`).join('')}</table></div>`;
  paint('replay', () => histo($('#rH'), rB.metrics.response.hist, { marks: [{ x: rec, label: 'recorded', color: '#ef4444' }] }));
  $('#rTwin').onclick = () => loadScenario({ ...generate(640, { env: 'semiurban', site: 'north', path: 'abdominal', hour: 8.85, traffic: 'moderate', weather: 'clear' }), id: 'replay-tn2', family: 'CUSTOM', title: 'Reconstruction: TN-AUDIT-02-like journey (semi-urban, 08:51)', desc: 'Comparable journey on a representative semi-urban network (not the real road network).' });
}

// ───────────── Evidence ─────────────
function pageEvidence() {
  const el = $('#m-evidence');
  const counts = {}; for (const p of PARAMS) counts[p.cls] = (counts[p.cls] ?? 0) + 1;
  const fmt = v => { const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return s.length > 140 ? s.slice(0, 137) + '…' : s; };
  el.innerHTML = `<h1>Evidence & parameter provenance</h1><p class="lead">Every number the simulation uses comes from this registry; code that asks for a parameter without provenance throws an error. Each value is labelled <span class="badge b-observed">Observed</span> <span class="badge b-fitted">Fitted</span> <span class="badge b-standard">Standard</span> <span class="badge b-assumed">Assumed</span>. No citation is invented: unverified URLs are marked as such.</p>
    <div class="cards" style="grid-template-columns:repeat(5,1fr);max-width:900px">${Object.entries(CLASS_LABEL).map(([k, l]) => `<div class="card"><div class="k">${l}</div><div class="v">${counts[k] ?? 0}</div></div>`).join('')}</div>
    <div class="btnrow"><input type="search" id="eQ" placeholder="Search parameters…" style="width:320px"><select id="eC"><option value="">All classes</option>${Object.entries(CLASS_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><label class="small mut"><input type="checkbox" id="eU"> Only used in the current run</label><a class="small" href="../../TRAFFIC_PARAMETER_REGISTRY.json" id="eDl" download>Download registry (JSON)</a></div>
    <div class="panel" style="padding:0"><table id="eT"></table></div>
    <h2 style="margin-top:20px">Sources</h2><div class="panel"><table>${Object.entries(SOURCES).map(([k, s]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(s.title)}${s.url ? ` — <a href="${esc(s.url)}" target="_blank" rel="noopener">link</a>` : ` <span class="mut">(${esc(s.note ?? 'no URL')})</span>`}</td></tr>`).join('')}</table></div>`;
  const draw = () => {
    const q = $('#eQ').value.toLowerCase(), c = $('#eC').value, u = $('#eU').checked;
    $('#eT').innerHTML = `<tr><th>ID</th><th>Parameter</th><th>Value</th><th>Units</th><th>Class</th><th>Source</th><th>Context · calibration · uncertainty</th></tr>` + PARAMS.filter(p => (!c || p.cls === c) && (!u || used.has(p.id)) && (!q || (p.id + p.name + p.source + (p.calib ?? '')).toLowerCase().includes(q))).map(p => `<tr><td class="small"><code>${esc(p.id)}</code></td><td>${esc(p.name)}</td><td class="small" style="max-width:280px;word-break:break-word"><code>${esc(fmt(p.value))}</code></td><td class="small">${esc(p.units)}</td><td><span class="badge b-${p.cls}">${CLASS_LABEL[p.cls]}</span></td><td class="small">${SOURCES[p.source]?.url ? `<a href="${esc(SOURCES[p.source].url)}" target="_blank" rel="noopener">${esc(p.source)}</a>` : esc(p.source)}</td><td class="small mut">${esc(p.geo)} · ${esc(p.n)} · ${esc(p.period)}<br>${esc(p.calib)}<br>Uncertainty: ${esc(p.unc)}</td></tr>`).join('');
  };
  $('#eQ').oninput = draw; $('#eC').onchange = draw; $('#eU').onchange = draw; draw();
  $('#eDl').onclick = e => { e.preventDefault(); const b = new Blob([JSON.stringify({ sources: SOURCES, parameters: PARAMS }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'emergx-parameter-registry.json'; a.click(); };
}
// ───────────── Methods ─────────────
function pageMethods() {
  $('#m-methods').innerHTML = `<h1>Methods & limitations</h1><div class="md">
  <h2>Architecture</h2><p><b>Micro twin.</b> Each world is a fixed-step (0.2 s) simulation of heterogeneous left-hand traffic: 14 civilian vehicle classes with Indian dimensions, desired speeds, headways and reaction times; a sub-lane, non-lane-based Intelligent Driver Model where the leader is the nearest obstacle that overlaps the vehicle laterally; gap-seeking lateral movement (two-wheelers filter, cars partly follow lanes); signals with amber/all-red and countdowns; pedestrians with gap acceptance, median refuge and non-compliance; bus stops, parked vehicles, crashes and construction as obstacles.</p>
  <p><b>Operations.</b> 45 milestones from occurrence to availability: call queue and operators, information and location confirmation, unit choice, readiness, ambulance driving in the same traffic (siren awareness, willingness to yield, red-signal crossing only when conflicting flow has stopped), scene access (lanes, gates, lifts, stairs), stabilisation, rescue, hospital selection, handover bays, diagnostics, referral and inter-facility transfer.</p>
  <p><b>Siren response.</b> Civilians respond to a siren-active ambulance with the <i>same</i> logic in both worlds (H changes only the ambulance's information, never civilian behaviour). A driver on the ambulance's projected path (its link, junction movement or next link) perceives it within an awareness range, reacts after a reaction time (some drivers late, some unwilling), then shifts LEFT out of the ambulance's band (the Indian keep-left rule is the behavioural reference), slows, stops or pulls into roadside space where it exists. Every lateral move is checked over the full swept path against vehicles (with closing speed), obstacles, pedestrians and oncoming traffic; when no safe move exists the driver is counted as <i>blocked</i>, not as a success. Outcomes are measured per encounter (detected, late, attempted, declined, not blocking, space created, blocked, passed, released, superseded) and released every step once the ambulance passes, turns away, switches its siren off or another siren takes precedence. Thresholds are <b>assumed</b>; see TRAFFIC_CORRECTIONS.md for their sensitivity.</p>
  <p><b>Fair comparison.</b> Both worlds are cloned from one warmed-up state and use common random numbers keyed by entity, so with interventions off they are identical, step for step. EmergX mechanisms (A–N) change decisions, not luck. EmergX can lose — data-entry overhead, priority truncation after minimum green and pedestrian clearance, and real traffic all limit gains.</p>
  <p><b>Delay attribution.</b> Every step of ambulance lost time (vs free-flow speed at that location) is assigned to exactly one cause from the vehicle's constraint (red signal, non-yielding driver, queue spill-back, obstruction, pedestrian, junction conflict…).</p>
  <p><b>Batch engine.</b> A journey-level model using the same registry produces distributions for 100–1,000,000 paired journeys; its distance distribution is fitted to CAG Tamil Nadu 2021 call-to-arrival bins.</p>
  <h2>Limitations (read before quoting numbers)</h2><ul>
  <li>Networks are <b>representative</b>, not surveyed Jaipur geometry. Junction names are generic.</li>
  <li>Intervention effect sizes are <b>assumed</b> (no EmergX deployment data exist). Results show mechanisms and plausible ranges, not proven benefits.</li>
  <li>No mortality or lives-saved estimates are made; time-to-care is not converted into outcomes.</li>
  <li>Demand inflows are set so peak volume/capacity ≈ 0.9 under four-phase split signals; link counts are needed for proper calibration.</li>
  <li>No vehicle is ever deleted to relieve congestion. On undivided roads a stopped civilian may pull into roadside space (driveway / shoulder) for an ambulance or to break a head-on standoff (assumed behaviour, counted). Wait-for cycles are detected and reported; teleport removal exists only as a flagged diagnostic mode.</li>
  <li>The batch engine does not simulate individual vehicles; some micro-only mechanisms (C, N) show no effect there.</li>
  <li>Saturation-flow and speed–flow validation of the micro model against Indian data is pending.</li></ul>
  <h2>Documentation</h2><p>Full documents in the project repository: SIMULATION_ARCHITECTURE.md, INDIAN_TRAFFIC_RESEARCH.md, SIMULATION_EVIDENCE_MAP.md, SIMULATION_CALIBRATION.md, SIMULATION_VALIDATION.md, SIMULATION_LIMITATIONS.md, SCENARIO_GENERATION.md, PERFORMANCE_BENCHMARKS.md, SIMULATION_TEST_REPORT.md, TRAFFIC_CORRECTIONS.md, plus JSON registries (traffic, emergency, interventions, scenarios).</p>
  <p class="mut">Keyboard: Space play/pause · N next event · F follow · 1–8 speed.</p></div>`;
}

// ───────────── boot ─────────────
fillScenarioSelect(); route(); build(); requestAnimationFrame(loop);
void MILESTONES; void P;
