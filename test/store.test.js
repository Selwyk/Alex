const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alex-'));
  return new Store(dir);
}

test('crea, edita y borra con marca (para sincronizar)', () => {
  const s = tmpStore();
  const t = s.create('task', { title: '  Comprar pan ', due: '2026-12-04' });
  assert.equal(t.title, 'Comprar pan');
  assert.match(t.id, /^[0-9a-f-]{36}$/);
  s.update('task', t.id, { title: 'Comprar pan integral' });
  assert.equal(s.snapshot().tasks[0].title, 'Comprar pan integral');
  s.remove('task', t.id);
  assert.equal(s.snapshot().tasks.length, 0);
  assert.ok(s.data.tasks[0].deletedAt, 'el borrado queda marcado');
  s.restore('task', t.id);
  assert.equal(s.snapshot().tasks.length, 1);
});

test('completar una tarea que se repite la pasa a la siguiente fecha', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Pastilla', due: '2026-12-04T08:00', remind: true, recurrence: { freq: 'daily', interval: 1 } });
  const r = s.toggleTask(t.id, new Date(2026, 11, 4, 9, 0));
  assert.equal(r.done, false);
  assert.equal(r.due, '2026-12-05T08:00');
  assert.equal(r.completions, 1);
});

test('«desde que se completa»: la siguiente es hoy + intervalo, no la fecha prevista', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Regar', due: '2026-12-01T08:00', recurrence: { freq: 'weekly', interval: 2, from: 'completion' } });
  const r = s.toggleTask(t.id, new Date(2026, 11, 7, 10, 0));
  assert.equal(r.due, '2026-12-21T08:00');
  assert.equal(r.recurrence.from, 'completion');
  const u = s.create('task', { title: 'Filtro', due: '2026-12-01', recurrence: { freq: 'monthly', interval: 1 } });
  assert.equal(s.toggleTask(u.id, new Date(2026, 11, 7, 10, 0)).due, '2027-01-01', 'por defecto cuenta desde la fecha prevista');
});

test('«desde que se completa» respeta el número de veces', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'X', due: '2026-12-01', recurrence: { freq: 'daily', interval: 3, from: 'completion', count: 2 } });
  const r = s.toggleTask(t.id, new Date(2026, 11, 7, 10, 0));
  assert.equal(r.due, '2026-12-10');
  assert.equal(s.toggleTask(t.id, new Date(2026, 11, 10, 10, 0)).done, true);
});

test('la última repetición cierra la tarea', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Fisio', due: '2026-12-07', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1], count: 2 } });
  let r = s.toggleTask(t.id, new Date(2026, 11, 7, 10, 0));
  assert.equal(r.due, '2026-12-14');
  r = s.toggleTask(t.id, new Date(2026, 11, 14, 10, 0));
  assert.equal(r.done, true);
});

test('una tarea periódica atrasada salta a la siguiente fecha a partir de mañana', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Regar', due: '2026-12-01T09:00', recurrence: { freq: 'daily', interval: 1 } });
  const r = s.toggleTask(t.id, new Date(2026, 11, 4, 12, 0));
  assert.equal(r.due, '2026-12-05T09:00');
  assert.equal(r.completions, 1);
});

test('completar antes de tiempo pasa a la siguiente después de su fecha', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Basura', due: '2026-12-07T21:00', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1] } });
  const r = s.toggleTask(t.id, new Date(2026, 11, 4, 12, 0));
  assert.equal(r.due, '2026-12-14T21:00');
});

test('saltar esta vez no cuenta como hecha y descuenta las repeticiones', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Fichar', due: '2026-12-04T09:00', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5], count: 3 } });
  let r = s.skipTask(t.id, new Date(2026, 11, 4, 8, 0));
  assert.equal(r.due, '2026-12-07T09:00');
  assert.equal(r.completions || 0, 0);
  assert.equal(r.recurrence.count, 2);
  r = s.toggleTask(t.id, new Date(2026, 11, 7, 10, 0));
  assert.equal(r.due, '2026-12-08T09:00');
  r = s.toggleTask(t.id, new Date(2026, 11, 8, 10, 0));
  assert.equal(r.done, true);
  assert.equal(s.skipTask(t.id), null, 'una tarea terminada no se salta');
});

test('el último día de cada mes', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Gastos', due: '2027-01-31', recurrence: { freq: 'monthly', interval: 1, byMonthDay: [-1] } });
  const r = s.toggleTask(t.id, new Date(2027, 0, 31, 10, 0));
  assert.equal(r.due, '2027-02-28');
});

test('guarda en disco y vuelve a cargar', () => {
  const s = tmpStore();
  s.create('event', { title: 'Reunión', start: '2026-12-07T08:00' });
  s.save(true);
  const again = new Store(s.dir);
  assert.equal(again.snapshot().events[0].title, 'Reunión');
  assert.equal(again.data.deviceId, s.data.deviceId);
});
