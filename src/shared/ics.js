/*
 * Lector de calendarios iCalendar (.ics) para suscripciones de solo lectura
 * (Google Calendar, Outlook, festivos…).
 *
 * Convierte cada VEVENT al mismo formato que los eventos de Alex:
 *   { uid, title, start, end, allDay, location, notes, recurrence, exdates }
 * con fechas en hora local ("YYYY-MM-DDTHH:mm" o "YYYY-MM-DD").
 *
 * parseTodos() hace lo mismo con las tareas (VTODO) que envían otras apps:
 *   { uid, title, due, notes, priority, done, recurrence }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dateutil'));
  else (root.AlexShared = root.AlexShared || {}).ics = factory(root.AlexShared.dateutil);
})(typeof self !== 'undefined' ? self : this, function (du) {
  'use strict';

  const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const FREQ = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' };

  function unfold(text) {
    return String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  }

  function unescapeText(v) {
    return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  }

  function parseLine(line) {
    const colon = findValueColon(line);
    if (colon < 0) return null;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const parts = head.split(';');
    const params = {};
    for (const p of parts.slice(1)) {
      const eq = p.indexOf('=');
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    return { name: parts[0].toUpperCase(), params, value };
  }

  // el primer ":" fuera de comillas separa la cabecera del valor
  function findValueColon(line) {
    let q = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') q = !q;
      else if (line[i] === ':' && !q) return i;
    }
    return -1;
  }

  /** Hora de una zona IANA → Date (instante real). Si la zona no se conoce, se toma como hora local. */
  function zonedToDate(y, mo, d, h, mi, tz) {
    if (!tz) return new Date(y, mo - 1, d, h, mi);
    try {
      const guess = Date.UTC(y, mo - 1, d, h, mi);
      const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      const off = (t) => {
        const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
        return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - t;
      };
      let t = guess - off(guess);
      t = guess - off(t); // segunda pasada por si hay cambio de horario
      return new Date(t);
    } catch (_) {
      return new Date(y, mo - 1, d, h, mi); // zona de Windows ("Romance Standard Time"…): hora local
    }
  }

  /** Valor DTSTART/DTEND/EXDATE → { value: 'YYYY-MM-DD[THH:mm]', allDay } */
  function parseDate(value, params = {}) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    if (!m[4] || params.VALUE === 'DATE') return { value: `${m[1]}-${m[2]}-${m[3]}`, allDay: true };
    let d;
    if (m[7]) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    else d = zonedToDate(+m[1], +m[2], +m[3], +m[4], +m[5], params.TZID);
    return { value: du.toLocalString(d, true), allDay: false };
  }

  function parseRRule(value) {
    const r = {};
    value.split(';').forEach((kv) => { const [k, v] = kv.split('='); if (k && v) r[k.toUpperCase()] = v; });
    const freq = FREQ[r.FREQ];
    if (!freq) return null;
    const rule = { freq, interval: Math.max(1, parseInt(r.INTERVAL || '1', 10)) };
    if (r.BYDAY) {
      const days = r.BYDAY.split(',').map((x) => /([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)/.exec(x)).filter(Boolean);
      if (days.length && days.every((x) => !x[1]) && (freq === 'weekly' || freq === 'daily')) {
        rule.freq = 'weekly';
        rule.byWeekday = days.map((x) => WD[x[2]]);
      } else if (freq === 'monthly' && days.length === 1) {
        // "el primer lunes de cada mes": BYDAY=1MO o BYDAY=MO;BYSETPOS=1
        const pos = parseInt(days[0][1] || r.BYSETPOS || '0', 10);
        if (pos >= 1 && pos <= 5) Object.assign(rule, { byWeekday: [WD[days[0][2]]], bySetPos: pos });
        else if (pos === -1) Object.assign(rule, { byWeekday: [WD[days[0][2]]], bySetPos: -1 });
      }
    }
    if (freq === 'monthly' && r.BYMONTHDAY === '-1') rule.byMonthDay = [-1];
    if (r.COUNT) rule.count = parseInt(r.COUNT, 10);
    if (r.UNTIL) {
      const u = parseDate(r.UNTIL, {});
      if (u) rule.until = u.value.slice(0, 10);
    }
    return rule;
  }

  /** Tareas (VTODO). Sin fecha límite (DUE) se usa DTSTART; sin ninguna, la tarea no tiene fecha. */
  function parseTodos(text) {
    const todos = [];
    let cur = null;
    let depth = 0;
    for (const raw of unfold(text)) {
      const line = raw.trimEnd();
      if (!line) continue;
      if (line === 'BEGIN:VTODO') { cur = {}; depth = 0; continue; }
      if (!cur) continue;
      if (line.startsWith('BEGIN:')) { depth++; continue; }
      if (line.startsWith('END:') && depth > 0) { depth--; continue; }
      if (line === 'END:VTODO') {
        if (cur.status !== 'CANCELLED') todos.push(cur);
        cur = null;
        continue;
      }
      if (depth > 0) continue;
      const p = parseLine(line);
      if (!p) continue;
      switch (p.name) {
        case 'UID': cur.uid = p.value; break;
        case 'SUMMARY': cur.title = unescapeText(p.value); break;
        case 'DESCRIPTION': cur.notes = unescapeText(p.value).slice(0, 2000); break;
        case 'STATUS': cur.status = p.value.toUpperCase(); break;
        case 'PRIORITY': cur.priority = parseInt(p.value, 10) || 0; break;
        case 'DUE': { const d = parseDate(p.value, p.params); if (d) cur.due = d.value; break; }
        case 'DTSTART': { const d = parseDate(p.value, p.params); if (d) cur.start = d.value; break; }
        case 'RRULE': cur.recurrence = parseRRule(p.value); break;
        case 'RELATED-TO': if (!p.params.RELTYPE || p.params.RELTYPE.toUpperCase() === 'PARENT') cur.parent = p.value; break;
        default: break;
      }
    }
    return todos.map((t) => ({
      uid: t.uid || null,
      title: t.title || '(sin título)',
      due: t.due || t.start || null,
      notes: t.notes || '',
      // iCal: 1-4 alta, 5 media, 6-9 baja (0 = sin prioridad) → Alex: 2 alta, 1 media, 0 normal
      priority: t.priority >= 1 && t.priority <= 4 ? 2 : t.priority === 5 ? 1 : 0,
      done: t.status === 'COMPLETED',
      recurrence: (t.due || t.start) && t.recurrence ? t.recurrence : null,
      ...(t.parent ? { parent: t.parent } : {}),
    }));
  }

  function parse(text) {
    const events = [];
    const overrides = [];
    let cur = null;
    let depth = 0;
    for (const raw of unfold(text)) {
      const line = raw.trimEnd();
      if (!line) continue;
      if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
      if (!cur) continue;
      if (line.startsWith('BEGIN:')) { depth++; continue; } // VALARM, etc.
      if (line.startsWith('END:') && depth > 0) { depth--; continue; }
      if (line === 'END:VEVENT') {
        if (cur.start && cur.status !== 'CANCELLED') (cur.recurrenceId ? overrides : events).push(cur);
        cur = null;
        continue;
      }
      if (depth > 0) continue;
      const p = parseLine(line);
      if (!p) continue;
      switch (p.name) {
        case 'UID': cur.uid = p.value; break;
        case 'SUMMARY': cur.title = unescapeText(p.value); break;
        case 'LOCATION': cur.location = unescapeText(p.value); break;
        case 'DESCRIPTION': cur.notes = unescapeText(p.value).slice(0, 2000); break;
        case 'STATUS': cur.status = p.value.toUpperCase(); break;
        case 'DTSTART': { const d = parseDate(p.value, p.params); if (d) { cur.start = d.value; cur.allDay = d.allDay; } break; }
        case 'DTEND': { const d = parseDate(p.value, p.params); if (d) cur.end = d.value; break; }
        case 'DURATION': cur.duration = p.value; break;
        case 'RRULE': cur.recurrence = parseRRule(p.value); break;
        case 'EXDATE': p.value.split(',').forEach((v) => { const d = parseDate(v, p.params); if (d) cur.exdates.push(d.value); }); break;
        case 'RECURRENCE-ID': { const d = parseDate(p.value, p.params); if (d) cur.recurrenceId = d.value; break; }
        default: break;
      }
    }

    // una repetición modificada sustituye a la original de la serie
    for (const o of overrides) {
      const master = events.find((e) => e.uid === o.uid);
      if (master) master.exdates.push(o.recurrenceId);
      events.push({ ...o, recurrence: null });
    }

    return events.map((e) => {
      let end = e.end || null;
      if (!end && e.duration && !e.allDay) {
        const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(e.duration);
        if (m) end = du.toLocalString(new Date(du.parseLocal(e.start).getTime() + (((+m[1] || 0) * 24 + (+m[2] || 0)) * 60 + (+m[3] || 0)) * 60000));
      }
      if (e.allDay) end = null; // en iCal DTEND de día completo es exclusivo; Alex lo trata como un día
      return {
        uid: e.uid || `${e.start}-${e.title}`,
        title: e.title || '(sin título)',
        start: e.start,
        end,
        allDay: !!e.allDay,
        location: e.location || '',
        notes: e.notes || '',
        recurrence: e.recurrence || null,
        exdates: e.exdates,
      };
    });
  }

  return { parse, parseTodos, parseDate, parseRRule };
});
