/* Contraseñas (scrypt), sesiones y freno a intentos fallidos. */
const crypto = require('crypto');
const totp = require('./totp');

const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const SETUP_MS = 15 * 60 * 1000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function checkPassword(password, stored) {
  const [alg, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const got = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, got);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

class Auth {
  constructor(store) {
    this.store = store;
    this.fails = new Map(); // clave (ip|usuario) → { n, until }
    this.setup = null; // registro del primer usuario en curso
  }

  validateNewUser(username, password) {
    if (!/^[\w.@-]{3,40}$/.test(username || '')) throw new Error('Usuario no válido (3-40 letras, números, . _ - @)');
    if (String(password || '').length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres');
    if (this.store.q.userByName.get(username)) throw new Error('Ese usuario ya existe');
  }

  createUser(username, password, secret = totp.generateSecret()) {
    this.validateNewUser(username, password);
    this.store.q.insertUser.run(username, hashPassword(password), secret, new Date().toISOString());
    return { secret, uri: totp.otpauthUri(secret, username) };
  }

  /*
   * Primer usuario desde la app (sin consola). Solo mientras no exista ningún usuario.
   * Paso 1: se valida usuario y contraseña y se genera la clave TOTP, que de momento solo vive en memoria.
   * Paso 2: con un código válido de esa clave se crea el usuario y se abre sesión. Así la cuenta
   * nunca queda con una clave que su dueño no haya podido añadir a su autenticador.
   */
  beginSetup({ username, password } = {}, ip = '') {
    const key = `${ip}|setup`;
    if (this.store.q.userCount.get().n > 0) return { error: 'closed', message: 'Este servidor ya tiene un usuario.' };
    if (this.locked(key)) return { error: 'locked', message: 'Demasiados intentos. Prueba más tarde.' };
    this.validateNewUser(username, password);
    const secret = totp.generateSecret();
    const id = crypto.randomBytes(18).toString('base64url');
    this.setup = { id, username, passHash: hashPassword(password), secret, until: Date.now() + SETUP_MS };
    return { setupId: id, secret, uri: totp.otpauthUri(secret, username), username };
  }

  finishSetup({ setupId, code, device } = {}, ip = '') {
    const key = `${ip}|setup`;
    if (this.store.q.userCount.get().n > 0) return { error: 'closed', message: 'Este servidor ya tiene un usuario.' };
    if (this.locked(key)) return { error: 'locked', message: 'Demasiados intentos. Prueba más tarde.' };
    const s = this.setup;
    if (!s || s.until < Date.now() || s.id !== setupId) return { error: 'expired', message: 'El registro ha caducado: vuelve a empezar.' };
    const step = totp.verify(s.secret, code);
    if (step == null) {
      this.fail(key);
      return { error: 'invalid', message: 'El código no es correcto. Comprueba que has añadido la clave en tu autenticador.' };
    }
    this.store.q.insertUser.run(s.username, s.passHash, s.secret, new Date().toISOString());
    const user = this.store.q.userByName.get(s.username);
    this.store.q.setTotpStep.run(step, user.id); // este código ya está gastado
    this.setup = null;
    this.fails.delete(key);
    return this.newSession(user, device);
  }

  newSession(user, device) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
    this.store.q.insertSession.run(sha256(token), user.id, String(device || '').slice(0, 80), now.toISOString(), expires.toISOString(), now.toISOString());
    return { token, expiresAt: expires.toISOString(), username: user.username };
  }

  locked(key) {
    const f = this.fails.get(key);
    return f && f.until && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0;
  }

  fail(key) {
    const f = this.fails.get(key) || { n: 0, until: 0 };
    f.n += 1;
    if (f.n >= MAX_FAILS) { f.until = Date.now() + LOCK_MS; f.n = 0; }
    this.fails.set(key, f);
  }

  /** Comprueba usuario + contraseña + código TOTP y crea una sesión. */
  login({ username, password, code, device }, ip = '') {
    const key = `${ip}|${String(username || '').toLowerCase()}`;
    const mins = this.locked(key) || this.locked(`${ip}|*`);
    if (mins) return { error: 'locked', message: `Demasiados intentos. Prueba dentro de ${mins} min.` };
    const user = this.store.q.userByName.get(String(username || ''));
    const okPass = user ? checkPassword(password, user.pass_hash) : (hashPassword('x'), false); // mismo tiempo exista o no
    const step = okPass ? totp.verify(user.totp_secret, code) : null;
    if (!okPass || step == null || step <= user.totp_last_step) {
      this.fail(key);
      this.fail(`${ip}|*`);
      return { error: 'invalid', message: 'Usuario, contraseña o código incorrectos.' };
    }
    this.fails.delete(key);
    this.store.q.setTotpStep.run(step, user.id); // un código solo sirve una vez
    return this.newSession(user, device);
  }

  /** Token → usuario (renueva la caducidad de forma deslizante al usarse). */
  check(token) {
    if (!token) return null;
    const s = this.store.q.session.get(sha256(token));
    if (!s || s.expires_at < new Date().toISOString()) return null;
    this.store.q.touchSession.run(new Date().toISOString(), s.token_hash);
    return this.store.q.userById.get(s.user_id);
  }

  /*
   * Token del buzón: una clave personal (una por usuario) para que otras apps envíen tareas y eventos.
   * Solo sirve para añadir; no da acceso a leer nada. Se guarda solo su hash; crear uno nuevo anula el anterior.
   */
  createInboxToken(userId) {
    const token = `alex_${crypto.randomBytes(24).toString('base64url')}`;
    this.store.q.setInboxToken.run(userId, sha256(token), new Date().toISOString());
    return token;
  }

  checkInboxToken(token, ip = '') {
    const key = `${ip}|inbox`;
    if (this.locked(key)) return { error: 'locked' };
    const row = token ? this.store.q.inboxByHash.get(sha256(String(token))) : null;
    if (!row) { this.fail(key); return { error: 'invalid' }; }
    this.store.q.touchInboxToken.run(new Date().toISOString(), row.user_id);
    return { userId: row.user_id };
  }

  logout(token) {
    if (token) this.store.q.deleteSession.run(sha256(token));
  }
}

module.exports = { Auth, hashPassword, checkPassword };
