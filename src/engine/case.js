// A case is one investigation: a question, what can be varied and measured, the data, and the rivals.
// It is plain JSON so it can be read, diffed, shared and re-run.

import { compile } from './compile.js';

export const FORMAT = 'fingerpost/1';
const NAME = /^[A-Za-z_][A-Za-z_0-9]*$/;

export class CaseError extends Error { constructor(m) { super(m); this.name = 'CaseError'; } }
const need = (ok, msg) => { if (!ok) throw new CaseError(msg); };

export function normalise(raw) {
  need(raw && typeof raw === 'object' && !Array.isArray(raw), 'a case must be a JSON object');
  need(raw.format === undefined || raw.format === FORMAT, `this file says format "${raw.format}"; this version reads "${FORMAT}"`);
  need(Array.isArray(raw.inputs) && raw.inputs.length, 'a case needs at least one input: something you can vary');
  need(Array.isArray(raw.outputs) && raw.outputs.length, 'a case needs at least one output: something you can measure');
  const names = new Set();
  const named = (x, kind) => {
    need(x && NAME.test(x.name ?? ''), `every ${kind} needs a name made of letters, digits and underscores`);
    need(!names.has(x.name), `the name "${x.name}" is used twice`);
    names.add(x.name);
  };
  const inputs = raw.inputs.map((x) => {
    named(x, 'input');
    if (x.levels !== undefined) {
      need(Array.isArray(x.levels) && x.levels.length && x.levels.every((l) => Number.isFinite(l.value ?? l)), `the levels of "${x.name}" must be a list of numbers`);
      const levels = x.levels.map((l) => (typeof l === 'number' ? { value: l, label: String(l) } : { value: l.value, label: String(l.label ?? l.value) }));
      return { ...x, levels, min: Math.min(...levels.map((l) => l.value)), max: Math.max(...levels.map((l) => l.value)) };
    }
    need(Number.isFinite(x.min) && Number.isFinite(x.max) && x.max > x.min, `"${x.name}" needs a min smaller than its max`);
    need(x.scale !== 'log' || x.min > 0, `"${x.name}" uses a log scale, so its min must be above zero`);
    need(x.step === undefined || x.step > 0, `the step of "${x.name}" must be positive`);
    return { ...x };
  });
  need(inputs.filter((x) => x.role === 'time').length <= 1, 'only one input can have the time role');
  for (const x of inputs) need(x.role !== 'time' || x.min >= 0, `time input "${x.name}" cannot start before zero`);
  const outputs = raw.outputs.map((o) => { named(o, 'output'); need(o.cost === undefined || o.cost > 0, `the cost of "${o.name}" must be positive`); return { ...o, cost: o.cost ?? 1 }; });
  const data = (raw.data ?? []).map((r, i) => {
    need(r && r.x && r.y, `data row ${i + 1} needs x and y`);
    for (const x of inputs) need(Number.isFinite(r.x[x.name]), `data row ${i + 1} is missing a number for "${x.name}"`);
    const ys = Object.entries(r.y).filter(([, v]) => v !== null && v !== undefined);
    need(ys.length, `data row ${i + 1} has no measurement`);
    for (const [k, v] of ys) { need(outputs.some((o) => o.name === k), `data row ${i + 1} measures "${k}", which is not an output`); need(Number.isFinite(v), `data row ${i + 1} has a value for "${k}" that is not a number`); }
    return { ...r, y: Object.fromEntries(ys) };
  });
  const ids = new Set();
  const models = (raw.models ?? []).map((m, i) => {
    const id = String(m.id ?? `m${i + 1}`);
    need(!ids.has(id), `two explanations share the id "${id}"`);
    ids.add(id);
    need(typeof m.source === 'string', `explanation "${m.name ?? id}" has no model`);
    need(m.prior === undefined || m.prior > 0, `the starting weight of "${m.name ?? id}" must be positive`);
    return { ...m, id, name: String(m.name ?? id), claim: String(m.claim ?? ''), prior: m.prior ?? 1, author: m.author ?? { kind: 'person' }, addedAfter: Math.min(m.addedAfter ?? 0, data.length) };
  });
  return { ...raw, format: FORMAT, title: String(raw.title ?? 'Untitled'), question: String(raw.question ?? ''), inputs, outputs, data, models, seed: raw.seed ?? 1, ledger: raw.ledger ?? [] };
}

export const schemaOf = (c) => ({ inputs: c.inputs, outputs: c.outputs });
export const compileModel = (c, m) => compile(m.source, schemaOf(c));

/** Rows to a flat list of single measurements. */
export function toPoints(c, rows = c.data) {
  const out = [];
  rows.forEach((r, row) => c.outputs.forEach((o, k) => {
    if (Object.hasOwn(r.y, o.name)) out.push({ x: c.inputs.map((q) => r.x[q.name]), out: k, y: r.y[o.name], row });
  }));
  return out;
}

export function axisValues(input, n) {
  if (input.levels) return input.levels.map((l) => l.value);
  const { min, max, scale, step } = input;
  if (step) {
    const count = Math.floor((max - min) / step + 1e-9) + 1;
    if (count <= n * 2) return Array.from({ length: count }, (_, i) => +(min + i * step).toPrecision(12));
  }
  return Array.from({ length: n }, (_, i) => {
    const f = i / (n - 1);
    let v = scale === 'log' ? min * (max / min) ** f : min + (max - min) * f;
    if (step) v = Math.min(max, min + Math.round((v - min) / step) * step);
    return +v.toPrecision(6);
  }).filter((v, i, a) => i === 0 || v !== a[i - 1]);
}

/** Every measurement you could make next. Uses `c.designs` if given, otherwise a grid. */
export function candidates(c, limit = 400) {
  let xs;
  if (c.designs?.length) xs = c.designs.map((d) => c.inputs.map((q) => { need(Number.isFinite(d[q.name]), `a listed design is missing "${q.name}"`); return d[q.name]; }));
  else {
    const free = c.inputs.filter((x) => !x.levels).length;
    const fixed = c.inputs.filter((x) => x.levels).reduce((s, x) => s * x.levels.length, 1);
    const per = Math.max(3, Math.min(41, Math.floor((limit / fixed) ** (1 / Math.max(1, free)))));
    xs = c.inputs.reduce((acc, q) => acc.flatMap((a) => axisValues(q, per).map((v) => [...a, v])), [[]]);
    if (xs.length > limit * 4) { const k = xs.length / (limit * 4); xs = Array.from({ length: limit * 4 }, (_, i) => xs[Math.floor(i * k)]); }
  }
  return c.outputs.flatMap((o, k) => (o.available === false ? [] : xs.map((x) => ({ x, out: k, cost: o.cost }))));
}
