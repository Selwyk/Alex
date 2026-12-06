/*
 * Post-its: cada nota se puede sacar al escritorio como una ventanita propia.
 *
 * - Ventana sin marco y NO transparente: así Windows la deja redimensionar por los bordes y
 *   la mueve él mismo al arrastrar la franja de arriba (-webkit-app-region: drag). Como no la
 *   movemos nosotros con setPosition, no hay problemas de redondeo con la escala al 125 % / 150 %.
 * - La posición y el tamaño se guardan al terminar de mover o redimensionar, y se usan al
 *   volver a abrirla (también al arrancar Alex).
 * - Dónde está cada post-it, si está abierto y si va siempre encima es de este equipo (store.stickies);
 *   el contenido y el color de la nota sí se sincronizan.
 */
const path = require('path');
const { BrowserWindow, screen, Menu, dialog } = require('electron');
const notesUtil = require('../shared/notes');

const DEFAULT_W = 240;
const DEFAULT_H = 230;
const MIN_W = 170;
const MIN_H = 130;
const MAX_W = 900;
const MAX_H = 900;

class Stickies {
  /**
   * @param {import('./store').Store} store
   * @param {{ root: string, onOpenInAlex: (id: string) => void, iconPath?: string }} opts
   */
  constructor(store, opts) {
    this.store = store;
    this.opts = opts;
    this.windows = new Map(); // noteId → BrowserWindow
    this.quitting = false;
  }

  note(id) {
    return this.store.data.notes.find((n) => n.id === id && !n.deletedAt) || null;
  }

  /** Nota a la que pertenece una ventana (para no fiarse de lo que diga la página). */
  idFor(webContents) {
    for (const [id, win] of this.windows) if (!win.isDestroyed() && win.webContents === webContents) return id;
    return null;
  }

  /** Abre o cierra las ventanas para que coincidan con lo guardado. Se llama al arrancar y cuando cambian los datos. */
  reconcile() {
    const visible = this.store.settings.showStickies !== false;
    for (const n of this.store.data.notes) {
      const want = visible && !n.deletedAt && this.store.sticky(n.id).open;
      if (want && !this.windows.has(n.id)) this.create(n.id);
    }
    for (const [id, win] of this.windows) {
      const n = this.note(id);
      if (!visible || !n || !this.store.sticky(id).open) { this.destroy(id); continue; }
      this.refresh(id, win);
    }
  }

  /** Manda la nota actualizada a su post-it y ajusta el color de fondo de la ventana. */
  refresh(id, win = this.windows.get(id)) {
    const n = this.note(id);
    if (!win || win.isDestroyed() || !n) return;
    win.setBackgroundColor(notesUtil.color(n.color).bg);
    win.setTitle(notesUtil.label(n));
    win.webContents.send('sticky:note', this.payload(id));
  }

  payload(id) {
    const n = this.note(id);
    const st = this.store.sticky(id);
    return n ? { note: n, onTop: st.onTop } : null;
  }

  /** Muestra el post-it de una nota (y lo recuerda para la próxima vez). */
  show(id, { focus = true } = {}) {
    if (!this.note(id)) return false;
    this.store.setSticky(id, { open: true });
    if (this.store.settings.showStickies === false) this.store.setSettings({ showStickies: true });
    let win = this.windows.get(id);
    if (!win) win = this.create(id);
    else if (focus) { win.show(); win.focus(); }
    if (focus) win.once('ready-to-show', () => win.focus());
    this.reconcile();
    return true;
  }

  hide(id) {
    this.store.setSticky(id, { open: false });
    this.destroy(id);
  }

