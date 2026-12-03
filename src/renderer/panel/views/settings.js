/* Ajustes: apariencia (temas), mascota, general y datos. */
(function () {
  'use strict';
  const { state, esc, icon } = UI;
  window.Views = window.Views || {};

  const EXPR_LABELS = {
    normal: 'Reposo', happy: 'Contento', love: 'Enamorado', surprised: 'Sorpresa', sleepy: 'Sueño', wink: 'Guiño',
    angry: 'Molesto', dizzy: 'Mareado', curious: 'Curioso', sad: 'Triste', listening: 'Escucha', thinking: 'Piensa',
    alert: 'Aviso', proud: 'Orgulloso',
  };

  function toggle(name, label, hint) {
    return `
      <label class="setting">
        <span class="setting-text"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</span>
        <input type="checkbox" data-setting="${name}" ${state.settings[name] ? 'checked' : ''} /><span class="switch"></span>
      </label>`;
  }

  // ---- servidor del HomeLab
  let pending = null; // { serverUrl, fingerprint } tras comprobar el servidor
  let syncStatus = {};

  function renderSync(box) {
    if (!box) return;
    const st = syncStatus;
    const du = AlexShared.dateutil;
    if (st.connected) {
      box.innerHTML = `
        <div class="sync-head">${icon('cloud')}<div><b>Conectado a tu servidor</b>
          <small>${esc(st.username)} · ${esc(st.serverUrl)}</small></div></div>
        <p class="small ${st.lastError ? 'danger-text' : 'muted'}">${st.running ? 'Sincronizando…' : st.lastError ? esc(st.lastError) : st.lastSyncAt ? `Última sincronización: ${esc(du.shortWhen(du.toLocalString(new Date(st.lastSyncAt))))}` : 'Pendiente'}</p>
        <div class="row-btns"><button class="btn small" data-sync="now">Sincronizar ahora</button><button class="btn small ghost" data-sync="logout">Desconectar</button></div>`;
    } else if (pending) {
      box.innerHTML = `
        <div class="sync-head">${icon('cloud')}<div><b>Servidor encontrado</b><small>${esc(pending.serverUrl)}</small></div></div>
        <p class="small muted">Comprueba que esta huella coincide con la que muestra el servidor al arrancar (o con <code>node src/cli.js fingerprint</code>):</p>
        <p class="fingerprint">${esc(pending.fingerprint || 'sin HTTPS')}</p>
        <form class="sync-form" data-sync-login autocomplete="off">
          <input name="username" placeholder="Usuario" required value="${esc(st.username || '')}" />
          <input name="password" type="password" placeholder="Contraseña" required />
          <input name="code" placeholder="Código de 6 dígitos" inputmode="numeric" maxlength="6" required />
          <button class="btn small primary" type="submit">Conectar</button>
          <button class="btn small ghost" type="button" data-sync="cancel">Cancelar</button>
        </form>`;
    } else {
      box.innerHTML = `
        <div class="sync-head">${icon('cloud')}<div><b>Servidor del HomeLab</b><small>Sincroniza tus datos con tu servidor para usarlos en otros equipos y el móvil</small></div></div>
        ${st.lastError ? `<p class="small danger-text">${esc(st.lastError)}</p>` : ''}
        <form class="sync-form" data-sync-check autocomplete="off">
          <input name="url" placeholder="https://192.168.1.50:8443" required value="${esc(st.serverUrl || '')}" />
          <button class="btn small" type="submit">Comprobar</button>
        </form>`;
    }
    const clean = (err) => esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    const f1 = box.querySelector('[data-sync-check]');
    if (f1) f1.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { pending = await window.alex.sync.check(f1.url.value); renderSync(box); }
      catch (err) { UI.toast(clean(err), { kind: 'info' }); }
    });
    const f2 = box.querySelector('[data-sync-login]');
    if (f2) f2.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.alex.sync.login({ ...pending, username: f2.username.value.trim(), password: f2.password.value, code: f2.code.value.trim() });
        pending = null;
        UI.toast('Conectado. Tus datos se sincronizan con el servidor.');
        window.Panel.avatar.setExpression('proud', 2000);
      } catch (err) { UI.toast(clean(err), { kind: 'info' }); }
      syncStatus = await window.alex.sync.status();
      renderSync(box);
    });
    box.querySelectorAll('[data-sync]').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.sync;
      if (a === 'cancel') { pending = null; renderSync(box); return; }
      if (a === 'now') window.alex.sync.now();
      if (a === 'logout') { await window.alex.sync.logout(); }
    }));
  }

  window.alex.sync.onStatus((st) => { syncStatus = st; renderSync(document.getElementById('sync-box')); });
  window.alex.sync.status().then((st) => { syncStatus = st; });

  window.Views.ajustes = {
    title: () => 'Ajustes',
    sub: () => 'Alex a tu manera',
    render(root) {
      const s = state.settings;
      const themes = AlexThemes.list(s.customThemes);
      root.innerHTML = `
        <div class="scroll settings">
          <section class="box">
            <div class="box-head"><h3>${icon('palette')}Tema</h3></div>
            <div class="themes">
              ${themes.map((t) => {
                const v = AlexThemes.vars(t);
                return `
                <button class="theme ${s.theme === t.id ? 'active' : ''}" data-theme="${t.id}" style="--t-bg:${v['--bg']};--t-surface:${v['--surface-2']};--t-accent:${v['--accent']}">
                  <span class="theme-preview"><span class="tp-side"></span><span class="tp-main"><span class="tp-bar"></span><span class="tp-dot"></span></span></span>
                  <span class="theme-name">${esc(t.name)}</span>
                  ${t.custom ? `<span class="theme-del" data-del-theme="${t.id}" title="Eliminar tema">${icon('x')}</span>` : ''}
                </button>`;
              }).join('')}
            </div>
            <form class="new-theme" data-new-theme>
              <span class="muted small">Crear tema:</span>
              <input type="color" name="accent" value="#c6f432" title="Color de acento" />
              <select name="base"><option value="dark">Oscuro</option><option value="light">Claro</option></select>
              <input name="name" placeholder="Nombre" maxlength="24" />
              <button class="btn small" type="submit">${icon('plus')}Guardar tema</button>
            </form>
          </section>

          <section class="box">
            <div class="box-head"><h3>${icon('smile')}Mascota</h3></div>
            ${toggle('alwaysOnTop', 'Siempre encima', 'Alex se queda por encima de las demás ventanas')}
            ${toggle('openOnHover', 'Abrir al pasar el cursor', 'Si no, haz clic sobre Alex')}
            <label class="setting">
              <span class="setting-text"><span>Espera antes de abrir</span><small>${s.hoverDelay} ms</small></span>
              <input type="range" min="150" max="1500" step="50" value="${s.hoverDelay}" data-setting-num="hoverDelay" />
            </label>
            ${toggle('closeOnBlur', 'Cerrar al hacer clic fuera', 'También puedes fijar el panel con la chincheta')}
            ${toggle('showMascot', 'Mostrar mascota')}
            <label class="setting">
              <span class="setting-text"><span>Tamaño</span></span>
              <select data-setting-num="mascotScale">
                ${[[0.75, 'Pequeña'], [1, 'Normal'], [1.3, 'Grande']].map(([v, l]) => `<option value="${v}" ${+s.mascotScale === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </label>
            <div class="expr-gallery">
              ${Object.entries(EXPR_LABELS).map(([k, l]) => `<button class="expr" data-expr="${k}"><span class="expr-face" data-face="${k}"></span><span>${l}</span></button>`).join('')}
            </div>
          </section>

          <section class="box">
            <div class="box-head"><h3>${icon('settings')}General</h3></div>
            <label class="setting">
              <span class="setting-text"><span>Tu nombre</span><small>Para saludarte en Inicio</small></span>
              <input class="input" data-setting-text="userName" value="${esc(s.userName)}" maxlength="40" placeholder="Opcional" />
            </label>
            ${toggle('launchAtLogin', 'Iniciar con Windows')}
            <label class="setting">
              <span class="setting-text"><span>Aviso de eventos nuevos</span><small>Cuánto antes te avisa Alex</small></span>
              <select data-setting-num="eventReminderMinutes">
                ${[[0, 'Al empezar'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [30, '30 min'], [60, '1 hora']].map(([v, l]) => `<option value="${v}" ${+s.eventReminderMinutes === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </label>
            ${toggle('alarmSound', 'Sonido de alarma', 'Suena al llegar la hora de una tarea o cita')}
            <label class="setting">
              <span class="setting-text"><span>Volumen de la alarma</span></span>
              <input type="range" min="0.1" max="1" step="0.1" value="${s.alarmVolume}" data-setting-num="alarmVolume" />
            </label>
            <div class="row-btns"><button class="btn small" data-action="test-alert">${icon('bell')}Probar aviso</button></div>
            ${toggle('voiceInput', 'Entrada por voz (experimental)', 'Usa el reconocedor de Windows; la calidad en español es limitada')}
          </section>

          <section class="box">
            <div class="box-head"><h3>${icon('calendar')}Calendarios externos</h3><button class="link" data-cal-refresh>Actualizar</button></div>
            <p class="muted small">Añade calendarios de Google, Outlook, festivos… con su enlace iCal (.ics). Se ven en el Calendario y en Inicio, pero Alex nunca los modifica.</p>
            <ul class="cals">${(s.externalCalendars || []).map((c) => {
              const st = state.calendarStatus[c.id] || {};
              const info = st.loading ? 'Descargando…' : st.error ? `Error: ${st.error}` : st.fetchedAt ? `${st.count} eventos · actualizado ${AlexShared.dateutil.shortWhen(AlexShared.dateutil.toLocalString(new Date(st.fetchedAt)))}` : 'Pendiente';
              return `<li class="cal" data-cal="${c.id}">
                <span class="cal-dot" style="background:${esc(c.color)}"></span>
                <span class="cal-info"><span>${esc(c.name)}</span><small class="${st.error ? 'err' : ''}" title="${esc(c.url)}">${esc(info)}</small></span>
                <label class="toggle" title="Mostrar u ocultar"><input type="checkbox" data-cal-toggle ${c.enabled ? 'checked' : ''}/><span class="switch"></span></label>
                <button class="row-btn visible" data-cal-del title="Quitar">${icon('trash')}</button>
              </li>`;
            }).join('')}</ul>
            <form class="new-cal" data-new-cal autocomplete="off">
              <input name="name" placeholder="Nombre (p. ej. Festivos)" maxlength="60" />
              <input name="url" placeholder="https://… o webcal://… (.ics)" required />
              <input type="color" name="color" value="#7cc4ff" title="Color" />
              <button class="btn small" type="submit">${icon('plus')}Añadir</button>
            </form>
          </section>

          <section class="box">
            <div class="box-head"><h3>${icon('data')}Tus datos</h3></div>
            <p class="muted small">Se guardan en este equipo: <code>${esc(state.file)}</code></p>
            <div class="row-btns">
              <button class="btn small" data-action="open-folder">Abrir carpeta</button>
              <button class="btn small" data-action="export">Exportar copia</button>
            </div>
            <div id="sync-box" class="sync-box"></div>
          </section>
          <p class="muted small center" id="version"></p>
        </div>`;

      renderSync(root.querySelector('#sync-box'));
      root.querySelectorAll('.expr-face').forEach((n) => {
        const f = AlexFace.create(n, { tilt: false });
        f.setBaseExpression(n.dataset.face);
      });
      window.alex.version().then((v) => { const n = root.querySelector('#version'); if (n) n.textContent = `Alex ${v}`; });

      root.querySelectorAll('[data-setting]').forEach((i) => i.addEventListener('change', () => window.alex.setSettings({ [i.dataset.setting]: i.checked })));
      root.querySelectorAll('[data-setting-num]').forEach((i) => i.addEventListener('change', () => window.alex.setSettings({ [i.dataset.settingNum]: +i.value })));
      root.querySelectorAll('[data-setting-text]').forEach((i) => i.addEventListener('change', () => window.alex.setSettings({ [i.dataset.settingText]: i.value.trim() })));
      root.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', (e) => {
        const del = e.target.closest('[data-del-theme]');
        if (del) {
          const id = del.dataset.delTheme;
          window.alex.setSettings({ customThemes: s.customThemes.filter((t) => t.id !== id), ...(s.theme === id ? { theme: 'lima' } : {}) });
          return;
        }
        window.alex.setSettings({ theme: b.dataset.theme });
      }));
      root.querySelector('[data-new-theme]').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target;
        const t = { id: `custom-${Date.now().toString(36)}`, name: f.name.value.trim() || 'Mi tema', accent: f.accent.value, base: f.base.value };
        window.alex.setSettings({ customThemes: [...(s.customThemes || []), t], theme: t.id });
        UI.toast(`Tema «${esc(t.name)}» guardado`);
      });
      root.querySelector('[data-new-cal]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        try {
          await window.alex.calendars.add({ name: f.name.value, url: f.url.value, color: f.color.value });
          UI.toast('Calendario añadido. Descargando eventos…');
        } catch (err) {
          UI.toast(esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')), { kind: 'info' });
        }
      });
      root.querySelector('[data-cal-refresh]').addEventListener('click', () => window.alex.calendars.refresh());
      root.querySelectorAll('[data-cal]').forEach((li) => {
        const id = li.dataset.cal;
        li.querySelector('[data-cal-toggle]').addEventListener('change', (e) => window.alex.calendars.update(id, { enabled: e.target.checked }));
        li.querySelector('[data-cal-del]').addEventListener('click', () => window.alex.calendars.remove(id));
      });
      root.querySelectorAll('[data-expr]').forEach((b) => b.addEventListener('click', () => window.Panel.avatar.setExpression(b.dataset.expr, 2500)));
      root.querySelector('[data-action=test-alert]').addEventListener('click', () => window.alex.alerts.test());
      root.querySelector('[data-action=open-folder]').addEventListener('click', () => window.alex.openDataFolder());
      root.querySelector('[data-action=export]').addEventListener('click', async () => {
        const p = await window.alex.exportData();
        if (p) UI.toast('Copia exportada');
      });
    },
  };
})();
