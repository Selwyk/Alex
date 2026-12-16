/*
 * Mini panel de hoy: qué se muestra y dónde se coloca.
 * Se usa en el proceso principal (colocación) y en la ventanita (resumen del día).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.AlexShared = root.AlexShared || {}).minipanel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COMPACT = { width: 276, height: 44 };
  const EXTENDED_W = 290;
  const MIN_EXT_H = 130;
  const MAX_EXT_H = 480;

  /**
   * Resumen del día.
   * @param {{ tasks: Array, occurrences: Array<{event:Object,start:Date,end:Date}>, now: Date, bucket: (t:Object, now:Date)=>string }} p
   *   tasks = tareas pendientes; occurrences = eventos de hoy ya filtrados por calendarios visibles.
   * @returns {{ tasks: Array, events: Array, overdue: number, next: null | { when: Date, live: boolean, title: string } }}
   */
  function summarize({ tasks, occurrences, now, bucket }) {
    const due = tasks
      .filter((t) => ['overdue', 'today'].includes(bucket(t, now)))
      .sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const overdue = due.filter((t) => bucket(t, now) === 'overdue').length;
    const timed = occurrences.filter((o) => !o.event.allDay && o.end > now);
    const live = timed.find((o) => o.start <= now);
    const upcoming = timed.find((o) => o.start > now);
    const pick = live || upcoming;
    return {
      tasks: due,
      events: occurrences,
      overdue,
      next: pick ? { when: pick.start, live: !!live, title: pick.event.title } : null,
    };
  }

  /** Tamaño de la ventana: compacta, o extendida con el alto que pide el contenido (entre un mínimo y un máximo). */
  function sizeFor(expanded, contentHeight) {
    if (!expanded) return { ...COMPACT };
    const h = Number.isFinite(contentHeight) ? contentHeight : 350;
    return { width: EXTENDED_W, height: Math.round(Math.max(MIN_EXT_H, Math.min(MAX_EXT_H, h))) };
  }

  /**
   * Posición dentro de una zona de trabajo: sin posición guardada, arriba a la derecha; con ella, lo bastante
   * dentro de la pantalla para poder cogerla. Si al crecer se saldría por abajo, sube lo justo.
   */
  function place(pos, size, wa) {
    const margin = 24;
    const ok = pos && Number.isFinite(pos.x) && Number.isFinite(pos.y);
    const x0 = ok ? pos.x : wa.x + wa.width - size.width - margin;
    const y0 = ok ? pos.y : wa.y + margin;
    const x = Math.max(wa.x - size.width + 80, Math.min(wa.x + wa.width - 80, x0));
    const y = Math.max(wa.y, Math.min(wa.y + wa.height - size.height, y0));
    return { x: Math.round(x), y: Math.round(y), width: size.width, height: size.height };
  }

  /**
   * Tema del mini panel: 'oscuro' (por defecto), 'claro' o 'igual' (el mismo que Alex).
   * Con oscuro/claro se respeta el tema de Alex si ya es de ese tipo; si no, se usa Lima o Claro.
   * @param {string} mode  @param {{ id: string, base: 'dark'|'light' }} alex  tema de Alex ya resuelto
   */
  function themeFor(mode, alex) {
    if (mode === 'igual') return alex.id;
    const want = mode === 'claro' ? 'light' : 'dark';
    if (alex.base === want) return alex.id;
    return want === 'light' ? 'claro' : 'lima';
  }

  return { themeFor, COMPACT, EXTENDED_W, MIN_EXT_H, MAX_EXT_H, summarize, sizeFor, place };
});
