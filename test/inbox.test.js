const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const inbox = require('../src/shared/inbox');
const ics = require('../src/shared/ics');
const { Store } = require('../src/main/store');
const { Inbox, isPrivateAddress } = require('../src/main/inbox');

test('JSON: tarea, evento y varios a la vez', () => {
  let r = inbox.parseBody('{"title":"Llamar al dentista","due":"2026-12-10 09:00"}');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].kind, 'task');
  assert.equal(r.items[0].data.due, '2026-12-10T09:00');
  assert.equal(r.items[0].data.remind, true);

  r = inbox.parseBody(JSON.stringify({ type: 'evento', title: 'Cena', start: '2026-12-12T21:00', end: '2026-12-12T23:00', location: 'Casa' }));
  assert.equal(r.items[0].kind, 'event');
  assert.deepEqual([r.items[0].data.start, r.items[0].data.end, r.items[0].data.allDay], ['2026-12-12T21:00', '2026-12-12T23:00', false]);

  r = inbox.parseBody(JSON.stringify({ tasks: [{ title: 'A' }], events: [{ title: 'B', start: '2026-12-25' }] }));
  assert.deepEqual(r.items.map((i) => i.kind), ['task', 'event']);
  assert.equal(r.items[1].data.allDay, true);

  r = inbox.parseBody(JSON.stringify([{ title: 'ok' }, { title: '' }, { type: 'otro', title: 'x' }, { title: 'mal', due: 'mañana' }]));
  assert.equal(r.items.length, 1);
  assert.equal(r.errors.length, 3);

  assert.equal(inbox.parseBody('hola').items.length, 0);
});

test('fechas con zona horaria se pasan a la hora local', () => {
  const d = new Date(Date.UTC(2026, 11, 10, 8, 0));
  const local = `2026-12-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`;
  assert.equal(inbox.toLocal('2026-12-10T08:00:00Z'), local);
  assert.equal(inbox.toLocal('2026-12-10T08:00:00.000Z'), local);
  assert.equal(inbox.toLocal('2026-12-10'), '2026-12-10');
  assert.equal(inbox.toLocal('10/12/2026'), null);
});

test('el mismo uid da siempre el mismo id', () => {
  const a = inbox.parseBody('{"title":"x","uid":"abc"}').items[0].id;
  const b = inbox.parseBody('{"title":"y","uid":"abc"}').items[0].id;
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(inbox.parseBody('{"title":"x"}').items[0].id, inbox.parseBody('{"title":"x"}').items[0].id);
});

test('repeticiones en JSON (rrule o regla de Alex)', () => {
  let r = inbox.parseBody('{"title":"Gimnasio","start":"2026-12-07T19:00","rrule":"FREQ=WEEKLY;BYDAY=MO,WE"}');
  assert.deepEqual(r.items[0].data.recurrence, { freq: 'weekly', interval: 1, byWeekday: [1, 3] });
  r = inbox.parseBody('{"title":"Pagar","due":"2026-12-31","recurrence":{"freq":"monthly","byMonthDay":[-1]}}');
  assert.deepEqual(r.items[0].data.recurrence, { freq: 'monthly', interval: 1, byMonthDay: [-1] });
});

const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:ev-1', 'DTSTART:20261210T100000', 'DTEND:20261210T110000', 'SUMMARY:Revisión coche', 'LOCATION:Taller', 'END:VEVENT',
  'BEGIN:VTODO', 'UID:td-1', 'DUE:20261212T180000', 'SUMMARY:Pagar seguro', 'PRIORITY:1', 'END:VTODO',
  'BEGIN:VTODO', 'UID:td-2', 'SUMMARY:Hecha', 'STATUS:COMPLETED', 'END:VTODO',
  'BEGIN:VTODO', 'UID:td-3', 'SUMMARY:Cancelada', 'STATUS:CANCELLED', 'END:VTODO',
  'END:VCALENDAR',
].join('\r\n');

test('iCal: VEVENT → eventos y VTODO → tareas', () => {
  const todos = ics.parseTodos(ICS);
  assert.equal(todos.length, 2);
  assert.deepEqual(todos[0], { uid: 'td-1', title: 'Pagar seguro', due: '2026-12-12T18:00', notes: '', priority: 2, done: false, recurrence: null });
  assert.equal(todos[1].done, true);

  const r = inbox.parseBody(ICS);
  assert.deepEqual(r.items.map((i) => [i.kind, i.data.title]), [['event', 'Revisión coche'], ['task', 'Pagar seguro'], ['task', 'Hecha']]);
  assert.equal(r.items[0].id, inbox.idFromUid('ev-1'));
  assert.equal(inbox.parseBody('{"a":1}', { format: 'ics' }).items.length, 0);
});

