'use strict';

const fs = require('fs');
const path = require('path');
const { selectUpdateAsset, isTrustedRepoPageUrl } = require('./updater');
const { extractCanonicalWindowId, isQuickCastOwnWindow } = require('../shared/region-geometry');

const PERMISSION_SETTINGS_URLS = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
};

class RecordingLifecycleGuard {
  constructor() {
    this.status = 'idle';
  }

  setStatus(status) {
    this.status = status;
  }

  getStatus() {
    return this.status;
  }

  canToggleRecord() {
    return this.status !== 'countdown' && this.status !== 'finalizing';
  }

  canStartRecording() {
    return this.status === 'idle';
  }
}

async function writeFileAtomic(filePath, content) {
  const tmpPath = `${filePath}.tmp`;
  await fs.promises.writeFile(tmpPath, content, 'utf8');
  await fs.promises.rename(tmpPath, filePath);
}

class TempSessionManager {
  constructor({ datasyncIntervalMs = 5000 } = {}) {
    this.datasyncIntervalMs = datasyncIntervalMs;
    this.activeSessions = new Map();
    this.inFlightFinalizations = new Map();
  }

  async initSession(tempDir, meta = {}) {
    fs.mkdirSync(tempDir, { recursive: true });
    const sessionId = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const webmPath = path.join(tempDir, `${sessionId}.webm`);
    const metaPath = path.join(tempDir, `${sessionId}.json`);
    const fh = await fs.promises.open(webmPath, 'w');
    const sessionMeta = {
      sessionId,
      webmPath,
      metaPath,
      createdAt: new Date().toISOString(),
      ...meta
    };
    await writeFileAtomic(metaPath, JSON.stringify(sessionMeta, null, 2));
    this.activeSessions.set(sessionId, {
      fh,
      webmPath,
      metaPath,
      meta: sessionMeta,
      lastDatasyncAt: Date.now(),
      writeQueue: Promise.resolve()
    });
    return { sessionId, webmPath, metaPath };
  }

  appendChunk(sessionId, chunkData) {
    const sess = this.activeSessions.get(sessionId);
    if (!sess) return Promise.resolve(false);
    const buf = Buffer.isBuffer(chunkData) ? chunkData : Buffer.from(chunkData);

    const job = sess.writeQueue.then(async () => {
      await sess.fh.write(buf, 0, buf.length, null);
      const now = Date.now();
      if (now - sess.lastDatasyncAt >= this.datasyncIntervalMs) {
        await sess.fh.datasync();
        sess.lastDatasyncAt = now;
      }
    });
    sess.writeQueue = job.catch(() => {});
    return job.then(() => true);
  }

  finalizeSession(sessionId, onFinalize) {
    if (this.inFlightFinalizations.has(sessionId)) {
      return this.inFlightFinalizations.get(sessionId);
    }

    const promise = (async () => {
      const sess = this.activeSessions.get(sessionId);
      if (!sess) {
        throw new Error('Recording temp session not found.');
      }
      try {
        await sess.writeQueue;
        await sess.fh.datasync();
      } catch {
        // ignore flush error before close
      }
      try {
        await sess.fh.close();
      } catch {
        // ignore close error
      }
      this.activeSessions.delete(sessionId);
      return onFinalize(sess);
    })();

    this.inFlightFinalizations.set(sessionId, promise);
    promise.finally(() => {
      this.inFlightFinalizations.delete(sessionId);
    });
    return promise;
  }

  async abortSession(sessionId) {
    const sess = this.activeSessions.get(sessionId);
    if (!sess) return false;
    try {
      await sess.writeQueue;
      await sess.fh.close();
    } catch {
      // ignore
    }
    this.activeSessions.delete(sessionId);
    try {
      if (fs.existsSync(sess.webmPath)) fs.unlinkSync(sess.webmPath);
      if (fs.existsSync(sess.metaPath)) fs.unlinkSync(sess.metaPath);
    } catch {
      // ignore
    }
    return true;
  }

  closeAll() {
    for (const [, sess] of this.activeSessions.entries()) {
      if (sess.fh) {
        sess.fh.close().catch(() => {});
      }
    }
  }
}

