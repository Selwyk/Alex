/*
 * Cómo se le pide al modelo local que entienda una orden, y cómo se valida lo que responde.
 * Es código puro (sin Electron) para poder probarlo.
 */
const du = require('../../shared/dateutil');
const { summarize } = require('../../shared/parser');
const rec = require('../../shared/recurrence');

const SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['task', 'event'] },
    title: { type: 'string' },
    date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    time: { type: ['string', 'null'], description: 'HH:MM (24 h)' },
    endTime: { type: ['string', 'null'], description: 'HH:MM (24 h)' },
    repeat: {
      type: ['object', 'null'],
      properties: {
        freq: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'] },
        interval: { type: 'integer' },
        weekdays: { type: 'array', items: { type: 'integer' } },
        monthDay: { type: ['integer', 'null'], description: '-1 = último día del mes' },
        setPos: { type: ['integer', 'null'], description: '1..4 o -1: el primer/segundo/…/último <weekdays> del mes' },
        count: { type: ['integer', 'null'] },
        until: { type: ['string', 'null'] },
      },
      required: ['freq'],
    },
  },
  required: ['kind', 'title', 'date', 'time', 'endTime', 'repeat'],
};

function systemPrompt(now = new Date()) {
  const hoy = `${du.DIAS[now.getDay()]} ${du.toDateKey(now)}, ${du.formatTime(now)}`;
  const next7 = Array.from({ length: 7 }, (_, i) => {
    const d = du.addDays(now, i + 1);
    return `${du.DIAS[d.getDay()]} = ${du.toDateKey(d)}`;
  }).join('; ');
  return [
    'Eres Alex, un asistente que convierte órdenes en español en tareas o eventos de calendario.',
    `Ahora es ${hoy}. Próximos días: ${next7}.`,
    'Responde SOLO con un objeto JSON con estos campos:',
    '- kind: "event" para reuniones, citas, quedadas, comidas, clases, cumpleaños y cosas con hora en un lugar; "task" para recordatorios y cosas por hacer.',
    '- title: qué hay que hacer, corto, empezando en mayúscula, sin fechas ni horas ni "recuérdame".',
    '- date: fecha YYYY-MM-DD o null si no se dice.',
    '- time: hora HH:MM en 24 h o null. "las cinco de la tarde" = 17:00; sin indicar, de 1 a 7 suele ser por la tarde.',
    '- endTime: hora de fin HH:MM o null.',
    '- repeat: null si no se repite; si se repite { freq: daily|weekly|monthly|yearly, interval, weekdays: [0=domingo..6=sábado], monthDay: -1 si es el último día del mes o null, setPos: 1..4 o -1 para "el primer/…/último lunes de cada mes" o null, count: número de veces o null, until: YYYY-MM-DD o null }. Días laborables = weekly con weekdays [1,2,3,4,5].',
  ].join('\n');
}

const EXAMPLES = [
  ['recuérdame mañana a las nueve llamar al dentista', (now) => ({ kind: 'task', title: 'Llamar al dentista', date: du.toDateKey(du.addDays(now, 1)), time: '09:00', endTime: null, repeat: null })],
  ['pon una reunión con Marta los martes de 10 a 11 durante tres semanas', () => ({ kind: 'event', title: 'Reunión con Marta', date: null, time: '10:00', endTime: '11:00', repeat: { freq: 'weekly', interval: 1, weekdays: [2], count: 3, until: null } })],
  ['el último viernes de cada mes revisar las facturas', () => ({ kind: 'task', title: 'Revisar las facturas', date: null, time: null, endTime: null, repeat: { freq: 'monthly', interval: 1, weekdays: [5], setPos: -1, monthDay: null, count: null, until: null } })],
];

function messages(text, now = new Date()) {
  const msgs = [{ role: 'system', content: systemPrompt(now) }];
  for (const [q, a] of EXAMPLES) {
    msgs.push({ role: 'user', content: q });
    msgs.push({ role: 'assistant', content: JSON.stringify(a(now)) });
  }
  msgs.push({ role: 'user', content: String(text).slice(0, 500) });
  return msgs;
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && du.toDateKey(du.parseLocal(s)) === s;
const isTime = (s) => typeof s === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(s);
const pad = (s) => s.padStart(5, '0');

/** Convierte la respuesta del modelo al mismo formato que el intérprete por reglas. Devuelve null si no vale. */
function toResult(raw, now = new Date()) {
  let o = raw;
  if (typeof raw === 'string') {
    const m = /\{[\s\S]*\}/.exec(raw);
    if (!m) return null;
    try { o = JSON.parse(m[0]); } catch (_) { return null; }
  }
  if (!o || typeof o !== 'object') return null;
  const kind = o.kind === 'event' ? 'event' : 'task';
  const title = String(o.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) return null;

  let rule = null;
  if (o.repeat && typeof o.repeat === 'object' && ['daily', 'weekly', 'monthly', 'yearly'].includes(o.repeat.freq)) {
    rule = { freq: o.repeat.freq, interval: Math.max(1, Math.min(99, parseInt(o.repeat.interval, 10) || 1)) };
    const wd = Array.isArray(o.repeat.weekdays) ? [...new Set(o.repeat.weekdays.map(Number).filter((d) => d >= 0 && d <= 6))] : [];
    if (rule.freq === 'weekly' && wd.length) rule.byWeekday = wd;
    if (rule.freq === 'monthly') {
      const pos = parseInt(o.repeat.setPos, 10);
      if (wd.length === 1 && ((pos >= 1 && pos <= 5) || pos === -1)) Object.assign(rule, { byWeekday: wd, bySetPos: pos });
      else if (parseInt(o.repeat.monthDay, 10) === -1) rule.byMonthDay = [-1];
    }
    if (Number.isInteger(o.repeat.count) && o.repeat.count > 0) rule.count = Math.min(999, o.repeat.count);
    else if (isDate(o.repeat.until)) rule.until = o.repeat.until;
  }

  let date = isDate(o.date) ? o.date : null;
  const time = isTime(o.time) ? pad(o.time) : null;
  if (!date && rule && rule.freq === 'weekly' && rule.byWeekday) {
    // primer día de la serie a partir de hoy
    for (let i = 0; i < 7; i++) {
      const d = du.addDays(now, i);
      if (rule.byWeekday.includes(d.getDay())) { date = du.toDateKey(d); break; }
    }
  }
  if (!date && rule && (rule.bySetPos || rule.byMonthDay)) date = du.toDateKey(rec.firstFrom(rule, now));
  if (!date && time) {
    date = du.toDateKey(now);
    if (du.parseLocal(`${date}T${time}`) <= now) date = du.toDateKey(du.addDays(now, 1));
  }
  if (!date && rule) date = du.toDateKey(now);
  if (rule && rule.freq === 'weekly' && !rule.byWeekday && date) rule.byWeekday = [du.parseLocal(date).getDay()];

  const start = date ? (time ? `${date}T${time}` : date) : null;
  let end = null;
  if (kind === 'event' && start && time) {
    const s = du.parseLocal(start);
    let e = isTime(o.endTime) ? du.parseLocal(`${date}T${pad(o.endTime)}`) : new Date(s.getTime() + 3600000);
    if (e <= s) e = new Date(s.getTime() + 3600000);
    end = du.toLocalString(e);
  }
  const result = {
    kind, title, start, end, allDay: kind === 'event' ? !time : false, recurrence: rule,
    remind: kind === 'task' ? !!time : true, confidence: 0.9, source: 'ai',
  };
  result.summary = summarize(result, now);
  return result;
}

module.exports = { SCHEMA, systemPrompt, messages, toResult };
