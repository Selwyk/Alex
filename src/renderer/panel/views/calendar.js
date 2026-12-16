/* Calendario mensual con la lista del día seleccionado. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const { state, esc, icon } = UI;
  window.Views = window.Views || {};
  /* Agenda de la ventana grande: el día elegido y, debajo, los días siguientes con algo apuntado. */
  const AGENDA_DAYS = 45;
  function agenda(sel, now, showTasks) {
    const from = du.startOfDay(sel);
    const to = du.addDays(from, AGENDA_DAYS);
    const days = {};
    const day = (k) => (days[k] = days[k] || []);
    UI.eventOccurrences(from, to).filter(UI.calendarVisible).forEach((o) => {
      const k = du.toDateKey(o.start < from ? from : o.start);
      day(k).push({ at: o.event.allDay || o.start < from ? '00:00' : du.formatTime(o.start).padStart(5, '0'), html: UI.eventRow(o) });
    });
    if (showTasks) {
      const f = state.calSelected;
      const t = du.toDateKey(to);
      state.tasks.filter((x) => x.due && x.due.slice(0, 10) >= f && x.due.slice(0, 10) < t).forEach((x) => {
        day(x.due.slice(0, 10)).push({ at: x.done ? '99:99' : x.due.length > 10 ? x.due.slice(11, 16) : '00:00', html: UI.taskRow(x, { compact: true }) });
      });
    }
    const keys = Object.keys(days).sort();
    if (!days[state.calSelected]) keys.unshift(state.calSelected);
    const title = (d) => esc(du.formatDay(d, now).replace(/^el /, '').replace(/^./, (c) => c.toUpperCase()));
    const section = (k, first) => {
      const d = du.parseLocal(k);
      const items = (days[k] || []).sort((a, b) => a.at.localeCompare(b.at));
      const head = first
        ? `<div class="day-title">${title(d)}</div><div class="day-sub">${d.getDate()} de ${du.MESES[d.getMonth()]}</div>`
        : `<div class="agenda-day">${title(d)}${/\d/.test(du.formatDay(d, now)) ? '' : ` · ${d.getDate()} de ${du.MESES[d.getMonth()]}`}</div>`;
      return `${head}${items.length ? `<ul class="list">${items.map((i) => i.html).join('')}</ul>` : '<p class="muted small">Sin eventos.</p>'}`;
    };
    return `${keys.map((k, i) => section(k, i === 0)).join('')}
      <button class="pill wide" data-new="event" data-date="${state.calSelected}">${icon('plus')}Añadir evento este día</button>`;
  }

  const HEAD = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

  window.Views.calendario = {
    title: () => 'Calendario',
    sub: () => {
      const m = state.calMonth || new Date();
      return `${du.MESES[m.getMonth()].replace(/^./, (c) => c.toUpperCase())} de ${m.getFullYear()}`;
    },
    render(root, opts = {}) {
      const MAXEV = opts.big ? 4 : 2;
      const now = new Date();
      if (!state.calMonth) state.calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      if (!state.calSelected) state.calSelected = du.toDateKey(now);
      const m = state.calMonth;
      const first = new Date(m.getFullYear(), m.getMonth(), 1);
      const gridStart = du.addDays(first, -((first.getDay() + 6) % 7));
      const gridEnd = du.addDays(gridStart, 42);
      const occ = UI.eventOccurrences(gridStart, gridEnd).filter(UI.calendarVisible);
      const byDay = {};
      occ.forEach((o) => { (byDay[du.toDateKey(o.start)] = byDay[du.toDateKey(o.start)] || []).push(o); });
      const taskDays = {};
      state.tasks.forEach((t) => { if (t.due && !t.done) taskDays[t.due.slice(0, 10)] = (taskDays[t.due.slice(0, 10)] || 0) + 1; });

      let cells = '';
      for (let i = 0; i < 42; i++) {
        const d = du.addDays(gridStart, i);
        const key = du.toDateKey(d);
        const list = byDay[key] || [];
        const cls = [
          'day',
          d.getMonth() !== m.getMonth() ? 'other' : '',
          du.sameDay(d, now) ? 'today' : '',
          key === state.calSelected ? 'selected' : '',
          d.getDay() === 0 || d.getDay() === 6 ? 'weekend' : '',
        ].join(' ');
        cells += `
          <button class="${cls}" data-day="${key}">
            <span class="day-num">${d.getDate()}${taskDays[key] ? `<span class="task-dot" title="${taskDays[key]} tarea(s)"></span>` : ''}</span>
            ${list.slice(0, list.length > MAXEV ? MAXEV - 1 : MAXEV).map((o) => `<span class="ev ${o.event.allDay ? 'allday' : ''} ${list.length === 1 ? 'wrap' : ''}" ${o.event.color ? `style="background:${esc(o.event.color)}2e"` : ''} title="${o.event.allDay ? '' : du.formatTime(o.start) + ' · '}${esc(o.event.title)}${o.event.readOnly ? ` (${esc(o.event.calendarName)})` : ''}">${esc(o.event.title)}</span>`).join('')}
            ${list.length > MAXEV ? `<span class="more">+${list.length - MAXEV + 1} más</span>` : ''}
          </button>`;
      }

      const sel = du.parseLocal(state.calSelected);
      const showTasks = !!opts.big && state.settings.calendarShowTasks !== false;
      let dayPanel;
      if (opts.big) {
        dayPanel = agenda(sel, now, showTasks);
      } else {
        const dayEvents = UI.eventsOnDay(sel).filter(UI.calendarVisible);
        const dayTasks = UI.tasksOnDay(sel).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0));
        dayPanel = `
          <div class="day-title">${esc(du.formatDay(sel, now).replace(/^el /, '').replace(/^./, (c) => c.toUpperCase()))}</div>
          <div class="day-sub">${sel.getDate()} de ${du.MESES[sel.getMonth()]}</div>
          ${dayEvents.length ? `<ul class="list">${dayEvents.map((o) => UI.eventRow(o)).join('')}</ul>` : '<p class="muted small">Sin eventos.</p>'}
          ${dayTasks.length ? `<div class="agenda-day">Tareas</div><ul class="list">${dayTasks.map((t) => UI.taskRow(t, { compact: true })).join('')}</ul>` : ''}
          <button class="pill wide" data-new="event" data-date="${state.calSelected}">${icon('plus')}Añadir evento este día</button>`;
      }
      root.innerHTML = `
        <div class="toolbar">
          <div class="month-nav">
            <h2 class="month-title">${esc(du.MESES[m.getMonth()].replace(/^./, (c) => c.toUpperCase()))} <span>${m.getFullYear()}</span></h2>
            <button class="icon-btn" data-month="-1" title="Mes anterior">${icon('left')}</button>
            <button class="btn ghost small" data-month="0">Hoy</button>
            <button class="icon-btn" data-month="1" title="Mes siguiente">${icon('right')}</button>
          </div>
          <div class="toolbar-end">
            ${opts.big ? `<button class="btn small ${showTasks ? 'toggled' : ''}" data-toggle-tasks aria-pressed="${showTasks}" title="Mostrar las tareas con fecha en la agenda">${icon('tasks')}Tareas</button>` : `<button class="btn small" data-action="open-calendar-window" title="Abrir el calendario en una ventana grande">${icon('calendar')}Ventana grande</button>`}
            <button class="btn primary small" data-new="event">${icon('plus')}Nuevo evento</button>
          </div>
        </div>
        <div class="calendar ${opts.big ? 'big' : ''}">
          <div class="month">
            <div class="month-head">${HEAD.map((h) => `<span>${h}</span>`).join('')}</div>
            <div class="month-grid">${cells}</div>
          </div>
          <aside class="day-panel">${dayPanel}</aside>
        </div>`;

      const tg = root.querySelector('[data-toggle-tasks]');
      if (tg) tg.addEventListener('click', () => {
        state.settings = { ...state.settings, calendarShowTasks: !showTasks };
        window.alex.setSettings({ calendarShowTasks: !showTasks });
        window.Panel.render();
      });

      root.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
        const delta = +b.dataset.month;
        if (delta === 0) { state.calMonth = new Date(now.getFullYear(), now.getMonth(), 1); state.calSelected = du.toDateKey(now); }
        else state.calMonth = new Date(m.getFullYear(), m.getMonth() + delta, 1);
        window.Panel.render();
      }));
      root.querySelectorAll('[data-day]').forEach((b) => {
        b.addEventListener('click', () => { state.calSelected = b.dataset.day; window.Panel.render(); });
        b.addEventListener('dblclick', () => Editor.openEvent(null, { start: `${b.dataset.day}T10:00` }));
      });
    },
  };
})();
