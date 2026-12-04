const test = require('node:test');
const assert = require('node:assert/strict');
const prompt = require('../src/main/ai/prompt');
const wav = require('../src/shared/wav');

const NOW = new Date(2026, 11, 3, 23, 15); // jueves

test('convierte la respuesta del modelo al formato de Alex', () => {
  const r = prompt.toResult('{"kind":"event","title":"Cine con Ana","date":"2026-12-05","time":"19:30","endTime":null,"repeat":null}', NOW);
  assert.equal(r.kind, 'event');
  assert.equal(r.start, '2026-12-05T19:30');
  assert.equal(r.end, '2026-12-05T20:30');
  assert.equal(r.source, 'ai');
  assert.match(r.summary, /Cine con Ana/);
});

test('acepta texto alrededor del JSON y repeticiones semanales sin fecha', () => {
  const r = prompt.toResult('Aquí tienes: {"kind":"task","title":"Sacar la basura","date":null,"time":"21:00","endTime":null,"repeat":{"freq":"weekly","interval":1,"weekdays":[1,4],"count":null,"until":null}}', NOW);
  assert.deepEqual(r.recurrence, { freq: 'weekly', interval: 1, byWeekday: [1, 4] });
  assert.equal(r.start, '2026-12-03T21:00'); // hoy es jueves y es el primero de la serie
});

test('rechaza respuestas sin título o mal formadas', () => {
  assert.equal(prompt.toResult('no sé', NOW), null);
  assert.equal(prompt.toResult('{"kind":"task","title":""}', NOW), null);
  const r = prompt.toResult({ kind: 'task', title: 'X', date: '2026-13-45', time: '25:00', repeat: { freq: 'nope' } }, NOW);
  assert.equal(r.start, null);
  assert.equal(r.recurrence, null);
});

test('el prompt incluye la fecha de hoy y ejemplos', () => {
  const m = prompt.messages('pon algo', NOW);
  assert.match(m[0].content, /jueves 2026-12-03/);
  assert.equal(m[m.length - 1].content, 'pon algo');
});

test('WAV de 16 bits con cabecera correcta', () => {
  const buf = wav.encode(new Float32Array([0, 1, -1, 0.5]), 16000);
  const v = new DataView(buf);
  assert.equal(buf.byteLength, 44 + 8);
  assert.equal(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)), 'RIFF');
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getInt16(46, true), 32767);
  assert.equal(v.getInt16(48, true), -32768);
  assert.equal(wav.resample(new Float32Array(48), 48000, 16000).length, 16);
});

test('el modelo puede pedir "el último viernes de cada mes" o "el último día"', () => {
  let r = prompt.toResult({ kind: 'task', title: 'Facturas', date: null, time: null, endTime: null, repeat: { freq: 'monthly', interval: 1, weekdays: [5], setPos: -1 } }, NOW);
  assert.deepEqual(r.recurrence, { freq: 'monthly', interval: 1, byWeekday: [5], bySetPos: -1 });
  assert.equal(r.start, '2026-12-25');
  r = prompt.toResult({ kind: 'task', title: 'Gastos', date: null, time: null, endTime: null, repeat: { freq: 'monthly', monthDay: -1 } }, NOW);
  assert.deepEqual(r.recurrence.byMonthDay, [-1]);
  assert.equal(r.start, '2026-12-31');
});
