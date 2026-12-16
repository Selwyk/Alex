/* Panel principal: navegación, caja de órdenes, animación de apertura y enlace con los datos. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const { state, esc, icon } = UI;

  const NAV = [
    { id: 'inicio', label: 'Inicio', icon: 'home' },
    { id: 'tareas', label: 'Tareas', icon: 'tasks' },
    { id: 'calendario', label: 'Calendario', icon: 'calendar' },
    { id: 'notas', label: 'Notas', icon: 'notes' },
    { label: 'Próximamente', section: true },
    { id: 'habitos', label: 'Hábitos', icon: 'habits', soon: true },
    { id: 'enfoque', label: 'Enfoque', icon: 'focus', soon: true },
  ];

  const panelEl = document.getElementById('panel');
  const viewEl = document.getElementById('view');
  const input = document.getElementById('command-input');
  const previewEl = document.getElementById('preview');
  const micBtn = document.getElementById('mic');
  const statusText = document.getElementById('status-text');
  let modalOpen = false;
  let currentAnim = null;

  // ------------------------------------------------------------ avatar
  const avatar = AlexFace.create(document.getElementById('avatar'), { reach: 500 });
  window.alex.onCursor(({ x, y }) => {
    const r = document.getElementById('avatar').getBoundingClientRect();
    avatar.look(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
  });
  window.alex.onExpression(({ name, ms }) => avatar.setExpression(name, ms));

  function setStatus(text, expression) {
    statusText.textContent = text;
    document.querySelector('.brand-status').classList.toggle('busy', text !== 'Listo');
    if (expression) avatar.setBaseExpression(expression);
  }

  // ------------------------------------------------------------ navegación
  function renderNav() {
    const nav = document.getElementById('nav');
    nav.innerHTML = NAV.map((n) => {
      if (n.section) return `<div class="nav-section">${n.label}</div>`;
      return `<button class="nav-item ${n.soon ? 'soon' : ''} ${state.view === n.id ? 'active' : ''}" data-view="${n.id}" ${n.soon ? 'title="Muy pronto"' : ''}>
        <span class="nav-ico">${icon(n.icon)}</span><span>${n.label}</span>${n.soon ? '<span class="tag">Pronto</span>' : ''}</button>`;
    }).join('');
    document.querySelectorAll('.sidebar-bottom .nav-item[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  }

  function go(view) {
    if (!window.Views[view]) {
      avatar.setExpression('wink', 1400);
      UI.toast('Este módulo llegará pronto. ¡Lo estamos preparando!', { kind: 'info', ms: 2500 });
      return;
    }
    state.view = view;
    render();
    viewEl.classList.remove('enter');
    void viewEl.offsetWidth;
    viewEl.classList.add('enter');
  }

  function render() {
    const v = window.Views[state.view];
    document.getElementById('view-title').textContent = v.title();
    document.getElementById('view-sub').textContent = v.sub();
    viewEl.dataset.view = state.view;
    const scroll = viewEl.querySelector('.scroll');
    const top = scroll ? scroll.scrollTop : 0;
    v.render(viewEl);
    const s2 = viewEl.querySelector('.scroll');
    if (s2) s2.scrollTop = top;
    UI.mountEmptyFaces(viewEl);
    renderNav();
  }

  // acciones dentro de las vistas (delegadas)
  viewEl.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-go],[data-new],[data-try],[data-action]');
    if (!t) return;
    if (t.dataset.go) return go(t.dataset.go);
    if (t.dataset.new === 'task') return Editor.openTask(null);
    if (t.dataset.new === 'event') return Editor.openEvent(null, t.dataset.date ? { start: `${t.dataset.date}T10:00` } : {});
    if (t.dataset.new === 'note') return Editor.openNote(null);
    if (t.dataset.new === 'minipanel') {
      await window.alex.setSettings({ showMiniPanel: !state.settings.showMiniPanel });
      return;
    }
    if (t.dataset.new === 'sticky') {
      await window.alex.notes.create({}, { sticky: true });
      avatar.setExpression('happy', 1200);
      return;
    }
    if (t.dataset.try) { input.value = t.dataset.try; input.focus(); updatePreview(); return; }
    const row = t.closest('[data-id]');
    const id = row && row.dataset.id;
    const action = t.dataset.action;
    if (action === 'toggle') {
      const before = state.tasks.find((x) => x.id === id);
      const kids = state.tasks.filter((x) => x.parentId === id && !x.done).length;
      if (before && !before.done && kids) {
        UI.toast(`«${esc(before.title)}» tiene ${kids} subtarea${kids > 1 ? 's' : ''} sin terminar. Ciérra${kids > 1 ? 'las' : 'la'} primero.`, { kind: 'info' });
        Editor.openTask(before);
        return;
      }
      row.classList.add('completing');
      const res = await window.alex.tasks.toggle(id);
      if (res && before && !before.done && before.recurrence && !res.done) UI.toast(`¡Hecho! Siguiente: ${esc(du.shortWhen(res.due))}`);
    } else if (action === 'edit') {
      Editor.openTask(state.tasks.find((x) => x.id === id));
    } else if (action === 'delete') {
      deleteWithUndo('task', state.tasks.find((x) => x.id === id));
    } else if (action === 'edit-note') {
      Editor.openNote(state.notes.find((x) => x.id === id));
    } else if (action === 'toggle-sticky') {
      const st = state.stickies[id];
      const on = !(st && st.open) || state.settings.showStickies === false;
      await window.alex.notes.setSticky(id, on);
      if (on) avatar.setExpression('wink', 1200);
    } else if (action === 'delete-note') {
      deleteWithUndo('note', state.notes.find((x) => x.id === id));
    } else if (action === 'open-calendar-window') {
      window.alex.openCalendarWindow();
    } else if (action === 'show-stickies') {
      window.alex.setSettings({ showStickies: true });
    } else if (action === 'edit-event') {
      const ev = state.events.find((x) => x.id === id);
      if (ev) Editor.openEvent(ev);
      else Editor.showExternal(state.external.find((x) => x.id === id), t.closest('[data-date]')?.dataset.date);
    }
  });

  viewEl.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-quick]');
    if (!form) return;
    e.preventDefault();
    const text = form.q.value.trim();
    if (!text) return;
    const p = await window.alex.preview(text);
    await window.alex.tasks.create({ title: p.title, due: p.start, remind: !!(p.start && p.start.includes('T')), recurrence: p.recurrence });
    form.q.value = '';
    setTimeout(() => { const q = viewEl.querySelector('[data-quick] input'); if (q) q.focus(); }, 30);
  });

  const API = { task: () => window.alex.tasks, event: () => window.alex.events, note: () => window.alex.notes };

  async function deleteWithUndo(kind, item) {
    if (!item) return;
    await API[kind]().remove(item.id);
    avatar.setExpression('sad', 1200);
    const what = kind === 'note' ? `Nota «${esc(AlexShared.notes.label(item))}» eliminada` : `${kind === 'task' ? 'Tarea' : 'Evento'} «${esc(item.title)}» eliminado`;
    UI.toast(what, {
      action: 'Deshacer', onAction: () => window.alex.restore(kind, item.id), kind: 'info',
    });
  }

  // ------------------------------------------------------------ caja de órdenes
  let previewTimer = null;
  async function updatePreview() {
    const text = input.value.trim();
    if (text.length < 3) { previewEl.classList.remove('show'); return; }
    const p = await window.alex.preview(text);
    if (input.value.trim() !== text) return;
    const kind = p.kind === 'event' ? `${icon('calendar')}Evento` : p.kind === 'note' ? `${icon('notes')}Nota` : `${icon('tasks')}Tarea`;
    previewEl.innerHTML = `<span class="pv-kind ${p.kind}">${kind}</span><span class="pv-text">${esc(p.summary.replace(/^(Tarea|Evento|Nota) /, ''))}</span><span class="pv-hint">Intro para crear</span>`;
    previewEl.classList.add('show');
  }
  input.addEventListener('input', () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 120);
    if (input.value.trim()) avatar.setBaseExpression('thinking'); else avatar.setBaseExpression('normal');
  });
  input.addEventListener('blur', () => avatar.setBaseExpression('normal'));

  async function runCommand(text) {
    if (!text) return;
    setStatus('Pensando…', 'thinking');
    const { parsed, item } = await window.alex.run(text);
    setStatus('Listo', 'normal');
    if (!item) {
      avatar.setExpression('curious', 1800);
      UI.toast('¿Qué quieres que apunte? Prueba con «recuérdame mañana a las 9 llamar al dentista».', { kind: 'info', ms: 4000 });
      return;
    }
    input.value = '';
    previewEl.classList.remove('show');
    avatar.setBaseExpression('normal');
    avatar.setExpression(parsed.recurrence ? 'proud' : 'happy', 2200);
    const kind = parsed.kind === 'event' || parsed.kind === 'note' ? parsed.kind : 'task';
    UI.toast(`<b>Hecho${parsed.source === 'ai' ? ' (con IA)' : ''}.</b> ${esc(parsed.summary)}`, {
      action: 'Deshacer',
      ms: 7000,
      onAction: async () => {
        await API[kind]().remove(item.id);
        avatar.setExpression('wink', 1200);
      },
    });
  }

  document.getElementById('command').addEventListener('submit', (e) => {
    e.preventDefault();
    runCommand(input.value.trim());
  });

  // voz: Whisper local, OpenAI (de pago, si se eligió) o, en modo experimental, el reconocedor de Windows
  let listening = false;
  let recording = null;
  let aiStatus = null;

  function voiceAvailable() {
    const st = state.settings;
    if (!st.voiceInput) return false;
    if (st.voiceEngine === 'windows') return true;
    if (st.voiceEngine === 'openai' && aiStatus && aiStatus.cloud && aiStatus.cloud.keys.openai) return true;
    return !!(aiStatus && aiStatus.stt && aiStatus.stt.installed);
  }

  function updateMic() { micBtn.hidden = !voiceAvailable(); }

  async function withVoiceResult(res) {
    listening = false;
    micBtn.classList.remove('on');
    micBtn.style.removeProperty('--level');
    setStatus('Listo', 'normal');
    if (res && res.text) {
      input.value = res.text;
      await updatePreview();
      runCommand(res.text);
    } else if (res && (res.error === 'no-recognizer' || res.error === 'unsupported')) {
      UI.toast('No encuentro el reconocimiento de voz en español de Windows. Prueba la voz con Whisper en Ajustes, o pulsa <b>Win + H</b> para dictar en la caja.', { kind: 'info', ms: 9000 });
      input.focus();
    } else if (res && res.error === 'no-speech') {
      avatar.setExpression('curious', 1500);
      UI.toast('No te he oído. ¿Lo intentamos otra vez?', { kind: 'info', ms: 3000 });
    } else if (res && res.error === 'failed') {
      UI.toast(`No he podido entenderte${res.detail ? `: ${esc(res.detail)}` : ''}`, { kind: 'info' });
    }
  }

  micBtn.addEventListener('click', async () => {
    if (listening) {
      if (recording) recording.stop(); else window.alex.stopListening();
      return;
    }
    listening = true;
    micBtn.classList.add('on');
    if (state.settings.voiceEngine === 'windows') {
      setStatus('Preparando…', 'listening');
      const off = window.alex.onSpeechStatus((s) => { if (s === 'listening') setStatus('Te escucho…', 'listening'); });
      const res = await window.alex.listen();
      off();
      return withVoiceResult(res);
    }
    try {
      setStatus('Te escucho…', 'listening');
      recording = await AlexRecorder.record({ onLevel: (l) => micBtn.style.setProperty('--level', l.toFixed(2)) });
      const wav = await recording.result;
      recording = null;
      if (!wav) return withVoiceResult({ error: 'no-speech' });
      setStatus('Pensando…', 'thinking');
      return withVoiceResult(await window.alex.ai.transcribe(wav));
    } catch (err) {
      recording = null;
      return withVoiceResult({ error: 'failed', detail: /Permission|NotAllowed|NotFound/i.test(String(err)) ? 'no hay micrófono disponible' : err.message });
    }
  });

  window.alex.ai.onStatus((st) => { aiStatus = st; updateMic(); });
  window.alex.ai.status().then((st) => { aiStatus = st; updateMic(); });

  // ------------------------------------------------------------ avisos activos
  const alertsEl = document.getElementById('alerts');
  function renderAlerts(list) {
    alertsEl.innerHTML = list.map((a) => `
      <div class="alert" data-key="${esc(a.key)}">
        <span class="alert-ico">${icon('bell')}</span>
        <div class="alert-text"><b>${esc(a.kind === 'event' ? a.title : a.body)}</b><span>${esc(a.kind === 'event' ? a.body : a.when ? du.shortWhen(a.when) : a.title)}</span></div>
        ${a.kind === 'task' ? '<button class="btn small primary" data-alert="done">Hecho</button>' : ''}
        <button class="btn small" data-alert="snooze">10 min más</button>
        <button class="icon-btn" data-alert="dismiss" title="Descartar">${icon('x')}</button>
      </div>`).join('');
    alertsEl.classList.toggle('show', list.length > 0);
    if (list.length) avatar.setBaseExpression('alert');
    else if (avatar.expression === 'alert') avatar.setBaseExpression('normal');
  }
  alertsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-alert]');
    if (!b) return;
    window.alex.alerts.resolve(b.closest('[data-key]').dataset.key, b.dataset.alert);
  });
  window.alex.alerts.onChange(renderAlerts);
  window.alex.alerts.get().then(renderAlerts);

  // ------------------------------------------------------------ ventana
  document.getElementById('close').addEventListener('click', () => window.alex.close());

  /* Mover el panel: se arrastra desde el menú, la cabecera y los huecos vacíos (también alrededor de la caja de órdenes),
     nunca desde botones, campos o tarjetas. */
  const DRAG_ZONES = '.sidebar, .topbar';
  const NO_DRAG = 'button, input, select, textarea, a, label, [contenteditable], [data-no-drag], .nav-item';
  panelEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || modalOpen) return;
    const t = e.target;
    if (t.closest(NO_DRAG)) return;
    const gap = t === panelEl || t.matches('.main, .view, .scroll, .settings');
    if (!gap && !t.closest(DRAG_ZONES)) return;
    e.preventDefault();
    try { panelEl.setPointerCapture(e.pointerId); } catch (_) { /* nada */ }
    panelEl.classList.add('moving');
    window.alex.dragStart();
    const end = () => {
      panelEl.classList.remove('moving');
      window.alex.dragEnd();
      panelEl.removeEventListener('pointerup', end);
      panelEl.removeEventListener('pointercancel', end);
    };
    panelEl.addEventListener('pointerup', end);
    panelEl.addEventListener('pointercancel', end);
  });
  const pinBtn = document.getElementById('pin');
  pinBtn.addEventListener('click', () => {
    const on = pinBtn.getAttribute('aria-pressed') !== 'true';
    pinBtn.setAttribute('aria-pressed', String(on));
    pinBtn.title = on ? 'Fijado: no se cierra al hacer clic fuera' : 'Mantener abierto';
    window.alex.pin(on);
  });
  document.getElementById('quit').addEventListener('click', () => window.alex.quit());
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.sidebar [data-view]');
    if (b) go(b.dataset.view);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !modalOpen && e.target.matches && e.target.matches('.note-card')) {
      Editor.openNote(state.notes.find((x) => x.id === e.target.dataset.id));
      return;
    }
    if (e.key === 'Escape' && !modalOpen) {
      if (input.value) { input.value = ''; previewEl.classList.remove('show'); return; }
      window.alex.close();
    }
    if (e.ctrlKey && !e.altKey && /^[1-4]$/.test(e.key)) go(['inicio', 'tareas', 'calendario', 'notas'][+e.key - 1]);
    if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); }
  });

  /* Apertura: el panel crece desde el punto donde estaba la mascota. */
  window.alex.onOpen(({ originX, originY, view, focus }) => {
    if (currentAnim) currentAnim.cancel();
    if (view && window.Views[view]) { state.view = view; state.focus = focus || null; }
    panelEl.style.transformOrigin = `${originX}px ${originY}px`;
    panelEl.classList.add('visible');
    render();
    currentAnim = panelEl.animate([
      { transform: 'scale(0.06)', opacity: 0, borderRadius: '60px', filter: 'blur(6px)' },
      { transform: 'scale(1.015)', opacity: 1, borderRadius: '30px', filter: 'blur(0)', offset: 0.72 },
      { transform: 'scale(1)', opacity: 1, borderRadius: 'var(--radius-panel)', filter: 'blur(0)' },
    ], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
    panelEl.classList.add('content-in');
    avatar.setExpression('happy', 1200);
    setTimeout(() => input.focus(), 120);
  });

  window.alex.onClose(() => {
    if (currentAnim) currentAnim.cancel();
    window.alex.stopListening();
    currentAnim = panelEl.animate([
      { transform: 'scale(1)', opacity: 1, filter: 'blur(0)' },
      { transform: 'scale(0.06)', opacity: 0, filter: 'blur(4px)' },
    ], { duration: 230, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'both' });
    currentAnim.onfinish = () => {
      panelEl.classList.remove('visible', 'content-in');
      document.getElementById('modal-root').innerHTML = '';
      modalOpen = false;
      window.alex.hidden();
    };
  });

  // ------------------------------------------------------------ datos
  function applySettings(s) {
    state.settings = s;
    AlexThemes.apply(s.theme, s.customThemes);
    updateMic();
  }

  // «Abrir en Alex» desde un post-it con el panel ya abierto
  window.alex.onShowNote((id) => {
    if (modalOpen) return;
    state.focus = `note:${id}`;
    go('notas');
  });

  window.alex.onData((snap) => {
    state.tasks = snap.tasks;
    state.events = snap.events;
    state.notes = snap.notes || [];
    state.ownCalendars = snap.calendars || [];
    state.stickies = snap.stickies || {};
    state.external = snap.external || [];
    state.calendarStatus = snap.calendarStatus || {};
    if (panelEl.classList.contains('visible')) render();
  });
  window.alex.onSettings((s) => {
    applySettings(s);
    if (['ajustes', 'inicio', 'notas'].includes(state.view)) render();
  });

  // refresca "hoy", horas relativas, etc. cada minuto
  setInterval(() => { if (panelEl.classList.contains('visible') && !modalOpen) render(); }, 60000);

  window.Panel = {
    render,
    go,
    avatar,
    deleteWithUndo,
    setModalOpen(v) { modalOpen = v; },
  };

  UI.hydrateIcons();
  window.alex.getData().then((snap) => {
    state.tasks = snap.tasks;
    state.events = snap.events;
    state.notes = snap.notes || [];
    state.ownCalendars = snap.calendars || [];
    state.stickies = snap.stickies || {};
    state.external = snap.external || [];
    state.calendarStatus = snap.calendarStatus || {};
    state.file = snap.file;
    applySettings(snap.settings);
    render();
  });
})();
