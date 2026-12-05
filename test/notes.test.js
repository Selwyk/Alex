const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');
const notes = require('../src/shared/notes');

function tmpStore() {
  return new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'alex-')));
}

test('crea, edita y borra notas', () => {
  const s = tmpStore();
  const n = s.create('note', { text: 'Tornillos M4\nTacos del 6', color: 'rosa' });
  assert.equal(n.title, '', 'una nota puede no tener título');
  assert.equal(n.color, 'rosa');
  assert.equal(notes.label(n), 'Tornillos M4');
  s.update('note', n.id, { title: 'Ferretería ', color: 'inventado' });
  const again = s.snapshot().notes[0];
  assert.equal(again.title, 'Ferretería ', 'el título no se recorta mientras se escribe en el post-it');
  assert.equal(again.color, 'amarillo', 'un color desconocido vuelve al de siempre');
  s.remove('note', n.id);
  assert.equal(s.snapshot().notes.length, 0);
  s.restore('note', n.id);
  assert.equal(s.snapshot().notes.length, 1);
});

test('el post-it es de cada equipo: no cambia la nota ni se sincroniza', () => {
  const s = tmpStore();
  const n = s.create('note', { text: 'Hola' });
  const before = s.data.notes[0].updatedAt;
  let changes = 0;
  s.on('change', () => { changes += 1; });
  s.setSticky(n.id, { open: true, x: 100.4, y: -20, width: 260, height: 'mucho', onTop: 0 });
  assert.deepEqual(s.sticky(n.id), { open: true, onTop: false, x: 100, y: -20, width: 260 });
  assert.equal(s.data.notes[0].updatedAt, before);
  assert.equal(changes, 0, 'mover un post-it no lanza una sincronización');
  s.save(true);
  assert.equal(new Store(s.dir).sticky(n.id).x, 100);
});

test('las notas llegan de otros dispositivos', () => {
  const s = tmpStore();
  s.applyRemote([{ kind: 'note', item: { id: 'n1', title: 'Del móvil', text: '', color: 'azul', updatedAt: '2026-12-04T10:00:00.000Z', deletedAt: null } }]);
  assert.equal(s.snapshot().notes[0].title, 'Del móvil');
});

test('órdenes de nota y post-it', () => {
  assert.deepEqual(notes.parseCommand('nota: comprar tornillos'), { text: 'Comprar tornillos', sticky: false });
  assert.deepEqual(notes.parseCommand('Alex, apunta una nota que diga la clave del wifi está en el router'), { text: 'La clave del wifi está en el router', sticky: false });
  assert.deepEqual(notes.parseCommand('post-it: llamar a Marta'), { text: 'Llamar a Marta', sticky: true });
  assert.deepEqual(notes.parseCommand('pon una nota en el escritorio con el número de pedido 1234'), { text: 'El número de pedido 1234', sticky: true });
  assert.equal(notes.parseCommand('anota comprar pan mañana'), null, '«anota» sin «nota» sigue siendo una tarea');
  assert.equal(notes.parseCommand('notas de la reunión'), null);
  assert.equal(notes.parseCommand('recuérdame tomar nota del pedido'), null);
});
