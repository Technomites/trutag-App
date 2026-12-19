'use strict';

// The only bridge between the sandboxed renderer and the main process. It exposes a small,
// fixed set of calls; the renderer never gets ipcRenderer itself, tokens or keys.

const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke('station:' + channel, ...args);

contextBridge.exposeInMainWorld('station', Object.freeze({
  getState: call('getState'),
  getConfig: call('getConfig'),
  connect: (token) => ipcRenderer.invoke('station:connect', String(token || '')),
  signIn: ({ email, password, code } = {}) => ipcRenderer.invoke('station:signIn', { email: String(email || ''), password: String(password || ''), code: String(code || '') }),
  signOut: call('signOut'),
  listBatches: call('listBatches'),
  startRun: ({ batchId, howMany } = {}) => ipcRenderer.invoke('station:startRun', { batchId: String(batchId || ''), howMany: String(howMany == null ? '' : howMany) }),
  start: call('start'),
  pause: call('pause'),
  finish: call('finish'),
  backToBatches: call('backToBatches'),
  retry: call('retry'),
  clearError: call('clearError'),
  listReaders: call('listReaders'),
  setReader: (id) => ipcRenderer.invoke('station:setReader', String(id || '')),
  setApiUrl: (url) => ipcRenderer.invoke('station:setApiUrl', String(url || '')),
  setTheme: (t) => ipcRenderer.invoke('station:setTheme', t === 'light' ? 'light' : 'dark'),
  setSimulator: (on) => ipcRenderer.invoke('station:setSimulator', !!on),
  simulate: (action, opts) => ipcRenderer.invoke('station:simulate', String(action || ''), opts && typeof opts === 'object' ? { step: Number(opts.step) || undefined } : undefined),
  exportLog: call('exportLog'),
  onState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('station:state', listener);
    return () => ipcRenderer.removeListener('station:state', listener);
  },
}));