function readMetaSafe(metaPath) {
  if (!metaPath || !fs.existsSync(metaPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch {
    return {};
  }
}

function listRecoverableSessions(tempDirs, activeSessions = new Map()) {
  const dirs = Array.isArray(tempDirs) ? tempDirs : [tempDirs];
  const seenIds = new Set();
  const recoverable = [];

  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.isFile() && ent.name.endsWith('.webm')) {
        const sessionId = ent.name.replace(/\.webm$/, '');
        if (activeSessions.has(sessionId) || seenIds.has(sessionId)) continue;
        const webmPath = path.join(dir, ent.name);
        let st;
        try {
          st = fs.statSync(webmPath);
        } catch {
          continue;
        }
        if (st.size < 4096) continue;
        const metaPath = path.join(dir, `${sessionId}.json`);
        const meta = readMetaSafe(metaPath);
        seenIds.add(sessionId);
        recoverable.push({
          sessionId,
          webmPath,
          metaPath,
          sizeBytes: st.size,
          createdAt: meta.createdAt || st.mtime.toISOString(),
          caseId: meta.caseId || '',
          sourceTitle: meta.sourceTitle || meta.sourceName || 'Screen Recording',
          quality: meta.quality || '1080p',
          layout: 'flat'
        });
      } else if (ent.isDirectory()) {
        const sessionId = ent.name;
        if (activeSessions.has(sessionId) || seenIds.has(sessionId)) continue;
        const sessDir = path.join(dir, sessionId);
        const webmPath = path.join(sessDir, 'capture.webm');
        if (!fs.existsSync(webmPath)) continue;
        let st;
        try {
          st = fs.statSync(webmPath);
        } catch {
          continue;
        }
        if (st.size < 4096) continue;
        const metaPath = path.join(sessDir, 'session.json');
        const meta = readMetaSafe(metaPath);
        seenIds.add(sessionId);
        recoverable.push({
          sessionId,
          webmPath,
          metaPath,
          sizeBytes: st.size,
          createdAt: meta.createdAt || st.mtime.toISOString(),
          caseId: meta.caseId || '',
          sourceTitle: meta.sourceTitle || meta.sourceName || 'Screen Recording',
          quality: meta.quality || '1080p',
          layout: 'nested'
        });
      }
    }
  }
  return recoverable;
}

function resolveTargetDisplay({
  sourceId = '',
  sourceType = '',
  displayId = '',
  displayBounds = null,
  windowBounds = null,
  region = null,
  displays = [],
  primaryDisplay = null,
  getDisplayMatching = null
}) {
  const regionRect =
    sourceType === 'region' && region && typeof region.x === 'number' && typeof region.y === 'number'
      ? region
      : null;
  const rect = windowBounds || regionRect || displayBounds;
  if (rect && typeof rect.x === 'number' && typeof rect.y === 'number' && typeof getDisplayMatching === 'function') {
    const matched = getDisplayMatching({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(1, Math.round(rect.width || 1)),
      height: Math.max(1, Math.round(rect.height || 1))
    });
    if (matched) return matched;
  }

  const resolvedDisplayId = displayId || (region && region.displayId ? String(region.displayId) : '');
  const targetId = resolvedDisplayId ? String(resolvedDisplayId) : sourceId.startsWith('screen:') ? sourceId.split(':')[1] : '';
  if (targetId && Array.isArray(displays)) {
    const byId = displays.find((d) => String(d.id) === targetId);
    if (byId) return byId;
  }

  return primaryDisplay || (Array.isArray(displays) ? displays[0] : null);
}

const CONTROL_BAR_WIDTH_COLLAPSED = 596;
const CONTROL_BAR_WIDTH_EXPANDED = 936;

function computeControlBarBounds(displayObj, width = CONTROL_BAR_WIDTH_COLLAPSED, height = 54) {
  const wa = displayObj && (displayObj.workArea || displayObj.bounds) ? displayObj.workArea || displayObj.bounds : { x: 0, y: 0, width: 1280, height: 800 };
  return {
    x: Math.round(wa.x + (wa.width - width) / 2),
    y: Math.round(wa.y + wa.height - height - 22),
    width,
    height
  };
}

