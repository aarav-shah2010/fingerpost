// Seeded randomness and the handful of distributions the language supports.

export class Rng {
  constructor(seed = 1) {
    // splitmix32 to fill sfc32 state
    let s = seed >>> 0;
    const mix = () => { s = (s + 0x9e3779b9) | 0; let t = s ^ (s >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); return (t ^ (t >>> 15)) >>> 0; };
    this.a = mix(); this.b = mix(); this.c = mix(); this.d = 1; this.spare = NaN;
    for (let i = 0; i < 12; i++) this.uniform();
  }
  uniform() { // in (0, 1)
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return ((t >>> 0) + 0.5) / 4294967296;
  }
  normal() {
    if (this.spare === this.spare) { const s = this.spare; this.spare = NaN; return s; }
    let u, v, r;
    do { u = 2 * this.uniform() - 1; v = 2 * this.uniform() - 1; r = u * u + v * v; } while (r >= 1 || r === 0);
    const f = Math.sqrt((-2 * Math.log(r)) / r);
    this.spare = v * f;
    return u * f;
  }
  int(n) { return Math.floor(this.uniform() * n); }
  gamma(k) {
    if (k < 1) return this.gamma(k + 1) * this.uniform() ** (1 / k);
    const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = this.normal(), v = (1 + c * x) ** 3;
      if (v > 0 && Math.log(this.uniform()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  }
  poisson(m) {
    if (!(m > 0)) return m === 0 ? 0 : NaN;
    if (m < 30) { const L = Math.exp(-m); let k = 0, p = this.uniform(); while (p > L) { k++; p *= this.uniform(); } return k; }
    if (m > 1e12) return Math.round(m + Math.sqrt(m) * this.normal());
    // Hörmann's PTRS
    const b = 0.931 + 2.53 * Math.sqrt(m), a = -0.059 + 0.02483 * b, inv = 1.1239 + 1.1328 / (b - 3.4), vr = 0.9277 - 3.6224 / (b - 2);
    for (;;) {
      const u = this.uniform() - 0.5, v = this.uniform(), us = 0.5 - Math.abs(u);
      const k = Math.floor((2 * a / us + b) * u + m + 0.43);
      if (us >= 0.07 && v <= vr) return k;
      if (k < 0 || (us < 0.013 && v > us)) continue;
      if (Math.log(v) + Math.log(inv) - Math.log(a / (us * us) + b) <= k * Math.log(m) - m - lgamma(k + 1)) return k;
    }
  }
}

const LG = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
const FACT = (() => { const f = new Float64Array(4096); for (let i = 2; i < f.length; i++) f[i] = f[i - 1] + Math.log(i); return f; })();
export function lgamma(x) {
  if (x > 0 && x < 4096 && Number.isInteger(x)) return FACT[x - 1];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  for (let i = 0; i < 8; i++) a += LG[i] / (x + i + 1);
  const t = x + 7.5;
  return 0.9189385332046727 + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export function normCdf(z) {
  // West (2005) double precision
  const x = Math.abs(z);
  let c;
  if (x > 37) c = 0;
  else {
    const e = Math.exp((-x * x) / 2);
    if (x < 7.07106781186547) {
      let b = 3.52624965998911e-2 * x + 0.700383064443688;
      b = b * x + 6.37396220353165; b = b * x + 33.912866078383; b = b * x + 112.079291497871; b = b * x + 221.213596169931; b = b * x + 220.206867912376;
      let d = 8.83883476483184e-2 * x + 1.75566716318264;
      d = d * x + 16.064177579207; d = d * x + 86.7807322029461; d = d * x + 296.564248779674; d = d * x + 637.333633378831; d = d * x + 793.826512519948; d = d * x + 440.413735824752;
      c = (e * b) / d;
    } else {
      const b = x + 1 / (x + 2 / (x + 3 / (x + 4 / (x + 0.65))));
      c = e / b / 2.506628274631;
    }
  }
  return z > 0 ? 1 - c : c;
}

// ---- measurement families -------------------------------------------------------------------
export const FAMILY = { normal: 0, lognormal: 1, poisson: 2, negbinomial: 3, binomial: 4 };
export const isDiscrete = (f) => f >= 2;
const HALF_LOG_2PI = 0.9189385332046727;

/** log p(y | a, b). Returns -Infinity for impossible or malformed cases, never NaN. */
export function logpdf(f, y, a, b) {
  let r;
  switch (f) {
    case 0: { if (!(b > 0)) return -Infinity; const z = (y - a) / b; r = -0.5 * z * z - Math.log(b) - HALF_LOG_2PI; break; }
    case 1: { if (!(b > 0) || !(a > 0) || !(y > 0)) return -Infinity; const z = Math.log(y / a) / b; r = -0.5 * z * z - Math.log(b * y) - HALF_LOG_2PI; break; }
    case 2: { y = Math.round(y); if (y < 0 || !(a >= 0)) return -Infinity; if (a < 1e-12) a = 1e-12; r = y * Math.log(a) - a - lgamma(y + 1); break; }
    case 3: { y = Math.round(y); if (y < 0 || !(a >= 0) || !(b > 0)) return -Infinity; if (a < 1e-12) a = 1e-12; r = lgamma(y + b) - lgamma(b) - lgamma(y + 1) + b * Math.log(b / (b + a)) + y * Math.log(a / (a + b)); break; }
    default: { y = Math.round(y); const n = Math.round(a); if (y < 0 || y > n || !(b >= 0 && b <= 1)) return -Infinity; const q = Math.min(1 - 1e-12, Math.max(1e-12, b)); r = lgamma(n + 1) - lgamma(y + 1) - lgamma(n - y + 1) + y * Math.log(q) + (n - y) * Math.log(1 - q); }
  }
  return r === r ? r : -Infinity;
}
export const meanOf = (f, a, b) => (f === 4 ? Math.round(a) * b : a);
export function sdOf(f, a, b) {
  switch (f) {
    case 0: return b;
    case 1: return a * Math.sqrt(Math.expm1(b * b) * Math.exp(b * b));
    case 2: return Math.sqrt(a);
    case 3: return Math.sqrt(a + (a * a) / b);
    default: return Math.sqrt(a * b * (1 - b));
  }
}
export function sample(f, a, b, rng) {
  switch (f) {
    case 0: return a + b * rng.normal();
    case 1: return a * Math.exp(b * rng.normal());
    case 2: return rng.poisson(Math.max(a, 1e-12));
    case 3: return rng.poisson((Math.max(a, 1e-12) * rng.gamma(b)) / b);
    default: {
      const n = Math.round(a);
      if (!(n >= 0) || !(b >= 0 && b <= 1)) return NaN;
      if (n > 5000) return Math.min(n, Math.max(0, Math.round(n * b + Math.sqrt(n * b * (1 - b)) * rng.normal())));
      let k = 0; for (let i = 0; i < n; i++) if (rng.uniform() < b) k++;
      return k;
    }
  }
}

export function logSumExp(xs) {
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  if (m === -Infinity) return m;
  let s = 0;
  for (const x of xs) s += Math.exp(x - m);
  return m + Math.log(s);
}
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const i = q * (sorted.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
