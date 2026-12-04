const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../src/shared/parser');
const { occurrences } = require('../src/shared/recurrence');

// Jueves 3 de diciembre de 2026, 23:15
const NOW = new Date(2026, 11, 3, 23, 15);
const p = (s) => parse(s, NOW);

test('recordatorio de mañana con hora en palabras', () => {
  const r = p('Alex, recuérdame mañana a las nueve llamar al dentista');
  assert.equal(r.kind, 'task');
  assert.equal(r.title, 'Llamar al dentista');
  assert.equal(r.start, '2026-12-04T09:00');
  assert.equal(r.remind, true);
});

test('reunión semanal durante cuatro semanas', () => {
  const r = p('Alex, pon una reunión el próximo lunes a las ocho, que se repita los lunes durante cuatro semanas');
  assert.equal(r.kind, 'event');
  assert.equal(r.title, 'Reunión');
  assert.equal(r.start, '2026-12-07T08:00');
  assert.equal(r.end, '2026-12-07T09:00');
  assert.deepEqual(r.recurrence.byWeekday, [1]);
  assert.equal(r.recurrence.freq, 'weekly');
  const occ = occurrences(r.start, r.recurrence, new Date(2026, 0, 1), new Date(2028, 0, 1));
  assert.deepEqual(occ.map((d) => d.getDate()), [7, 14, 21, 28]);
});

test('rango horario', () => {
  const r = p('reunión con Marta el viernes de 10 a 11:30');
  assert.equal(r.title, 'Reunión con Marta');
  assert.equal(r.start, '2026-12-04T10:00');
  assert.equal(r.end, '2026-12-04T11:30');
});

test('dentro de unos minutos', () => {
  const r = p('recuérdame en 20 minutos sacar la ropa');
  assert.equal(r.start, '2026-12-03T23:35');
  assert.equal(r.title, 'Sacar la ropa');
});

test('tarea sin fecha', () => {
  const r = p('tengo que comprar pan');
  assert.equal(r.kind, 'task');
  assert.equal(r.title, 'Comprar pan');
  assert.equal(r.start, null);
});

test('fecha con mes y hora de la tarde', () => {
  const r = p('cita con el médico el 15 de diciembre a las cinco y media de la tarde');
  assert.equal(r.kind, 'event');
  assert.equal(r.title, 'Cita con el médico');
  assert.equal(r.start, '2026-12-15T17:30');
});

test('tarea diaria', () => {
  const r = p('recuérdame todos los días a las 8 tomar la pastilla');
  assert.equal(r.title, 'Tomar la pastilla');
  assert.equal(r.recurrence.freq, 'daily');
  assert.equal(r.start, '2026-12-04T08:00');
});

test('varios días de la semana con fecha final', () => {
  const r = p('clase de inglés cada martes y jueves a las 19:00 hasta el 31 de enero');
  assert.deepEqual(r.recurrence.byWeekday, [2, 4]);
  assert.equal(r.recurrence.until, '2027-01-31');
  assert.equal(r.start, '2026-12-08T19:00');
});

test('de lunes a viernes', () => {
  const r = p('gimnasio de lunes a viernes a las 7 de la mañana');
  assert.deepEqual(r.recurrence.byWeekday, [1, 2, 3, 4, 5]);
  assert.equal(r.start, '2026-12-04T07:00');
});

test('número de veces', () => {
  const r = p('pon una cita de fisio cada miércoles a las 18:00, 3 veces');
  assert.equal(r.kind, 'event');
  assert.equal(r.recurrence.count, 3);
  const occ = occurrences(r.start, r.recurrence, new Date(2026, 0, 1), new Date(2028, 0, 1));
  assert.equal(occ.length, 3);
});

test('pasado mañana por la noche', () => {
  const r = p('cena con amigos pasado mañana a las nueve de la noche');
  assert.equal(r.start, '2026-12-05T21:00');
  assert.equal(r.kind, 'event');
});

