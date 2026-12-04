// Canvas renderer for one world. World units = metres; screen y points down. Left-hand traffic.
import { getNet, linkPos, alongPoly } from './network.mjs';
import { sigState, sigCountdown } from './traffic.mjs';
import { crewPos } from './ops.mjs';

const PAL = {
  day: { ground: '#d9d3bf', field: '#c9cf9a', asphalt: '#53575c', asphalt2: '#5d6166', jn: '#55595e', foot: '#b9b2a2', median: '#8f9a6a', mark: '#f4f4ee', yellow: '#e8c23a', tree: '#5d8a3e', tree2: '#4a7431', shadow: 'rgba(0,0,0,.18)', text: '#1f2933', bldg: ['#e9dcc4', '#d8c3a5', '#f0e6d6', '#c9b79c', '#e3cfb3', '#d1d7dc'], unpaved: '#a98f6c', dark: 0 },
  evening: { ground: '#bfb39a', field: '#aab07c', asphalt: '#45484d', asphalt2: '#4d5156', jn: '#474a4f', foot: '#9d9585', median: '#76815a', mark: '#e9e6dc', yellow: '#d9b234', tree: '#4c7334', tree2: '#3d5f29', shadow: 'rgba(0,0,0,.25)', text: '#1f2933', bldg: ['#d6c3a5', '#c3aa88', '#ddd0b8', '#b39f81', '#cdb698', '#b9c0c6'], unpaved: '#8d7656', dark: .22 },
  night: { ground: '#1d2128', field: '#222a20', asphalt: '#2b2e33', asphalt2: '#303338', jn: '#2d3035', foot: '#3a3934', median: '#2f3a28', mark: '#a9a9a0', yellow: '#9c8530', tree: '#1f3018', tree2: '#18260f', shadow: 'rgba(0,0,0,.4)', text: '#d8dee9', bldg: ['#34383f', '#2e3238', '#3b3f45', '#2a2d33', '#363a40', '#30353c'], unpaved: '#3b3328', dark: .55 },
};
const CAR_COLS = ['#f2f2f2', '#c8ccd2', '#8c939c', '#2b2f36', '#b3262e', '#1f4e8c', '#e6e1d3', '#5b6b7a', '#7a1f22', '#d9d9d9', '#444c55', '#9aa3ad'];
const TW_COLS = ['#222', '#1e3a8a', '#991b1b', '#3f3f46', '#0f5132', '#6b21a8', '#111827', '#78350f'];

