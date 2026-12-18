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
  let pending = null; // { serverUrl, fingerprint, ready } tras comprobar el servidor
  let setup = null; // { setupId, secret, qr, username } mientras se crea el primer usuario
  let syncStatus = {};

  function renderSync(box) {
    if (!box) return;
    const st = syncStatus;
    const du = AlexShared.dateutil;
    const local = (st.mode || state.settings.dataMode) === 'local';
    if (local) {
      box.innerHTML = `
        <div class="sync-head">${icon('lock')}<div><b>Solo en este dispositivo</b>
          <small>Tus datos no salen de este equipo: Alex no se conecta a ningún servidor</small></div></div>
        <p class="small muted">Si más adelante montas tu servidor (por ejemplo en el HomeLab), pasa a sincronizar: al conectar se suben
          todos tus datos tal como están y sigues trabajando con ellos en el móvil y otros equipos.</p>
        <div class="row-btns"><button class="btn small" data-sync="mode-sync">${icon('cloud')}Sincronizar con mi servidor</button></div>`;
    } else if (st.connected) {
      box.innerHTML = `
        <div class="sync-head">${icon('cloud')}<div><b>Conectado a tu servidor</b>
          <small>${esc(st.username)} · ${esc(st.serverUrl)}</small></div></div>
        <p class="small ${st.lastError ? 'danger-text' : 'muted'}">${st.running ? 'Sincronizando…' : st.lastError ? esc(st.lastError) : st.lastSyncAt ? `Última sincronización: ${esc(du.shortWhen(du.toLocalString(new Date(st.lastSyncAt))))}` : 'Pendiente'}</p>
        <div class="row-btns"><button class="btn small" data-sync="now">Sincronizar ahora</button><button class="btn small ghost" data-sync="logout">Desconectar</button></div>`;
    } else if (pending && pending.ready === false) {
      // servidor sin usuarios: se crea el primero desde aquí
      const fp = `<p class="small muted">Comprueba que esta huella coincide con la que muestra el servidor al arrancar (en los logs del contenedor):</p>
        <p class="fingerprint">${esc(pending.fingerprint || 'sin HTTPS')}</p>`;
      if (!setup) {
        box.innerHTML = `
          <div class="sync-head">${icon('cloud')}<div><b>Servidor nuevo: crea tu usuario</b><small>${esc(pending.serverUrl)}</small></div></div>
          ${fp}
          <p class="small muted">Este servidor todavía no tiene ningún usuario. Elige el tuyo (contraseña de al menos 10 caracteres);
            después verás una clave para tu app de autenticación. Una vez creado, el servidor no permite crear más usuarios desde fuera.</p>
          <form class="sync-form" data-sync-setup autocomplete="off">
            <input name="username" placeholder="Usuario" required minlength="3" maxlength="40" />
            <input name="password" type="password" placeholder="Contraseña (mín. 10 caracteres)" required minlength="10" />
            <input name="password2" type="password" placeholder="Repite la contraseña" required minlength="10" />
            <button class="btn small primary" type="submit">Continuar</button>
            <button class="btn small ghost" type="button" data-sync="cancel">Cancelar</button>
          </form>`;
      } else {
        box.innerHTML = `
          <div class="sync-head">${icon('lock')}<div><b>Añade Alex a tu autenticador</b><small>${esc(setup.username)} · ${esc(pending.serverUrl)}</small></div></div>
          <p class="small muted">Escanea el QR con Google Authenticator, Aegis, 2FAS… o elige «introducir clave manualmente». Guarda bien la clave:
            es el segundo factor de tu cuenta. Después escribe el código de 6 dígitos que te muestre para confirmar.</p>
          <div class="totp-setup"><img class="totp-qr" alt="Código QR para el autenticador" src="${esc(setup.qr)}" />
            <div><small class="muted">Clave (tipo: basada en el tiempo, 6 dígitos)</small>
              <p class="fingerprint">${esc(setup.secret.match(/.{1,4}/g).join(' '))}</p></div></div>
          <form class="sync-form" data-sync-setup-finish autocomplete="off">
            <input name="code" placeholder="Código de 6 dígitos" inputmode="numeric" maxlength="6" required />
            <button class="btn small primary" type="submit">Crear usuario y conectar</button>
            <button class="btn small ghost" type="button" data-sync="cancel">Cancelar</button>
          </form>`;
      }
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
        </form>
        <p class="small muted">Al conectar se suben todos los datos de este equipo. ¿Prefieres no usar servidor?
          <button class="link-btn" type="button" data-sync="mode-local">Usar solo este dispositivo</button></p>`;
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
    const f3 = box.querySelector('[data-sync-setup]');
    if (f3) f3.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (f3.password.value !== f3.password2.value) { UI.toast('Las contraseñas no coinciden', { kind: 'info' }); return; }
      try {
        const username = f3.username.value.trim();
        setup = { ...(await window.alex.sync.setupStart({ ...pending, username, password: f3.password.value })), username };
        renderSync(box);
      } catch (err) { UI.toast(clean(err), { kind: 'info' }); }
    });
    const f4 = box.querySelector('[data-sync-setup-finish]');
    if (f4) f4.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.alex.sync.setupFinish({ ...pending, setupId: setup.setupId, code: f4.code.value.trim() });
        pending = null;
        setup = null;
        UI.toast('Usuario creado y conectado. Tus datos se sincronizan con el servidor.');
        window.Panel.avatar.setExpression('proud', 2000);
      } catch (err) { UI.toast(clean(err), { kind: 'info' }); return; }
      syncStatus = await window.alex.sync.status();
      renderSync(box);
    });
    box.querySelectorAll('[data-sync]').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.sync;
      if (a === 'cancel') { pending = null; setup = null; renderSync(box); return; }
      if (a === 'now') window.alex.sync.now();
      if (a === 'logout') { await window.alex.sync.logout(); }
      if (a === 'mode-sync' || a === 'mode-local') {
        pending = null;
        setup = null;
        syncStatus = await window.alex.sync.setMode(a === 'mode-sync' ? 'sync' : 'local');
        renderSync(box);
        UI.toast(a === 'mode-sync' ? 'Escribe la dirección de tu servidor para conectar.' : 'Listo: tus datos se quedan solo en este equipo.');
      }
    }));
  }

  // ---- buzón para otras apps
  let inboxSt = null;
  let showToken = false;

  const cleanErr = (err) => esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));

  /** Fila con un valor para copiar. Si lleva el token, se oculta hasta pulsar «Ver». */
  function urlRow(label, value, token) {
    const masked = token ? `${token.slice(0, 9)}${'•'.repeat(12)}` : '';
    const shown = token && !showToken ? value.replace(token, masked) : value;
    return `<div class="inbox-row"><span>${label}</span><code>${esc(shown)}</code>
      ${token ? `<button class="row-btn visible" data-inbox="toggle-token" title="${showToken ? 'Ocultar token' : 'Ver token'}">${icon(showToken ? 'x' : 'eye')}</button>` : ''}
      <button class="row-btn visible" data-copy="${esc(value)}" title="Copiar">${icon('copy')}</button></div>`;
  }

  function examples(url, icsUrl, token, insecure) {
    const k = insecure ? '-k ' : '';
    const json = '{\\"title\\":\\"Llamar al dentista\\",\\"due\\":\\"2026-12-10T09:00\\"}';
    const ev = '{\\"title\\":\\"Cena\\",\\"start\\":\\"2026-12-12T21:00\\",\\"end\\":\\"2026-12-12T23:00\\"}';
    return `
      <details class="inbox-help"><summary>Cómo usarlo (ejemplos)</summary>
        <p class="small muted">Envía una petición <b>POST</b> a la dirección. El token va en la cabecera
          <code>Authorization: Bearer …</code> o al final de la dirección con <code>?token=…</code> (para apps que solo piden una URL).</p>
        <p class="small"><b>Una tarea</b> (JSON):</p>
        <pre>curl ${k}-X POST "${esc(url)}" -H "Authorization: Bearer ${esc(token)}" -H "Content-Type: application/json" -d "${esc(json)}"</pre>
        <p class="small"><b>Un evento</b> (si lleva <code>start</code> es un evento):</p>
        <pre>curl ${k}-X POST "${esc(url)}?token=${esc(token)}" -H "Content-Type: application/json" -d "${esc(ev)}"</pre>
        <p class="small"><b>Un fichero iCal</b> (.ics, con eventos y/o tareas):</p>
        <pre>curl ${k}-X POST "${esc(icsUrl)}?token=${esc(token)}" -H "Content-Type: text/calendar" --data-binary @evento.ics</pre>
        <p class="small muted">Campos de una tarea: <code>title</code>, <code>due</code>, <code>notes</code>, <code>remind</code>.
          De un evento: <code>title</code>, <code>start</code>, <code>end</code>, <code>allDay</code>, <code>location</code>, <code>notes</code>.
          Fechas como <code>2026-12-10</code> o <code>2026-12-10T09:00</code>. Puedes enviar varios en una lista <code>[ … ]</code>.
          Si añades <code>uid</code>, volver a enviarlo actualiza el mismo elemento en vez de duplicarlo.
          ${insecure ? 'El servidor usa un certificado propio: en curl hace falta <code>-k</code> y algunas apps del móvil pueden pedir que lo aceptes.' : ''}</p>
      </details>`;
  }

  function renderInbox(box) {
    if (!box || !inboxSt) return;
    const st = inboxSt;
    const last = st.lastReceivedAt ? ` · Último recibido: ${esc(AlexShared.dateutil.shortWhen(AlexShared.dateutil.toLocalString(new Date(st.lastReceivedAt))))}` : '';
    if (st.mode === 'sync') {
      const sv = st.server || {};
      if (!sv.connected) {
        box.innerHTML = `<p class="small muted">Conecta con tu servidor en <b>Tus datos</b> para que otras apps puedan enviarle tareas y eventos
          aunque este PC esté apagado.</p>`;
      } else if (!sv.token) {
        box.innerHTML = `
          <p class="small muted">Tu servidor puede recibir tareas y eventos de otras apps (atajos del móvil, Home Assistant, n8n, scripts…)
            en JSON o en iCal. Llegan a Alex en todos tus dispositivos al sincronizar.</p>
          <div class="row-btns"><button class="btn small primary" data-inbox="server-create">${icon('plus')}Crear dirección y token</button></div>`;
      } else {
        box.innerHTML = `
          <p class="small muted">Activo en tu servidor${last}. El token solo sirve para añadir: no permite leer tus datos.</p>
          <div class="inbox-rows">
            ${urlRow('Dirección (JSON)', sv.url)}
            ${urlRow('Dirección iCal', `${sv.icsUrl}?token=${sv.token}`, sv.token)}
            ${urlRow('Token', sv.token, sv.token)}
          </div>
          <div class="row-btns"><button class="btn small" data-inbox="server-create">Cambiar token</button><button class="btn small ghost" data-inbox="server-revoke">Desactivar</button></div>
          ${examples(sv.url, sv.icsUrl, showToken ? sv.token : 'TU_TOKEN', /^https:/.test(sv.url))}`;
      }
    } else {
      const lc = st.local || {};
      box.innerHTML = `
        <label class="setting"><span class="setting-text"><span>Permitir que otras apps envíen a este PC</span>
          <small>Desactivado por defecto. Solo funciona mientras Alex esté abierto</small></span>
          <input type="checkbox" data-inbox-enabled ${lc.enabled ? 'checked' : ''} /><span class="switch"></span></label>
        ${lc.enabled ? `
          <div class="inbox-opts">
            <span class="small muted">Desde</span>
            <select data-inbox-scope>
              <option value="pc" ${lc.scope === 'pc' ? 'selected' : ''}>Solo este PC</option>
              <option value="lan" ${lc.scope === 'lan' ? 'selected' : ''}>Mi red de casa</option>
            </select>
            <span class="small muted">Puerto</span>
            <input data-inbox-port inputmode="numeric" value="${esc(String(lc.port))}" maxlength="5" />
          </div>
          <p class="small ${lc.error ? 'danger-text' : 'muted'}">${lc.error ? esc(lc.error) : lc.running ? `Escuchando${last}` : 'Parado'}</p>
          ${lc.scope === 'lan' ? '<p class="small muted">Va sin cifrar (HTTP), así que úsalo solo en tu red de casa: Alex rechaza cualquier petición de fuera. Windows puede preguntarte si permites el acceso a la red.</p>' : ''}
          ${lc.token ? `
            <div class="inbox-rows">
              ${urlRow('Dirección (JSON)', lc.url)}
              ${urlRow('Dirección iCal', `${lc.icsUrl}?token=${lc.token}`, lc.token)}
              ${urlRow('Token', lc.token, lc.token)}
            </div>
            <div class="row-btns"><button class="btn small" data-inbox="local-regenerate">Cambiar token</button></div>
            ${examples(lc.url, lc.icsUrl, showToken ? lc.token : 'TU_TOKEN', false)}` : ''}` : `
          <p class="small muted">Con tu servidor del HomeLab es más cómodo (siempre encendido y con HTTPS). Sin servidor, Alex puede abrir
            una dirección en este PC para que otras apps le envíen tareas y eventos en JSON o iCal, protegida con un token.</p>`}`;
    }

    box.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
      await window.alex.copy(b.dataset.copy);
      UI.toast('Copiado');
    }));
    const run = async (fn, ok) => {
      try { inboxSt = await fn(); if (ok) UI.toast(ok); } catch (err) { UI.toast(cleanErr(err), { kind: 'info' }); }
      renderInbox(box);
    };
    box.querySelectorAll('[data-inbox]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.inbox;
      if (a === 'toggle-token') { showToken = !showToken; renderInbox(box); return; }
      if (a === 'server-create') run(() => window.alex.inbox.createServerToken(), 'Token creado. Si había uno anterior, ya no funciona.');
      if (a === 'server-revoke') run(() => window.alex.inbox.revokeServerToken(), 'Buzón desactivado');
      if (a === 'local-regenerate') run(() => window.alex.inbox.regenerateLocal(), 'Token nuevo. El anterior ya no funciona.');
    }));
    const en = box.querySelector('[data-inbox-enabled]');
    if (en) en.addEventListener('change', () => run(() => window.alex.inbox.setLocal({ enabled: en.checked }), en.checked ? 'Buzón activado en este PC' : 'Buzón desactivado'));
    const scope = box.querySelector('[data-inbox-scope]');
    if (scope) scope.addEventListener('change', () => run(() => window.alex.inbox.setLocal({ scope: scope.value })));
    const port = box.querySelector('[data-inbox-port]');
    if (port) port.addEventListener('change', () => run(() => window.alex.inbox.setLocal({ port: port.value })));
  }

  window.alex.inbox.onStatus((st) => { inboxSt = st; renderInbox(document.getElementById('inbox-box')); });
  window.alex.inbox.status().then((st) => { inboxSt = st; renderInbox(document.getElementById('inbox-box')); });

  // ---- inteligencia local
  let aiSt = null;
  function aiRow(kind, st) {
    const s = state.settings;
    const cfg = s.ai || {};
    const k = st[kind];
    const title = kind === 'llm' ? 'Entender órdenes con IA' : 'Hablar con Alex (Whisper)';
    const desc = kind === 'llm'
      ? 'Cuando una frase es complicada, un modelo pequeño (llama.cpp) la interpreta.'
      : 'Reconocimiento de voz en español. Los modelos más grandes aciertan más, pero tardan algo más.';
    const sel = kind === 'llm' ? cfg.llmModel : cfg.sttModel;
    let state_;
    if (k.installing) {
      const p = k.progress || {};
      state_ = `<small>${esc(p.step || 'Preparando…')}${p.value ? ` · ${Math.round(p.value * 100)} %` : ''}</small><div class="bar"><span style="width:${Math.round((p.value || 0) * 100)}%"></span></div>`;
    } else if (k.error) state_ = `<small class="err">${esc(k.error)}</small>`;
    else if (k.installed) state_ = `<small>Instalado · ${esc(k.model || '')}${k.running ? ' · en marcha' : ''}</small>`;
    else state_ = `<small>${esc(desc)}</small>`;
    const enabled = kind === 'llm' ? cfg.llmEnabled && (cfg.llmProvider || 'local') === 'local' : s.voiceInput && (s.voiceEngine || 'whisper') === 'whisper';
    return `
      <div class="ai-row" data-ai="${kind}">
        <div class="ai-info"><span>${title} ${k.installed && enabled ? '<span class="pill-ok">Activo</span>' : ''}</span>${state_}</div>
        <select data-ai-model ${k.installing ? 'disabled' : ''}>
          ${st.catalog[kind].map((m) => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)} · ${esc(m.size)}</option>`).join('')}
        </select>
        ${k.installing ? '<button class="btn small ghost" data-ai-act="cancel">Cancelar</button>'
          : k.installed ? `<label class="toggle" title="Activar"><input type="checkbox" data-ai-toggle ${enabled ? 'checked' : ''}/><span class="switch"></span></label><button class="row-btn visible" data-ai-act="remove" title="Desinstalar">${icon('trash')}</button>`
          : '<button class="btn small primary" data-ai-act="install">Instalar</button>'}
      </div>`;
  }

  // ---- servicios de pago (opcionales)
  function cloudBox(st) {
    const s = state.settings;
    const cfg = s.ai || {};
    const c = st.cloud || { keys: {}, providers: {} };
    const keyRows = Object.entries(c.providers).map(([id, p]) => `
      <div class="ai-row" data-key="${id}">
        <div class="ai-info"><span>Clave de ${esc(p.name)} ${c.keys[id] ? '<span class="pill-ok">Guardada</span>' : ''}</span>
          <small>${c.keys[id] ? 'Cifrada en este equipo. Nunca se sincroniza ni se exporta.' : `<button class="link-btn" type="button" data-key-page>Conseguir una clave</button>`}</small></div>
        ${c.keys[id] ? `<button class="row-btn visible" data-key-del title="Quitar la clave">${icon('trash')}</button>`
          : `<form class="sync-form key-form" data-key-form autocomplete="off"><input name="key" type="password" placeholder="Pega aquí la clave API" required /><button class="btn small" type="submit">Guardar</button></form>`}
      </div>`).join('');
    const voice = s.voiceInput ? (s.voiceEngine || 'whisper') : 'whisper';
    const llm = cfg.llmProvider || 'local';
    const models = cfg.cloudModels || {};
    const opt = (v, label, sel, disabled) => `<option value="${v}" ${v === sel ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${esc(label)}</option>`;
    const modelSel = llm !== 'local' && c.providers[llm] && c.keys[llm] ? `
      <select data-cloud-model>${c.providers[llm].models.map((m) => opt(m.id, m.name, models[llm] || c.providers[llm].models[0].id)).join('')}</select>` : '';
    return `
      <div class="cloud-head"><b>${icon('cloud')}Servicios de pago (opcional)</b>
        <small>Aciertan más que lo local, pero lo que dices o escribes se envía a ese servicio. Funcionan con una clave API que se paga por uso
          (céntimos al mes con un uso normal). Las suscripciones como ChatGPT Plus o Claude Pro no sirven: no se pueden usar desde otras apps.</small></div>
      ${c.encryption === false ? '<p class="small danger-text">Este equipo no permite guardar claves cifradas.</p>' : ''}
      ${keyRows}
      <label class="setting"><span class="setting-text"><span>Voz</span><small>Quién convierte lo que dices en texto</small></span>
        <select data-cloud-voice>${opt('whisper', 'Whisper en este PC', voice)}${opt('openai', 'OpenAI (gpt-transcribe)', voice, !c.keys.openai)}${voice === 'windows' ? opt('windows', 'Reconocedor de Windows', voice) : ''}</select></label>
      <label class="setting"><span class="setting-text"><span>Entender órdenes</span><small>Quién interpreta las frases que las reglas no entienden</small></span>
        <select data-cloud-llm>${opt('local', 'Modelo local', llm)}${opt('openai', 'OpenAI', llm, !c.keys.openai)}${opt('anthropic', 'Anthropic (Claude)', llm, !c.keys.anthropic)}</select>
        ${modelSel}</label>`;
  }

  function bindCloud(box) {
    const clean = (err) => esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    box.querySelectorAll('[data-key]').forEach((row) => {
      const id = row.dataset.key;
      const page = row.querySelector('[data-key-page]');
      if (page) page.addEventListener('click', () => window.alex.ai.keyPage(id));
      const del = row.querySelector('[data-key-del]');
      if (del) del.addEventListener('click', async () => {
        await window.alex.ai.removeKey(id);
        const cfg = state.settings.ai || {};
        // sin clave, se vuelve a lo local
        if (cfg.llmProvider === id) window.alex.setSettings({ ai: { llmProvider: 'local' } });
        if (id === 'openai' && state.settings.voiceEngine === 'openai') window.alex.setSettings({ voiceEngine: 'whisper', voiceInput: !!(aiSt.stt && aiSt.stt.installed) });
        UI.toast('Clave quitada');
      });
      const form = row.querySelector('[data-key-form]');
      if (form) form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.alex.ai.setKey(id, form.key.value);
          UI.toast('Clave guardada. Elige abajo para qué usarla.');
        } catch (err) { UI.toast(clean(err), { kind: 'info' }); }
      });
    });
    const voice = box.querySelector('[data-cloud-voice]');
    voice.addEventListener('change', () => {
      const v = voice.value;
      window.alex.setSettings({ voiceEngine: v, voiceInput: v !== 'whisper' || !!(aiSt.stt && aiSt.stt.installed) });
    });
    const llm = box.querySelector('[data-cloud-llm]');
    llm.addEventListener('change', () => {
      const v = llm.value;
      window.alex.setSettings({ ai: v === 'local' ? { llmProvider: 'local', llmEnabled: !!aiSt.llm.installed } : { llmProvider: v, llmEnabled: true } });
    });
    const model = box.querySelector('[data-cloud-model]');
    if (model) model.addEventListener('change', () => {
      const cfg = state.settings.ai || {};
      window.alex.setSettings({ ai: { cloudModels: { ...(cfg.cloudModels || {}), [cfg.llmProvider]: model.value } } });
    });
  }

  function renderAi(box) {
    if (!box || !aiSt) return;
    const s = state.settings;
    const cfg = s.ai || {};
    const prov = cfg.llmProvider || 'local';
    const llmReady = prov === 'local' ? aiSt.llm.installed : !!(aiSt.cloud && aiSt.cloud.keys[prov]);
    box.innerHTML = aiRow('llm', aiSt) + aiRow('stt', aiSt) + `
      ${cfg.llmEnabled && llmReady ? `<label class="setting"><span class="setting-text"><span>Usar la IA</span><small>Solo cuando las reglas no estén seguras es más rápido</small></span>
        <select data-ai-mode><option value="auto" ${(s.ai || {}).llmMode !== 'always' ? 'selected' : ''}>Cuando haga falta</option><option value="always" ${(s.ai || {}).llmMode === 'always' ? 'selected' : ''}>Siempre</option></select></label>` : ''}
      <label class="setting"><span class="setting-text"><span>Reconocedor de Windows para la voz</span><small>Experimental, sin descargas, pero entiende peor el español</small></span>
        <input type="checkbox" data-voice-windows ${s.voiceInput && s.voiceEngine === 'windows' ? 'checked' : ''}/><span class="switch"></span></label>`;
    box.querySelectorAll('[data-ai]').forEach((row) => {
      const kind = row.dataset.ai;
      row.querySelector('[data-ai-model]').addEventListener('change', (e) => {
        window.alex.setSettings({ ai: kind === 'llm' ? { llmModel: e.target.value } : { sttModel: e.target.value } });
        if (aiSt[kind].installed) window.alex.ai.install(kind); // descarga el modelo nuevo si falta
      });
      const act = row.querySelector('[data-ai-act]');
      if (act) act.addEventListener('click', async () => {
        if (act.dataset.aiAct === 'install') {
          window.alex.ai.install(kind);
          if (kind === 'llm') window.alex.setSettings({ ai: { llmEnabled: true, llmProvider: 'local' } });
          else window.alex.setSettings({ voiceInput: true, voiceEngine: 'whisper' });
        } else if (act.dataset.aiAct === 'cancel') window.alex.ai.cancel(kind);
        else window.alex.ai.remove(kind);
      });
      const tg = row.querySelector('[data-ai-toggle]');
      if (tg) tg.addEventListener('change', () => {
        if (kind === 'llm') window.alex.setSettings({ ai: tg.checked ? { llmEnabled: true, llmProvider: 'local' } : { llmEnabled: false } });
        else window.alex.setSettings({ voiceInput: tg.checked, voiceEngine: 'whisper' });
      });
    });
    const mode = box.querySelector('[data-ai-mode]');
    if (mode) mode.addEventListener('change', () => window.alex.setSettings({ ai: { llmMode: mode.value } }));
    box.querySelector('[data-voice-windows]').addEventListener('change', (e) => {
      window.alex.setSettings(e.target.checked ? { voiceInput: true, voiceEngine: 'windows' } : { voiceEngine: 'whisper', voiceInput: !!(aiSt.stt && aiSt.stt.installed) });
    });
    const cloud = document.createElement('div');
    cloud.className = 'cloud-box';
    cloud.innerHTML = cloudBox(aiSt);
    box.appendChild(cloud);
    bindCloud(cloud);
  }

  window.alex.ai.onStatus((st) => { aiSt = st; renderAi(document.getElementById('ai-box')); });
  window.alex.ai.status().then((st) => { aiSt = st; });

  window.alex.sync.onStatus((st) => { syncStatus = st; renderSync(document.getElementById('sync-box')); });
  window.alex.sync.status().then((st) => { syncStatus = st; });

  const SECTIONS = [
    ['apariencia', 'Apariencia', 'palette'],
    ['general', 'General', 'settings'],
    ['inteligencia', 'Inteligencia', 'sparkle'],
    ['calendarios', 'Calendarios', 'calendar'],
    ['buzon', 'Otras apps', 'inbox'],
    ['datos', 'Datos', 'data'],
  ];

  window.Views.ajustes = {
    title: () => 'Ajustes',
    sub: () => 'Alex a tu manera',
    render(root) {
      const s = state.settings;
      const themes = AlexThemes.list(s.customThemes);
      const tab = SECTIONS.some(([id]) => id === state.settingsTab) ? state.settingsTab : SECTIONS[0][0];
      root.innerHTML = `
        <div class="settings-tabs tabs" role="tablist">
          ${SECTIONS.map(([id, label, ico]) => `<button class="tab ${tab === id ? 'active' : ''}" role="tab" data-stab="${id}">${icon(ico)}${label}</button>`).join('')}
        </div>
        <div class="scroll settings">
          <section class="box" data-tab="apariencia">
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

          <section class="box" data-tab="apariencia">
            <div class="box-head"><h3>${icon('smile')}Mascota</h3></div>
            ${toggle('alwaysOnTop', 'Siempre encima', 'Alex se queda por encima de las demás ventanas')}
            ${toggle('openOnHover', 'Abrir al pasar el cursor', 'Si no, haz clic sobre Alex')}
            <label class="setting">
              <span class="setting-text"><span>Espera antes de abrir</span><small>${s.hoverDelay} ms</small></span>
              <input type="range" min="150" max="1500" step="50" value="${s.hoverDelay}" data-setting-num="hoverDelay" />
            </label>
            ${toggle('closeOnBlur', 'Cerrar al hacer clic fuera', 'También puedes fijar el panel con la chincheta')}
            ${toggle('showMascot', 'Mostrar mascota')}
            ${toggle('showMiniPanel', 'Mini panel de hoy', 'Tareas y eventos de hoy en una ventanita siempre encima; el botón la abre y la cierra')}
            <label class="setting">
              <span class="setting-text"><span>Tema del mini panel</span><small>Puede ser distinto del de Alex</small></span>
              <select data-setting-text="miniPanelTheme">
                ${[['oscuro', 'Oscuro'], ['claro', 'Claro'], ['igual', 'El mismo que Alex']].map(([v, l]) => `<option value="${v}" ${(s.miniPanelTheme || 'oscuro') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </label>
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

          <section class="box" data-tab="general">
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
          </section>

          <section class="box" data-tab="inteligencia">
            <div class="box-head"><h3>${icon('sparkle')}Inteligencia</h3><button class="link" data-ai-folder>Carpeta</button></div>
            <p class="muted small">Por defecto todo funciona en este PC, sin enviar nada a internet. Solo se descarga una vez, cuando lo instalas.</p>
            <div id="ai-box"></div>
          </section>

          <section class="box" data-tab="calendarios">
            <div class="box-head"><h3>${icon('calendar')}Mis calendarios</h3></div>
            <p class="muted small">Crea todos los calendarios que quieras (trabajo, familia, cumpleaños…) y elige en cada evento a cuál pertenece. «Calendario de Alex» es el de siempre y no se puede borrar. Al borrar uno, sus eventos pasan a ese.</p>
            <ul class="cals">${(state.ownCalendars || []).map((c) => `<li class="cal" data-own-cal="${esc(c.id)}">
                <input type="color" data-own-color value="${esc(c.color)}" title="Color" />
                <span class="cal-info"><input data-own-name value="${esc(c.name)}" maxlength="60" aria-label="Nombre del calendario" /><small>${state.events.filter((e) => e.calendarId === c.id).length} eventos</small></span>
                <button class="row-btn visible" data-own-del title="Borrar">${icon('trash')}</button>
              </li>`).join('')}</ul>
            <form class="new-cal" data-new-own-cal autocomplete="off">
              <input name="name" placeholder="Nombre (p. ej. Trabajo)" maxlength="60" required />
              <input type="color" name="color" value="#ffb454" title="Color" />
              <button class="btn small" type="submit">${icon('plus')}Crear</button>
            </form>
          </section>

          <section class="box" data-tab="calendarios">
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

          ${(s.hiddenEvents || []).length ? `<section class="box" data-tab="calendarios">
            <div class="box-head"><h3>${icon('eye')}Eventos ocultos</h3></div>
            <p class="muted small">Eventos de calendarios externos que has ocultado. Siguen en el calendario original; aquí puedes volver a mostrarlos.</p>
            <ul class="cals">${(s.hiddenEvents || []).map((h, i) => `<li class="cal" data-hidden-ev="${i}">
              <span class="cal-dot" style="background:${esc(h.color || 'var(--muted)')}"></span>
              <span class="cal-info"><span>${esc(h.title)}</span><small>${esc(h.calendarName || '')} · ${h.date ? esc(AlexShared.dateutil.shortWhen(h.date)) : 'toda la serie'}</small></span>
              <button class="btn ghost small" data-unhide>Mostrar</button>
            </li>`).join('')}</ul>
          </section>` : ''}

          <section class="box" data-tab="buzon">
            <div class="box-head"><h3>${icon('inbox')}Recibir de otras apps</h3></div>
            <div id="inbox-box"></div>
          </section>

          <section class="box" data-tab="datos">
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
      renderInbox(root.querySelector('#inbox-box'));
      // pestañas: solo se ve el apartado elegido
      const showTab = (id) => {
        state.settingsTab = id;
        root.querySelectorAll('[data-stab]').forEach((b) => { const on = b.dataset.stab === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
        root.querySelectorAll('.settings > [data-tab]').forEach((sec) => { sec.hidden = sec.dataset.tab !== id; });
        const sc = root.querySelector('.scroll');
        if (sc) sc.scrollTop = 0;
      };
      root.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.stab)));
      showTab(tab);
      if (state.focus) {
        const f = root.querySelector(`#${state.focus}`);
        state.focus = null;
        const host = f && f.closest('[data-tab]');
        if (host) showTab(host.dataset.tab);
        if (f) setTimeout(() => f.scrollIntoView({ block: 'center', behavior: 'smooth' }), 450);
      }
      renderAi(root.querySelector('#ai-box'));
      root.querySelector('[data-ai-folder]').addEventListener('click', () => window.alex.ai.openFolder());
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
      root.querySelector('[data-new-own-cal]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        const name = f.name.value.trim();
        if (!name) return;
        await window.alex.ownCalendars.create({ name, color: f.color.value });
        UI.toast(`Calendario «${esc(name)}» creado`);
      });
      root.querySelectorAll('[data-own-cal]').forEach((li) => {
        const id = li.dataset.ownCal;
        li.querySelector('[data-own-name]').addEventListener('change', (e) => { if (e.target.value.trim()) window.alex.ownCalendars.update(id, { name: e.target.value }); });
        li.querySelector('[data-own-color]').addEventListener('change', (e) => window.alex.ownCalendars.update(id, { color: e.target.value }));
        li.querySelector('[data-own-del]').addEventListener('click', async () => {
          const c = state.ownCalendars.find((x) => x.id === id);
          await window.alex.ownCalendars.remove(id);
          UI.toast(`Calendario «${esc(c ? c.name : '')}» borrado`, { action: 'Deshacer', onAction: () => window.alex.restore('calendar', id), kind: 'info' });
        });
      });
      root.querySelector('[data-cal-refresh]').addEventListener('click', () => window.alex.calendars.refresh());
      root.querySelectorAll('[data-cal]').forEach((li) => {
        const id = li.dataset.cal;
        li.querySelector('[data-cal-toggle]').addEventListener('change', (e) => window.alex.calendars.update(id, { enabled: e.target.checked }));
        li.querySelector('[data-cal-del]').addEventListener('click', () => window.alex.calendars.remove(id));
      });
      root.querySelectorAll('[data-unhide]').forEach((b) => b.addEventListener('click', () => {
        const i = +b.closest('[data-hidden-ev]').dataset.hiddenEv;
        window.alex.setSettings({ hiddenEvents: (state.settings.hiddenEvents || []).filter((_, j) => j !== i) });
      }));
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
