/*
 * Calendarios externos de solo lectura (suscripciones iCal/ICS).
 *
 * La lista de suscripciones vive en los ajustes (settings.externalCalendars:
 * [{ id, name, url, color, enabled }]). Los eventos descargados se guardan en una caché aparte
 * (calendars-cache.json) porque no son datos de Alex: se pueden volver a descargar en cualquier momento.
 */
const fs = require('fs');
const path = require('path');
const { net } = require('electron');
const ics = require('../shared/ics');

const REFRESH_MS = 30 * 60 * 1000;
const MAX_BYTES = 15 * 1024 * 1024;

class Calendars {
  constructor(store, dir, onChange) {
    this.store = store;
    this.file = path.join(dir, 'calendars-cache.json');
    this.onChange = onChange;
    this.cache = {};
    try { this.cache = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (_) { this.cache = {}; }
    this.timer = null;
  }

  list() {
    return this.store.settings.externalCalendars || [];
  }

  start() {
    this.refreshAll();
    this.timer = setInterval(() => this.refreshAll(), REFRESH_MS);
  }

  /** Eventos de los calendarios activos, marcados como solo lectura. */
  events() {
    const out = [];
    for (const cal of this.list()) {
      if (!cal.enabled) continue;
      const c = this.cache[cal.id];
      if (!c || !Array.isArray(c.events)) continue;
      for (const e of c.events) {
        out.push({ ...e, id: `${cal.id}:${e.uid}`, readOnly: true, calendarId: cal.id, calendarName: cal.name, color: cal.color });
      }
    }
    return out;
  }

  status() {
    const st = {};
    for (const cal of this.list()) {
      const c = this.cache[cal.id] || {};
      st[cal.id] = { fetchedAt: c.fetchedAt || null, error: c.error || null, count: Array.isArray(c.events) ? c.events.length : 0, loading: !!c.loading };
    }
    return st;
  }

  saveCache() {
    const clean = {};
    for (const [k, v] of Object.entries(this.cache)) clean[k] = { fetchedAt: v.fetchedAt, error: v.error, events: v.events };
    try { fs.writeFileSync(this.file, JSON.stringify(clean), 'utf8'); } catch (_) { /* no es grave */ }
  }

  async refreshAll() {
    const ids = new Set(this.list().map((c) => c.id));
    for (const id of Object.keys(this.cache)) if (!ids.has(id)) delete this.cache[id]; // suscripciones borradas
    await Promise.all(this.list().filter((c) => c.enabled).map((c) => this.refresh(c.id)));
  }

  async refresh(id) {
    const cal = this.list().find((c) => c.id === id);
    if (!cal) return;
    const entry = this.cache[id] || (this.cache[id] = {});
    entry.loading = true;
    this.onChange();
    try {
      const url = normalizeUrl(cal.url);
      const res = await net.fetch(url, { headers: { Accept: 'text/calendar, text/plain, */*' } });
      if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error('El calendario es demasiado grande');
      if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('El enlace no devuelve un calendario iCal');
      entry.events = trim(ics.parse(text));
      entry.fetchedAt = new Date().toISOString();
      entry.error = null;
    } catch (err) {
      entry.error = err.message || String(err);
    }
    entry.loading = false;
    this.saveCache();
    this.onChange();
  }

  stop() { clearInterval(this.timer); }
}

function normalizeUrl(url) {
  const u = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(u)) throw new Error('La dirección debe empezar por https://, http:// o webcal://');
  return u;
}

/* Solo hace falta lo reciente: eventos sueltos de hace más de un año fuera. */
function trim(events) {
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - 1);
  const key = limit.toISOString().slice(0, 10);
  return events.filter((e) => e.recurrence || (e.end || e.start) >= key).slice(0, 20000);
}

module.exports = { Calendars, normalizeUrl };
