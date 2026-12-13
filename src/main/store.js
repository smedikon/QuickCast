'use strict';

const fs = require('fs');
const path = require('path');
const platform = require('./platform');

const BUILTIN_PRESETS = [
  {
    id: 'bug-report',
    name: 'Bug report',
    description: 'Window capture, 1080p, computer audio on where available, camera off.',
    builtin: true,
    settings: {
      captureMode: 'window',
      quality: '1080p',
      cameraEnabled: false,
      micEnabled: true,
      computerAudio: true,
      countdown: true,
      clickHighlight: false,
      keystrokeOverlay: false
    }
  },
  {
    id: 'tutorial',
    name: 'Tutorial / how-to',
    description: 'Full screen, camera bubble on, click-highlight ring on, countdown on.',
    builtin: true,
    settings: {
      captureMode: 'screen',
      quality: '1080p',
      cameraEnabled: true,
      micEnabled: true,
      computerAudio: false,
      countdown: true,
      clickHighlight: true,
      keystrokeOverlay: false
    }
  },
  {
    id: 'quick-share',
    name: 'Quick share',
    description: '720p, smallest file, camera off.',
    builtin: true,
    settings: {
      captureMode: 'screen',
      quality: '720p',
      cameraEnabled: false,
      micEnabled: true,
      computerAudio: false,
      countdown: true,
      clickHighlight: false,
      keystrokeOverlay: false
    }
  }
];

const DEFAULT_HOTKEYS = {
  startStop: 'CommandOrControl+Shift+R',
  pauseResume: 'CommandOrControl+Shift+P',
  chapterMarker: 'CommandOrControl+Shift+M',
  toggleDraw: 'CommandOrControl+Shift+D',
  guideStartStop: 'CommandOrControl+Shift+G'
};

function getDefaultSaveFolder() {
  return platform.getDefaultSaveFolder();
}

function getDefaultSettings() {
  return {
    saveFolder: getDefaultSaveFolder(),
    defaultQuality: '1080p',
    countdown: true,
    bubbleSize: 'M', // S | M | L
    bubbleCorner: 'bottom-right',
    bubblePosition: null, // { x, y } if custom dragged
    bubbleMirrored: true,
    bubbleVisible: true,
    computerAudioDefault: false,
    menuBarIcon: false,
    firstRunCompleted: false,
    welcomeDismissed: false,
    silenceThresholdSec: 1.5,
    fps: 30,
    encoderMode: 'auto',
    organizeByDateFolders: false,
    hotkeys: { ...DEFAULT_HOTKEYS },
    guideMode: {
      aiProvider: 'gemini',
      aiBaseUrl: '',
      aiModel: '',
      duplicateThreshold: 0.025,
      includeNarration: false
    },
    lastUsed: {
      presetId: 'tutorial',
      captureMode: 'screen', // 'screen' | 'window' | 'region'
      sourceId: '',
      sourceName: '',
      quality: '1080p',
      cameraEnabled: true,
      cameraDeviceId: '',
      micEnabled: true,
      micDeviceId: '',
      computerAudio: false,
      virtualAudioDeviceId: '',
      countdown: true,
      clickHighlight: true,
      keystrokeOverlay: false,
      caseId: '',
      region: null,
      regionsByDisplay: {}
    },
    customPresets: []
  };
}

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
        while (Date.now() < until) {
          // brief retry wait for Windows AV/handle release
        }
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

