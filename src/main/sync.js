/*
 * Sincronización con el servidor de Alex del HomeLab.
 *
 * - El servidor usa HTTPS con certificado autofirmado: la primera vez se muestra su huella
 *   (la misma que imprime el servidor al arrancar) y se guarda; después solo se acepta ese certificado.
 * - Se inicia sesión con usuario, contraseña y código TOTP. El token de sesión se guarda cifrado
 *   con el almacén seguro de Windows (safeStorage).
 * - Cada sincronización envía lo cambiado aquí desde la última vez y recibe lo cambiado en otros
 *   dispositivos. Si los dos han cambiado lo mismo, gana el cambio más reciente.
 */
const http = require('http');
const https = require('https');
const os = require('os');
const { safeStorage } = require('electron');
const qrcode = require('qrcode-generator');

const INTERVAL_MS = 2 * 60 * 1000;
const DEBOUNCE_MS = 3000;

function request(baseUrl, path, { method = 'GET', body, token, fingerprint } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(path, baseUrl); } catch (_) { reject(new Error('Dirección del servidor no válida')); return; }
    const lib = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : null;
    if (!lib) { reject(new Error('La dirección debe empezar por https://')); return; }
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    let seen = null;
    const req = lib.request(url, {
      method,
      agent: false,
      rejectUnauthorized: false, // certificado autofirmado: se valida por su huella
      timeout: 15000,
      headers: {
        Accept: 'application/json',
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (_) { /* nada */ }
        resolve({ status: res.statusCode, body: json, fingerprint: seen });
      });
    });
    req.on('socket', (s) => {
      if (!s.getPeerCertificate) return;
      s.once('secureConnect', () => {
        seen = s.getPeerCertificate().fingerprint256 || null;
        if (fingerprint && seen !== fingerprint) {
          req.destroy(new Error('El certificado del servidor ha cambiado. Por seguridad no se envían datos; vuelve a conectar desde Ajustes.'));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('El servidor no responde')));
    req.on('error', (err) => reject(new Error(friendly(err))));
    if (data) req.write(data);
    req.end();
  });
}

