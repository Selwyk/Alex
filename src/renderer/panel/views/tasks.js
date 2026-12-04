/* Tareas. */
(function () {
  'use strict';
  const { state, esc, icon } = UI;
  window.Views = window.Views || {};

  const FILTERS = [
    ['pendientes', 'Pendientes'],
    ['hoy', 'Hoy'],
    ['proximas', 'Próximas'],
    ['periodicas', 'Periódicas'],
    ['sinfecha', 'Sin fecha'],
    ['hechas', 'Hechas'],
  ];
  const GROUPS = [
    ['overdue', 'Vencidas'], ['today', 'Hoy'], ['tomorrow', 'Mañana'], ['week', 'Esta semana'], ['later', 'Más adelante'], ['nodate', 'Sin fecha'],
  ];

  function filtered(now) {
    const f = state.taskFilter;
    if (f === 'hechas') return state.tasks.filter((t) => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    const p = UI.pendingTasks();
    if (f === 'hoy') return p.filter((t) => ['overdue', 'today'].includes(UI.taskBucket(t, now)));
    if (f === 'proximas') return p.filter((t) => ['tomorrow', 'week', 'later'].includes(UI.taskBucket(t, now)));
    if (f === 'sinfecha') return p.filter((t) => !t.due);
    if (f === 'periodicas') return p.filter((t) => t.recurrence);
    return p;
  }

  window.Views.tareas = {
    title: () => 'Tareas',
    sub: () => {
      const n = UI.pendingTasks().length;
      return n ? `${n} pendiente${n > 1 ? 's' : ''}` : 'Todo al día';
    },
    render(root) {
      const now = new Date();
      const list = filtered(now);
      const count = (id) => { const s = state.taskFilter; state.taskFilter = id; const n = filtered(now).length; state.taskFilter = s; return n; };
      let body;
      if (!list.length) {
        const msg = state.taskFilter === 'hechas' ? 'Aún no has completado tareas.'
          : state.taskFilter === 'periodicas' ? 'No hay tareas periódicas. Prueba con «sacar la basura todos los lunes a las 21».'
            : 'No hay tareas aquí. Escríbele a Alex arriba o añade una.';
        body = UI.empty(msg, state.taskFilter === 'hechas' ? 'curious' : 'happy');
      } else if (state.taskFilter === 'hechas') {
        body = `<ul class="list">${list.map((t) => UI.taskRow(t)).join('')}</ul>`;
      } else {
        const sorted = UI.sortTasks(list);
        body = GROUPS.map(([id, label]) => {
          const items = sorted.filter((t) => UI.taskBucket(t, now) === id);
          if (!items.length) return '';
          return `<div class="group ${id}"><div class="group-label">${label}<span>${items.length}</span></div><ul class="list">${items.map((t) => UI.taskRow(t)).join('')}</ul></div>`;
        }).join('');
      }
      root.innerHTML = `
        <div class="toolbar">
          <div class="tabs">${FILTERS.map(([id, l]) => `<button class="tab ${state.taskFilter === id ? 'active' : ''}" data-filter="${id}">${l}<span class="count">${count(id)}</span></button>`).join('')}</div>
          <button class="btn primary small" data-new="task">${icon('plus')}Nueva tarea</button>
        </div>
        <form class="quick-add" data-quick="task">
          <span class="quick-ico">${icon('plus')}</span>
          <input name="q" placeholder="Añadir tarea rápida… (p. ej. «comprar pan mañana»)" autocomplete="off" />
        </form>
        <div class="scroll">${body}</div>`;
      root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { state.taskFilter = b.dataset.filter; window.Panel.render(); }));
    },
  };
})();
