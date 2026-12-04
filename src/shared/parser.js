/*
 * Intérprete de órdenes en español, sin servicios externos.
 *
 *   parse("Alex, recuérdame mañana a las nueve llamar al dentista", now)
 *     → { kind: 'task', title: 'Llamar al dentista', when: '2026-12-04T09:00', … }
 *
 *   parse("pon una reunión el próximo lunes a las ocho, que se repita los lunes durante cuatro semanas", now)
 *     → { kind: 'event', title: 'Reunión', start: '2026-12-07T08:00', recurrence: { freq: 'weekly', byWeekday: [1], until: … } }
 *
 * Funciona por reglas: busca expresiones de fecha, hora y repetición, las "consume" y lo que queda es el título.
 * Para buscar sin acentos ni mayúsculas se trabaja sobre una copia normalizada del texto con la misma longitud,
 * así las posiciones coinciden y el título conserva los acentos originales.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dateutil'), require('./recurrence'));
  else (root.AlexShared = root.AlexShared || {}).parser = factory(root.AlexShared.dateutil, root.AlexShared.recurrence);
})(typeof self !== 'undefined' ? self : this, function (du, rec) {
  'use strict';

  // ---------------------------------------------------------------- vocabulario
  const NUMEROS = {
    un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
    once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
    diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
    veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
    treinta: 30, 'treinta y uno': 31, 'treinta y un': 31, cuarenta: 40, cincuenta: 50, cien: 100,
  };
  const NUM_WORDS = Object.keys(NUMEROS).sort((a, b) => b.length - a.length).map((w) => w.replace(/ /g, '\\s+'));
  const NUM = `(?:\\d{1,3}|${NUM_WORDS.join('|')})`;

  const DIAS_SEMANA = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, sabados: 6, domingo: 0, domingos: 0 };
  const WD = '(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)';
  const WD_LIST = `${WD}(?:\\s*(?:,|y|e)\\s*${WD})*`;

  const ORDINAL_NUM = { primer: 1, primero: 1, segundo: 2, tercer: 3, tercero: 3, cuarto: 4, quinto: 5, ultimo: -1 };
  const ORD = '(?:primero|primer|segundo|tercero|tercer|cuarto|quinto|ultimo)';
  const PARTES_DIA = { manana: 9, tarde: 17, noche: 21, madrugada: 6 };

  const MESES = {
    enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7,
    septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
  };
  const MES = `(?:${Object.keys(MESES).join('|')})`;

  const EVENT_NOUNS = '(?:reunion(?:es)?|cita|evento|quedada|comida|cena|almuerzo|desayuno|videollamada|entrevista|clase|partido|cumpleanos|boda|viaje|vuelo|concierto|consulta|revision|visita|cafe)';

  function toNumber(token) {
    if (token == null) return null;
    const t = String(token).trim().replace(/\s+/g, ' ');
    if (/^\d+$/.test(t)) return parseInt(t, 10);
    return Object.prototype.hasOwnProperty.call(NUMEROS, t) ? NUMEROS[t] : null;
  }

  function normalize(text) {
    // carácter a carácter para conservar la longitud (á→a, ñ→n, Á→a)
    let out = '';
    for (const ch of text) {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      out += base.length === 1 ? base : (ch.length === 1 ? ch.toLowerCase() : ' '.repeat(ch.length));
    }
    return out.length === text.length ? out : text.toLowerCase();
  }

  function wdList(str) {
    const found = str.match(new RegExp(WD, 'g')) || [];
    return [...new Set(found.map((w) => DIAS_SEMANA[w]))];
  }

  // ---------------------------------------------------------------- motor de consumo
  class Cursor {
    constructor(text) {
      this.text = text;
      this.work = normalize(text);
      this.removed = new Array(text.length).fill(false);
    }

    /** Busca un patrón en la parte aún no consumida; si lo encuentra lo marca como usado y devuelve el match. */
    take(pattern, { keep = false } = {}) {
      const re = new RegExp(pattern, 'i');
      const m = re.exec(this.work);
      if (!m) return null;
      if (!keep) this.consume(m.index, m.index + m[0].length);
      return m;
    }

    consume(start, end) {
      for (let i = start; i < end; i++) this.removed[i] = true;
      this.work = this.work.slice(0, start) + '\u0000'.repeat(end - start) + this.work.slice(end);
    }

    rest() {
      let out = '';
      for (let i = 0; i < this.text.length; i++) out += this.removed[i] ? ' ' : this.text[i];
      return out;
    }
  }

  // límites de palabra que funcionan con el texto normalizado (solo ASCII)
  const B = '(?<![a-z0-9])';
  const E = '(?![a-z0-9])';

  // ---------------------------------------------------------------- extractores
  function extractRecurrence(c) {
    let rule = null;
    let explicit = false; // "que se repita…"
    if (c.take(`[,;]?\\s*${B}(?:y\\s+)?que\\s+se\\s+repita${E}`)) explicit = true;
    else if (c.take(`[,;]?\\s*${B}(?:y\\s+)?(?:repetir|repitelo|repetido|con\\s+repeticion)${E}`)) explicit = true;

    let m;
    let partOfDay = null;
    const CADA_MES = '(?:de\\s+cada\\s+mes|de\\s+todos\\s+los\\s+meses|cada\\s+mes)';
    if ((m = c.take(`${B}(?:el\\s+)?(${ORD})\\s+(${WD})\\s+${CADA_MES}${E}`)) ||
        (m = c.take(`${B}(?:cada|todos\\s+los)\\s+(${ORD})s?\\s+(${WD})\\s+(?:de|del)\\s+mes${E}`))) {
      // "el primer lunes de cada mes", "el último viernes de cada mes"
      rule = { freq: 'monthly', interval: 1, byWeekday: [DIAS_SEMANA[m[2]]], bySetPos: ORDINAL_NUM[m[1]] };
    } else if ((m = c.take(`${B}(?:el\\s+)?ultimo\\s+dia\\s+${CADA_MES}${E}`)) ||
        (m = c.take(`${B}(?:cada|todos\\s+los)\\s+ultimos?\\s+dias?\\s+(?:de|del)\\s+mes${E}`)) ||
        (m = c.take(`${B}(?:a|al)\\s+(?:final|fin)\\s+de\\s+cada\\s+mes${E}`))) {
      rule = { freq: 'monthly', interval: 1, byMonthDay: [-1] };
    } else if ((m = c.take(`${B}(?:de\\s+lunes\\s+a\\s+viernes|entre\\s+semana|(?:todos\\s+los\\s+|los\\s+|cada\\s+)?dias?\\s+(?:laborables?|de\\s+trabajo|habiles))${E}`))) {
      rule = { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] };
    } else if ((m = c.take(`${B}(?:(?:todos\\s+)?los\\s+fines\\s+de\\s+semana|cada\\s+fin\\s+de\\s+semana)${E}`))) {
      rule = { freq: 'weekly', interval: 1, byWeekday: [6, 0] };
    } else if ((m = c.take(`${B}(?:cada|todos\\s+los|todas\\s+las|los)\\s+(${WD_LIST})${E}`))) {
      rule = { freq: 'weekly', interval: 1, byWeekday: wdList(m[1]) };
    } else if (explicit && (m = c.take(`${B}(?:el\\s+)?(${WD_LIST})${E}`))) {
      rule = { freq: 'weekly', interval: 1, byWeekday: wdList(m[1]) };
    } else if ((m = c.take(`${B}cada\\s+(?:(${NUM})\\s+)?(dias?|semanas?|mes(?:es)?|anos?)${E}`))) {
      const unit = m[2];
      const iv = toNumber(m[1]) || 1;
      const freq = unit.startsWith('dia') ? 'daily' : unit.startsWith('semana') ? 'weekly' : unit.startsWith('mes') ? 'monthly' : 'yearly';
      rule = { freq, interval: iv };
    } else if ((m = c.take(`${B}(?:todos\\s+los\\s+(dias|meses|anos)|todas\\s+las\\s+(semanas)|(a\\s+diario|diariamente)|(semanalmente)|(mensualmente)|(anualmente))${E}`))) {
      const freq = (m[1] === 'dias' || m[3]) ? 'daily' : (m[2] || m[4]) ? 'weekly' : (m[1] === 'meses' || m[5]) ? 'monthly' : 'yearly';
      rule = { freq, interval: 1 };
    } else if ((m = c.take(`${B}(?:quincenalmente|cada\\s+quincena)${E}`))) {
      rule = { freq: 'weekly', interval: 2 };
    } else if ((m = c.take(`${B}(?:todas\\s+las|cada|por\\s+las)\\s+(manana|tarde|noche)s?${E}`))) {
      // "todas las mañanas", "cada noche", "por las tardes"
      rule = { freq: 'daily', interval: 1 };
      partOfDay = PARTES_DIA[m[1]];
    } else if ((m = c.take(`${B}(?:(?:tarea|recordatorio)\\s+|de\\s+forma\\s+|de\\s+manera\\s+)(diaria|semanal|quincenal|mensual|anual)${E}\\s*:?`)) ||
        (m = c.take(`${B}(diaria|semanal|quincenal|mensual|anual)${E}\\s*:`))) {
      // "tarea diaria: meditar", "de forma semanal"
      rule = { daily: { freq: 'daily', interval: 1 }, semanal: { freq: 'weekly', interval: 1 }, quincenal: { freq: 'weekly', interval: 2 },
        mensual: { freq: 'monthly', interval: 1 }, anual: { freq: 'yearly', interval: 1 } }[m[1] === 'diaria' ? 'daily' : m[1]];
    }
    if (rule && rule.freq === 'weekly' && rule.byWeekday && (m = c.take(`${B}cada\\s+(${NUM})\\s+semanas${E}`))) {
      // "los lunes cada dos semanas"
      rule.interval = toNumber(m[1]) || 1;
    }

    // límites: "durante cuatro semanas", "5 veces", "hasta el 20 de diciembre"
    let limit = null;
    if ((m = c.take(`[,;]?\\s*${B}durante\\s+(${NUM})\\s+(dias?|semanas?|mes(?:es)?|anos?)${E}`, { keep: true }))) {
      if (rule || explicit) {
        c.take(`[,;]?\\s*${B}durante\\s+(${NUM})\\s+(dias?|semanas?|mes(?:es)?|anos?)${E}`);
        const unit = m[2];
        limit = { n: toNumber(m[1]) || 1, unit: unit.startsWith('dia') ? 'day' : unit.startsWith('semana') ? 'week' : unit.startsWith('mes') ? 'month' : 'year' };
      }
    }
    if ((m = c.take(`${B}(?:un\\s+total\\s+de\\s+)?(${NUM})\\s+veces${E}`))) {
      limit = { count: toNumber(m[1]) };
    }
    let untilText = null;
    if ((m = c.take(`${B}hasta\\s+(?:el\\s+)?(?:dia\\s+)?(${NUM})\\s+de\\s+(${MES})(?:\\s+(?:de|del)\\s+(\\d{4}))?${E}`))) {
      untilText = { day: toNumber(m[1]), month: MESES[m[2]], year: m[3] ? +m[3] : null };
    } else if ((m = c.take(`${B}hasta\\s+(?:el\\s+)?(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{2,4}))?${E}`))) {
      untilText = { day: +m[1], month: +m[2] - 1, year: m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : null };
    } else if ((m = c.take(`${B}hasta\\s+(?:final|fin)\\s+de\\s+(?:mes|ano)${E}`, { keep: true }))) {
      c.take(`${B}hasta\\s+(?:final|fin)\\s+de\\s+(?:mes|ano)${E}`);
      untilText = { endOf: /mes/.test(m[0]) ? 'month' : 'year' };
    }

    if (!rule && explicit && (limit || untilText)) {
      // "que se repita durante 4 semanas" → semanal desde el día de inicio
      const unitFreq = limit && limit.unit ? { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }[limit.unit] : 'weekly';
      rule = { freq: unitFreq, interval: 1 };
    }
    if (rule && !rule.byWeekday) delete rule.byWeekday;
    return rule ? { rule, limit, untilText, partOfDay } : null;
  }

  function hourFromMatch(hTok, minTok, frac, period, defaultPm) {
    let h = toNumber(hTok);
    if (h == null || h > 24) return null;
    let min = minTok != null ? parseInt(minTok, 10) : 0;
    if (frac) {
      if (/media/.test(frac)) min = 30;
      else if (/y\s+cuarto/.test(frac)) min = 15;
      else if (/menos\s+cuarto/.test(frac)) { h -= 1; min = 45; }
      else {
        const mm = /(y|menos)\s+(.+?)(?:\s+minutos?)?$/.exec(frac);
        if (mm) {
          const v = toNumber(mm[2]);
          if (v != null) { if (mm[1] === 'y') min = v; else { h -= 1; min = 60 - v; } }
        }
      }
    }
    if (period) {
      if (/tarde|noche|pm|p\.\s?m/.test(period) && h < 12) h += 12;
      if (/(manana|madrugada|am|a\.\s?m)/.test(period) && h === 12) h = 0;
      if (/mediodia/.test(period) && h < 5) h += 12;
    } else if (defaultPm && h >= 1 && h <= 6) {
      h += 12; // "a las cinco" casi siempre es por la tarde
    }
    if (h === 24) h = 0;
    if (h < 0) h += 24;
    if (min > 59) return null;
    return { h, min };
  }

  const PERIOD = '(?:\\s+(?:de\\s+la\\s+(?:manana|tarde|noche|madrugada)|del\\s+mediodia|de\\s+la\\s+mediodia|en\\s+punto|a\\.?\\s?m\\.?|p\\.?\\s?m\\.?|am|pm))?';
  const FRAC = '(?:\\s+(?:y\\s+media|y\\s+cuarto|menos\\s+cuarto|(?:y|menos)\\s+' + NUM + '(?:\\s+minutos?)?))?';
  const HOUR = `(\\d{1,2}|${NUM})(?:(?::|\\.|h)(\\d{2}))?`;

  function extractTime(c) {
    let m;
    // rango "de 9 a 10", "de las nueve a las diez y media"
    if ((m = c.take(`${B}(?:desde\\s+|de\\s+)(?:las?\\s+)?${HOUR}(${FRAC})(${PERIOD})\\s+(?:a|hasta)\\s+(?:las?\\s+)?${HOUR}(${FRAC})(${PERIOD})${E}`))) {
      const p2 = (m[8] || '').trim();
      const p1 = (m[4] || '').trim() || p2;
      const start = hourFromMatch(m[1], m[2], (m[3] || '').trim(), p1, true);
      const end = hourFromMatch(m[5], m[6], (m[7] || '').trim(), p2 || p1, true);
      if (start && end) {
        if (end.h * 60 + end.min <= start.h * 60 + start.min && end.h < 12) end.h += 12;
        return { start, end };
      }
    }
    if ((m = c.take(`${B}(?:a\\s+eso\\s+de|alrededor\\s+de|a|para|sobre|hacia)\\s+(?:las?\\s+)${HOUR}(${FRAC})(${PERIOD})(?:\\s*h(?:oras|rs)?)?${E}`))) {
      const t = hourFromMatch(m[1], m[2], (m[3] || '').trim(), (m[4] || '').trim(), true);
      if (t) return { start: t };
    }
    if ((m = c.take(`${B}(\\d{1,2})(?::(\\d{2}))\\s*(${PERIOD})${E}`)) || (m = c.take(`${B}(\\d{1,2})\\s*(?:h|hrs)(${PERIOD})${E}`))) {
      const t = hourFromMatch(m[1], m.length > 3 ? m[2] : null, '', (m[m.length - 1] || '').trim(), false);
      if (t) return { start: t };
    }
    if ((m = c.take(`${B}(\\d{1,2})\\s*(am|pm|a\\.\\s?m\\.|p\\.\\s?m\\.)`))) {
      const t = hourFromMatch(m[1], null, '', m[2], false);
      if (t) return { start: t };
    }
    if (c.take(`${B}(?:a|al|hacia\\s+el)\\s+mediodia${E}`)) return { start: { h: 12, min: 0 } };
    if (c.take(`${B}a\\s+medianoche${E}`)) return { start: { h: 23, min: 59 } };
    return null;
  }

  function extractPartOfDay(c) {
    const m = c.take(`${B}(?:por\\s+la|por\\s+las|esta|a\\s+la|de)\\s+(manana|tarde|noche|madrugada)s?${E}`);
    if (!m) return null;
    return PARTES_DIA[m[1]];
  }

  function extractDuration(c) {
    let m;
    if ((m = c.take(`${B}(?:durante|de|por)\\s+(?:una\\s+)?hora\\s+y\\s+media${E}`))) return 90;
    if ((m = c.take(`${B}(?:durante|de|por)\\s+media\\s+hora${E}`))) return 30;
    if ((m = c.take(`${B}(?:durante|de|por)\\s+(${NUM})\\s+(horas?|minutos?|min)(\\s+y\\s+media)?${E}`))) {
      const n = toNumber(m[1]);
      if (n) return m[2].startsWith('h') ? n * 60 + (m[3] ? 30 : 0) : n;
    }
    return null;
  }

  function nextWeekday(from, wd, allowToday = false) {
    const base = du.startOfDay(from);
    let delta = (wd - base.getDay() + 7) % 7;
    if (delta === 0 && !allowToday) delta = 7;
    return du.addDays(base, delta);
  }

  function extractDate(c, now) {
    const today = du.startOfDay(now);
    let m;
    if (c.take(`${B}pasado\\s+manana${E}`)) return { date: du.addDays(today, 2) };
    if (c.take(`${B}(?:el\\s+dia\\s+de\\s+)?hoy${E}`)) return { date: today };
    if ((m = c.take(`${B}esta\\s+(manana|tarde|noche)${E}`))) return { date: today, partOfDay: { manana: 9, tarde: 17, noche: 21 }[m[1]] };
    if (c.take(`${B}(?:de\\s+)?manana${E}`)) return { date: du.addDays(today, 1) };
    if ((m = c.take(`${B}(?:el\\s+|este\\s+|esta\\s+)?(?:proximo|siguiente)\\s+(${WD})${E}`)) ||
        (m = c.take(`${B}(?:el\\s+)?(${WD})\\s+(?:que\\s+viene|proximo|de\\s+la\\s+semana\\s+que\\s+viene)${E}`))) {
      return { date: nextWeekday(now, DIAS_SEMANA[m[1]]) };
    }
    if ((m = c.take(`${B}(?:el\\s+|este\\s+|para\\s+el\\s+)?(${WD})${E}`))) {
      return { date: nextWeekday(now, DIAS_SEMANA[m[1]], /este/.test(m[0])) };
    }
    if ((m = c.take(`${B}(?:el\\s+)?(?:dia\\s+)?(${NUM})\\s+de\\s+(${MES})(?:\\s+(?:de|del)\\s+(\\d{4}))?${E}`))) {
      const day = toNumber(m[1]);
      const month = MESES[m[2]];
      let year = m[3] ? +m[3] : today.getFullYear();
      let d = new Date(year, month, day);
      if (!m[3] && d < today) d = new Date(year + 1, month, day);
      if (d.getMonth() === month) return { date: d };
    }
    if ((m = c.take(`${B}(?:el\\s+)?(?:dia\\s+)?(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{2,4}))?${E}`))) {
      const day = +m[1];
      const month = +m[2] - 1;
      let year = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : today.getFullYear();
      let d = new Date(year, month, day);
      if (!m[3] && d < today) d = new Date(year + 1, month, day);
      if (d.getMonth() === month) return { date: d };
    }
    if ((m = c.take(`${B}(?:dentro\\s+de|en)\\s+(${NUM}|un\\s+par\\s+de)\\s+(minutos?|min|horas?|dias?|semanas?|mes(?:es)?)${E}`))) {
      const n = /par/.test(m[1]) ? 2 : toNumber(m[1]);
      const unit = m[2];
      if (unit.startsWith('min')) return { date: new Date(now.getTime() + n * 60000), exactTime: true };
      if (unit.startsWith('hora')) return { date: new Date(now.getTime() + n * 3600000), exactTime: true };
      if (unit.startsWith('dia')) return { date: du.addDays(today, n) };
      if (unit.startsWith('semana')) return { date: du.addDays(today, 7 * n) };
      return { date: du.addMonths(today, n) };
    }
    if ((m = c.take(`${B}(?:dentro\\s+de|en)\\s+media\\s+hora${E}`))) return { date: new Date(now.getTime() + 30 * 60000), exactTime: true };
    if (c.take(`${B}(?:el\\s+|este\\s+)?(?:finde|fin\\s+de\\s+semana)(?:\\s+que\\s+viene)?${E}`)) return { date: nextWeekday(now, 6, true) };
    if (c.take(`${B}(?:la\\s+semana\\s+que\\s+viene|la\\s+proxima\\s+semana)${E}`)) return { date: nextWeekday(now, 1) };
    if (c.take(`${B}(?:el\\s+mes\\s+que\\s+viene|el\\s+proximo\\s+mes)${E}`)) return { date: new Date(today.getFullYear(), today.getMonth() + 1, 1) };
    if ((m = c.take(`${B}el\\s+(?:dia\\s+)?(\\d{1,2}|${NUM})${E}(?!\\s*(?:h|:|horas|minutos|veces))`))) {
      const day = toNumber(m[1]);
      if (day >= 1 && day <= 31) {
        let d = new Date(today.getFullYear(), today.getMonth(), day);
        if (d < today) d = new Date(today.getFullYear(), today.getMonth() + 1, day);
        return { date: d };
      }
    }
    return null;
  }

  function extractIntent(c) {
    // tarea explícita
    if (c.take(`^\\s*${B}(?:(?:crea(?:me)?|anade(?:me)?|pon(?:me)?|apunta(?:me)?|anota(?:me)?|nueva)\\s+(?:una\\s+)?)?tarea(?:\\s*:|\\s+(?:de|para|que\\s+es))?${E}`)) return 'task';
    if (c.take(`${B}(?:recuerdame|recordarme|recuerda(?:me)?|no\\s+me\\s+dejes\\s+olvidar|que\\s+no\\s+se\\s+me\\s+olvide|avisame(?:\\s+(?:de|para))?|apunta(?:me)?|anota(?:me)?)${E}(?:\\s+que)?`)) return 'task';
    // evento explícito: "pon una reunión", "agenda una cita", "tengo cita"
    let m = c.take(`${B}(?:pon(?:me)?|crea(?:me)?|anade(?:me)?|agenda(?:me)?|programa(?:me)?|organiza|reserva|apunta(?:me)?|tengo|hay|nuevo|nueva)\\s+(?:una?\\s+|el\\s+|la\\s+)?(?=${EVENT_NOUNS}${E})`);
    if (m) return 'event';
    if (c.take(`${B}(?:pon(?:me)?|crea(?:me)?|anade(?:me)?|agenda(?:me)?)\\s+(?:en\\s+(?:el|mi)\\s+(?:calendario|agenda)\\s+)`)) return 'event';
    if (c.take(`${B}(?:en\\s+(?:el|mi)\\s+(?:calendario|agenda))${E}`)) return 'event';
    if (c.take(`${B}(?:tengo\\s+que|hay\\s+que|debo)${E}`)) return 'task';
    if (c.take(`^\\s*(?:pon(?:me)?|crea(?:me)?|anade(?:me)?)${E}`, { keep: true })) {
      c.take(`^\\s*(?:pon(?:me)?|crea(?:me)?|anade(?:me)?)${E}`);
      return null;
    }
    return null;
  }

  const LEFTOVER_RE = new RegExp(`${B}(?:\\d{1,2}(?::\\d{2})?|lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|manana|tarde|noche|mediodia|semanas?|mes(?:es)?|horas?|minutos?|dias?|cada|todos|todas|proximo|proxima|siguiente|hasta|durante|veces|${MES})${E}`, 'g');

  function cleanTitle(raw) {
    let t = raw.replace(/\s+/g, ' ').trim();
    const LEAD = /^(?:[,.;:!¡¿?\-–]+|que|de|del|para|el|la|los|las|un|una|y|a|al|en|con\s+(?=repetir)|sobre|por)\s+/i;
    const TRAIL = /\s*(?:[,.;:!¡¿?\-–]+|\s(?:que|de|para|el|la|y|a|al|en|con|desde))$/i;
    let prev;
    do {
      prev = t;
      t = t.replace(/^[,.;:!¡¿?\-–\s]+/, '').replace(/[,.;:!¡¿?\-–\s]+$/, '');
      t = t.replace(LEAD, '').replace(TRAIL, '');
    } while (t !== prev);
    t = t.replace(/\s+([,.;:])/g, '$1').replace(/([,;])(?=[,;])/g, '').replace(/,\s*,/g, ',');
    if (!t) return '';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // ---------------------------------------------------------------- API
  /**
   * @param {string} text  Orden tal como la escribe o dicta la persona.
   * @param {Date} [now]
   * @returns {{kind:'task'|'event', title:string, start:string|null, end:string|null, allDay:boolean,
   *            recurrence:object|null, remind:boolean, summary:string, confidence:number}}
   */
  function parse(text, now = new Date()) {
    const original = String(text || '').trim();
    const c = new Cursor(original);

    c.take(`^\\s*(?:oye\\s+|hey\\s+|hola\\s+)?alex${E}[\\s,:.!]*`);
    c.take(`[,]?\\s*${B}por\\s+favor${E}[,]?`);

    let intent = extractIntent(c);
    const recurrence = extractRecurrence(c);
    const time = extractTime(c);
    const duration = extractDuration(c);
    const dateInfo = extractDate(c, now);
    const partOfDay = !time ? (recurrence && recurrence.partOfDay) || extractPartOfDay(c) || (dateInfo && dateInfo.partOfDay) : null;

    const rest = c.rest();
    const restNorm = normalize(rest);
    if (!intent) {
      intent = new RegExp(`${B}${EVENT_NOUNS}${E}`).test(restNorm) ? 'event' : 'task';
    }

    let title = cleanTitle(rest);
    if (!title) title = intent === 'event' ? 'Evento' : 'Tarea';

    // ---- calcular fecha/hora
    let startDate = null;
    let hasTime = false;
    if (dateInfo && dateInfo.exactTime) {
      startDate = new Date(dateInfo.date);
      startDate.setSeconds(0, 0);
      hasTime = true;
    } else {
      const t = time ? time.start : partOfDay != null ? { h: partOfDay, min: 0 } : null;
      let day = dateInfo ? dateInfo.date : null;
      if (!day && recurrence && recurrence.rule.freq === 'weekly' && recurrence.rule.byWeekday && recurrence.rule.byWeekday.length) {
        // "cada lunes": el próximo de esos días (hoy vale si la hora aún no ha pasado)
        const cands = recurrence.rule.byWeekday.map((wd) => {
          let d = nextWeekday(now, wd, true);
          if (du.sameDay(d, now) && (!t || t.h * 60 + t.min <= now.getHours() * 60 + now.getMinutes())) d = du.addDays(d, 7);
          return d;
        });
        day = cands.sort((a, b) => a - b)[0];
      }
      const rr = recurrence && recurrence.rule;
      if (!day && rr && rr.freq === 'monthly' && (rr.bySetPos || rr.byMonthDay)) {
        // "el primer lunes de cada mes": la primera que toque (hoy vale si la hora aún no ha pasado)
        day = rec.firstFrom(rr, now);
        if (du.sameDay(day, now) && (!t || t.h * 60 + t.min <= now.getHours() * 60 + now.getMinutes())) day = rec.firstFrom(rr, du.addDays(now, 1));
      }
      if (!day && t) {
        day = du.startOfDay(now);
        if (t.h * 60 + t.min <= now.getHours() * 60 + now.getMinutes()) day = du.addDays(day, 1);
      }
      if (!day && recurrence) day = du.startOfDay(now);
      if (day) {
        startDate = new Date(day);
        if (t) { startDate.setHours(t.h, t.min, 0, 0); hasTime = true; }
      }
    }

    // ---- regla de repetición final
    let rule = null;
    if (recurrence) {
      rule = { ...recurrence.rule };
      const base = startDate || du.startOfDay(now);
      if (rule.freq === 'weekly' && !rule.byWeekday && base) rule.byWeekday = [base.getDay()];
      const lim = recurrence.limit;
      if (lim && lim.count) rule.count = lim.count;
      else if (lim && lim.unit) {
        let end;
        if (lim.unit === 'day') end = du.addDays(base, lim.n);
        else if (lim.unit === 'week') end = du.addDays(base, 7 * lim.n);
        else if (lim.unit === 'month') end = du.addMonths(base, lim.n);
        else end = du.addMonths(base, 12 * lim.n);
        rule.until = du.toDateKey(du.addDays(end, -1));
      }
      const u = recurrence.untilText;
      if (u) {
        if (u.endOf === 'month') rule.until = du.toDateKey(new Date(base.getFullYear(), base.getMonth() + 1, 0));
        else if (u.endOf === 'year') rule.until = du.toDateKey(new Date(base.getFullYear(), 11, 31));
        else {
          let y = u.year || base.getFullYear();
          let d = new Date(y, u.month, u.day);
          if (!u.year && d < du.startOfDay(base)) d = new Date(y + 1, u.month, u.day);
          rule.until = du.toDateKey(d);
        }
      }
    }

    let end = null;
    if (intent === 'event' && startDate && hasTime) {
      let endDate;
      if (time && time.end) {
        endDate = new Date(startDate);
        endDate.setHours(time.end.h, time.end.min, 0, 0);
        if (endDate <= startDate) endDate = du.addDays(endDate, 1);
      } else {
        endDate = new Date(startDate.getTime() + (duration || 60) * 60000);
      }
      end = du.toLocalString(endDate, true);
    }

    const start = startDate ? du.toLocalString(startDate, hasTime) : null;
    const result = {
      kind: intent,
      title,
      start,
      end,
      allDay: intent === 'event' ? !hasTime : false,
      recurrence: rule,
      remind: intent === 'task' ? hasTime : true,
      confidence: (startDate ? 0.5 : 0.2) + (title && !/^(Tarea|Evento)$/.test(title) ? 0.4 : 0) + (hasTime ? 0.1 : 0),
    };
    // si en el título quedan palabras de fecha, hora o repetición, probablemente no se entendió del todo
    const leftovers = normalize(title).match(LEFTOVER_RE);
    if (leftovers) {
      result.confidence = Math.max(0.1, result.confidence - 0.45);
      result.leftovers = [...new Set(leftovers.map((w) => w.trim()))];
    }
    result.summary = summarize(result, now);
    return result;
  }

  function summarize(r, now = new Date()) {
    const what = r.kind === 'event' ? 'Evento' : 'Tarea';
    let s = `${what} «${r.title}»`;
    if (r.start) {
      const startD = du.parseLocal(r.start);
      if (r.recurrence) {
        s += `, ${rec.describe(r.recurrence, { limit: false })}`;
        s += du.hasTime(r.start) ? ` a las ${du.formatTime(startD)}` : '';
        s += `, desde ${du.formatDay(startD, now).replace(/^el /, 'el ')}`;
        if (r.recurrence.until) {
          const n = rec.occurrences(r.start, r.recurrence, startD, du.addDays(du.parseLocal(r.recurrence.until), 1)).length;
          s += ` (${n} ${n === 1 ? 'vez' : 'veces'}, hasta el ${du.parseLocal(r.recurrence.until).getDate()} de ${du.MESES[du.parseLocal(r.recurrence.until).getMonth()]})`;
        } else s += rec.describeLimit(r.recurrence);
      } else {
        s += ` ${du.describeWhen(r.start, now)}`;
      }
      if (r.kind === 'event' && r.end) {
        const mins = Math.round((du.parseLocal(r.end) - startD) / 60000);
        if (mins !== 60) s += ` (${mins >= 60 ? `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}` : `${mins} min`})`;
      }
    } else {
      s += ' sin fecha';
    }
    return s;
  }

  return { parse, summarize, normalize, toNumber };
});
