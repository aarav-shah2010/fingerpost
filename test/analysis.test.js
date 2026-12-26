import test from 'node:test';
import assert from 'node:assert/strict';
import { investigate, report, candidates, normalise, Rng } from '../src/engine/index.js';
import { append, verify } from '../src/engine/ledger.js';
import { logpdf } from '../src/engine/random.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, wanted ${b} ± ${tol}`);
const base = (models, data = [], extra = {}) => ({ title: 't', inputs: [{ name: 'x', min: 0, max: 10 }], outputs: [{ name: 'y' }], models: models.map((source, i) => ({ id: `m${i}`, source })), data, ...extra });
const row = (x, y) => ({ x: { x }, y: { y } });
// two fixed, fully known rivals: exact answers are available by integration
const ZERO = 'param e ~ uniform(0.9999, 1.0001)\nobserve y ~ normal(0, e)', SLOPE = 'param e ~ uniform(0.9999, 1.0001)\nobserve y ~ normal(0.3 * x, e)';

function exactBits(delta) { // information about a fair coin choosing N(0,1) or N(delta,1)
  let s = 0; const h = 0.005;
  for (let y = -9; y < 9 + delta; y += h) { const a = Math.exp(logpdf(0, y, 0, 1)), b = Math.exp(logpdf(0, y, delta, 1)), m = (a + b) / 2; s += h * 0.5 * (a * Math.log2(a / m || 1) + b * Math.log2(b / m || 1)); }
  return s;
}

test('expected information matches numerical integration', () => {
  const { case: c, analysis: A } = investigate(base([ZERO, SLOPE]));
  const at = (x) => A.rank([{ x: [x], out: 0, cost: 1 }], { sims: 120, eval: 100 }).results[0];
  for (const x of [0, 2, 5, 10]) near(at(x).bits, exactBits(0.3 * x), 0.07, `x=${x}`);
  const best = A.rank(candidates(c)).results.reduce((a, b) => (b.bits > a.bits ? b : a));
  assert.ok(best.x[0] > 8, `looks where the rivals disagree most, chose ${best.x[0]}`);
});

test('beliefs follow Bayes’ rule, and what-if agrees with actually adding the point', () => {
  const { analysis: A } = investigate(base([ZERO, SLOPE]));
  const lr = (y) => 1 / (1 + Math.exp(logpdf(0, y, 0, 1) - logpdf(0, y, 3, 1)));
  near(A.whatIf({ x: [10], out: 0 }, 2.5)[1], lr(2.5), 1e-3);
  const { analysis: B } = investigate(base([ZERO, SLOPE], [row(10, 2.5)]));
  near(B.beliefs[1], lr(2.5), 1e-3);
  // and for rivals with real uncertainty in them
  const wide = ['param a ~ normal(0, 1)\nparam s ~ halfnormal(1)\nobserve y ~ normal(a, s)', 'param b ~ normal(0, 1)\nparam s ~ halfnormal(1)\nobserve y ~ normal(b * x, s)'];
  const d = [row(1, 0.4), row(2, 1.1), row(3, 1.2)], o = { particles: 1500, runs: 3 };
  near(investigate(base(wide, d), o).analysis.whatIf({ x: [6], out: 0 }, 2.6, 1500)[1], investigate(base(wide, [...d, row(6, 2.6)]), o).analysis.beliefs[1], 0.05);
});

test('rivals that predict the same thing are reported as inseparable', () => {
  const r = report(base(['param a ~ normal(1, 1)\nparam s ~ halfnormal(1)\nobserve y ~ normal(a, s)', 'param k ~ normal(1, 1)\nparam s ~ halfnormal(1)\nobserve y ~ normal(k * 1, s)'], [1, 2, 3, 4, 5].map((x) => row(x, 1 + 0.1 * x))));
  near(r.explanations[0].belief, 0.5, 0.1);
  assert.ok(r.pairs[0].bits < 0.03, `bits ${r.pairs[0].bits}`);
  assert.equal(r.verdict.kind, 'stuck');
});

test('extra parameters are penalised unless they earn their keep', () => {
  const rng = new Rng(2), line = 'param a ~ normal(0, 5)\nparam s ~ halfnormal(1)\nobserve y ~ normal(a, s)', fancy = 'param a ~ normal(0, 5)\nparam b ~ normal(0, 5)\nparam c ~ normal(0, 5)\nparam s ~ halfnormal(1)\nobserve y ~ normal(a + b * x + c * sin(x), s)';
  const flat = Array.from({ length: 10 }, (_, i) => row(i, 2 + 0.5 * rng.normal()));
  assert.ok(investigate(base([line, fancy], flat)).analysis.beliefs[0] > 0.9);
});

