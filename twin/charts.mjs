// Minimal canvas charts (line, grouped bars, histogram) sized to their CSS box. Colours come from CSS variables.
export const COL = { base: '#f59e0b', emx: '#22d3ee', grid: 'rgba(148,163,184,.18)', axis: '#94a3b8', text: '#cbd5e1' };
function prep(c) {
  const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  if (c.width !== (r.width * d | 0) || c.height !== (r.height * d | 0)) { c.width = r.width * d | 0; c.height = r.height * d | 0; }
  const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height); return [g, r.width, r.height];
}
const nice = v => { if (v <= 0) return 1; const e = 10 ** Math.floor(Math.log10(v)), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
export function line(c, series, { yLabel = '', xFmt = x => (x / 60).toFixed(0) + 'm', yMax, marks = [] } = {}) {
  const [g, W, H] = prep(c), L = 34, R = 8, T = 8, B = 18;
  let x0 = Infinity, x1 = -Infinity, y1 = yMax ?? 0;
  for (const s of series) for (const [x, y] of s.data) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (yMax == null && y > y1) y1 = y; }
  if (!isFinite(x0)) { g.fillStyle = COL.axis; g.font = '11px Inter,sans-serif'; g.fillText('No data yet', W / 2 - 30, H / 2); return; }
  if (x1 - x0 < 60) x1 = x0 + 60; y1 = nice(y1 * 1.05 || 1);
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => H - B - y / y1 * (H - T - B);
  g.strokeStyle = COL.grid; g.lineWidth = 1; g.fillStyle = COL.axis; g.font = '10px Inter,sans-serif';
  for (let k = 0; k <= 4; k++) { const y = y1 * k / 4; g.beginPath(); g.moveTo(L, Y(y)); g.lineTo(W - R, Y(y)); g.stroke(); g.fillText(y >= 100 ? y.toFixed(0) : +y.toFixed(1), 2, Y(y) + 3); }
  for (let k = 0; k <= 4; k++) { const x = x0 + (x1 - x0) * k / 4; g.fillText(xFmt(x), X(x) - 8, H - 4); }
  for (const m of marks) { g.strokeStyle = m.color; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(m.x), T); g.lineTo(X(m.x), H - B); g.stroke(); g.setLineDash([]); }
  for (const s of series) { g.strokeStyle = s.color; g.lineWidth = s.width ?? 1.6; g.beginPath(); let first = true; for (const [x, y] of s.data) { if (y == null) { first = true; continue; } first ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y)); first = false; } g.stroke(); }
  if (yLabel) { g.fillStyle = COL.axis; g.fillText(yLabel, L + 4, T + 9); }
}
export function bars(c, rows, { fmt = v => (v / 60).toFixed(1) + 'm', keys = ['base', 'emx'], colors = [COL.base, COL.emx], onClick } = {}) {
  const [g, W, H] = prep(c); const lab = 132, rowH = Math.max(18, Math.min(30, (H - 6) / Math.max(1, rows.length)));
  let mx = 0; for (const r of rows) for (const k of keys) mx = Math.max(mx, r[k] ?? 0); mx = mx || 1;
  g.font = '11px Inter,sans-serif'; c._rows = [];
  rows.forEach((r, i) => {
    const y = 4 + i * rowH; g.fillStyle = COL.text; g.fillText(r.label.length > 22 ? r.label.slice(0, 21) + '…' : r.label, 2, y + rowH / 2 + 3);
    keys.forEach((k, j) => { const v = r[k] ?? 0, w = (W - lab - 52) * v / mx, bh = (rowH - 6) / keys.length; g.fillStyle = colors[j]; g.fillRect(lab, y + 2 + j * bh, Math.max(1, w), bh - 1); g.fillStyle = COL.axis; g.font = '10px Inter,sans-serif'; g.fillText(fmt(v), lab + w + 4, y + 2 + j * bh + bh - 2); g.font = '11px Inter,sans-serif'; });
    c._rows.push([y, y + rowH, r]);
  });
  if (onClick) c.onclick = e => { const b = c.getBoundingClientRect(), y = e.clientY - b.top; const hit = c._rows.find(([a, z]) => y >= a && y < z); if (hit) onClick(hit[2]); };
}
export function histo(c, h, { xFmt = x => (x / 60).toFixed(0), marks = [] } = {}) {
  const [g, W, H] = prep(c), L = 30, B = 18, T = 6, n = h.base.bins.length;
  const tb = h.base.bins.reduce((a, b) => a + b, 0) || 1, te = h.emx.bins.reduce((a, b) => a + b, 0) || 1;
  let mx = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, h.base.bins[i] / tb, h.emx.bins[i] / te);
  const bw = (W - L - 6) / n, Y = v => H - B - v / mx * (H - T - B);
  g.fillStyle = COL.axis; g.font = '10px Inter,sans-serif';
  for (let i = 0; i <= n; i += 5) g.fillText(xFmt(i * h.base.w) + (i === n ? '+' : ''), L + i * bw - 4, H - 4);
  for (let k = 0; k <= 4; k++) { g.fillText((mx * k / 4 * 100).toFixed(0) + '%', 0, Y(mx * k / 4) + 3); g.strokeStyle = COL.grid; g.beginPath(); g.moveTo(L, Y(mx * k / 4)); g.lineTo(W, Y(mx * k / 4)); g.stroke(); }
  for (let i = 0; i < n; i++) { g.fillStyle = 'rgba(245,158,11,.55)'; g.fillRect(L + i * bw + 1, Y(h.base.bins[i] / tb), bw - 2, H - B - Y(h.base.bins[i] / tb)); g.fillStyle = 'rgba(34,211,238,.55)'; g.fillRect(L + i * bw + bw * .3, Y(h.emx.bins[i] / te), bw * .55, H - B - Y(h.emx.bins[i] / te)); }
  for (const m of marks) { const x = L + m.x / h.base.w * bw; g.strokeStyle = m.color; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, H - B); g.stroke(); g.setLineDash([]); g.fillStyle = m.color; g.fillText(m.label, x + 3, T + 10); }
}
export function compare(c, labels, model, observed, { unit = '%' } = {}) {
  const [g, W, H] = prep(c), B = 20, T = 8, n = labels.length, gw = (W - 30) / n;
  let mx = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, model[i], Array.isArray(observed[i]) ? observed[i][1] : observed[i]); mx = nice(mx * 1.1);
  const Y = v => H - B - v / mx * (H - T - B);
  g.font = '10px Inter,sans-serif';
  for (let k = 0; k <= 4; k++) { g.fillStyle = COL.axis; g.fillText((mx * k / 4).toFixed(0), 0, Y(mx * k / 4) + 3); g.strokeStyle = COL.grid; g.beginPath(); g.moveTo(26, Y(mx * k / 4)); g.lineTo(W, Y(mx * k / 4)); g.stroke(); }
  for (let i = 0; i < n; i++) {
    const x = 30 + i * gw; const ob = observed[i];
    g.fillStyle = 'rgba(148,163,184,.55)'; if (Array.isArray(ob)) { g.fillRect(x + gw * .1, Y(ob[1]), gw * .38, Y(ob[0]) - Y(ob[1]) + 2); } else g.fillRect(x + gw * .1, Y(ob), gw * .38, H - B - Y(ob));
    g.fillStyle = COL.emx; g.fillRect(x + gw * .52, Y(model[i]), gw * .38, H - B - Y(model[i]));
    g.fillStyle = COL.text; g.fillText(labels[i], x + gw * .2, H - 5);
  }
  void unit;
}
