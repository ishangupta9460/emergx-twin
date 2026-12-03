// Deterministic randomness. Two mechanisms:
//  - stateful streams ({r}) stored inside agents, so world snapshots (structuredClone) capture them;
//  - stateless keyed draws u(...key) used for common random numbers: the same key gives the same
//    uniform in the baseline and EmergX worlds, so outcomes diverge only through mechanisms.
export function hash(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; h ^= h >>> 16;
  }
  return h >>> 0;
}
export const stream = (...parts) => ({ r: hash(...parts) });
export function next(o) { // mulberry32
  let t = (o.r = (o.r + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
}
export const u = (...key) => (hash(...key) + 0.5) / 4294967296;
// Acklam inverse normal CDF (|err| < 1.2e-9)
export function invNorm(p) {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
// Distribution objects come from the parameter registry. quantile() maps a uniform to a value,
// which keeps draws monotone in the uniform (needed for paired comparisons).
export function quantile(d, p) {
  if (typeof d === 'number') return d;
  switch (d.type) {
    case 'fixed': return d.value;
    case 'uniform': return d.min + (d.max - d.min) * p;
    case 'normal': return clamp(d.mean + d.sd * invNorm(p), d.min ?? -Infinity, d.max ?? Infinity);
    case 'lognormal': { // median + sigma (log-space)
      const v = d.median * Math.exp(d.sigma * invNorm(p));
      return clamp(v, d.min ?? 0, d.max ?? Infinity);
    }
    case 'triangular': {
      const { min: a, mode: c, max: b } = d, f = (c - a) / (b - a);
      return p < f ? a + Math.sqrt(p * (b - a) * (c - a)) : b - Math.sqrt((1 - p) * (b - a) * (b - c));
    }
    case 'bernoulli': return p < d.p ? 1 : 0;
    default: throw new Error('Unknown distribution ' + d.type);
  }
}
export const draw = (d, o) => quantile(d, next(o));
export function pickWeighted(weights, p) { // weights: {key:w}
  let total = 0; for (const k in weights) total += weights[k];
  let acc = 0; const x = p * total;
  for (const k in weights) { acc += weights[k]; if (x < acc) return k; }
  return Object.keys(weights).at(-1);
}
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const exp = (rate, p) => -Math.log(1 - p) / rate;
