import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, check, constant } from '../src/engine/lang.js';
import { parseUnit, sameDims, sameScale } from '../src/engine/units.js';

const enzyme = { inputs: [{ name: 'S', unit: 'mM' }], outputs: [{ name: 'v', unit: 'uM/min' }] };
const outbreak = { inputs: [{ name: 'day', unit: 'day', role: 'time' }], outputs: [{ name: 'sick', unit: 'boys' }] };
const ok = (src, schema = enzyme) => check(parse(src), schema);
const bad = (src, re, schema = enzyme) => assert.throws(() => check(parse(src), schema), re);

const MM = `
param Vmax ~ lognormal(200, 0.5) : uM/min
param Km ~ lognormal(0.1, 1) : mM
param sigma ~ halfnormal(10) : uM/min
observe v ~ normal(Vmax * S / (Km + S), sigma)`;

test('a well-formed model passes', () => assert.deepEqual(ok(MM).warnings, []));

test('operator precedence matches ordinary algebra', () => {
  const v = (s) => constant(parse(`let a = ${s}`).lets[0].expr);
  assert.equal(v('2 + 3 * 4'), 14);
  assert.equal(v('2 ^ 3 ^ 2'), 512);
  assert.equal(v('-2 ^ 2'), -4);
  assert.equal(v('2 ^ -1'), 0.5);
  assert.equal(v('10 - 4 - 3'), 3);
  assert.equal(v('8 / 4 / 2'), 1);
  assert.equal(v('2 * -3'), -6);
  assert.equal(v('1e-3 * 1000'), 1);
});

test('unit algebra', () => {
  assert.ok(sameDims(parseUnit('uM/min'), parseUnit('mol/L/s')));
  assert.ok(!sameScale(parseUnit('uM/min'), parseUnit('mol/L/s')));
  assert.ok(sameDims(parseUnit('1/s'), parseUnit('Hz')) && sameScale(parseUnit('1/s'), parseUnit('Hz')));
  assert.ok(sameDims(parseUnit('m s^-1'), parseUnit('km/h')));
  assert.ok(!sameDims(parseUnit('req/s'), parseUnit('people/s')));
});

test('catches the classic missing constant: 1 + S', () => bad(MM.replace('(Km + S)', '(1 + S)'), /one side of "\+" has units of/));
test('catches ms used where s is needed', () => {
  const s = { inputs: [{ name: 'n' }], outputs: [{ name: 'lat', unit: 'ms' }] };
  bad('param a ~ lognormal(1,1) : s\nparam e ~ halfnormal(1) : ms\nobserve lat ~ normal(a * n^0, e)'.replace('* n^0', ''), /wrong size/, s);
});
test('catches exp of a dimensional quantity', () => bad(MM.replace('Vmax * S / (Km + S)', 'Vmax * exp(-S)'), /argument of exp/));
test('catches unknown, duplicate, unused and out-of-order names', () => {
  bad(MM.replace('Km + S', 'Kd + S'), /"Kd" is not defined/);
  bad(MM + '\nparam Km ~ halfnormal(1)', /defined twice/);
  bad(MM + '\nparam z ~ halfnormal(1)', /never used/);
  bad('let a = b\nlet b = 1\nobserve v ~ normal(a, 1)', /used before it is defined/);
});
test('requires a prediction for every measured output', () => bad('param a ~ halfnormal(1)\nlet b = a', /never says what it predicts/));
test('rejects things that are not models', () => {
  for (const src of ['process.exit()', 'let a = constructor(1)', 'observe v ~ exec(1)', 'let a = "x"', 'param __proto__ ~ evil(1,2)', 'let a = (1', 'let a = b[0]']) {
    assert.throws(() => check(parse(src), enzyme));
  }
  assert.throws(() => parse('let a = ' + '('.repeat(500) + '1' + ')'.repeat(500)), /nested too deeply/);
});

const SIR = `
param beta ~ lognormal(1.5, 0.5) : 1/day
param gamma ~ lognormal(0.5, 0.5) : 1/day
state S(0) = 760 : boys
state I(0) = 3 : boys
S' = -beta * S * I / (S + I)
I' = beta * S * I / (S + I) - gamma * I
observe sick ~ poisson(I)`;
test('dynamic models pass and are unit checked', () => {
  ok(SIR, outbreak);
  bad(SIR.replace('- gamma * I', '- gamma'), /one side of "-"/, outbreak);
  bad(SIR.replace(": 1/day\nstate", ": 1/h\nstate"), /wrong size/, outbreak);
  bad(SIR.replace(/S' =.*\n/, ''), /needs a line S'/, outbreak);
  bad(SIR, /no time input|not something this case measures/);
});
