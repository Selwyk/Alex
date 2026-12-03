// Puente seguro entre la ventana de la mascota y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('alex', {
  onCursor: on('cursor'),
  onHover: on('mascot:hover'),
  onSleep: on('mascot:sleep'),
  onExpression: on('mascot:expression'),
  onTheme: on('theme'),
  onAlarm: on('mascot:alarm'),
  onAlerts: on('mascot:alerts'),
  dragStart: (offsetX, offsetY) => ipcRenderer.send('mascot:drag-start', { offsetX, offsetY }),
  dragEnd: () => ipcRenderer.send('mascot:drag-end'),
  contextMenu: () => ipcRenderer.send('mascot:context-menu'),
  open: () => ipcRenderer.send('panel:open'),
});
