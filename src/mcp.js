// A Model Context Protocol server over stdio, so any agent can use Fingerpost as its instrument.
// The agent supplies explanations; the numbers come from the engine.
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { LANGUAGE, vet } from './ai/propose.js';
import { normalise, FORMAT } from './engine/index.js';
import { reportParallel } from './parallel.js';

const caseArg = { case: { type: 'object', description: `A case in ${FORMAT} form. Give this or path.` }, path: { type: 'string', description: 'A .json case file inside the folder the server was started in.' } };
const TOOLS = [
  { name: 'describe_language', description: 'How to write a case and an explanation. Read this first.', inputSchema: { type: 'object', properties: {} } },
  { name: 'check_explanation', description: 'Check one explanation: notation, units, and whether its priors give usable predictions. Fast. Fix what it reports before investigating.', inputSchema: { type: 'object', properties: { ...caseArg, source: { type: 'string' } }, required: ['source'] } },
  { name: 'investigate', description: 'Test every explanation in a case against its data. Returns how strongly the evidence supports each, whether each fits at all, and the single measurement that would best tell them apart. Report these numbers as computed; do not replace them with your own estimates.', inputSchema: { type: 'object', properties: caseArg } },
];
const CASE_HELP = `A case is JSON:
{ "format": "${FORMAT}", "question": "...",
  "inputs":  [{ "name": "dose", "unit": "mg", "min": 1, "max": 100, "scale": "log" }, { "name": "day", "role": "time", "unit": "day", "min": 0, "max": 14 }, { "name": "treated", "levels": [0, 1] }],
  "outputs": [{ "name": "effect", "unit": "mmol", "cost": 1 }],
  "data":    [{ "x": { "dose": 10, "day": 1, "treated": 0 }, "y": { "effect": 3.2 } }],
  "models":  [{ "id": "a", "name": "...", "claim": "...", "source": "..." }] }

`;

async function load(a) {
  if (a.case) return normalise(a.case);
  if (!a.path) throw new Error('give either case or path');
  const full = resolve(a.path), rel = relative(process.cwd(), full);
  if (rel.startsWith('..') || isAbsolute(rel) || !full.endsWith('.json')) throw new Error('path must be a .json file inside the current folder');
  return normalise(JSON.parse(await readFile(full, 'utf8')));
}

export async function call(name, a = {}) {
  if (name === 'describe_language') return CASE_HELP + LANGUAGE;
  if (name === 'check_explanation') { const why = vet(await load(a), a.source ?? ''); return why ? `Rejected: ${why}` : 'Accepted.'; }
  if (name === 'investigate') { const c = await load(a); if (!c.models.length) throw new Error('add at least one explanation to models'); return JSON.stringify(await reportParallel(c), (k, v) => (typeof v === 'number' ? +v.toPrecision(4) : v), 1); }
  throw new Error(`no tool called ${name}`);
}

export async function handle(msg) {
  if (msg.id === undefined) return null; // notification
  const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  switch (msg.method) {
    case 'initialize': return ok({ protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fingerpost', version: '0.1.0' } });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call':
      try { return ok({ content: [{ type: 'text', text: await call(msg.params.name, msg.params.arguments) }] }); }
      catch (e) { return ok({ content: [{ type: 'text', text: e.message }], isError: true }); }
    default: return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `unknown method ${msg.method}` } };
  }
}

export function serveMcp(input = process.stdin, output = process.stdout) {
  createInterface({ input }).on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not JSON' } })}\n`); return; }
    const r = await handle(msg);
    if (r) output.write(`${JSON.stringify(r)}\n`);
  });
}
