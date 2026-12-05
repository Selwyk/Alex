const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const store = require('../src/db');
const totp = require('../src/totp');
const { Auth } = require('../src/auth');
const { createApp } = require('../src/server');

test('TOTP: vectores del RFC 6238 (SHA-1)', () => {
  const secret = totp.base32Encode(Buffer.from('12345678901234567890'));
  // RFC 6238, T = 59 s → 94287082 (8 dígitos) → 287082 con 6
  assert.equal(totp.codeAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(totp.codeAt(secret, Math.floor(1111111109 / 30)), '081804');
});

async function withServer(fn) {
  const db = store.open(':memory:');
  const auth = new Auth(db);
  const { secret } = auth.createUser('victor', 'contraseña-larga');
  const server = http.createServer(createApp(db));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try { await fn({ call, secret, db }); } finally { server.close(); db.close(); }
}

test('login exige contraseña y código, y el código no se puede reutilizar', () => withServer(async ({ call, secret }) => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  const code = totp.codeAt(secret, totp.currentStep());
  assert.equal((await call('POST', '/api/login', { username: 'victor', password: 'mal', code })).status, 401);
  assert.equal((await call('POST', '/api/login', { username: 'victor', password: 'contraseña-larga', code: '000000' })).status, 401);
  const ok = await call('POST', '/api/login', { username: 'victor', password: 'contraseña-larga', code });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  const again = await call('POST', '/api/login', { username: 'victor', password: 'contraseña-larga', code });
  assert.equal(again.status, 401, 'el mismo código no vale dos veces');
  const me = await call('GET', '/api/me', null, ok.body.token);
  assert.equal(me.body.username, 'victor');
  await call('POST', '/api/logout', null, ok.body.token);
  assert.equal((await call('GET', '/api/me', null, ok.body.token)).status, 401);
}));

test('bloquea tras varios intentos fallidos', () => withServer(async ({ call }) => {
  for (let i = 0; i < 5; i++) await call('POST', '/api/login', { username: 'victor', password: 'x', code: '123456' });
  const r = await call('POST', '/api/login', { username: 'victor', password: 'x', code: '123456' });
  assert.equal(r.status, 429);
}));

test('sincroniza entre dos dispositivos y gana el último cambio', () => withServer(async ({ call, db }) => {
  const user = db.q.userByName.get('victor');
  // sesiones directas para no gastar códigos TOTP
  const auth = new Auth(db);
  const tok = () => {
    const crypto = require('crypto');
    const t = crypto.randomBytes(16).toString('hex');
    db.q.insertSession.run(crypto.createHash('sha256').update(t).digest('hex'), user.id, 'test', new Date().toISOString(), new Date(Date.now() + 86400000).toISOString(), new Date().toISOString());
    return t;
  };
  void auth;
  const pc = tok();
  const movil = tok();
  const task = { id: 't1', title: 'Comprar pan', updatedAt: '2026-12-03T10:00:00.000Z', deletedAt: null, deviceId: 'pc' };
  let r = await call('POST', '/api/sync', { cursor: 0, changes: [{ kind: 'task', item: task }] }, pc);
  assert.equal(r.body.applied, 1);
  const pcCursor = r.body.cursor;

  r = await call('POST', '/api/sync', { cursor: 0, changes: [] }, movil);
  assert.equal(r.body.changes.length, 1);
  assert.equal(r.body.changes[0].item.title, 'Comprar pan');

  // el móvil edita después; el PC manda una versión más antigua que no debe ganar
  await call('POST', '/api/sync', { cursor: r.body.cursor, changes: [{ kind: 'task', item: { ...task, title: 'Comprar pan integral', updatedAt: '2026-12-03T11:00:00.000Z', deviceId: 'movil' } }] }, movil);
  r = await call('POST', '/api/sync', { cursor: pcCursor, changes: [{ kind: 'task', item: { ...task, title: 'Viejo', updatedAt: '2026-12-03T10:30:00.000Z' } }] }, pc);
  assert.equal(r.body.applied, 0);
  assert.equal(r.body.changes.at(-1).item.title, 'Comprar pan integral');

  // notas: también se guardan, y el servidor dice qué tipos acepta
  const note = { id: 'n1', title: 'Ideas', text: 'Pintar el salón', color: 'lima', updatedAt: '2026-12-03T12:00:00.000Z', deletedAt: null, deviceId: 'pc' };
  r = await call('POST', '/api/sync', { cursor: 0, changes: [{ kind: 'note', item: note }] }, pc);
  assert.equal(r.body.applied, 1);
  assert.ok(r.body.kinds.includes('note'));
  r = await call('POST', '/api/sync', { cursor: 0, changes: [] }, movil);
  assert.equal(r.body.changes.find((c) => c.kind === 'note').item.text, 'Pintar el salón');

  // las tareas periódicas viajan con su regla tal cual
  const periodic = { id: 't2', title: 'Revisar gastos', due: '2026-12-31', recurrence: { freq: 'monthly', interval: 1, byMonthDay: [-1] }, completions: 2, updatedAt: '2026-12-04T10:00:00.000Z', deletedAt: null, deviceId: 'pc' };
  r = await call('POST', '/api/sync', { cursor: 0, changes: [{ kind: 'task', item: periodic }] }, pc);
  r = await call('POST', '/api/sync', { cursor: 0, changes: [] }, movil);
  assert.deepEqual(r.body.changes.find((c) => c.item.id === 't2').item, periodic);

  // datos no válidos se ignoran
  r = await call('POST', '/api/sync', { cursor: 0, changes: [{ kind: 'otro', item: task }, { kind: 'task', item: { id: 5 } }] }, pc);
  assert.equal(r.body.applied, 0);
}));
