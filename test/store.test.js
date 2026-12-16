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

test('subtareas: el padre no se cierra hasta cerrar todas las hijas', () => {
  const s = tmpStore();
  const p = s.create('task', { title: 'Mudanza' });
  const a = s.create('task', { title: 'Cajas', parentId: p.id });
  const b = s.create('task', { title: 'Furgoneta', parentId: p.id });
  assert.equal(a.parentId, p.id);
  const r = s.toggleTask(p.id);
  assert.equal(r.blocked, 'subtasks');
  assert.equal(r.pending, 2);
  assert.equal(s.update('task', p.id, { done: true }).done, false, 'tampoco por update directo');
  s.toggleTask(a.id);
  assert.equal(s.toggleTask(p.id).blocked, 'subtasks');
  s.toggleTask(b.id);
  assert.equal(s.toggleTask(p.id).done, true);
  // reabrir una hija reabre al padre
  s.toggleTask(a.id);
  assert.equal(s.data.tasks.find((x) => x.id === p.id).done, false);
});

test('subtareas: un solo nivel, padre válido, borrado en cascada y deshacer', () => {
  const s = tmpStore();
  const p = s.create('task', { title: 'Padre' });
  const c = s.create('task', { title: 'Hija', parentId: p.id });
  assert.equal(s.create('task', { title: 'Nieta', parentId: c.id }).parentId, null, 'no hay subtareas de subtareas');
  assert.equal(s.create('task', { title: 'Huérfana', parentId: 'no-existe' }).parentId, null);
  assert.equal(s.update('task', p.id, { parentId: c.id }).parentId, null, 'un padre con hijas no pasa a ser hija');
  s.remove('task', p.id);
  assert.equal(s.snapshot().tasks.filter((t) => t.title !== 'Nieta' && t.title !== 'Huérfana').length, 0, 'se borran también las hijas');
  s.restore('task', p.id);
  assert.equal(s.snapshot().tasks.filter((t) => t.parentId === p.id).length, 1, 'deshacer recupera las hijas');
});

test('subtareas: crear una hija reabre al padre hecho; llegan por el buzón', () => {
  const s = tmpStore();
  const p = s.create('task', { title: 'Padre' });
  s.toggleTask(p.id);
  s.create('task', { title: 'Nueva hija', parentId: p.id });
  assert.equal(s.data.tasks.find((x) => x.id === p.id).done, false);
  const inbox = require('../src/shared/inbox');
  const { items } = inbox.parseBody(JSON.stringify([{ type: 'task', uid: 'h1', title: 'Hija', parent: 'p1' }, { type: 'task', uid: 'p1', title: 'Madre' }]), { contentType: 'application/json' });
  s.receive(items);
  const madre = s.data.tasks.find((x) => x.title === 'Madre');
  assert.equal(s.data.tasks.find((x) => x.title === 'Hija').parentId, madre.id);
});

test('calendarios propios: eventos asignados; al borrar uno sus eventos vuelven al de Alex', () => {
  const s = tmpStore();
  const c = s.create('calendar', { name: '  Trabajo ', color: '#ffb454' });
  assert.equal(c.name, 'Trabajo');
  assert.equal(s.create('calendar', { name: 'X', color: 'rojo' }).color, '#7cc4ff', 'color no válido: se usa el de por defecto');
  const e = s.create('event', { title: 'Reunión', start: '2026-12-17T10:00', calendarId: c.id });
  const libre = s.create('event', { title: 'Cena', start: '2026-12-17T21:00', calendarId: 'own' });
  assert.equal(e.calendarId, c.id);
  assert.equal(libre.calendarId, null);
  assert.equal(s.snapshot().calendars.length, 2);
  s.remove('calendar', c.id);
  assert.equal(s.snapshot().calendars.length, 1);
  assert.equal(s.data.events.find((x) => x.id === e.id).calendarId, null);
  // los cambios remotos de calendarios se aplican
  s.applyRemote([{ kind: 'calendar', item: { id: 'r1', name: 'Familia', color: '#112233', updatedAt: '2030-01-01T00:00:00.000Z', deletedAt: null } }]);
  assert.ok(s.snapshot().calendars.some((x) => x.name === 'Familia'));
});
