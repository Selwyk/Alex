/*
 * Inteligencia local de Alex: todo se ejecuta en este PC, sin servicios externos.
 *
 *  - Órdenes ("llm"): llama.cpp (llama-server) con un modelo pequeño Qwen 2.5 Instruct en formato GGUF.
 *    Se usa solo cuando el intérprete por reglas no está seguro (o siempre, si se elige en Ajustes).
 *  - Voz ("stt"): whisper.cpp (whisper-server) con un modelo Whisper multilingüe.
 *  - Opcional: servicios de pago por API (OpenAI, Anthropic) con la clave de la persona; ver cloud.js.
 *
 * Los programas y modelos se descargan la primera vez, cuando la persona lo pide en Ajustes, a
 * %APPDATA%\Alex\ai\. También se pueden copiar a mano en esa carpeta (Alex los encuentra solos):
 *   ai\llama\...\llama-server.exe     ai\models\*.gguf
 *   ai\whisper\...\whisper-server.exe ai\models\ggml-*.bin
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { net, safeStorage } = require('electron');
const { LocalServer, threads } = require('./servers');
const prompt = require('./prompt');
const cloud = require('./cloud');
const vocab = require('./vocab');

const EXE = process.platform === 'win32' ? '.exe' : '';

const MODELS = {
  llm: {
    rapido: { name: 'Rápido (Qwen 2.5 0.5B)', size: '≈ 0,5 GB', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf', url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf' },
    equilibrado: { name: 'Equilibrado (Qwen 2.5 1.5B)', size: '≈ 1,1 GB', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf', url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf' },
  },
  stt: {
    base: { name: 'Básico (Whisper base)', size: '≈ 150 MB', file: 'ggml-base.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin' },
    small: { name: 'Bueno (Whisper small)', size: '≈ 490 MB', file: 'ggml-small.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin' },
    turbo: { name: 'Muy bueno (Whisper large-v3 turbo, comprimido)', size: '≈ 575 MB', file: 'ggml-large-v3-turbo-q5_0.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin' },
    turboFull: { name: 'El mejor (Whisper large-v3 turbo), más lento', size: '≈ 1,6 GB', file: 'ggml-large-v3-turbo.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin' },
  },
};

const ENGINES = {
  llm: { repo: 'ggml-org/llama.cpp', asset: /bin-win-cpu-x64\.zip$/i, dir: 'llama', exe: `llama-server${EXE}` },
  stt: { repo: 'ggml-org/whisper.cpp', asset: /^whisper-bin-x64\.zip$/i, dir: 'whisper', exe: `whisper-server${EXE}` },
};

function findFile(dir, test, depth = 4) {
  if (depth < 0 || !fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isFile() && test(entry.name)) return p;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const found = findFile(path.join(dir, entry.name), test, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

async function download(url, dest, onProgress, signal) {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'Alex-asistente' }, signal });
  if (!res.ok) throw new Error(`No se pudo descargar (${res.status}) ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  const out = fs.createWriteStream(tmp);
  let done = 0;
  let last = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      done += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
      if (total && Date.now() - last > 300) { last = Date.now(); onProgress(done / total); }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
    fs.renameSync(tmp, dest);
  } catch (err) {
    out.destroy();
    try { fs.unlinkSync(tmp); } catch (_) { /* nada */ }
    throw err;
  }
}

function unzip(zip, dir) {
  fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    const p = process.platform === 'win32'
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`], { windowsHide: true })
      : spawn('unzip', ['-o', '-q', zip, '-d', dir]);
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('No se pudo descomprimir el motor'))));
  });
}

/** Busca en las últimas versiones publicadas en GitHub el zip de Windows (CPU, 64 bits). */
async function latestAsset(repo, pattern) {
  const res = await net.fetch(`https://api.github.com/repos/${repo}/releases?per_page=15`, { headers: { 'User-Agent': 'Alex-asistente', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`No se pudo consultar GitHub (${res.status})`);
  for (const rel of await res.json()) {
    const a = (rel.assets || []).find((x) => pattern.test(x.name));
    if (a) return { url: a.browser_download_url, name: a.name, version: rel.tag_name };
  }
  throw new Error(`No encuentro una versión para Windows de ${repo}`);
}

