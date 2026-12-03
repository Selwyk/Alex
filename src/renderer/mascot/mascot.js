/* Ventana de la mascota: ojos que siguen al cursor, expresiones y arrastre. */
(function () {
  'use strict';
  const el = document.getElementById('alex');
  const face = AlexFace.create(el, { reach: 320 });
  let sleeping = false;
  let hovering = false;

  window.alex.onTheme((t) => AlexThemes.apply(t.theme, t.customThemes));

  window.alex.onCursor(({ dx, dy }) => {
    if (sleeping) return;
    face.look(dx, dy);
  });

  window.alex.onHover((on) => {
    hovering = on;
    el.classList.toggle('hover', on);
    if (sleeping) { sleeping = false; face.setBaseExpression('normal'); face.setExpression('surprised', 900); return; }
    if (on) face.setExpression('curious', 1500);
  });

  window.alex.onSleep((asleep) => {
    sleeping = asleep;
    face.setBaseExpression(asleep ? 'sleepy' : 'normal');
    if (!asleep) face.setExpression('surprised', 800);
  });

  window.alex.onExpression(({ name, ms }) => {
    face.setExpression(name, ms || 1500);
    if (name === 'happy' || name === 'alert') {
      el.classList.remove('hop');
      void el.offsetWidth;
      el.classList.add('hop');
    }
  });

  // ---- avisos: alarma corta (generada, sin ficheros de sonido) y cara de aviso mientras haya pendientes
  let audio = null;
  function chime(volume = 0.6) {
    try {
      audio = audio || new AudioContext();
      const t0 = audio.currentTime + 0.05;
      const notes = [659.25, 830.61, 987.77, 1318.5]; // mi - sol# - si - mi
      for (let rep = 0; rep < 2; rep++) {
        notes.forEach((f, i) => {
          const t = t0 + rep * 0.9 + i * 0.13;
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.type = 'triangle';
          osc.frequency.value = f;
          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(0.25 * volume, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
          osc.connect(gain).connect(audio.destination);
          osc.start(t);
          osc.stop(t + 0.5);
        });
      }
    } catch (_) { /* sin audio */ }
  }
  window.alex.onAlarm(({ volume }) => {
    sleeping = false;
    chime(volume == null ? 0.6 : volume);
    el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
  });
  window.alex.onAlerts((count) => {
    if (count) { sleeping = false; face.setBaseExpression('alert'); }
    else face.setBaseExpression(sleeping ? 'sleepy' : 'normal');
  });

  // arrastrar: el proceso principal mueve la ventana siguiendo al cursor
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    el.classList.add('dragging');
    window.alex.dragStart(e.clientX, e.clientY);
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    el.classList.remove('dragging');
    window.alex.dragEnd();
  });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); window.alex.contextMenu(); });

  // de vez en cuando mira a otro lado o pone una cara, para que parezca vivo
  setInterval(() => {
    if (sleeping || hovering) return;
    const r = Math.random();
    if (r < 0.08) face.setExpression('wink', 900);
    else if (r < 0.14) face.setExpression('happy', 1200);
  }, 15000);
})();
