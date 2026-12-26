// Sealed predictions. Before a measurement, each explanation's prediction is written down and hashed onto
// the previous entry. Editing an old entry breaks every later hash. This makes tampering evident to someone
// who kept a later hash; it cannot stop an owner from rebuilding the whole chain.

const canonical = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
};
export async function digest(value) {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function append(ledger, entry, at = new Date().toISOString()) {
  const body = { ...entry, at, prev: ledger.at(-1)?.hash ?? null };
  return [...ledger, { ...body, hash: await digest(body) }];
}
export async function verify(ledger) {
  for (let i = 0; i < ledger.length; i++) {
    const { hash, ...body } = ledger[i];
    if (body.prev !== (ledger[i - 1]?.hash ?? null) || hash !== (await digest(body))) return { ok: false, brokenAt: i };
  }
  return { ok: true };
}
