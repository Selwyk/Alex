/* Un post-it en el escritorio: se escribe directamente y se guarda solo. */
(function () {
  'use strict';
  const notes = AlexShared.notes;
  const titleEl = document.getElementById('title');
  const textEl = document.getElementById('text');
  const onTopBtn = document.getElementById('ontop');

  const ICONS = {
    new: '<path d="M12 5v14M5 12h14"/>',
    ontop: '<path d="M9 3.5h6M10 3.5v5.5l-3.5 4h11L14 9V3.5M12 13v7.5"/>',
    more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
    hide: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  Object.entries(ICONS).forEach(([id, p]) => { document.getElementById(id).innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`; });

  let current = null;
  let saveTimer = null;
  let pending = {};

  function apply(payload) {
    if (!payload || !payload.note) return;
    const n = payload.note;
    current = n;
    document.body.style.setProperty('--paper', notes.color(n.color).bg);
    document.title = notes.label(n);
    // lo que se está escribiendo aquí no se pisa
    if (document.activeElement !== titleEl && !('title' in pending) && titleEl.value !== (n.title || '')) titleEl.value = n.title || '';
    if (document.activeElement !== textEl && !('text' in pending) && textEl.value !== (n.text || '')) textEl.value = n.text || '';
    onTopBtn.setAttribute('aria-pressed', String(!!payload.onTop));
    onTopBtn.title = payload.onTop ? 'Siempre encima (activado)' : 'Siempre encima (desactivado)';
  }

  function flush() {
    clearTimeout(saveTimer);
    if (!Object.keys(pending).length) return;
    const patch = pending;
    pending = {};
    window.sticky.update(patch);
  }

  function queue(field, value) {
    pending[field] = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
  }

  titleEl.addEventListener('input', () => queue('title', titleEl.value));
  textEl.addEventListener('input', () => queue('text', textEl.value));
  titleEl.addEventListener('blur', flush);
  textEl.addEventListener('blur', flush);
  titleEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && titleEl.selectionStart === titleEl.value.length)) { e.preventDefault(); textEl.focus(); }
  });
  window.addEventListener('beforeunload', flush);

  document.getElementById('new').addEventListener('click', () => { flush(); window.sticky.newNote(); });
  document.getElementById('hide').addEventListener('click', () => { flush(); window.sticky.hide(); });
  document.getElementById('more').addEventListener('click', () => { flush(); window.sticky.menu(); });
  onTopBtn.addEventListener('click', () => window.sticky.setOnTop(onTopBtn.getAttribute('aria-pressed') !== 'true'));
  document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input, textarea')) return; // dentro del texto no molesta (Ctrl+C / Ctrl+V)
    e.preventDefault();
    window.sticky.menu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); flush(); window.sticky.newNote(); }
  });

  window.sticky.onNote(apply);
  window.sticky.get().then((p) => {
    apply(p);
    // nota recién creada y vacía: a escribir directamente
    if (current && !current.title && !current.text) textEl.focus();
  });
})();
