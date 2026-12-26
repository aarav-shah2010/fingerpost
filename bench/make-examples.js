// Writes the two historical example cases. Data sources are cited inside each file.
import { writeFileSync } from 'node:fs';

const by = { kind: 'ai', name: 'Claude Opus 5.6', note: 'Written while building Fingerpost, with the dataset’s background already known.' };
const save = (name, c) => writeFileSync(new URL(`../examples/${name}.json`, import.meta.url), JSON.stringify(c, null, 2) + '\n');

// ---- 1. Puromycin ---------------------------------------------------------------------------
const conc = [0.02, 0.02, 0.06, 0.06, 0.11, 0.11, 0.22, 0.22, 0.56, 0.56, 1.1, 1.1];
const treated = [76, 47, 97, 107, 123, 139, 159, 152, 191, 201, 207, 200], untreated = [67, 51, 84, 86, 98, 115, 131, 124, 144, 158, 160];
const priors = 'param Vmax ~ lognormal(150, 0.5) : cpm/min\nparam Km ~ lognormal(0.1, 1) : ppm\n';
const tail = 'param noise ~ halfnormal(20) : cpm/min\n';
const mm = (v, k) => `let V = ${v}\nlet K = ${k}\nobserve rate ~ normal(V * conc / (K + conc), noise)\n`;
save('enzyme', {
  format: 'fingerpost/1',
  title: 'What does puromycin do to this enzyme?',
  question: 'Treating the enzyme with puromycin changes its reaction rate. Does it make each enzyme work faster, change how tightly it holds its substrate, or both?',
  source: 'Treloar (1974), University of Toronto M.Sc. thesis, reproduced in Bates and Watts (1988) and shipped with R as the Puromycin dataset.',
  inputs: [
    { name: 'conc', label: 'substrate concentration', unit: 'ppm', min: 0.01, max: 2, scale: 'log' },
    { name: 'treated', label: 'enzyme', levels: [{ value: 0, label: 'untreated' }, { value: 1, label: 'treated' }] },
  ],
  outputs: [{ name: 'rate', label: 'reaction rate', unit: 'cpm/min' }],
  data: [...treated.map((v, i) => ({ x: { conc: conc[i], treated: 1 }, y: { rate: v } })), ...untreated.map((v, i) => ({ x: { conc: conc[i], treated: 0 }, y: { rate: v } }))],
  models: [
    { id: 'nothing', name: 'No effect', claim: 'Puromycin changes nothing. The two batches differ only by noise.', source: priors + tail + mm('Vmax', 'Km'), author: by },
    { id: 'speed', name: 'Faster turnover', claim: 'Treated enzyme works faster at every concentration, but holds the substrate just as tightly.', source: priors + 'param speedup ~ lognormal(1, 0.4)\n' + tail + mm('Vmax * if(treated > 0.5, speedup, 1)', 'Km'), author: by },
    { id: 'grip', name: 'Changed grip', claim: 'Treated enzyme holds its substrate more or less tightly, but its top speed is the same.', source: priors + 'param grip ~ lognormal(1, 0.7)\n' + tail + mm('Vmax', 'Km * if(treated > 0.5, grip, 1)'), author: by },
    { id: 'both', name: 'Both', claim: 'Treatment changes top speed and grip independently.', source: priors + 'param speedup ~ lognormal(1, 0.4)\nparam grip ~ lognormal(1, 0.7)\n' + tail + mm('Vmax * if(treated > 0.5, speedup, 1)', 'Km * if(treated > 0.5, grip, 1)'), author: by },
  ],
});

