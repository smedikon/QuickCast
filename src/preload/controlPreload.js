'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('controlBar', {
  sendCommand: (cmd) => ipcRenderer.send('control:command-from-bar', cmd),
  onStateUpdate: (cb) => {
    const fn = (_e, state) => cb(state);
    ipcRenderer.on('control:state-update', fn);
    return () => ipcRenderer.removeListener('control:state-update', fn);
  },
});
