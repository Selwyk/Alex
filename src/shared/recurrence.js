/*
 * Repeticiones de eventos y tareas.
 *
 * Una regla tiene la forma (inspirada en RRULE de iCalendar, para poder exportar/sincronizar):
 *   { freq: 'daily'|'weekly'|'monthly'|'yearly', interval: 1, byWeekday: [1,3], count: 4, until: 'YYYY-MM-DD' }
 * byWeekday usa 0 = domingo … 6 = sábado (como Date#getDay).
 *
 * Solo tareas: { from: 'completion' } cuenta el intervalo desde el día en que se completa la tarea
 * (sin `from`, o con 'scheduled', se cuenta desde la fecha prevista, como siempre). En ese modo solo
 * se usan freq e interval (más count/until); byWeekday/byMonthDay se ignoran.
 *
 * Mensuales (opcional; sin ellas se repite el mismo número de día que la fecha de inicio):
 *   { freq: 'monthly', byMonthDay: [-1] }             → el último día de cada mes
 *   { freq: 'monthly', byWeekday: [1], bySetPos: 1 }  → el primer lunes de cada mes (-1 = el último)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dateutil'));
  else (root.AlexShared = root.AlexShared || {}).recurrence = factory(root.AlexShared.dateutil);
})(typeof self !== 'undefined' ? self : this, function (du) {
  'use strict';

  const MAX_ITER = 4000;
  const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0]; // lunes primero
  const ORDINALES = { 1: 'primer', 2: 'segundo', 3: 'tercer', 4: 'cuarto', 5: 'quinto', '-1': 'último' };

  function isLastDay(rule) {
    return !!(rule && Array.isArray(rule.byMonthDay) && rule.byMonthDay.includes(-1));
  }
  function isNthWeekday(rule) {
    return !!(rule && rule.bySetPos && rule.byWeekday && rule.byWeekday.length);
  }

  /** Día del mes (Date a las 00:00) que toca en el mes de `monthStart`, o null si ese mes no tiene. */
  function monthlyDay(monthStart, rule, dayOfMonth) {
    const y = monthStart.getFullYear();
    const m = monthStart.getMonth();
    const last = new Date(y, m + 1, 0).getDate();
    if (isLastDay(rule)) return new Date(y, m, last);
    if (isNthWeekday(rule)) {
      const wd = rule.byWeekday[0];
      const pos = rule.bySetPos;
      if (pos > 0) {
        const firstWd = 1 + ((wd - new Date(y, m, 1).getDay() + 7) % 7);
        const day = firstWd + 7 * (pos - 1);
        return day <= last ? new Date(y, m, day) : null;
      }
      const lastWd = last - ((new Date(y, m, last).getDay() - wd + 7) % 7);
      return new Date(y, m, lastWd);
    }
    return dayOfMonth <= last ? new Date(y, m, dayOfMonth) : null; // p. ej. 31 en meses cortos
  }

  /**
   * Devuelve las fechas (Date) de cada repetición que empieza entre `from` y `to` (incluidos).
   * Sin regla, devuelve la fecha de inicio si cae en el rango.
   */
  function occurrences(start, rule, from, to) {
    const first = typeof start === 'string' ? du.parseLocal(start) : new Date(start);
    if (!first) return [];
    const out = [];
    const inRange = (d) => d >= from && d <= to;

    if (!rule || !rule.freq) {
      if (inRange(first)) out.push(first);
      return out;
    }

    const interval = Math.max(1, rule.interval || 1);
    const until = rule.until ? du.addDays(du.parseLocal(rule.until), 1) : null; // hasta el final de ese día
    const count = rule.count || Infinity;
    let n = 0;

    const emit = (d) => {
      if (d < first) return true;
      if (until && d >= until) return false;
      if (n >= count) return false;
      if (d > to) return false;
      n += 1;
      if (inRange(d)) out.push(d);
      return true;
    };

    const atTimeOf = (day) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), first.getHours(), first.getMinutes());

    if (rule.freq === 'weekly') {
      const days = (rule.byWeekday && rule.byWeekday.length ? rule.byWeekday : [first.getDay()])
        .slice().sort((a, b) => ORDEN_SEMANA.indexOf(a) - ORDEN_SEMANA.indexOf(b));
      // lunes de la semana del inicio
      const offset = (first.getDay() + 6) % 7;
      let weekStart = du.addDays(du.startOfDay(first), -offset);
      for (let i = 0; i < MAX_ITER; i++) {
        for (const wd of days) {
          const day = du.addDays(weekStart, ORDEN_SEMANA.indexOf(wd));
          if (!emit(atTimeOf(day))) return out;
        }
        weekStart = du.addDays(weekStart, 7 * interval);
      }
      return out;
    }

    for (let i = 0; i < MAX_ITER; i++) {
      let d;
      if (rule.freq === 'daily') d = du.addDays(first, i * interval);
      else if (rule.freq === 'monthly') {
        const day = monthlyDay(new Date(first.getFullYear(), first.getMonth() + i * interval, 1), rule, first.getDate());
        if (!day) continue;
        d = atTimeOf(day);
      } else if (rule.freq === 'yearly') {
        d = du.addMonths(first, 12 * i * interval);
        if (d.getDate() !== first.getDate()) continue;
      } else {
        if (inRange(first)) out.push(first);
        return out;
      }
      if (!emit(d)) return out;
    }
    return out;
  }

  /** Siguiente repetición estrictamente posterior a `after` (o null si la serie terminó). */
  function nextAfter(start, rule, after) {
    const from = new Date(after.getTime() + 60000);
    const to = du.addDays(from, 400 * Math.max(1, (rule && rule.interval) || 1));
    const list = occurrences(start, rule, from, to);
    return list.length ? list[0] : null;
  }

  /**
   * Para `from: 'completion'`: la fecha de la siguiente vez = día de `now` + intervalo,
   * conservando la hora de `due`. Devuelve null si pasa de `until`.
   */
  function nextFromCompletion(due, rule, now) {
    const d = typeof due === 'string' ? du.parseLocal(due) : new Date(due);
    const iv = Math.max(1, rule.interval || 1);
    const base = du.startOfDay(now);
    let day;
    if (rule.freq === 'daily') day = du.addDays(base, iv);
    else if (rule.freq === 'weekly') day = du.addDays(base, 7 * iv);
    else if (rule.freq === 'monthly') day = du.addMonths(base, iv);
    else if (rule.freq === 'yearly') day = du.addMonths(base, 12 * iv);
    else return null;
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate(), d.getHours(), d.getMinutes());
    if (rule.until && next >= du.addDays(du.parseLocal(rule.until), 1)) return null;
    return next;
  }

  function joinList(items) {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
  }

  /** "cada lunes durante 4 semanas", "cada día", "cada 2 semanas"... */
  function describe(rule, { limit = true } = {}) {
    if (!rule || !rule.freq) return '';
    const iv = rule.interval || 1;
    let txt;
    if (rule.freq === 'daily') txt = iv === 1 ? 'cada día' : `cada ${iv} días`;
    else if (rule.freq === 'weekly') {
      const days = rule.byWeekday || [];
      const laborables = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
      if (laborables) txt = 'de lunes a viernes';
      else if (days.length) {
        const sorted = days.slice().sort((a, b) => ORDEN_SEMANA.indexOf(a) - ORDEN_SEMANA.indexOf(b));
        txt = `${iv === 1 ? 'cada' : `cada ${iv} semanas, los`} ${joinList(sorted.map((d) => du.DIAS[d]))}`;
      } else txt = iv === 1 ? 'cada semana' : `cada ${iv} semanas`;
    } else if (rule.freq === 'monthly') {
      const cada = iv === 1 ? 'cada mes' : `cada ${iv} meses`;
      if (isLastDay(rule)) txt = `el último día de ${cada}`;
      else if (isNthWeekday(rule)) txt = `el ${ORDINALES[rule.bySetPos] || `${rule.bySetPos}.º`} ${du.DIAS[rule.byWeekday[0]]} de ${cada}`;
      else txt = cada;
    }
    else if (rule.freq === 'yearly') txt = iv === 1 ? 'cada año' : `cada ${iv} años`;
    else return '';

    if (rule.from === 'completion') txt += ' desde que se completa';
    if (limit) txt += describeLimit(rule);
    return txt;
  }

  /** ", 4 veces" / " hasta el 3 de enero" / "" */
  function describeLimit(rule) {
    if (!rule) return '';
    if (rule.count) return `, ${rule.count} ${rule.count === 1 ? 'vez' : 'veces'}`;
    if (rule.until) {
      const u = du.parseLocal(rule.until);
      return ` hasta el ${u.getDate()} de ${du.MESES[u.getMonth()]}`;
    }
    return '';
  }

  /** Primera repetición a partir de `from` (incluido) para una regla que aún no tiene fecha de inicio. */
  function firstFrom(rule, from) {
    const base = du.startOfDay(from);
    const list = occurrences(base, rule && { ...rule, count: undefined, until: undefined }, base, du.addDays(base, 800));
    return list.length ? list[0] : base;
  }

  return { occurrences, nextAfter, nextFromCompletion, firstFrom, describe, describeLimit, ORDINALES };
});
