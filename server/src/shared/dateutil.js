/*
 * Utilidades de fechas compartidas entre el proceso principal, el panel y las pruebas.
 *
 * Las fechas se guardan como texto en hora local, sin zona horaria:
 *   - "YYYY-MM-DD"        → día completo (sin hora)
 *   - "YYYY-MM-DDTHH:mm"  → día y hora
 * Es el formato de un calendario (las 9:00 son las 9:00 aunque cambie el horario de verano)
 * y es fácil de sincronizar más adelante.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.AlexShared = root.AlexShared || {}).dateutil = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre'];

  const pad = (n) => String(n).padStart(2, '0');

  function toDateKey(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function toLocalString(d, withTime = true) {
    const day = toDateKey(d);
    return withTime ? `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}` : day;
  }

  function hasTime(str) {
    return typeof str === 'string' && str.includes('T');
  }

  function parseLocal(str) {
    if (!str) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(str);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, 0, 0);
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

  function addMonths(d, n) {
    const r = new Date(d);
    const day = r.getDate();
    r.setDate(1);
    r.setMonth(r.getMonth() + n);
    const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
    r.setDate(Math.min(day, last));
    return r;
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function diffDays(a, b) {
    return Math.round((startOfDay(a) - startOfDay(b)) / 86400000);
  }

  function formatTime(d) {
    return `${d.getHours()}:${pad(d.getMinutes())}`;
  }

  /** "hoy", "mañana", "el lunes 8 de diciembre"... */
  function formatDay(d, now = new Date()) {
    const diff = diffDays(d, now);
    if (diff === 0) return 'hoy';
    if (diff === 1) return 'mañana';
    if (diff === -1) return 'ayer';
    if (diff === 2) return 'pasado mañana';
    const year = d.getFullYear() !== now.getFullYear() ? ` de ${d.getFullYear()}` : '';
    return `el ${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}${year}`;
  }

  /** Texto legible para un valor guardado ("YYYY-MM-DD" o "YYYY-MM-DDTHH:mm"). */
  function describeWhen(str, now = new Date()) {
    const d = parseLocal(str);
    if (!d) return '';
    const day = formatDay(d, now);
    return hasTime(str) ? `${day} a las ${formatTime(d)}` : day;
  }

  /** Versión corta para listas: "Hoy 9:00", "Mañana", "lun 8 dic". */
  function shortWhen(str, now = new Date()) {
    const d = parseLocal(str);
    if (!d) return '';
    const diff = diffDays(d, now);
    let day;
    if (diff === 0) day = 'Hoy';
    else if (diff === 1) day = 'Mañana';
    else if (diff === -1) day = 'Ayer';
    else day = `${DIAS_CORTOS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;
    return hasTime(str) ? `${day} ${formatTime(d)}` : day;
  }

  return {
    DIAS, DIAS_CORTOS, MESES, pad,
    toDateKey, toLocalString, hasTime, parseLocal, startOfDay, addDays, addMonths,
    sameDay, diffDays, formatTime, formatDay, describeWhen, shortWhen,
  };
});
