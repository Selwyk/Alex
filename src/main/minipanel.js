/*
 * Mini panel de hoy: una ventanita siempre encima con las tareas y los eventos del día.
 * Compacta (una píldora con los números) o extendida (la lista), con el botón de la derecha.
 *
 * Como los post-its: sin marco y NO transparente, y la mueve Windows al arrastrar la cabecera
 * (-webkit-app-region: drag), así no hay redondeos con la escala al 125 % / 150 %.
 * Posición y si está abierta o no son de este equipo (settings.miniPanelPosition / miniPanelExpanded).
 */
const path = require('path');
const { BrowserWindow, screen } = require('electron');
const mp = require('../shared/minipanel');

class MiniPanel {
  /** @param {import('./store').Store} store  @param {{ root: string, iconPath?: string, onOpenAlex: () => void }} opts */
  constructor(store, opts) {
    this.store = store;
    this.opts = opts;
    this.win = null;
    this.contentHeight = null;
    this.quitting = false;
    this.lastResize = 0;
  }

  get expanded() { return !!this.store.settings.miniPanelExpanded; }

  /** Abre o cierra la ventana para que coincida con el ajuste. */
  reconcile() {
    if (this.store.settings.showMiniPanel) { if (!this.win) this.create(); } else this.destroy();
  }

  boundsFor() {
    const size = mp.sizeFor(this.expanded, this.contentHeight);
    const pos = this.store.settings.miniPanelPosition;
    const ref = pos ? { x: pos.x, y: pos.y, width: size.width, height: size.height } : null;
    const wa = (ref ? screen.getDisplayMatching(ref) : screen.getPrimaryDisplay()).workArea;
    return mp.place(pos, size, wa);
  }

  create() {
    const b = this.boundsFor();
    const win = new BrowserWindow({
      ...b, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      frame: false, skipTaskbar: true, show: false, hasShadow: true, alwaysOnTop: true,
      title: 'Alex · Hoy', backgroundColor: '#0f0f10', icon: this.opts.iconPath || undefined,
      webPreferences: { preload: path.join(this.opts.root, 'preload', 'panel.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    win.setAlwaysOnTop(true, 'floating');
    this.win = win;
    win.loadFile(path.join(this.opts.root, 'renderer', 'mini', 'mini.html'));
    win.once('ready-to-show', () => win.showInactive());
    // guardar dónde se deja (se espera a que se pare de mover)
    let t = null;
    win.on('move', () => {
      clearTimeout(t);
      if (Date.now() - this.lastResize < 600) return; // el movimiento lo causó un cambio de tamaño, no la mano
      t = setTimeout(() => {
        if (win.isDestroyed()) return;
        const nb = win.getBounds();
        this.store.setSettings({ miniPanelPosition: { x: nb.x, y: nb.y } });
      }, 300);
    });
    win.on('close', (e) => {
      if (this.quitting) return;
      // Alt+F4: se quita del escritorio (se vuelve a mostrar desde la bandeja o Ajustes)
      e.preventDefault();
      this.store.setSettings({ showMiniPanel: false });
      this.destroy();
      this.opts.onSettingsChanged();
    });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    return win;
  }

  destroy() {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** Cambia entre compacta y extendida, creciendo hacia abajo (o hacia arriba si no cabe). */
  setExpanded(on) {
    this.store.setSettings({ miniPanelExpanded: !!on });
    this.resize();
  }

  /** El contenido dice qué alto necesita; solo cuenta estando extendida. */
  setContentHeight(h) {
    if (!Number.isFinite(h)) return;
    this.contentHeight = h;
    if (this.expanded) this.resize();
  }

  resize() {
    if (!this.win || this.win.isDestroyed()) return;
    const cur = this.win.getBounds();
    const size = mp.sizeFor(this.expanded, this.contentHeight);
    if (cur.width === size.width && cur.height === size.height) return;
    const wa = screen.getDisplayMatching(cur).workArea;
    const b = mp.place({ x: cur.x, y: cur.y }, size, wa);
    this.lastResize = Date.now(); // si sube por falta de sitio, no se guarda como si lo hubiera movido la mano
    this.win.setBounds(b);
  }

  push(channel, payload) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  close() {
    this.quitting = true;
    this.destroy();
  }
}

module.exports = { MiniPanel };
