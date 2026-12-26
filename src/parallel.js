// Runs engine jobs across Node worker threads. Results are identical to running them in sequence.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { jobs, runJob, collect, report, normalise } from './engine/index.js';

if (!isMainThread) parentPort.on('message', ({ i, job }) => {
  try { parentPort.postMessage({ i, value: runJob(job) }); } catch (e) { parentPort.postMessage({ i, error: e.message }); }
});

export class Pool {
  constructor(size = Math.max(1, Math.floor(availableParallelism() / 2))) { this.size = size; this.idle = []; this.count = 0; this.queue = []; }
  run(job) { return new Promise((resolve, reject) => { this.queue.push({ job, resolve, reject }); this.#pump(); }); }
  #pump() {
    while (this.queue.length && (this.idle.length || this.count < this.size)) {
      const w = this.idle.pop() ?? this.#spawn();
      w.task = this.queue.shift();
      w.ref(); w.postMessage({ i: 0, job: w.task.job });
    }
  }
  #spawn() {
    this.count++;
    const w = new Worker(new URL(import.meta.url));
    w.on('message', (m) => { const t = w.task; w.task = null; w.unref(); this.idle.push(w); m.error ? t.reject(new Error(m.error)) : t.resolve(m.value); this.#pump(); });
    w.on('error', (e) => { this.count--; this.idle = this.idle.filter((q) => q !== w); w.task?.reject(e); this.#pump(); });
    return w;
  }
  close() { return Promise.all(this.idle.splice(0).map((w) => w.terminate())); }
}

let shared;
export async function fitAll(raw, opts = {}, pool = (shared ??= new Pool())) {
  const c = normalise(raw);
  return collect(await Promise.all(jobs(c, opts).map((j) => pool.run(j))), { seed: opts.seed ?? c.seed });
}
export const reportParallel = async (raw, opts = {}, pool) => report(raw, { ...opts, fits: await fitAll(raw, opts, pool) });