test('el servidor usa una copia idéntica de los módulos compartidos', () => {
  for (const f of ['dateutil.js', 'ics.js', 'inbox.js']) {
    const a = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', f), 'utf8');
    const b = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'shared', f), 'utf8');
    assert.equal(a, b, `server/src/shared/${f} está desactualizado: cópialo de src/shared/${f}`);
  }
});

test('direcciones de la red de casa', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:192.168.1.20', '10.0.0.5', '172.20.1.1', 'fd12:3456::1']) assert.ok(isPrivateAddress(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '2a00:1450::1', '']) assert.ok(!isPrivateAddress(a), a);
});

function fakeSync() {
  return { status: () => ({ mode: 'local', connected: false }), token: () => null };
}

test('buzón local: desactivado por defecto, con token y sin duplicar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alex-'));
  const store = new Store(dir);
  store.setSettings({ dataMode: 'local' });
  const received = [];
  const box = new Inbox(store, fakeSync(), { onReceived: (saved) => received.push(...saved) });
  await box.apply();
  assert.equal(store.settings.inbox.enabled, false);
  assert.equal(box.status().local.running, false);

  const port = 20000 + Math.floor(Math.random() * 20000);
  let st = await box.setLocal({ enabled: true, port });
  assert.equal(st.local.running, true, st.local.error || '');
  assert.equal(st.local.scope, 'pc');
  const token = st.local.token;
  assert.match(token, /^alex_/);
  assert.equal(st.local.icsUrl, `http://127.0.0.1:${port}/api/inbox/ics`);

  try {
    const post = (p, body, headers = {}) => fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', body, headers });
    assert.equal((await post('/api/inbox', '{"title":"x"}')).status, 401);
    assert.equal((await post('/api/inbox', '{"title":"x"}', { Authorization: 'Bearer alex_malo' })).status, 401);

    let res = await post('/api/inbox', '{"title":"Comprar pan","due":"2026-12-10"}', { Authorization: `Bearer ${token}` });
    assert.equal(res.status, 200);
    assert.equal(store.snapshot().tasks.find((t) => t.title === 'Comprar pan').due, '2026-12-10');

    res = await post(`/api/inbox/ics?token=${token}`, ICS, { 'Content-Type': 'text/calendar' });
    assert.equal(res.status, 200);
    res = await post(`/api/inbox/ics?token=${token}`, ICS.replace('Revisión coche', 'Revisión del coche'));
    assert.equal(res.status, 200);
    const evs = store.snapshot().events.filter((e) => e.title.startsWith('Revisión'));
    assert.equal(evs.length, 1, 'el mismo UID no se duplica');
    assert.equal(evs[0].title, 'Revisión del coche');
    assert.equal(store.snapshot().tasks.find((t) => t.title === 'Hecha').done, true);
    assert.ok(received.length >= 4);
    assert.ok(store.settings.inbox.lastReceivedAt);

    // token nuevo: el anterior deja de valer
    st = await box.regenerateLocal();
    assert.notEqual(st.local.token, token);
    assert.equal((await post(`/api/inbox?token=${token}`, '{"title":"x"}')).status, 401);
  } finally {
    await box.setLocal({ enabled: false });
  }
  assert.equal(box.status().local.running, false);

  // en modo «sincronizar» el buzón local no se abre aunque estuviera activado
  store.setSettings({ dataMode: 'sync', inbox: { enabled: true } });
  await box.apply();
  assert.equal(box.listening, null);
  store.save(true);
});

test('subtareas: "parent" en JSON y RELATED-TO en iCal enlazan con la tarea padre', () => {
  const j = inbox.parseBody(JSON.stringify({ type: 'task', uid: 'h', title: 'Hija', parent: 'p' }), { contentType: 'application/json' });
  assert.equal(j.items[0].data.parentId, inbox.idFromUid('p'));
  const i = inbox.parseBody('BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:h2\nSUMMARY:Hija\nRELATED-TO:p\nEND:VTODO\nEND:VCALENDAR', { format: 'ics' });
  assert.equal(i.items[0].data.parentId, inbox.idFromUid('p'));
});
