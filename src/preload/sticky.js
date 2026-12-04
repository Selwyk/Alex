// Puente seguro entre un post-it y el proceso principal. Cada post-it solo puede tocar su propia nota.
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('sticky', {
  get: invoke('sticky:get'),
  onNote: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('sticky:note', fn);
    return () => ipcRenderer.removeListener('sticky:note', fn);
  },
  update: invoke('sticky:update'),
  setOnTop: invoke('sticky:on-top'),
  hide: invoke('sticky:hide'),
  newNote: invoke('sticky:new'),
  menu: invoke('sticky:menu'),
  openInAlex: invoke('sticky:open-in-alex'),
});
