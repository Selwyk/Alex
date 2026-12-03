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
  const r = s.toggleTask(t.id);
  assert.equal(r.done, false);
  assert.equal(r.due, '2026-12-05T08:00');
  assert.equal(r.completions, 1);
});

test('la última repetición cierra la tarea', () => {
  const s = tmpStore();
  const t = s.create('task', { title: 'Fisio', due: '2026-12-07', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1], count: 2 } });
  let r = s.toggleTask(t.id);
  assert.equal(r.due, '2026-12-14');
  r = s.toggleTask(t.id);
  assert.equal(r.done, true);
});

test('guarda en disco y vuelve a cargar', () => {
  const s = tmpStore();
  s.create('event', { title: 'Reunión', start: '2026-12-07T08:00' });
  s.save(true);
  const again = new Store(s.dir);
  assert.equal(again.snapshot().events[0].title, 'Reunión');
  assert.equal(again.data.deviceId, s.data.deviceId);
});
