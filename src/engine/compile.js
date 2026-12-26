// Turns a checked syntax tree into fast functions.
//
// Code generation is safe because no text from the model source is ever copied into the output: names
// become array slots and numbers are re-printed from parsed doubles.

import { parse, check, walk, constant } from './lang.js';
import { FAMILY, normCdf } from './random.js';
import { Integrator } from './ode.js';

export function compile(source, schema) {
  const ast = parse(source);
  const { warnings } = check(ast, schema);
  const P = new Map(ast.params.map((p, i) => [p.name, i]));
  const X = new Map(schema.inputs.map((x, i) => [x.name, i]));
  const Y = new Map(ast.states.map((s, i) => [s.name, i]));
  const L = new Map(ast.lets.map((l, i) => [l.name, i]));
  const dynamic = ast.states.length > 0;
  const timeIndex = schema.inputs.findIndex((x) => x.role === 'time');

  const name = (v) => {
    if (P.has(v)) return `p[${P.get(v)}]`;
    if (Y.has(v)) return `y[${Y.get(v)}]`;
    if (L.has(v)) return `l${L.get(v)}`;
    if (X.has(v)) return dynamic && X.get(v) === timeIndex ? 't' : `x[${X.get(v)}]`;
    if (v === 'pi') return 'Math.PI';
    throw new Error(`unresolved ${v}`);
  };
  const lit = (v) => (v < 0 || Object.is(v, -0) ? `(${v})` : String(v));
  const gen = (e) => {
    const c = constant(e);
    if (c !== undefined) return lit(c);
    switch (e.k) {
      case 'var': return name(e.name);
      case 'neg': return `(-${gen(e.a)})`;
      case 'call': {
        const a = e.args.map(gen);
        return e.fn === 'if' ? `(${a[0]}?${a[1]}:${a[2]})` : `Math.${e.fn}(${a.join(',')})`;
      }
      default:
    }
    const a = gen(e.a), b = gen(e.b);
    if ('+-*/'.includes(e.op)) return `(${a}${e.op}${b})`;
    if (e.op === '^') return constant(e.b) === 2 && e.a.k === 'var' ? `(${a}*${a})` : `Math.pow(${a},${b})`;
    if (e.op === 'and') return `(${a}&&${b}?1:0)`;
    if (e.op === 'or') return `(${a}||${b}?1:0)`;
    return `(${a}${e.op}${b}?1:0)`;
  };
  // Each function computes only the `let`s it needs, in dependency order.
  const body = (exprs, write) => {
    const need = new Set();
    const visit = (e) => walk(e, (n) => {
      if (n.k === 'var' && L.has(n.name) && !need.has(n.name)) { need.add(n.name); visit(ast.lets[L.get(n.name)].expr); }
    });
    exprs.forEach(visit);
    const order = [], done = new Set();
    const place = (nm) => {
      if (done.has(nm)) return;
      done.add(nm);
      walk(ast.lets[L.get(nm)].expr, (n) => { if (n.k === 'var' && L.has(n.name)) place(n.name); });
      order.push(nm);
    };
    need.forEach(place);
    return order.map((nm) => `const l${L.get(nm)}=${gen(ast.lets[L.get(nm)].expr)};`).join('') + exprs.map((e, i) => write(gen(e), i)).join('');
  };
  const fn = (params, code) => new Function(...params, `"use strict";${code}`);

  const observes = schema.outputs.map((o) => ast.observes.find((x) => x.name === o.name));
  const observe = observes.map((o) => fn(['t', 'y', 'p', 'x', 'a', 'o'], body(o.args, (c, i) => `a[o+${i}]=${c};`)));
  const init = dynamic && fn(['p', 'x', 'y'], body(ast.states.map((s) => s.init), (c, i) => `y[${i}]=${c};`));
  const derivExprs = ast.states.map((s) => ast.derivs.find((d) => d.name === s.name).expr);
  const rhs = dynamic && fn(['t', 'y', 'p', 'x', 'd'], body(derivExprs, (c, i) => `d[${i}]=${c};`));

  const priors = ast.params.map((p) => ({ name: p.name, dist: p.dist, args: p.args.map(constant), unit: p.unit ?? '' }));
  return new Model({ source, ast, warnings, schema, priors, dynamic, timeIndex, observe, init, rhs, families: observes.map((o) => FAMILY[o.dist]) });
}

class Model {
  constructor(fields) {
    Object.assign(this, fields);
    this.dim = this.priors.length;
    this.solver = this.dynamic ? new Integrator(this.ast.states.length, this.rhs) : null;
    this.y0 = this.dynamic ? new Float64Array(this.ast.states.length) : null;
    this.solves = 0; this.failures = 0;
  }

  /** Map independent standard normals to parameters. `widen` stretches the priors, for sensitivity checks. */
  toParams(z, p, widen = 1, at = 0) {
    for (let i = 0; i < this.dim; i++) {
      const { dist, args: [a, b] } = this.priors[i], u = z[at + i];
      switch (dist) {
        case 'normal': p[i] = a + b * widen * u; break;
        case 'lognormal': p[i] = a * Math.exp(b * widen * u); break;
        case 'uniform': p[i] = a + (b - a) * normCdf(u); break;
        case 'loguniform': p[i] = a * Math.exp(Math.log(b / a) * normCdf(u)); break;
        default: p[i] = a * widen * Math.abs(u); // half-normal: |z| has exactly that law
      }
    }
    return p;
  }

  /** Group points that share a trajectory. A point is { x: number[], out: index }. */
  plan(points) {
    if (!this.dynamic) return { points };
    const groups = new Map();
    points.forEach((pt, i) => {
      const key = pt.x.filter((_, j) => j !== this.timeIndex).join('|');
      if (!groups.has(key)) groups.set(key, { x: pt.x, items: [] });
      groups.get(key).items.push({ t: pt.x[this.timeIndex], out: pt.out, i });
    });
    for (const g of groups.values()) {
      g.items.sort((a, b) => a.t - b.t);
      g.times = Float64Array.from(g.items, (q) => q.t);
    }
    return { points, groups: [...groups.values()] };
  }

  /** Fill args[2i], args[2i+1] with the measurement parameters for point i. */
  evaluate(p, plan, args) {
    if (!this.dynamic) {
      const pts = plan.points;
      for (let i = 0; i < pts.length; i++) this.observe[pts[i].out](0, null, p, pts[i].x, args, 2 * i);
      return true;
    }
    let ok = true;
    for (const g of plan.groups) {
      this.init(p, g.x, this.y0);
      this.solves++;
      const good = this.solver.solve(this.y0, p, g.x, g.times, (k, t, y) => this.observe[g.items[k].out](t, y, p, g.x, args, 2 * g.items[k].i));
      if (!good) { ok = false; this.failures++; for (const q of g.items) { args[2 * q.i] = NaN; args[2 * q.i + 1] = NaN; } }
    }
    return ok;
  }
}