test('mensual', () => {
  const r = p('pagar el alquiler el día 1 cada mes');
  assert.equal(r.title, 'Pagar el alquiler');
  assert.equal(r.recurrence.freq, 'monthly');
  assert.equal(r.start, '2027-01-01');
});

// ---------------------------------------------------------------- tareas periódicas

test('todos los días laborables', () => {
  const r = p('todos los días laborables a las 8 revisar el correo');
  assert.equal(r.title, 'Revisar el correo');
  assert.deepEqual(r.recurrence.byWeekday, [1, 2, 3, 4, 5]);
  assert.equal(r.start, '2026-12-04T08:00');
});

test('todos los lunes a las 9', () => {
  const r = p('recuérdame todos los lunes a las 9 sacar la basura');
  assert.equal(r.kind, 'task');
  assert.equal(r.title, 'Sacar la basura');
  assert.deepEqual(r.recurrence, { freq: 'weekly', interval: 1, byWeekday: [1] });
  assert.equal(r.start, '2026-12-07T09:00');
});

test('todas las mañanas, por las tardes', () => {
  let r = p('todas las mañanas tomar vitaminas');
  assert.equal(r.title, 'Tomar vitaminas');
  assert.equal(r.recurrence.freq, 'daily');
  assert.equal(r.start, '2026-12-04T09:00');
  r = p('los martes por las tardes clase de guitarra');
  assert.deepEqual(r.recurrence.byWeekday, [2]);
  assert.equal(r.start, '2026-12-08T17:00');
});

test('tarea diaria y quincenal', () => {
  let r = p('tarea diaria: meditar');
  assert.equal(r.title, 'Meditar');
  assert.equal(r.recurrence.freq, 'daily');
  r = p('quincenalmente cortarme el pelo');
  assert.equal(r.recurrence.freq, 'weekly');
  assert.equal(r.recurrence.interval, 2);
  r = p('escribir en mi diario');
  assert.equal(r.recurrence, null, '"diario" como nombre no es una repetición');
});

test('los lunes cada dos semanas', () => {
  const r = p('los lunes cada dos semanas a las 10 limpiar el coche');
  assert.deepEqual(r.recurrence, { freq: 'weekly', interval: 2, byWeekday: [1] });
  assert.equal(r.title, 'Limpiar el coche');
});

test('el último día de cada mes', () => {
  const r = p('el último día de cada mes revisar gastos');
  assert.equal(r.title, 'Revisar gastos');
  assert.deepEqual(r.recurrence.byMonthDay, [-1]);
  assert.equal(r.start, '2026-12-31');
  const occ = occurrences(r.start, r.recurrence, new Date(2026, 0, 1), new Date(2027, 2, 31)).map((d) => d.getDate());
  assert.deepEqual(occ, [31, 31, 28, 31]);
});

test('el primer lunes y el último viernes de cada mes', () => {
  let r = p('el primer lunes de cada mes a las 20 reunión de vecinos');
  assert.equal(r.kind, 'event');
  assert.equal(r.title, 'Reunión de vecinos');
  assert.deepEqual(r.recurrence, { freq: 'monthly', interval: 1, byWeekday: [1], bySetPos: 1 });
  assert.equal(r.start, '2026-12-07T20:00');
  let occ = occurrences(r.start, r.recurrence, new Date(2026, 0, 1), new Date(2027, 2, 31)).map((d) => d.getDate());
  assert.deepEqual(occ, [7, 4, 1, 1]);
  assert.match(r.summary, /el primer lunes de cada mes/);

  r = p('el último viernes de cada mes cerrar facturas');
  assert.equal(r.title, 'Cerrar facturas');
  assert.equal(r.recurrence.bySetPos, -1);
  assert.equal(r.start, '2026-12-25');
  occ = occurrences(r.start, r.recurrence, new Date(2026, 0, 1), new Date(2027, 1, 28)).map((d) => d.getDate());
  assert.deepEqual(occ, [25, 29, 26]);
});