test('says so when every explanation is wrong', () => {
  const rng = new Rng(8), wave = Array.from({ length: 24 }, (_, i) => row(i / 2.4, 3 * Math.sin(i / 2.4) + 0.3 * rng.normal()));
  const r = report(base(['param a ~ normal(0, 5)\nparam s ~ halfnormal(3)\nobserve y ~ normal(a, s)', 'param a ~ normal(0, 5)\nparam b ~ normal(0, 2)\nparam s ~ halfnormal(3)\nobserve y ~ normal(a + b * x, s)'], wave), { next: false });
  assert.equal(r.verdict.kind, 'none');
  assert.match(r.verdict.text, /None of these/);
});

test('does not cry wolf when an explanation is right', () => {
  let alarms = 0;
  for (let s = 0; s < 20; s++) {
    const rng = new Rng(100 + s), d = Array.from({ length: 12 }, (_, i) => row(i, 1 + 0.5 * i + 0.7 * rng.normal()));
    if (report(base(['param a ~ normal(0, 5)\nparam b ~ normal(0, 2)\nparam s ~ halfnormal(2)\nobserve y ~ normal(a + b * x, s)'], d), { next: false, particles: 200, runs: 1 }).verdict.kind === 'none') alarms++;
  }
  assert.ok(alarms <= 2, `${alarms} false alarms in 20`);
});

test('impossible results are surprising, ordinary ones are not', () => {
  const { analysis: A } = investigate(base([ZERO, SLOPE]));
  assert.ok(A.surprise({ x: [10], out: 0 }, 12) < 0.01);
  assert.ok(A.surprise({ x: [10], out: 0 }, 0.1) > 0.3);
});

test('outcome bands name the right winner on each side', () => {
  const { analysis: A } = investigate(base([ZERO, SLOPE])), b = A.bands({ x: [10], out: 0 }, -4, 8);
  assert.deepEqual(b.map((q) => q.model), [0, 1]);
  near(b[0].hi, 1.5, 0.15);
});

test('cost steers the recommendation; unavailable measurements are never suggested', () => {
  const two = { inputs: [{ name: 'x', min: 0, max: 10 }], outputs: [{ name: 'y', cost: 50 }, { name: 'z' }], models: [{ id: 'a', source: 'param e ~ halfnormal(1)\nobserve y ~ normal(0, 1)\nobserve z ~ normal(0, 1 + 0 * e)' }, { id: 'b', source: 'param e ~ halfnormal(1)\nobserve y ~ normal(9, 1)\nobserve z ~ normal(2, 1 + 0 * e)' }] };
  assert.equal(report(two).next.measure, 'z');
  two.outputs[0].cost = 1; assert.equal(report(two).next.measure, 'y');
  two.outputs[0].available = false; assert.equal(report(two).next.measure, 'z');
});

test('malformed cases are refused with a plain reason', () => {
  assert.throws(() => normalise([]), /JSON object/);
  assert.throws(() => normalise(base([], [row('3', 1)])), /missing a number/);
  assert.throws(() => normalise(base([], [{ x: { x: 1 }, y: { q: 1 } }])), /not an output/);
  assert.throws(() => normalise({ inputs: [{ name: 'x', min: 1, max: 1 }], outputs: [{ name: 'y' }] }), /min smaller/);
  assert.throws(() => normalise({ format: 'fingerpost/9', inputs: [], outputs: [] }), /this version reads/);
});

test('the ledger detects edits', async () => {
  let l = await append([], { kind: 'sealed', p: 1 }); l = await append(l, { kind: 'result', y: 2 });
  assert.deepEqual(await verify(l), { ok: true });
  assert.deepEqual(await verify(JSON.parse(JSON.stringify(l))), { ok: true });
  l[0].p = 9; assert.deepEqual(await verify(l), { ok: false, brokenAt: 0 });
});

test('worker threads give exactly the same answer as one thread', async () => {
  const { reportParallel } = await import('../src/parallel.js');
  const c = base(['param a ~ normal(0, 5)\nparam s ~ halfnormal(2)\nobserve y ~ normal(a, s)', 'param b ~ normal(0, 2)\nparam s ~ halfnormal(2)\nobserve y ~ normal(b * x, s)'], [row(1, 1), row(2, 2.2), row(5, 4.4)]);
  assert.deepEqual(await reportParallel(c), report(c));
});
