/*
 * Servicios de pago opcionales (por API, con tu propia clave). Nada se usa salvo que lo elijas en Ajustes.
 *
 *  - Voz: OpenAI gpt-transcribe.
 *  - Órdenes: OpenAI (API Responses) o Anthropic Claude (SDK oficial), con la misma respuesta JSON que el modelo local.
 *
 * Las claves se guardan cifradas con safeStorage de Electron (DPAPI en Windows) en un fichero aparte
 * (ai-keys.json), fuera de los datos de Alex: no se exportan ni se sincronizan con el servidor.
 */
const fs = require('fs');
const path = require('path');
const { Anthropic } = require('@anthropic-ai/sdk');
const prompt = require('./prompt');
const vocab = require('./vocab');

const PROVIDERS = {
  openai: {
    name: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    models: [
      { id: 'gpt-6-luna', name: 'GPT-6 Luna (el más barato)' },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
    ],
    stt: 'gpt-transcribe',
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    models: [
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5 (el más listo)' },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5 (el más barato)' },
    ],
  },
};

// ---------------------------------------------------------------- claves

class Keys {
  /** @param {string} dir carpeta de datos  @param {Electron.SafeStorage} safe */
  constructor(dir, safe) {
    this.file = path.join(dir, 'ai-keys.json');
    this.safe = safe;
  }

  read() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (_) { return {}; }
  }

  write(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  available() { return !!(this.safe && this.safe.isEncryptionAvailable()); }

  set(provider, key) {
    if (!PROVIDERS[provider]) throw new Error('Proveedor desconocido');
    const clean = String(key || '').trim();
    if (!clean) return this.remove(provider);
    if (!this.available()) throw new Error('Este equipo no permite guardar la clave cifrada');
    const data = this.read();
    data[provider] = this.safe.encryptString(clean).toString('base64');
    this.write(data);
  }

  get(provider) {
    const enc = this.read()[provider];
    if (!enc || !this.available()) return null;
    try { return this.safe.decryptString(Buffer.from(enc, 'base64')); } catch (_) { return null; }
  }

  has(provider) { return !!this.read()[provider]; }

  remove(provider) {
    const data = this.read();
    delete data[provider];
    this.write(data);
  }

  /** Lo que ve el panel: solo si hay clave, nunca la clave. */
  status() {
    return Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, this.has(p)]));
  }
}

// ---------------------------------------------------------------- utilidades

async function failure(res, who) {
  let detail = '';
  try { const j = await res.json(); detail = (j && j.error && j.error.message) || ''; } catch (_) { /* nada */ }
  if (res.status === 401) return new Error(`${who}: la clave API no es válida`);
  if (res.status === 429) return new Error(`${who}: sin saldo o demasiadas peticiones`);
  return new Error(`${who} respondió ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
}

/** Esquema estricto para salidas estructuradas: objetos cerrados y tipos con null como anyOf. */
function strictSchema(node) {
  if (Array.isArray(node)) return node.map(strictSchema);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([p, s]) => [p, strictSchema(s)]));
    else if (k === 'items') out.items = strictSchema(v);
    else out[k] = v;
  }
  if (Array.isArray(out.type)) {
    const { type, description, ...rest } = out;
    return { anyOf: type.map((t) => strictSchema({ ...rest, type: t })), ...(description ? { description } : {}) };
  }
  if (out.type === 'object') out.additionalProperties = false;
  if (out.type !== 'object') { delete out.properties; delete out.required; }
  return out;
}

const timeout = (ms) => AbortSignal.timeout(ms);

// ---------------------------------------------------------------- voz

/** Transcribe un WAV con OpenAI gpt-transcribe. */
async function transcribeOpenAI(wav, key, fetchImpl = fetch) {
  const send = async (full) => {
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'voz.wav');
    form.append('model', PROVIDERS.openai.stt);
    form.append('response_format', 'json');
    if (full) {
      form.append('languages[]', 'es');
      for (const k of vocab.KEYWORDS) form.append('keywords[]', k);
      form.append('prompt', vocab.PROMPT);
    }
    return fetchImpl('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: timeout(30000),
    });
  };
  let res = await send(true);
  if (res.status === 400) res = await send(false); // por si cambian los parámetros opcionales: lo básico siempre vale
  if (!res.ok) throw await failure(res, 'OpenAI');
  const data = await res.json();
  return String((data && data.text) || '');
}

// ---------------------------------------------------------------- órdenes

function outputText(data) {
  if (data && typeof data.output_text === 'string') return data.output_text;
  const parts = [];
  for (const item of (data && data.output) || []) {
    for (const c of item.content || []) if (c.type === 'output_text' && c.text) parts.push(c.text);
  }
  return parts.join('');
}

/** Entiende una orden con OpenAI (API Responses, salida JSON). */
async function understandOpenAI(text, key, model, now = new Date(), fetchImpl = fetch) {
  const [system, ...msgs] = prompt.messages(text, now);
  const res = await fetchImpl('https://api.openai.com/v1/responses', {
    method: 'POST',
    signal: timeout(30000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model || PROVIDERS.openai.models[0].id,
      instructions: system.content,
      input: msgs,
      reasoning: { effort: 'low' },
      max_output_tokens: 4000,
      text: { format: { type: 'json_schema', name: 'orden', schema: strictSchema(prompt.SCHEMA), strict: false } },
    }),
  });
  if (!res.ok) throw await failure(res, 'OpenAI');
  return prompt.toResult(outputText(await res.json()), now);
}

/** Entiende una orden con Claude (SDK oficial de Anthropic, salida JSON). */
async function understandAnthropic(text, key, model, now = new Date(), options = {}) {
  const id = model || PROVIDERS.anthropic.models[0].id;
  const client = options.client || new Anthropic({ apiKey: key, maxRetries: 1, timeout: 30000 });
  const [system, ...messages] = prompt.messages(text, now);
  const fallback = id !== 'claude-haiku-5-5'; // si un modelo rechaza la petición, el servidor la pasa a otro
  const req = {
    model: id,
    max_tokens: 4000,
    system: system.content,
    messages,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: strictSchema(prompt.SCHEMA) } },
    ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
  };
  let res;
  try {
    res = await client.beta.messages.create(req);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('Anthropic: la clave API no es válida');
    if (err instanceof Anthropic.RateLimitError) throw new Error('Anthropic: sin saldo o demasiadas peticiones');
    if (err instanceof Anthropic.APIError) throw new Error(`Anthropic respondió ${err.status || ''}: ${String(err.message).slice(0, 160)}`);
    throw err;
  }
  if (res.stop_reason === 'refusal') return null;
  const out = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return prompt.toResult(out, now);
}

module.exports = { PROVIDERS, Keys, strictSchema, transcribeOpenAI, understandOpenAI, understandAnthropic, outputText };
