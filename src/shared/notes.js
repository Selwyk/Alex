/*
 * Notas: colores de post-it y órdenes del tipo «nota: comprar tornillos» o «post-it: llamar a Marta».
 * Se usa en el proceso principal, en el panel y en los post-its del escritorio.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.AlexShared = root.AlexShared || {}).notes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // colores clásicos de post-it; el texto siempre es oscuro para leerse bien
  const COLORS = [
    { id: 'amarillo', name: 'Amarillo', bg: '#ffe46b' },
    { id: 'lima', name: 'Lima', bg: '#d4f27a' },
    { id: 'menta', name: 'Menta', bg: '#a8ecc8' },
    { id: 'azul', name: 'Azul', bg: '#a9d8ff' },
    { id: 'lila', name: 'Lila', bg: '#d7c4ff' },
    { id: 'rosa', name: 'Rosa', bg: '#ffb8d4' },
    { id: 'naranja', name: 'Naranja', bg: '#ffc48a' },
  ];
  const DEFAULT_COLOR = 'amarillo';
  const INK = '#2b2a24';

  function color(id) {
    return COLORS.find((c) => c.id === id) || COLORS[0];
  }

  /** Título visible: el título o, si no hay, la primera línea del texto. */
  function label(note) {
    if (!note) return '';
    const t = String(note.title || '').trim();
    if (t) return t;
    const first = String(note.text || '').split('\n').map((s) => s.trim()).find(Boolean);
    return first ? first.slice(0, 80) : 'Nota sin título';
  }

  /*
   * «nota: …», «apunta una nota: …», «crea una nota que diga …», «post-it: …», «pon un post-it …».
   * Devuelve { text, sticky } o null si la orden no es una nota.
   */
  const RE = new RegExp(
    '^\\s*(?:alex[\\s,:]+)?'
      + '(?:(?:crea(?:me)?|cr[eé]ame|a[nñ]ade(?:me)?|pon(?:me)?|apunta(?:me)?|anota(?:me)?|guarda(?:me)?|nueva|nuevo)\\s+)?'
      + '(?:(?:una|un)\\s+)?'
      + '(nota(?:\\s+adhesiva)?|post[\\s-]?it|postit)'
      + '(?:\\s+(?:en\\s+el\\s+escritorio|flotante))?'
      + '(?:\\s*[:,.-]\\s*|\\s+(?:que\\s+(?:diga|ponga)|con|de|sobre)\\s+|\\s+)'
      + '([\\s\\S]+)$',
    'i',
  );

  function parseCommand(text) {
    const m = RE.exec(String(text || ''));
    if (!m) return null;
    const body = m[2].trim();
    if (!body) return null;
    const sticky = /post|adhesiva/i.test(m[1]) || /escritorio|flotante/i.test(m[0].slice(0, m[0].length - m[2].length));
    return { text: body.charAt(0).toUpperCase() + body.slice(1), sticky };
  }

  return { COLORS, DEFAULT_COLOR, INK, color, label, parseCommand };
});
