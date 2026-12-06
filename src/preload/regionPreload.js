'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('regionPicker', {
  confirm: (region) => ipcRenderer.send('region:confirm', region),
  cancel: () => ipcRenderer.send('region:cancel'),
});