function computeCountdownBounds(displayObj, size = 220) {
  const wa = displayObj && (displayObj.workArea || displayObj.bounds) ? displayObj.workArea || displayObj.bounds : { x: 0, y: 0, width: 1280, height: 800 };
  return {
    x: Math.round(wa.x + (wa.width - size) / 2),
    y: Math.round(wa.y + (wa.height - size) / 2),
    width: size,
    height: size
  };
}

function isNewerVersion(latest, current) {
  const parse = (v) =>
    String(v || '0')
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = parse(latest);
  const b = parse(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

const VALID_RELEASE_TAG_RE = /^v?\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?$/i;

async function checkForUpdates({
  currentVersion,
  platform = process.platform,
  isPortable = false,
  fetchImpl = globalThis.fetch,
  openExternal = null,
  repo = 'smedikon/QuickCast',
  timeoutMs = 8000
} = {}) {
  const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
  const releasesUrl = `https://github.com/${repo}/releases`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `QuickCast/${currentVersion || '2.0.3'}`
      },
      signal: controller.signal
    });
    if (!resp.ok) {
      const rateRemaining =
        resp.headers && typeof resp.headers.get === 'function' ? resp.headers.get('x-ratelimit-remaining') : null;
      let error;
      if (resp.status === 429 || (resp.status === 403 && rateRemaining === '0')) {
        error = `GitHub API rate limit reached (HTTP ${resp.status}). Try again later or open Releases.`;
      } else if (resp.status === 403) {
        error = 'GitHub API returned HTTP 403 (rate limit or access error).';
      } else if (resp.status === 404) {
        error = 'No published release was found on GitHub (HTTP 404).';
      } else {
        error = `GitHub API returned HTTP ${resp.status}.`;
      }
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        releasesUrl,
        error
      };
    }
    const data = await resp.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        releasesUrl,
        error: 'GitHub returned an unexpected update payload.'
      };
    }
    const rawTag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    if (!rawTag || !VALID_RELEASE_TAG_RE.test(rawTag)) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        releasesUrl,
        error: 'GitHub release payload is missing a valid version tag.'
      };
    }
    const latestVersion = rawTag.replace(/^v/i, '');
    const releaseUrl = typeof data.html_url === 'string' && isTrustedRepoPageUrl(data.html_url, repo) ? data.html_url : '';
    const updateAvailable = isNewerVersion(latestVersion, currentVersion);
    const asset = selectUpdateAsset(data.assets, { platform, isPortable, repo });
    const canDirectInstall = Boolean(updateAvailable && asset && asset.downloadUrl);
    const missingPlatformAsset = Boolean(updateAvailable && !canDirectInstall);
    if (updateAvailable && releaseUrl && typeof openExternal === 'function') {
      await openExternal(releaseUrl);
    }
    return {
      ok: true,
      updateAvailable,
      currentVersion,
      latestVersion,
      releaseName: typeof data.name === 'string' ? data.name : '',
      releaseUrl,
      releasesUrl,
      asset,
      canDirectInstall,
      missingPlatformAsset
    };
  } catch (err) {
    let error = 'Network error.';
    if (err && err.name === 'AbortError') {
      error = 'Update check timed out.';
    } else if (err && err.message === 'fetch failed') {
      const code = err.cause && err.cause.code ? `: ${err.cause.code}` : '';
      error = `Could not reach GitHub Releases (network error${code}).`;
    } else if (err && err.message) {
      error = err.message;
    }
    return {
      ok: false,
      updateAvailable: false,
      currentVersion,
      releasesUrl,
      error
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildPermissionsReport({
  platform,
  screenStatus,
  camStatus,
  micStatus,
  preflightOk,
  testCaptureOk,
  screenGrantedAtLaunch,
  axTrusted
}) {
  const systemReportsGranted = screenStatus === 'granted' || preflightOk === true;
  const screenNeedsRelaunch =
    platform === 'darwin' &&
    ((!screenGrantedAtLaunch && systemReportsGranted) || (systemReportsGranted && !testCaptureOk));

  const screenEffectiveGranted = testCaptureOk || (systemReportsGranted && !screenNeedsRelaunch);
  const resolvedScreenStatus = screenEffectiveGranted ? 'granted' : screenStatus;

  return {
    screen: {
      status: resolvedScreenStatus,
      granted: screenEffectiveGranted,
      needsRelaunch: screenNeedsRelaunch,
      preflightOk,
      testCaptureOk
    },
    camera: {
      status: camStatus,
      granted: camStatus === 'granted'
    },
    microphone: {
      status: micStatus,
      granted: micStatus === 'granted'
    },
    accessibility: {
      status: axTrusted ? 'granted' : 'denied',
      granted: Boolean(axTrusted)
    }
  };
}

function computeAnnotatorBounds({ sourceType = 'screen', region = null, displayObj = null } = {}) {
  if (
    sourceType === 'region' &&
    region &&
    typeof region.x === 'number' &&
    typeof region.y === 'number' &&
    region.width > 0 &&
    region.height > 0
  ) {
    return {
      x: Math.round(region.x),
      y: Math.round(region.y),
      width: Math.max(1, Math.round(region.width)),
      height: Math.max(1, Math.round(region.height))
    };
  }
  const b = displayObj && displayObj.bounds ? displayObj.bounds : { x: 0, y: 0, width: 1280, height: 800 };
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.max(1, Math.round(b.width)),
    height: Math.max(1, Math.round(b.height))
  };
}

const HOTKEY_ACTIONS = [
  ['startStop', 'toggle-record'],
  ['pauseResume', 'toggle-pause'],
  ['chapterMarker', 'add-marker'],
  ['toggleDraw', 'toggle-draw'],
  ['guideStartStop', 'toggle-guide']
];

function registerHotkeysWithRegistry(hotkeys, registry, onAction) {
  registry.unregisterAll();
  const conflicts = [];
  const failedAccels = [];
  const normalized = {};
  for (const [key] of HOTKEY_ACTIONS) {
    normalized[key] = String((hotkeys && hotkeys[key]) || '').trim();
  }

  // Reject duplicate accelerators assigned to two different QuickCast actions
  const seen = new Map();
  const dupAccels = [];
  for (const [key] of HOTKEY_ACTIONS) {
    const accel = normalized[key];
    if (!accel) continue;
    const normKey = accel.toLowerCase();
    if (seen.has(normKey)) {
      const firstKey = seen.get(normKey);
      if (!conflicts.includes(firstKey)) conflicts.push(firstKey);
      if (!conflicts.includes(key)) conflicts.push(key);
      if (!dupAccels.includes(accel)) dupAccels.push(accel);
    } else {
      seen.set(normKey, key);
    }
  }
  if (conflicts.length > 0) {
    return {
      ok: false,
      hotkeys: normalized,
      conflicts,
      error: `Shortcut already assigned to another QuickCast action: ${dupAccels.join(', ')}`
    };
  }

  for (const [key, action] of HOTKEY_ACTIONS) {
    const accel = normalized[key];
    if (!accel) continue;
    let ok = false;
    try {
      ok = Boolean(registry.register(accel, () => onAction(action)));
    } catch {
      ok = false;
    }
    if (!ok) {
      conflicts.push(key);
      failedAccels.push(accel);
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      hotkeys: normalized,
      conflicts,
      error: `Shortcut already in use or invalid: ${failedAccels.join(', ')}`
    };
  }
  return { ok: true, hotkeys: normalized, conflicts: [] };
}

async function registerMp4Entry({ filePath, store, ffmpegService, thumbCacheDir, sourceName = 'Imported' }) {
  const stat = fs.statSync(filePath);
  const probe = await ffmpegService.probeMedia(filePath).catch(() => ({
    durationSec: 0,
    width: 0,
    height: 0
  }));
  const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  fs.mkdirSync(thumbCacheDir, { recursive: true });
  const thumbPath = path.join(thumbCacheDir, `${id}.jpg`);
  await ffmpegService.generateThumbnail(filePath, thumbPath).catch(() => null);

  const entry = {
    id,
    filePath,
    fileName: path.basename(filePath),
    caseId: '',
    createdAt: (stat.birthtime && stat.birthtime.getTime() > 0 ? stat.birthtime : stat.mtime).toISOString(),
    durationSec: probe.durationSec || 0,
    sizeBytes: stat.size,
    width: probe.width || 0,
    height: probe.height || 0,
    sourceName,
    sourceTitle: path.basename(filePath, path.extname(filePath)),
    chapters: [],
    thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
  };
  store.upsertRecording(entry);
  return entry;
}

const DATE_FOLDER_RE = /^\d{4}-\d{2}-\d{2}$/;

async function syncLibraryFolder({ store, ffmpegService, thumbCacheDir }) {
  const saveFolder = store.getSettings().saveFolder;
  if (!saveFolder || !fs.existsSync(saveFolder)) {
    return store.listLibrary();
  }
  const existing = store.listLibrary();
  const knownPaths = new Set(existing.map((item) => path.resolve(item.filePath)));

  const candidatePaths = [];
  const entries = fs.readdirSync(saveFolder);
  for (const name of entries) {
    const fullPath = path.resolve(path.join(saveFolder, name));
    let st;
    try {
      st = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (st.isFile()) {
      if (/\.mp4$/i.test(name) && st.size > 0) {
        candidatePaths.push(fullPath);
      }
    } else if (st.isDirectory() && DATE_FOLDER_RE.test(name)) {
      let childEntries;
      try {
        childEntries = fs.readdirSync(fullPath);
      } catch {
        continue;
      }
      for (const childName of childEntries) {
        if (!/\.mp4$/i.test(childName)) continue;
        const childPath = path.resolve(path.join(fullPath, childName));
        try {
          const childStat = fs.statSync(childPath);
          if (childStat.isFile() && childStat.size > 0) {
            candidatePaths.push(childPath);
          }
        } catch {
          // Skip unreadable entries
        }
      }
    }
  }

  for (const fullPath of candidatePaths) {
    if (knownPaths.has(fullPath)) continue;
    try {
      await registerMp4Entry({
        filePath: fullPath,
        store,
        ffmpegService,
        thumbCacheDir,
        sourceName: 'Save Folder'
      });
      knownPaths.add(fullPath);
    } catch {
      // Skip unreadable or incomplete files
    }
  }
  return store.listLibrary();
}

async function importMp4Files({ filePaths = [], store, ffmpegService, thumbCacheDir }) {
  const saveFolder = store.getSettings().saveFolder;
  fs.mkdirSync(saveFolder, { recursive: true });
  const imported = [];
  for (const rawPath of filePaths) {
    if (!rawPath || !/\.mp4$/i.test(rawPath) || !fs.existsSync(rawPath)) continue;
    const srcPath = path.resolve(rawPath);
    const baseName = path.basename(srcPath, path.extname(srcPath));
    const destPath =
      path.dirname(srcPath) === path.resolve(saveFolder)
        ? srcPath
        : store.uniqueFilePath(saveFolder, baseName, '.mp4');

    if (destPath !== srcPath) {
      await fs.promises.copyFile(srcPath, destPath);
    }
    const existing = store.listLibrary().find((i) => path.resolve(i.filePath) === path.resolve(destPath));
    if (existing) {
      imported.push(existing);
      continue;
    }
    const entry = await registerMp4Entry({
      filePath: destPath,
      store,
      ffmpegService,
      thumbCacheDir,
      sourceName: 'Imported'
    });
    imported.push(entry);
  }
  return imported;
}

function formatWindowDisplayName(appName, windowTitle) {
  const app = String(appName || '').trim();
  const title = String(windowTitle || '').trim();
  if (app && title && app.toLowerCase() !== title.toLowerCase()) {
    return `${app} — ${title}`;
  }
  return app || title || 'Window';
}

/**
 * Match native window enumeration (macOS CGWindow / Windows Win32 EnumWindows)
 * against Electron desktopCapturer window sources by canonical window ID (Audit A-PICK-1..4).
 * Falls back cleanly to Electron-only list whenever native enumeration is unavailable or fails.
 */
function mergeNativeWindowsWithDesktopSources({
  nativeWindows = null,
  desktopSources = [],
  ownPid = null,
  ownWindowIds = null
} = {}) {
  const sources = Array.isArray(desktopSources) ? desktopSources : [];
  if (sources.length === 0) return [];

  const dcById = new Map();
  for (const s of sources) {
    if (!s || !s.id) continue;
    const canon = extractCanonicalWindowId(s.id);
    if (canon && !dcById.has(canon)) {
      dcById.set(canon, s);
    }
  }

  const results = [];
  const usedIds = new Set();

  if (Array.isArray(nativeWindows) && nativeWindows.length > 0) {
    for (const nw of nativeWindows) {
      if (!nw || typeof nw !== 'object') continue;
      const winId = extractCanonicalWindowId(nw.windowId != null ? nw.windowId : nw.id);
      if (!winId || usedIds.has(winId)) continue;
      const dc = dcById.get(winId);
      if (!dc) continue;

      const ownerPid = nw.ownerPid != null && Number.isFinite(Number(nw.ownerPid)) ? Number(nw.ownerPid) : null;
      const title = String(nw.title || dc.name || '').trim();
      const ownerName = String(nw.ownerName || nw.processName || '').trim();

      if (
        isQuickCastOwnWindow(
          {
            targetType: 'window',
            sourceId: dc.id,
            windowId: winId,
            ownerPid,
            bundleId: String(nw.bundleId || ''),
            title: title || dc.name,
            name: dc.name
          },
          ownPid,
          ownWindowIds
        )
      ) {
        usedIds.add(winId);
        continue;
      }

      const appName = ownerName || title || 'Application';
      const bounds =
        nw.bounds && Number.isFinite(Number(nw.bounds.width)) && Number.isFinite(Number(nw.bounds.height))
          ? {
              x: Math.round(Number(nw.bounds.x) || 0),
              y: Math.round(Number(nw.bounds.y) || 0),
              width: Math.round(Number(nw.bounds.width) || 0),
              height: Math.round(Number(nw.bounds.height) || 0)
            }
          : Number.isFinite(Number(nw.width)) && Number.isFinite(Number(nw.height))
            ? {
                x: Math.round(Number(nw.x) || 0),
                y: Math.round(Number(nw.y) || 0),
                width: Math.round(Number(nw.width) || 0),
                height: Math.round(Number(nw.height) || 0)
              }
            : null;

      usedIds.add(winId);
      results.push({
        id: dc.id,
        windowId: winId,
        appName,
        windowTitle: title,
        name: formatWindowDisplayName(appName, title),
        ownerName,
        ownerPid,
        bundleId: String(nw.bundleId || ''),
        processName: String(nw.processName || ''),
        bounds,
        physBounds: nw.physBounds || null,
        outerPhysBounds: nw.outerPhysBounds || null,
        shadowInsets: nw.shadowInsets || null,
        display_id: dc.display_id || '',
        thumbnailDataUrl: dc.thumbnailDataUrl || '',
        appIconDataUrl: nw.appIconDataUrl || dc.appIconDataUrl || ''
      });
    }
  }

  // Fallback / safety pass: include any non-QuickCast desktopCapturer window not already matched
  for (const dc of sources) {
    if (!dc || !dc.id) continue;
    const winId = extractCanonicalWindowId(dc.id);
    if (winId && usedIds.has(winId)) continue;
    if (
      isQuickCastOwnWindow(
        { targetType: 'window', sourceId: dc.id, windowId: winId, name: dc.name, title: dc.name },
        ownPid,
        ownWindowIds
      )
    ) {
      continue;
    }
    if (winId) usedIds.add(winId);
    const title = String(dc.name || 'Window').trim() || 'Window';
    results.push({
      id: dc.id,
      windowId: winId,
      appName: title,
      windowTitle: '',
      name: title,
      ownerName: '',
      ownerPid: null,
      bundleId: '',
      processName: '',
      bounds: null,
      physBounds: null,
      outerPhysBounds: null,
      shadowInsets: null,
      display_id: dc.display_id || '',
      thumbnailDataUrl: dc.thumbnailDataUrl || '',
      appIconDataUrl: dc.appIconDataUrl || ''
    });
  }

  return results;
}

module.exports = {
  PERMISSION_SETTINGS_URLS,
  RecordingLifecycleGuard,
  TempSessionManager,
  writeFileAtomic,
  listRecoverableSessions,
  resolveTargetDisplay,
  CONTROL_BAR_WIDTH_COLLAPSED,
  CONTROL_BAR_WIDTH_EXPANDED,
  computeControlBarBounds,
  computeCountdownBounds,
  computeAnnotatorBounds,
  registerHotkeysWithRegistry,
  syncLibraryFolder,
  importMp4Files,
  isNewerVersion,
  checkForUpdates,
  buildPermissionsReport,
  formatWindowDisplayName,
  mergeNativeWindowsWithDesktopSources
};