// ---- 2. Boarding school outbreak ---------------------------------------------------------------
const bed = [3, 8, 26, 76, 225, 298, 258, 233, 189, 128, 68, 29, 14, 4], conv = [0, 0, 0, 0, 9, 17, 105, 162, 176, 166, 150, 85, 47, 20];
const P = {
  beta: 'param beta ~ lognormal(2, 0.7) : 1/day        # how fast it spreads\n',
  heal: 'param leave_bed ~ lognormal(0.4, 0.6) : 1/day  # rate of getting up\nparam recover ~ lognormal(0.5, 0.6) : 1/day    # rate of returning to class\n',
  seed: 'param first ~ lognormal(3, 0.7) : boys         # already ill on day 0\n',
  noise: 'param k ~ lognormal(20, 1)                    # day-to-day scatter\n',
};
const obs = (b, ever) => `observe in_bed ~ negbinomial(${b}, k)\nobserve convalescent ~ negbinomial(C, k)\nobserve ever_ill ~ normal(${ever}, 10)\n`;
const outbreak = (rows) => ({
  format: 'fingerpost/1',
  title: 'What kind of outbreak was this?',
  question: 'In January 1978 influenza swept a boarding school of 763 boys. The infirmary counted boys in bed each day. Were the boys in bed the ones spreading it, and could everyone have caught it?',
  source: 'British Medical Journal, 4 March 1978, p. 587. Daily counts as digitised in the R package outbreaks (influenza_england_1978_school). 512 boys fell ill in total.',
  inputs: [{ name: 'day', label: 'days since 22 January', unit: 'day', role: 'time', min: 0, max: 14, step: 1 }],
  outputs: [
    { name: 'in_bed', label: 'boys in bed', unit: 'boys' },
    { name: 'convalescent', label: 'boys convalescing', unit: 'boys' },
    { name: 'ever_ill', label: 'boys who have fallen ill so far', unit: 'boys' },
  ],
  data: rows,
});
const head = P.beta + P.heal + P.seed + P.noise;
const models = {
  textbook: head + `let school = 763 : boys                     # everyone can catch it
state S(0) = school - first
state I(0) = first
state C(0) = 0 : boys
S' = -beta * S * I / school
I' = beta * S * I / school - leave_bed * I
C' = leave_bed * I - recover * C
` + obs('I', 'school - S'),
  incubation: head + `param wake ~ lognormal(1, 0.5) : 1/day          # end of incubation
let school = 763 : boys                     # everyone can catch it
state S(0) = school - first
state E(0) = 0 : boys
state I(0) = first
state C(0) = 0 : boys
S' = -beta * S * I / school
E' = beta * S * I / school - wake * E
I' = wake * E - leave_bed * I
C' = leave_bed * I - recover * C
` + obs('I', 'school - S - E'),
  later: head + `param collapse ~ lognormal(1, 0.6) : 1/day      # rate of being sent to bed
let school = 763 : boys                     # everyone can catch it
state S(0) = school - 2 * first
state I(0) = first
state B(0) = first
state C(0) = 0 : boys
S' = -beta * S * I / school
I' = beta * S * I / school - collapse * I
B' = collapse * I - leave_bed * B
C' = leave_bed * B - recover * C
` + obs('B', 'school - S - I'),
  immune: head + `param open_share ~ uniform(0.3, 1)              # share who could catch it
let school = 763 : boys
state S(0) = open_share * school - first
state I(0) = first
state C(0) = 0 : boys
S' = -beta * S * I / school
I' = beta * S * I / school - leave_bed * I
C' = leave_bed * I - recover * C
` + obs('I', 'open_share * school - S'),
  later_immune: head + `param collapse ~ lognormal(1, 0.6) : 1/day      # rate of being sent to bed
param open_share ~ uniform(0.3, 1)              # share who could catch it
let school = 763 : boys
state S(0) = open_share * school - 2 * first
state I(0) = first
state B(0) = first
state C(0) = 0 : boys
S' = -beta * S * I / school
I' = beta * S * I / school - collapse * I
B' = collapse * I - leave_bed * B
C' = leave_bed * B - recover * C
` + obs('B', 'open_share * school - S - I'),
};
const text = {
  textbook: ['Bed is infectious', 'The boys in bed are the ones spreading it, and every boy could catch it. This is the textbook model.'],
  incubation: ['Incubation first', 'Boys carry it silently for a day or so before they fall ill. The boys in bed spread it, and every boy could catch it.'],
  later: ['Spread before bed', 'Boys spread it while still up and about. By the time they are in bed they are isolated. Every boy could catch it.'],
  immune: ['Some already immune', 'The boys in bed spread it, but a share of the school was never going to catch it.'],
  later_immune: ['Both of those', 'Boys spread it before going to bed, and a share of the school was never going to catch it.'],
};
const build = (rows) => ({ ...outbreak(rows), models: Object.keys(models).map((id) => ({ id, name: text[id][0], claim: text[id][1], source: models[id], author: by })) });
save('outbreak', build(bed.map((v, d) => ({ x: { day: d }, y: { in_bed: v } }))));
save('outbreak-revealed', { ...build([...bed.map((v, d) => ({ x: { day: d }, y: { in_bed: v, convalescent: conv[d] } })), { x: { day: 14 }, y: { ever_ill: 512 }, note: 'total reported by the BMJ' }]), title: 'What kind of outbreak was this? (all records)' });

