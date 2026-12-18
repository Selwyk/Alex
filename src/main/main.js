/*
 * Proceso principal de Alex.
 *
 * Dos ventanas:
 *   - mascota: pequeña, transparente, sin marco; se arrastra y sigue el cursor con los ojos.
 *   - panel:   la aplicación; aparece "creciendo" desde la posición de la mascota.
 * Y además un post-it por cada nota que se saque al escritorio (ver stickies.js).
 */
const path = require('path');
const fs = require('fs');
const {
  app, BrowserWindow, screen, session, ipcMain, Tray, Menu, nativeImage, Notification, shell, dialog, globalShortcut, clipboard,
} = require('electron');
const { Store } = require('./store');
const { Calendars, normalizeUrl } = require('./calendars');
const { Alerts } = require('./alerts');
const { Sync } = require('./sync');
const { Inbox } = require('./inbox');
const { Stickies } = require('./stickies');
const { MiniPanel } = require('./minipanel');
const dataMode = require('./datamode');
const { AiManager } = require('./ai/manager');
const { PROVIDERS: cloudProviders } = require('./ai/cloud');
const speech = require('./speech');
const { parse } = require('../shared/parser');
const notesUtil = require('../shared/notes');
const du = require('../shared/dateutil');
const rec = require('../shared/recurrence');

const MASCOT_SIZE = 120;
const PANEL_W = 1040;
const PANEL_H = 680;
const ROOT = path.join(__dirname, '..');

// carpeta de datos alternativa (pruebas / capturas)
if (process.env.ALEX_USER_DATA) app.setPath('userData', process.env.ALEX_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openPanel());
}

app.setAppUserModelId('com.selwyk.alex');
app.commandLine.appendSwitch('lang', 'es-ES');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // la alarma suena sin interacción previa // selectores de fecha y textos del sistema en español

let store;
let calendars;
let alerts;
let sync;
let inbox;
let ai;
let stickies;
let miniPanel;
let mascot = null;
let panel = null;
let tray = null;
let panelOpen = false;
let panelPinned = false;
let panelDrag = null; // { startX, startY, x, y, width, height } mientras se arrastra el panel
let quitting = false;
let drag = null;
let hoverSince = 0;
let hoverArmed = true; // tras cerrar el panel, hay que sacar el cursor de Alex antes de que vuelva a abrirse
let lastCursor = { x: -1, y: -1 };
let lastMove = Date.now();
let idleState = 'awake';

// ------------------------------------------------------------------ utilidades
function iconPath(name = 'icon.png') {
  const p = path.join(ROOT, '..', 'build', name);
  return fs.existsSync(p) ? p : null;
}

let calWin = null;

function send(win, channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

/*
 * Mover la mascota siempre con setBounds y su tamaño fijo. En Windows, con la escala de pantalla
 * al 125 % o 150 %, setPosition redondea mal y la ventana crece un poco en cada movimiento,
 * así que al arrastrarla se iba haciendo grande.
 */
function moveMascot(x, y) {
  if (!mascot) return;
  const size = mascotSize();
  mascot.setBounds({ x: Math.round(x), y: Math.round(y), width: size, height: size });
}

function mascotSize() {
  return Math.round(MASCOT_SIZE * (store.settings.mascotScale || 1));
}

// ------------------------------------------------------------------ mascota
function defaultMascotPosition() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: Math.round(wa.x + wa.width / 2 - mascotSize() / 2), y: wa.y + 8 };
}

function validPosition(pos) {
  if (!pos) return null;
  const size = mascotSize();
  const d = screen.getDisplayMatching({ x: pos.x, y: pos.y, width: size, height: size });
  const wa = d.workArea;
  return { x: clamp(pos.x, wa.x - size / 3, wa.x + wa.width - (2 * size) / 3), y: clamp(pos.y, wa.y, wa.y + wa.height - size / 2) };
}

