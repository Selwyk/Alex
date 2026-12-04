/* Notas: listado tipo tablero de post-its. Cualquier nota se puede sacar al escritorio. */
(function () {
  'use strict';
  const notesUtil = AlexShared.notes;
  const { state, esc, icon } = UI;
  window.Views = window.Views || {};

  const FILTERS = [['todas', 'Todas'], ['escritorio', 'En el escritorio']];

  const onDesk = (n) => !!(state.stickies[n.id] && state.stickies[n.id].open) && state.settings.showStickies !== false;

  function filtered() {
    const q = (state.noteQuery || '').trim().toLowerCase();
    let list = state.notes.slice();
    if (state.noteFilter === 'escritorio') list = list.filter(onDesk);
    if (q) list = list.filter((n) => `${n.title || ''}\n${n.text || ''}`.toLowerCase().includes(q));
    return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  // un pelín torcidas, cada una a su manera (siempre igual para la misma nota)
  function tilt(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return ((Math.abs(h) % 7) - 3) * 0.45;
  }

  function card(n) {
    const c = notesUtil.color(n.color);
    const desk = onDesk(n);
    const title = (n.title || '').trim();
    return `
      <li class="note-card" data-id="${esc(n.id)}" data-action="edit-note" style="--paper:${c.bg}; --tilt:${tilt(n.id)}deg" tabindex="0">
        ${title ? `<div class="note-title">${esc(title)}</div>` : ''}
        <div class="note-text">${esc(n.text || '') || (title ? '' : '<span class="note-empty">Nota vacía</span>')}</div>
        <div class="note-foot">
          <button class="note-btn ${desk ? 'on' : ''}" data-action="toggle-sticky" title="${desk ? 'Quitar del escritorio' : 'Poner en el escritorio'}">${icon('sticky')}${desk ? 'En el escritorio' : ''}</button>
          <span class="grow"></span>
          <button class="note-btn" data-action="delete-note" title="Eliminar">${icon('trash')}</button>
        </div>
      </li>`;
  }

  window.Views.notas = {
    title: () => 'Notas',
    sub: () => {
      const n = state.notes.length;
      const d = state.notes.filter(onDesk).length;
      if (!n) return 'Apunta lo que se te ocurra';
      return `${n} nota${n > 1 ? 's' : ''}${d ? ` · ${d} en el escritorio` : ''}`;
    },
    render(root) {
      const list = filtered();
      const counts = { todas: state.notes.length, escritorio: state.notes.filter(onDesk).length };
      const hadFocus = document.activeElement && document.activeElement.name === 'note-q';
      let body;
      if (!state.notes.length) body = UI.empty('Aún no hay notas. Crea una o escríbele a Alex «nota: …» arriba.', 'happy');
      else if (!list.length) body = UI.empty(state.noteQuery ? 'No encuentro ninguna nota con eso.' : 'No tienes notas en el escritorio ahora mismo.', 'curious');
      else body = `<ul class="notes-grid">${list.map(card).join('')}</ul>`;
      root.innerHTML = `
        <div class="toolbar">
          <div class="tabs">${FILTERS.map(([id, l]) => `<button class="tab ${state.noteFilter === id ? 'active' : ''}" data-note-filter="${id}">${l}<span class="count">${counts[id]}</span></button>`).join('')}</div>
          <label class="search">${icon('search')}<input name="note-q" placeholder="Buscar en las notas" value="${esc(state.noteQuery || '')}" autocomplete="off" /></label>
          <span class="grow"></span>
          ${state.settings.showStickies === false && state.notes.some((n) => state.stickies[n.id] && state.stickies[n.id].open)
            ? `<button class="btn small" data-action="show-stickies" title="Las notas del escritorio están ocultas">${icon('sticky')}Mostrar post-its</button>` : ''}
          <button class="btn small" data-new="sticky" title="Nueva nota directamente en el escritorio">${icon('sticky')}Nuevo post-it</button>
          <button class="btn primary small" data-new="note">${icon('plus')}Nueva nota</button>
        </div>
        <div class="scroll">${body}</div>`;
      root.querySelectorAll('[data-note-filter]').forEach((b) => b.addEventListener('click', () => { state.noteFilter = b.dataset.noteFilter; window.Panel.render(); }));
      const q = root.querySelector('[name=note-q]');
      q.addEventListener('input', () => {
        state.noteQuery = q.value;
        const pos = q.selectionStart;
        window.Panel.render();
        const again = document.querySelector('[name=note-q]');
        if (again) { again.focus(); again.setSelectionRange(pos, pos); }
      });
      if (hadFocus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }

      // abrir una nota concreta (desde «Abrir en Alex» de un post-it)
      if (state.focus && state.focus.startsWith('note:')) {
        const id = state.focus.slice(5);
        state.focus = null;
        const n = state.notes.find((x) => x.id === id);
        if (n) setTimeout(() => Editor.openNote(n), 60);
      }
    },
  };
})();
