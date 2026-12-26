// The public engine API. Pure and synchronous: the same code runs in Node and in a browser worker.

import { normalise, compileModel, toPoints, candidates, schemaOf } from './case.js';
import { fit, fitRun, pool, DEFAULTS } from './infer.js';
import { compile } from './compile.js';
import { Analysis } from './analysis.js';

export { normalise, compileModel, toPoints, candidates, axisValues, schemaOf, CaseError, FORMAT } from './case.js';
export { ModelError, parse, check } from './lang.js';
export { compile } from './compile.js';
export { fit, fitRun, pool, DEFAULTS } from './infer.js';
export { Analysis } from './analysis.js';
export { Rng } from './random.js';

export const MISFIT = 0.02; // below this an explanation is reported as not fitting
export const SETTLED = 0.95;

/**
 * The independent units of work behind an investigation, for spreading over workers.
 * `runJob` executes one anywhere; `collect` turns the finished jobs into `opts.fits`.
 */
export function jobs(raw, opts = {}) {
  const c = normalise(raw), o = { ...DEFAULTS, seed: c.seed, ...opts };
  return c.models.flatMap((m) => Array.from({ length: o.runs }, (_, run) => ({ id: m.id, run, source: m.source, inputs: c.inputs, outputs: c.outputs, points: toPoints(c, opts.rows ? c.data.slice(0, opts.rows) : c.data), opts: { particles: o.particles, seed: o.seed, widen: o.widen } })));
}
const cache = new Map();
export function runJob(j) {
  const key = JSON.stringify([j.source, j.inputs, j.outputs]);
  if (!cache.has(key)) { if (cache.size > 50) cache.clear(); cache.set(key, compile(j.source, { inputs: j.inputs, outputs: j.outputs })); }
  return { id: j.id, ...fitRun(cache.get(key), j.points, j.run, j.opts) };
}
export function collect(done, opts = {}) {
  const by = {};
  for (const d of done) (by[d.id] ??= []).push(d);
  return Object.fromEntries(Object.entries(by).map(([id, runs]) => [id, pool(runs, opts)]));
}

export function investigate(raw, opts = {}) {
  const c = normalise(raw), points = toPoints(c, opts.rows ? c.data.slice(0, opts.rows) : c.data), seed = opts.seed ?? c.seed;
  const entries = c.models.map((m) => {
    const model = compileModel(c, m);
    return { id: m.id, model, prior: m.prior, fit: opts.fits?.[m.id] ?? fit(model, points, { ...opts, seed }) };
  });
  return { case: c, points, analysis: new Analysis(entries, { seed }) };
}

/** The whole answer as plain data: verdict, beliefs, next measurement, and every caveat. */
export function report(raw, opts = {}) {
  const { case: c, points, analysis: A } = investigate(raw, opts);
  const critique = A.entries.map((_, m) => A.critique(m, points));
  const out = {
    title: c.title, question: c.question, measurements: points.length,
    explanations: c.models.map((m, i) => ({
      id: m.id, name: m.name, belief: A.beliefs[i], logEvidence: A.entries[i].fit.logZ, logEvidenceError: A.entries[i].fit.se,
      fits: critique[i].enough ? critique[i].p >= MISFIT : null, fitP: critique[i].p,
      parameters: summary(A.entries[i]), solverFailures: A.entries[i].fit.failureRate, warnings: A.entries[i].model.warnings,
      author: m.author, writtenAfter: m.addedAfter,
    })),
  };
  if (c.models.length > 1 && opts.next !== false) {
    const ranked = A.rank(candidates(c)), best = bestOf(ranked.results);
    out.next = best && best.bits > 0.005 ? describe(c, best) : null;
    out.pairs = ranked.pairs.filter((p) => A.beliefs[p.a] > 0.02 && A.beliefs[p.b] > 0.02).map((p) => {
      const s = p.design ? A.separability(p.a, p.b, p.design) : [];
      return { a: c.models[p.a].id, b: c.models[p.b].id, bits: p.bits, at: p.design && describe(c, p.design), repeats: s.find((q) => q.right >= SETTLED)?.n ?? null, after32: s.at(-1)?.right ?? 0.5 };
    });
  }
  out.verdict = verdict(c, A, critique, out);
  return out;
}

export const bestOf = (results) => results.reduce((b, r) => (!b || r.bits / r.cost > b.bits / b.cost ? r : b), null);
export const describe = (c, d) => ({
  measure: c.outputs[d.out].name, at: Object.fromEntries(c.inputs.map((x, i) => [x.name, d.x[i]])),
  bits: d.bits, chanceRightNow: d.now, chanceRightAfter: d.pick,
});

export function verdict(c, A, critique, extra = {}) {
  if (!c.models.length) return { kind: 'empty', text: 'No explanations yet.' };
  if (A.dead) return { kind: 'none', text: 'Every explanation says this data is impossible. Something is missing from all of them.' };
  const order = A.beliefs.map((b, i) => i).sort((a, b) => A.beliefs[b] - A.beliefs[a]), top = order[0], name = (i) => c.models[i].name, pc = (v) => (v > 0.995 ? 'over 99%' : `${Math.round(100 * v)}%`);
  const serious = order.filter((i) => A.beliefs[i] > 0.05);
  if (critique.every((q) => q.enough) && serious.every((i) => critique[i].p < MISFIT)) {
    return { kind: 'none', top: c.models[top].id, text: `None of these explanations fits the data. ${name(top)} is the best of them, but data generated from it rarely looks like yours. Consider an explanation that is not on the list.` };
  }
  if (!A.entries.some((e) => e.fit.stages)) return { kind: 'open', text: 'No measurements yet, so only your starting weights count.' };
  if (A.beliefs[top] >= SETTLED && c.models.length > 1) {
    const misfit = critique[top].enough && critique[top].p < MISFIT;
    return { kind: misfit ? 'none' : 'settled', top: c.models[top].id, text: misfit ? `${name(top)} beats the others, but it does not fit the data. Treat it as the least wrong.` : `The evidence favours ${name(top)} (${pc(A.beliefs[top])}) among the explanations listed.` };
  }
  const stuck = extra.pairs?.length && extra.pairs.every((p) => p.repeats === null && p.after32 < 0.8);
  if (stuck) return { kind: 'stuck', top: c.models[top].id, text: `Still open, and the measurements allowed here will not settle it. ${serious.map(name).join(' and ')} predict nearly the same thing everywhere you can look.` };
  return { kind: 'open', top: c.models[top].id, text: `Still open: ${serious.slice(0, 3).map((i) => `${name(i)} ${pc(A.beliefs[i])}`).join(', ')}.` };
}

export function summary({ model, fit: f }) {
  return model.priors.map((p, k) => {
    const v = Array.from({ length: f.n }, (_, i) => f.theta[i * f.dim + k]).sort((a, b) => a - b), q = (x) => v[Math.round(x * (f.n - 1))];
    return { name: p.name, unit: p.unit, low: q(0.05), mid: q(0.5), high: q(0.95) };
  });
}
