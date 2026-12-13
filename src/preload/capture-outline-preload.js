const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('captureOutlineApi', {
  onUpdate: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('outline:update', handler);
    return () => ipcRenderer.removeListener('outline:update', handler);
  }
});