// A sixth explanation, written only after the first five had failed against the full records.
const chain = (name, k, inflow, rate) => Array.from({ length: k }, (_, i) => `${name}${i + 1}' = ${i ? `${k} * ${rate} * ${name}${i}` : inflow} - ${k} * ${rate} * ${name}${i + 1}`).join('\n') + '\n';
const zero = (name, k, first = '0') => Array.from({ length: k }, (_, i) => `state ${name}${i + 1}(0) = ${i ? 0 : first} : boys`).join('\n') + '\n';
const total = (name, k) => Array.from({ length: k }, (_, i) => `${name}${i + 1}`).join(' + ');
const scheduled = {
  id: 'scheduled', name: 'Illness runs to a schedule', author: { ...by, note: 'Simplified from the structure published by Avilov et al. (2024), J. R. Soc. Interface.' }, addedAfter: 15,
  claim: 'Boys spread it before going to bed and some were already immune, as before. But each stage lasts a typical number of days, instead of ending at random.',
  source: P.beta + P.heal + P.seed + P.noise + `param collapse ~ lognormal(1, 0.6) : 1/day      # rate of being sent to bed
param open_share ~ uniform(0.3, 1)              # share who could catch it
let school = 763 : boys
state S(0) = open_share * school - 2 * first
` + zero('I', 2, 'first') + zero('B', 10, 'first') + zero('C', 10) + `let I = ${total('I', 2)}
let B = ${total('B', 10)}
let C = ${total('C', 10)}
S' = -beta * S * I / school
` + chain('I', 2, 'beta * S * I / school', 'collapse') + chain('B', 10, '2 * collapse * I2', 'leave_bed') + chain('C', 10, '10 * leave_bed * B10', 'recover') + obs('B', 'open_share * school - S - I'),
};
const all = build([...bed.map((v, d) => ({ x: { day: d }, y: { in_bed: v, convalescent: conv[d] } })), { x: { day: 14 }, y: { ever_ill: 512 }, note: 'total reported by the BMJ' }]);
save('outbreak-sixth', { ...all, title: 'What kind of outbreak was this? (sixth explanation added)', models: [...all.models, scheduled] });

// ---- 3. A live program on this computer ---------------------------------------------------------
const T = 'param job ~ lognormal(0.1, 1) : ms/jobs         # time one thread needs for a normal job\n', E = 'param noise ~ halfnormal(0.15)                  # relative scatter between runs\n';
for (const kind of ['A', 'B', 'C']) save(`service-${kind}`, {
  format: 'fingerpost/1',
  title: `Why does service ${kind} stop scaling?`,
  question: 'Adding threads stops helping. Is it waiting for a lock, held back by a fixed quota somewhere downstream, or simply out of processor cores?',
  source: 'Live. Every measurement runs examples/mystery/service.js on this computer.',
  inputs: [
    { name: 'threads', label: 'threads', min: 1, max: 12, step: 1 },
    { name: 'size', label: 'job size, relative to normal', levels: [0.5, 1, 2, 4] },
  ],
  outputs: [{ name: 'throughput', label: 'jobs finished per millisecond', unit: 'jobs/ms', typical: [1, 60] }],
  lab: { command: ['node', 'examples/mystery/service.js', '--kind', kind, '--threads', '{threads}', '--size', '{size}'], repeat: 5, keep: 'max' }, // other programs can only slow a run down
  data: [],
  models: [
    { id: 'lock', name: 'Waiting for a lock', claim: 'Part of every job needs exclusive access, so only one thread can do that part at a time.', author: by,
      source: `${T}param held ~ uniform(0.02, 1)                   # share of a job spent holding the lock\n${E}let each = job * size\nobserve throughput ~ lognormal(min(threads, 1 / held) / each, noise)\n` },
    { id: 'quota', name: 'Fixed quota downstream', claim: 'Something the jobs depend on allows only so many per second, however big or small they are.', author: by,
      source: `${T}param quota ~ lognormal(15, 1) : jobs/ms\n${E}let each = job * size\nobserve throughput ~ lognormal(min(threads / each, quota), noise)\n` },
    { id: 'cores', name: 'Out of cores', claim: 'Nothing is shared. The machine has some fast cores and some slow ones, and then it has no more.', author: by,
      source: `${T}param fast ~ uniform(2, 10)                     # number of fast cores\nparam slow ~ uniform(0.1, 1)                    # speed of a slow core relative to a fast one\n${E}let each = job * size\nlet busy = min(threads, 10)                     # this computer has 10 cores\nobserve throughput ~ lognormal((min(busy, fast) + slow * max(0, busy - fast)) / each, noise)\n` },
  ],
});
