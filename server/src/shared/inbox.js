/*
 * Buzón de entrada: convierte lo que envían otras apps (atajos del móvil, Home Assistant, n8n,
 * scripts…) en tareas y eventos de Alex. Lo usan el servidor del HomeLab y la app de escritorio
 * (modo «solo este dispositivo»), así que las dos aceptan exactamente lo mismo.
 *
 * Formatos aceptados:
 *   - JSON, un elemento:      { "type": "task", "title": "Llamar al dentista", "due": "2026-12-06T09:00" }
 *                             { "type": "event", "title": "Cena", "start": "2026-12-06T21:00", "end": "2026-12-06T23:00" }
 *     (sin "type": si tiene "start" es un evento, si no una tarea)
 *     (una tarea puede llevar "parent": uid de su tarea padre, para ser subtarea)
 *   - JSON, varios:           [ {...}, {...} ]   o   { "items": [...] }   o   { "tasks": [...], "events": [...] }
 *   - iCalendar (.ics):       VEVENT → eventos, VTODO → tareas
 *
 * Fechas: "2026-12-06" (día completo), "2026-12-06T09:00" o "2026-12-06 09:00" (hora local) o con zona
 * ("2026-12-06T08:00:00Z", "…+01:00"), que se pasa a la hora local de quien recibe.
 *
 * Si se envía un "uid" (o el UID del .ics), volver a enviarlo actualiza el mismo elemento en vez de duplicarlo.
 */
const crypto = require('crypto');
const du = require('./dateutil');
const ics = require('./ics');

const MAX_ITEMS = 200;
const FREQS = new Set(['daily', 'weekly', 'monthly', 'yearly']);
const TASK_TYPES = new Set(['task', 'tarea', 'todo', 'vtodo']);
const EVENT_TYPES = new Set(['event', 'evento', 'cita', 'vevent']);