class AiManager extends EventEmitter {
  constructor(store, dir) {
    super();
    this.store = store;
    this.dir = path.join(dir, 'ai');
    this.jobs = { llm: null, stt: null };
    this.progress = { llm: null, stt: null };
    this.errors = { llm: null, stt: null };
    this.keys = new cloud.Keys(dir, safeStorage);
    this.servers = {
      llm: new LocalServer('llm', () => ({
        exe: this.engineExe('llm'),
        args: (port) => ['-m', this.modelFile('llm'), '--host', '127.0.0.1', '--port', String(port), '-c', '2048', '-t', threads(), '-ngl', '0'],
        healthPath: '/health',
      })),
      stt: new LocalServer('stt', () => ({
        exe: this.engineExe('stt'),
        args: (port) => ['-m', this.modelFile('stt'), '--host', '127.0.0.1', '--port', String(port), '-l', 'es', '-t', threads()],
        healthPath: '/',
      })),
    };
  }

  settings() { return this.store.settings.ai || {}; }

  modelChoice(kind) {
    const s = this.settings();
    const id = kind === 'llm' ? s.llmModel : s.sttModel;
    return MODELS[kind][id] || Object.values(MODELS[kind])[kind === 'llm' ? 1 : 1];
  }

  engineExe(kind) {
    return findFile(path.join(this.dir, ENGINES[kind].dir), (n) => n.toLowerCase() === ENGINES[kind].exe.toLowerCase());
  }

  modelFile(kind) {
    const preferred = path.join(this.dir, 'models', this.modelChoice(kind).file);
    if (fs.existsSync(preferred)) return preferred;
    // un modelo copiado a mano también vale
    const test = kind === 'llm' ? (n) => n.endsWith('.gguf') : (n) => /^ggml-.*\.bin$/.test(n);
    return findFile(path.join(this.dir, 'models'), test, 0);
  }

  installed(kind) { return !!(this.engineExe(kind) && this.modelFile(kind)); }

  status() {
    const out = { dir: this.dir, catalog: {} };
    for (const kind of ['llm', 'stt']) {
      out.catalog[kind] = Object.entries(MODELS[kind]).map(([id, m]) => ({ id, name: m.name, size: m.size }));
      out[kind] = {
        installed: this.installed(kind),
        installing: !!this.jobs[kind],
        progress: this.progress[kind],
        error: this.errors[kind],
        running: !!this.servers[kind].proc,
        model: this.modelFile(kind) ? path.basename(this.modelFile(kind)) : null,
      };
    }
    out.cloud = {
      keys: this.keys.status(),
      encryption: this.keys.available(),
      providers: Object.fromEntries(Object.entries(cloud.PROVIDERS).map(([id, p]) => [id, { name: p.name, keyUrl: p.keyUrl, models: p.models }])),
    };
    return out;
  }

  changed() { this.emit('status', this.status()); }

  /** Descarga el motor (si falta) y el modelo elegido. */
  install(kind) {
    if (this.jobs[kind]) return;
    const ctrl = new AbortController();
    this.errors[kind] = null;
    const run = async () => {
      const eng = ENGINES[kind];
      if (!this.engineExe(kind)) {
        this.progress[kind] = { step: 'Buscando el motor…', value: 0 };
        this.changed();
        const asset = await latestAsset(eng.repo, eng.asset);
        const zip = path.join(this.dir, 'downloads', asset.name);
        await download(asset.url, zip, (v) => { this.progress[kind] = { step: `Descargando el motor (${asset.version})`, value: v }; this.changed(); }, ctrl.signal);
        this.progress[kind] = { step: 'Descomprimiendo…', value: 1 };
        this.changed();
        await unzip(zip, path.join(this.dir, eng.dir));
        try { fs.unlinkSync(zip); } catch (_) { /* nada */ }
        if (!this.engineExe(kind)) throw new Error(`El paquete descargado no trae ${eng.exe}`);
      }
      const m = this.modelChoice(kind);
      const dest = path.join(this.dir, 'models', m.file);
      if (!fs.existsSync(dest)) {
        await download(m.url, dest, (v) => { this.progress[kind] = { step: `Descargando el modelo (${m.size})`, value: v }; this.changed(); }, ctrl.signal);
      }
    };
    this.jobs[kind] = { ctrl, promise: run() };
    this.changed();
    this.jobs[kind].promise
      .catch((err) => { this.errors[kind] = ctrl.signal.aborted ? null : (err.message || String(err)); })
      .finally(() => { this.jobs[kind] = null; this.progress[kind] = null; this.changed(); });
  }

