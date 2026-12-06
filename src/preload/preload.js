'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quickcast', {
  platform: process.platform,
  appVersion: ipcRenderer.sendSync('app:getVersionSync') || '1.0.1',

  // Settings & Presets
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  pickSaveFolder: () => ipcRenderer.invoke('settings:pickFolder'),
  applyPreset: (id) => ipcRenderer.invoke('presets:apply', id),
  saveCustomPreset: (name, description) => ipcRenderer.invoke('presets:saveCustom', name, description),
  deleteCustomPreset: (id) => ipcRenderer.invoke('presets:deleteCustom', id),

  // Capture sources & bounds
  listSources: () => ipcRenderer.invoke('capture:listSources'),
  getDisplays: () => ipcRenderer.invoke('capture:getDisplays'),
  setPendingDisplaySource: (sourceId, includeSystemAudio) =>
    ipcRenderer.invoke('capture:setPendingDisplaySource', sourceId, includeSystemAudio),
  selectCaptureRegion: (displayId) => ipcRenderer.invoke('capture:selectRegion', displayId),
  setAnnotateMode: (active) => ipcRenderer.invoke('annotate:setDrawMode', active),
  getHotkeyStatus: () => ipcRenderer.invoke('settings:getHotkeyStatus'),
  syncCameraBubbleState: (state) => ipcRenderer.invoke('camera:syncBubbleState', state),

  // Recording session lifecycle & crash-safe chunk streaming
  beginRecordingSession: (meta) => ipcRenderer.invoke('recording:beginSession', meta),
  appendRecordingChunk: (sessionId, chunkArrayBuffer, metaUpdate) =>
    ipcRenderer.invoke('recording:appendChunk', sessionId, chunkArrayBuffer, metaUpdate),
  finalizeRecordingSession: (sessionId, metaUpdate) =>
    ipcRenderer.invoke('recording:finalizeSession', sessionId, metaUpdate),
  cancelRecordingSession: (sessionId) => ipcRenderer.invoke('recording:cancelSession', sessionId),
  updateRecordingLiveState: (state) => ipcRenderer.send('recording:liveState', state),

  // Crash recovery
  listPendingRecoveries: () => ipcRenderer.invoke('recovery:listPending'),
  recoverSession: (sessionId) => ipcRenderer.invoke('recovery:recover', sessionId),
  discardRecovery: (sessionId) => ipcRenderer.invoke('recovery:discard', sessionId),

  // Library & Sharing
  getLibrary: () => ipcRenderer.invoke('library:list'),
  syncLibraryFolder: () => ipcRenderer.invoke('library:syncFolder'),
  pickMp4ToImport: () => ipcRenderer.invoke('library:pickImportMp4'),
  importMp4Files: (filePaths) => ipcRenderer.invoke('library:importFiles', filePaths),
  renameRecording: (id, payload) => ipcRenderer.invoke('library:rename', id, payload),
  deleteRecording: (id) => ipcRenderer.invoke('library:delete', id),
  updateChapters: (id, chapters) => ipcRenderer.invoke('library:updateChapters', id, chapters),
  copyVideoFile: (filePath) => ipcRenderer.invoke('share:copyFile', filePath),
  copyFilePath: (filePath) => ipcRenderer.invoke('share:copyPath', filePath),
  openContainingFolder: (filePath) => ipcRenderer.invoke('share:openFolder', filePath),

  // Editor / FFmpeg operations
  detectSilences: (filePath, thresholdSec) => ipcRenderer.invoke('editor:detectSilences', filePath, thresholdSec),
  getWaveformPeaks: (filePath) => ipcRenderer.invoke('editor:getWaveform', filePath),
  exportEdited: (payload) => ipcRenderer.invoke('editor:export', payload),
  cancelExport: () => ipcRenderer.invoke('editor:cancelExport'),

  // Manual updates & safe external links
  checkForUpdates: () => ipcRenderer.invoke('app:checkUpdates'),
  openExternalUrl: (url) => ipcRenderer.invoke('app:openExternal', url),

  // Subscriptions from Main Process / Hotkeys / Control Bar
  onHotkey: (cb) => {
    const fn = (_e, action) => cb(action);
    ipcRenderer.on('app:hotkey', fn);
    return () => ipcRenderer.removeListener('app:hotkey', fn);
  },
  onControlBarCommand: (cb) => {
    const fn = (_e, cmd) => cb(cmd);
    ipcRenderer.on('control:command', fn);
    return () => ipcRenderer.removeListener('control:command', fn);
  },
  onSourceClosed: (cb) => {
    const fn = (_e, info) => cb(info);
    ipcRenderer.on('recording:source-closed', fn);
    return () => ipcRenderer.removeListener('recording:source-closed', fn);
  },
  onInputEvent: (cb) => {
    const fn = (_e, evt) => cb(evt);
    ipcRenderer.on('recording:input-event', fn);
    return () => ipcRenderer.removeListener('recording:input-event', fn);
  },
  onInputOverlayWarning: (cb) => {
    const fn = (_e, msg) => cb(msg);
    ipcRenderer.on('recording:input-warning', fn);
    return () => ipcRenderer.removeListener('recording:input-warning', fn);
  },
  onBubbleMoved: (cb) => {
    const fn = (_e, pos) => cb(pos);
    ipcRenderer.on('camera:bubble-moved', fn);
    return () => ipcRenderer.removeListener('camera:bubble-moved', fn);
  },
  onFinalizeProgress: (cb) => {
    const fn = (_e, pct) => cb(pct);
    ipcRenderer.on('recording:finalize-progress', fn);
    return () => ipcRenderer.removeListener('recording:finalize-progress', fn);
  },
  onExportProgress: (cb) => {
    const fn = (_e, pct) => cb(pct);
    ipcRenderer.on('editor:export-progress', fn);
    return () => ipcRenderer.removeListener('editor:export-progress', fn);
  },
  onAnnotateStrokes: (cb) => {
    const fn = (_e, strokes) => cb(strokes);
    ipcRenderer.on('annotate:strokes-updated', fn);
    return () => ipcRenderer.removeListener('annotate:strokes-updated', fn);
  },
  onAnnotateModeChanged: (cb) => {
    const fn = (_e, active) => cb(Boolean(active));
    ipcRenderer.on('annotate:mode-changed', fn);
    return () => ipcRenderer.removeListener('annotate:mode-changed', fn);
  },
});
