/* Inicio: resumen del día. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const { state, esc, icon } = UI;
  window.Views = window.Views || {};

  function nextReminder(now) {
    const cands = [];
    for (const t of state.tasks) {
      if (t.done || !t.remind || !t.due || !du.hasTime(t.due)) continue;
      const d = du.parseLocal(t.due);
      if (d >= now) cands.push({ when: d, title: t.title });
    }
    for (const o of UI.eventOccurrences(now, du.addDays(now, 14))) {
      if (!o.event.allDay && o.start >= now) cands.push({ when: o.start, title: o.event.title });
    }
    return cands.sort((a, b) => a.when - b.when)[0] || null;
  }

  window.Views.inicio = {
    title: () => `${UI.greeting()}${state.settings.userName ? `, ${state.settings.userName}` : ''}`,
    sub: () => {
      const n = new Date();
      return `${du.DIAS[n.getDay()]}, ${n.getDate()} de ${du.MESES[n.getMonth()]}`.replace(/^./, (c) => c.toUpperCase());
    },
    render(root) {
      const now = new Date();
      const pending = UI.pendingTasks();
      const today = pending.filter((t) => ['overdue', 'today'].includes(UI.taskBucket(t, now)));
      const overdue = pending.filter((t) => UI.taskBucket(t, now) === 'overdue').length;
      const todayEvents = UI.eventsOnDay(now);
      const nextEv = todayEvents.find((o) => !o.event.allDay && o.end > now);
      const rem = nextReminder(now);
      const week = UI.eventOccurrences(du.startOfDay(du.addDays(now, 1)), du.addDays(du.startOfDay(now), 8)).slice(0, 8);
      const desk = state.settings.showStickies === false ? 0 : state.notes.filter((n) => state.stickies[n.id] && state.stickies[n.id].open).length;
      const todo = UI.sortTasks(today).concat(UI.sortTasks(pending.filter((t) => !t.due)).slice(0, Math.max(0, 6 - today.length)));

      root.innerHTML = `
        <div class="cards">
          <button class="card" data-go="tareas">
            <span class="card-ico violet">${icon('tasks')}</span>
            <span class="card-num">${pending.length}</span>
            <span class="card-label">tareas pendientes${overdue ? ` · <b class="danger-text">${overdue} vencida${overdue > 1 ? 's' : ''}</b>` : ''}</span>
          </button>
          <button class="card" data-go="calendario">
            <span class="card-ico blue">${icon('calendar')}</span>
            <span class="card-num">${todayEvents.length}</span>
            <span class="card-label">${todayEvents.length === 1 ? 'evento hoy' : 'eventos hoy'}${nextEv ? ` · ${esc(du.formatTime(nextEv.start))} ${esc(nextEv.event.title)}` : ''}</span>
          </button>
          <div class="card">
            <span class="card-ico accent">${icon('bell')}</span>
            <span class="card-num small">${rem ? esc(du.shortWhen(du.toLocalString(rem.when), now)) : '—'}</span>
            <span class="card-label">${rem ? `próximo aviso: ${esc(rem.title)}` : 'sin avisos próximos'}</span>
          </div>
          <button class="card" data-go="notas">
            <span class="card-ico yellow">${icon('notes')}</span>
            <span class="card-num">${state.notes.length}</span>
            <span class="card-label">${state.notes.length === 1 ? 'nota' : 'notas'}${desk ? ` · ${desk} en el escritorio` : ''}</span>
          </button>
        </div>

        <div class="shortcuts">
          <span class="section-label">Atajos</span>
          <button class="pill" data-new="task">${icon('plus')}Nueva tarea</button>
          <button class="pill" data-new="event">${icon('calendar')}Nuevo evento</button>
          <button class="pill" data-new="sticky">${icon('sticky')}Nuevo post-it</button>
          <button class="pill" data-new="minipanel">${icon('calendar')}${state.settings.showMiniPanel ? 'Ocultar mini panel' : 'Mostrar mini panel'}</button>
          <button class="pill" data-try="recuérdame mañana a las 9 llamar al dentista">${icon('sparkle')}Prueba una orden</button>
        </div>

        <div class="columns">
          <section class="box">
            <div class="box-head"><h3>Para hoy</h3><button class="link" data-go="tareas">Ver todas</button></div>
            ${todo.length ? `<ul class="list">${todo.map((t) => UI.taskRow(t, { compact: true })).join('')}</ul>` : UI.empty('Nada pendiente para hoy. ¡Bien hecho!', 'proud')}
          </section>
          <section class="box">
            <div class="box-head"><h3>Agenda</h3><button class="link" data-go="calendario">Calendario</button></div>
            ${todayEvents.length ? `<div class="agenda-day">Hoy</div><ul class="list">${todayEvents.map((o) => UI.eventRow(o)).join('')}</ul>` : ''}
            ${week.length ? `<div class="agenda-day">Próximos días</div><ul class="list">${week.map((o) => UI.eventRow(o, { showDay: true })).join('')}</ul>` : ''}
            ${!todayEvents.length && !week.length ? UI.empty('Semana tranquila: no hay eventos a la vista.', 'sleepy') : ''}
          </section>
        </div>`;
    },
  };
})();
