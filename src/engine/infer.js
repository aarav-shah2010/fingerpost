// Tempered sequential Monte Carlo. Particles start at the prior and are walked to the posterior; the
// product of the reweighting steps estimates the evidence, p(data | model), which is what lets us compare
// explanations with different numbers of parameters fairly.

import { Rng, logpdf, logSumExp } from './random.js';

export const DEFAULTS = { particles: 400, runs: 3, seed: 1, widen: 1 };

export function fit(model, data, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  return pool(Array.from({ length: o.runs }, (_, r) => fitRun(model, data, r, o)), o);
}

/** One independent run. Runs share nothing, so they can execute in separate workers. */
export function fitRun(model, data, r, opts = {}) {
  const { particles, seed, widen } = { ...DEFAULTS, ...opts };
  model.solves = 0; model.failures = 0;
  const out = smc(model, data, { n: particles, seed: seed * 7919 + r * 104729, widen });
  return { ...out, solves: model.solves, failures: model.failures };
}

export function pool(out, opts = {}) {
  const { seed } = { ...DEFAULTS, ...opts }, runs = out.length, logs = out.map((o) => o.logZ);
  const logZ = logSumExp(logs) - Math.log(runs);
  // Spread of log-evidence across independent runs: an honest error bar on the Monte Carlo.
  const mean = logs.reduce((a, b) => a + b, 0) / runs;
  const se = runs > 1 && Number.isFinite(mean) ? Math.sqrt(logs.reduce((s, v) => s + (v - mean) ** 2, 0) / (runs - 1) / runs) : NaN;

  // Pool particles in proportion to each run's evidence.
  const n = out[0].n, d = out[0].p.length / n, rng = new Rng(seed + 17), theta = new Float64Array(n * d);
  const w = logs.map((l) => (logZ === -Infinity ? 1 / runs : Math.exp(l - logZ) / runs));
  for (let i = 0; i < n; i++) {
    let u = rng.uniform(), r = 0;
    while (r < runs - 1 && u > w[r]) { u -= w[r]; r++; }
    const j = rng.int(n);
    theta.set(out[r].p.subarray(j * d, j * d + d), i * d);
  }
  const solves = out.reduce((s, o) => s + o.solves, 0);
  return {
    logZ, se, n, dim: d, theta,
    failureRate: solves ? out.reduce((s, o) => s + o.failures, 0) / solves : 0,
    stages: Math.max(...out.map((o) => o.stages)),
    acceptance: out.reduce((s, o) => s + o.acceptance, 0) / runs,
  };
}

