/*
 * Buzón para otras apps (atajos del móvil, Home Assistant, n8n, scripts…).
 *
 * - Con servidor (modo «sincronizar»): el buzón vive en el servidor del HomeLab (/api/inbox). Aquí solo se
 *   crea o anula su token y se guarda cifrado para poder mostrarlo en Ajustes.
 * - Solo este dispositivo: Alex abre un pequeño servidor HTTP en este PC. Está DESACTIVADO por defecto.
 *   Al activarlo se genera un token y se elige quién puede llegar:
 *     'pc'  → solo este PC (escucha en 127.0.0.1)
 *     'lan' → la red de casa (se rechaza cualquier dirección que no sea de red local)
 *   Va sin HTTPS (no hay certificado en el PC), por eso por defecto es «solo este PC».
 */
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { safeStorage } = require('electron'); // sin Electron (pruebas) el token se guarda sin cifrar
const inbox = require('../shared/inbox');
const { request } = require('./sync');

const MAX_BODY = 1024 * 1024;
const MAX_FAILS = 10;
const LOCK_MS = 15 * 60 * 1000;

function encrypt(token) {
  if (!token) return '';
  return safeStorage && safeStorage.isEncryptionAvailable() ? `enc:${safeStorage.encryptString(token).toString('base64')}` : `raw:${token}`;
}

function decrypt(enc) {
  if (!enc) return null;
  try {
    if (enc.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(enc.slice(4), 'base64'));
    if (enc.startsWith('raw:')) return enc.slice(4);
  } catch (_) { /* clave de otro usuario de Windows */ }
  return null;
}

const newToken = () => `alex_${crypto.randomBytes(24).toString('base64url')}`;

/** ¿Dirección de la red de casa (o del propio PC)? */
function isPrivateAddress(addr) {
  const a = String(addr || '').replace(/^::ffff:/i, '');
  if (a === '::1' || a.startsWith('127.')) return true;
  if (/^10\./.test(a) || /^192\.168\./.test(a) || /^169\.254\./.test(a)) return true;
  const m = /^172\.(\d+)\./.exec(a);
  if (m && +m[1] >= 16 && +m[1] <= 31) return true;
  return /^f[cd][0-9a-f]{2}:/i.test(a) || /^fe80:/i.test(a);
}

/** IPv4 de este PC en la red local (para mostrar la dirección a otros dispositivos). */
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal && isPrivateAddress(n.address)) return n.address;
  }
  return null;
}

