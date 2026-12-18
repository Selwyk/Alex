// Puente seguro entre el panel y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};
const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('alex', {
  // datos
  getData: invoke('data:get'),
  onData: on('data:changed'),
  tasks: {
    create: invoke('task:create'),
    update: invoke('task:update'),
    toggle: invoke('task:toggle'),
    skip: invoke('task:skip'),
    remove: invoke('task:delete'),
  },
  events: {
    create: invoke('event:create'),
    update: invoke('event:update'),
    remove: invoke('event:delete'),
  },
  ownCalendars: {
    create: invoke('ownCal:create'),
    update: invoke('ownCal:update'),
    remove: invoke('ownCal:delete'),
  },
  notes: {
    create: invoke('note:create'),
    update: invoke('note:update'),
    remove: invoke('note:delete'),
    setSticky: invoke('note:sticky'),
    setOnTop: invoke('note:on-top'),
  },
  onShowNote: on('panel:show-note'),
  restore: invoke('item:restore'),
  calendars: {
    add: invoke('calendars:add'),
    update: invoke('calendars:update'),
    remove: invoke('calendars:remove'),
    refresh: invoke('calendars:refresh'),
  },
  alerts: {
    get: invoke('alerts:get'),
    resolve: invoke('alerts:resolve'),
    test: invoke('alerts:test'),
    onChange: on('alerts:changed'),
  },
  sync: {
    status: invoke('sync:status'),
    check: invoke('sync:check'),
    login: invoke('sync:login'),
    setupStart: invoke('sync:setup-start'),
    setupFinish: invoke('sync:setup-finish'),
    logout: invoke('sync:logout'),
    now: invoke('sync:now'),
    setMode: invoke('sync:set-mode'),
    onStatus: on('sync:status'),
  },
  inbox: {
    status: invoke('inbox:status'),
    setLocal: invoke('inbox:set-local'),
    regenerateLocal: invoke('inbox:regenerate-local'),
    createServerToken: invoke('inbox:server-create'),
    revokeServerToken: invoke('inbox:server-revoke'),
    onStatus: on('inbox:status'),
  },
  openCalendarWindow: invoke('calendar-window:open'),
  mini: {
    expand: invoke('mini:expand'),
    height: invoke('mini:height'),
    openAlex: invoke('mini:open-alex'),
  },
  copy: invoke('app:copy'),
  ai: {
    status: invoke('ai:status'),
    install: invoke('ai:install'),
    cancel: invoke('ai:cancel'),
    remove: invoke('ai:remove'),
    openFolder: invoke('ai:open-folder'),
    setKey: invoke('ai:set-key'),
    removeKey: invoke('ai:remove-key'),
    keyPage: invoke('ai:key-page'),
    onStatus: on('ai:status'),
    transcribe: invoke('voice:transcribe'),
  },
  // órdenes
  preview: invoke('command:preview'),
  run: invoke('command:run'),
  listen: invoke('speech:listen'),
  stopListening: invoke('speech:stop'),
  onSpeechStatus: on('speech:status'),
  // ajustes
  getSettings: invoke('settings:get'),
  setSettings: invoke('settings:set'),
  onSettings: on('settings:changed'),
  // ventana
  onOpen: on('panel:open'),
  onClose: on('panel:close'),
  onCursor: on('cursor'),
  onExpression: on('mascot:expression'),
  hidden: () => ipcRenderer.send('panel:hidden'),
  close: () => ipcRenderer.send('panel:close'),
  pin: (pinned) => ipcRenderer.send('panel:pin', pinned),
  dragStart: () => ipcRenderer.send('panel:drag-start'),
  dragEnd: () => ipcRenderer.send('panel:drag-end'),
  openDataFolder: invoke('app:open-data-folder'),
  exportData: invoke('app:export'),
  quit: invoke('app:quit'),
  version: invoke('app:version'),
});
