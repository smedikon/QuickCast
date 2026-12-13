const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('regionSelectorApi', {
  onInit: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('region:init', handler);
    return () => ipcRenderer.removeListener('region:init', handler);
  },
  onSyncDraft: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('region:syncDraft', handler);
    return () => ipcRenderer.removeListener('region:syncDraft', handler);
  },
  sendPointerEvent: (payload) => ipcRenderer.send('region:pointerEvent', payload),
  sendUpdateDraft: (payload) => ipcRenderer.send('region:updateDraft', payload),
  confirm: (rect) => ipcRenderer.send('region:confirm', rect),
  cancel: () => ipcRenderer.send('region:cancel')
});
