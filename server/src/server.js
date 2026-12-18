/*
 * Servidor de Alex para el HomeLab.
 *
 *   GET  /api/health          estado (sin sesión)
 *   POST /api/login           { username, password, code, device } → { token }
 *   POST /api/setup/start     { username, password } → { setupId, secret, uri }   solo si no hay ningún usuario
 *   POST /api/setup/finish    { setupId, code, device } → { token }              crea el primer usuario y abre sesión
 *   POST /api/logout
 *   GET  /api/me              usuario y recuento de datos
 *   POST /api/sync            { cursor, changes: [{ kind, item }] } → { cursor, changes, more, applied, kinds }
 *                             kind: task | event | note | calendar; `kinds` dice qué tipos guarda este servidor
 *   GET|POST|DELETE /api/inbox/token   ver, crear (o renovar) y anular el token del buzón
 *
 *   POST /api/inbox           buzón para otras apps: JSON o iCal (.ics) → crea tareas y eventos
 *   POST /api/inbox/ics       igual, pero siempre iCal
 *
 * Todas las rutas salvo health, login y el buzón necesitan "Authorization: Bearer <token de sesión>".
 * El buzón usa su propio token ("Authorization: Bearer alex_…" o "?token=alex_…"), que solo sirve para añadir.
 */
const http = require('http');
const https = require('https');
const config = require('./config');
const store = require('./db');
const { Auth } = require('./auth');
const { ensureCert } = require('./tls');
const inbox = require('./shared/inbox');
const pkg = require('../package.json');

const MAX_BODY = 8 * 1024 * 1024;
const MAX_INBOX_BODY = 1024 * 1024;

function createApp(db) {
  const auth = new Auth(db);

  function send(res, status, body) {
    const json = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=31536000',
    });
    res.end(json);
  }

  function readText(req, max = MAX_BODY) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > max) { reject(Object.assign(new Error('Demasiado grande'), { status: 413 })); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')));
      req.on('error', reject);
    });
  }

  async function readJson(req) {
    const raw = await readText(req);
    if (!raw) return {};
    try { return JSON.parse(raw); } catch (_) { throw Object.assign(new Error('JSON no válido'), { status: 400 }); }
  }

  /** Buzón: lo recibido se guarda como un cambio más, así llega a todos los dispositivos al sincronizar. */
  async function receive(req, res, url, ip, format) {
    const token = bearer(req) || url.searchParams.get('token');
    const who = auth.checkInboxToken(token, ip);
    if (who.error === 'locked') return send(res, 429, { error: 'locked', message: 'Demasiados intentos. Prueba más tarde.' });
    if (who.error) return send(res, 401, { error: 'unauthorized', message: 'Token del buzón no válido.' });
    const body = await readText(req, MAX_INBOX_BODY);
    const { items, errors } = inbox.parseBody(body, { contentType: req.headers['content-type'] || '', format });
    if (!items.length) return send(res, 400, { error: 'invalid', message: errors[0] || 'Nada que añadir', errors });
    const now = new Date().toISOString();
    db.push(who.userId, items.map((it) => ({ kind: it.kind, item: inbox.buildItem(it, { now }) })));
    return send(res, 200, {
      ok: true,
      added: items.map((it) => ({ type: it.kind, id: it.id, title: it.data.title })),
      ...(errors.length ? { errors } : {}),
    });
  }

  const bearer = (req) => (/^Bearer\s+(.+)$/i.exec(req.headers.authorization || '') || [])[1];

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    const route = `${req.method} ${url.pathname}`;
    const ip = req.socket.remoteAddress || '';
    try {
      if (route === 'GET /api/health') {
        return send(res, 200, { ok: true, name: 'alex-server', version: pkg.version, kinds: store.KINDS, ready: db.q.userCount.get().n > 0 });
      }
      if (route === 'POST /api/login') {
        const body = await readJson(req);
        const r = auth.login(body, ip);
        if (r.error) return send(res, r.error === 'locked' ? 429 : 401, r);
        return send(res, 200, r);
      }

      if (route === 'POST /api/setup/start' || route === 'POST /api/setup/finish') {
        const body = await readJson(req);
        let r;
        try {
          r = route.endsWith('start') ? auth.beginSetup(body, ip) : auth.finishSetup({ ...body, device: body.device }, ip);
        } catch (err) { return send(res, 400, { error: 'invalid', message: err.message }); }
        if (r.error) return send(res, { closed: 409, locked: 429, expired: 410, invalid: 401 }[r.error] || 400, r);
        return send(res, 200, r);
      }

      if (route === 'POST /api/inbox') return await receive(req, res, url, ip);
      if (route === 'POST /api/inbox/ics') return await receive(req, res, url, ip, 'ics');

      const token = bearer(req);
      const user = auth.check(token);
      if (!user) return send(res, 401, { error: 'unauthorized', message: 'Sesión no válida o caducada.' });

      if (route === 'POST /api/logout') { auth.logout(token); return send(res, 200, { ok: true }); }
      if (route === 'GET /api/me') {
        const counts = Object.fromEntries(db.q.counts.all(user.id).map((r) => [r.kind, r.n]));
        return send(res, 200, { username: user.username, counts, cursor: db.q.maxSeq.get(user.id).seq });
      }
      if (route === 'POST /api/sync') {
        const body = await readJson(req);
        const changes = Array.isArray(body.changes) ? body.changes.slice(0, 5000) : [];
        const applied = changes.length ? db.push(user.id, changes) : 0;
        const out = db.pull(user.id, Number(body.cursor) || 0);
        return send(res, 200, { ...out, applied, kinds: store.KINDS, serverTime: new Date().toISOString() });
      }
      if (url.pathname === '/api/inbox/token') {
        if (req.method === 'POST') return send(res, 200, { token: auth.createInboxToken(user.id) });
        if (req.method === 'DELETE') { db.q.deleteInboxToken.run(user.id); return send(res, 200, { ok: true }); }
        if (req.method === 'GET') {
          const t = db.q.inboxToken.get(user.id);
          return send(res, 200, { active: !!t, createdAt: t ? t.created_at : null, lastUsedAt: t ? t.last_used_at : null });
        }
      }
      return send(res, 404, { error: 'not_found' });
    } catch (err) {
      return send(res, err.status || 500, { error: 'error', message: err.status ? err.message : 'Error interno' });
    }
  };
}

function start() {
  const db = store.open(config.dbFile);
  const handler = createApp(db);
  let server;
  let fingerprint = null;
  if (config.tls) {
    const tls = ensureCert(config.certDir, config.hostnames);
    fingerprint = tls.fingerprint;
    server = https.createServer({ cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2' }, handler);
  } else {
    server = http.createServer(handler);
  }
  setInterval(() => db.q.purgeSessions.run(new Date().toISOString()), 3600000).unref();
  server.listen(config.port, config.host, () => {
    console.log(`Alex server ${pkg.version} escuchando en ${config.tls ? 'https' : 'http'}://${config.host}:${config.port}`);
    if (fingerprint) console.log(`Huella del certificado (compruébala en la app al conectar):\n  ${fingerprint}`);
    if (db.q.userCount.get().n === 0) console.log('Aún no hay usuarios. Crea el primero desde la app (Ajustes › Tus datos) o con:\n  docker exec -it -u node alex-server node src/cli.js create-user <usuario>');
  });
  const stop = () => server.close(() => { db.close(); process.exit(0); });
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

if (require.main === module) start();

module.exports = { createApp };
