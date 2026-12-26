// Everything the interface shows is computed here from fitted explanations: how believable each one is,
// what every possible measurement would do to those beliefs, and whether any of them fits at all.
//
// All probabilities are conditional on "one of these explanations is right". `critique` exists because
// that condition can be false.

import { Rng, logpdf, logSumExp, sample, meanOf, sdOf, quantile } from './random.js';

const LN2 = Math.LN2;

export class Analysis {
  /** entries: [{ id, model (compiled), fit, prior }] */
  constructor(entries, { seed = 1 } = {}) {
    this.entries = entries;
    this.seed = seed;
    const total = entries.reduce((s, e) => s + e.prior, 0);
    this.logPrior = entries.map((e) => Math.log(e.prior / total));
    const lp = entries.map((e, i) => this.logPrior[i] + e.fit.logZ);
    const norm = logSumExp(lp);
    this.dead = norm === -Infinity;
    this.logPost = this.dead ? this.logPrior.slice() : lp.map((v) => v - norm);
    this.beliefs = this.logPost.map(Math.exp);
  }

  /** Predictions at `points` for the first J particles after `skip`: Float64Array [j][point][2]. */
  predict(m, points, J, skip = 0) {
    const { model, fit } = this.entries[m], d = fit.dim, plan = model.plan(points), n = points.length;
    const out = new Float64Array(J * n * 2), args = new Float64Array(n * 2);
    for (let j = 0; j < J; j++) {
      const i = (skip + j) % fit.n;
      model.evaluate(fit.theta.subarray(i * d, i * d + d), plan, args);
      out.set(args, j * n * 2);
    }
    return out;
  }