/** uid externo → id estable con forma de UUID (el mismo uid da siempre el mismo id). */
function idFromUid(uid) {
  const h = crypto.createHash('sha256').update(`alex-inbox:${uid}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Fecha recibida → "YYYY-MM-DD" o "YYYY-MM-DDTHH:mm" en hora local. undefined si no viene, null si no se entiende. */
function toLocal(v) {
  if (v == null || v === '') return undefined;
  if (typeof v === 'number') { const d = new Date(v); return isNaN(d) ? null : du.toLocalString(d, true); }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return du.parseLocal(s) ? s : null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m) return null;
  if (!m[4]) return `${m[1]}T${m[2]}:${m[3]}`;
  const d = new Date(s.replace(' ', 'T'));
  return isNaN(d) ? null : du.toLocalString(d, true);
}

const text = (v, max) => (v == null ? '' : String(v).trim().slice(0, max));

function recurrenceOf(o) {
  if (typeof o.rrule === 'string' && o.rrule.trim()) return ics.parseRRule(o.rrule.replace(/^RRULE:/i, '').trim());
  const r = o.recurrence;
  if (r && typeof r === 'object' && FREQS.has(r.freq)) {
    const out = { freq: r.freq, interval: Math.max(1, parseInt(r.interval || 1, 10) || 1) };
    for (const k of ['byWeekday', 'byMonthDay']) if (Array.isArray(r[k])) out[k] = r[k].map(Number).filter((n) => Number.isInteger(n));
    if (r.bySetPos) out.bySetPos = parseInt(r.bySetPos, 10);
    if (r.count) out.count = parseInt(r.count, 10);
    if (r.until && toLocal(r.until)) out.until = toLocal(r.until).slice(0, 10);
    return out;
  }
  return null;
}

function kindOf(o) {
  const t = String(o.type || o.kind || '').toLowerCase();
  if (TASK_TYPES.has(t)) return 'task';
  if (EVENT_TYPES.has(t)) return 'event';
  if (t) return null;
  return o.start ? 'event' : 'task';
}

/** Un objeto JSON → { kind, id, data } o { error }. */
function fromObject(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { error: 'Elemento no válido' };
  const kind = kindOf(o);
  if (!kind) return { error: `Tipo desconocido: ${o.type || o.kind}` };
  const title = text(o.title || o.summary || o.name, 300);
  if (!title) return { error: 'Falta el título (title)' };
  const uid = o.uid || o.id;
  const id = uid ? idFromUid(String(uid)) : crypto.randomUUID();
  if (kind === 'task') {
    const due = toLocal(o.due || o.date || o.when);
    if (due === null) return { error: `Fecha no válida en «${title}»` };
    const data = {
      title,
      notes: text(o.notes || o.description, 2000),
      due: due || null,
      remind: o.remind != null ? !!o.remind : !!(due && du.hasTime(due)),
      priority: [0, 1, 2].includes(+o.priority) ? +o.priority : 0,
      done: !!o.done,
      recurrence: due ? recurrenceOf(o) : null,
    };
    // subtarea: «parent» (o parentId / parentUid) es el uid de la tarea padre
    const parent = o.parent || o.parentId || o.parentUid;
    if (parent && String(parent) !== String(uid)) data.parentId = idFromUid(String(parent));
    return { kind, id, data };
  }
  const start = toLocal(o.start || o.date || o.when);
  if (!start) return { error: `Falta la fecha de inicio (start) en «${title}»` };
  let end = toLocal(o.end);
  if (end === null) return { error: `Fecha de fin no válida en «${title}»` };
  const allDay = o.allDay != null ? !!o.allDay : !du.hasTime(start);
  if (allDay || (end && end <= start)) end = null;
  const data = {
    title,
    notes: text(o.notes || o.description, 2000),
    location: text(o.location, 300),
    start: allDay ? start.slice(0, 10) : start,
    end: end || null,
    allDay,
    recurrence: recurrenceOf(o),
  };
  if (o.reminderMinutes != null && Number.isFinite(+o.reminderMinutes)) data.reminderMinutes = Math.max(-1, Math.round(+o.reminderMinutes));
  return { kind, id, data };
}

function fromIcs(body) {
  const out = [];
  for (const e of ics.parse(body)) {
    out.push({
      kind: 'event',
      id: e.uid ? idFromUid(e.uid) : crypto.randomUUID(),
      data: { title: e.title.slice(0, 300), notes: e.notes, location: e.location.slice(0, 300), start: e.start, end: e.end, allDay: e.allDay, recurrence: e.recurrence },
    });
  }
  for (const t of ics.parseTodos(body)) {
    out.push({
      kind: 'task',
      id: t.uid ? idFromUid(t.uid) : crypto.randomUUID(),
      data: { title: t.title.slice(0, 300), notes: t.notes, due: t.due, remind: !!(t.due && du.hasTime(t.due)), priority: t.priority, done: t.done, recurrence: t.recurrence, ...(t.parent ? { parentId: idFromUid(t.parent) } : {}) },
    });
  }
  return out;
}

const looksIcs = (s) => /^\s*BEGIN:VCALENDAR/i.test(s);

/**
 * Cuerpo recibido (texto) → { items: [{ kind, id, data }], errors: [texto] }.
 * `format`: 'ics' para forzar iCalendar; si no, se deduce del tipo de contenido o del propio texto.
 */
function parseBody(body, { contentType = '', format } = {}) {
  const raw = String(body || '');
  if (!raw.trim()) return { items: [], errors: ['No se ha recibido nada'] };
  if (format === 'ics' || /text\/calendar/i.test(contentType) || looksIcs(raw)) {
    if (!looksIcs(raw)) return { items: [], errors: ['No parece un calendario iCal (falta BEGIN:VCALENDAR)'] };
    const items = fromIcs(raw).slice(0, MAX_ITEMS);
    return { items, errors: items.length ? [] : ['El calendario no tiene eventos (VEVENT) ni tareas (VTODO)'] };
  }
  let json;
  try { json = JSON.parse(raw); } catch (_) { return { items: [], errors: ['No es JSON ni iCal válido'] }; }
  let list;
  if (Array.isArray(json)) list = json;
  else if (json && Array.isArray(json.items)) list = json.items;
  else if (json && (Array.isArray(json.tasks) || Array.isArray(json.events))) {
    list = [...(json.tasks || []).map((t) => ({ type: 'task', ...t })), ...(json.events || []).map((e) => ({ type: 'event', ...e }))];
  } else list = [json];
  const items = [];
  const errors = [];
  for (const o of list.slice(0, MAX_ITEMS)) {
    const r = fromObject(o);
    if (r.error) errors.push(r.error); else items.push(r);
  }
  return { items, errors };
}

/** Elemento completo listo para guardar o sincronizar (lo usa el servidor; la app usa su almacén). */
function buildItem({ kind, id, data }, { now = new Date().toISOString(), deviceId = 'inbox', createdAt } = {}) {
  const base = kind === 'task'
    ? { title: '', notes: '', due: null, remind: false, recurrence: null, done: false, doneAt: null, priority: 0, completions: 0, parentId: null }
    : { title: '', notes: '', location: '', start: null, end: null, allDay: false, recurrence: null, reminderMinutes: 10 };
  const item = { id, ...base, ...data, createdAt: createdAt || now, updatedAt: now, deletedAt: null, deviceId };
  if (kind === 'task' && item.done && !item.doneAt) item.doneAt = now;
  return item;
}

module.exports = { parseBody, buildItem, idFromUid, toLocal, MAX_ITEMS };