function migrateLegacySettings(raw, defaultSaveFolder) {
  if (!raw || typeof raw !== 'object') return {};
  const out = { ...raw };
  out.lastUsed = { ...(raw.lastUsed && typeof raw.lastUsed === 'object' ? raw.lastUsed : {}) };
  out.hotkeys = { ...(raw.hotkeys && typeof raw.hotkeys === 'object' ? raw.hotkeys : {}) };

  if (out.saveFolder === undefined && defaultSaveFolder) {
    out.saveFolder = defaultSaveFolder;
  }
  if (out.defaultQuality === undefined && raw.quality !== undefined) {
    out.defaultQuality = raw.quality;
  }
  if (out.lastUsed.quality === undefined && raw.quality !== undefined) {
    out.lastUsed.quality = raw.quality;
  }
  if (out.encoderMode === undefined && raw.hardwareEncoding !== undefined) {
    out.encoderMode = raw.hardwareEncoding === 'cpu' ? 'cpu' : 'auto';
  }
  if (out.bubbleSize === undefined && raw.cameraSize !== undefined) {
    out.bubbleSize = raw.cameraSize;
  }
  if (out.bubbleCorner === undefined && raw.cameraPosition && raw.cameraPosition.preset !== undefined) {
    out.bubbleCorner = raw.cameraPosition.preset;
  }
  if (out.bubbleMirrored === undefined && raw.cameraMirror !== undefined) {
    out.bubbleMirrored = Boolean(raw.cameraMirror);
  }
  if (out.computerAudioDefault === undefined && raw.computerAudio !== undefined) {
    out.computerAudioDefault = Boolean(raw.computerAudio);
  }
  if (out.lastUsed.computerAudio === undefined && raw.computerAudio !== undefined) {
    out.lastUsed.computerAudio = Boolean(raw.computerAudio);
  }
  if (out.lastUsed.micEnabled === undefined && raw.micEnabled !== undefined) {
    out.lastUsed.micEnabled = Boolean(raw.micEnabled);
  }
  if (out.lastUsed.micDeviceId === undefined && raw.selectedMicId !== undefined) {
    out.lastUsed.micDeviceId = raw.selectedMicId;
  }
  if (out.lastUsed.cameraEnabled === undefined && raw.cameraEnabled !== undefined) {
    out.lastUsed.cameraEnabled = Boolean(raw.cameraEnabled);
  }
  if (out.lastUsed.cameraDeviceId === undefined && raw.selectedCameraId !== undefined) {
    out.lastUsed.cameraDeviceId = raw.selectedCameraId;
  }
  if (out.lastUsed.clickHighlight === undefined && raw.clickHighlight !== undefined) {
    out.lastUsed.clickHighlight = Boolean(raw.clickHighlight);
  }
  if (out.lastUsed.keystrokeOverlay === undefined && raw.keystrokeOverlay !== undefined) {
    out.lastUsed.keystrokeOverlay = Boolean(raw.keystrokeOverlay);
  }
  if (out.lastUsed.captureMode === undefined && raw.sourceType !== undefined) {
    out.lastUsed.captureMode = raw.sourceType;
  }
  if (out.lastUsed.sourceId === undefined && raw.selectedSourceId !== undefined && raw.selectedSourceId !== null) {
    out.lastUsed.sourceId = raw.selectedSourceId;
  }
  if (out.lastUsed.presetId === undefined && raw.activePresetId !== undefined && raw.activePresetId !== null) {
    out.lastUsed.presetId = raw.activePresetId;
  }
  if (out.lastUsed.countdown === undefined && raw.countdown !== undefined) {
    out.lastUsed.countdown = Boolean(raw.countdown);
  }
  if (out.welcomeDismissed === undefined && raw.hasSeenWelcome !== undefined) {
    out.welcomeDismissed = Boolean(raw.hasSeenWelcome);
  }

  if (raw.hotkeys && typeof raw.hotkeys === 'object') {
    if (out.hotkeys.startStop === undefined && raw.hotkeys.toggleRecord !== undefined) {
      out.hotkeys.startStop = raw.hotkeys.toggleRecord;
    }
    if (out.hotkeys.pauseResume === undefined && raw.hotkeys.togglePause !== undefined) {
      out.hotkeys.pauseResume = raw.hotkeys.togglePause;
    }
    if (out.hotkeys.chapterMarker === undefined && raw.hotkeys.addChapter !== undefined) {
      out.hotkeys.chapterMarker = raw.hotkeys.addChapter;
    }
    if (out.hotkeys.toggleDraw === undefined && raw.hotkeys.toggleAnnotate !== undefined) {
      out.hotkeys.toggleDraw = raw.hotkeys.toggleAnnotate;
    }
  }

  const existingCustom = Array.isArray(raw.customPresets) ? [...raw.customPresets] : [];
  if (Array.isArray(raw.presets)) {
    const knownIds = new Set(existingCustom.map((p) => p && p.id).filter(Boolean));
    for (const p of raw.presets) {
      if (p && !p.builtin && p.id && !knownIds.has(p.id)) {
        existingCustom.push(p);
        knownIds.add(p.id);
      }
    }
  }
  out.customPresets = existingCustom;

  return out;
}

function migrateLegacyLibraryItem(item) {
  if (!item || typeof item !== 'object') return item;
  const out = { ...item };
  if (out.durationSec === undefined && item.duration !== undefined) {
    out.durationSec = item.duration;
  }
  if (out.thumbnailPath === undefined && item.thumbPath !== undefined) {
    out.thumbnailPath = item.thumbPath;
  }
  if (Array.isArray(item.chapters)) {
    out.chapters = item.chapters.map((ch) => {
      if (!ch || typeof ch !== 'object') return ch;
      if (ch.timeSec !== undefined) return { ...ch };
      const copy = { ...ch, timeSec: ch.time };
      delete copy.time;
      return copy;
    });
  }
  return out;
}