const GLOW = new Map(); // pre-rendered radial glow sprites (createRadialGradient per vehicle per frame is too slow)
function glow(rgb, a) { const k = rgb + a.toFixed(2); let c = GLOW.get(k); if (c) return c; c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); GLOW.set(k, c); return c; }
export class Renderer {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.cam = { x: 0, y: 0, z: 1.2 }; this.opts = { labels: true, routes: true, signals: true, peds: true, decor: true, heat: false, ...opts };
    this.selected = null; this.hover = null; this.flash = 0; this.rain = []; this.dpr = 1;
  }
  resize() { const r = this.c.getBoundingClientRect(); this.dpr = Math.min(2, window.devicePixelRatio || 1); this.c.width = Math.max(1, r.width * this.dpr | 0); this.c.height = Math.max(1, r.height * this.dpr | 0); this.W = r.width; this.H = r.height; }
  toWorld(sx, sy) { return [(sx - this.W / 2) / this.cam.z + this.cam.x, (sy - this.H / 2) / this.cam.z + this.cam.y]; }
  fit(net) { const b = net.bounds; this.cam.x = (b.x0 + b.x1) / 2; this.cam.y = (b.y0 + b.y1) / 2; this.cam.z = Math.min(this.W / (b.x1 - b.x0 + 200), this.H / (b.y1 - b.y0 + 200)); }
  pick(w, sx, sy) {
    const [x, y] = this.toWorld(sx, sy); let best = null, bd = 6 / Math.min(this.cam.z, 3) + 2;
    for (const v of w.veh) { const d = Math.hypot(v.x - x, v.y - y); if (d < bd + v.L / 2) { bd = d; best = { type: 'veh', id: v.id }; } }
    if (!best) for (const p of w.peds) { const d = Math.hypot(p.x - x, p.y - y); if (d < 2) { best = { type: 'ped', id: p.id }; } }
    if (!best) { const net = getNet(w.env); for (const n of net.nodes) if (n.kind === 'signal' && Math.hypot(n.x - x, n.y - y) < n.r) best = { type: 'sig', id: n.id }; for (const h of net.hospitals) if (h.place) { const [hx, hy] = linkPos(net, h.place.link, h.place.s, net.links[h.place.link].width + 14); if (Math.hypot(hx - x, hy - y) < 16) best = { type: 'hosp', id: h.id }; } }
    return best;
  }

  draw(w, alpha = 1, rt = 0) {
    const g = this.g, net = getNet(w.env), light = w.cfg.light ?? 'day', P = PAL[light] ?? PAL.day, z = this.cam.z;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = P.ground; g.fillRect(0, 0, this.W, this.H);
    g.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.W / 2 - this.cam.x * z), this.dpr * (this.H / 2 - this.cam.y * z));
    const vx0 = this.cam.x - this.W / 2 / z - 30, vx1 = this.cam.x + this.W / 2 / z + 30, vy0 = this.cam.y - this.H / 2 / z - 30, vy1 = this.cam.y + this.H / 2 / z + 30;
    const inView = (x, y, r = 0) => x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1;
    this.view = { vx0, vx1, vy0, vy1 };
    // fields / areas
    for (const d of net.decor) if (d.kind === 'field' && inView(d.x, d.y, Math.max(d.w, d.h))) { g.fillStyle = P.field; g.fillRect(d.x - d.w / 2, d.y - d.h / 2, d.w, d.h); if (z > .4) { g.strokeStyle = 'rgba(80,90,40,.25)'; g.lineWidth = 1; for (let k = -d.h / 2 + 8; k < d.h / 2; k += 9) { g.beginPath(); g.moveTo(d.x - d.w / 2, d.y + k); g.lineTo(d.x + d.w / 2, d.y + k); g.stroke(); } } }
    // roads: footpath, carriageway, median
    g.lineCap = 'butt';
    for (const pass of [0, 1, 2]) for (const r of net.roads) {
      const A = net.nodes[r.a], B = net.nodes[r.b];
      if (!segInView(A, B, this.view, 30)) continue;
      const hw = r.median / 2 + r.width;
      if (pass === 0) { if (!r.footpath) continue; g.strokeStyle = P.foot; g.lineWidth = 2 * (hw + r.footpath); }
      else if (pass === 1) { g.strokeStyle = r.surface === 'unpaved' ? P.unpaved : r.kind === 'gully' || r.kind === 'market' ? P.asphalt2 : P.asphalt; g.lineWidth = 2 * hw; }
      else { if (!r.median) continue; g.strokeStyle = P.median; g.lineWidth = r.median; }
      g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke();
      if (pass === 2 && r.median >= 1.5 && z > 1.2) { g.strokeStyle = '#d8d4c8'; g.lineWidth = .25; g.setLineDash([]); for (const s of [-1, 1]) { const ux = (B.x - A.x), uy = (B.y - A.y), l = Math.hypot(ux, uy), nx = uy / l * r.median / 2 * s, ny = -ux / l * r.median / 2 * s; g.beginPath(); g.moveTo(A.x + nx, A.y + ny); g.lineTo(B.x + nx, B.y + ny); g.stroke(); } }
    }
    // junction pads
    for (const n of net.nodes) if (n.r > 0 && inView(n.x, n.y, n.r)) { g.fillStyle = n.kind === 'rail' ? '#6b6253' : P.jn; g.beginPath(); g.arc(n.x, n.y, n.r * .98, 0, 7); g.fill(); }
    // markings
    if (z > .7) {
      g.lineWidth = .15;
      for (const L of net.links) {
        if (!segInView({ x: L.x0, y: L.y0 }, { x: L.x1, y: L.y1 }, this.view, 10)) continue;
        const r = net.roads[L.road];
        if (r.surface === 'unpaved' || L.kind === 'gully') continue;
        g.strokeStyle = P.mark; g.setLineDash([3, 5]);
        for (let k = 1; k < r.lanes; k++) line(g, net, L, k * r.laneW);
        g.setLineDash([]);
        if (L.kind !== 'village' && L.kind !== 'mountain') line(g, net, L, L.width - .15);
        if (!L.divided && L.id < L.twin) { g.strokeStyle = r.kind === 'highway' || r.kind === 'sh2' ? P.yellow : P.mark; g.setLineDash(r.kind === 'residential' || r.kind === 'market' ? [2, 4] : []); line(g, net, L, 0); g.setLineDash([]); }
        if (net.nodes[L.to].kind === 'signal') { g.strokeStyle = P.mark; g.lineWidth = .45; const a = linkPos(net, L.id, L.len - 5.6, 0), b = linkPos(net, L.id, L.len - 5.6, L.width); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.lineWidth = .15; }
      }
      // zebra crossings
      for (const c of net.crossings) {
        const L = net.links[c.inL], O = net.links[c.outL];
        const a = linkPos(net, c.inL, c.sIn, c.wIn), b = linkPos(net, c.outL, c.sOut, c.wOut);
        if (!inView(a[0], a[1], 20)) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
        g.fillStyle = light === 'night' ? 'rgba(200,200,190,.55)' : 'rgba(250,250,245,.9)';
        g.save(); g.translate(a[0], a[1]); g.rotate(Math.atan2(uy, ux));
        for (let k = .3; k < len - .3; k += 1.1) g.fillRect(k, -1.6, .55, 3.2);
        g.restore(); void L; void O;
      }
      // bus stops
      for (const L of net.links) for (const s of L.busStops ?? []) { const p = linkPos(net, L.id, s, L.width + 1.2); if (!inView(p[0], p[1])) continue; g.fillStyle = '#1d4ed8'; g.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3); if (z > 2.5) { g.fillStyle = '#fff'; g.font = '1.6px sans-serif'; g.fillText('BUS', p[0] - 1.3, p[1] + .5); } }
    }
    // rail line
    if (net.railGate) { const n = net.nodes[net.railGate.node]; g.strokeStyle = '#4a4036'; g.lineWidth = 3; g.beginPath(); g.moveTo(n.x - 1600, n.y + (net.railGate.slope ?? 0)); g.lineTo(n.x + 1600, n.y - (net.railGate.slope ?? 0)); g.stroke(); g.strokeStyle = '#8a8178'; g.lineWidth = .4; g.setLineDash([.6, 1.2]); g.lineWidth = 2.6; g.stroke(); g.setLineDash([]); }
    // buildings & trees
    if (this.opts.decor) for (const d of net.decor) {
      if (d.kind === 'field' || !inView(d.x, d.y, 20)) continue;
      if (d.kind === 'tree') { if (z < .35) continue; g.fillStyle = P.shadow; g.beginPath(); g.arc(d.x + 1.2, d.y + 1.2, d.r, 0, 7); g.fill(); g.fillStyle = P.tree; g.beginPath(); g.arc(d.x, d.y, d.r, 0, 7); g.fill(); g.fillStyle = P.tree2; g.beginPath(); g.arc(d.x + d.r * .25, d.y + d.r * .2, d.r * .55, 0, 7); g.fill(); continue; }
      g.save(); g.translate(d.x, d.y); g.rotate(d.ang);
      const sh = Math.min(6, d.floors * 1.1); g.fillStyle = P.shadow; g.fillRect(-d.w / 2 + sh * .7, -d.h / 2 + sh * .7, d.w, d.h);
      g.fillStyle = P.bldg[d.tone % P.bldg.length]; g.fillRect(-d.w / 2, -d.h / 2, d.w, d.h);
      if (z > 1) { g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = .3; g.strokeRect(-d.w / 2, -d.h / 2, d.w, d.h); g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(-d.w / 2 + 1, -d.h / 2 + 1, d.w - 2, d.h * .35); if (light !== 'day' && (d.x * 7 + d.y * 3) % 5 < 2.5) { g.fillStyle = 'rgba(255,210,120,.55)'; g.fillRect(-d.w / 4, -d.h / 4, d.w / 6, d.h / 6); } }
      g.restore();
    }
    // network places
    for (const h of net.hospitals) if (h.place) this.hospital(g, net, h, w, P);
    for (const s of net.stations) this.station(g, net, s, P);
    // obstacles
    for (const o of w.obst) if (o.on) this.obstacle(g, net, o, rt);
    // route & incident markers
    if (this.opts.routes) for (const m of w.ops.missions) this.missionOverlay(g, net, w, m, rt);
    // pedestrians
    if (this.opts.peds && z > .5) for (const p of w.peds) { if (p.x === undefined || !inView(p.x, p.y)) continue; g.fillStyle = p.jay ? '#b45309' : light === 'night' ? '#cbd5e1' : '#334155'; g.beginPath(); g.arc(p.x, p.y, .38, 0, 7); g.fill(); if (z > 3) { g.fillStyle = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#9333ea'][p.id % 5]; g.beginPath(); g.arc(p.x, p.y, .22, 0, 7); g.fill(); } }
    // vehicles
    const sel = this.selected?.type === 'veh' ? this.selected.id : -1;
    for (const v of w.veh) {
      const x = v.px + (v.x - v.px) * alpha, y = v.py + (v.y - v.py) * alpha;
      if (!inView(x, y, 10)) continue;
      let h = v.h; const dh = angDiff(v.ph, v.h); h = v.ph + dh * alpha;
      this.vehicle(g, v, x, y, h, light, rt, z, v.id === sel);
    }
    if (sel >= 0) this.inspectOverlay(g, net, w, sel);
    // crew
    for (const m of w.ops.missions) { const c = crewPos(m); if (!c) continue; this.crew(g, m, c, rt); }
    for (const m of w.ops.missions) for (const s of [m.firstResponder, m.rescueUnit]) if (s?.walk) { const c = alongPoly(s.walk.pts, Math.min(s.walk.d, s.walk.len)); this.dot(g, c[0], c[1], '#f97316', .5); }
    // signals
    if (this.opts.signals) for (const n of net.nodes) if ((n.kind === 'signal' || n.kind === 'rail') && inView(n.x, n.y, n.r + 10)) this.signal(g, net, w, n, z);
    // night lighting overlay (screen space) with headlight glows
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (P.dark > .3) {
      g.fillStyle = `rgba(8,12,28,${P.dark})`; g.fillRect(0, 0, this.W, this.H);
      g.globalCompositeOperation = 'lighter';
      const ws = (x, y) => [(x - this.cam.x) * z + this.W / 2, (y - this.cam.y) * z + this.H / 2];
      const head = glow('255,235,180', .45 * P.dark + .15), blue = glow('80,140,255', .6), red = glow('255,60,60', .55), lamp = glow('255,200,120', .25);
      const r = Math.max(3, 9 * z), rr = Math.max(8, 22 * z), blink = Math.sin(rt * 14) > 0;
      for (const v of w.veh) { if (v.parked || v.cls === 'bicycle') continue; const [sx, sy] = ws(v.x, v.y); if (sx < -40 || sy < -40 || sx > this.W + 40 || sy > this.H + 40) continue; const hx = sx + Math.cos(v.h) * (v.L / 2 + 4) * z, hy = sy + Math.sin(v.h) * (v.L / 2 + 4) * z; g.drawImage(head, hx - r, hy - r, 2 * r, 2 * r); if (v.siren) g.drawImage(blink ? blue : red, sx - rr, sy - rr, 2 * rr, 2 * rr); }
      for (const n of net.nodes) if (n.kind === 'signal') { const [sx, sy] = ws(n.x, n.y); const q = Math.max(20, n.r * 2.2 * z); g.drawImage(lamp, sx - q, sy - q, 2 * q, 2 * q); }
      g.globalCompositeOperation = 'source-over';
    }
    // weather
    const wx = w.cfg.weather;
    if (wx === 'rain') { if (this.rain.length < 260) for (let i = 0; i < 260; i++) this.rain.push([Math.random(), Math.random(), .5 + Math.random()]); g.strokeStyle = 'rgba(170,190,220,.45)'; g.lineWidth = 1; g.beginPath(); for (const d of this.rain) { const x = ((d[0] + rt * .05 * d[2]) % 1) * this.W, y = ((d[1] + rt * .9 * d[2]) % 1) * this.H; g.moveTo(x, y); g.lineTo(x - 3, y + 12); } g.stroke(); g.fillStyle = 'rgba(40,60,90,.12)'; g.fillRect(0, 0, this.W, this.H); }
    if (wx === 'fog') { const gr = g.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * .15, this.W / 2, this.H / 2, Math.max(this.W, this.H) * .7); gr.addColorStop(0, 'rgba(225,228,232,.35)'); gr.addColorStop(1, 'rgba(225,228,232,.85)'); g.fillStyle = gr; g.fillRect(0, 0, this.W, this.H); }
    if (wx === 'heat') { g.fillStyle = 'rgba(255,170,60,.08)'; g.fillRect(0, 0, this.W, this.H); }
    // labels (screen space)
    if (this.opts.labels) this.labels(g, net, w, z, light);
  }
  labels(g, net, w, z, light) {
    const ws = (x, y) => [(x - this.cam.x) * z + this.W / 2, (y - this.cam.y) * z + this.H / 2];
    g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center';
    const ink = light === 'night' ? 'rgba(226,232,240,.9)' : 'rgba(15,23,42,.85)', halo = light === 'night' ? 'rgba(15,23,42,.8)' : 'rgba(255,255,255,.85)';
    const txt = (s, x, y) => { g.lineWidth = 3; g.strokeStyle = halo; g.strokeText(s, x, y); g.fillStyle = ink; g.fillText(s, x, y); };
    if (z > .25 && z < 4) for (const n of net.nodes) if (n.name && (n.kind === 'signal' || z > .8)) { const [x, y] = ws(n.x + n.r + 4, n.y - n.r - 4); if (x > 0 && y > 0 && x < this.W && y < this.H) { g.textAlign = 'left'; txt(n.name, x, y); } }
    g.textAlign = 'center';
    for (const h of net.hospitals) if (h.place) { const [hx, hy] = linkPos(net, h.place.link, h.place.s, net.links[h.place.link].width + 14); const [x, y] = ws(hx, hy - 16); if (x > 0 && y > 0 && x < this.W && y < this.H) { g.font = '700 11px Inter, system-ui, sans-serif'; txt('🏥 ' + h.id + ' · ' + h.name.split('(')[0].trim(), x, y); } }
    g.font = '600 10px Inter, system-ui, sans-serif';
    if (z > .3) for (const s of net.stations) { const p = linkPos(net, s.place.link, s.place.s, net.links[s.place.link].width + 8); const [x, y] = ws(p[0], p[1] - 9); if (x > 0 && y > 0 && x < this.W && y < this.H) txt(s.name, x, y); }
    if (z < 1.2) for (const l of net.labels) { const [x, y] = ws(l.x, l.y); g.save(); g.translate(x, y); g.rotate(l.rot ?? 0); g.font = '700 10px Inter, system-ui, sans-serif'; g.fillStyle = light === 'night' ? 'rgba(148,163,184,.8)' : 'rgba(51,65,85,.7)'; g.fillText(l.text, 0, 0); g.restore(); }
    g.textAlign = 'left';
  }
  hospital(g, net, h, w, P) {
    const L = net.links[h.place.link], [x, y] = linkPos(net, h.place.link, h.place.s, L.width + 14), ang = Math.atan2(L.uy, L.ux);
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = P.shadow; g.fillRect(-15, -9, 34, 22); g.fillStyle = P.dark > .4 ? '#3c4654' : '#f8fafc'; g.fillRect(-17, -11, 34, 22); g.strokeStyle = '#dc2626'; g.lineWidth = .8; g.strokeRect(-17, -11, 34, 22);
    g.fillStyle = '#dc2626'; g.fillRect(-2, -7, 4, 14); g.fillRect(-7, -2, 14, 4);
    const H = w.ops.hosp[h.id]; if (H) { const busy = H.busy.length / Math.max(1, H.bays); g.fillStyle = busy >= 1 ? '#dc2626' : busy > .5 ? '#f59e0b' : '#16a34a'; g.fillRect(-17, 12, 34 * Math.min(1, busy), 1.8); }
    g.restore();
  }
  station(g, net, s, P) {
    const L = net.links[s.place.link], [x, y] = linkPos(net, s.place.link, s.place.s, L.width + 8);
    g.save(); g.translate(x, y); g.rotate(Math.atan2(L.uy, L.ux));
    g.fillStyle = P.shadow; g.fillRect(-7, -4, 16, 10); g.fillStyle = s.id.startsWith('F') ? '#b91c1c' : s.id.startsWith('P') ? '#1e3a8a' : '#f97316'; g.fillRect(-8, -5, 16, 10);
    g.fillStyle = '#fff'; g.font = 'bold 4px sans-serif'; g.textAlign = 'center'; g.fillText(s.id.startsWith('F') ? 'FIRE' : s.id.startsWith('P') ? 'POLICE' : '108', 0, 1.5); g.textAlign = 'left';
    g.restore();
  }
  obstacle(g, net, o, rt) {
    const L = net.links[o.link], mid = (o.s0 + o.s1) / 2, lat = (o.l0 + o.l1) / 2, [x, y] = linkPos(net, o.link, mid, lat), ang = Math.atan2(L.uy, L.ux) + (o.ang ?? 0);
    const len = o.s1 - o.s0, wid = o.l1 - o.l0;
    g.save(); g.translate(x, y); g.rotate(ang);
    if (o.kind === 'crash') {
      g.fillStyle = 'rgba(220,38,38,.18)'; g.beginPath(); g.arc(0, 0, Math.max(len, wid) * .9 + Math.sin(rt * 4) * .6, 0, 7); g.fill();
      g.fillStyle = '#9ca3af'; g.save(); g.rotate(.5); rr(g, -2.1, -.9, 4.2, 1.8, .5); g.fill(); g.restore();
      g.fillStyle = '#1f2937'; g.save(); g.translate(2.2, .8); g.rotate(-1.1); rr(g, -1, -.35, 2, .7, .3); g.fill(); g.restore();
      g.fillStyle = '#fbbf24'; for (let k = 0; k < 7; k++) g.fillRect(-3 + k * .9, (k % 3 - 1) * .9, .25, .25);
      g.fillStyle = '#f97316'; for (const c of [[-len / 2 - 2, -wid / 2], [-len / 2 - 2, wid / 2], [len / 2 + 1, 0]]) { g.beginPath(); g.moveTo(c[0], c[1] - .35); g.lineTo(c[0] + .35, c[1] + .35); g.lineTo(c[0] - .35, c[1] + .35); g.fill(); }
    } else if (o.kind === 'construction') {
      g.fillStyle = '#fde68a'; g.fillRect(-len / 2, -wid / 2, len, wid);
      g.fillStyle = '#ea580c'; for (let k = -len / 2; k < len / 2; k += 2) { g.fillRect(k, -wid / 2, 1, .4); g.fillRect(k, wid / 2 - .4, 1, .4); }
      g.fillStyle = '#78716c'; g.fillRect(-len / 4, -wid / 4, len / 6, wid / 2);
    } else if (o.cls) { drawBody(g, o.cls, len, wid, '#' + ((o.id.charCodeAt(1) * 7919) % 0xffffff).toString(16).padStart(6, '8'), false, 0, false); }
    else { g.fillStyle = '#57534e'; g.fillRect(-len / 2, -wid / 2, len, wid); }
    g.restore();
  }
  missionOverlay(g, net, w, m, rt) {
    if (m.done) return;
    const prim = m.primary;
    if (m.pos) { const [x, y] = linkPos(net, m.pos.link, m.pos.s, net.links[m.pos.link].width + (m.access.kind === 'road' ? 0 : 0)); const r = 7 + Math.sin(rt * 3) * 2; g.strokeStyle = prim ? 'rgba(220,38,38,.9)' : 'rgba(234,88,12,.7)'; g.lineWidth = 1.2 / Math.max(this.cam.z, .3) * 1.5; g.beginPath(); g.arc(x, y, r / Math.min(1, this.cam.z), 0, 7); g.stroke(); g.fillStyle = prim ? '#dc2626' : '#ea580c'; g.beginPath(); g.arc(x, y, 1.6 / Math.min(1, this.cam.z), 0, 7); g.fill(); }
    const a = m.veh != null ? w.veh.find(v => v.id === m.veh) : null;
    if (a?.route && a.dest && prim) {
      g.strokeStyle = m.phase === 'toHosp' ? 'rgba(22,163,74,.75)' : 'rgba(37,99,235,.75)'; g.lineWidth = Math.max(1.6, 3.5 / this.cam.z); g.setLineDash([6 / Math.min(this.cam.z, 1), 4 / Math.min(this.cam.z, 1)]); g.lineDashOffset = -rt * 20;
      g.beginPath(); g.moveTo(a.x, a.y);
      for (let i = a.ri; i < a.route.length; i++) { const L = net.links[a.route[i]], s1 = i === a.route.length - 1 ? a.dest.s : L.len; const p = linkPos(net, L.id, s1, L.width / 2); if (i > a.ri) { const p0 = linkPos(net, L.id, 0, L.width / 2); g.lineTo(p0[0], p0[1]); } g.lineTo(p[0], p[1]); }
      g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
    }
  }
  // inspection aids for the selected vehicle: what blocks it (vehicle / obstruction), the lateral target it accepted, the
  // last rejected target (red, with the reason shown in the Inspector), and the siren it is responding to
  inspectOverlay(g, net, w, id) {
    const v = w.veh.find(x => x.id === id); if (!v || v.jn) return;
    const L = net.links[v.link], box = (lat, col, dash) => { const [x, y] = linkPos(net, v.link, v.s - v.L / 2, lat); g.save(); g.translate(x, y); g.rotate(Math.atan2(L.uy, L.ux)); g.setLineDash(dash ? [.5, .4] : []); g.strokeStyle = col; g.lineWidth = .18; g.strokeRect(-v.L / 2, -v.W / 2, v.L, v.W); g.restore(); };
    const link = (o, col) => { if (!o) return; g.strokeStyle = col; g.lineWidth = .25; g.setLineDash([.6, .4]); g.beginPath(); g.moveTo(v.x, v.y); g.lineTo(o[0], o[1]); g.stroke(); g.setLineDash([]); };
    if (v.lead >= 0 && (v.leadKind === 'veh' || v.leadKind === 'oncoming')) { const o = w.veh.find(x => x.id === v.lead); if (o) link([o.x, o.y], '#facc15'); }
    else if (v.leadKind && v.leadKind !== 'signal' && v.leadKind !== 'hold' && v.leadKind !== 'ped') { const o = w.obst.find(x => x.id === v.lead && x.on); if (o) link(linkPos(net, o.link, (o.s0 + o.s1) / 2, (o.l0 + o.l1) / 2), '#f97316'); }
    if (Math.abs(v.tLat - v.lat) > .05) box(v.tLat, '#22d3ee', false);
    if (v.latInfo?.rejected && w.t - v.latInfo.t < 3) box(v.latInfo.rejected.at, '#ef4444', true);
    if (v.yEnc) { const a = w.veh.find(x => x.id === v.yAmb); if (a) link([a.x, a.y], '#60a5fa'); }
  }

  vehicle(g, v, x, y, h, light, rt, z, sel) {
    g.save(); g.translate(x, y); g.rotate(h);
    if (z < .45) { g.fillStyle = v.siren ? '#ef4444' : v.emerg ? '#fff' : colorOf(v); g.fillRect(-v.L / 2, -Math.max(v.W, 1.2) / 2, v.L, Math.max(v.W, 1.2)); g.restore(); return; }
    drawBody(g, v.cls, v.L, v.W, colorOf(v), v.brake && light !== 'day' ? 2 : v.brake, v.blink && (rt * 3 % 1 < .5) ? v.blink : 0, v.siren ? rt : false, v);
    if (sel) { g.strokeStyle = '#22d3ee'; g.lineWidth = .35; g.strokeRect(-v.L / 2 - .6, -v.W / 2 - .6, v.L + 1.2, v.W + 1.2); }
    if (v.ys === 2 && z > 2) { g.fillStyle = 'rgba(34,197,94,.9)'; g.beginPath(); g.arc(0, -v.W / 2 - .6, .3, 0, 7); g.fill(); }
    g.restore();
  }
  crew(g, m, c, rt) {
    const [x, y, a] = c; const n = m.crew.n ?? 2;
    g.save(); g.translate(x, y); g.rotate(a);
    if (m.crew.carry) { g.fillStyle = '#e5e7eb'; g.fillRect(-1.1, -.35, 2.2, .7); g.fillStyle = '#ef4444'; g.fillRect(-.6, -.2, .9, .4); }
    for (let i = 0; i < n; i++) { const ox = (i % 2 ? 1.3 : -1.3), oy = (i < 2 ? 0 : .8) * (i % 2 ? 1 : -1) + Math.sin(rt * 9 + i) * .05; g.fillStyle = '#f97316'; g.beginPath(); g.arc(ox, oy, .38, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ox, oy, .14, 0, 7); g.fill(); }
    g.restore();
  }
  dot(g, x, y, c, r) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  signal(g, net, w, n, z) {
    const s = w.sig[n.id]; if (!s) return;
    for (let i = 0; i < n.approaches.length; i++) {
      const L = net.links[n.approaches[i]], st = sigState(w, n.id, L.id);
      const [x, y] = linkPos(net, L.id, L.len - 5, L.width + .9);
      const col = st === 'G' ? '#22c55e' : st === 'A' ? '#f59e0b' : '#ef4444';
      g.fillStyle = '#111827'; g.fillRect(x - .8, y - .8, 1.6, 1.6);
      g.fillStyle = col; g.beginPath(); g.arc(x, y, .62, 0, 7); g.fill();
      if (s.prio && !s.prio.served && s.prio.i === i) { g.strokeStyle = '#38bdf8'; g.lineWidth = .4; g.beginPath(); g.arc(x, y, 1.4 + Math.sin(performance.now() / 120) * .2, 0, 7); g.stroke(); }
      if (z > 1.5 && s.mode !== 'rail') { const cd = Math.ceil(sigCountdown(w, n.id, i)); const [tx, ty] = linkPos(net, L.id, L.len - 8.5, L.width + 1.1); g.fillStyle = '#0b0f19'; g.fillRect(tx - 1.4, ty - .9, 2.8, 1.8); g.fillStyle = col; g.font = 'bold 1.4px monospace'; g.textAlign = 'center'; g.fillText(String(Math.min(cd, 99)).padStart(2, '0'), tx, ty + .5); g.textAlign = 'left'; }
    }
    if (n.kind === 'rail') { const closed = s.ph === 'closed'; g.strokeStyle = closed ? '#dc2626' : '#e5e7eb'; g.lineWidth = .6; g.setLineDash([1, 1]); for (const L of n.approaches.map(id => net.links[id])) { const a = linkPos(net, L.id, L.len - 2, 0), b = linkPos(net, L.id, L.len - 2, closed ? L.width : 1); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); } g.setLineDash([]); }
  }
}
function colorOf(v) {
  switch (v.cls) {
    case 'auto': return '#facc15';
    case 'erick': return '#38bdf8';
    case 'citybus': return '#ea580c';
    case 'schoolbus': return '#fbbf24';
    case 'privbus': return '#7c3aed';
    case 'truck': return '#b45309';
    case 'lcv': return '#e5e7eb';
    case 'tractor': return '#dc2626';
    case 'ambulance': case 'ambBLS': return '#ffffff';
    case 'police': return '#1e3a8a';
    case 'fire': return '#b91c1c';
    case 'bikeResponder': return '#f97316';
    case 'feederVeh': return '#fb923c';
    case 'moto': case 'scooter': case 'bicycle': return TW_COLS[v.id % TW_COLS.length];
    default: return CAR_COLS[v.id % CAR_COLS.length];
  }
}
// body drawn centred at origin, facing +x
function drawBody(g, cls, L, W, col, brake, blink, siren, v) {
  const hl = L / 2, hw = W / 2;
  if (cls === 'moto' || cls === 'scooter' || cls === 'bicycle' || cls === 'bikeResponder') {
    g.fillStyle = '#111'; g.fillRect(-hl, -.12, L, .24);
    g.fillStyle = col; rr(g, -hl * .55, -hw * .7, L * .6, W * .7, .2); g.fill();
    g.fillStyle = cls === 'bicycle' ? '#6b7280' : '#1f2937'; g.beginPath(); g.arc(-hl * .15, 0, .26, 0, 7); g.fill(); // rider helmet
    if (cls === 'bikeResponder' && siren !== false) { g.fillStyle = (siren * 6 % 1) < .5 ? '#3b82f6' : '#ef4444'; g.beginPath(); g.arc(hl * .3, 0, .18, 0, 7); g.fill(); }
    if (brake) { g.fillStyle = '#ef4444'; g.fillRect(-hl - .05, -.1, .12, .2); }
    return;
  }
  if (cls === 'feederVeh') { // motorcycle (left) + stretcher sidecar (right)
    g.fillStyle = '#111'; g.fillRect(-hl * .4, -hw, L * .7, .24);
    g.fillStyle = col; rr(g, -hl * .2, -hw + .02, L * .45, .32, .12); g.fill();
    g.fillStyle = '#e5e7eb'; rr(g, -hl, -hw + .4, L, W - .45, .2); g.fill(); g.strokeStyle = '#ef4444'; g.lineWidth = .1; g.stroke();
    if (siren !== false) { g.fillStyle = (siren * 6 % 1) < .5 ? '#3b82f6' : '#ef4444'; g.beginPath(); g.arc(hl * .3, -hw + .15, .16, 0, 7); g.fill(); }
    return;
  }
  g.fillStyle = 'rgba(0,0,0,.22)'; rr(g, -hl + .25, -hw + .25, L, W, .4); g.fill();
  g.fillStyle = col; rr(g, -hl, -hw, L, W, cls === 'auto' || cls === 'erick' ? .7 : .35); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = .08; g.stroke();
  if (cls === 'auto') { g.fillStyle = '#166534'; rr(g, -hl * .7, -hw * .85, L * .75, hw * 1.7, .5); g.fill(); g.fillStyle = '#1f2937'; g.fillRect(hl * .45, -hw * .7, .25, W * .7); }
  else if (cls === 'erick') { g.fillStyle = '#e0f2fe'; g.fillRect(-hl * .7, -hw * .8, L * .7, hw * 1.6); }
  else if (cls.endsWith('bus')) { g.fillStyle = 'rgba(15,23,42,.55)'; for (let k = -hl + 1.2; k < hl - 1.5; k += 1.6) { g.fillRect(k, -hw + .12, 1.1, .3); g.fillRect(k, hw - .42, 1.1, .3); } g.fillStyle = 'rgba(30,41,59,.85)'; g.fillRect(hl - .9, -hw + .2, .6, W - .4); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(-hl + .5, -hw * .4, L - 1.5, hw * .8); }
  else if (cls === 'truck' || cls === 'lcv' || cls === 'tractor') { g.fillStyle = cls === 'truck' ? '#78350f' : cls === 'tractor' ? '#7f1d1d' : '#cbd5e1'; g.fillRect(-hl, -hw, L * .68, W); g.fillStyle = 'rgba(30,41,59,.85)'; g.fillRect(hl - .9, -hw + .2, .45, W - .4); if (cls === 'truck') { g.fillStyle = '#facc15'; g.fillRect(-hl + .2, -hw + .2, L * .6, .15); } }
  else { // cars & EMS: windscreen, roof, rear glass
    g.fillStyle = 'rgba(30,41,59,.88)'; rr(g, hl * .18, -hw * .78, L * .2, hw * 1.56, .2); g.fill();
    g.fillStyle = 'rgba(30,41,59,.7)'; rr(g, -hl * .78, -hw * .72, L * .12, hw * 1.44, .15); g.fill();
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(-hl * .5, -hw * .55, L * .45, hw * 1.1);
  }
  if (cls === 'ambulance' || cls === 'ambBLS') {
    g.fillStyle = '#dc2626'; g.fillRect(-hl, -hw, L, .22); g.fillRect(-hl, hw - .22, L, .22);
    g.fillStyle = '#dc2626'; g.fillRect(-hl * .4 - .15, -.6, .3, 1.2); g.fillRect(-hl * .4 - .6, -.15, 1.2, .3);
    g.fillStyle = '#facc15'; g.fillRect(-hl, -hw, .25, W);
    if (siren !== false) { const k = (siren * 5) % 1 < .5; g.fillStyle = k ? '#3b82f6' : '#ef4444'; g.fillRect(hl * .1, -hw * .8, .5, hw * .7); g.fillStyle = k ? '#ef4444' : '#3b82f6'; g.fillRect(hl * .1, hw * .1, .5, hw * .7); g.fillStyle = k ? 'rgba(59,130,246,.25)' : 'rgba(239,68,68,.25)'; g.beginPath(); g.arc(0, 0, 4.2, 0, 7); g.fill(); }
  }
  if (cls === 'police' || cls === 'fire') { if (siren !== false) { g.fillStyle = (siren * 5) % 1 < .5 ? '#3b82f6' : '#ef4444'; g.fillRect(-.2, -hw * .7, .4, W * .7); } if (cls === 'fire') { g.fillStyle = '#e5e7eb'; g.fillRect(-hl + .4, -.2, L * .6, .4); } }
  g.fillStyle = '#fef9c3'; g.fillRect(hl - .12, -hw + .15, .12, .32); g.fillRect(hl - .12, hw - .47, .12, .32);
  g.fillStyle = brake ? '#ff2d2d' : 'rgba(127,29,29,.9)'; g.fillRect(-hl, -hw + .15, .14, .3); g.fillRect(-hl, hw - .45, .14, .3);
  if (brake === 2) { g.fillStyle = 'rgba(255,45,45,.35)'; g.beginPath(); g.arc(-hl - .4, 0, 1.2, 0, 7); g.fill(); }
  if (blink) { g.fillStyle = '#fbbf24'; const sy = blink > 0 ? hw - .1 : -hw - .1; g.fillRect(hl - .5, sy, .45, .2); g.fillRect(-hl + .05, sy, .45, .2); }
  void v;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function line(g, net, L, lat) { const a = linkPos(net, L.id, 0, lat), b = linkPos(net, L.id, L.len, lat); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
function segInView(A, B, v, pad) { return Math.max(A.x, B.x) + pad > v.vx0 && Math.min(A.x, B.x) - pad < v.vx1 && Math.max(A.y, B.y) + pad > v.vy0 && Math.min(A.y, B.y) - pad < v.vy1; }
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
export { colorOf };
