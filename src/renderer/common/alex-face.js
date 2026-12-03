/*
 * La cara de Alex: un SVG con ojos que siguen al cursor y varias expresiones.
 * Se usa en la mascota del escritorio y en el avatar del panel.
 *
 *   const face = AlexFace.create(element);
 *   face.look(dx, dy);              // vector desde el centro de Alex hasta el cursor (px de pantalla)
 *   face.setExpression('happy', 2000);
 *
 * Expresiones: normal, happy, love, surprised, sleepy, wink, angry, dizzy, curious, sad,
 *              listening (escucha), thinking (piensa), alert (aviso), proud (orgulloso)
 */
(function () {
  'use strict';

  const EYES = [
    { id: 'l', cx: 37, cy: 55 },
    { id: 'r', cx: 63, cy: 55 },
  ];

  function eyeMarkup({ id, cx, cy }) {
    return `
      <g class="eye eye-${id}" transform="translate(${cx} ${cy})">
        <g class="pupil-move">
          <g class="pupil-shape">
            <ellipse class="pupil" rx="5.6" ry="7.4" />
            <circle class="shine" cx="-1.9" cy="-2.8" r="1.7" />
            <circle class="shine small" cx="1.8" cy="2.6" r="0.8" />
          </g>
        </g>
        <path class="arc" d="M-6.2 2.2 Q0 -6.4 6.2 2.2" />
        <path class="sad-arc" d="M-6 -1.5 Q0 4.5 6 -1.5" />
        <path class="line" d="M-6.2 1 L6.2 1" />
        <g class="cross"><path d="M-5 -5 L5 5" /><path d="M5 -5 L-5 5" /></g>
        <path class="heart" d="M0 6 C-9 -1 -6 -8 0 -3.4 C6 -8 9 -1 0 6 Z" />
        <path class="spiral" d="M0 0 m0 -1.2 a1.2 1.2 0 1 1 -1.2 1.2 a2.6 2.6 0 1 1 2.6 2.6 a4.2 4.2 0 1 1 -4.2 -4.2 a5.6 5.6 0 1 1 5.6 5.6" />
        <path class="brow" d="${id === 'l' ? 'M-7 -13 L6 -9' : 'M7 -13 L-6 -9'}" />
      </g>`;
  }

  const SVG = `
    <svg class="alex-face" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="alexBody-ID" class="body-grad" cx="38%" cy="30%" r="80%">
          <stop offset="0%" stop-color="var(--mascot-light, #ffffff)" />
          <stop offset="65%" stop-color="var(--mascot-body, #f3efe4)" />
          <stop offset="100%" stop-color="var(--mascot-shade, #d9d2c0)" />
        </radialGradient>
      </defs>
      <ellipse class="ground" cx="50" cy="94" rx="30" ry="3.6" />
      <g class="bob">
        <g class="sprout">
          <path class="stem" d="M50 23 C50 17 51 13 53 10" />
          <path class="leaf" d="M53 10 C56 3 65 3 68 6 C64 11 58 12 53 10 Z" />
          <path class="leaf small" d="M52 13 C47 9 41 10 39 13 C43 16 48 16 52 13 Z" />
        </g>
        <path class="body" d="M50 21 C77 21 90 31 90 57 C90 80 77 91 50 91 C23 91 10 80 10 57 C10 31 23 21 50 21 Z" fill="url(#alexBody-ID)" />
        <ellipse class="rim" cx="50" cy="56" rx="38" ry="33" />
        <g class="features">
        <ellipse class="cheek" cx="25" cy="67" rx="6" ry="3.6" />
        <ellipse class="cheek" cx="75" cy="67" rx="6" ry="3.6" />
        ${EYES.map(eyeMarkup).join('')}
        <path class="mouth smile" d="M45.5 70 Q50 73.6 54.5 70" />
        <path class="mouth grin" d="M43 68.5 Q50 77 57 68.5 Z" />
        <ellipse class="mouth oh" cx="50" cy="72" rx="2.6" ry="3.2" />
        <path class="mouth flat" d="M46 71.5 L54 71.5" />
        <path class="mouth frown" d="M45.5 73 Q50 69.5 54.5 73" />
        <path class="mouth wavy" d="M43 72 q2.3 -2.4 4.6 0 t4.6 0 t4.6 0" />
        </g>
        <g class="deco dots"><circle cx="70" cy="15" r="2.4" /><circle cx="78" cy="12" r="2.4" /><circle cx="86" cy="9" r="2.4" /></g>
        <g class="deco badge"><circle cx="84" cy="27" r="7" /><text x="84" y="31" text-anchor="middle">!</text></g>
        <g class="deco stars">
          <path d="M16 18 l1.6 3.6 3.9 .4 -2.9 2.6 .8 3.8 -3.4 -2 -3.4 2 .8 -3.8 -2.9 -2.6 3.9 -.4 Z" />
          <path d="M84 14 l1.2 2.7 2.9 .3 -2.2 1.9 .6 2.9 -2.5 -1.5 -2.5 1.5 .6 -2.9 -2.2 -1.9 2.9 -.3 Z" />
          <path d="M90 78 l1 2.2 2.4 .3 -1.8 1.6 .5 2.3 -2.1 -1.2 -2.1 1.2 .5 -2.3 -1.8 -1.6 2.4 -.3 Z" />
        </g>
        <g class="zzz"><text x="78" y="22">z</text><text x="85" y="13">z</text></g>
      </g>
      <g class="deco bars left"><rect x="0" y="48" width="2.4" height="14" rx="1.2" /><rect x="4" y="44" width="2.4" height="22" rx="1.2" /></g>
      <g class="deco bars right"><rect x="93.6" y="44" width="2.4" height="22" rx="1.2" /><rect x="97.6" y="48" width="2.4" height="14" rx="1.2" /></g>
    </svg>`;

  /*
   * Para añadir una expresión nueva: añadir su nombre aquí y sus reglas .expr-<nombre> en alex-face.css
   * (qué piezas se ven: ojos, arcos, corazones, decoraciones…).
   */
  const EXPRESSIONS = ['normal', 'happy', 'love', 'surprised', 'sleepy', 'wink', 'angry', 'dizzy', 'curious', 'sad',
    'listening', 'thinking', 'alert', 'proud'];

  function create(container, opts = {}) {
    const uid = Math.random().toString(36).slice(2, 8);
    container.innerHTML = SVG.replace(/alexBody-ID/g, `alexBody-${uid}`);
    const svg = container.querySelector('svg');
    const moves = [...svg.querySelectorAll('.pupil-move')];
    const features = svg.querySelector('.features');
    const sprout = svg.querySelector('.sprout');
    const grad = svg.querySelector('.body-grad');
    const tilt = opts.tilt !== false;
    let k3d = { x: 0, y: 0 };
    let expression = 'normal';
    let baseExpression = opts.expression || 'normal';
    let resetTimer = null;
    let blinkTimer = null;
    let lastLook = { x: 0, y: 0 };
    const reach = opts.reach || 260; // distancia (px) a la que los ojos llegan al tope

    function apply(name) {
      EXPRESSIONS.forEach((e) => svg.classList.remove(`expr-${e}`));
      svg.classList.add(`expr-${name}`);
      expression = name;
    }

    function setExpression(name, durationMs) {
      if (!EXPRESSIONS.includes(name)) name = 'normal';
      clearTimeout(resetTimer);
      apply(name);
      if (durationMs) resetTimer = setTimeout(() => apply(baseExpression), durationMs);
    }

    function setBaseExpression(name) {
      baseExpression = EXPRESSIONS.includes(name) ? name : 'normal';
      if (!resetTimer || expression === 'normal') apply(baseExpression);
    }

    function look(dx, dy) {
      const dist = Math.hypot(dx, dy);
      const k = Math.min(1, dist / reach);
      const ang = Math.atan2(dy, dx);
      const x = Math.cos(ang) * 5.2 * k;
      const y = Math.sin(ang) * 4.2 * k;
      if (Math.abs(x - lastLook.x) < 0.05 && Math.abs(y - lastLook.y) < 0.05) return;
      lastLook = { x, y };
      moves.forEach((m) => m.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`));
      if (tilt) turn(Math.cos(ang) * k, Math.sin(ang) * k);
    }

    /*
     * Sensación de 3D: la cara (ojos, boca, mofletes) se desplaza más que el contorno (paralaje),
     * el brillo del cuerpo se mueve al lado contrario, el brote se inclina y el SVG entero
     * gira un poco con perspectiva, como si Alex volviera la cabeza hacia el cursor.
     */
    function turn(nx, ny) {
      k3d.x += (nx - k3d.x) * 0.5;
      k3d.y += (ny - k3d.y) * 0.5;
      const fx = k3d.x * 7;
      const fy = k3d.y * 4.5;
      features.setAttribute('transform', `translate(${fx.toFixed(2)} ${fy.toFixed(2)})`);
      sprout.setAttribute('transform', `translate(${(k3d.x * 3).toFixed(2)} ${(k3d.y * 1.2).toFixed(2)}) rotate(${(k3d.x * 9).toFixed(1)} 50 23)`);
      grad.setAttribute('cx', `${(38 - k3d.x * 16).toFixed(1)}%`);
      grad.setAttribute('cy', `${(30 - k3d.y * 10).toFixed(1)}%`);
      svg.style.transform = `perspective(260px) rotateY(${(k3d.x * 16).toFixed(1)}deg) rotateX(${(-k3d.y * 10).toFixed(1)}deg)`;
    }

    function blink() {
      svg.classList.add('blink');
      setTimeout(() => svg.classList.remove('blink'), 130);
    }

    function scheduleBlink() {
      clearTimeout(blinkTimer);
      blinkTimer = setTimeout(() => {
        blink();
        if (Math.random() < 0.18) setTimeout(blink, 240); // a veces parpadea dos veces
        scheduleBlink();
      }, 2200 + Math.random() * 4200);
    }

    apply(baseExpression);
    if (opts.blink !== false) scheduleBlink();

    return {
      svg,
      look,
      blink,
      setExpression,
      setBaseExpression,
      get expression() { return expression; },
      destroy() { clearTimeout(blinkTimer); clearTimeout(resetTimer); },
    };
  }

  window.AlexFace = { create, EXPRESSIONS };
})();
