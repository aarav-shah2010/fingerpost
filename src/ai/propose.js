// The only place a language model is involved. It proposes explanations as model source; it never supplies
// a number the user sees. Every proposal must compile, pass unit checks and make finite predictions before
// it is allowed onto the table. Failures are sent back with the exact reason, a limited number of times.

import { normalise, compile, schemaOf, candidates, Rng, toPoints } from '../engine/index.js';

export const LANGUAGE = `A model is a few lines of plain text. One statement per line. # starts a comment.

  param NAME ~ PRIOR : UNIT      an unknown number, with a prior in plain numbers
                                 lognormal(median, spread)   positive; spread 0.5 is "within a factor of 2 or so"
                                 normal(mean, sd)   uniform(low, high)   loguniform(low, high)   halfnormal(sd)
  let NAME = EXPRESSION          a named intermediate value; "let N = 763 : boys" makes a constant with a unit
  state NAME(0) = EXPRESSION     a quantity that evolves (only when the case has a time input)
  NAME' = EXPRESSION             its rate of change
  observe OUTPUT ~ FAMILY        what this explanation predicts for a measured output
                                 normal(mean, sd)   lognormal(median, spread)   poisson(mean)
                                 negbinomial(mean, size)   binomial(n, p)

Expressions: + - * / ^ ( ) comparisons, and, or, if(condition, a, b), exp log log2 log10 sqrt abs sin cos tanh floor ceil min max, pi.
Rules:
- Define names before using them. Every param must be used. Every output needs one observe line.
- Every let, state and observe line may use the inputs by name. A param prior may only use numbers.
- Units are checked. Adding 1 to a concentration is an error; divide by a constant with that unit first.
- Give the noise its own param, for example: param noise ~ halfnormal(5) : UNIT_OF_OUTPUT`;

export function describeCase(c, { showData = false } = {}) {
  const span = (x) => (x.levels ? `one of ${x.levels.map((l) => (l.label === String(l.value) ? l.value : `${l.value} (${l.label})`)).join(', ')}` : `${x.min} to ${x.max}`);
  const lines = [`Question: ${c.question || c.title}`];
  if (c.background) lines.push(`Background: ${c.background}`);
  lines.push('', 'Inputs that can be varied:');
  for (const x of c.inputs) lines.push(`- ${x.name}${x.label ? ` (${x.label})` : ''}, unit ${x.unit || 'none'}, ${span(x)}${x.role === 'time' ? '. This is time, so models may use states.' : ''}`);
  lines.push('', 'Outputs that can be measured:');
  for (const o of c.outputs) lines.push(`- ${o.name}${o.label ? ` (${o.label})` : ''}, unit ${o.unit || 'none'}${o.typical ? `, typically ${o.typical[0]} to ${o.typical[1]}` : ''}`);
  if (showData && c.data.length) {
    lines.push('', 'Measurements so far:', [...c.inputs, ...c.outputs].map((v) => v.name).join(','));
    for (const r of c.data) lines.push([...c.inputs.map((x) => r.x[x.name]), ...c.outputs.map((o) => r.y[o.name] ?? '')].join(','));
  }
  return lines.join('\n');
}

function example(c) { // shows the notation on this case's own names, without suggesting a mechanism
  const o = c.outputs[0], u = o.unit ? ` : ${o.unit}` : '', mid = o.typical ? Math.sqrt(Math.max(o.typical[0], o.typical[1] / 100) * o.typical[1]) : 10;
  return `=== NAME: Nothing matters
CLAIM: The output stays the same whatever we change.
MODEL:
param level ~ lognormal(${+mid.toPrecision(2)}, 1)${u}
param noise ~ halfnormal(${+(mid / 5).toPrecision(2)})${u}
${c.outputs.map((q, i) => `observe ${q.name} ~ ${i ? 'normal(1, 1)' : 'normal(level, noise)'}`).join('\n')}
=== END`;
}

export function buildPrompt(raw, { count = 4, showData = false, failing = null } = {}) {
  const c = normalise(raw);
  const known = c.models.length ? `\nAlready on the table (propose something different in kind):\n${c.models.map((m) => `- ${m.name}: ${m.claim}`).join('\n')}\n` : '';
  const system = 'You help an investigator by writing rival explanations as small runnable models. You do not judge which is right; a separate program tests them against measurements.';
  const user = `${describeCase(c, { showData })}
${known}${failing ? `\nNone of the current explanations fits. What goes wrong: ${failing}\n` : ''}
Write ${count} genuinely different explanations. Differ in mechanism, not just in numbers. Include the dull explanation if there is one. Prefer the simplest model that expresses each idea. For each, choose priors a knowledgeable person would accept before seeing results.

The notation:
${LANGUAGE}

Answer in exactly this format, repeated for each explanation, with nothing else:

${example(c)}`;
  return { system, user };
}

