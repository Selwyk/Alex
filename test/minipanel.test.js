const test = require('node:test');
const assert = require('node:assert/strict');
const mp = require('../src/shared/minipanel');

const at = (h, m = 0) => new Date(2026, 11, 16, h, m);
const occ = (title, s, e, extra = {}) => ({ event: { title, allDay: false, ...extra }, start: s, end: e });
const bucket = (t) => t.bucket;

test('resumen: tareas de hoy y vencidas, y el próximo evento', () => {
  const tasks = [
    { id: 'a', due: '2026-12-16T09:00', bucket: 'today' },
    { id: 'b', due: '2026-12-15', bucket: 'overdue' },
    { id: 'c', due: '2026-12-20', bucket: 'week' },
    { id: 'd', due: null, bucket: 'nodate' },
  ];
  const occurrences = [occ('Reunión', at(10), at(11)), occ('Comida', at(14), at(15))];
  const s = mp.summarize({ tasks, occurrences, now: at(8), bucket });
  assert.deepEqual(s.tasks.map((t) => t.id), ['b', 'a']);
  assert.equal(s.overdue, 1);
  assert.equal(s.next.title, 'Reunión');
  assert.equal(s.next.live, false);
});

test('resumen: un evento en curso pasa por delante y los de todo el día no cuentan como próximo', () => {
  const occurrences = [occ('Cumple', at(0), at(23), { allDay: true }), occ('Reunión', at(10), at(11)), occ('Comida', at(14), at(15))];
  const s = mp.summarize({ tasks: [], occurrences, now: at(10, 30), bucket });
  assert.equal(s.next.title, 'Reunión');
  assert.equal(s.next.live, true);
  const late = mp.summarize({ tasks: [], occurrences, now: at(16), bucket });
  assert.equal(late.next, null, 'ya no queda nada por delante');
  assert.equal(late.events.length, 3);
});

test('tamaño: compacto fijo y extendido entre un mínimo y un máximo', () => {
  assert.deepEqual(mp.sizeFor(false, 999), mp.COMPACT);
  assert.equal(mp.sizeFor(true, 20).height, mp.MIN_EXT_H);
  assert.equal(mp.sizeFor(true, 5000).height, mp.MAX_EXT_H);
  assert.equal(mp.sizeFor(true, 300).height, 300);
});

test('colocación: arriba a la derecha por defecto, dentro de la pantalla y subiendo si no cabe', () => {
  const wa = { x: 0, y: 0, width: 1536, height: 824 };
  const first = mp.place(null, mp.COMPACT, wa);
  assert.deepEqual(first, { x: 1536 - 276 - 24, y: 24, width: 276, height: 44 });
  const low = mp.place({ x: 1200, y: 800 }, { width: 290, height: 350 }, wa);
  assert.equal(low.y, 824 - 350, 'sube lo justo para caber');
  const out = mp.place({ x: 5000, y: -50 }, mp.COMPACT, wa);
  assert.ok(out.x <= wa.width - 80 && out.y === 0, 'siempre queda a mano para arrastrarlo');
});

test('tema del mini panel: oscuro por defecto aunque Alex sea claro', () => {
  const claro = { id: 'claro', base: 'light' };
  const oceano = { id: 'oceano', base: 'dark' };
  assert.equal(mp.themeFor('oscuro', claro), 'lima');
  assert.equal(mp.themeFor('oscuro', oceano), 'oceano', 'si Alex ya es oscuro, conserva su tema');
  assert.equal(mp.themeFor('claro', oceano), 'claro');
  assert.equal(mp.themeFor('claro', claro), 'claro');
  assert.equal(mp.themeFor('igual', claro), 'claro');
});
