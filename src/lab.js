// Closed loop: choose the most telling measurement, take it by running a real command, update, repeat.
import { execFile } from 'node:child_process';
import { normalise, toPoints, investigate, candidates, bestOf, describe, verdict, SETTLED, MISFIT } from './engine/index.js';
import { append } from './engine/ledger.js';
import { fitAll } from './parallel.js';

/**
 * Take one measurement. `lab.repeat` runs the command several times and `lab.keep` says which reading counts:
 * "median", or "max" / "min" when interference can only ever push the reading one way.
 */
export async function measure(lab, x, cwd) {
  const got = [];
  for (let i = 0; i < (lab.repeat ?? 1); i++) got.push(await once(lab, x, cwd));
  got.sort((a, b) => a - b);
  return lab.keep === 'max' ? got.at(-1) : lab.keep === 'min' ? got[0] : got[Math.floor(got.length / 2)];
}

/** Runs the command without a shell. Inputs are numbers from the design, substituted for {name}. */
function once(lab, x, cwd) {
  const [cmd, ...args] = lab.command.map((a) => a.replace(/\{(\w+)\}/g, (_, k) => { if (!Object.hasOwn(x, k)) throw new Error(`the command mentions {${k}}, which is not an input`); return String(x[k]); }));
  return new Promise((ok, no) => execFile(cmd, args, { cwd, timeout: lab.timeout ?? 120000 }, (e, stdout) => {
    if (e) return no(new Error(`the measurement command failed: ${e.message}`));
    const nums = stdout.match(/-?\d+\.?\d*(?:[eE][+-]?\d+)?/g);
    return nums ? ok(Number(nums.at(-1))) : no(new Error('the measurement command printed no number'));
  }));
}

export async function runLab(raw, { budget = 10, take = measure, choose = null, minimum = 4, cwd, seed, onStep = () => {} } = {}) {
  let c = normalise(raw);
  const out = c.outputs[0].name;
  for (let step = 0; step < budget; step++) {
    const fits = await fitAll(c, { seed }), { analysis: A, points } = investigate(c, { fits, seed });
    const crit = A.entries.map((_, m) => A.critique(m, points)), top = A.beliefs.indexOf(Math.max(...A.beliefs));
    if (points.length >= minimum && A.beliefs[top] >= SETTLED && !(crit[top].enough && crit[top].p < MISFIT)) break;
    const pick = choose ? choose(step, c) : bestOf(A.rank(candidates(c)).results);
    const x = Object.fromEntries(c.inputs.map((q, i) => [q.name, pick.x[i]]));
    const forecast = A.entries.map((e, m) => ({ id: e.id, belief: A.beliefs[m], ...A.fan(m, [{ x: pick.x, out: pick.out }])[0] }));
    c.ledger = await append(c.ledger, { kind: 'sealed', step, at_x: x, measure: out, forecast });
    const y = await take(c.lab, x, cwd), surprise = A.surprise({ x: pick.x, out: pick.out }, y);
    c.ledger = await append(c.ledger, { kind: 'result', step, y, surprise });
    c = { ...c, data: [...c.data, { x, y: { [out]: y } }] };
    onStep({ step, design: describe(c, { ...pick, now: pick.now ?? NaN }), y, surprise, beliefs: Object.fromEntries(A.entries.map((e, m) => [e.id, A.beliefs[m]])) });
  }
  const fits = await fitAll(c, { seed }), { analysis: A } = investigate(c, { fits, seed }), crit = A.entries.map((_, m) => A.critique(m, toPoints(c)));
  return { case: c, beliefs: Object.fromEntries(A.entries.map((e, m) => [e.id, A.beliefs[m]])), verdict: verdict(c, A, crit) };
}