function sameToken(a, b) {
  if (!a || !b) return false;
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

class Inbox {
  constructor(store, sync, { onStatus, onReceived } = {}) {
    this.store = store;
    this.sync = sync;
    this.onStatus = onStatus || (() => {});
    this.onReceived = onReceived || (() => {});
    this.server = null;
    this.listening = null; // { host, port }
    this.error = null;
    this.fails = new Map();
  }

  get cfg() { return this.store.settings.inbox || {}; }

  setCfg(patch) { this.store.setSettings({ inbox: patch }); }

  shouldRun() { return this.store.settings.dataMode === 'local' && !!this.cfg.enabled && !!decrypt(this.cfg.tokenEnc); }

  // ------------------------------------------------------------------ estado para Ajustes
  status() {
    const c = this.cfg;
    const sync = this.sync.status();
    const out = { mode: sync.mode, lastReceivedAt: c.lastReceivedAt || null };
    if (sync.mode === 'sync') {
      const token = decrypt(c.serverTokenEnc);
      out.server = {
        connected: sync.connected,
        token,
        url: sync.serverUrl ? `${sync.serverUrl}/api/inbox` : null,
        icsUrl: sync.serverUrl ? `${sync.serverUrl}/api/inbox/ics` : null,
      };
    } else {
      const port = this.listening ? this.listening.port : c.port;
      const host = c.scope === 'lan' ? lanAddress() || 'IP-de-este-PC' : '127.0.0.1';
      out.local = {
        enabled: !!c.enabled,
        running: !!this.listening,
        scope: c.scope === 'lan' ? 'lan' : 'pc',
        port: c.port,
        token: c.enabled ? decrypt(c.tokenEnc) : null,
        url: `http://${host}:${port}/api/inbox`,
        icsUrl: `http://${host}:${port}/api/inbox/ics`,
        error: this.error,
      };
    }
    return out;
  }

  emit() { this.onStatus(this.status()); }

  // ------------------------------------------------------------------ modo local
  /** Arranca, para o reinicia el servidor local según los ajustes. */
  async apply() {
    const want = this.shouldRun();
    const host = this.cfg.scope === 'lan' ? '0.0.0.0' : '127.0.0.1';
    const port = this.cfg.port || 8765;
    if (this.listening && (!want || this.listening.host !== host || this.listening.port !== port)) await this.stop();
    if (want && !this.listening) await this.listen(host, port);
    this.emit();
  }

  listen(host, port) {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.requestTimeout = 15000;
      server.once('error', (err) => {
        this.error = err.code === 'EADDRINUSE' ? `El puerto ${port} ya está en uso: elige otro` : err.message;
        this.listening = null;
        resolve();
      });
      server.listen(port, host, () => {
        this.server = server;
        this.listening = { host, port };
        this.error = null;
        resolve();
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      const s = this.server;
      this.server = null;
      this.listening = null;
      if (!s) { resolve(); return; }
      s.close(() => resolve());
      if (s.closeAllConnections) s.closeAllConnections();
    });
  }

  send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  }

  handle(req, res) {
    const ip = req.socket.remoteAddress || '';
    if (!isPrivateAddress(ip)) { req.destroy(); return; } // nunca se atiende a nada de fuera de casa
    const url = new URL(req.url, 'http://x');
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/health') return this.send(res, 200, { ok: true, name: 'alex-inbox' });
    if (route !== 'POST /api/inbox' && route !== 'POST /api/inbox/ics') return this.send(res, 404, { error: 'not_found' });

    const f = this.fails.get(ip);
    if (f && f.until > Date.now()) return this.send(res, 429, { error: 'locked', message: 'Demasiados intentos. Prueba más tarde.' });
    const given = (/^Bearer\s+(.+)$/i.exec(req.headers.authorization || '') || [])[1] || url.searchParams.get('token');
    if (!sameToken(given, decrypt(this.cfg.tokenEnc))) {
      const n = (f && !f.until ? f.n : 0) + 1; // tras un bloqueo se vuelve a contar desde cero
      this.fails.set(ip, { n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
      return this.send(res, 401, { error: 'unauthorized', message: 'Token del buzón no válido.' });
    }
    this.fails.delete(ip);

    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { this.send(res, 413, { error: 'too_large' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) return;
      const body = Buffer.concat(chunks).toString('utf8').replace(/^﻿/, '');
      const { items, errors } = inbox.parseBody(body, { contentType: req.headers['content-type'] || '', format: url.pathname.endsWith('/ics') ? 'ics' : undefined });
      if (!items.length) { this.send(res, 400, { error: 'invalid', message: errors[0] || 'Nada que añadir', errors }); return; }
      const saved = this.store.receive(items);
      this.setCfg({ lastReceivedAt: new Date().toISOString() });
      this.onReceived(saved, items);
      this.send(res, 200, { ok: true, added: items.map((it) => ({ type: it.kind, id: it.id, title: it.data.title })), ...(errors.length ? { errors } : {}) });
    });
  }

  /** Activar o desactivar el buzón local, y cambiar quién llega o el puerto. */
  async setLocal({ enabled, scope, port } = {}) {
    const patch = {};
    if (scope === 'pc' || scope === 'lan') patch.scope = scope;
    if (port != null) {
      const p = parseInt(port, 10);
      if (!(p >= 1024 && p <= 65535)) throw new Error('El puerto debe estar entre 1024 y 65535');
      patch.port = p;
    }
    if (enabled != null) {
      patch.enabled = !!enabled;
      if (enabled && !decrypt(this.cfg.tokenEnc)) patch.tokenEnc = encrypt(newToken());
    }
    this.setCfg(patch);
    await this.apply();
    return this.status();
  }

  /** Token nuevo para el buzón local: el anterior deja de funcionar. */
  async regenerateLocal() {
    this.setCfg({ tokenEnc: encrypt(newToken()) });
    await this.apply();
    return this.status();
  }

  // ------------------------------------------------------------------ servidor del HomeLab
  async serverCall(method) {
    const st = this.sync.status();
    if (st.mode !== 'sync' || !st.connected) throw new Error('Conecta primero con tu servidor en Ajustes › Tus datos.');
    const token = this.sync.token();
    if (!token) throw new Error('Vuelve a iniciar sesión en el servidor');
    const r = await request(st.serverUrl, '/api/inbox/token', { method, token, fingerprint: st.fingerprint });
    if (r.status === 404) throw new Error('Tu servidor es de una versión anterior: actualízalo para usar el buzón.');
    if (r.status !== 200) throw new Error((r.body && r.body.message) || `Error ${r.status}`);
    return r.body;
  }

  /** Crea (o renueva) el token del buzón del servidor y lo guarda cifrado para mostrarlo. */
  async createServerToken() {
    const { token } = await this.serverCall('POST');
    this.setCfg({ serverTokenEnc: encrypt(token) });
    this.emit();
    return this.status();
  }

  async revokeServerToken() {
    await this.serverCall('DELETE');
    this.setCfg({ serverTokenEnc: '' });
    this.emit();
    return this.status();
  }
}

module.exports = { Inbox, isPrivateAddress, sameToken };