function smc(model, data, { n, seed, widen }) {
  const rng = new Rng(seed), d = model.dim;
  const plan = model.plan(data), fam = data.map((q) => model.families[q.out]), ys = data.map((q) => q.y);
  const args = new Float64Array(2 * data.length), par = new Float64Array(d);
  const like = (z, at) => {
    model.toParams(z, par, widen, at);
    if (!data.length) return 0;
    if (!model.evaluate(par, plan, args)) return -Infinity;
    let s = 0;
    for (let i = 0; i < ys.length; i++) { s += logpdf(fam[i], ys[i], args[2 * i], args[2 * i + 1]); if (s === -Infinity) return s; }
    return s;
  };
  let z = new Float64Array(n * d), ll = new Float64Array(n), z2 = new Float64Array(n * d), ll2 = new Float64Array(n);
  for (let i = 0; i < z.length; i++) z[i] = rng.normal();
  for (let i = 0; i < n; i++) ll[i] = like(z, i * d);

  let beta = data.length ? 0 : 1, logZ = 0, stages = 0, scale = 1, acc = 0, accN = 0;
  const w = new Float64Array(n), prop = new Float64Array(d), eps = new Float64Array(d);
  while (beta < 1 && stages < 200) {
    let max = -Infinity;
    for (let i = 0; i < n; i++) if (ll[i] > max) max = ll[i];
    if (max === -Infinity) return { logZ: -Infinity, n, p: toP(model, z, n, d, widen), stages, acceptance: 0 };
    const ess = (dl) => { let s = 0, s2 = 0; for (let i = 0; i < n; i++) { const v = Math.exp(dl * (ll[i] - max)); s += v; s2 += v * v; } return (s * s) / s2; };
    let step = 1 - beta;
    if (ess(step) < 0.5 * n) {
      // Particles with zero likelihood cap the achievable ESS, so aim for half of the living ones.
      let alive = 0; for (let i = 0; i < n; i++) if (ll[i] > -Infinity) alive++;
      let lo = 0, hi = step;
      for (let it = 0; it < 60; it++) { const mid = (lo + hi) / 2; if (ess(mid) > 0.5 * alive) lo = mid; else hi = mid; }
      step = Math.max(lo, 1e-10);
    }
    let sum = 0;
    for (let i = 0; i < n; i++) { w[i] = Math.exp(step * (ll[i] - max)); sum += w[i]; }
    logZ += step * max + Math.log(sum / n);
    beta = beta + step > 1 - 1e-9 ? 1 : beta + step;
    // systematic resampling
    let u = rng.uniform() / n, c = w[0] / sum, j = 0;
    for (let i = 0; i < n; i++) {
      while (u > c && j < n - 1) c += w[++j] / sum;
      z2.set(z.subarray(j * d, j * d + d), i * d); ll2[i] = ll[j]; u += 1 / n;
    }
    [z, z2] = [z2, z]; [ll, ll2] = [ll2, ll];

    const chol = cholCov(z, n, d);
    // Move until particles have, on average, accepted several proposals, so duplicates spread out.
    let moved = 0;
    for (let sweep = 0; sweep < 60 && (moved < 4 || sweep < 5); sweep++) {
      let a = 0;
      for (let i = 0; i < n; i++) {
        const at = i * d, s = (sweep % 4 === 3 ? 0.3 : 1) * scale * (2.38 / Math.sqrt(d));
        for (let k = 0; k < d; k++) eps[k] = rng.normal();
        let dp = 0;
        for (let r = 0; r < d; r++) { let v = 0; for (let k = 0; k <= r; k++) v += chol[r * d + k] * eps[k]; prop[r] = z[at + r] + s * v; dp += z[at + r] ** 2 - prop[r] ** 2; }
        const l = like(prop, 0);
        if (l > -Infinity && Math.log(rng.uniform()) < beta * (l - ll[i]) + 0.5 * dp) { z.set(prop, at); ll[i] = l; a++; }
      }
      a /= n; moved += a; acc += a; accN++;
      if (sweep % 4 !== 3) scale = Math.min(3, Math.max(0.02, scale * Math.exp(a - 0.3)));
    }
    stages++;
  }
  return { logZ, n, p: toP(model, z, n, d, widen), stages, acceptance: accN ? acc / accN : 1 };
}

function toP(model, z, n, d, widen) {
  const p = new Float64Array(n * d), one = new Float64Array(d);
  for (let i = 0; i < n; i++) { model.toParams(z, one, widen, i * d); p.set(one, i * d); }
  return p;
}

function cholCov(z, n, d) {
  const m = new Float64Array(d), c = new Float64Array(d * d);
  for (let i = 0; i < n; i++) for (let k = 0; k < d; k++) m[k] += z[i * d + k] / n;
  for (let i = 0; i < n; i++) for (let a = 0; a < d; a++) for (let b = 0; b <= a; b++) c[a * d + b] += ((z[i * d + a] - m[a]) * (z[i * d + b] - m[b])) / n;
  for (let a = 0; a < d; a++) c[a * d + a] += 1e-8;
  for (let a = 0; a < d; a++) for (let b = 0; b <= a; b++) {
    let s = c[a * d + b];
    for (let k = 0; k < b; k++) s -= c[a * d + k] * c[b * d + k];
    c[a * d + b] = a === b ? Math.sqrt(Math.max(s, 1e-12)) : s / c[b * d + b];
  }
  return c;
}
