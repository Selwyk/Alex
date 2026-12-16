/* Utilidades del panel: estado compartido, consultas sobre los datos y pequeños componentes. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const rec = AlexShared.recurrence;
  const { icon } = AlexIcons;

  const state = {
    tasks: [],
    events: [],
    ownCalendars: [], // calendarios propios además del de Alex: [{ id, name, color }]
    external: [], // eventos de calendarios externos (solo lectura)
    calendarStatus: {},
    settings: {},
    file: '',
    view: 'inicio',
    calMonth: null, // Date (día 1 del mes visible)
    calSelected: null, // 'YYYY-MM-DD'
    taskFilter: 'pendientes',
    notes: [],
    stickies: {}, // { [noteId]: { open, onTop, … } } post-its de este equipo
    noteFilter: 'todas',
    noteQuery: '',
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function hydrateIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach((n) => {
      if (n.dataset.iconDone) return;
      n.insertAdjacentHTML('afterbegin', icon(n.dataset.icon));
      n.dataset.iconDone = '1';
    });
  }

  // ------------------------------------------------------------ consultas
  function pendingTasks() {
    return state.tasks.filter((t) => !t.done);
  }

  function taskBucket(t, now = new Date()) {
    if (!t.due) return 'nodate';
    const d = du.parseLocal(t.due);
    const diff = du.diffDays(d, now);
    if (diff < 0 || (diff === 0 && du.hasTime(t.due) && d < now)) return 'overdue';
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    if (diff < 7) return 'week';
    return 'later';
  }

  function sortTasks(list) {
    return list.slice().sort((a, b) => {
      if (!a.due && !b.due) return (a.createdAt || '').localeCompare(b.createdAt || '');
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due.localeCompare(b.due);
    });
  }

  /** Repeticiones de todos los eventos entre dos fechas: [{ event, start: Date, end: Date }] */
  function eventOccurrences(from, to) {
    const out = [];
    const hiddenEv = state.settings.hiddenEvents || [];
    const own = {};
    (state.ownCalendars || []).forEach((c) => { own[c.id] = c; });
    for (const e0 of state.events.concat(state.external || [])) {
      if (!e0.start) continue;
      // los eventos de un calendario propio se pintan con el color y el nombre de su calendario
      const oc = e0.calendarId && own[e0.calendarId];
      const e = oc ? { ...e0, color: oc.color, calendarName: oc.name } : e0;
      const hid = e.readOnly ? hiddenEv.filter((h) => h.id === e.id) : [];
      if (hid.some((h) => !h.date)) continue; // oculto entero
      const startD = du.parseLocal(e.start);
      const endD = e.end ? du.parseLocal(e.end) : null;
      const dur = endD ? endD - startD : (e.allDay ? 0 : 3600000);
      // un evento que empezó antes del rango puede seguir en curso
      const occ = rec.occurrences(e.start, e.recurrence, new Date(from.getTime() - Math.max(0, dur)), to);
      for (const o of occ) {
        const end = new Date(o.getTime() + dur);
        if (end < from && !(e.allDay && du.sameDay(o, from))) continue;
        if (e.exdates && e.exdates.length && (e.exdates.includes(du.toLocalString(o, !e.allDay)) || e.exdates.includes(du.toDateKey(o)))) continue;
        if (hid.length && hid.some((h) => h.date === du.toDateKey(o))) continue; // solo ese día
        out.push({ event: e, start: o, end });
      }
    }
    return out.sort((a, b) => (a.event.allDay === b.event.allDay ? a.start - b.start : a.event.allDay ? -1 : 1));
  }

  function eventsOnDay(day) {
    const from = du.startOfDay(day);
    const to = new Date(from.getTime() + 86400000 - 1);
    return eventOccurrences(from, to).filter((o) => du.sameDay(o.start, day) || (o.start < from && o.end > from));
  }

  /** ¿Se muestra este evento? Los calendarios ocultos (settings.hiddenCalendars) no se pintan; el propio es 'own'. */
  function calendarVisible(o) {
    const hidden = state.settings.hiddenCalendars || [];
    const e = o.event || o;
    return !hidden.includes(e.calendarId || 'own');
  }

  function tasksOnDay(day) {
    const key = du.toDateKey(day);
    return state.tasks.filter((t) => t.due && t.due.slice(0, 10) === key);
  }

  // ------------------------------------------------------------ componentes
  function taskRow(t, { compact = false } = {}) {
    const now = new Date();
    const bucket = taskBucket(t, now);
    const chips = [];
    const parent = t.parentId && state.tasks.find((x) => x.id === t.parentId);
    if (parent) chips.push(`<span class="chip sub" title="Subtarea de «${esc(parent.title)}»">${icon('subtask')}${esc(parent.title)}</span>`);
    const kids = state.tasks.filter((x) => x.parentId === t.id);
    if (kids.length) {
      const doneKids = kids.filter((x) => x.done).length;
      chips.push(`<span class="chip ${doneKids === kids.length ? 'accent' : ''}" title="Subtareas hechas">${icon('subtask')}${doneKids}/${kids.length}</span>`);
    }
    if (t.due) chips.push(`<span class="chip ${bucket === 'overdue' && !t.done ? 'danger' : bucket === 'today' ? 'accent' : ''}">${icon('clock')}${esc(du.shortWhen(t.due, now))}</span>`);
    if (t.recurrence) chips.push(`<span class="chip" title="${esc(rec.describe(t.recurrence))}">${icon('repeat')}${esc(rec.describe(t.recurrence, { limit: false }))}</span>`);
    if (t.remind && t.due && du.hasTime(t.due) && !compact) chips.push(`<span class="chip ghost" title="Te avisaré a esa hora">${icon('bell')}</span>`);
    return `
      <li class="task ${t.done ? 'done' : ''}" data-id="${t.id}">
        <button class="check" data-action="toggle" title="${t.done ? 'Marcar como pendiente' : 'Completar'}" aria-label="Completar">
          <svg viewBox="0 0 24 24"><path d="m6.5 12.5 3.6 3.6L17.5 8.7"/></svg>
        </button>
        <div class="task-body" data-action="edit">
          <div class="task-title">${esc(t.title)}</div>
          ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
        </div>
        ${compact ? '' : `<button class="row-btn" data-action="delete" title="Eliminar">${icon('trash')}</button>`}
      </li>`;
  }

  function eventRow(o, { showDay = false } = {}) {
    const e = o.event;
    const now = new Date();
    const time = e.allDay ? 'Todo el día' : `${du.formatTime(o.start)}${e.end ? ` – ${du.formatTime(o.end)}` : ''}`;
    const live = !e.allDay && o.start <= now && o.end > now;
    return `
      <li class="event ${live ? 'live' : ''} ${e.readOnly ? 'external' : ''}" data-id="${esc(e.id)}" data-date="${du.toDateKey(o.start)}" data-action="edit-event" ${e.readOnly ? `title="${esc(e.calendarName)} · solo lectura"` : ''}>
        <span class="event-bar" ${e.color ? `style="background:${esc(e.color)}"` : ''}></span>
        <div class="event-body">
          <div class="event-title">${esc(e.title)}${e.recurrence ? ` <span class="mini">${icon('repeat')}</span>` : ''}</div>
          <div class="event-meta">${e.readOnly ? `<span class="cal-name" style="color:${esc(e.color)}">${esc(e.calendarName)}</span> · ` : e.calendarId && e.calendarName ? `<span class="cal-name" style="color:${esc(e.color)}">${esc(e.calendarName)}</span> · ` : ''}${showDay ? `${esc(du.shortWhen(du.toDateKey(o.start), now))} · ` : ''}${esc(time)}${e.location ? ` · ${esc(e.location)}` : ''}${live ? ' · <b>ahora</b>' : ''}</div>
        </div>
      </li>`;
  }

  function empty(text, face = 'happy') {
    return `<div class="empty" data-face="${face}"><div class="empty-face"></div><p>${esc(text)}</p></div>`;
  }

  function mountEmptyFaces(root) {
    root.querySelectorAll('.empty-face').forEach((n) => {
      if (n.dataset.ready) return;
      const f = AlexFace.create(n, { tilt: false });
      f.setBaseExpression(n.parentElement.dataset.face || 'happy');
      n.dataset.ready = '1';
    });
  }

  // ------------------------------------------------------------ avisos
  function toast(message, { action, onAction, kind = 'ok', ms = 5000 } = {}) {
    const root = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `<span class="toast-msg">${message}</span>${action ? `<button class="toast-btn">${esc(action)}</button>` : ''}`;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const close = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); };
    if (action) el.querySelector('.toast-btn').addEventListener('click', () => { onAction && onAction(); close(); });
    setTimeout(close, ms);
    return close;
  }

  function greeting(now = new Date()) {
    const h = now.getHours();
    if (h < 6) return 'Buenas noches';
    if (h < 13) return 'Buenos días';
    if (h < 21) return 'Buenas tardes';
    return 'Buenas noches';
  }

  window.UI = {
    state, esc, icon, hydrateIcons, pendingTasks, taskBucket, sortTasks, eventOccurrences, eventsOnDay, calendarVisible, tasksOnDay,
    taskRow, eventRow, empty, mountEmptyFaces, toast, greeting,
  };
})();