  /**
   * Expected value of each possible measurement.
   *   bits  expected information about which explanation is right
   *   pick  chance that your best guess afterwards is right
   * Outcomes are simulated from one half of the particles and scored with the other half, so a particle
   * never grades its own prediction.
   */
  rank(designs, { sims = 48, eval: E = 240, floor = 1e-3 } = {}) {
    const live = this.beliefs.map((b, i) => i).filter((i) => this.beliefs[i] > floor);
    const rng = new Rng(this.seed + 101), D = designs.length;
    const P = live.map((m) => this.beliefs[m]), tot = P.reduce((a, b) => a + b, 0), w = P.map((p) => p / tot);
    const nMax = Math.min(...live.map((m) => this.entries[m].fit.n));
    const J = Math.min(E, Math.floor(nMax * 0.7)), S = Math.min(sims, nMax - J);
    const evalArgs = live.map((m) => this.predict(m, designs, J)), simArgs = live.map((m) => this.predict(m, designs, S, J));
    const fam = live.map((m) => this.entries[m].model.families);
    const pairs = [];
    for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) pairs.push({ a, b, best: 0, at: -1 });
    const now = Math.max(...w);
    const lp = new Float64Array(live.length);
    const results = designs.map((d, k) => {
      let bits = 0, pick = 0, ok = true;
      const pairBits = new Float64Array(pairs.length);
      for (let g = 0; g < live.length; g++) {
        for (let s = 0; s < S; s++) {
          const at = (s * D + k) * 2, y = sample(fam[g][d.out], simArgs[g][at], simArgs[g][at + 1], rng);
          if (!Number.isFinite(y)) { ok = false; continue; }
          for (let m = 0; m < live.length; m++) lp[m] = mixture(fam[m][d.out], y, evalArgs[m], k, D, J);
          let mix = 0, top = 0;
          const ref = Math.max(...lp);
          if (ref === -Infinity) continue;
          for (let m = 0; m < live.length; m++) { const v = w[m] * Math.exp(lp[m] - ref); mix += v; if (v > top) top = v; }
          bits += (w[g] / S) * ((lp[g] - ref - Math.log(mix)) / LN2 || 0);
          pick += (w[g] / S) * (top / mix);
          pairs.forEach((q, i) => {
            if (q.a !== g && q.b !== g) return;
            const other = q.a === g ? q.b : q.a;
            pairBits[i] += (0.5 / S) * (1 - Math.log2(1 + Math.exp(Math.min(700, lp[other] - lp[g]))));
          });
        }
      }
      pairs.forEach((q, i) => { if (pairBits[i] > q.best) { q.best = pairBits[i]; q.at = k; } });
      return { ...d, bits: ok ? Math.max(0, bits) : 0, pick: ok ? Math.max(pick, now) : now, now };
    });
    return {
      results, now,
      pairs: pairs.map((q) => ({ a: live[q.a], b: live[q.b], bits: Math.min(1, q.best), design: q.at >= 0 ? designs[q.at] : null })),
    };
  }

  /** How many repeats of one measurement it would take to tell two explanations apart. */
  separability(a, b, design, counts = [1, 2, 4, 8, 16, 32]) {
    const rng = new Rng(this.seed + 202), S = 120, out = [];
    const J = Math.floor(Math.min(this.entries[a].fit.n, this.entries[b].fit.n) * 0.7);
    const pair = [a, b], ev = pair.map((m) => this.predict(m, [design], J)), fam = pair.map((m) => this.entries[m].model.families[design.out]);
    const right = new Float64Array(counts.length), max = counts.at(-1);
    for (let g = 0; g < 2; g++) {
      const sim = this.predict(pair[g], [design], Math.min(S, this.entries[pair[g]].fit.n - J), J), nS = sim.length / 2;
      for (let s = 0; s < nS; s++) {
        const acc = ev.map((e) => new Float64Array(e.length / 2));
        for (let r = 1, c = 0; r <= max; r++) {
          const y = sample(fam[g], sim[2 * s], sim[2 * s + 1], rng);
          for (let m = 0; m < 2; m++) for (let j = 0; j < acc[m].length; j++) acc[m][j] += logpdf(fam[m], y, ev[m][2 * j], ev[m][2 * j + 1]);
          if (r === counts[c]) { const l = acc.map((q) => logSumExp(q)); right[c] += (0.5 / nS) * Math.max(...l.map((v) => 1 / (1 + Math.exp(Math.min(700, l[0] + l[1] - 2 * v))))); c++; }
        }
      }
    }
    counts.forEach((n, i) => out.push({ n, right: right[i] }));
    return out;
  }

  /** Beliefs if this measurement came back as y. Instant: it reweights particles that already exist. */
  whatIf(point, y, J = 300) {
    const like = this.entries.map((e, m) => (this.beliefs[m] < 1e-12 ? -Infinity : mixture(e.model.families[point.out], y, this.predict(m, [point], Math.min(J, e.fit.n)), 0, 1, Math.min(J, e.fit.n))));
    const lp = like.map((l, i) => l + this.logPost[i]), z = logSumExp(lp);
    return z === -Infinity ? null : lp.map((v) => Math.exp(v - z));
  }

  /** For each (x, y) cell: beliefs after seeing it, and how likely it is to be seen at all. */
  territory(points, ys, J = 160) {
    const M = this.entries.length, X = points.length, Y = ys.length;
    const belief = new Float32Array(X * Y * M), density = new Float32Array(X * Y);
    const live = this.entries.map((_, m) => m).filter((m) => this.beliefs[m] > 1e-4);
    const args = live.map((m) => this.predict(m, points, Math.min(J, this.entries[m].fit.n)));
    const lp = new Float64Array(live.length);
    for (let i = 0; i < X; i++) {
      const out = points[i].out;
      let top = -Infinity; const logs = new Float64Array(Y);
      for (let q = 0; q < Y; q++) {
        live.forEach((m, k) => { lp[k] = this.logPost[m] + mixture(this.entries[m].model.families[out], ys[q], args[k], i, X, args[k].length / (2 * X)); });
        const z = logSumExp(lp); logs[q] = z; if (z > top) top = z;
        if (z > -Infinity) live.forEach((m, k) => { belief[(i * Y + q) * M + m] = Math.exp(lp[k] - z); });
      }
      for (let q = 0; q < Y; q++) density[i * Y + q] = top === -Infinity ? 0 : Math.exp(logs[q] - top);
    }
    return { belief, density };
  }

  /** Split one measurement's outcomes into bands: "if it lands here, it is probably this one". */
  bands(point, lo, hi, n = 160) {
    const ys = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
    const { belief, density } = this.territory([point], ys, 300), M = this.entries.length, out = [];
    for (let q = 0; q < n; q++) {
      if (density[q] < 0.004) continue;
      let w = 0; for (let m = 1; m < M; m++) if (belief[q * M + m] > belief[q * M + w]) w = m;
      const last = out.at(-1), b = belief[q * M + w];
      if (last && last.model === w && last.end === q - 1) { last.end = q; last.hi = ys[q]; last.sum += b * density[q]; last.mass += density[q]; }
      else out.push({ model: w, lo: ys[q], hi: ys[q], end: q, sum: b * density[q], mass: density[q] });
    }
    const mass = out.reduce((s, b) => s + b.mass, 0);
    return out.map((b) => ({ model: b.model, lo: b.lo, hi: b.hi, belief: b.sum / b.mass, chance: b.mass / mass })).filter((b) => b.chance > 0.01);
  }

  /** Range of predicted averages (not including measurement noise) and of full measurements. */
  fan(m, points, J = 200) {
    const { model, fit } = this.entries[m], n = points.length, N = Math.min(J, fit.n), a = this.predict(m, points, N), rng = new Rng(this.seed + 303 + m);
    return points.map((pt, i) => {
      const mu = [], obs = [], f = model.families[pt.out];
      for (let j = 0; j < N; j++) { const p = a[(j * n + i) * 2], q = a[(j * n + i) * 2 + 1]; if (Number.isFinite(p)) { mu.push(meanOf(f, p, q)); obs.push(sample(f, p, q, rng)); } }
      mu.sort((x, y) => x - y); obs.sort((x, y) => x - y);
      return { lo: quantile(mu, 0.05), mid: quantile(mu, 0.5), hi: quantile(mu, 0.95), olo: quantile(obs, 0.05), ohi: quantile(obs, 0.95) };
    });
  }

  /**
   * Does this explanation fit at all? Replays the experiment from the fitted explanation and asks how often
   * the replay looks as odd as reality, in three ways: overall misfit, the single worst point, and
   * neighbouring points erring in the same direction (which a flexible noise term cannot hide).
   */
  critique(m, data, J = 400) {
    if (data.length < 5) return { p: 1, enough: false, worst: null };
    const { model, fit } = this.entries[m], N = Math.min(J, fit.n), n = data.length, a = this.predict(m, data, N), rng = new Rng(this.seed + 404 + m);
    const order = data.map((_, i) => i).sort((i, j) => {
      const p = data[i], q = data[j];
      if (p.out !== q.out) return p.out - q.out;
      const t = model.timeIndex, keys = p.x.map((_, k) => k).filter((k) => k !== t).reverse();
      // Group by every input except the one that varies most; run along that one.
      const main = t >= 0 ? t : this.mainAxis(data);
      for (const k of [...keys.filter((k) => k !== main), main]) if (p.x[k] !== q.x[k]) return p.x[k] - q.x[k];
      return 0;
    });
    const stats = (get, j) => {
      let sum = 0, max = 0, lag = 0, prev = null;
      for (const i of order) {
        const f = model.families[data[i].out], p = a[(j * n + i) * 2], q = a[(j * n + i) * 2 + 1];
        const r = (get(i, f, p, q) - meanOf(f, p, q)) / Math.max(sdOf(f, p, q), 1e-12);
        sum += r * r; max = Math.max(max, Math.abs(r));
        if (prev && prev.out === data[i].out) lag += prev.r * r;
        prev = { r, out: data[i].out };
      }
      return [sum, max, sum > 0 ? lag / sum : 0];
    };
    const worse = [0, 0, 0]; let used = 0;
    const avg = new Float64Array(n);
    for (let j = 0; j < N; j++) {
      if (!Number.isFinite(a[j * n * 2])) continue;
      used++;
      const real = stats((i) => data[i].y, j), fake = stats((i, f, p, q) => sample(f, p, q, rng), j);
      for (let k = 0; k < 3; k++) if (fake[k] >= real[k]) worse[k]++;
      for (let i = 0; i < n; i++) { const f = model.families[data[i].out], p = a[(j * n + i) * 2], q = a[(j * n + i) * 2 + 1]; avg[i] += (data[i].y - meanOf(f, p, q)) / Math.max(sdOf(f, p, q), 1e-12); }
    }
    if (!used) return { p: 0, enough: true, worst: null };
    const ps = worse.map((c) => (c + 1) / (used + 1)), i = [...avg.keys()].reduce((b, k) => (Math.abs(avg[k]) > Math.abs(avg[b]) ? k : b), 0);
    return { p: Math.min(1, 3 * Math.min(...ps)), enough: true, misfit: ps[0], outlier: ps[1], pattern: ps[2], worst: { point: data[i], z: avg[i] / used } };
  }
  mainAxis(data) {
    const d = data[0].x.length, distinct = Array.from({ length: d }, (_, k) => new Set(data.map((q) => q.x[k])).size);
    return distinct.indexOf(Math.max(...distinct));
  }

  /** How surprising was a result, given everything believed beforehand? Small means "none of us saw that coming". */
  surprise(point, y, N = 400) {
    const rng = new Rng(this.seed + 505), J = 200;
    const live = this.entries.map((_, m) => m).filter((m) => this.beliefs[m] > 1e-3);
    const args = live.map((m) => this.predict(m, [point], Math.min(J, this.entries[m].fit.n)));
    const dens = (v) => logSumExp(live.map((m, k) => this.logPost[m] + mixture(this.entries[m].model.families[point.out], v, args[k], 0, 1, args[k].length / 2)));
    const seen = dens(y); let as = 0, n = 0;
    for (let i = 0; i < N; i++) {
      let u = rng.uniform(), k = 0;
      while (k < live.length - 1 && u > this.beliefs[live[k]]) { u -= this.beliefs[live[k]]; k++; }
      const j = rng.int(args[k].length / 2), v = sample(this.entries[live[k]].model.families[point.out], args[k][2 * j], args[k][2 * j + 1], rng);
      if (Number.isFinite(v)) { n++; if (dens(v) <= seen) as++; }
    }
    return (as + 1) / (n + 1);
  }
}

/** log of the average density of y over particles, for point k of n. */
function mixture(f, y, args, k, n, J) {
  const buf = scratch.length >= J ? scratch : (scratch = new Float64Array(J * 2));
  let max = -Infinity;
  for (let j = 0; j < J; j++) { const i = (j * n + k) * 2, l = logpdf(f, y, args[i], args[i + 1]); buf[j] = l; if (l > max) max = l; }
  if (max === -Infinity) return max;
  let s = 0;
  for (let j = 0; j < J; j++) s += Math.exp(buf[j] - max);
  return max + Math.log(s / J);
}
let scratch = new Float64Array(1024);
