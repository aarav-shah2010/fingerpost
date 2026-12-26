// A real multi-threaded program with one real bottleneck. Which one depends on --kind.
// Nothing here is simulated: throughput is counted jobs over measured wall-clock time on this machine.
//
//   node examples/mystery/service.js --kind A --threads 6 --size 1      prints jobs per millisecond
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const WINDOW = 220; // ms

function spin(n) { let x = 0.5; for (let i = 0; i < n; i++) x = x * 3.7 * (1 - x); return x; }
function lock(f) { while (Atomics.compareExchange(f, 0, 0, 1) !== 0) Atomics.wait(f, 0, 1, 1); }
function unlock(f) { Atomics.store(f, 0, 0); Atomics.notify(f, 0, 1); }

if (isMainThread) {
  const threads = Number(arg('threads', 1)), kind = arg('kind', 'A'), size = Number(arg('size', 1));
  const shared = new SharedArrayBuffer(4096), flags = new Int32Array(shared);
  const workers = Array.from({ length: threads }, () => new Worker(new URL(import.meta.url), { workerData: { shared, kind, size } }));
  await Promise.all(workers.map((w) => new Promise((r) => w.once('message', r)))); // everyone warmed up
  const t0 = performance.now();
  Atomics.store(flags, 1, 1); Atomics.notify(flags, 1);
  await new Promise((r) => setTimeout(r, WINDOW));
  Atomics.store(flags, 2, 1);
  const took = performance.now() - t0;
  const jobs = Atomics.load(flags, 3);
  await Promise.all(workers.map((w) => new Promise((r) => w.once('exit', r))));
  console.log((jobs / took).toFixed(3));
} else {
  const { shared, kind, size } = workerData, f = new Int32Array(shared);
  spin(3e6);
  parentPort.postMessage('ready');
  Atomics.wait(f, 1, 0);
  const start = performance.now();
  while (!Atomics.load(f, 2)) {
    if (kind === 'A') { spin(40000 * size); lock(f); spin(12000 * size); unlock(f); }          // part of every job holds one lock
    else if (kind === 'B') {                                                       // a downstream service with a fixed quota
      spin(40000 * size);
      const slot = Atomics.add(f, 4, 1);
      const wait = slot / 18 - (performance.now() - start);
      if (wait > 0) Atomics.wait(f, 8, 0, wait);
      if (Atomics.load(f, 2)) break;
    } else spin(52000 * size);                                                            // no shared resource at all
    Atomics.add(f, 3, 1);
  }
}
