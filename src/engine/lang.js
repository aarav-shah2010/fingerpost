// The Fingerpost model language: a small, total, side-effect-free notation for mechanisms.
//
//   param Vmax ~ lognormal(200, 0.5) : uM/min
//   let   rate = Vmax * S / (Km + S)
//   state I(0) = I0                      (only in models that evolve in time)
//   I' = beta * S * I / N - gamma * I
//   observe v ~ normal(rate, sigma)
//
// Models are written by people or by an AI, so nothing here ever evaluates source text directly.

import * as U from './units.js';

export class ModelError extends Error {
  constructor(message, line) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = 'ModelError';
    this.line = line;
  }
}

const PRIORS = { normal: 2, lognormal: 2, uniform: 2, loguniform: 2, halfnormal: 1 };
const OBS = { normal: 2, lognormal: 2, poisson: 1, negbinomial: 2, binomial: 2 };
const FUNCS = {
  exp: 1, log: 1, log2: 1, log10: 1, sqrt: 1, abs: 1, sin: 1, cos: 1, tanh: 1, floor: 1, ceil: 1,
  min: 2, max: 2, if: 3,
};
const PREC = { or: 1, and: 2, '<': 3, '<=': 3, '>': 3, '>=': 3, '==': 3, '!=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '^': 7 };
const MAX_SOURCE = 20000;
const MAX_DEPTH = 200;

function tokenize(src) {
  if (src.length > MAX_SOURCE) throw new ModelError(`the model is longer than ${MAX_SOURCE} characters`);
  const toks = [];
  let line = 1, i = 0, depth = 0;
  const push = (type, value) => toks.push({ type, value, line });
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      const last = toks.at(-1);
      const continues = depth > 0 || (last?.type === 'op' && last.value !== ')' && last.value !== "'");
      if (!continues && last && last.type !== 'nl') push('nl');
      line++; i++; continue;
    }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const rest = src.slice(i);
    let m;
    if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) { push('num', Number(m[0])); i += m[0].length; continue; }
    if ((m = /^[A-Za-z_][A-Za-z_0-9]*/.exec(rest))) {
      push(m[0] === 'and' || m[0] === 'or' ? 'op' : 'id', m[0]); i += m[0].length;
      continue;
    }
    if (c === ':') { // the rest of the line is a unit
      m = /^:([^\n#]*)/.exec(rest); push('unit', m[1].trim()); i += m[0].length; continue;
    }
    if ((m = /^(\*\*|<=|>=|==|!=|[-+*/^()<>=~,'])/.exec(rest))) {
      if (m[0] === '(') depth++;
      if (m[0] === ')') depth--;
      push('op', m[0] === '**' ? '^' : m[0]); i += m[0].length; continue;
    }
    throw new ModelError(`unexpected character "${c}"`, line);
  }
  push('nl'); push('end');
  return toks;
}

export function parse(src) {
  const toks = tokenize(String(src));
  let k = 0, depth = 0;
  const peek = () => toks[k];
  const next = () => toks[k++];
  const fail = (msg, t = peek()) => { throw new ModelError(msg, t.line); };
  const isOp = (v) => peek().type === 'op' && peek().value === v;
  const eat = (v) => { if (!isOp(v)) fail(`expected "${v}" but found ${describe(peek())}`); return next(); };
  const ident = () => { if (peek().type !== 'id') fail(`expected a name but found ${describe(peek())}`); return next(); };
  const endLine = () => { if (peek().type !== 'nl') fail(`unexpected ${describe(peek())}`); next(); };

  function expr(minPrec = 0) {
    if (++depth > MAX_DEPTH) fail('the expression is nested too deeply');
    let left = unary();
    for (;;) {
      const t = peek();
      if (t.type !== 'op' || !(t.value in PREC) || PREC[t.value] < minPrec) break;
      next();
      const right = expr(t.value === '^' ? PREC[t.value] : PREC[t.value] + 1);
      left = { k: 'bin', op: t.value, a: left, b: right, line: t.line };
    }
    depth--;
    return left;
  }
  function unary() {
    if (isOp('-')) { const t = next(); return { k: 'neg', a: expr(6), line: t.line }; }
    if (isOp('+')) { next(); return expr(6); }
    return atom();
  }
  function args() {
    eat('(');
    const out = [];
    if (!isOp(')')) { out.push(expr()); while (isOp(',')) { next(); out.push(expr()); } }
    eat(')');
    return out;
  }
  function atom() {
    const t = peek();
    if (t.type === 'num') { next(); return { k: 'num', v: t.value, line: t.line }; }
    if (isOp('(')) { next(); const e = expr(); eat(')'); return e; }
    if (t.type === 'id') {
      next();
      if (isOp('(')) {
        if (!Object.hasOwn(FUNCS, t.value)) fail(`there is no function called "${t.value}"`, t);
        const a = args();
        const variadic = t.value === 'min' || t.value === 'max';
        if (variadic ? a.length < 2 : a.length !== FUNCS[t.value]) fail(`${t.value} takes ${FUNCS[t.value]} argument(s), got ${a.length}`, t);
        return { k: 'call', fn: t.value, args: a, line: t.line };
      }
      return { k: 'var', name: t.value, line: t.line };
    }
    return fail(`expected a value but found ${describe(t)}`);
  }
  function dist(table, what) {
    const t = ident();
    if (!Object.hasOwn(table, t.value)) fail(`"${t.value}" cannot be used as ${what}; use one of ${Object.keys(table).join(', ')}`, t);
    const a = args();
    if (a.length !== table[t.value]) fail(`${t.value} takes ${table[t.value]} argument(s), got ${a.length}`, t);
    return { dist: t.value, args: a, line: t.line };
  }
  const unitOpt = () => (peek().type === 'unit' ? next().value : undefined);

  const ast = { params: [], lets: [], states: [], derivs: [], observes: [] };
  while (peek().type !== 'end') {
    if (peek().type === 'nl') { next(); continue; }
    const t = ident();
    if (t.value === 'param') {
      const name = ident().value; eat('~');
      ast.params.push({ name, ...dist(PRIORS, 'a prior'), unit: unitOpt(), line: t.line });
    } else if (t.value === 'let') {
      const name = ident().value; eat('=');
      ast.lets.push({ name, expr: expr(), line: t.line, unit: unitOpt() });
    } else if (t.value === 'state') {
      const name = ident().value; eat('(');
      const z = next(); if (z.type !== 'num' || z.value !== 0) fail('write the starting value as name(0) = ...', z);
      eat(')'); eat('=');
      ast.states.push({ name, init: expr(), unit: unitOpt(), line: t.line });
    } else if (t.value === 'observe') {
      const name = ident().value; eat('~');
      ast.observes.push({ name, ...dist(OBS, 'a measurement model'), line: t.line });
    } else if (isOp("'")) {
      next(); eat('=');
      ast.derivs.push({ name: t.value, expr: expr(), line: t.line });
    } else fail(`a line must start with param, let, state, observe or name' =, not "${t.value}"`, t);
    endLine();
  }
  return ast;
}

const describe = (t) => (t.type === 'nl' || t.type === 'end' ? 'the end of the line' : t.type === 'unit' ? 'a unit' : `"${t.value}"`);

export function walk(e, fn) {
  fn(e);
  if (e.a) walk(e.a, fn);
  if (e.b) walk(e.b, fn);
  if (e.args) for (const a of e.args) walk(a, fn);
}

/** Names, structure and units. Throws ModelError; returns { warnings }. */
export function check(ast, schema) {
  const warnings = [];
  const inputs = new Map(schema.inputs.map((x) => [x.name, x]));
  const outputs = new Map(schema.outputs.map((x) => [x.name, x]));
  const time = schema.inputs.find((x) => x.role === 'time');
  const fail = (msg, line) => { throw new ModelError(msg, line); };
  const scope = new Map([['pi', U.ONE]]);
  const unitOf = (text, line) => { try { return text === undefined ? null : U.parseUnit(text); } catch (e) { return fail(e.message, line); } };
  const declare = (name, unit, line) => {
    if (scope.has(name) || inputs.has(name)) fail(`"${name}" is defined twice`, line);
    if (Object.hasOwn(FUNCS, name)) fail(`"${name}" is a built-in function name`, line);
    scope.set(name, unit);
  };

  for (const p of ast.params) {
    for (const a of p.args) if (constant(a) === undefined) fail(`the prior for "${p.name}" must use plain numbers`, p.line);
    const [a, b] = p.args.map(constant);
    if (p.dist !== 'halfnormal' && p.dist !== 'normal' && p.dist !== 'uniform' && !(a > 0)) fail(`${p.dist} needs a positive first number for "${p.name}"`, p.line);
    if ((p.dist === 'uniform' || p.dist === 'loguniform') && !(b > a)) fail(`the range for "${p.name}" is empty`, p.line);
    if ((p.dist === 'normal' || p.dist === 'lognormal') && !(b > 0)) fail(`the spread for "${p.name}" must be positive`, p.line);
    if (p.dist === 'halfnormal' && !(a > 0)) fail(`the spread for "${p.name}" must be positive`, p.line);
    declare(p.name, unitOf(p.unit, p.line), p.line);
  }
  if (ast.states.length && !time) fail('this case has no time input, so a model cannot have states', ast.states[0].line);
  const stateNames = new Set(ast.states.map((s) => s.name));

  const infer = (e, seen) => unit(e, (v) => {
    if (inputs.has(v.name)) return unitOf(inputs.get(v.name).unit ?? undefined, v.line);
    if (!seen.has(v.name)) {
      const later = ast.lets.some((l) => l.name === v.name) || stateNames.has(v.name);
      fail(later ? `"${v.name}" is used before it is defined` : `"${v.name}" is not defined`, v.line);
    }
    return seen.get(v.name);
  }, warnings);

  // Starting values may use parameters, inputs, and any `let` that does not itself depend on a state.
  const dynamic = new Set(stateNames);
  for (const l of ast.lets) walk(l.expr, (n) => { if (n.k === 'var' && (dynamic.has(n.name) || (time && ast.states.length && n.name === time.name))) dynamic.add(l.name); });
  const staticLets = ast.lets.filter((l) => !dynamic.has(l.name));
  const doLet = (l) => {
    const got = infer(l.expr, scope), want = unitOf(l.unit, l.line);
    if (want && !isLiteral(l.expr)) match(got, want, `"${l.name}"`, l.line); // `let N = 763 : boys` gives a constant its unit
    declare(l.name, want ?? got, l.line);
  };
  staticLets.forEach(doLet);
  for (const s of ast.states) {
    walk(s.init, (n) => { if (n.k === 'var' && time && n.name === time.name) fail(`the starting value of "${s.name}" cannot depend on time`, s.line); });
    const got = infer(s.init, scope), want = unitOf(s.unit, s.line);
    if (want && !isLiteral(s.init)) match(got, want, `the starting value of "${s.name}"`, s.line);
    s.u = want ?? (isLiteral(s.init) ? null : got);
  }
  for (const s of ast.states) declare(s.name, s.u, s.line);
  ast.lets.filter((l) => dynamic.has(l.name)).forEach(doLet);

  const seenD = new Set();
  for (const d of ast.derivs) {
    const s = ast.states.find((x) => x.name === d.name);
    if (!s) fail(`${d.name}' is given but there is no "state ${d.name}(0) = ..."`, d.line);
    if (seenD.has(d.name)) fail(`${d.name}' is given twice`, d.line);
    seenD.add(d.name);
    const got = infer(d.expr, scope);
    if (!isLiteral(d.expr)) match(got, U.div(s.u, unitOf(time.unit ?? undefined)), `${d.name}'`, d.line);
  }
  for (const s of ast.states) if (!seenD.has(s.name)) fail(`state "${s.name}" needs a line ${s.name}' = ...`, s.line);

  const seenO = new Set();
  for (const o of ast.observes) {
    if (!outputs.has(o.name)) fail(`"${o.name}" is not something this case measures; it measures ${[...outputs.keys()].join(', ')}`, o.line);
    if (seenO.has(o.name)) fail(`"${o.name}" is observed twice`, o.line);
    seenO.add(o.name);
    const want = unitOf(outputs.get(o.name).unit ?? undefined, o.line);
    const got = o.args.map((a) => infer(a, scope));
    if (!isLiteral(o.args[0])) match(got[0], want, `the prediction for "${o.name}"`, o.line);
    if (o.dist === 'normal' && !isLiteral(o.args[1])) match(got[1], want, `the noise on "${o.name}"`, o.line);
    if (['lognormal', 'negbinomial', 'binomial'].includes(o.dist) && !isLiteral(o.args[1])) match(got[1], U.ONE, `the second argument of ${o.dist}`, o.line);
  }
  for (const name of outputs.keys()) if (!seenO.has(name)) fail(`the model never says what it predicts for "${name}"; add "observe ${name} ~ ..."`);

  const used = new Set();
  const mark = (e) => walk(e, (n) => n.k === 'var' && used.add(n.name));
  ast.lets.forEach((l) => mark(l.expr)); ast.states.forEach((s) => mark(s.init)); ast.derivs.forEach((d) => mark(d.expr)); ast.observes.forEach((o) => o.args.forEach(mark));
  for (const p of ast.params) if (!used.has(p.name)) fail(`parameter "${p.name}" is never used`, p.line);
  return { warnings };
}

function match(got, want, what, line) {
  if (!got || !want) return;
  if (!U.sameDims(got, want)) throw new ModelError(`${what} has units of ${U.show(got)}, but should be ${U.show(want)}`, line);
  if (!U.sameScale(got, want)) throw new ModelError(`${what} is in the right kind of unit but the wrong size: ${U.show(got)} against ${U.show(want)}`, line);
}

const isLiteral = (e) => constant(e) !== undefined;
export function constant(e) {
  if (e.k === 'num') return e.v;
  if (e.k === 'neg') { const a = constant(e.a); return a === undefined ? undefined : -a; }
  if (e.k === 'bin' && '+-*/^'.includes(e.op)) {
    const a = constant(e.a), b = constant(e.b);
    if (a === undefined || b === undefined) return undefined;
    return { '+': a + b, '-': a - b, '*': a * b, '/': a / b, '^': a ** b }[e.op];
  }
  return undefined;
}

function unit(e, look, warnings) {
  const go = (x) => unit(x, look, warnings);
  const agree = (items, what, strictLiterals) => {
    let ref = null;
    for (const x of items) {
      const u = go(x);
      const c = constant(x);
      if (c !== undefined && (c === 0 || !strictLiterals)) continue;
      if (ref) match(u, ref, what, e.line); else ref = u;
    }
    return ref;
  };
  switch (e.k) {
    case 'num': return U.ONE;
    case 'var': return look(e);
    case 'neg': return go(e.a);
    case 'call': {
      if (e.fn === 'if') { go(e.args[0]); return agree(e.args.slice(1), 'one branch of if()', false); }
      if (e.fn === 'min' || e.fn === 'max') return agree(e.args, `an argument of ${e.fn}()`, false);
      const u = go(e.args[0]);
      if (['abs', 'floor', 'ceil'].includes(e.fn)) return u;
      if (e.fn === 'sqrt') return U.pow(u, 0.5);
      match(u, U.ONE, `the argument of ${e.fn}()`, e.line);
      return U.ONE;
    }
    default:
  }
  switch (e.op) {
    case '+': case '-': return agree([e.a, e.b], `one side of "${e.op}"`, true);
    case '*': return U.mul(go(e.a), go(e.b));
    case '/': return U.div(go(e.a), go(e.b));
    case '^': {
      const a = go(e.a), b = go(e.b), c = constant(e.b);
      match(b, U.ONE, 'an exponent', e.line);
      if (c !== undefined) return U.pow(a, c);
      if (U.isDimensionless(a) && a) return a.scale === 1 ? a : null;
      if (a) warnings.push(`line ${e.line}: a quantity with units is raised to a fitted power, so units could not be checked there`);
      return null;
    }
    case 'and': case 'or': go(e.a); go(e.b); return U.ONE;
    default: agree([e.a, e.b], `one side of "${e.op}"`, false); return U.ONE;
  }
}
