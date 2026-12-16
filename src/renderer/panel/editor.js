/* Ventana de edición de tareas y eventos. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const { esc, icon } = UI;

  const WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const WD_LETTER = { 1: 'L', 2: 'M', 3: 'X', 4: 'J', 5: 'V', 6: 'S', 0: 'D' };
  const UNIT = { daily: 'días', weekly: 'semanas', monthly: 'meses', yearly: 'años' };

  /** Opciones de "cada mes" según el día elegido: el día 5 / el primer lunes / el último lunes / el último día. */
  function monthlyOptions(dateKey) {
    const d = dateKey ? du.parseLocal(dateKey) : new Date();
    const wd = du.DIAS[d.getDay()];
    const nth = Math.ceil(d.getDate() / 7);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const opts = [['day', `El día ${d.getDate()}`]];
    if (nth <= 4) opts.push(['nth', `El ${AlexShared.recurrence.ORDINALES[nth]} ${wd}`]);
    if (d.getDate() + 7 > lastDay) opts.push(['lastwd', `El último ${wd}`]);
    opts.push(['last', 'El último día del mes']);
    return opts;
  }

  function monthlyMode(rule) {
    if (!rule || rule.freq !== 'monthly') return 'day';
    if (rule.byMonthDay && rule.byMonthDay.includes(-1)) return 'last';
    if (rule.bySetPos === -1) return 'lastwd';
    if (rule.bySetPos) return 'nth';
    return 'day';
  }

  function fillMonthly(form) {
    const sel = form.rmonthly;
    const cur = sel.value || sel.dataset.initial;
    const opts = monthlyOptions(form.date.value);
    sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
    sel.value = opts.some(([v]) => v === cur) ? cur : 'day';
  }

  function recurrenceFields(rule, startKey, { withFrom = false } = {}) {
    const startDay = startKey ? du.parseLocal(startKey).getDay() : new Date().getDay();
    let mode = 'none';
    if (rule) {
      if (rule.freq === 'daily') mode = 'daily';
      else if (rule.freq === 'weekly') {
        const d = rule.byWeekday || [];
        mode = d.length === 5 && [1, 2, 3, 4, 5].every((x) => d.includes(x)) ? 'weekdays' : 'weekly';
      } else mode = rule.freq;
    }
    const days = rule && rule.byWeekday ? rule.byWeekday : [startDay];
    const endMode = rule && rule.count ? 'count' : rule && rule.until ? 'until' : 'never';
    return `
      <div class="field">
        <label>Repetir</label>
        <select name="rmode">
          ${[['none', 'No se repite'], ['daily', 'Cada día'], ['weekly', 'Cada semana'], ['weekdays', 'De lunes a viernes'], ['monthly', 'Cada mes'], ['yearly', 'Cada año']]
            .map(([v, l]) => `<option value="${v}" ${v === mode ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="field rec-extra rec-interval">
        <label>Cada</label>
        <div class="with-unit"><input type="number" name="rinterval" min="1" max="99" value="${(rule && rule.interval) || 1}" /><span class="unit"></span></div>
      </div>
      ${withFrom ? `<div class="field wide rec-extra rec-from">
        <label>Contar desde</label>
        <select name="rfrom">
          <option value="scheduled" ${rule && rule.from === 'completion' ? '' : 'selected'}>La fecha prevista</option>
          <option value="completion" ${rule && rule.from === 'completion' ? 'selected' : ''}>El día en que la complete</option>
        </select>
      </div>` : ''}
      <div class="field rec-extra rec-monthly">
        <label>Qué día</label>
        <select name="rmonthly" data-initial="${monthlyMode(rule)}"></select>
      </div>
      <div class="field wide rec-extra rec-days">
        <label>Días</label>
        <div class="weekday-picker">
          ${WD_ORDER.map((d) => `<label class="wd"><input type="checkbox" name="rday" value="${d}" ${days.includes(d) ? 'checked' : ''}/><span>${WD_LETTER[d]}</span></label>`).join('')}
        </div>
      </div>
      <div class="field rec-extra">
        <label>Termina</label>
        <select name="rend">
          <option value="never" ${endMode === 'never' ? 'selected' : ''}>Nunca</option>
          <option value="until" ${endMode === 'until' ? 'selected' : ''}>El día…</option>
          <option value="count" ${endMode === 'count' ? 'selected' : ''}>Tras… veces</option>
        </select>
      </div>
      <div class="field rec-extra rec-until"><label>Hasta</label><input type="date" name="runtil" value="${(rule && rule.until) || ''}" /></div>
      <div class="field rec-extra rec-count"><label>Veces</label><input type="number" min="1" max="999" name="rcount" value="${(rule && rule.count) || 4}" /></div>`;
  }

  function readRecurrence(form) {
    const mode = form.rmode.value;
    if (mode === 'none') return null;
    const rule = { freq: mode === 'weekdays' ? 'weekly' : mode, interval: Math.max(1, parseInt(form.rinterval.value, 10) || 1) };
    const fromCompletion = form.rfrom && form.rfrom.value === 'completion' && mode !== 'weekdays';
    if (fromCompletion) rule.from = 'completion';
    if (mode === 'weekdays') { rule.byWeekday = [1, 2, 3, 4, 5]; rule.interval = 1; }
    if (mode === 'weekly' && !fromCompletion) {
      rule.byWeekday = [...form.querySelectorAll('input[name=rday]:checked')].map((i) => +i.value);
      if (!rule.byWeekday.length) delete rule.byWeekday;
    }
    if (mode === 'monthly' && !fromCompletion) {
      const d = form.date.value ? du.parseLocal(form.date.value) : new Date();
      const m = form.rmonthly.value;
      if (m === 'last') rule.byMonthDay = [-1];
      else if (m === 'nth') Object.assign(rule, { byWeekday: [d.getDay()], bySetPos: Math.ceil(d.getDate() / 7) });
      else if (m === 'lastwd') Object.assign(rule, { byWeekday: [d.getDay()], bySetPos: -1 });
    }
    if (form.rend.value === 'until' && form.runtil.value) rule.until = form.runtil.value;
    if (form.rend.value === 'count') rule.count = Math.max(1, parseInt(form.rcount.value, 10) || 1);
    return rule;
  }

  function syncRecurrenceUI(form) {
    const mode = form.rmode.value;
    form.querySelectorAll('.rec-extra').forEach((n) => { n.hidden = mode === 'none'; });
    const fromSel = form.querySelector('.rec-from');
    if (fromSel) fromSel.hidden = mode === 'none' || mode === 'weekdays';
    const fromCompletion = !!form.rfrom && form.rfrom.value === 'completion' && mode !== 'weekdays';
    form.querySelector('.rec-days').hidden = mode !== 'weekly' || fromCompletion;
    form.querySelector('.rec-interval').hidden = mode === 'none' || mode === 'weekdays';
    form.querySelector('.rec-monthly').hidden = mode !== 'monthly' || fromCompletion;
    form.querySelector('.rec-interval .unit').textContent = UNIT[mode] || '';
    fillMonthly(form);
    form.querySelector('.rec-until').hidden = mode === 'none' || form.rend.value !== 'until';
    form.querySelector('.rec-count').hidden = mode === 'none' || form.rend.value !== 'count';
  }

  function open({ title, body, onSave, onDelete, extraButtons = [], afterOpen }) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop">
        <form class="modal" autocomplete="off">
          <div class="modal-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close>${icon('x')}</button></div>
          <div class="modal-body">${body}</div>
          <div class="modal-foot">
            ${onDelete ? `<button type="button" class="btn danger-ghost" data-delete>${icon('trash')}Eliminar</button>` : ''}
            ${extraButtons.map((b, i) => `<button type="button" class="btn ghost" data-extra="${i}" title="${esc(b.title || '')}">${b.icon ? icon(b.icon) : ''}${esc(b.label)}</button>`).join('')}
            <span class="grow"></span>
            <button type="button" class="btn ghost" data-close>Cancelar</button>
            <button type="submit" class="btn primary">Guardar</button>
          </div>
        </form>
      </div>`;
    const backdrop = root.firstElementChild;
    const form = backdrop.querySelector('form');
    const close = () => { backdrop.classList.add('leaving'); setTimeout(() => { root.innerHTML = ''; }, 160); window.Panel.setModalOpen(false); };
    window.Panel.setModalOpen(true);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    if (onDelete) form.querySelector('[data-delete]').addEventListener('click', async () => { await onDelete(); close(); });
    extraButtons.forEach((b, i) => form.querySelector(`[data-extra="${i}"]`).addEventListener('click', async () => { if ((await b.onClick()) !== false) close(); }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = await onSave(form);
      if (ok !== false) close();
    });
    if (form.rmode) {
      const upd = () => syncRecurrenceUI(form);
      form.rmode.addEventListener('change', upd);
      form.rend.addEventListener('change', upd);
      if (form.rfrom) form.rfrom.addEventListener('change', upd);
      if (form.date) form.date.addEventListener('change', upd);
      upd();
    }
    if (afterOpen) afterOpen(form);
    setTimeout(() => { const f = form.querySelector('input[name=title]'); if (f) { f.focus(); f.select(); } }, 30);
    return form;
  }

  function splitWhen(value) {
    if (!value) return { date: '', time: '' };
    return { date: value.slice(0, 10), time: du.hasTime(value) ? value.slice(11, 16) : '' };
  }

  /** Bloque «Subtareas» del editor de una tarea (solo tareas que no son subtarea de otra). */
  function subtasksBlock(task) {
    return `
      <div class="field wide subtasks-field">
        <label>Subtareas <span class="subtasks-count"></span></label>
        <ul class="subtasks"></ul>
        <div class="subtask-add"><input name="newsub" maxlength="300" placeholder="Añadir subtarea y pulsar Intro" /><button type="button" class="btn small" data-addsub>${icon('plus')}Añadir</button></div>
        <p class="field-hint">La tarea no se podrá cerrar hasta que se cierren todas sus subtareas.</p>
      </div>`;
  }

  function wireSubtasks(form, task) {
    const ul = form.querySelector('.subtasks');
    const count = form.querySelector('.subtasks-count');
    const input = form.newsub;
    const draw = (subs) => {
      const done = subs.filter((s) => s.done).length;
      count.textContent = subs.length ? `· ${done}/${subs.length}` : '';
      ul.innerHTML = subs.map((s) => `
        <li class="subtask ${s.done ? 'done' : ''}" data-sid="${esc(s.id)}">
          <button type="button" class="check small" data-sub="toggle" title="${s.done ? 'Marcar como pendiente' : 'Completar'}"><svg viewBox="0 0 24 24"><path d="m6.5 12.5 3.6 3.6L17.5 8.7"/></svg></button>
          <span class="subtask-title">${esc(s.title)}</span>
          <button type="button" class="row-btn visible" data-sub="delete" title="Quitar subtarea">${icon('trash')}</button>
        </li>`).join('');
    };
    const refresh = async () => {
      const snap = await window.alex.getData();
      UI.state.tasks = snap.tasks;
      draw(UI.sortTasks(snap.tasks.filter((x) => x.parentId === task.id)).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0)));
    };
    const add = async () => {
      const title = input.value.trim();
      if (!title) return;
      input.value = '';
      await window.alex.tasks.create({ title, parentId: task.id, due: null, remind: false });
      await refresh();
      input.focus();
    };
    form.querySelector('[data-addsub]').addEventListener('click', add);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } });
    ul.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-sub]');
      if (!b) return;
      const id = b.closest('[data-sid]').dataset.sid;
      if (b.dataset.sub === 'toggle') await window.alex.tasks.toggle(id);
      else await window.alex.tasks.remove(id);
      await refresh();
    });
    refresh();
  }

  function openTask(task, defaults = {}) {
    const t = task || { title: '', notes: '', due: defaults.due || null, remind: true, recurrence: null };
    const w = splitWhen(t.due);
    // «Subtarea de…»: solo tareas sin subtareas propias; el padre es otra tarea que no sea ya subtarea
    const hasKids = task && UI.state.tasks.some((x) => x.parentId === task.id);
    const candidates = hasKids ? [] : UI.state.tasks.filter((x) => !x.parentId && !x.done && (!task || x.id !== task.id));
    const parentSelect = hasKids ? '' : `
        <div class="field wide"><label>Es subtarea de</label>
          <select name="parentId"><option value="">— Ninguna (tarea normal) —</option>${candidates.map((x) => `<option value="${esc(x.id)}" ${x.id === t.parentId ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select>
        </div>`;
    open({
      title: task ? 'Editar tarea' : 'Nueva tarea',
      body: `
        <div class="field wide"><label>Tarea</label><input name="title" required maxlength="300" value="${esc(t.title)}" placeholder="¿Qué hay que hacer?" /></div>
        <div class="field"><label>Fecha</label><input type="date" name="date" value="${w.date}" /></div>
        <div class="field"><label>Hora</label><input type="time" name="time" value="${w.time}" /></div>
        <label class="toggle wide"><input type="checkbox" name="remind" ${t.remind ? 'checked' : ''}/><span class="switch"></span>Avisarme a esa hora</label>
        ${recurrenceFields(t.recurrence, w.date, { withFrom: true })}
        <div class="field wide"><label>Notas</label><textarea name="notes" rows="3" placeholder="Opcional">${esc(t.notes || '')}</textarea></div>
        ${parentSelect}
        ${task && !task.parentId ? subtasksBlock(task) : ''}`,
      afterOpen: (f) => { if (task && !task.parentId) wireSubtasks(f, task); },
      onSave: async (f) => {
        const recurrence = readRecurrence(f);
        let due = f.date.value ? (f.time.value ? `${f.date.value}T${f.time.value}` : f.date.value) : null;
        if (recurrence) {
          // una tarea periódica necesita fecha: la primera que toque a partir del día elegido (u hoy)
          const first = AlexShared.recurrence.firstFrom(recurrence, f.date.value ? du.parseLocal(f.date.value) : new Date());
          due = f.time.value ? `${du.toDateKey(first)}T${f.time.value}` : du.toDateKey(first);
        }
        const data = { title: f.title.value.trim(), notes: f.notes.value, due, remind: f.remind.checked, recurrence };
        if (f.parentId) data.parentId = f.parentId.value || null;
        else if (defaults.parentId) data.parentId = defaults.parentId;
        if (!data.title) return false;
        if (task) await window.alex.tasks.update(task.id, data);
        else await window.alex.tasks.create(data);
        UI.toast(task ? 'Tarea actualizada' : `Tarea «${esc(data.title)}» creada`);
        return true;
      },
      onDelete: task ? async () => { await window.Panel.deleteWithUndo('task', task); } : null,
      extraButtons: task && task.recurrence && task.due && !task.done ? [{
        label: 'Saltar esta vez', icon: 'repeat', title: 'Pasa a la siguiente fecha sin marcarla como hecha',
        onClick: async () => {
          const r = await window.alex.tasks.skip(task.id);
          UI.toast(r && !r.done ? `Saltada. Siguiente: ${esc(du.shortWhen(r.due))}` : 'Era la última repetición');
        },
      }] : [],
    });
  }

  function openEvent(ev, defaults = {}) {
    const e = ev || { title: '', start: defaults.start || null, end: null, allDay: false, recurrence: null, location: '', notes: '', calendarId: defaults.calendarId || null, reminderMinutes: UI.state.settings.eventReminderMinutes };
    const s = splitWhen(e.start);
    const en = splitWhen(e.end);
    const defTime = s.time || '10:00';
    open({
      title: ev ? 'Editar evento' : 'Nuevo evento',
      body: `
        <div class="field wide"><label>Evento</label><input name="title" required maxlength="300" value="${esc(e.title)}" placeholder="Reunión, cita, cumpleaños…" /></div>
        <div class="field"><label>Día</label><input type="date" name="date" required value="${s.date || du.toDateKey(new Date())}" /></div>
        <label class="toggle"><input type="checkbox" name="allDay" ${e.allDay ? 'checked' : ''}/><span class="switch"></span>Todo el día</label>
        <div class="field timed"><label>Empieza</label><input type="time" name="start" value="${defTime}" /></div>
        <div class="field timed"><label>Termina</label><input type="time" name="end" value="${en.time || ''}" /></div>
        ${recurrenceFields(e.recurrence, s.date)}
        ${(UI.state.ownCalendars || []).length ? `<div class="field"><label>Calendario</label>
          <select name="calendarId">
            <option value="">Calendario de Alex</option>
            ${UI.state.ownCalendars.map((c) => `<option value="${esc(c.id)}" ${e.calendarId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></div>` : ''}
        <div class="field"><label>Lugar</label><input name="location" value="${esc(e.location || '')}" placeholder="Opcional" /></div>
        <div class="field"><label>Aviso</label>
          <select name="reminder">
            ${[[-1, 'Sin aviso'], [0, 'Al empezar'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [1440, '1 día antes']]
              .map(([v, l]) => `<option value="${v}" ${(e.reminderMinutes == null ? -1 : e.reminderMinutes) === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="field wide"><label>Notas</label><textarea name="notes" rows="2" placeholder="Opcional">${esc(e.notes || '')}</textarea></div>`,
      onSave: async (f) => {
        const allDay = f.allDay.checked;
        const date = f.date.value;
        let start = allDay ? date : `${date}T${f.start.value || '10:00'}`;
        let end = null;
        if (!allDay) {
          if (f.end.value && f.end.value > f.start.value) end = `${date}T${f.end.value}`;
          else end = du.toLocalString(new Date(du.parseLocal(start).getTime() + 3600000));
        }
        const rem = parseInt(f.reminder.value, 10);
        const data = { title: f.title.value.trim(), start, end, allDay, recurrence: readRecurrence(f), location: f.location.value.trim(), notes: f.notes.value, reminderMinutes: rem < 0 ? null : rem };
        if (f.calendarId) data.calendarId = f.calendarId.value || null;
        if (!data.title) return false;
        if (ev) await window.alex.events.update(ev.id, data);
        else await window.alex.events.create(data);
        UI.toast(ev ? 'Evento actualizado' : `Evento «${esc(data.title)}» creado`);
        return true;
      },
      onDelete: ev ? async () => { await window.Panel.deleteWithUndo('event', ev); } : null,
    });
    const form = document.querySelector('#modal-root form');
    const syncAllDay = () => form.querySelectorAll('.timed').forEach((n) => { n.hidden = form.allDay.checked; });
    form.allDay.addEventListener('change', syncAllDay);
    syncAllDay();
  }

  /* Nota: título, texto, color y cómo se ve como post-it en el escritorio de este equipo. */
  function openNote(note) {
    const N = AlexShared.notes;
    const n = note || { title: '', text: '', color: N.DEFAULT_COLOR };
    const st = (note && UI.state.stickies[note.id]) || { open: false, onTop: true };
    const deskOn = !!st.open && UI.state.settings.showStickies !== false;
    const form = open({
      title: note ? 'Editar nota' : 'Nueva nota',
      body: `
        <div class="field wide"><label>Título</label><input name="title" maxlength="300" value="${esc(n.title || '')}" placeholder="Opcional" /></div>
        <div class="field wide"><label>Nota</label><textarea name="text" rows="6" maxlength="20000" placeholder="Lo que se te ocurra…">${esc(n.text || '')}</textarea></div>
        <div class="field wide"><label>Color</label>
          <div class="swatches">
            ${N.COLORS.map((c) => `<label class="swatch" title="${esc(c.name)}"><input type="radio" name="color" value="${c.id}" ${N.color(n.color).id === c.id ? 'checked' : ''}/><span style="background:${c.bg}"></span></label>`).join('')}
          </div>
        </div>
        <label class="toggle wide"><input type="checkbox" name="desk" ${deskOn ? 'checked' : ''}/><span class="switch"></span>Mostrar como post-it en el escritorio</label>
        <label class="toggle wide"><input type="checkbox" name="onTop" ${st.onTop !== false ? 'checked' : ''}/><span class="switch"></span>Post-it siempre encima de las demás ventanas</label>
        <p class="field-hint wide">El post-it se mueve arrastrando su franja de arriba y cambia de tamaño desde los bordes. Su sitio se recuerda en este equipo.</p>`,
      onSave: async (f) => {
        const data = { title: f.title.value.trim(), text: f.text.value, color: f.color.value };
        if (!note && !data.title && !data.text.trim()) return false;
        const desk = f.desk.checked;
        const onTop = f.onTop.checked;
        let saved = note;
        if (note) await window.alex.notes.update(note.id, data);
        else saved = await window.alex.notes.create(data);
        if (onTop !== (st.onTop !== false)) await window.alex.notes.setOnTop(saved.id, onTop);
        if (desk !== deskOn) await window.alex.notes.setSticky(saved.id, desk);
        UI.toast(note ? 'Nota guardada' : `Nota «${esc(N.label(saved))}» creada${desk ? ' y puesta en el escritorio' : ''}`);
        return true;
      },
      onDelete: note ? async () => { await window.Panel.deleteWithUndo('note', note); } : null,
    });
    if (!note) setTimeout(() => form.text.focus(), 40);
    return form;
  }

  /* Evento de un calendario externo: solo se puede ver. */
  function showExternal(ev, date) {
    if (!ev) return;
    const when = ev.allDay ? `${du.describeWhen(ev.start)} · todo el día` : `${du.describeWhen(ev.start)}${ev.end ? ` – ${du.formatTime(du.parseLocal(ev.end))}` : ''}`;
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog">
          <div class="modal-head"><h2>${esc(ev.title)}</h2><button type="button" class="icon-btn" data-close>${icon('x')}</button></div>
          <div class="modal-body">
            <div class="readonly-info">
              <div class="ro-row"><span class="cal-dot" style="background:${esc(ev.color)}"></span><span>${esc(ev.calendarName)} · solo lectura</span></div>
              <div class="ro-row">${icon('clock')}<span>${esc(when.replace(/^./, (c) => c.toUpperCase()))}${ev.recurrence ? ` · ${esc(AlexShared.recurrence.describe(ev.recurrence))}` : ''}</span></div>
              ${ev.location ? `<div class="ro-row">${icon('place')}<span>${esc(ev.location)}</span></div>` : ''}
              ${ev.notes ? `<div class="ro-notes">${esc(ev.notes)}</div>` : ''}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn ghost" data-hide="all" title="Deja de mostrarlo en Alex; en el calendario original no cambia nada">${icon('eye')}${ev.recurrence ? 'Ocultar toda la serie' : 'Ocultar evento'}</button>
            ${ev.recurrence && date ? `<button type="button" class="btn ghost" data-hide="day">Ocultar solo este día</button>` : ''}
            <span class="grow"></span><button type="button" class="btn primary" data-close>Cerrar</button>
          </div>
        </div>
      </div>`;
    const backdrop = root.firstElementChild;
    backdrop.querySelectorAll('[data-hide]').forEach((b) => b.addEventListener('click', () => {
      const day = b.dataset.hide === 'day';
      const entry = { id: ev.id, date: day ? date : null, title: ev.title, calendarName: ev.calendarName, color: ev.color };
      const s = window.UI.state.settings;
      const list = (s.hiddenEvents || []).filter((h) => !(h.id === ev.id && (h.date || null) === entry.date));
      list.push(entry);
      window.UI.state.settings = { ...s, hiddenEvents: list };
      window.alex.setSettings({ hiddenEvents: list });
      close();
      window.Panel.render();
      window.UI.toast(`«${ev.title}» oculto${day ? ' ese día' : ''}`, {
        kind: 'info',
        action: 'Deshacer',
        onAction: () => {
          const back = (window.UI.state.settings.hiddenEvents || []).filter((h) => h !== entry && !(h.id === entry.id && (h.date || null) === entry.date));
          window.UI.state.settings = { ...window.UI.state.settings, hiddenEvents: back };
          window.alex.setSettings({ hiddenEvents: back });
          window.Panel.render();
        },
      });
    }));
    const close = () => { root.innerHTML = ''; window.Panel.setModalOpen(false); };
    window.Panel.setModalOpen(true);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    backdrop.querySelector('[data-close]').focus();
  }

  window.Editor = { openTask, openEvent, openNote, showExternal };
})();