function migrateLegacyLibrary(raw) {
  if (Array.isArray(raw)) {
    return { items: raw.map(migrateLegacyLibraryItem) };
  }
  if (raw && typeof raw === 'object') {
    return {
      ...raw,
      items: Array.isArray(raw.items) ? raw.items.map(migrateLegacyLibraryItem) : []
    };
  }
  return { items: [] };
}

class LocalStore {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.libraryPath = path.join(userDataDir, 'library.json');
    fs.mkdirSync(userDataDir, { recursive: true });
    this.settings = this._loadJson(this.settingsPath, getDefaultSettings(), (loaded) => {
      const def = getDefaultSettings();
      const migrated = migrateLegacySettings(loaded, def.saveFolder);
      return {
        ...def,
        ...migrated,
        hotkeys: { ...DEFAULT_HOTKEYS, ...(migrated.hotkeys || {}) },
        guideMode: {
          ...def.guideMode,
          ...(migrated.guideMode && typeof migrated.guideMode === 'object' ? migrated.guideMode : {})
        },
        lastUsed: {
          ...def.lastUsed,
          ...(migrated.lastUsed || {}),
          regionsByDisplay:
            migrated.lastUsed &&
            migrated.lastUsed.regionsByDisplay &&
            typeof migrated.lastUsed.regionsByDisplay === 'object' &&
            !Array.isArray(migrated.lastUsed.regionsByDisplay)
              ? { ...migrated.lastUsed.regionsByDisplay }
              : {}
        },
        customPresets: Array.isArray(migrated.customPresets) ? migrated.customPresets : []
      };
    });
    fs.mkdirSync(this.settings.saveFolder, { recursive: true });
    this.library = this._loadJson(this.libraryPath, { items: [] }, (loaded) => migrateLegacyLibrary(loaded));
  }

  _loadJson(filePath, fallback, mergeFn) {
    if (!fs.existsSync(filePath)) return fallback;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return mergeFn ? mergeFn(parsed) : parsed;
    } catch {
      try {
        const backupPath = `${filePath}.corrupt-${Date.now()}.bak`;
        fs.copyFileSync(filePath, backupPath);
      } catch {
        // ignore backup failure
      }
      return fallback;
    }
  }

  _saveJson(filePath, data) {
    writeJsonAtomic(filePath, data);
  }

  getSettings() {
    return this.settings;
  }

  updateSettings(patch) {
    const next = {
      ...this.settings,
      ...patch
    };
    if (patch.lastUsed) {
      next.lastUsed = { ...this.settings.lastUsed, ...patch.lastUsed };
      if (
        patch.lastUsed.regionsByDisplay &&
        typeof patch.lastUsed.regionsByDisplay === 'object' &&
        !Array.isArray(patch.lastUsed.regionsByDisplay)
      ) {
        next.lastUsed.regionsByDisplay = {
          ...(this.settings.lastUsed.regionsByDisplay || {}),
          ...patch.lastUsed.regionsByDisplay
        };
      }
    }
    if (patch.hotkeys) {
      next.hotkeys = { ...this.settings.hotkeys, ...patch.hotkeys };
    }
    if (patch.guideMode && typeof patch.guideMode === 'object') {
      next.guideMode = { ...(this.settings.guideMode || {}), ...patch.guideMode };
      if (next.guideMode.duplicateThreshold !== undefined) {
        next.guideMode.duplicateThreshold = Math.max(0.001, Math.min(0.5, Number(next.guideMode.duplicateThreshold) || 0.025));
      }
    }
    if (next.fps !== undefined) {
      next.fps = Number(next.fps) === 60 ? 60 : 30;
    }
    if (next.encoderMode !== undefined) {
      next.encoderMode = next.encoderMode === 'cpu' ? 'cpu' : 'auto';
    }
    if (next.organizeByDateFolders !== undefined) {
      next.organizeByDateFolders = Boolean(next.organizeByDateFolders);
    }
    if (next.saveFolder) {
      fs.mkdirSync(next.saveFolder, { recursive: true });
    }
    this.settings = next;
    this._saveJson(this.settingsPath, this.settings);
    return this.settings;
  }

  getAllPresets() {
    return [...BUILTIN_PRESETS, ...this.settings.customPresets];
  }

  saveCustomPreset({ name, settings }) {
    const cleanName = String(name || '').trim() || `Preset ${this.settings.customPresets.length + 1}`;
    const id = `custom-${Date.now()}`;
    const preset = {
      id,
      name: cleanName,
      description: `${settings.captureMode === 'window' ? 'Window' : 'Full screen'}, ${settings.quality}, ${settings.cameraEnabled ? 'camera on' : 'camera off'}.`,
      builtin: false,
      settings: {
        captureMode: settings.captureMode === 'window' ? 'window' : 'screen',
        quality: settings.quality === '720p' ? '720p' : '1080p',
        cameraEnabled: Boolean(settings.cameraEnabled),
        micEnabled: settings.micEnabled !== false,
        computerAudio: Boolean(settings.computerAudio),
        countdown: settings.countdown !== false,
        clickHighlight: Boolean(settings.clickHighlight),
        keystrokeOverlay: Boolean(settings.keystrokeOverlay)
      }
    };
    this.settings.customPresets = [...this.settings.customPresets, preset];
    this._saveJson(this.settingsPath, this.settings);
    return preset;
  }

  deleteCustomPreset(id) {
    this.settings.customPresets = this.settings.customPresets.filter((p) => p.id !== id);
    this._saveJson(this.settingsPath, this.settings);
    return this.getAllPresets();
  }

  getTempDir() {
    const dir = path.join(this.settings.saveFolder, '.quickcast-temp');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getLegacyRecoveryDir() {
    return path.join(this.userDataDir, 'recovery');
  }

  sanitizeCaseId(caseId) {
    return String(caseId || '')
      .trim()
      .replace(/[\/\\:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .slice(0, 80);
  }

  formatDateFolderName(date = new Date()) {
    return formatDateFolderName(date);
  }

  resolveRecordingSaveDir(date = new Date()) {
    return this.settings.organizeByDateFolders
      ? path.join(this.settings.saveFolder, this.formatDateFolderName(date))
      : this.settings.saveFolder;
  }

  resolveRecordingOutputPath({ caseId = '', startedAt = null, fallbackDate = new Date(), suffix = '' } = {}) {
    const nowDate = normalizeValidDate(fallbackDate);
    const startDate = normalizeValidDate(startedAt, nowDate);
    const targetDir = this.resolveRecordingSaveDir(startDate);
    const nameDate = this.settings.organizeByDateFolders ? startDate : nowDate;
    const baseName = `${this.buildOutputBaseName(caseId, nameDate)}${suffix}`;
    return this.uniqueFilePath(targetDir, baseName, '.mp4');
  }

  formatTimestampForFilename(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    return `${yyyy}-${mm}-${dd} ${hh}${min}`;
  }

  buildOutputBaseName(caseId, date = new Date()) {
    const stamp = this.formatTimestampForFilename(date);
    const cleanId = this.sanitizeCaseId(caseId);
    return cleanId ? `${cleanId} - QuickCast ${stamp}` : `QuickCast ${stamp}`;
  }

  uniqueFilePath(dir, baseName, ext) {
    fs.mkdirSync(dir, { recursive: true });
    let candidate = path.join(dir, `${baseName}${ext}`);
    let counter = 2;
    while (fs.existsSync(candidate)) {
      candidate = path.join(dir, `${baseName} (${counter})${ext}`);
      counter += 1;
    }
    return candidate;
  }

  writeSidecarTxt(mp4Path, metadata) {
    const txtPath = mp4Path.replace(/\.mp4$/i, '.txt');
    const lines = [
      'QuickCast Recording Metadata',
      '============================',
      `Case / Ticket / Project ID : ${metadata.caseId || '(none)'}`,
      `File Name                  : ${path.basename(mp4Path)}`,
      `Recorded At                : ${metadata.recordedAtIso || new Date().toISOString()}`,
      `Duration                   : ${formatDurationHMS(metadata.durationSec || 0)} (${(metadata.durationSec || 0).toFixed(1)}s)`,
      `Captured Source            : ${metadata.sourceTitle || metadata.sourceName || 'Display'}`,
      `Resolution                 : ${metadata.width || 0}x${metadata.height || 0}`,
      `FPS                        : 30`,
      `Format                     : MP4 (H.264 + AAC)`
    ];
    if (Array.isArray(metadata.chapters) && metadata.chapters.length > 0) {
      lines.push('', 'Chapters:');
      metadata.chapters.forEach((ch, idx) => {
        lines.push(`  ${idx + 1}. [${formatDurationHMS(ch.timeSec)}] ${ch.title}`);
      });
    }
    fs.writeFileSync(txtPath, lines.join('\n') + '\n', 'utf8');
    return txtPath;
  }

  listLibrary() {
    const valid = [];
    for (const item of this.library.items) {
      if (item && item.filePath && fs.existsSync(item.filePath)) {
        try {
          const st = fs.statSync(item.filePath);
          valid.push({
            ...item,
            sizeBytes: st.size
          });
        } catch {
          // ignore
        }
      }
    }
    if (valid.length !== this.library.items.length) {
      this.library.items = valid;
      this._saveJson(this.libraryPath, this.library);
    }
    return valid.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  upsertRecording(entry) {
    const items = this.library.items.filter((i) => i.id !== entry.id && i.filePath !== entry.filePath);
    items.unshift(entry);
    this.library.items = items;
    this._saveJson(this.libraryPath, this.library);
    return entry;
  }

  getRecordingById(id) {
    return this.library.items.find((i) => i.id === id) || null;
  }

  updateRecording(id, patch) {
    const idx = this.library.items.findIndex((i) => i.id === id);
    if (idx === -1) return null;
    this.library.items[idx] = { ...this.library.items[idx], ...patch };
    this._saveJson(this.libraryPath, this.library);
    return this.library.items[idx];
  }

  async renameRecording(id, newBaseName, newCaseId) {
    const item = this.getRecordingById(id);
    if (!item || !fs.existsSync(item.filePath)) {
      throw new Error('Recording file not found.');
    }
    const dir = path.dirname(item.filePath);
    const cleanName = String(newBaseName || '')
      .trim()
      .replace(/\.mp4$/i, '')
      .replace(/[\/\\:*?"<>|]/g, '-');
    if (!cleanName) {
      throw new Error('File name cannot be empty.');
    }
    const targetPath = path.join(dir, `${cleanName}.mp4`);
    if (targetPath !== item.filePath) {
      if (fs.existsSync(targetPath)) {
        throw new Error(`A file named "${cleanName}.mp4" already exists in this folder.`);
      }
      await retryFsOp(() => fs.promises.rename(item.filePath, targetPath));

      const oldTxt = item.filePath.replace(/\.mp4$/i, '.txt');
      const newTxt = targetPath.replace(/\.mp4$/i, '.txt');
      if (fs.existsSync(oldTxt)) {
        try {
          await retryFsOp(() => fs.promises.rename(oldTxt, newTxt));
        } catch (err) {
          await fs.promises.rename(targetPath, item.filePath).catch(() => {});
          throw err;
        }
      }
    }

    const updatedCaseId = newCaseId !== undefined ? this.sanitizeCaseId(newCaseId) : item.caseId;
    const updated = this.updateRecording(id, {
      filePath: targetPath,
      fileName: path.basename(targetPath),
      caseId: updatedCaseId
    });

    if (updatedCaseId || fs.existsSync(targetPath.replace(/\.mp4$/i, '.txt'))) {
      this.writeSidecarTxt(targetPath, {
        caseId: updatedCaseId,
        recordedAtIso: updated.createdAt,
        durationSec: updated.durationSec,
        sourceTitle: updated.sourceTitle || updated.sourceName,
        width: updated.width,
        height: updated.height,
        chapters: updated.chapters || []
      });
    }
    return updated;
  }

  async deleteRecording(id) {
    const item = this.getRecordingById(id);
    if (!item) return false;
    if (item.filePath && fs.existsSync(item.filePath)) {
      await retryFsOp(() => fs.promises.unlink(item.filePath));
    }
    const txtPath = item.filePath ? item.filePath.replace(/\.mp4$/i, '.txt') : null;
    if (txtPath && fs.existsSync(txtPath)) {
      await retryFsOp(() => fs.promises.unlink(txtPath));
    }
    if (item.thumbnailPath && fs.existsSync(item.thumbnailPath)) {
      try {
        await retryFsOp(() => fs.promises.unlink(item.thumbnailPath));
      } catch {
        // Thumbnail cache cleanup is best-effort once primary media is deleted
      }
    }
    this.library.items = this.library.items.filter((i) => i.id !== id);
    this._saveJson(this.libraryPath, this.library);
    return true;
  }
}

const RETRYABLE_FS_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'ENOTEMPTY']);

async function retryFsOp(fn, { retries = 5, baseDelayMs = 45 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!RETRYABLE_FS_CODES.has(err && err.code) || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
    }
  }
  throw lastErr;
}

function normalizeValidDate(value, fallback = new Date()) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? fallback : value;
  }
  if (value !== undefined && value !== null && value !== '') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

function formatDateFolderName(date = new Date()) {
  const d = normalizeValidDate(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDurationHMS(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

module.exports = {
  BUILTIN_PRESETS,
  DEFAULT_HOTKEYS,
  LocalStore,
  getDefaultSaveFolder,
  formatDateFolderName,
  formatDurationHMS,
  writeJsonAtomic,
  migrateLegacySettings,
  migrateLegacyLibrary
};