  cancel(kind) {
    if (this.jobs[kind]) this.jobs[kind].ctrl.abort();
  }

  remove(kind) {
    this.servers[kind].stop();
    fs.rmSync(path.join(this.dir, ENGINES[kind].dir), { recursive: true, force: true });
    for (const m of Object.values(MODELS[kind])) fs.rmSync(path.join(this.dir, 'models', m.file), { force: true });
    this.errors[kind] = null;
    this.changed();
  }

  /** Al cambiar de modelo se reinicia el motor para que lo cargue. */
  modelChanged(kind) {
    this.servers[kind].stop();
    this.changed();
  }

  stopAll() { this.servers.llm.stop(); this.servers.stt.stop(); }

  // ---------------------------------------------------------------- claves de pago

  setKey(provider, key) { this.keys.set(provider, key); this.changed(); }

  removeKey(provider) { this.keys.remove(provider); this.changed(); }

  /** Proveedor elegido para entender órdenes, si se puede usar ahora mismo. */
  llmProvider() {
    const p = this.settings().llmProvider || 'local';
    if (p !== 'local' && this.keys.has(p)) return p;
    return this.installed('llm') ? 'local' : null;
  }

  canUnderstand() { return !!this.llmProvider(); }

  canTranscribe(engine) {
    return engine === 'openai' ? this.keys.has('openai') : this.installed('stt');
  }

  // ---------------------------------------------------------------- uso

  /** Entiende una orden con el modelo local. Devuelve el mismo formato que el intérprete por reglas, o null. */
  async understand(text, now = new Date()) {
    const provider = this.llmProvider();
    if (provider && provider !== 'local') {
      const model = (this.settings().cloudModels || {})[provider];
      try {
        return provider === 'openai'
          ? await cloud.understandOpenAI(text, this.keys.get(provider), model, now, net.fetch)
          : await cloud.understandAnthropic(text, this.keys.get(provider), model, now);
      } catch (err) {
        if (!this.installed('llm')) throw err;
        console.error('IA de pago, sigo con la local:', err.message);
      }
    }
    return this.understandLocal(text, now);
  }

  async understandLocal(text, now = new Date()) {
    if (!this.installed('llm')) return null;
    const url = await this.servers.llm.ensure();
    this.changed();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(`${url}/v1/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: prompt.messages(text, now),
          temperature: 0.1,
          max_tokens: 200,
          response_format: { type: 'json_object', schema: prompt.SCHEMA },
        }),
      });
      if (!res.ok) throw new Error(`El modelo respondió ${res.status}`);
      const data = await res.json();
      const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      return prompt.toResult(content, now);
    } finally {
      clearTimeout(timer);
      this.servers.llm.touch();
    }
  }

  /** Transcribe audio WAV (16 kHz, mono): con OpenAI si se eligió y hay clave, si no con Whisper local. */
  async transcribe(wav, engine) {
    if (engine === 'openai' && this.keys.has('openai')) {
      try {
        return finish(await cloud.transcribeOpenAI(wav, this.keys.get('openai'), net.fetch));
      } catch (err) {
        if (!this.installed('stt')) throw err;
        console.error('Voz de pago, sigo con Whisper local:', err.message);
      }
    }
    return this.transcribeLocal(wav);
  }

  async transcribeLocal(wav) {
    if (!this.installed('stt')) throw new Error('La voz no está instalada');
    const url = await this.servers.stt.ensure();
    this.changed();
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'voz.wav');
    form.append('response_format', 'json');
    form.append('language', 'es');
    form.append('temperature', '0');
    form.append('prompt', vocab.PROMPT); // pista con el vocabulario de Alex
    form.append('suppress_nst', 'true'); // sin "[música]", "(risas)"…
    const res = await fetch(`${url}/inference`, { method: 'POST', body: form });
    this.servers.stt.touch();
    if (!res.ok) throw new Error(`Whisper respondió ${res.status}`);
    const data = await res.json();
    return finish(data && data.text);
  }
}

function finish(text) {
  const t = cleanTranscript(text);
  return vocab.echoesPrompt(t) ? '' : t;
}

/** Whisper a veces añade etiquetas como "[música]" o "(risas)" o repite el silencio como "Subtítulos por…". */
function cleanTranscript(text) {
  return String(text || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/subt[ií]tulos (realizados )?por.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { AiManager, MODELS, cleanTranscript, findFile };
