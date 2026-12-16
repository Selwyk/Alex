/*
 * Almacén local de Alex: un fichero JSON en la carpeta de datos del usuario
 * (%APPDATA%\Alex\alex-data.json en Windows). Es la copia local de la fuente de verdad.
 *
 * Pensado para sincronizar más adelante con el servidor del HomeLab:
 *   - cada registro tiene un id UUID, createdAt y updatedAt (ISO, UTC)
 *   - borrar no elimina: marca deletedAt (así el borrado también se sincroniza)
 *   - el fichero guarda un deviceId y la fecha de la última sincronización
 *
 * Las notas se sincronizan (título, texto, color); dónde está cada post-it en la pantalla es de
 * cada equipo y se guarda aparte, en `stickies`, sin sincronizar.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const du = require('../shared/dateutil');
const rec = require('../shared/recurrence');
const notesUtil = require('../shared/notes');

const SCHEMA_VERSION = 1;

const DEFAULT_SETTINGS = {
  userName: '',
  alwaysOnTop: true,
  openOnHover: true,
  hoverDelay: 450,
  closeOnBlur: true,
  launchAtLogin: false,
  showMascot: true,
  mascotPosition: null, // { x, y, displayId }
  mascotScale: 1,
  theme: 'lima',
  customThemes: [], // [{ id, name, accent, bg, surface, text, mascot }]
  eventReminderMinutes: 10,
  alarmSound: true,
  alarmVolume: 0.6,
  voiceInput: false,
  voiceEngine: 'whisper', // 'whisper' (local) | 'openai' (de pago, con clave API) | 'windows' (reconocedor de Windows, experimental)
  // llmProvider: 'local' | 'openai' | 'anthropic' (estos dos, de pago con clave API; las claves no se guardan aquí)
  ai: { llmEnabled: false, llmMode: 'auto', llmModel: 'equilibrado', sttModel: 'small', llmProvider: 'local', cloudModels: {} },
  dataMode: null, // 'local' (solo este dispositivo) | 'sync' (con el servidor); se decide en la instalación o al primer arranque
  showMiniPanel: true, // mini panel de hoy (tareas y eventos del día, siempre encima): sale al arrancar Alex
  miniPanelTheme: 'oscuro', // 'oscuro' | 'claro' | 'igual' (que Alex): el mini panel tiene su propio tema
  miniPanelExpanded: false, // compacto (una píldora) o extendido (la lista)
  miniPanelPosition: null, // { x, y } de este equipo
  showStickies: true, // post-its en el escritorio (se pueden ocultar todos de golpe)
  externalCalendars: [], // [{ id, name, url, color, enabled }] suscripciones iCal de solo lectura
  hiddenCalendars: [], // calendarios ocultos en la vista de calendario: 'own' (el de Alex) o el id de cada externo
  hiddenEvents: [], // eventos concretos de calendarios externos que se han ocultado: [{ id, date|null, title, calendarName, color }] (date vacío = toda la serie)
  calendarShowTasks: true, // ventana grande del calendario: mostrar en la agenda las tareas con fecha
  // buzón local para otras apps (solo en modo «solo este dispositivo»; con servidor se usa el del servidor)
  inbox: { enabled: false, scope: 'pc', port: 8765, tokenEnc: '', serverTokenEnc: '', lastReceivedAt: null },
  sync: { enabled: false, serverUrl: '', fingerprint: '', username: '', tokenEnc: '', cursor: 0, lastPushAt: '', notesSynced: false, calendarsSynced: false, lastSyncAt: null, lastError: null },
};

const TASK_FIELDS = ['title', 'notes', 'due', 'remind', 'recurrence', 'done', 'doneAt', 'priority', 'notifiedFor', 'completions', 'parentId'];
const EVENT_FIELDS = ['title', 'notes', 'location', 'start', 'end', 'allDay', 'recurrence', 'reminderMinutes', 'color', 'notified', 'calendarId'];
const NOTE_FIELDS = ['title', 'text', 'color'];
const CALENDAR_FIELDS = ['name', 'color'];
const FIELDS = { task: TASK_FIELDS, event: EVENT_FIELDS, note: NOTE_FIELDS, calendar: CALENDAR_FIELDS };
const KINDS = Object.keys(FIELDS);
const MAX_NOTE_TEXT = 20000;
const STICKY_FIELDS = ['open', 'onTop', 'x', 'y', 'width', 'height'];

class Store extends EventEmitter {
  constructor(dir) {
    super();
    this.file = path.join(dir, 'alex-data.json');
    this.dir = dir;
    this.saveTimer = null;
    this.data = this.load();
  }

  load() {
    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // fichero dañado: se guarda una copia para no perder nada y se empieza de cero
        try { fs.copyFileSync(this.file, `${this.file}.corrupto-${Date.now()}`); } catch (_) { /* nada */ }
      }
    }
    if (!data || typeof data !== 'object') data = {};
    return {
      schemaVersion: SCHEMA_VERSION,
      deviceId: data.deviceId || crypto.randomUUID(),
      createdAt: data.createdAt || new Date().toISOString(),
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      events: Array.isArray(data.events) ? data.events : [],
      notes: Array.isArray(data.notes) ? data.notes : [],
      calendars: Array.isArray(data.calendars) ? data.calendars : [], // calendarios propios (además del de Alex, que no se guarda)
      stickies: data.stickies && typeof data.stickies === 'object' && !Array.isArray(data.stickies) ? data.stickies : {},
      settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}), ai: { ...DEFAULT_SETTINGS.ai, ...((data.settings || {}).ai || {}) }, sync: { ...DEFAULT_SETTINGS.sync, ...((data.settings || {}).sync || {}) }, inbox: { ...DEFAULT_SETTINGS.inbox, ...((data.settings || {}).inbox || {}) } },
      meta: { lastSyncAt: null, ...(data.meta || {}) },
    };
  }

  save(immediate = false) {
    clearTimeout(this.saveTimer);
    const write = () => {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file); // escritura atómica
    };
    if (immediate) write();
    else this.saveTimer = setTimeout(write, 250);
  }

  changed(what) {
    this.save();
    this.emit('change', what);
  }

  // ------------------------------------------------------------ lectura
  snapshot() {
    return {
      tasks: this.data.tasks.filter((t) => !t.deletedAt),
      events: this.data.events.filter((e) => !e.deletedAt),
      notes: this.data.notes.filter((n) => !n.deletedAt),
      calendars: this.data.calendars.filter((c) => !c.deletedAt),
      stickies: this.data.stickies,
      settings: this.data.settings,
      deviceId: this.data.deviceId,
      file: this.file,
    };
  }

  get settings() { return this.data.settings; }

  // ------------------------------------------------------------ escritura genérica
  collection(kind) {
    if (kind === 'task') return this.data.tasks;
    if (kind === 'event') return this.data.events;
    if (kind === 'note') return this.data.notes;
    if (kind === 'calendar') return this.data.calendars;
    throw new Error(`Tipo desconocido: ${kind}`);
  }

  pick(kind, obj) {
    const fields = FIELDS[kind] || [];
    const out = {};
    for (const f of fields) if (Object.prototype.hasOwnProperty.call(obj, f)) out[f] = obj[f];
    if (kind === 'calendar') {
      if (out.name != null) out.name = String(out.name).trim().slice(0, 60);
      if (out.color != null && !/^#[0-9a-f]{6}$/i.test(out.color)) delete out.color;
      return out;
    }
    if (kind === 'event' && 'calendarId' in out) out.calendarId = out.calendarId && out.calendarId !== 'own' ? String(out.calendarId) : null;
    if (out.title != null) out.title = kind === 'note' ? String(out.title).slice(0, 300) : String(out.title).trim().slice(0, 300);
    if (kind === 'note') {
      if (out.text != null) out.text = String(out.text).slice(0, MAX_NOTE_TEXT);
      if (out.color != null) out.color = notesUtil.color(out.color).id;
    }
    return out;
  }

  create(kind, data, { id } = {}) {
    const now = new Date().toISOString();
    this.collection(kind); // tipo válido
    const base = {
      task: { title: '', notes: '', due: null, remind: false, recurrence: null, done: false, doneAt: null, priority: 0, completions: 0, parentId: null },
      event: { title: '', notes: '', location: '', start: null, end: null, allDay: false, recurrence: null, calendarId: null, reminderMinutes: this.settings.eventReminderMinutes },
      note: { title: '', text: '', color: notesUtil.DEFAULT_COLOR },
      calendar: { name: 'Calendario', color: '#7cc4ff' },
    }[kind];
    const fields = this.pick(kind, data || {});
    if (kind === 'task' && fields.parentId != null) {
      if (this.validParent(fields.parentId, id)) this.reopenParent(fields.parentId); else delete fields.parentId;
    }
    const item = { id: id || crypto.randomUUID(), ...base, ...fields, createdAt: now, updatedAt: now, deletedAt: null, deviceId: this.data.deviceId };
    if (!item.title && kind !== 'note' && kind !== 'calendar') item.title = kind === 'task' ? 'Tarea' : 'Evento';
    this.collection(kind).push(item);
    this.changed(kind);
    return item;
  }

  update(kind, id, patch) {
    const item = this.collection(kind).find((x) => x.id === id && !x.deletedAt);
    if (!item) return null;
    const clean = this.pick(kind, patch);
    if (kind === 'task' && 'parentId' in clean) {
      if (clean.parentId == null) clean.parentId = null;
      else if (clean.parentId === item.parentId) { /* sin cambios */ } else if (this.validParent(clean.parentId, item.id)) { if (!item.done) this.reopenParent(clean.parentId); } else delete clean.parentId;
    }
    // si cambia la fecha, volver a avisar
    if (kind === 'task' && 'due' in clean && clean.due !== item.due) clean.notifiedFor = null;
    if (kind === 'task' && clean.done && !item.done && this.childrenOf(item.id).some((c) => !c.done)) { delete clean.done; delete clean.doneAt; }
    if (kind === 'event' && 'start' in clean && clean.start !== item.start) clean.notified = [];
    Object.assign(item, clean, { updatedAt: new Date().toISOString(), deviceId: this.data.deviceId });
    this.changed(kind);
    return item;
  }

  remove(kind, id) {
    const item = this.collection(kind).find((x) => x.id === id && !x.deletedAt);
    if (!item) return false;
    item.deletedAt = item.updatedAt = new Date().toISOString();
    // al borrar una tarea se borran también sus subtareas
    if (kind === 'task') for (const c of this.childrenOf(id)) c.deletedAt = c.updatedAt = item.deletedAt;
    // los eventos de un calendario que se borra pasan al calendario de Alex
    if (kind === 'calendar') {
      for (const e of this.data.events) {
        if (e.calendarId === id && !e.deletedAt) { e.calendarId = null; e.updatedAt = item.deletedAt; e.deviceId = this.data.deviceId; }
      }
    }
    this.changed(kind);
    return true;
  }

  restore(kind, id) {
    const item = this.collection(kind).find((x) => x.id === id);
    if (!item) return null;
    const was = item.deletedAt;
    item.deletedAt = null;
    item.updatedAt = new Date().toISOString();
    if (kind === 'task') {
      // se recuperan las subtareas que se borraron junto con ella; si el padre sigue borrado, queda como tarea suelta
      if (item.parentId && !this.data.tasks.some((x) => x.id === item.parentId && !x.deletedAt)) item.parentId = null;
      if (was) for (const c of this.data.tasks) if (c.parentId === id && c.deletedAt === was) { c.deletedAt = null; c.updatedAt = item.updatedAt; }
    }
    this.changed(kind);
    return item;
  }

  // ------------------------------------------------------------ subtareas (un solo nivel)
  childrenOf(id) {
    return this.data.tasks.filter((t) => t.parentId === id && !t.deletedAt);
  }

  /** ¿Puede la tarea `id` colgar de `parentId`? El padre debe existir, no ser subtarea y la tarea no puede tener subtareas. */
  validParent(parentId, id) {
    if (!parentId || parentId === id) return false;
    const p = this.data.tasks.find((x) => x.id === parentId && !x.deletedAt);
    if (!p || p.parentId) return false;
    return !(id && this.childrenOf(id).length);
  }

  /** Una subtarea nueva (o reabierta) pendiente reabre a su padre si estaba hecho. */
  reopenParent(parentId) {
    const p = this.data.tasks.find((x) => x.id === parentId && !x.deletedAt);
    if (p && p.done) { p.done = false; p.doneAt = null; p.updatedAt = new Date().toISOString(); p.deviceId = this.data.deviceId; }
  }

  /**
   * Completar una tarea. Si se repite, pasa a la siguiente fecha en lugar de cerrarse.
   * Si estaba atrasada, las repeticiones que ya pasaron se saltan: la siguiente es a partir de mañana.
   */
  toggleTask(id, now = new Date()) {
    const t = this.data.tasks.find((x) => x.id === id && !x.deletedAt);
    if (!t) return null;
    if (!t.done) {
      // la tarea padre no se cierra hasta que se han cerrado todas sus subtareas
      const pending = this.childrenOf(t.id).filter((c) => !c.done).length;
      if (pending) return { blocked: 'subtasks', id: t.id, title: t.title, pending };
    } else if (t.parentId) this.reopenParent(t.parentId);
    if (!t.done && t.recurrence && t.due) return this.advanceTask(t, { now, completed: true });
    return this.update('task', id, { done: !t.done, doneAt: t.done ? null : new Date().toISOString() });
  }

  /** Saltar esta vez: una tarea periódica pasa a su siguiente fecha sin contar como hecha. */
  skipTask(id, now = new Date()) {
    const t = this.data.tasks.find((x) => x.id === id && !x.deletedAt);
    if (!t || t.done || !t.recurrence || !t.due) return null;
    return this.advanceTask(t, { now, completed: false });
  }

  advanceTask(t, { now, completed }) {
    if (completed && t.recurrence.from === 'completion') {
      // «cada X desde que se completa»: la siguiente es hoy + X (no la fecha prevista)
      const completions = (t.completions || 0) + 1;
      const next = rec.nextFromCompletion(t.due, t.recurrence, now);
      const rule = { ...t.recurrence };
      if (rule.count) rule.count -= 1;
      if (!next || rule.count < 1) return this.update('task', t.id, { done: true, doneAt: new Date().toISOString(), completions });
      return this.update('task', t.id, { due: du.toLocalString(next, du.hasTime(t.due)), completions, recurrence: rule, notifiedFor: null });
    }
    const due = du.parseLocal(t.due);
    const endOfToday = du.addDays(du.startOfDay(now), 1);
    // la siguiente después de la fecha actual y, si iba atrasada, después de hoy
    const after = new Date(Math.max(due.getTime(), endOfToday.getTime() - 60000));
    const next = rec.nextAfter(t.due, t.recurrence, after);
    const completions = (t.completions || 0) + (completed ? 1 : 0);
    const rule = { ...t.recurrence };
    if (next && rule.count) {
      // las repeticiones se cuentan desde la fecha original: se descuentan la actual y las saltadas
      const used = rec.occurrences(t.due, t.recurrence, due, new Date(next.getTime() - 60000)).length || 1;
      if (rule.count - used < 1) return this.update('task', t.id, { done: true, doneAt: new Date().toISOString(), completions });
      rule.count -= used;
    }
    if (!next) return this.update('task', t.id, { done: true, doneAt: new Date().toISOString(), completions });
    return this.update('task', t.id, { due: du.toLocalString(next, du.hasTime(t.due)), completions, recurrence: rule, notifiedFor: null });
  }

  /**
   * Lo recibido de otras apps por el buzón ([{ kind, id, data }], ver shared/inbox.js).
   * Si ya existe un elemento con ese id (mismo uid reenviado), se actualiza en vez de duplicarse.
   */
  receive(items) {
    const out = [];
    // las subtareas después de sus padres, para que el padre ya exista al enlazarlas
    const ordered = (items || []).slice().sort((a, b) => (a.data && a.data.parentId ? 1 : 0) - (b.data && b.data.parentId ? 1 : 0));
    for (let { kind, id, data } of ordered) { // eslint-disable-line prefer-const
      if (kind !== 'task' && kind !== 'event') continue;
      if (kind === 'task' && data.done && !data.doneAt) data = { ...data, doneAt: new Date().toISOString() };
      const existing = this.collection(kind).find((x) => x.id === id);
      if (existing) {
        if (existing.deletedAt) existing.deletedAt = null;
        out.push(this.update(kind, id, data));
        continue;
      }
      out.push(this.create(kind, data, { id })); // id estable a partir del uid de la otra app
    }
    return out.filter(Boolean);
  }

  /** Aplica cambios recibidos del servidor (gana el más reciente). No toca updatedAt. */
  applyRemote(changes) {
    let n = 0;
    for (const { kind, item } of changes || []) {
      if (!KINDS.includes(kind) || !item || typeof item.id !== 'string') continue;
      const coll = this.collection(kind);
      const local = coll.find((x) => x.id === item.id);
      if (!local) { coll.push({ ...item }); n += 1; continue; }
      if (item.updatedAt > local.updatedAt) {
        // los avisos ya mostrados en este equipo no se pierden
        const keep = kind === 'task'
          ? (local.notifiedFor && local.notifiedFor === item.due ? { notifiedFor: local.notifiedFor } : {})
          : kind === 'event' ? { notified: local.notified || [] } : {};
        Object.keys(local).forEach((k) => delete local[k]);
        Object.assign(local, item, keep);
        n += 1;
      }
    }
    if (n) this.changed('remote');
    return n;
  }

  // ------------------------------------------------------------ post-its (solo en este equipo)
  /** Estado del post-it de una nota: { open, onTop, x, y, width, height }. */
  sticky(id) {
    return { open: false, onTop: true, ...(this.data.stickies[id] || {}) };
  }

  setSticky(id, patch) {
    const clean = {};
    for (const f of STICKY_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(patch || {}, f)) continue;
      const v = patch[f];
      if (f === 'open' || f === 'onTop') clean[f] = !!v;
      else if (Number.isFinite(v)) clean[f] = Math.round(v);
    }
    this.data.stickies[id] = { ...this.sticky(id), ...clean };
    this.save();
    this.emit('sticky', id, this.data.stickies[id]);
    return this.data.stickies[id];
  }

  setSettings(patch) {
    const next = { ...this.data.settings, ...patch };
    if (patch.sync) next.sync = { ...this.data.settings.sync, ...patch.sync };
    if (patch.inbox) next.inbox = { ...this.data.settings.inbox, ...patch.inbox };
    if (patch.ai) next.ai = { ...this.data.settings.ai, ...patch.ai };
    this.data.settings = next;
    this.save();
    this.emit('settings', next);
    return next;
  }

  exportJSON() {
    return JSON.stringify(this.data, null, 2);
  }
}

module.exports = { Store, DEFAULT_SETTINGS, KINDS };
