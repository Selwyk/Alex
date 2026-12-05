/*
 * Servidor de Alex para el HomeLab.
 *
 *   GET  /api/health          estado (sin sesión)
 *   POST /api/login           { username, password, code, device } → { token }
 *   POST /api/logout
 *   GET  /api/me              usuario y recuento de datos
 *   POST /api/sync            { cursor, changes: [{ kind, item }] } → { cursor, changes, more, applied, kinds }
 *                             kind: task | event | note; `kinds` dice qué tipos guarda este servidor
 *
 * Todas las rutas salvo health y login necesitan "Authorization: Bearer <token>".
 */
const http = require('http');
const https = require('https');
const config = require('./config');
const store = require('./db');
const { Auth } = require('./auth');
const { ensureCert } = require('./tls');
const pkg = require('../package.json');

const MAX_BODY = 8 * 1024 * 1024;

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

  function readJson(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { reject(Object.assign(new Error('Demasiado grande'), { status: 413 })); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (_) { reject(Object.assign(new Error('JSON no válido'), { status: 400 })); }
      });
      req.on('error', reject);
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
    if (db.q.userCount.get().n === 0) console.log('Aún no hay usuarios. Crea uno con:\n  docker exec -it -u node alex-server node src/cli.js create-user <usuario>');
  });
  const stop = () => server.close(() => { db.close(); process.exit(0); });
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

if (require.main === module) start();

module.exports = { createApp };
