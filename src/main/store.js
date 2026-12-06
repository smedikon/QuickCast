'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Atomic JSON writer (write to .tmp then rename) to prevent corruption on crash.
 */
function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      if ((err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 3) {
        const until = Date.now() + 20 * (attempt + 1);
        while (Date.now() < until) { /* brief retry wait for Windows AV/handle release */ }
        continue;
      }
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

const BUILTIN_PRESETS = [
  {
    id: 'bug-report',
    name: 'Bug report',
    description: 'Window capture, 1080p, computer audio ON, camera off.',
    builtin: true,
    settings: {
      sourceType: 'window',
      quality: '1080p',
      lowBitrateMode: false,
      computerAudio: true,
      cameraEnabled: false,
      clickHighlight: false,
      keystrokeOverlay: false,
      countdown: true,
    },
  },
  {
    id: 'tutorial',
    name: 'Tutorial / how-to',
    description: 'Full screen, camera bubble ON, click-highlight ring ON, countdown ON.',
    builtin: true,
    settings: {
      sourceType: 'screen',
      quality: '1080p',
      lowBitrateMode: false,
      cameraEnabled: true,
      clickHighlight: true,
      keystrokeOverlay: false,
      countdown: true,
    },
  },
  {
    id: 'quick-share',
    name: 'Quick share',
    description: '720p, smallest file, camera off.',
    builtin: true,
    settings: {
      sourceType: 'screen',
      quality: '720p',
      lowBitrateMode: true,
      computerAudio: false,
      cameraEnabled: false,
      clickHighlight: false,
      keystrokeOverlay: false,
      countdown: true,
    },
  },
];

const DEFAULT_HOTKEYS = {
  toggleRecord: 'CommandOrControl+Shift+R',
  togglePause: 'CommandOrControl+Shift+P',
  addChapter: 'CommandOrControl+Shift+M',
  toggleAnnotate: 'CommandOrControl+Shift+D',
};

function createDefaultSettings(defaultSaveFolder) {
  return {
    saveFolder: defaultSaveFolder,
    quality: '1080p',
    fps: 30,
    hardwareEncoding: 'auto',
    lowBitrateMode: false,
    countdown: true,
    micEnabled: true,
    selectedMicId: 'default',
    computerAudio: false,
    cameraEnabled: false,
    selectedCameraId: 'default',
    cameraSize: 'M',
    cameraPosition: {
      preset: 'bottom-left',
      nx: 0.03,
      ny: 0.72,
    },
    cameraMirror: true,
    clickHighlight: false,
    keystrokeOverlay: false,
    sourceType: 'screen',
    selectedSourceId: null,
    captureRegion: null,
    activePresetId: null,
    hasSeenWelcome: false,
    silenceThresholdSec: 1.5,
    hotkeys: { ...DEFAULT_HOTKEYS },
    customPresets: [],
  };
}

class LocalStore {
  /**
   * @param {string} userDataDir
   * @param {string} videosDir
   */
  constructor(userDataDir, videosDir) {
    this.userDataDir = userDataDir;
    this.defaultSaveFolder = path.join(videosDir, 'QuickCast');
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.libraryPath = path.join(userDataDir, 'library.json');
    this.thumbsDir = path.join(userDataDir, 'thumbnails');
    this.recoveryDir = path.join(userDataDir, 'recovery');

    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.mkdirSync(this.thumbsDir, { recursive: true });
    fs.mkdirSync(this.recoveryDir, { recursive: true });

    this.settings = this._loadSettings();
    this.ensureSaveFolderExists();
    this.library = this._loadLibrary();
  }

  _loadSettings() {
    const defaults = createDefaultSettings(this.defaultSaveFolder);
    const loaded = readJsonSafe(this.settingsPath, {});
    const merged = {
      ...defaults,
      ...loaded,
      cameraPosition: {
        ...defaults.cameraPosition,
        ...(loaded && loaded.cameraPosition ? loaded.cameraPosition : {}),
      },
      hotkeys: {
        ...DEFAULT_HOTKEYS,
        ...(loaded && loaded.hotkeys ? loaded.hotkeys : {}),
      },
      customPresets: Array.isArray(loaded?.customPresets) ? loaded.customPresets : [],
    };
    merged.fps = Number(merged.fps) === 60 ? 60 : 30;
    merged.hardwareEncoding = merged.hardwareEncoding === 'cpu' ? 'cpu' : 'auto';
    if (!merged.saveFolder || typeof merged.saveFolder !== 'string') {
      merged.saveFolder = this.defaultSaveFolder;
    }
    return merged;
  }

  ensureSaveFolderExists() {
    try {
      fs.mkdirSync(this.settings.saveFolder, { recursive: true });
    } catch {
      this.settings.saveFolder = this.defaultSaveFolder;
      fs.mkdirSync(this.settings.saveFolder, { recursive: true });
    }
    return this.settings.saveFolder;
  }

  getSettings() {
    return {
      ...this.settings,
      builtinPresets: BUILTIN_PRESETS,
    };
  }

  updateSettings(patch) {
    const prev = this.settings;
    const next = {
      ...prev,
      ...patch,
      cameraPosition: patch.cameraPosition
        ? { ...prev.cameraPosition, ...patch.cameraPosition }
        : prev.cameraPosition,
      hotkeys: patch.hotkeys
        ? { ...DEFAULT_HOTKEYS, ...(prev.hotkeys || {}), ...patch.hotkeys }
        : prev.hotkeys || { ...DEFAULT_HOTKEYS },
      customPresets: Array.isArray(patch.customPresets) ? patch.customPresets : prev.customPresets,
    };
    next.fps = Number(next.fps) === 60 ? 60 : 30;
    next.hardwareEncoding = next.hardwareEncoding === 'cpu' ? 'cpu' : 'auto';
    this.settings = next;
    this.ensureSaveFolderExists();
    writeJsonAtomic(this.settingsPath, this.settings);
    return this.getSettings();
  }

  saveCustomPreset(name, description = '') {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Preset name is required.');
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const s = this.settings;
    const preset = {
      id,
      name: cleanName,
      description:
        String(description || '').trim() ||
        `${s.sourceType === 'window' ? 'Window' : 'Full screen'}, ${s.quality}${s.lowBitrateMode ? ' (compact)' : ''}, ${s.cameraEnabled ? 'camera ON' : 'camera off'}${s.computerAudio ? ', computer audio ON' : ''}.`,
      builtin: false,
      settings: {
        sourceType: s.sourceType,
        quality: s.quality,
        fps: s.fps === 60 ? 60 : 30,
        lowBitrateMode: !!s.lowBitrateMode,
        computerAudio: !!s.computerAudio,
        cameraEnabled: !!s.cameraEnabled,
        clickHighlight: !!s.clickHighlight,
        keystrokeOverlay: !!s.keystrokeOverlay,
        countdown: !!s.countdown,
      },
    };
    const customPresets = [...this.settings.customPresets, preset];
    return this.updateSettings({ customPresets, activePresetId: id });
  }

  deleteCustomPreset(id) {
    const customPresets = this.settings.customPresets.filter((p) => p.id !== id);
    const activePresetId = this.settings.activePresetId === id ? null : this.settings.activePresetId;
    return this.updateSettings({ customPresets, activePresetId });
  }

  applyPreset(id) {
    const all = [...BUILTIN_PRESETS, ...this.settings.customPresets];
    const preset = all.find((p) => p.id === id);
    if (!preset) {
      throw new Error(`Preset not found: ${id}`);
    }
    return this.updateSettings({
      ...preset.settings,
      activePresetId: preset.id,
    });
  }

  _loadLibrary() {
    const raw = readJsonSafe(this.libraryPath, []);
    const list = Array.isArray(raw) ? raw : [];
    return this._reconcileList(list);
  }

  _reconcileList(list) {
    const valid = [];
    for (const item of list) {
      if (!item || !item.filePath || !fs.existsSync(item.filePath)) continue;
      try {
        const stat = fs.statSync(item.filePath);
        if (!stat.isFile()) continue;
        const sidecarCandidate = item.filePath.replace(/\.mp4$/i, '.txt');
        valid.push({
          ...item,
          fileName: path.basename(item.filePath),
          sizeBytes: stat.size,
          sidecarPath: fs.existsSync(sidecarCandidate) ? sidecarCandidate : null,
          thumbPath: item.thumbPath && fs.existsSync(item.thumbPath) ? item.thumbPath : null,
          chapters: Array.isArray(item.chapters) ? item.chapters : [],
        });
      } catch {
        // Ignore unreadable file entries
      }
    }
    valid.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return valid;
  }

  getLibrary() {
    this.library = this._reconcileList(this.library);
    writeJsonAtomic(this.libraryPath, this.library);
    return this.library;
  }

  getRecordingById(id) {
    return this.getLibrary().find((r) => r.id === id) || null;
  }

  upsertRecording(record) {
    const idx = this.library.findIndex((r) => r.id === record.id || r.filePath === record.filePath);
    if (idx >= 0) {
      this.library[idx] = { ...this.library[idx], ...record };
    } else {
      this.library.unshift(record);
    }
    this.library = this._reconcileList(this.library);
    writeJsonAtomic(this.libraryPath, this.library);
    return this.library.find((r) => r.id === record.id) || record;
  }

  removeRecording(id) {
    this.library = this.library.filter((r) => r.id !== id);
    writeJsonAtomic(this.libraryPath, this.library);
    return this.library;
  }
}

module.exports = {
  LocalStore,
  BUILTIN_PRESETS,
  DEFAULT_HOTKEYS,
  writeJsonAtomic,
  readJsonSafe,
};