function createMascot() {
  const pos = validPosition(store.settings.mascotPosition) || defaultMascotPosition();
  const size = mascotSize();
  mascot = new BrowserWindow({
    x: Math.round(pos.x), y: Math.round(pos.y), width: size, height: size,
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: false, focusable: false, show: false,
    alwaysOnTop: !!store.settings.alwaysOnTop, title: 'Alex',
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(ROOT, 'preload', 'mascot.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (store.settings.alwaysOnTop) mascot.setAlwaysOnTop(true, 'floating');
  mascot.loadFile(path.join(ROOT, 'renderer', 'mascot', 'mascot.html'));
  mascot.once('ready-to-show', () => {
    if (store.settings.showMascot) mascot.showInactive();
    sendTheme(mascot);
  });
  // red de seguridad: si Windows le cambia el tamaño (escala, otro monitor…), vuelve al suyo
  mascot.on('resize', () => {
    const b = mascot.getBounds();
    const size = mascotSize();
    if (b.width !== size || b.height !== size) mascot.setBounds({ x: b.x, y: b.y, width: size, height: size });
  });
  mascot.on('closed', () => { mascot = null; });
}

function mascotCenter() {
  if (!mascot) return defaultMascotPosition();
  const b = mascot.getBounds();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

function mascotExpression(name, ms) {
  send(mascot, 'mascot:expression', { name, ms });
  send(panel, 'mascot:expression', { name, ms });
}

/* Un único temporizador lee el cursor: mueve los ojos, detecta "pasar por encima" y el arrastre. */
function startCursorLoop() {
  setInterval(() => {
    const p = screen.getCursorScreenPoint();
    const moved = p.x !== lastCursor.x || p.y !== lastCursor.y;
    if (moved) { lastMove = Date.now(); lastCursor = p; }

    if (drag && mascot) {
      const nx = Math.round(p.x - drag.offsetX);
      const ny = Math.round(p.y - drag.offsetY);
      const dist = Math.hypot(p.x - drag.startX, p.y - drag.startY);
      if (dist > 3) drag.moved = true;
      const now = Date.now();
      const v = Math.hypot(p.x - drag.lastX, p.y - drag.lastY) / Math.max(1, now - drag.lastT);
      drag.maxSpeed = Math.max(drag.maxSpeed, v);
      drag.lastX = p.x; drag.lastY = p.y; drag.lastT = now;
      if (drag.moved) moveMascot(nx, ny);
    }

    if (mascot && mascot.isVisible()) {
      const c = mascotCenter();
      if (moved) send(mascot, 'cursor', { dx: p.x - c.x, dy: p.y - c.y });

      // pasar el cursor por encima abre el panel
      const b = mascot.getBounds();
      const pad = b.width * 0.18;
      const inside = p.x >= b.x + pad && p.x <= b.x + b.width - pad && p.y >= b.y + pad && p.y <= b.y + b.height - pad / 2;
      if (!inside) hoverArmed = true;
      if (inside && !drag && hoverArmed) {
        if (!hoverSince) { hoverSince = Date.now(); send(mascot, 'mascot:hover', true); }
        else if (store.settings.openOnHover && Date.now() - hoverSince > store.settings.hoverDelay && !panelOpen) {
          hoverSince = 0;
          openPanel();
        }
      } else if (hoverSince) {
        hoverSince = 0;
        send(mascot, 'mascot:hover', false);
      }
    }

    if (panelDrag && panel && moved) {
      panel.setBounds({ x: Math.round(panelDrag.x + p.x - panelDrag.startX), y: Math.round(panelDrag.y + p.y - panelDrag.startY), width: panelDrag.width, height: panelDrag.height });
    }

    if (panelOpen && panel && moved) {
      const b = panel.getBounds();
      send(panel, 'cursor', { x: p.x - b.x, y: p.y - b.y });
    }

    // si nadie mueve el ratón en 3 minutos, Alex se duerme
    const idle = Date.now() - lastMove > 180000;
    if (idle && idleState === 'awake') { idleState = 'asleep'; send(mascot, 'mascot:sleep', true); }
    if (!idle && idleState === 'asleep') { idleState = 'awake'; send(mascot, 'mascot:sleep', false); }
  }, 30);
}

// ------------------------------------------------------------------ panel
function createPanel() {
  panel = new BrowserWindow({
    width: PANEL_W, height: PANEL_H, show: false, frame: false, transparent: true, resizable: false,
    maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, title: 'Alex',
    backgroundColor: '#00000000', icon: iconPath() || undefined,
    webPreferences: { preload: path.join(ROOT, 'preload', 'panel.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  panel.loadFile(path.join(ROOT, 'renderer', 'panel', 'panel.html'));
  panel.on('blur', () => {
    if (panelOpen && store.settings.closeOnBlur && !panelPinned) closePanel();
  });
  panel.on('close', (e) => {
    if (!quitting) { e.preventDefault(); closePanel(); }
  });
  panel.on('closed', () => { panel = null; });
}

/*
 * Coloca el panel en la misma pantalla que la mascota, de forma que la mascota quede
 * en la misma posición relativa dentro del panel (si está arriba a la derecha de la pantalla,
 * el panel crece desde su esquina superior derecha).
 */
function panelBoundsFor(center) {
  const d = screen.getDisplayNearestPoint({ x: Math.round(center.x), y: Math.round(center.y) });
  const wa = d.workArea;
  const w = Math.min(PANEL_W, wa.width - 16);
  const h = Math.min(PANEL_H, wa.height - 16);
  const rx = clamp((center.x - wa.x) / wa.width, 0, 1);
  const ry = clamp((center.y - wa.y) / wa.height, 0, 1);
  const x = Math.round(clamp(center.x - w * rx, wa.x + 8, wa.x + wa.width - w - 8));
  const y = Math.round(clamp(center.y - h * ry, wa.y + 8, wa.y + wa.height - h - 8));
  return { x, y, width: w, height: h };
}

function openPanel(view, focus) {
  if (!panel) createPanel();
  if (panelOpen) { panel.focus(); return; }
  panelOpen = true;
  const c = mascotCenter();
  const b = panelBoundsFor(c);
  panel.setBounds(b);
  panel.setAlwaysOnTop(!!store.settings.alwaysOnTop, 'floating');
  send(panel, 'panel:open', { originX: c.x - b.x, originY: c.y - b.y, width: b.width, height: b.height, view: typeof view === 'string' ? view : undefined, focus: typeof focus === 'string' ? focus : undefined });
  // un instante para que el panel pinte su estado inicial (encogido) antes de mostrarse
  setTimeout(() => {
    if (!panelOpen || !panel) return;
    panel.show();
    panel.focus();
    if (mascot) mascot.hide();
  }, 40);
}

function closePanel() {
  if (!panelOpen || !panel) return;
  panelOpen = false;
  panelPinned = false;
  send(panel, 'panel:close');
  // el panel anima el cierre y luego llama a panel:hidden; por si acaso, un respaldo
  clearTimeout(closePanel.fallback);
  closePanel.fallback = setTimeout(finishClose, 600);
}

function finishClose() {
  clearTimeout(closePanel.fallback);
  hoverArmed = false;
  if (panel && !panelOpen) panel.hide();
  if (mascot && store.settings.showMascot && !panelOpen) {
    mascot.showInactive();
    mascotExpression('wink', 1400);
  }
}

/* «Abrir en Alex» desde un post-it: abre el panel en Notas con esa nota en el editor. */
function openNoteInAlex(id) {
  if (panelOpen && panel) {
    send(panel, 'panel:show-note', id);
    panel.show();
    panel.focus();
    return;
  }
  openPanel('notas', `note:${id}`);
}

/* Ventana grande con solo el calendario (panel de calendarios a la izquierda, como Outlook). */
function openCalendarWindow() {
  if (panelOpen && !panelPinned) closePanel();
  if (calWin && !calWin.isDestroyed()) {
    if (calWin.isMinimized()) calWin.restore();
    calWin.show();
    calWin.focus();
    return;
  }
  const wa = screen.getDisplayNearestPoint(mascotCenter()).workArea;
  const width = Math.min(1280, wa.width - 40);
  const height = Math.min(820, wa.height - 40);
  calWin = new BrowserWindow({
    width, height, x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2),
    minWidth: 820, minHeight: 560, show: false, title: 'Alex · Calendario', autoHideMenuBar: true,
    backgroundColor: '#121411', icon: iconPath() || undefined,
    webPreferences: { preload: path.join(ROOT, 'preload', 'panel.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  calWin.setMenuBarVisibility(false);
  calWin.loadFile(path.join(ROOT, 'renderer', 'calendar', 'calendar.html'));
  calWin.once('ready-to-show', () => calWin && calWin.show());
  calWin.on('closed', () => { calWin = null; });
}

// ------------------------------------------------------------------ bandeja del sistema
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Abrir Alex', click: () => openPanel() },
    { label: 'Abrir el calendario', click: () => openCalendarWindow() },
    { type: 'separator' },
    { label: 'Siempre encima', type: 'checkbox', checked: !!store.settings.alwaysOnTop, click: (i) => applySettings({ alwaysOnTop: i.checked }) },
    { label: 'Mostrar mascota', type: 'checkbox', checked: !!store.settings.showMascot, click: (i) => applySettings({ showMascot: i.checked }) },
    { label: 'Mostrar notas en el escritorio', type: 'checkbox', checked: store.settings.showStickies !== false, click: (i) => applySettings({ showStickies: i.checked }) },
    { label: 'Mostrar el mini panel de hoy', type: 'checkbox', checked: !!store.settings.showMiniPanel, click: (i) => applySettings({ showMiniPanel: i.checked }) },
    { label: 'Nueva nota en el escritorio', click: () => stickies.createNote(null) },
    { label: 'Abrir al pasar el cursor', type: 'checkbox', checked: !!store.settings.openOnHover, click: (i) => applySettings({ openOnHover: i.checked }) },
    { label: 'Volver a colocar la mascota arriba', click: () => { const p = defaultMascotPosition(); moveMascot(p.x, p.y); applySettings({ mascotPosition: p, showMascot: true }); } },
    { type: 'separator' },
    { label: 'Salir de Alex', click: () => { quitting = true; app.quit(); } },
  ]);
}

function createTray() {
  const p = iconPath('tray.png') || iconPath();
  const img = p ? nativeImage.createFromPath(p).resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('Alex');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => (panelOpen ? closePanel() : openPanel()));
}

// ------------------------------------------------------------------ ajustes
function applySettings(patch) {
  const s = store.setSettings(patch);
  if ('alwaysOnTop' in patch) {
    if (mascot) mascot.setAlwaysOnTop(!!s.alwaysOnTop, 'floating');
    if (panel) panel.setAlwaysOnTop(!!s.alwaysOnTop, 'floating');
  }
  if ('showMascot' in patch && mascot) {
    if (s.showMascot && !panelOpen) mascot.showInactive();
    if (!s.showMascot) mascot.hide();
  }
  if ('mascotScale' in patch && mascot) {
    const size = mascotSize();
    const b = mascot.getBounds();
    mascot.setBounds({ x: b.x, y: b.y, width: size, height: size });
  }
  if ('launchAtLogin' in patch && app.isPackaged) {
    applyLaunchAtLogin(!!s.launchAtLogin);
  }
  if ('showStickies' in patch && stickies) stickies.reconcile();
  if ('showMiniPanel' in patch && miniPanel) miniPanel.reconcile();
  if ('miniPanelExpanded' in patch && miniPanel) miniPanel.resize();
  if ('theme' in patch || 'customThemes' in patch) sendTheme(mascot);
  if (patch.ai && ai) {
    if ('llmModel' in patch.ai) ai.modelChanged('llm');
    if ('sttModel' in patch.ai) ai.modelChanged('stt');
  }
  if (tray) tray.setContextMenu(buildTrayMenu());
  send(panel, 'settings:changed', s);
  send(calWin, 'settings:changed', s);
  if (miniPanel) miniPanel.push('settings:changed', s);
  return s;
}

// En la versión portable, process.execPath apunta a una carpeta temporal que
// desaparece al cerrar; hay que registrar el .exe portable real.
function applyLaunchAtLogin(enabled) {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  if (portable) {
    app.setLoginItemSettings({ openAtLogin: enabled, path: portable, args: [] });
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled });
  }
}

function sendTheme(win) {
  send(win, 'theme', { theme: store.settings.theme, customThemes: store.settings.customThemes });
}

// ------------------------------------------------------------------ recordatorios y avisos
/* Canal de escritorio: notificación de Windows + alarma sonora y cara de aviso en la mascota. */
function desktopChannel() {
  const shown = new Map();
  return {
    id: 'desktop',
    name: 'Escritorio',
    enabled: () => true,
    send(alert) {
      if (Notification.isSupported()) {
        const n = new Notification({ title: alert.title, body: alert.body, icon: iconPath() || undefined, silent: true, timeoutType: 'never' });
        n.on('click', () => openPanel());
        n.show();
        shown.set(alert.key, n);
      }
      if (store.settings.alarmSound) send(mascot, 'mascot:alarm', { volume: store.settings.alarmVolume });
    },
    clear(key) {
      const n = shown.get(key);
      if (n) { n.close(); shown.delete(key); }
    },
  };
}

function checkReminders() {
  const now = new Date();
  let dirty = false;
  alerts.tick(now);
  for (const t of store.data.tasks) {
    if (t.deletedAt || t.done || !t.remind || !t.due || !du.hasTime(t.due)) continue;
    if (t.notifiedFor === t.due) continue;
    const when = du.parseLocal(t.due);
    if (when <= now && now - when < 6 * 3600000) {
      alerts.fire({ key: `task:${t.id}:${t.due}`, kind: 'task', itemId: t.id, title: 'Alex te recuerda', body: t.title, when: t.due });
      t.notifiedFor = t.due;
      dirty = true;
    } else if (now - when >= 6 * 3600000) {
      t.notifiedFor = t.due; // muy antigua: no avisar al arrancar
      dirty = true;
    }
  }
  const horizon = new Date(now.getTime() + 2 * 86400000);
  for (const e of store.data.events) {
    if (e.deletedAt || e.allDay || !e.start || e.reminderMinutes == null || e.reminderMinutes < 0) continue;
    const lead = e.reminderMinutes * 60000;
    const occ = rec.occurrences(e.start, e.recurrence, new Date(now.getTime() - 3600000), horizon);
    for (const o of occ) {
      const key = du.toLocalString(o);
      e.notified = Array.isArray(e.notified) ? e.notified : [];
      if (e.notified.includes(key)) continue;
      if (o.getTime() - lead <= now.getTime() && o.getTime() + 15 * 60000 > now.getTime()) {
        const mins = Math.round((o - now) / 60000);
        alerts.fire({
          key: `event:${e.id}:${key}`, kind: 'event', itemId: e.id, title: e.title, when: key,
          body: mins > 0 ? `Empieza en ${mins} min (${du.formatTime(o)})${e.location ? ` · ${e.location}` : ''}` : `Empieza ahora (${du.formatTime(o)})`,
        });
        e.notified = [...e.notified.slice(-20), key];
        dirty = true;
      }
    }
  }
  if (dirty) store.save();
}

function onAlertsChanged(list) {
  send(mascot, 'mascot:alerts', list.length);
  send(panel, 'alerts:changed', list);
  if (list.length && mascot && !panelOpen && store.settings.showMascot) mascot.showInactive();
}

// ------------------------------------------------------------------ IPC
function snapshot() {
  return { ...store.snapshot(), external: calendars ? calendars.events() : [], calendarStatus: calendars ? calendars.status() : {} };
}

/** Tras cambiar el mini panel por su cuenta (extender, cerrar con Alt+F4): avisa al panel y a la bandeja. */
function applyMiniSettings() {
  if (tray) tray.setContextMenu(buildTrayMenu());
  send(panel, 'settings:changed', store.settings);
  send(calWin, 'settings:changed', store.settings);
  if (miniPanel) miniPanel.push('settings:changed', store.settings); // sin esto la ventana cambia de tamaño pero su contenido no
}

function pushData() {
  send(panel, 'data:changed', snapshot());
  send(calWin, 'data:changed', snapshot());
  if (miniPanel) miniPanel.push('data:changed', snapshot());
}

function registerIpc() {
  ipcMain.handle('data:get', () => snapshot());

  // avisos activos
  ipcMain.handle('alerts:get', () => alerts.list());
  ipcMain.handle('alerts:resolve', (_e, key, action) => {
    const a = alerts.resolve(key, action);
    if (a && action === 'done' && a.kind === 'task') {
      const t = store.data.tasks.find((x) => x.id === a.itemId && !x.deletedAt);
      const r = t && !t.done ? store.toggleTask(t.id) : null;
      mascotExpression(r && r.blocked ? 'curious' : 'happy', 1600);
    }
    return a;
  });
  ipcMain.handle('alerts:test', () => alerts.fire({ key: `test:${Date.now()}`, kind: 'test', title: 'Prueba de aviso', body: 'Así te avisará Alex' }));

  // calendarios externos (solo lectura)
  ipcMain.handle('calendars:add', (_e, { name, url, color }) => {
    normalizeUrl(url); // lanza un error legible si la dirección no vale
    const cal = { id: require('crypto').randomUUID(), name: String(name || '').trim().slice(0, 60) || 'Calendario', url: String(url).trim(), color: color || '#7cc4ff', enabled: true };
    applySettings({ externalCalendars: [...(store.settings.externalCalendars || []), cal] });
    calendars.refresh(cal.id);
    return cal;
  });
  ipcMain.handle('calendars:update', (_e, id, patch) => {
    const list = (store.settings.externalCalendars || []).map((c) => (c.id === id ? { ...c, ...patch, id } : c));
    applySettings({ externalCalendars: list });
    if (patch.url || patch.enabled) calendars.refresh(id);
    else pushData();
  });
  ipcMain.handle('calendars:remove', (_e, id) => {
    applySettings({ externalCalendars: (store.settings.externalCalendars || []).filter((c) => c.id !== id) });
    calendars.refreshAll();
  });
  // servidor del HomeLab
  ipcMain.handle('sync:status', () => sync.status());
  ipcMain.handle('sync:check', (_e, url) => sync.check(url));
  ipcMain.handle('sync:login', (_e, data) => sync.login(data));
  ipcMain.handle('sync:setup-start', (_e, data) => sync.setupStart(data));
  ipcMain.handle('sync:setup-finish', (_e, data) => sync.setupFinish(data));
  ipcMain.handle('sync:logout', async () => {
    await sync.logout();
    store.setSettings({ inbox: { serverTokenEnc: '' } }); // el token era de ese servidor
    inbox.emit();
  });
  ipcMain.handle('sync:now', () => sync.run());
  ipcMain.handle('sync:set-mode', async (_e, mode) => {
    const st = await sync.setMode(mode);
    await inbox.apply(); // el buzón local solo funciona en «solo este dispositivo»
    send(panel, 'settings:changed', store.settings);
    return st;
  });

  // buzón para otras apps
  ipcMain.handle('inbox:status', () => inbox.status());
  ipcMain.handle('inbox:set-local', (_e, patch) => inbox.setLocal(patch));
  ipcMain.handle('inbox:regenerate-local', () => inbox.regenerateLocal());
  ipcMain.handle('inbox:server-create', () => inbox.createServerToken());
  ipcMain.handle('inbox:server-revoke', () => inbox.revokeServerToken());
  ipcMain.handle('app:copy', (_e, text) => { clipboard.writeText(String(text || '')); return true; });

  ipcMain.handle('calendars:refresh', (_e, id) => (id ? calendars.refresh(id) : calendars.refreshAll()));

  ipcMain.handle('task:create', (_e, data) => store.create('task', data));
  ipcMain.handle('task:update', (_e, id, patch) => store.update('task', id, patch));
  ipcMain.handle('task:toggle', (_e, id) => {
    const t = store.toggleTask(id);
    if (t && t.blocked) mascotExpression('curious', 1600);
    else if (t) mascotExpression(t.done || t.completions ? 'happy' : 'normal', 1600);
    return t;
  });
  ipcMain.handle('task:skip', (_e, id) => store.skipTask(id));
  ipcMain.handle('task:delete', (_e, id) => store.remove('task', id));
  ipcMain.handle('event:create', (_e, data) => store.create('event', data));
  ipcMain.handle('event:update', (_e, id, patch) => store.update('event', id, patch));
  ipcMain.handle('event:delete', (_e, id) => store.remove('event', id));
  ipcMain.handle('ownCal:create', (_e, data) => store.create('calendar', data));
  ipcMain.handle('ownCal:update', (_e, id, patch) => store.update('calendar', id, patch));
  ipcMain.handle('ownCal:delete', (_e, id) => {
    store.remove('calendar', id);
    const hid = store.settings.hiddenCalendars || [];
    if (hid.includes(id)) store.setSettings({ hiddenCalendars: hid.filter((x) => x !== id) });
    return true;
  });
  ipcMain.handle('item:restore', (_e, kind, id) => store.restore(kind, id));

  // notas y post-its
  ipcMain.handle('note:create', (_e, data, opts = {}) => {
    const n = store.create('note', data);
    if (opts.sticky) stickies.show(n.id);
    return n;
  });
  ipcMain.handle('note:update', (_e, id, patch) => store.update('note', id, patch));
  ipcMain.handle('note:delete', (_e, id) => store.remove('note', id));
  ipcMain.handle('note:sticky', (_e, id, on) => (on ? stickies.show(id) : stickies.hide(id)));
  ipcMain.handle('note:on-top', (_e, id, on) => stickies.setOnTop(id, !!on));

  // desde el propio post-it (la nota se averigua por la ventana que llama)
  const fromSticky = (fn) => (e, ...args) => {
    const id = stickies.idFor(e.sender);
    return id ? fn(id, ...args) : null;
  };
  ipcMain.handle('sticky:get', fromSticky((id) => stickies.payload(id)));
  ipcMain.handle('sticky:update', fromSticky((id, patch) => store.update('note', id, patch)));
  ipcMain.handle('sticky:on-top', fromSticky((id, on) => stickies.setOnTop(id, !!on)));
  ipcMain.handle('sticky:hide', fromSticky((id) => stickies.hide(id)));
  ipcMain.handle('sticky:new', fromSticky((id) => stickies.createNote(id) && true));
  ipcMain.handle('sticky:menu', fromSticky((id) => stickies.menu(id)));
  ipcMain.handle('sticky:open-in-alex', fromSticky((id) => openNoteInAlex(id)));

  ipcMain.handle('command:preview', (_e, text) => {
    const nc = notesUtil.parseCommand(text);
    if (nc) return { kind: 'note', title: nc.text, summary: `${nc.sticky ? 'Post-it' : 'Nota'} «${nc.text.split('\n')[0].slice(0, 80)}»`, confidence: 1 };
    return parse(text);
  });
  ipcMain.handle('command:run', async (_e, text) => {
    // «nota: …» o «post-it: …»
    const nc = notesUtil.parseCommand(text);
    if (nc) {
      const item = store.create('note', { text: nc.text });
      if (nc.sticky) stickies.show(item.id, { focus: false });
      mascotExpression('happy', 2200);
      return { parsed: { kind: 'note', title: nc.text, summary: `${nc.sticky ? 'Post-it en el escritorio' : 'Nota guardada'}: «${nc.text.slice(0, 80)}»`, source: 'rules' }, item };
    }
    let r = parse(text);
    // reglas primero; si no está seguro, la IA (local, o de pago si se eligió en Ajustes)
    const aiCfg = store.settings.ai || {};
    if (aiCfg.llmEnabled && ai.canUnderstand() && (aiCfg.llmMode === 'always' || r.confidence < 0.6)) {
      mascotExpression('thinking', 30000);
      try {
        const smart = await ai.understand(text);
        if (smart) r = smart;
      } catch (err) {
        console.error('IA:', err.message);
      }
    }
    if (/^(Tarea|Evento)$/.test(r.title) && !r.start) { mascotExpression('curious', 1500); return { parsed: r, item: null }; }
    let item;
    if (r.kind === 'event') {
      item = store.create('event', { title: r.title, start: r.start || du.toDateKey(new Date()), end: r.end, allDay: r.allDay || !r.start, recurrence: r.recurrence });
    } else {
      item = store.create('task', { title: r.title, due: r.start, remind: r.remind, recurrence: r.recurrence });
    }
    mascotExpression('happy', 2200);
    return { parsed: r, item };
  });

  // inteligencia local
  ipcMain.handle('ai:status', () => ai.status());
  ipcMain.handle('ai:install', (_e, kind) => ai.install(kind));
  ipcMain.handle('ai:cancel', (_e, kind) => ai.cancel(kind));
  ipcMain.handle('ai:remove', (_e, kind) => ai.remove(kind));
  ipcMain.handle('ai:set-key', (_e, provider, key) => ai.setKey(provider, key));
  ipcMain.handle('ai:remove-key', (_e, provider) => ai.removeKey(provider));
  ipcMain.handle('ai:key-page', (_e, provider) => {
    const p = cloudProviders[provider];
    if (p) shell.openExternal(p.keyUrl);
  });
  ipcMain.handle('ai:open-folder', () => { fs.mkdirSync(ai.dir, { recursive: true }); shell.openPath(ai.dir); });
  ipcMain.handle('voice:transcribe', async (_e, wav) => {
    try {
      const text = await ai.transcribe(Buffer.from(wav), store.settings.voiceEngine);
      return text ? { text } : { error: 'no-speech' };
    } catch (err) {
      return { error: 'failed', detail: err.message };
    }
  });

  ipcMain.handle('mini:expand', (_e, on) => { miniPanel.setExpanded(!!on); applyMiniSettings(); return true; });
  ipcMain.handle('mini:height', (_e, h) => { miniPanel.setContentHeight(+h); return true; });
  ipcMain.handle('mini:open-alex', () => { openPanel(); return true; });
  ipcMain.handle('calendar-window:open', () => { openCalendarWindow(); return true; });
  ipcMain.handle('settings:get', () => store.settings);
  ipcMain.handle('settings:set', (_e, patch) => applySettings(patch));

  ipcMain.handle('speech:listen', () => speech.listen((status) => send(panel, 'speech:status', status)));
  ipcMain.handle('speech:stop', () => speech.stop());

  ipcMain.handle('app:open-data-folder', () => shell.showItemInFolder(store.file));
  ipcMain.handle('app:export', async () => {
    const res = await dialog.showSaveDialog(panel, {
      title: 'Exportar datos de Alex', defaultPath: `alex-copia-${du.toDateKey(new Date())}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, store.exportJSON(), 'utf8');
    return res.filePath;
  });
  ipcMain.handle('app:quit', () => { quitting = true; app.quit(); });
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.on('panel:hidden', () => finishClose());
  ipcMain.on('panel:close', () => closePanel());
  ipcMain.on('panel:pin', (_e, pinned) => { panelPinned = !!pinned; });
  // arrastrar el panel por la cabecera (a mano, como la mascota: -webkit-app-region falla con ventanas transparentes animadas)
  ipcMain.on('panel:drag-start', () => {
    if (!panel) return;
    const p = screen.getCursorScreenPoint();
    const b = panel.getBounds();
    panelDrag = { startX: p.x, startY: p.y, x: b.x, y: b.y, width: b.width, height: b.height };
  });
  ipcMain.on('panel:drag-end', () => { panelDrag = null; });
  ipcMain.on('panel:open', () => openPanel());

  ipcMain.on('mascot:drag-start', (_e, { offsetX, offsetY }) => {
    const p = screen.getCursorScreenPoint();
    drag = { offsetX, offsetY, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, lastT: Date.now(), moved: false, maxSpeed: 0 };
    hoverSince = 0;
  });
  ipcMain.on('mascot:drag-end', () => {
    if (!drag || !mascot) { drag = null; return; }
    const d = drag;
    drag = null;
    if (!d.moved) { openPanel(); return; }
    const b = mascot.getBounds();
    const pos = validPosition({ x: b.x, y: b.y });
    moveMascot(pos.x, pos.y);
    store.setSettings({ mascotPosition: pos });
    // si lo has zarandeado, se marea
    mascotExpression(d.maxSpeed > 3 ? 'dizzy' : 'happy', d.maxSpeed > 3 ? 2600 : 1200);
  });
  ipcMain.on('mascot:context-menu', () => {
    const menu = Menu.buildFromTemplate([
      { label: 'Abrir Alex', click: () => openPanel() },
      { label: 'Siempre encima', type: 'checkbox', checked: !!store.settings.alwaysOnTop, click: (i) => applySettings({ alwaysOnTop: i.checked }) },
      { label: 'Abrir al pasar el cursor', type: 'checkbox', checked: !!store.settings.openOnHover, click: (i) => applySettings({ openOnHover: i.checked }) },
      { label: 'Ocultar mascota', click: () => applySettings({ showMascot: false }) },
      { type: 'separator' },
      { label: 'Salir de Alex', click: () => { quitting = true; app.quit(); } },
    ]);
    menu.popup({ window: mascot });
  });
}

// ------------------------------------------------------------------ arranque
app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  store.on('change', pushData);
  if (app.isPackaged && store.settings.launchAtLogin) applyLaunchAtLogin(true);
  // primer arranque: modo de datos elegido en el instalador
  const installFile = dataMode.defaultInstallFile(process.execPath);
  const firstMode = dataMode.initialMode(store.settings, installFile);
  if (firstMode) store.setSettings({ dataMode: firstMode });
  const firstInstall = firstMode ? dataMode.readInstallFile(installFile) : { ai: false, voice: false };
  alerts = new Alerts(store);
  alerts.registerChannel(desktopChannel());
  alerts.on('change', onAlertsChanged);
  calendars = new Calendars(store, app.getPath('userData'), pushData);
  calendars.start();
  ai = new AiManager(store, app.getPath('userData'));
  ai.on('status', (st) => send(panel, 'ai:status', st));
  // micrófono para la voz (solo para las páginas de la propia app)
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(permission === 'media' && wc.getURL().startsWith('file://')));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => permission !== 'media' || (!!wc && wc.getURL().startsWith('file://')));
  sync = new Sync(store, (st) => {
    send(panel, 'sync:status', st);
    if (inbox) inbox.emit();
  });
  sync.start();
  inbox = new Inbox(store, sync, {
    onStatus: (st) => send(panel, 'inbox:status', st),
    onReceived: (saved) => {
      mascotExpression('happy', 1600);
      if (Notification.isSupported() && saved.length) {
        const first = saved[0].title;
        new Notification({ title: 'Alex', body: saved.length === 1 ? `Recibido de otra app: ${first}` : `Recibidos ${saved.length} elementos de otra app (${first}…)`, silent: true }).show();
      }
    },
  });
  inbox.apply();
  stickies = new Stickies(store, { root: ROOT, iconPath: iconPath() || undefined, onOpenInAlex: openNoteInAlex });
  store.on('change', () => stickies.reconcile());
  store.on('sticky', () => pushData());
  miniPanel = new MiniPanel(store, { root: ROOT, iconPath: iconPath() || undefined, onSettingsChanged: applyMiniSettings });

  registerIpc();
  createMascot();
  createPanel();
  createTray();
  startCursorLoop();
  miniPanel.reconcile();
  stickies.reconcile(); // vuelven los post-its que estaban en el escritorio

  checkReminders();
  setInterval(checkReminders, 20000);

  globalShortcut.register('CommandOrControl+Alt+A', () => (panelOpen ? closePanel() : openPanel()));

  screen.on('display-removed', () => {
    if (!mascot) return;
    const pos = validPosition(store.settings.mascotPosition) || defaultMascotPosition();
    moveMascot(pos.x, pos.y);
  });

  if (process.argv.includes('--open')) setTimeout(openPanel, 800);
  // si al instalar se eligió sincronizar, la primera vez se abre Alex en Ajustes para conectar el servidor
  // primer arranque tras instalar: descarga la IA y la voz si se marcaron, y abre Ajustes para ver el progreso
  // (o para conectar el servidor, si se eligió sincronizar)
  else if (firstMode) {
    if (firstInstall.ai) { store.setSettings({ ai: { llmEnabled: true } }); ai.install('llm'); }
    if (firstInstall.voice) { store.setSettings({ voiceInput: true, voiceEngine: 'whisper' }); ai.install('stt'); }
    const needsServer = firstMode === 'sync' && !sync.status().connected;
    if (needsServer || firstInstall.ai || firstInstall.voice) setTimeout(() => openPanel('ajustes', needsServer ? 'sync-box' : 'ai-box'), 1500);
  }
});

app.on('before-quit', () => {
  quitting = true;
  speech.stop();
  if (ai) ai.stopAll();
  if (inbox) inbox.stop();
  if (stickies) stickies.closeAll();
  if (miniPanel) miniPanel.close();
  if (store) store.save(true);
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { /* Alex sigue en la bandeja */ });
