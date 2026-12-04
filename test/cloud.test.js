const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cloud = require('../src/main/ai/cloud');
const prompt = require('../src/main/ai/prompt');
const vocab = require('../src/main/ai/vocab');
const wav = require('../src/shared/wav');

const NOW = new Date(2026, 11, 3, 23, 15); // jueves
const ANSWER = '{"kind":"task","title":"Llamar al dentista","date":"2026-12-04","time":"09:00","endTime":null,"repeat":null}';

const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${s}`),
  decryptString: (b) => b.toString().replace(/^enc:/, ''),
};

function json(status, body) {
  return { ok: status < 300, status, json: async () => body };
}

test('las claves se guardan cifradas y el panel solo ve si existen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alex-keys-'));
  const keys = new cloud.Keys(dir, fakeSafe);
  keys.set('openai', '  sk-secreta  ');
  const raw = fs.readFileSync(path.join(dir, 'ai-keys.json'), 'utf8');
  assert.ok(!raw.includes('sk-secreta'));
  assert.equal(keys.get('openai'), 'sk-secreta');
  assert.deepEqual(keys.status(), { openai: true, anthropic: false });
  keys.remove('openai');
  assert.equal(keys.get('openai'), null);
  assert.throws(() => keys.set('otro', 'x'));
  assert.throws(() => new cloud.Keys(dir, { isEncryptionAvailable: () => false }).set('openai', 'x'), /cifrada/);
});

test('esquema estricto: objetos cerrados y null como anyOf', () => {
  const s = cloud.strictSchema(prompt.SCHEMA);
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(s.properties.date.anyOf.map((x) => x.type), ['string', 'null']);
  const rep = s.properties.repeat.anyOf.find((x) => x.type === 'object');
  assert.equal(rep.additionalProperties, false);
  assert.ok(!s.properties.repeat.anyOf.find((x) => x.type === 'null').properties);
});

test('OpenAI: transcripción con español y vocabulario, y reintento básico si no acepta las pistas', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, form: opts.body, auth: opts.headers.Authorization });
    return calls.length === 1 ? json(400, { error: { message: 'unknown param' } }) : json(200, { text: 'Recuérdame comprar pan' });
  };
  const text = await cloud.transcribeOpenAI(new ArrayBuffer(8), 'sk-1', fetchImpl);
  assert.equal(text, 'Recuérdame comprar pan');
  assert.equal(calls[0].url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(calls[0].auth, 'Bearer sk-1');
  assert.equal(calls[0].form.get('model'), 'gpt-transcribe');
  assert.deepEqual(calls[0].form.getAll('languages[]'), ['es']);
  assert.ok(calls[0].form.getAll('keywords[]').includes('recuérdame'));
  assert.equal(calls[1].form.get('prompt'), null);
});

test('OpenAI: errores claros', async () => {
  await assert.rejects(cloud.transcribeOpenAI(new ArrayBuffer(8), 'x', async () => json(401, {})), /clave API no es válida/);
  await assert.rejects(cloud.understandOpenAI('hola', 'x', null, NOW, async () => json(429, {})), /sin saldo/);
});

test('OpenAI: entiende una orden con la API Responses', async () => {
  let body;
  const fetchImpl = async (url, opts) => {
    body = JSON.parse(opts.body);
    return json(200, { output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: ANSWER }] }] });
  };
  const r = await cloud.understandOpenAI('recuérdame mañana a las 9 llamar al dentista', 'sk', null, NOW, fetchImpl);
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.text.format.type, 'json_schema');
  assert.equal(body.input[body.input.length - 1].content, 'recuérdame mañana a las 9 llamar al dentista');
  assert.equal(r.start, '2026-12-04T09:00');
  assert.equal(r.source, 'ai');
});

test('Anthropic: salida JSON, respaldo ante rechazos y rechazo sin resultado', async () => {
  let req;
  const client = { beta: { messages: { create: async (r) => { req = r; return { stop_reason: 'end_turn', content: [{ type: 'text', text: ANSWER }] }; } } } };
  const r = await cloud.understandAnthropic('recuérdame mañana a las 9 llamar al dentista', 'k', null, NOW, { client });
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.fallbacks, 'default');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.messages[0].role, 'user');
  assert.equal(r.title, 'Llamar al dentista');

  await cloud.understandAnthropic('x', 'k', 'claude-haiku-5-5', NOW, { client });
  assert.equal(req.fallbacks, undefined);

  const refusing = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  assert.equal(await cloud.understandAnthropic('x', 'k', null, NOW, { client: refusing }), null);
});

test('se descarta la transcripción que solo repite la pista', () => {
  assert.ok(vocab.echoesPrompt('Tarea, cita, evento, hábito, nota, calendario.'));
  assert.ok(!vocab.echoesPrompt('Recuérdame mañana llamar a mamá'));
});

test('preparar la voz: recorta silencios y sube el volumen', () => {
  const rate = 16000;
  const s = new Float32Array(rate * 3); // 1 s silencio, 1 s voz baja, 1 s silencio
  for (let i = rate; i < rate * 2; i++) s[i] = 0.05 * Math.sin((2 * Math.PI * 300 * i) / rate);
  for (let i = 0; i < s.length; i++) s[i] += (Math.random() - 0.5) * 0.002;
  const out = wav.prepare(s, rate);
  assert.ok(out.length < rate * 1.8 && out.length > rate, `longitud ${out.length}`);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak > 0.3, `pico ${peak}`);
  assert.equal(wav.prepare(new Float32Array(rate), rate), null);
});

test('al bajar de 48 a 16 kHz se filtran los agudos que no caben', () => {
  const s = new Float32Array(4800);
  for (let i = 0; i < s.length; i++) s[i] = i % 2 ? 1 : -1; // 24 kHz: no cabe en 16 kHz
  const out = wav.resample(s, 48000, 16000);
  assert.equal(out.length, 1600);
  assert.ok(Math.max(...out.map(Math.abs)) < 0.4);
});
