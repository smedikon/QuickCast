'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('annotateOverlay', {
  sendStrokes: (strokes) => ipcRenderer.send('annotate:strokes', strokes),
  exitDrawMode: () => ipcRenderer.send('annotate:exitDrawMode'),
  onModeChanged: (cb) => {
    const fn = (_e, active) => cb(Boolean(active));
    ipcRenderer.on('annotate:mode-changed', fn);
    return () => ipcRenderer.removeListener('annotate:mode-changed', fn);
  },
  onClear: (cb) => {
    const fn = () => cb();
    ipcRenderer.on('annotate:clear', fn);
    return () => ipcRenderer.removeListener('annotate:clear', fn);
  },
});
