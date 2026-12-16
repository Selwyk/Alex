/* Ventana grande del calendario: panel de calendarios a la izquierda (mostrar/ocultar) y el mes a la derecha. */
(function () {
  'use strict';
  const du = AlexShared.dateutil;
  const { state, esc } = UI;
  const viewEl = document.getElementById('view');
  const calsEl = document.getElementById('cals');
  const miniEl = document.getElementById('mini');
  let modalOpen = false;

  const hidden = () => state.settings.hiddenCalendars || [];

  function renderSide() {
    const st = state.calendarStatus || {};
    const ext = state.settings.externalCalendars || [];
    const mine = (state.ownCalendars || []).map((c) => c.id);
    const countOf = (id) => (id === 'own' ? state.events.filter((e) => !e.calendarId || !mine.includes(e.calendarId)).length
      : mine.includes(id) ? state.events.filter((e) => e.calendarId === id).length
        : state.external.filter((e) => e.calendarId === id).length);
    const rows = [{ id: 'own', name: 'Calendario de Alex', color: 'var(--accent)', sub: `${countOf('own')} eventos`, enabled: true }]
      .concat((state.ownCalendars || []).map((c) => ({ id: c.id, name: c.name, color: c.color, sub: `${countOf(c.id)} eventos`, enabled: true })))
      .concat(ext.map((c) => {
        const s = st[c.id] || {};
        let sub = c.enabled ? `${countOf(c.id)} eventos · solo lectura` : 'Desactivado en Ajustes';
        if (c.enabled && s.error) sub = 'No se pudo actualizar';
        return { id: c.id, name: c.name, color: c.color, sub, enabled: c.enabled, err: c.enabled && !!s.error };
      }));
    calsEl.innerHTML = rows.map((r) => `
      <li class="cw-cal ${r.enabled ? '' : 'off'} ${hidden().includes(r.id) ? 'hid' : 'on'}">
        <label class="cw-check" title="${r.enabled ? 'Mostrar u ocultar este calendario' : 'Actívalo en Ajustes > Calendarios'}">
          <input type="checkbox" data-cal="${esc(r.id)}" ${hidden().includes(r.id) ? '' : 'checked'} ${r.enabled ? '' : 'disabled'} />
          <span class="cbox" style="--c:${esc(r.color)}"><svg viewBox="0 0 24 24"><path d="m6.5 12.5 3.6 3.6L17.5 8.7"/></svg></span>
          <span class="cw-cal-text"><b>${esc(r.name)}</b><small class="${r.err ? 'err' : ''}">${esc(r.sub)}</small></span>
        </label>
      </li>`).join('');
  }

  // minicalendario para saltar de mes
  function renderMini() {
    const m = state.calMonth;
    const now = new Date();
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const start = du.addDays(first, -((first.getDay() + 6) % 7));
    let cells = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((h) => `<span class="mh">${h}</span>`).join('');
    for (let i = 0; i < 42; i++) {
      const d = du.addDays(start, i);
      const key = du.toDateKey(d);
      cells += `<button data-mini="${key}" class="${d.getMonth() !== m.getMonth() ? 'o' : ''} ${du.sameDay(d, now) ? 't' : ''} ${key === state.calSelected ? 's' : ''}">${d.getDate()}</button>`;
    }
    miniEl.innerHTML = `<div class="mini-grid">${cells}</div>`;
  }

  function render() {
    if (!state.calMonth) {
      const now = new Date();
      state.calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      state.calSelected = du.toDateKey(now);
    }
    window.Views.calendario.render(viewEl, { big: true });
    UI.mountEmptyFaces(viewEl);
    UI.hydrateIcons();
    renderSide();
    renderMini();
  }

  calsEl.addEventListener('change', (e) => {
    const id = e.target.dataset.cal;
    if (!id) return;
    const set = new Set(hidden());
    if (e.target.checked) set.delete(id); else set.add(id);
    state.settings = { ...state.settings, hiddenCalendars: [...set] };
    render();
    window.alex.setSettings({ hiddenCalendars: [...set] });
  });
  miniEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mini]');
    if (!b) return;
    const d = du.parseLocal(b.dataset.mini);
    state.calSelected = b.dataset.mini;
    state.calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    render();
  });

  const API = { task: () => window.alex.tasks, event: () => window.alex.events };
  async function deleteWithUndo(kind, item) {
    if (!item) return;
    await API[kind]().remove(item.id);
    UI.toast(`Evento «${esc(item.title)}» eliminado`, { action: 'Deshacer', onAction: () => window.alex.restore(kind, item.id), kind: 'info' });
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-new],[data-action]');
    if (!t) return;
    if (t.dataset.new === 'event') return Editor.openEvent(null, t.dataset.date ? { start: `${t.dataset.date}T10:00` } : {});
    if (t.dataset.action === 'edit-event') {
      const id = t.closest('[data-id]').dataset.id;
      const ev = state.events.find((x) => x.id === id);
      if (ev) Editor.openEvent(ev); else Editor.showExternal(state.external.find((x) => x.id === id), t.closest('[data-date]')?.dataset.date);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalOpen) window.close();
  });

  window.Panel = { render, deleteWithUndo, setModalOpen(v) { modalOpen = v; }, go() {}, avatar: { setExpression() {} } };

  function applySettings(s) {
    state.settings = s;
    AlexThemes.apply(s.theme, s.customThemes);
  }
  function applySnap(snap) {
    state.tasks = snap.tasks;
    state.events = snap.events;
    state.ownCalendars = snap.calendars || [];
    state.external = snap.external || [];
    state.calendarStatus = snap.calendarStatus || {};
  }
  window.alex.onData((snap) => { applySnap(snap); render(); });
  window.alex.onSettings((s) => { applySettings(s); render(); });
  setInterval(() => { if (!modalOpen) render(); }, 60000);

  window.alex.getData().then((snap) => {
    applySnap(snap);
    applySettings(snap.settings);
    render();
  });
})();