function friendly(err) {
  if (err.code === 'ECONNREFUSED') return 'No hay nada escuchando en esa dirección y puerto';
  if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') return 'No se encuentra el servidor (revisa el nombre o la IP)';
  if (err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH') return 'No se llega al servidor desde esta red';
  return err.message || String(err);
}

class Sync {
  constructor(store, onStatus) {
    this.store = store;
    this.onStatus = onStatus;
    this.running = false;
    this.timer = null;
    this.debounce = null;
    this.applying = false;
  }

  get cfg() { return this.store.settings.sync || {}; }

  setCfg(patch) { this.store.setSettings({ sync: patch }); this.onStatus(this.status()); }

  status() {
    const c = this.cfg;
    return {
      mode: this.mode(), connected: !!(c.enabled && c.tokenEnc) && this.mode() === 'sync', serverUrl: c.serverUrl || '', username: c.username || '',
      fingerprint: c.fingerprint || '', lastSyncAt: c.lastSyncAt || null, lastError: c.lastError || null, running: this.running,
    };
  }

  /** 'local': solo este dispositivo, Alex no se conecta a ningún servidor. 'sync': con el servidor. */
  mode() { return this.store.settings.dataMode === 'local' ? 'local' : 'sync'; }

  ensureSyncMode() {
    if (this.mode() === 'local') throw new Error('Alex está en modo «Solo este dispositivo». Cámbialo en Ajustes › Tus datos para conectar con un servidor.');
  }

  token() {
    const enc = this.cfg.tokenEnc;
    if (!enc) return null;
    try {
      return safeStorage.isEncryptionAvailable() && enc.startsWith('enc:')
        ? safeStorage.decryptString(Buffer.from(enc.slice(4), 'base64'))
        : enc.startsWith('raw:') ? enc.slice(4) : null;
    } catch (_) { return null; }
  }

  start() {
    this.store.on('change', () => {
      if (this.applying || !this.status().connected) return;
      clearTimeout(this.debounce);
      this.debounce = setTimeout(() => this.run(), DEBOUNCE_MS);
    });
    this.timer = setInterval(() => this.run(), INTERVAL_MS);
    setTimeout(() => this.run(), 4000);
  }

  /** Paso 1: comprobar que en esa dirección hay un servidor de Alex y obtener la huella de su certificado. */
  async check(serverUrl) {
    this.ensureSyncMode();
    const url = normalizeServerUrl(serverUrl);
    const r = await request(url, '/api/health');
    if (r.status !== 200 || r.body.name !== 'alex-server') throw new Error('En esa dirección no hay un servidor de Alex');
    return { serverUrl: url, fingerprint: r.fingerprint, ready: r.body.ready, version: r.body.version };
  }

  /** Paso 2: iniciar sesión, fijando la huella comprobada en el paso 1. */
  async login({ serverUrl, fingerprint, username, password, code }) {
    this.ensureSyncMode();
    const url = normalizeServerUrl(serverUrl);
    const r = await request(url, '/api/login', {
      method: 'POST', fingerprint: fingerprint || undefined,
      body: { username, password, code, device: `Alex en ${os.hostname()}` },
    });
    if (r.status !== 200) throw new Error((r.body && r.body.message) || `Error ${r.status}`);
    await this.connected(url, fingerprint || r.fingerprint || '', r.body);
    return this.status();
  }

  /** Guarda la sesión recién abierta (token cifrado) y hace la primera sincronización. */
  async connected(url, fingerprint, session) {
    const tokenEnc = safeStorage.isEncryptionAvailable()
      ? `enc:${safeStorage.encryptString(session.token).toString('base64')}`
      : `raw:${session.token}`;
    // al conectar (también al pasar de «solo este dispositivo» a sincronizar) se envía todo lo local y se recibe todo lo del servidor
    this.setCfg({ enabled: true, serverUrl: url, fingerprint, username: session.username, tokenEnc, cursor: 0, lastPushAt: '', notesSynced: false, calendarsSynced: false, lastError: null });
    await this.run();
  }

  /** Primer usuario (servidor sin usuarios): usuario y contraseña → clave TOTP, que aún no se guarda en el servidor. */
  async setupStart({ serverUrl, fingerprint, username, password }) {
    this.ensureSyncMode();
    const url = normalizeServerUrl(serverUrl);
    const r = await request(url, '/api/setup/start', { method: 'POST', fingerprint: fingerprint || undefined, body: { username, password } });
    if (r.status !== 200) throw new Error((r.body && r.body.message) || `Error ${r.status}`);
    const { setupId, secret, uri } = r.body;
    return { setupId, secret, uri, qr: qrDataUrl(uri) };
  }

  /** Confirma con un código del autenticador: el servidor crea el usuario y abre sesión. */
  async setupFinish({ serverUrl, fingerprint, setupId, code }) {
    this.ensureSyncMode();
    const url = normalizeServerUrl(serverUrl);
    const r = await request(url, '/api/setup/finish', {
      method: 'POST', fingerprint: fingerprint || undefined,
      body: { setupId, code, device: `Alex en ${os.hostname()}` },
    });
    if (r.status !== 200) throw new Error((r.body && r.body.message) || `Error ${r.status}`);
    await this.connected(url, fingerprint || r.fingerprint || '', r.body);
    return this.status();
  }

  /** Cambia entre «solo este dispositivo» y «sincronizar». Los datos locales no se tocan. */
  async setMode(mode) {
    if (mode !== 'local' && mode !== 'sync') throw new Error('Modo no válido');
    if (mode === 'local' && this.status().connected) await this.logout();
    this.store.setSettings({ dataMode: mode });
    this.onStatus(this.status());
    return this.status();
  }

  async logout() {
    const token = this.token();
    if (token) { try { await request(this.cfg.serverUrl, '/api/logout', { method: 'POST', token, fingerprint: this.cfg.fingerprint }); } catch (_) { /* da igual */ } }
    this.setCfg({ enabled: false, tokenEnc: '', cursor: 0, lastPushAt: '', lastError: null });
  }

  async run() {
    if (this.running || !this.status().connected) return;
    const token = this.token();
    if (!token) { this.setCfg({ lastError: 'Vuelve a iniciar sesión en el servidor' }); return; }
    this.running = true;
    this.onStatus(this.status());
    try {
      const startedAt = new Date().toISOString();
      const since = this.cfg.lastPushAt || '';
      const changes = [];
      // los avisos ya mostrados son de cada equipo: no se envían
      const strip = ({ notifiedFor, notified, ...rest }) => rest;
      for (const t of this.store.data.tasks) if (!since || t.updatedAt > since) changes.push({ kind: 'task', item: strip(t) });
      for (const e of this.store.data.events) if (!since || e.updatedAt > since) changes.push({ kind: 'event', item: strip(e) });
      // un servidor antiguo no guarda notas: se reenvían todas hasta que uno las acepte
      const notesSince = this.cfg.notesSynced ? since : '';
      for (const n of this.store.data.notes) if (!notesSince || n.updatedAt > notesSince) changes.push({ kind: 'note', item: n });

      // igual con los calendarios propios
      const calSince = this.cfg.calendarsSynced ? since : '';
      for (const c of this.store.data.calendars) if (!calSince || c.updatedAt > calSince) changes.push({ kind: 'calendar', item: c });

      let cursor = this.cfg.cursor || 0;
      let first = true;
      let more = true;
      let notesSynced = false;
      let calendarsSynced = false;
      while (more) {
        const r = await request(this.cfg.serverUrl, '/api/sync', {
          method: 'POST', token, fingerprint: this.cfg.fingerprint, body: { cursor, changes: first ? changes : [] },
        });
        if (r.status === 401) throw Object.assign(new Error('La sesión ha caducado: vuelve a iniciar sesión'), { auth: true });
        if (r.status !== 200) throw new Error((r.body && r.body.message) || `Error ${r.status}`);
        first = false;
        if (Array.isArray(r.body.kinds) && r.body.kinds.includes('note')) notesSynced = true;
        if (Array.isArray(r.body.kinds) && r.body.kinds.includes('calendar')) calendarsSynced = true;
        this.applying = true;
        try { this.store.applyRemote(r.body.changes || []); } finally { this.applying = false; }
        cursor = r.body.cursor;
        more = !!r.body.more;
      }
      this.setCfg({ cursor, notesSynced, calendarsSynced, lastPushAt: startedAt, lastSyncAt: new Date().toISOString(), lastError: null });
    } catch (err) {
      this.setCfg({ lastError: err.message, ...(err.auth ? { tokenEnc: '' } : {}) });
    } finally {
      this.running = false;
      this.onStatus(this.status());
    }
  }
}

/** Código QR (SVG como data URL) para añadir la cuenta en el autenticador. */
function qrDataUrl(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return `data:image/svg+xml;base64,${Buffer.from(qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true })).toString('base64')}`;
}

function normalizeServerUrl(u) {
  let s = String(u || '').trim();
  if (!s) throw new Error('Escribe la dirección del servidor');
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const url = new URL(s);
  if (!url.port && url.protocol === 'https:') url.port = '8443';
  return url.origin;
}

module.exports = { Sync, request, normalizeServerUrl };