  setOnTop(id, onTop) {
    this.store.setSticky(id, { onTop });
    const win = this.windows.get(id);
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(!!onTop, 'floating');
      win.webContents.send('sticky:note', this.payload(id));
    }
  }

  /** Coloca la ventana donde estaba; si no hay sitio guardado (o la pantalla ya no está), en cascada arriba a la derecha. */
  boundsFor(id) {
    const st = this.store.sticky(id);
    const width = clamp(Math.round(st.width || DEFAULT_W), MIN_W, MAX_W);
    const height = clamp(Math.round(st.height || DEFAULT_H), MIN_H, MAX_H);
    if (Number.isFinite(st.x) && Number.isFinite(st.y)) {
      const wa = screen.getDisplayMatching({ x: st.x, y: st.y, width, height }).workArea;
      // que al menos la franja de arriba quede a mano para poder arrastrarlo
      return {
        x: Math.round(clamp(st.x, wa.x - width + 60, wa.x + wa.width - 60)),
        y: Math.round(clamp(st.y, wa.y, wa.y + wa.height - 40)),
        width, height,
      };
    }
    // primer hueco libre de una escalera que baja desde arriba a la derecha
    const wa = screen.getPrimaryDisplay().workArea;
    const taken = [...this.windows.values()].filter((w) => !w.isDestroyed()).map((w) => w.getBounds());
    for (let k = 0; k < 24; k++) {
      const col = Math.floor(k / 8);
      const x = Math.round(wa.x + wa.width - width - 40 - col * (width + 24) - (k % 8) * 28);
      const y = Math.round(wa.y + 56 + (k % 8) * 28);
      if (!taken.some((t) => Math.abs(t.x - x) < 60 && Math.abs(t.y - y) < 60)) return { x, y, width, height };
    }
    return { x: Math.round(wa.x + wa.width / 2 - width / 2), y: Math.round(wa.y + wa.height / 2 - height / 2), width, height };
  }

  create(id) {
    const n = this.note(id);
    if (!n) return null;
    const st = this.store.sticky(id);
    const b = this.boundsFor(id);
    const win = new BrowserWindow({
      ...b,
      minWidth: MIN_W, minHeight: MIN_H, maxWidth: MAX_W, maxHeight: MAX_H,
      frame: false, resizable: true, maximizable: false, minimizable: false, fullscreenable: false,
      skipTaskbar: true, show: false, hasShadow: true, alwaysOnTop: !!st.onTop,
      title: notesUtil.label(n), backgroundColor: notesUtil.color(n.color).bg,
      icon: this.opts.iconPath || undefined,
      webPreferences: { preload: path.join(this.opts.root, 'preload', 'sticky.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    if (st.onTop) win.setAlwaysOnTop(true, 'floating');
    this.windows.set(id, win);
    win.loadFile(path.join(this.opts.root, 'renderer', 'sticky', 'sticky.html'));
    /*
     * El tamaño lo decide quien redimensiona a mano, nadie más. Con la escala de Windows al 125 % / 150 %
     * los redondeos hacen que la ventana gane unos píxeles al crearla o al moverla (lo mismo que le pasaba
     * a la mascota), y como el tamaño se guarda, el post-it iría creciendo en cada arranque.
     * Así que: solo se acepta un tamaño nuevo tras un 'will-resize' (redimensionado manual) y cualquier
     * otro cambio de tamaño se deshace.
     */
    let size = { width: b.width, height: b.height };
    let userResize = false;
    const guard = process.platform !== 'linux'; // en Linux no existe 'will-resize'
    const keepSize = () => {
      if (!guard || userResize || win.isDestroyed()) return;
      const nb = win.getBounds();
      // ±1 px es solo el redondeo de la escala: no hace falta tocarlo (y así no se entra en bucle)
      if (Math.abs(nb.width - size.width) > 1 || Math.abs(nb.height - size.height) > 1) win.setBounds({ x: nb.x, y: nb.y, ...size });
    };
    win.once('ready-to-show', () => { keepSize(); win.showInactive(); });

    // guardar posición y tamaño cuando se termina de mover o redimensionar
    let t = null;
    const remember = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (win.isDestroyed() || win.isMinimized()) return;
        const nb = win.getBounds();
        if (!guard) size = { width: nb.width, height: nb.height };
        this.store.setSticky(id, { x: nb.x, y: nb.y, ...size });
      }, 300);
    };
    win.on('will-resize', () => { userResize = true; });
    win.on('resize', () => { keepSize(); remember(); });
    win.on('resized', () => {
      if (userResize) {
        const nb = win.getBounds();
        size = { width: nb.width, height: nb.height };
        userResize = false;
      }
      keepSize();
      remember();
    });
    win.on('move', remember);
    win.on('moved', () => { keepSize(); remember(); });
    // clic derecho en la franja de arriba: nuestro menú en lugar del de Windows
    win.on('system-context-menu', (e) => { e.preventDefault(); this.menu(id); });
    win.on('close', (e) => {
      if (this.quitting || !this.windows.has(id)) return;
      // Alt+F4 sobre el post-it: se guarda y se cierra el post-it, la nota sigue en Alex
      e.preventDefault();
      this.hide(id);
    });
    win.on('closed', () => { if (this.windows.get(id) === win) this.windows.delete(id); });
    return win;
  }

  destroy(id) {
    const win = this.windows.get(id);
    this.windows.delete(id);
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** Nueva nota con su post-it, un poco desplazada de la que la crea. */
  createNote(fromId, data = {}) {
    const from = fromId ? this.windows.get(fromId) : null;
    const src = fromId ? this.note(fromId) : null;
    const n = this.store.create('note', { color: src ? src.color : notesUtil.DEFAULT_COLOR, ...data });
    if (from && !from.isDestroyed()) {
      const b = from.getBounds();
      this.store.setSticky(n.id, { x: b.x + 28, y: b.y + 28, width: b.width, height: b.height, onTop: this.store.sticky(fromId).onTop });
    }
    this.show(n.id);
    return n;
  }

  menu(id) {
    const win = this.windows.get(id);
    const n = this.note(id);
    if (!win || !n) return;
    const st = this.store.sticky(id);
    const menu = Menu.buildFromTemplate([
      { label: 'Nueva nota', click: () => this.createNote(id) },
      { label: 'Abrir en Alex', click: () => this.opts.onOpenInAlex(id) },
      { type: 'separator' },
      {
        label: 'Color',
        submenu: notesUtil.COLORS.map((c) => ({
          label: c.name, type: 'radio', checked: n.color === c.id,
          click: () => this.store.update('note', id, { color: c.id }),
        })),
      },
      { label: 'Siempre encima', type: 'checkbox', checked: !!st.onTop, click: (i) => this.setOnTop(id, i.checked) },
      { type: 'separator' },
      { label: 'Quitar del escritorio', click: () => this.hide(id) },
      { label: 'Eliminar nota…', click: () => this.confirmDelete(id) },
    ]);
    menu.popup({ window: win });
  }

  async confirmDelete(id) {
    const win = this.windows.get(id);
    const n = this.note(id);
    if (!n) return;
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Eliminar', 'Cancelar'], defaultId: 1, cancelId: 1, noLink: true,
      title: 'Eliminar nota', message: `¿Eliminar la nota «${notesUtil.label(n)}»?`,
      detail: 'Se quita también de Alex y de tus otros dispositivos.',
    });
    if (response === 0) this.store.remove('note', id);
  }

  closeAll() {
    this.quitting = true;
    for (const id of [...this.windows.keys()]) this.destroy(id);
  }
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

module.exports = { Stickies };