export function parseReply(text) {
  const clean = String(text).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```.*$/gm, '');
  return clean.split(/^\s*={3,}\s*NAME\s*:/im).slice(1).map((block) => {
    const [head, ...rest] = block.split(/^\s*MODEL\s*:?\s*$/im);
    const name = head.split('\n')[0].replace(/[=*\s]+$/, '').trim(), claim = (/CLAIM\s*:\s*([\s\S]*)/i.exec(head)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    return { name: name.slice(0, 60), claim: claim.slice(0, 400), source: rest.join('\n').split(/^\s*={3,}/m)[0].trim() };
  }).filter((m) => m.name && m.source);
}

/** Returns null if the model is usable, otherwise a reason that can be sent back to whoever wrote it. */
export function vet(raw, source) {
  const c = raw.format ? raw : normalise(raw);
  let model;
  try { model = compile(source, schemaOf(c)); } catch (e) { return e.message; }
  if (!model.dim) return 'the model has no parameters, so there is nothing to learn from data';
  const all = candidates(c, 60), pts = all.filter((_, i) => i % Math.ceil(all.length / 60) === 0), plan = model.plan(pts), rng = new Rng(7), args = new Float64Array(pts.length * 2), p = new Float64Array(model.dim);
  let bad = 0; const N = 60, mids = c.outputs.map(() => []);
  for (let i = 0; i < N; i++) {
    model.toParams(Float64Array.from({ length: model.dim }, () => rng.normal()), p);
    const ok = model.evaluate(p, plan, args);
    let fine = ok;
    pts.forEach((q, k) => { const a = args[2 * k], b = args[2 * k + 1], f = model.families[q.out]; if (!Number.isFinite(a) || ((f === 0 || f === 1 || f === 3) && !(b > 0)) || (f >= 1 && a < 0)) fine = false; else mids[q.out].push(Math.abs(a)); });
    if (!fine) bad++;
  }
  if (bad > N * 0.25) return `for ${Math.round((100 * bad) / N)}% of parameter values allowed by the priors, the prediction is not a valid number somewhere in the allowed range (negative counts, a negative spread, division by zero, or a rate so fast the solver gives up)`;
  for (const [k, o] of c.outputs.entries()) {
    if (!o.typical || !mids[k].length) continue;
    const top = mids[k].sort((a, b) => a - b)[Math.floor(mids[k].length * 0.9)], hi = Math.max(...o.typical.map(Math.abs));
    if (top > hi * 1000 || top < hi / 1000) return `with these priors, predictions for "${o.name}" are around ${top.toPrecision(2)}, but typical values are ${o.typical[0]} to ${o.typical[1]}; adjust the priors`;
  }
  return null;
}

/**
 * ask(messages) -> text. Returns { models, attempts }, where attempts records every rejection.
 */
export async function propose(raw, ask, { count = 4, showData = false, failing = null, author = 'AI', maxRepairs = 2, onEvent = () => {} } = {}) {
  const c = normalise(raw), { system, user } = buildPrompt(c, { count, showData, failing });
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }], kept = [], attempts = [];
  for (let round = 0; round <= maxRepairs; round++) {
    const reply = await ask(messages), found = parseReply(reply), broken = [];
    if (!found.length) broken.push({ name: '(reply)', reason: 'the reply did not follow the format, so no models could be read' });
    for (const m of found) {
      const have = (x) => x.name.toLowerCase() === m.name.toLowerCase();
      if (kept.some(have) || c.models.some(have)) continue;
      const reason = vet(c, m.source);
      attempts.push({ round, name: m.name, source: m.source, reason });
      onEvent({ round, name: m.name, reason });
      if (reason) broken.push({ ...m, reason }); else kept.push(m);
    }
    if (!broken.length || kept.length >= count || round === maxRepairs) break;
    messages.push({ role: 'assistant', content: reply }, { role: 'user', content: `Some models were rejected by the checker:\n${broken.map((b) => `- ${b.name}: ${b.reason}`).join('\n')}\n\nSend corrected versions of only those, in the same format. Keep the mechanism; fix the problem.` });
  }
  const seen = showData ? toPoints(c).length : 0;
  return { attempts, models: kept.slice(0, count).map((m) => ({ ...m, author: { kind: 'ai', name: author, sawData: showData }, addedAfter: showData ? c.data.length : 0 })), sawMeasurements: seen };
}
