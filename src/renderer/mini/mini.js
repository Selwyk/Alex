/* Mini panel de hoy: píldora compacta o lista extendida con las tareas y eventos del día. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const mp = AlexShared.minipanel;
  const { state, esc } = UI;
  const root = document.getElementById('root');
  let face = null;
  let lastHeight = 0;

  const SVG = {
    up: '<path d="m6 15 6-6 6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m6.5 12.5 3.6 3.6L17.5 8.7"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${SVG[k]}</svg>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function summary(now) {
    const occurrences = UI.eventsOnDay(now).filter(UI.calendarVisible);
    return mp.summarize({ tasks: UI.pendingTasks(), occurrences, now, bucket: UI.taskBucket });
  }

  function faceHtml() { return '<div class="face" id="face"></div>'; }
  function mountFace() {
    const el = document.getElementById('face');
    if (!el) return;
    face = AlexFace.create(el, { tilt: false });
    face.setBaseExpression('normal');
  }

  function renderCompact(sum) {
    const next = sum.next;
    root.className = 'compact';
    root.innerHTML = `
      <div class="head" title="Arrastra para mover">
        ${faceHtml()}
        <span class="chip ${sum.overdue ? 'danger' : ''}"><b>${sum.tasks.length}</b> ${sum.tasks.length === 1 ? 'tarea' : 'tareas'}</span>
        <span class="chip"><i class="dot"></i>${plural(sum.events.length, 'evento', 'eventos')}</span>
        ${next ? `<span class="chip next" title="${esc(next.title)}">${next.live ? 'ahora' : esc(du.formatTime(next.when))}</span>` : ''}
        <span class="grow"></span>
        <button class="btn" data-act="expand" title="Ver el día completo" aria-label="Ver el día completo">${svg('down')}</button>
      </div>`;
    mountFace();
  }

  function renderExtended(sum, now) {
    const events = sum.events.map((o) => {
      const e = o.event;
      const past = !e.allDay && o.end <= now;
      const live = !e.allDay && o.start <= now && o.end > now;
      const time = e.allDay ? 'Todo el día' : `${du.formatTime(o.start)}${e.end ? ` – ${du.formatTime(o.end)}` : ''}`;
      return `<div class="row ${past ? 'past' : ''}"><span class="bar" style="background:${esc(e.color || '#3b82f6')}"></span>
        <div><div class="t">${esc(e.title)}</div><div class="m ${live ? 'live' : ''}">${esc(time)}${e.location ? ` · ${esc(e.location)}` : ''}${live ? ' · ahora' : ''}</div></div></div>`;
    }).join('');
    const tasks = sum.tasks.map((t) => {
      const overdue = UI.taskBucket(t, now) === 'overdue';
      return `<div class="row" data-id="${esc(t.id)}"><button class="check" data-act="toggle" aria-label="Completar">${svg('check')}</button>
        <div><div class="t">${esc(t.title)}</div>${t.due ? `<div class="m ${overdue ? 'danger' : ''}">${esc(du.shortWhen(t.due, now))}</div>` : ''}</div></div>`;
    }).join('');
    const day = `${du.DIAS[now.getDay()]} ${now.getDate()} ${du.MESES[now.getMonth()].slice(0, 3)}`;
    root.className = 'ext';
    root.innerHTML = `
      <div class="head">
        ${faceHtml()}
        <div class="title"><strong>Hoy</strong><span class="sub">${esc(day)}</span></div>
        <span class="grow"></span>
        <button class="btn" data-act="collapse" title="Reducir" aria-label="Reducir">${svg('up')}</button>
      </div>
      <div class="body" id="list">
        ${events ? `<div class="label">Agenda</div>${events}` : ''}
        ${tasks ? `<div class="label">Tareas</div>${tasks}` : ''}
        ${!events && !tasks ? '<div class="empty">Nada para hoy.</div>' : ''}
      </div>
      <label class="add">${svg('plus')}<input id="add" maxlength="300" placeholder="Añadir tarea para hoy…" autocomplete="off" /></label>`;
    mountFace();
  }

  function render() {
    if (!state.settings || !state.settings.theme) return;
    const now = new Date();
    const sum = summary(now);
    const keep = document.getElementById('add');
    const draft = keep ? { value: keep.value, focus: document.activeElement === keep } : null;
    if (state.settings.miniPanelExpanded) renderExtended(sum, now); else renderCompact(sum);
    if (draft) {
      const input = document.getElementById('add');
      if (input) { input.value = draft.value; if (draft.focus) input.focus(); }
    }
    reportHeight();
  }

  /** Alto que pide la lista (cabecera + contenido + caja de añadir), para que la ventana no deje huecos. */
  function reportHeight() {
    if (!state.settings.miniPanelExpanded) return;
    const list = document.getElementById('list');
    const add = root.querySelector('.add');
    const head = root.querySelector('.head');
    if (!list || !add || !head) return;
    const h = Math.ceil(head.offsetHeight + list.scrollHeight + add.offsetHeight + 14 + 2);
    if (h !== lastHeight) { lastHeight = h; window.alex.mini.height(h); }
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'expand' || b.dataset.act === 'collapse') {
      // se cambia aquí al momento y se avisa al programa principal, que ajusta la ventana
      const on = b.dataset.act === 'expand';
      applySettings({ ...state.settings, miniPanelExpanded: on });
      render();
      window.alex.mini.expand(on);
    }
    if (b.dataset.act === 'toggle') window.alex.tasks.toggle(b.closest('[data-id]').dataset.id);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'add' && e.key === 'Enter') {
      const title = e.target.value.trim();
      if (!title) return;
      e.target.value = '';
      window.alex.tasks.create({ title, due: du.toDateKey(new Date()) });
    }
    if (e.key === 'Escape' && e.target.id === 'add') e.target.blur();
  });

  function applySettings(s) {
    const was = !!state.settings.miniPanelExpanded;
    state.settings = s;
    const alex = AlexThemes.find(s.theme, s.customThemes);
    AlexThemes.apply(mp.themeFor(s.miniPanelTheme || 'oscuro', alex), s.customThemes);
    if (was !== !!s.miniPanelExpanded) lastHeight = 0;
  }
  function applySnap(snap) {
    state.tasks = snap.tasks;
    state.events = snap.events;
    state.external = snap.external || [];
  }
  window.alex.onData((snap) => { applySnap(snap); applySettings(snap.settings); render(); });
  window.alex.onSettings((s) => { applySettings(s); render(); });
  window.alex.getData().then((snap) => { applySnap(snap); applySettings(snap.settings); render(); });
  setInterval(() => { if (document.activeElement.id !== 'add' || !document.getElementById('add').value) render(); }, 30000);
})();
