// Dormand-Prince 5(4) with adaptive steps and cubic Hermite output between them.
// It is explicit, so very stiff systems exhaust the step budget. That is reported, never hidden.

const A41 = 44 / 45, A42 = -56 / 15, A43 = 32 / 9;
const A51 = 19372 / 6561, A52 = -25360 / 2187, A53 = 64448 / 6561, A54 = -212 / 729;
const A61 = 9017 / 3168, A62 = -355 / 33, A63 = 46732 / 5247, A64 = 49 / 176, A65 = -5103 / 18656;
const A71 = 35 / 384, A73 = 500 / 1113, A74 = 125 / 192, A75 = -2187 / 6784, A76 = 11 / 84;
const E1 = 71 / 57600, E3 = -71 / 16695, E4 = 71 / 1920, E5 = -17253 / 339200, E6 = 22 / 525, E7 = -1 / 40;

export class Integrator {
  constructor(n, rhs, { rtol = 1e-6, maxSteps = 4000 } = {}) {
    Object.assign(this, { n, rhs, rtol, maxSteps });
    this.k = Array.from({ length: 7 }, () => new Float64Array(n));
    this.y = new Float64Array(n); this.w = new Float64Array(n); this.out = new Float64Array(n); this.size = new Float64Array(n);
  }

  /** Integrate from t = 0, calling emit(index, t, y) at each of the sorted `times`. */
  solve(y0, p, x, times, emit) {
    const { n, rhs, y, w, out, size, rtol } = this, [k1, k2, k3, k4, k5, k6, k7] = this.k;
    const end = times[times.length - 1];
    if (!(times[0] >= 0) || !Number.isFinite(end)) return false;
    let t = 0, q = 0, top = 0;
    for (let i = 0; i < n; i++) { y[i] = y0[i]; size[i] = Math.abs(y[i]); top = Math.max(top, size[i]); if (!Number.isFinite(y[i])) return false; }
    while (q < times.length && times[q] === 0) { emit(q++, 0, y); }
    if (q === times.length) return true;
    rhs(0, y, p, x, k1);
    let rate = 0;
    for (let i = 0; i < n; i++) rate = Math.max(rate, Math.abs(k1[i]) / (size[i] + 1e-3 * top + 1e-12));
    let h = Math.min(end, rate > 0 ? 0.01 / rate : end / 100, end / 10);
    if (!(h > 0)) return false;
    for (let step = 0; step < this.maxSteps; step++) {
      if (t + h > end) h = end - t;
      // Stages written out in full: this loop is where almost all the time goes.
      for (let i = 0; i < n; i++) w[i] = y[i] + h * 0.2 * k1[i];
      rhs(t + 0.2 * h, w, p, x, k2);
      for (let i = 0; i < n; i++) w[i] = y[i] + h * (0.075 * k1[i] + 0.225 * k2[i]);
      rhs(t + 0.3 * h, w, p, x, k3);
      for (let i = 0; i < n; i++) w[i] = y[i] + h * (A41 * k1[i] + A42 * k2[i] + A43 * k3[i]);
      rhs(t + 0.8 * h, w, p, x, k4);
      for (let i = 0; i < n; i++) w[i] = y[i] + h * (A51 * k1[i] + A52 * k2[i] + A53 * k3[i] + A54 * k4[i]);
      rhs(t + (8 / 9) * h, w, p, x, k5);
      for (let i = 0; i < n; i++) w[i] = y[i] + h * (A61 * k1[i] + A62 * k2[i] + A63 * k3[i] + A64 * k4[i] + A65 * k5[i]);
      rhs(t + h, w, p, x, k6);
      for (let i = 0; i < n; i++) w[i] = y[i] + h * (A71 * k1[i] + A73 * k3[i] + A74 * k4[i] + A75 * k5[i] + A76 * k6[i]);
      rhs(t + h, w, p, x, k7);
      let err = 0;
      for (let i = 0; i < n; i++) {
        const e = E1 * k1[i] + E3 * k3[i] + E4 * k4[i] + E5 * k5[i] + E6 * k6[i] + E7 * k7[i];
        // Absolute tolerance scales with the largest state so a component passing through zero cannot stall.
        const tol = rtol * (Math.max(size[i], Math.abs(w[i])) + 1e-3 * top) + 1e-14;
        err = Math.max(err, Math.abs(h * e) / tol);
      }
      if (err !== err || err === Infinity) { h *= 0.1; if (h < 1e-12 * end) return false; continue; }
      if (err <= 1) {
        const t1 = t + h >= end ? end : t + h;
        while (q < times.length && times[q] <= t1) {
          const s = (times[q] - t) / h, s2 = s * s, s3 = s2 * s;
          const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = 3 * s2 - 2 * s3, h11 = s3 - s2;
          for (let i = 0; i < n; i++) out[i] = h00 * y[i] + h10 * h * k1[i] + h01 * w[i] + h11 * h * k7[i];
          emit(q, times[q], out);
          q++;
        }
        for (let i = 0; i < n; i++) { y[i] = w[i]; size[i] = Math.max(size[i], Math.abs(y[i])); top = Math.max(top, size[i]); k1[i] = k7[i]; }
        t = t1;
        if (q >= times.length) return true;
      }
      h *= Math.min(5, Math.max(0.2, 0.9 * (err > 0 ? err ** -0.2 : 5)));
      if (h < 1e-13 * end) return false;
    }
    return false;
  }
}
