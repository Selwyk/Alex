/*
 * Base de datos SQLite (un único fichero, fácil de copiar como copia de seguridad).
 * Usa el módulo SQLite integrado en Node, así no hay dependencias que compilar.
 */
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const KINDS = new Set(['task', 'event', 'note', 'calendar']);

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      pass_hash TEXT NOT NULL,
      totp_secret TEXT NOT NULL,
      totp_last_step INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS items (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      device_id TEXT,
      seq INTEGER NOT NULL,
      PRIMARY KEY (user_id, kind, id)
    );
    CREATE INDEX IF NOT EXISTS items_seq ON items (user_id, seq);
    CREATE TABLE IF NOT EXISTS inbox_tokens (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    INSERT OR IGNORE INTO counters (name, value) VALUES ('seq', 0);
  `);

  const q = {
    userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
    insertUser: db.prepare('INSERT INTO users (username, pass_hash, totp_secret, created_at) VALUES (?, ?, ?, ?)'),
    updatePass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
    updateTotp: db.prepare('UPDATE users SET totp_secret = ?, totp_last_step = 0 WHERE id = ?'),
    setTotpStep: db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?'),
    listUsers: db.prepare('SELECT id, username, created_at FROM users ORDER BY id'),
    deleteUser: db.prepare('DELETE FROM users WHERE username = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, device, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)'),
    session: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
    touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    item: db.prepare('SELECT updated_at, device_id FROM items WHERE user_id = ? AND kind = ? AND id = ?'),
    upsertItem: db.prepare(`INSERT INTO items (user_id, kind, id, data, updated_at, deleted_at, device_id, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at, device_id = excluded.device_id, seq = excluded.seq`),
    changesSince: db.prepare('SELECT kind, data, seq FROM items WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?'),
    nextSeq: db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value"),
    maxSeq: db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM items WHERE user_id = ?'),
    inboxToken: db.prepare('SELECT * FROM inbox_tokens WHERE user_id = ?'),
    inboxByHash: db.prepare('SELECT * FROM inbox_tokens WHERE token_hash = ?'),
    setInboxToken: db.prepare(`INSERT INTO inbox_tokens (user_id, token_hash, created_at) VALUES (?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at, last_used_at = NULL`),
    touchInboxToken: db.prepare('UPDATE inbox_tokens SET last_used_at = ? WHERE user_id = ?'),
    deleteInboxToken: db.prepare('DELETE FROM inbox_tokens WHERE user_id = ?'),
    counts: db.prepare('SELECT kind, COUNT(*) AS n FROM items WHERE user_id = ? AND deleted_at IS NULL GROUP BY kind'),
  };

  /*
   * Sincronización: "gana el último cambio". Cada escritura recibe un número de secuencia
   * creciente; los dispositivos piden "lo que haya después de mi último número", así no
   * dependen de que los relojes estén en hora.
   */
  function push(userId, changes) {
    let applied = 0;
    db.exec('BEGIN');
    try {
      for (const ch of changes) {
        if (!ch || !KINDS.has(ch.kind) || !ch.item || typeof ch.item.id !== 'string' || typeof ch.item.updatedAt !== 'string') continue;
        const it = ch.item;
        const cur = q.item.get(userId, ch.kind, it.id);
        const newer = !cur || it.updatedAt > cur.updated_at || (it.updatedAt === cur.updated_at && (it.deviceId || '') > (cur.device_id || ''));
        if (!newer) continue;
        const { value: seq } = q.nextSeq.get();
        q.upsertItem.run(userId, ch.kind, it.id, JSON.stringify(it), it.updatedAt, it.deletedAt || null, it.deviceId || null, seq);
        applied += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return applied;
  }

  function pull(userId, cursor, limit = 2000) {
    const rows = q.changesSince.all(userId, cursor || 0, limit);
    return {
      changes: rows.map((r) => ({ kind: r.kind, item: JSON.parse(r.data) })),
      cursor: rows.length ? rows[rows.length - 1].seq : Math.max(cursor || 0, 0),
      more: rows.length === limit,
    };
  }

  return { db, q, push, pull, close: () => db.close() };
}

module.exports = { open, KINDS: [...KINDS] };
