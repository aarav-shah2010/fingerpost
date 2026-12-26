// Dimensional analysis. A unit is { scale, dims } where dims maps base symbols to exponents.
// `null` means "unknown", which is compatible with everything (we only complain when we are sure).

const def = (scale, dims) => ({ scale, dims });
const KNOWN = {
  s: def(1, { s: 1 }), sec: def(1, { s: 1 }), ms: def(1e-3, { s: 1 }), us: def(1e-6, { s: 1 }), ns: def(1e-9, { s: 1 }),
  min: def(60, { s: 1 }), h: def(3600, { s: 1 }), hr: def(3600, { s: 1 }), hour: def(3600, { s: 1 }), hours: def(3600, { s: 1 }),
  day: def(86400, { s: 1 }), days: def(86400, { s: 1 }), d: def(86400, { s: 1 }), week: def(604800, { s: 1 }), year: def(31557600, { s: 1 }),
  Hz: def(1, { s: -1 }),
  m: def(1, { m: 1 }), km: def(1e3, { m: 1 }), cm: def(1e-2, { m: 1 }), mm: def(1e-3, { m: 1 }), um: def(1e-6, { m: 1 }), nm: def(1e-9, { m: 1 }),
  g: def(1e-3, { kg: 1 }), kg: def(1, { kg: 1 }), mg: def(1e-6, { kg: 1 }), ug: def(1e-9, { kg: 1 }), ng: def(1e-12, { kg: 1 }),
  L: def(1e-3, { m: 3 }), mL: def(1e-6, { m: 3 }), uL: def(1e-9, { m: 3 }),
  mol: def(1, { mol: 1 }), mmol: def(1e-3, { mol: 1 }), umol: def(1e-6, { mol: 1 }), nmol: def(1e-9, { mol: 1 }),
  M: def(1e3, { mol: 1, m: -3 }), mM: def(1, { mol: 1, m: -3 }), uM: def(1e-3, { mol: 1, m: -3 }), nM: def(1e-6, { mol: 1, m: -3 }),
  K: def(1, { K: 1 }), N: def(1, { kg: 1, m: 1, s: -2 }), J: def(1, { kg: 1, m: 2, s: -2 }), W: def(1, { kg: 1, m: 2, s: -3 }),
  '%': def(1e-2, {}),
};
export const ONE = def(1, {});

export function parseUnit(text) {
  if (text == null) return null;
  const src = String(text).trim().replaceAll('µ', 'u').replaceAll('μ', 'u').replaceAll('·', '*');
  if (src === '' || src === '1') return ONE;
  let unit = ONE, sign = 1, i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m;
    if ((m = /^\s*\/\s*/.exec(rest)) && m[0]) { sign = -1; i += m[0].length; continue; }
    if ((m = /^\s*\*\s*/.exec(rest)) && m[0]) { sign = 1; i += m[0].length; continue; }
    if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^1(?![0-9.])/.exec(rest))) { i += 1; continue; }
    if ((m = /^([A-Za-z_%][A-Za-z_]*)(?:\^?(-?\d+))?/.exec(rest))) {
      const base = Object.hasOwn(KNOWN, m[1]) ? KNOWN[m[1]] : def(1, { [m[1]]: 1 });
      unit = mul(unit, pow(base, sign * (m[2] ? Number(m[2]) : 1)));
      i += m[0].length;
      continue;
    }
    throw new Error(`Cannot read the unit "${text}"`);
  }
  return unit;
}

function clean(dims) {
  const out = {};
  for (const [k, v] of Object.entries(dims)) if (Math.abs(v) > 1e-9) out[k] = v;
  return out;
}
export function mul(a, b) {
  if (!a || !b) return null;
  const dims = { ...a.dims };
  for (const [k, v] of Object.entries(b.dims)) dims[k] = (dims[k] ?? 0) + v;
  return def(a.scale * b.scale, clean(dims));
}
export function pow(a, n) {
  if (!a) return null;
  return def(a.scale ** n, clean(Object.fromEntries(Object.entries(a.dims).map(([k, v]) => [k, v * n]))));
}
export const div = (a, b) => (a && b ? mul(a, pow(b, -1)) : null);

export function sameDims(a, b) {
  if (!a || !b) return true;
  const keys = new Set([...Object.keys(a.dims), ...Object.keys(b.dims)]);
  return [...keys].every((k) => Math.abs((a.dims[k] ?? 0) - (b.dims[k] ?? 0)) < 1e-9);
}
export const sameScale = (a, b) => !a || !b || Math.abs(Math.log(a.scale / b.scale)) < 1e-6;
export const isDimensionless = (a) => !a || Object.keys(a.dims).length === 0;

export function show(u) {
  if (!u) return 'unknown';
  const f = Object.entries(u.dims).map(([k, v]) => (v === 1 ? k : `${k}^${v}`)).join(' ') || 'no unit';
  return Math.abs(u.scale - 1) < 1e-9 ? f : `${Number(u.scale.toPrecision(3))} ${f}`;
}
