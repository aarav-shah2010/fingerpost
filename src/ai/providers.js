// Each provider turns a list of messages into text. Keys come from the environment of the local server and
// are never sent to the browser or written to disk.

const post = async (url, headers, body, timeout) => {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }); }
  catch (e) { throw new Error(e.name === 'TimeoutError' ? `The model did not answer within ${timeout / 1000} seconds.` : `Could not reach ${new URL(url).host}. Is it running?`); }
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
};

const OLLAMA = () => process.env.OLLAMA_HOST_URL ?? 'http://127.0.0.1:11434';

export function provider(id, { model, seed, timeout = 300000 } = {}) {
  if (id === 'ollama') {
    return async (messages) => {
      const r = await post(`${OLLAMA()}/api/chat`, {}, { model, messages, stream: false, think: false, options: { num_ctx: 8192, num_predict: 3000, temperature: 0.6, ...(seed === undefined ? {} : { seed }) } }, timeout);
      return r.message.content;
    };
  }
  if (id === 'anthropic') {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('Set ANTHROPIC_API_KEY before starting Fingerpost to use Claude.');
    return async (messages) => {
      const r = await post('https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, { model, max_tokens: 16000, system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'), messages: messages.filter((m) => m.role !== 'system') }, timeout);
      if (r.stop_reason === 'refusal') throw new Error('Claude declined this request.');
      return r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    };
  }
  if (id === 'openai') {
    const key = process.env.OPENAI_API_KEY, base = process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1';
    if (!key) throw new Error('Set OPENAI_API_KEY before starting Fingerpost. Set OPENAI_BASE_URL too for another compatible service.');
    return async (messages) => (await post(`${base}/chat/completions`, { authorization: `Bearer ${key}` }, { model, messages }, timeout)).choices[0].message.content;
  }
  throw new Error(`Unknown AI provider "${id}"`);
}

/** What can be used right now, without sending anything anywhere except the local Ollama server. */
export async function available() {
  const out = [];
  try {
    const r = await fetch(`${OLLAMA()}/api/tags`, { signal: AbortSignal.timeout(1500) });
    for (const m of (await r.json()).models ?? []) out.push({ provider: 'ollama', model: m.name, label: `${m.name} (on this computer)`, paid: false });
  } catch { /* Ollama is optional */ }
  if (process.env.ANTHROPIC_API_KEY) out.push({ provider: 'anthropic', model: process.env.FINGERPOST_MODEL ?? 'claude-opus-5-6', label: 'Claude (uses your API credit)', paid: true });
  if (process.env.OPENAI_API_KEY && process.env.FINGERPOST_MODEL) out.push({ provider: 'openai', model: process.env.FINGERPOST_MODEL, label: `${process.env.FINGERPOST_MODEL} (uses your API credit)`, paid: true });
  return out;
}
