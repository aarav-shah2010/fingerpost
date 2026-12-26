import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng, lgamma, logpdf, normCdf, sample, FAMILY } from '../src/engine/random.js';
import { compile } from '../src/engine/compile.js';
import { fit } from '../src/engine/infer.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, wanted ${b} ± ${tol}`);

test('special functions match known values', () => {
  near(lgamma(0.5), Math.log(Math.sqrt(Math.PI)), 1e-10);
  near(lgamma(10.5), 13.940625219403763, 1e-9);
  near(lgamma(5000.5), 37587.46706, 1, 'large argument');
  near(normCdf(1.959963984540054), 0.975, 1e-12);
  near(normCdf(-5), 2.866515718791939e-7, 1e-15);
});

test('every measurement family is normalised and samples from its own density', () => {
  const rng = new Rng(3);
  for (const [name, a, b, lo, hi, step] of [['normal', 2, 1.5, -15, 20, 0.01], ['lognormal', 3, 0.4, 0.001, 40, 0.005], ['poisson', 42, 0, 0, 200, 1], ['poisson', 4, 0, 0, 80, 1], ['negbinomial', 12, 3, 0, 400, 1], ['binomial', 30, 0.3, 0, 30, 1]]) {
    let mass = 0, mean = 0, sq = 0;
    for (let y = lo; y <= hi; y += step) { const p = Math.exp(logpdf(FAMILY[name], y, a, b)) * step; mass += p; mean += p * y; sq += p * y * y; }
    near(mass, 1, 2e-3, name);
    const N = 40000; let m = 0, v = 0;
    for (let i = 0; i < N; i++) { const y = sample(FAMILY[name], a, b, rng); m += y / N; v += (y * y) / N; }
    const sd = Math.sqrt(sq - mean * mean);
    near(m, mean, (5 * sd) / Math.sqrt(N), `${name} mean`);
    near(Math.sqrt(v - m * m), sd, 0.03 * sd, `${name} sd`);
  }
});

const flat = { inputs: [{ name: 'x' }], outputs: [{ name: 'y' }] };
const timed = { inputs: [{ name: 't', role: 'time' }], outputs: [{ name: 'y' }] };

test('ODE solutions match closed forms', () => {
  const run = (src, p, times) => {
    const m = compile(src, timed), plan = m.plan(times.map((t) => ({ x: [t], out: 0 }))), a = new Float64Array(2 * times.length);
    assert.ok(m.evaluate(Float64Array.from(p), plan, a));
    return times.map((_, i) => a[2 * i]);
  };
  const T = [0, 0.3, 1, 2.5, 7, 20];
  run("param k ~ halfnormal(1)\nstate A(0) = 5\nA' = -k * A\nobserve y ~ normal(A, 1)", [0.7], T).forEach((v, i) => near(v, 5 * Math.exp(-0.7 * T[i]), 5e-5));
  // oscillator: long-run phase accuracy
  run("param w ~ halfnormal(1)\nstate q(0) = 1\nstate v(0) = 0\nq' = v\nv' = -w^2 * q\nobserve y ~ normal(q, 1)", [3], T).forEach((v, i) => near(v, Math.cos(3 * T[i]), 5e-4));
  // logistic growth
  run("param r ~ halfnormal(1)\nstate n(0) = 0.01\nn' = r * n * (1 - n)\nobserve y ~ normal(n, 1)", [2], T).forEach((v, i) => near(v, 1 / (1 + 99 * Math.exp(-2 * T[i])), 5e-5));
});

test('a system too stiff for the solver is reported as a failure, not a wrong answer', () => {
  const m = compile("param k ~ halfnormal(1)\nstate A(0) = 1\nA' = -k * (A - cos(t))\nobserve y ~ normal(A, 1)", timed);
  const a = new Float64Array(2);
  assert.equal(m.evaluate(Float64Array.of(1e7), m.plan([{ x: [10], out: 0 }]), a), false);
  assert.ok(Number.isNaN(a[0]));
});

/** Exact log evidence for y = Xw + noise with w ~ N(0, s²) and known noise. */
function exactEvidence(X, y, prior, noise) {
  const n = y.length, K = X.map((r, i) => X.map((q, j) => r.reduce((s, v, k) => s + v * q[k] * prior[k] ** 2, 0) + (i === j ? noise ** 2 : 0)));
  const L = K.map((r) => r.map(() => 0));
  let logDet = 0, quad = 0; const u = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) { let s = K[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j]; }
    let s = y[i]; for (let k = 0; k < i; k++) s -= L[i][k] * u[k];
    u[i] = s / L[i][i]; quad += u[i] ** 2; logDet += 2 * Math.log(L[i][i]);
  }
  return -0.5 * (quad + logDet + n * Math.log(2 * Math.PI));
}

test('evidence and posterior match the exact linear-Gaussian answer', () => {
  const rng = new Rng(11), xs = Array.from({ length: 12 }, (_, i) => i / 3), noise = 0.5;
  const ys = xs.map((x) => 1.2 - 0.8 * x + noise * rng.normal());
  const data = xs.map((x, i) => ({ x: [x], out: 0, y: ys[i] }));
  const line = compile(`param a ~ normal(0, 3)\nparam b ~ normal(0, 2)\nobserve y ~ normal(a + b * x, ${noise})`, flat);
  const flatline = compile(`param a ~ normal(0, 3)\nobserve y ~ normal(a, ${noise})`, flat);
  const quad = compile(`param a ~ normal(0, 3)\nparam b ~ normal(0, 2)\nparam c ~ normal(0, 1)\nobserve y ~ normal(a + b * x + c * x^2, ${noise})`, flat);
  for (const [m, X, pr] of [[line, xs.map((x) => [1, x]), [3, 2]], [flatline, xs.map(() => [1]), [3]], [quad, xs.map((x) => [1, x, x * x]), [3, 2, 1]]]) {
    const f = fit(m, data, { particles: 800, runs: 4, seed: 5 });
    near(f.logZ, exactEvidence(X, ys, pr, noise), 0.25, `log evidence (reported se ${f.se})`);
  }
  // posterior mean of the slope
  const f = fit(line, data, { particles: 2000, runs: 2, seed: 9 });
  let b = 0; for (let i = 0; i < f.n; i++) b += f.theta[i * 2 + 1] / f.n;
  near(b, -0.8, 0.35);
});

test('with no data the evidence is 1 and particles are the prior', () => {
  const m = compile('param a ~ lognormal(10, 0.5)\nobserve y ~ normal(a, 1)', flat);
  const f = fit(m, [], { particles: 4000, runs: 1 });
  assert.equal(f.logZ, 0);
  near([...f.theta].sort((a, b) => a - b)[2000], 10, 0.6, 'prior median');
});

test('the same seed gives the same answer; impossible data gives zero evidence', () => {
  const m = compile('param a ~ uniform(0, 1)\nobserve y ~ binomial(10, a)', flat);
  const go = () => fit(m, [{ x: [0], out: 0, y: 3 }], { seed: 4 }).logZ;
  assert.equal(go(), go());
  near(go(), Math.log(1 / 11), 0.05, 'uniform-binomial evidence is exactly 1/(n+1)');
  assert.equal(fit(m, [{ x: [0], out: 0, y: 11 }]).logZ, -Infinity);
});
