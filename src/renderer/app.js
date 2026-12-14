(function () {
  const api = window.quickcast;

  let state = {
    platform: 'darwin',
    version: '2.0.3',
    capabilities: {
      needsPermissionsFlow: true,
      hasMenuBarToggle: true,
      fileManagerLabel: 'Reveal in Finder',
      hardwareEncoderLabel: 'Auto (VideoToolbox)',
      systemAudioHint: 'Uses native macOS system audio capture (or BlackHole if installed).'
    },
    settings: null,
    permissions: null,
    presets: [],
    library: [],
    sources: [],
    displays: [],
    lastSavedEntry: null,
    micMuted: false,
    bubblePreviewActive: false,
    outlinePreviewToggle: false,
    selectedRegion: null,
    systemAudioInfo: { nativeLoopbackSupported: false, virtualDevices: [] }
  };

  function toFileUrl(filePath) {
    if (typeof window !== 'undefined' && typeof window.toFileUrl === 'function') {
      return window.toFileUrl(filePath);
    }
    if (!filePath) return '';
    let normalized = String(filePath).replace(/\\/g, '/');
    if (normalized.startsWith('/')) normalized = normalized.slice(1);
    return `file:///${encodeURI(normalized).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
  }

  let micMeterCtx = null;
  let micMeterStream = null;
  let micMeterRaf = null;
  let toastTimer = null;
  let startStopInFlight = false;
  let stopInFlight = false;

  function showToast(msg, ms = 3400) {
    const bar = document.getElementById('toastBar');
    bar.textContent = msg;
    bar.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => bar.classList.add('hidden'), ms);
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function formatSize(bytes) {
    if (!bytes) return '0 MB';
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${mb.toFixed(1)} MB`;
  }

  const recorder = new RecorderEngine(api);
  const editor = new QuickCastEditor(api, showToast, () => refreshLibrary());
  let guideController = null;

  function buildCurrentOutlineTarget() {
    if (!state.settings || !state.settings.lastUsed) return null;
    const lu = state.settings.lastUsed;
    const chosen = state.sources.find((s) => s.id === lu.sourceId) || state.sources[0];
    if (lu.captureMode === 'region') {
      if (!state.selectedRegion) return null;
      return {
        targetType: 'region',
        region: state.selectedRegion,
        displayId: state.selectedRegion.displayId || (chosen && chosen.display_id) || ''
      };
    }
    if (!chosen) return null;
    return {
      targetType: lu.captureMode === 'window' ? 'window' : 'screen',
      sourceId: chosen.id,
      displayId: chosen.display_id || '',
      ownerPid: chosen.ownerPid != null ? chosen.ownerPid : null,
      title: chosen.windowTitle || chosen.name || ''
    };
  }

  function syncPreviewOutlineButton() {
    const btn = document.getElementById('previewOutlineBtn');
    if (!btn) return;
    const on = Boolean(state.outlinePreviewToggle);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('active', on);
    btn.textContent = on ? 'Hide preview' : 'Preview';
  }

  function setOutlinePreviewToggle(enabled, { notify = true } = {}) {
    const next = Boolean(enabled);
    if (!next) {
      const wasOn = state.outlinePreviewToggle;
      state.outlinePreviewToggle = false;
      syncPreviewOutlineButton();
      if (notify && wasOn && api && typeof api.setCaptureOutlinePreview === 'function') {
        api.setCaptureOutlinePreview({ visible: false, reason: 'toggle' }).catch(() => {});
      }
      return;
    }
    if (recorder.state !== 'idle') {
      state.outlinePreviewToggle = false;
      syncPreviewOutlineButton();
      return;
    }
    const target = buildCurrentOutlineTarget();
    if (!target) {
      state.outlinePreviewToggle = false;
      syncPreviewOutlineButton();
      if (state.settings?.lastUsed?.captureMode === 'region') {
        showToast('Select a region first to preview its outline.');
      }
      return;
    }
    state.outlinePreviewToggle = true;
    syncPreviewOutlineButton();
    if (notify && api && typeof api.setCaptureOutlinePreview === 'function') {
      api.setCaptureOutlinePreview({ visible: true, reason: 'toggle', ...target }).catch(() => {});
    }
  }

  function clearHoverOutlinePreview() {
    if (api && typeof api.setCaptureOutlinePreview === 'function' && recorder.state === 'idle') {
      api.setCaptureOutlinePreview({ visible: false, reason: 'hover' }).catch(() => {});
    }
  }

  function showHoverOutlinePreview(src) {
    if (!src || recorder.state !== 'idle' || !api || typeof api.setCaptureOutlinePreview !== 'function') return;
    const mode = state.settings?.lastUsed?.captureMode || 'screen';
    const targetType = mode === 'window' || String(src.id || '').startsWith('window:') ? 'window' : 'screen';
    api.setCaptureOutlinePreview({
      visible: true,
      reason: 'hover',
      targetType,
      sourceId: src.id,
      displayId: src.display_id || '',
      ownerPid: src.ownerPid != null ? src.ownerPid : null,
      title: src.windowTitle || src.name || ''
    }).catch(() => {});
  }

  // Navigation
  function showView(viewName) {
    const home = document.getElementById('homeView');
    const ed = document.getElementById('editorView');
    const guides = document.getElementById('guidesView');
    const navHome = document.getElementById('navHomeBtn');
    const navEd = document.getElementById('navEditorBtn');
    const navGuides = document.getElementById('navGuidesBtn');

    if (viewName === 'editor') {
      home.classList.add('hidden');
      if (guides) guides.classList.add('hidden');
      ed.classList.remove('hidden');
      navHome.classList.remove('active');
      if (navGuides) navGuides.classList.remove('active');
      navEd.classList.remove('hidden');
      navEd.classList.add('active');
    } else if (viewName === 'guides') {
      if (!ed.classList.contains('hidden') && typeof editor.confirmDiscardUnsaved === 'function') {
        if (!editor.confirmDiscardUnsaved()) return;
      }
      editor.pause();
      home.classList.add('hidden');
      ed.classList.add('hidden');
      if (guides) guides.classList.remove('hidden');
      navHome.classList.remove('active');
      navEd.classList.remove('active');
      if (navGuides) navGuides.classList.add('active');
      if (guideController && typeof guideController.refreshLibrary === 'function') {
        guideController.refreshLibrary().catch(() => {});
      }
    } else {
      if (!ed.classList.contains('hidden') && typeof editor.confirmDiscardUnsaved === 'function') {
        if (!editor.confirmDiscardUnsaved()) return;
      }
      editor.pause();
      ed.classList.add('hidden');
      if (guides) guides.classList.add('hidden');
      home.classList.remove('hidden');
      navEd.classList.remove('active');
      if (navGuides) navGuides.classList.remove('active');
      navHome.classList.add('active');
    }
    if (viewName !== 'home') {
      setOutlinePreviewToggle(false);
    }
  }

  function openInEditor(entry) {
    showView('editor');
    editor.loadRecording(entry);
  }

  function syncPermButtons(reqId, openId, granted) {
    const reqBtn = document.getElementById(reqId);
    const openBtn = document.getElementById(openId);
    if (reqBtn) {
      reqBtn.disabled = Boolean(granted);
      reqBtn.textContent = granted ? 'Granted' : 'Request';
      reqBtn.classList.toggle('btn-primary', !granted);
    }
    if (openBtn) {
      openBtn.classList.toggle('btn-primary', false);
    }
  }

  function resetModalScroll(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal || typeof modal.querySelector !== 'function') return;
    const card = modal.querySelector('.modal-card');
    if (card) card.scrollTop = 0;
  }

  // Permissions rendering
  function renderPermissions(perms) {
    state.permissions = perms;
    const setBadge = (id, granted) => {
      const el = document.getElementById(id);
      el.textContent = granted ? 'Granted' : 'Not Granted';
      el.className = `perm-badge ${granted ? 'granted' : 'missing'}`;
    };
    setBadge('permScreenBadge', perms.screen.granted);
    setBadge('permCameraBadge', perms.camera.granted);
    setBadge('permMicBadge', perms.microphone.granted);

    syncPermButtons('permScreenRequestBtn', 'permScreenOpenBtn', perms.screen.granted);
    syncPermButtons('permCameraRequestBtn', 'permCameraOpenBtn', perms.camera.granted);
    syncPermButtons('permMicRequestBtn', 'permMicOpenBtn', perms.microphone.granted);
    if (perms.accessibility) {
      const axBadge = document.getElementById('permAxBadge');
      if (axBadge) setBadge('permAxBadge', perms.accessibility.granted);
      syncPermButtons('permAxRequestBtn', 'permAxOpenBtn', perms.accessibility.granted);
    }

    const helpBanner = document.getElementById('permScreenHelpBanner');
    if (helpBanner && perms.screen.granted) {
      helpBanner.classList.add('hidden');
    }
    const resetScreenBtn = document.getElementById('permScreenResetBtn');
    if (resetScreenBtn) {
      resetScreenBtn.classList.toggle('hidden', Boolean(perms.screen.granted));
    }

    const relaunchBanner = document.getElementById('relaunchBanner');
    relaunchBanner.classList.toggle('hidden', !perms.screen.needsRelaunch);

    const warnBanner = document.getElementById('permWarningBanner');
    const missing = [];
    if (!perms.screen.granted) missing.push('Screen Recording (required to capture displays/windows)');
    if (!perms.camera.granted) missing.push('Camera (screen-only recording still works)');
    if (!perms.microphone.granted) missing.push('Microphone (recording will have no voice narration)');

    if (missing.length > 0) {
      document.getElementById('permWarningText').textContent =
        `Missing macOS permission(s): ${missing.join('; ')}`;
      warnBanner.classList.remove('hidden');
    } else {
      warnBanner.classList.add('hidden');
    }
  }

  async function refreshPermissions() {
    const perms = await api.getPermissionsStatus();
    renderPermissions(perms);
    return perms;
  }

  // Device enumeration & Mic meter
  async function populateMediaDevices() {
    let devices = [];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      devices = [];
    }

    const mics = devices.filter((d) => d.kind === 'audioinput');
    const cams = devices.filter((d) => d.kind === 'videoinput');
    const virtuals = mics.filter((d) => /blackhole|soundflower|loopback|existential/i.test(d.label || ''));
    state.systemAudioInfo = {
      ...(await api.checkSystemAudioSupport()),
      virtualDevices: virtuals
    };

    const micSel = document.getElementById('micSelect');
    micSel.innerHTML = '';
    if (mics.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No microphone detected (screen-only)';
      micSel.appendChild(opt);
    } else {
      mics.forEach((m, i) => {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `Microphone ${i + 1}`;
        micSel.appendChild(opt);
      });
      if (state.settings.lastUsed.micDeviceId && mics.some((m) => m.deviceId === state.settings.lastUsed.micDeviceId)) {
        micSel.value = state.settings.lastUsed.micDeviceId;
      }
    }

    const camSel = document.getElementById('cameraSelect');
    camSel.innerHTML = '';
    if (cams.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No camera detected';
      camSel.appendChild(opt);
      document.getElementById('cameraToggle').checked = false;
    } else {
      cams.forEach((c, i) => {
        const opt = document.createElement('option');
        opt.value = c.deviceId;
        opt.textContent = c.label || `Camera ${i + 1}`;
        camSel.appendChild(opt);
      });
      if (state.settings.lastUsed.cameraDeviceId && cams.some((c) => c.deviceId === state.settings.lastUsed.cameraDeviceId)) {
        camSel.value = state.settings.lastUsed.cameraDeviceId;
      }
    }

    updateSystemAudioHints();
    startMicMeter();
  }

  function updateSystemAudioHints() {
    const hintEl = document.getElementById('sysAudioHint');
    const setNoteEl = document.getElementById('setComputerAudioNote');
    const info = state.systemAudioInfo || {};
    const caps = state.capabilities || {};

    let text = '';
    if (state.platform === 'win32' || info.mode === 'wasapi') {
      text = caps.systemAudioHint || 'Uses native Windows WASAPI loopback audio (no extra drivers needed).';
    } else if (info.nativeLoopbackSupported) {
      text = 'Uses native macOS system audio capture (or BlackHole if installed).';
    } else if (info.virtualDevices && info.virtualDevices.length > 0) {
      text = `Detected virtual driver: ${info.virtualDevices[0].label}`;
    } else {
      text = 'Native loopback requires macOS 14.2+; install free BlackHole 2ch for older macOS.';
    }
    hintEl.textContent = text;
    if (setNoteEl) setNoteEl.textContent = text;
  }

  async function startMicMeter() {
    stopMicMeter();
    const fill = document.getElementById('micMeterFill');
    const micId = document.getElementById('micSelect').value;
    if (state.micMuted || !state.settings.lastUsed.micEnabled) {
      fill.style.width = '0%';
      return;
    }
    if (!state.permissions || !state.permissions.microphone.granted) {
      fill.style.width = '0%';
      return;
    }

    try {
      micMeterStream = await navigator.mediaDevices.getUserMedia({
        audio: micId ? { deviceId: { exact: micId } } : true,
        video: false
      });
      micMeterCtx = new AudioContext();
      const src = micMeterCtx.createMediaStreamSource(micMeterStream);
      const analyser = micMeterCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!micMeterCtx) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        const pct = Math.min(100, Math.round(rms * 340));
        fill.style.width = `${pct}%`;
        micMeterRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      fill.style.width = '0%';
    }
  }

  function stopMicMeter() {
    if (micMeterRaf) {
      cancelAnimationFrame(micMeterRaf);
      micMeterRaf = null;
    }
    if (micMeterStream) {
      micMeterStream.getTracks().forEach((t) => t.stop());
      micMeterStream = null;
    }
    if (micMeterCtx) {
      micMeterCtx.close().catch(() => {});
      micMeterCtx = null;
    }
  }

  // Sources picker
  async function refreshSources() {
    const mode = state.settings.lastUsed.captureMode || 'screen';
    const types = mode === 'window' ? ['window'] : ['screen'];
    try {
      state.displays = await api.getDisplays();
      state.sources = await api.getDesktopSources({ types });
    } catch {
      state.sources = [];
    }

    const grid = document.getElementById('sourcesGrid');
    const label = document.getElementById('sourcePickerLabel');
    label.textContent =
      mode === 'window'
        ? 'Select application window'
        : state.displays.length > 1
          ? `Select display (${state.displays.length} monitors detected)`
          : 'Display to record (main display by default)';

    grid.innerHTML = '';
    if (state.sources.length === 0) {
      grid.innerHTML =
        '<div class="info-banner" style="grid-column:1/-1;">No capture sources available yet. Check Screen Recording permission in Permissions.</div>';
      return;
    }

    let selectedId = state.settings.lastUsed.sourceId;
    if (!selectedId || !state.sources.some((s) => s.id === selectedId)) {
      if (state.outlinePreviewToggle) {
        setOutlinePreviewToggle(false);
      }
      selectedId = state.sources[0].id;
      await api.updateSettings({
        lastUsed: {
          sourceId: selectedId,
          sourceName: state.sources[0].name
        }
      });
      state.settings.lastUsed.sourceId = selectedId;
      state.settings.lastUsed.sourceName = state.sources[0].name;
    }

    state.sources.forEach((src) => {
      const btn = document.createElement('button');
      btn.className = `source-card ${src.id === selectedId ? 'selected' : ''}`;
      const isWinSource = mode === 'window' || String(src.id || '').startsWith('window:');
      const hasThumb = Boolean(src.thumbnailDataUrl && src.thumbnailDataUrl.length > 24);
      const thumbHtml = hasThumb
        ? `<img class="source-thumb" src="${escapeHtml(src.thumbnailDataUrl)}" alt="">`
        : `<div class="source-thumb source-thumb-empty" aria-hidden="true">${src.appIconDataUrl ? `<img class="source-thumb-icon" src="${escapeHtml(src.appIconDataUrl)}" alt="">` : '<span>No preview</span>'}</div>`;
      if (isWinSource) {
        const primaryLabel = String(src.appName || src.ownerName || src.name || 'Window').trim();
        const rawTitle = String(src.windowTitle || '').trim();
        const secondaryLabel =
          rawTitle && rawTitle.toLowerCase() !== primaryLabel.toLowerCase() ? rawTitle : '';
        const iconHtml = src.appIconDataUrl
          ? `<img class="source-app-icon" src="${escapeHtml(src.appIconDataUrl)}" alt="">`
          : '';
        btn.innerHTML = `
        ${thumbHtml}
        <div class="source-meta">
          ${iconHtml}
          <div class="source-labels">
            <div class="source-app-name" title="${escapeHtml(primaryLabel)}">${escapeHtml(primaryLabel)}</div>
            ${secondaryLabel ? `<div class="source-window-title" title="${escapeHtml(secondaryLabel)}">${escapeHtml(secondaryLabel)}</div>` : ''}
          </div>
        </div>
      `;
      } else {
        btn.innerHTML = `
        ${thumbHtml}
        <div class="source-name" title="${escapeHtml(src.name)}">${escapeHtml(src.name)}</div>
      `;
      }
      btn.addEventListener('mouseenter', () => {
        showHoverOutlinePreview(src);
      });
      btn.addEventListener('mouseleave', () => {
        clearHoverOutlinePreview();
      });
      btn.addEventListener('click', async () => {
        setOutlinePreviewToggle(false);
        clearHoverOutlinePreview();
        state.settings = await api.updateSettings({
          lastUsed: { sourceId: src.id, sourceName: src.name }
        });
        refreshSources();
        updateSummaryText();
      });
      grid.appendChild(btn);
    });
    const chosen = state.sources.find((s) => s.id === selectedId) || state.sources[0];
    if (state.settings.lastUsed.captureMode === 'region') {
      restoreRegionForDisplay(chosen && chosen.display_id);
      syncRegionControls();
    }
    updateSummaryText();
  }

  function getActiveDisplay(explicitDisplayId) {
    const chosen = state.sources.find((s) => s.id === state.settings?.lastUsed?.sourceId) || state.sources[0];
    const targetId = explicitDisplayId || (chosen && chosen.display_id);
    if (targetId != null) {
      const matched = state.displays.find((d) => String(d.id) === String(targetId));
      if (matched) return matched;
    }
    return state.displays.find((d) => d.isPrimary) || state.displays[0] || null;
  }

  function normalizeRegionAgainstDisplays(region, fallbackDisplay) {
    if (!region) return null;
    const geom = typeof window !== 'undefined' ? window.QuickCastRegionGeometry : null;
    if (geom && Array.isArray(state.displays) && state.displays.length > 0) {
      return geom.normalizeRegion(region, state.displays);
    }
    const bounds = (fallbackDisplay && fallbackDisplay.bounds) || { x: 0, y: 0, width: 1920, height: 1080 };
    const maxW = Math.max(64, Math.floor(bounds.width) & ~1);
    const maxH = Math.max(64, Math.floor(bounds.height) & ~1);
    let w = Math.max(64, Math.min(maxW, Math.round(Number(region.width) || 64)));
    let h = Math.max(64, Math.min(maxH, Math.round(Number(region.height) || 64)));
    w = Math.max(64, w & ~1);
    h = Math.max(64, h & ~1);
    const x = Math.max(bounds.x, Math.min(bounds.x + bounds.width - w, Math.round(Number(region.x) ?? bounds.x)));
    const y = Math.max(bounds.y, Math.min(bounds.y + bounds.height - h, Math.round(Number(region.y) ?? bounds.y)));
    return {
      x,
      y,
      width: w,
      height: h,
      displayId: (fallbackDisplay && fallbackDisplay.id) ?? region.displayId ?? null
    };
  }

  function getSavedRegionForDisplay(displayId) {
    const lu = state.settings && state.settings.lastUsed;
    if (!lu) return null;
    const map = lu.regionsByDisplay || {};
    const key = displayId != null ? String(displayId) : '';
    if (key && map[key]) return map[key];
    if (lu.region && (displayId == null || String(lu.region.displayId) === key)) {
      return lu.region;
    }
    return null;
  }

  function restoreRegionForDisplay(displayId) {
    const disp = getActiveDisplay(displayId);
    const saved = getSavedRegionForDisplay(disp ? disp.id : displayId);
    state.selectedRegion = saved ? normalizeRegionAgainstDisplays(saved, disp) : null;
  }

  async function persistRegionForDisplay(rect) {
    const disp = getActiveDisplay(rect && rect.displayId);
    const normalized = normalizeRegionAgainstDisplays(rect, disp);
    state.selectedRegion = normalized;
    if (!normalized || typeof api.updateSettings !== 'function') return normalized;
    const prevMap = (state.settings && state.settings.lastUsed && state.settings.lastUsed.regionsByDisplay) || {};
    const nextMap = { ...prevMap };
    if (normalized.displayId != null) {
      nextMap[String(normalized.displayId)] = normalized;
    }
    state.settings = await api.updateSettings({
      lastUsed: {
        region: normalized,
        regionsByDisplay: nextMap
      }
    });
    return normalized;
  }

  function syncRegionControls() {
    const lu = state.settings && state.settings.lastUsed;
    const regionRow = document.getElementById('regionSummaryRow');
    const regionText = document.getElementById('regionSummaryText');
    const xEl = document.getElementById('regionXInput');
    const yEl = document.getElementById('regionYInput');
    const wEl = document.getElementById('regionWInput');
    const hEl = document.getElementById('regionHInput');
    if (regionRow) {
      regionRow.classList.toggle('hidden', !lu || lu.captureMode !== 'region');
    }
    const r = state.selectedRegion;
    if (xEl) xEl.value = r ? String(r.x) : '';
    if (yEl) yEl.value = r ? String(r.y) : '';
    if (wEl) wEl.value = r ? String(r.width) : '';
    if (hEl) hEl.value = r ? String(r.height) : '';
    if (regionText) {
      if (!r) {
        regionText.textContent = 'No region selected';
      } else {
        const spanCount = Array.isArray(r.displayIds) ? r.displayIds.length : 1;
        regionText.textContent = spanCount > 1 ? `${r.width} × ${r.height} (${spanCount} displays)` : `${r.width} × ${r.height}`;
      }
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateSummaryText() {
    const lu = state.settings.lastUsed;
    const modeLabel =
      lu.captureMode === 'region'
        ? state.selectedRegion
          ? `Region (${state.selectedRegion.width}×${state.selectedRegion.height})`
          : 'Region'
        : lu.captureMode === 'window'
          ? 'Window'
          : 'Full screen';
    const fpsLabel = `${state.settings.fps === 60 ? 60 : 30} fps`;
    const camLabel = lu.cameraEnabled ? `Cam (${state.settings.bubbleSize})` : 'No cam';
    const micLabel = state.micMuted ? 'Mic muted' : lu.micEnabled ? 'Mic on' : 'Mic off';
    const parts = [modeLabel, lu.quality, fpsLabel, camLabel, micLabel];
    if (lu.computerAudio) parts.push('Computer audio');
    const el = document.getElementById('activeSummaryText');
    el.innerHTML = parts.map((p) => `<span class="summary-chip">${escapeHtml(p)}</span>`).join('');
  }

  function formatAccelerator(acc) {
    if (!acc) return '—';
    if (state.platform === 'win32') {
      return String(acc)
        .replace(/CommandOrControl\+|CmdOrCtrl\+|Command\+|Cmd\+|Control\+|Ctrl\+/gi, 'Ctrl+')
        .replace(/Shift\+/gi, 'Shift+')
        .replace(/Alt\+|Option\+/gi, 'Alt+');
    }
    return String(acc)
      .replace(/CommandOrControl\+|CmdOrCtrl\+|Command\+|Cmd\+/gi, '⌘')
      .replace(/Shift\+/gi, '⇧')
      .replace(/Alt\+|Option\+/gi, '⌥')
      .replace(/Control\+|Ctrl\+/gi, '⌃')
      .replace(/\+/g, '');
  }

  function syncHotkeyLabels() {
    const hk = (state.settings && state.settings.hotkeys) || {
      startStop: 'CommandOrControl+Shift+R',
      pauseResume: 'CommandOrControl+Shift+P',
      chapterMarker: 'CommandOrControl+Shift+M',
      toggleDraw: 'CommandOrControl+Shift+D'
    };
    const startSym = formatAccelerator(hk.startStop);
    const pauseSym = formatAccelerator(hk.pauseResume);
    const markerSym = formatAccelerator(hk.chapterMarker);
    const drawSym = formatAccelerator(hk.toggleDraw || 'CommandOrControl+Shift+D');
    const guideSym = formatAccelerator(hk.guideStartStop || 'CommandOrControl+Shift+G');

    const kbdCap = typeof document.querySelector === 'function' ? document.querySelector('#bigRecordBtn .kbd-cap') : null;
    if (kbdCap) kbdCap.textContent = startSym;
    const legendItems = typeof document.querySelectorAll === 'function' ? document.querySelectorAll('.hotkey-legend .hotkey-item kbd') : [];
    if (legendItems[0]) legendItems[0].textContent = startSym;
    if (legendItems[1]) legendItems[1].textContent = pauseSym;
    if (legendItems[2]) legendItems[2].textContent = markerSym;
    if (legendItems[3]) legendItems[3].textContent = drawSym;

    const homePauseBtn = document.getElementById('homePauseBtn');
    if (homePauseBtn) {
      homePauseBtn.textContent = recorder.state === 'paused' ? `Resume (${pauseSym})` : `Pause (${pauseSym})`;
    }
    const homeMarkerBtn = document.getElementById('homeMarkerBtn');
    if (homeMarkerBtn) homeMarkerBtn.textContent = `+ Marker (${markerSym})`;

    if (typeof document.querySelectorAll === 'function') {
      const displayMap = {
        startStop: startSym,
        pauseResume: pauseSym,
        chapterMarker: markerSym,
        toggleDraw: drawSym,
        guideStartStop: guideSym
      };
      document.querySelectorAll('[data-hotkey-display]').forEach((el) => {
        const key = el.getAttribute && el.getAttribute('data-hotkey-display');
        if (key && displayMap[key]) el.textContent = displayMap[key];
      });
    }

    const btnMap = {
      startStop: document.getElementById('hotkeyStartStopBtn'),
      pauseResume: document.getElementById('hotkeyPauseResumeBtn'),
      chapterMarker: document.getElementById('hotkeyChapterMarkerBtn'),
      toggleDraw: document.getElementById('hkDrawBtn'),
      guideStartStop: document.getElementById('hotkeyGuideStartStopBtn')
    };
    if (btnMap.startStop) btnMap.startStop.textContent = startSym;
    if (btnMap.pauseResume) btnMap.pauseResume.textContent = pauseSym;
    if (btnMap.chapterMarker) btnMap.chapterMarker.textContent = markerSym;
    if (btnMap.toggleDraw) btnMap.toggleDraw.textContent = drawSym;
    if (btnMap.guideStartStop) btnMap.guideStartStop.textContent = guideSym;
  }

  function applyCapabilitiesUI(boot) {
    const caps = state.capabilities || {};
    const btnOpenPerm = document.getElementById('btnOpenPermissions');
    if (btnOpenPerm) btnOpenPerm.classList.toggle('hidden', !caps.needsPermissionsFlow);
    const setOpenPerm = document.getElementById('setOpenPermissionsBtn');
    if (setOpenPerm) setOpenPerm.classList.toggle('hidden', !caps.needsPermissionsFlow);
    if (!caps.needsPermissionsFlow) {
      const permBanner = document.getElementById('permWarningBanner');
      if (permBanner) permBanner.classList.add('hidden');
      const permModal = document.getElementById('permissionsModal');
      if (permModal) permModal.classList.add('hidden');
    }

    const menuBarGroup = document.getElementById('menuBarFieldGroup');
    if (menuBarGroup) menuBarGroup.classList.toggle('hidden', !caps.hasMenuBarToggle);

    const fileLabel = caps.fileManagerLabel || (state.platform === 'win32' ? 'Open folder' : 'Reveal in Finder');
    ['postRevealBtn', 'edRevealBtn', 'edExportRevealBtn'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = fileLabel;
    });

    const autoOpt = typeof document.querySelector === 'function'
      ? document.querySelector('#setEncoderMode option[value="auto"]')
      : null;
    if (autoOpt && caps.hardwareEncoderLabel) {
      autoOpt.textContent = caps.hardwareEncoderLabel;
    }

    if (boot && boot.version) {
      const verEl = document.getElementById('settingsVersionLabel');
      if (verEl) verEl.textContent = `QuickCast v${boot.version}`;
    }
  }

  function updateFilenamePreview() {
    const preview = document.getElementById('filenamePreview');
    const caseInput = document.getElementById('caseIdInput');
    if (!preview || !caseInput) return;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateFolder = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const stamp = `${dateFolder} ${pad(now.getHours())}${pad(now.getMinutes())}`;
    const caseId = caseInput.value.trim();
    const fileName = caseId ? `${caseId} - QuickCast ${stamp}.mp4` : `QuickCast ${stamp}.mp4`;
    const useDateFolders = Boolean(state.settings && state.settings.organizeByDateFolders);
    preview.textContent = useDateFolders ? `${dateFolder}/${fileName}` : fileName;
  }

  function syncWelcomeBanner() {
    const banner = document.getElementById('welcomeBanner');
    const folderEl = document.getElementById('welcomeFolderPath');
    if (!banner) return;
    if (folderEl && state.settings) folderEl.textContent = state.settings.saveFolder || '';
    banner.classList.toggle('hidden', Boolean(state.settings && state.settings.welcomeDismissed));
  }

  function syncHomeControlsFromSettings() {
    const s = state.settings;
    const lu = s.lastUsed;
    const fps = s.fps === 60 ? 60 : 30;

    document.getElementById('caseIdInput').value = lu.caseId || '';
    updateFilenamePreview();
    syncWelcomeBanner();

    document.querySelectorAll('#captureModeSeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === lu.captureMode);
    });
    document.querySelectorAll('#qualitySeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.quality === lu.quality);
    });
    document.querySelectorAll('#fpsSeg button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.fps) === fps);
    });
    const specFpsTag = document.getElementById('specFpsTag');
    if (specFpsTag) specFpsTag.textContent = `${fps} fps`;

    if (lu.captureMode === 'region' && !state.selectedRegion) {
      restoreRegionForDisplay();
    }
    syncRegionControls();

    document.querySelectorAll('#bubbleSizeSeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.size === s.bubbleSize);
    });

    document.getElementById('cameraToggle').checked = Boolean(lu.cameraEnabled);
    document.getElementById('bubbleCornerSelect').value = s.bubbleCorner || 'bottom-right';
    document.getElementById('bubbleMirrorBtn').textContent = `Mirror: ${s.bubbleMirrored ? 'On' : 'Off'}`;
    document.getElementById('computerAudioToggle').checked = Boolean(lu.computerAudio);
    document.getElementById('countdownToggle').checked = Boolean(lu.countdown);
    document.getElementById('clickRingToggle').checked = Boolean(lu.clickHighlight);
    document.getElementById('keystrokeToggle').checked = Boolean(lu.keystrokeOverlay);
    document.getElementById('emptySaveFolder').textContent = s.saveFolder;
    syncHotkeyLabels();
    updateSummaryText();
  }

  function renderPresets() {
    const grid = document.getElementById('presetsGrid');
    grid.innerHTML = '';
    const activeId = state.settings.lastUsed.presetId;

    state.presets.forEach((p) => {
      const card = document.createElement('div');
      card.className = `preset-card ${p.id === activeId ? 'active' : ''}`;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.innerHTML = `
        <div class="preset-head">
          <div class="preset-title">${escapeHtml(p.name)}</div>
        </div>
        <div class="preset-desc">${escapeHtml(p.description)}</div>
      `;
      if (!p.builtin) {
        const del = document.createElement('button');
        del.className = 'preset-delete btn-sm btn-icon btn-quiet';
        del.setAttribute('aria-label', `Delete custom preset ${p.name}`);
        del.title = 'Delete custom preset';
        del.innerHTML = `<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
        del.addEventListener('click', async (e) => {
          e.stopPropagation();
          state.presets = await api.deleteCustomPreset(p.id);
          renderPresets();
        });
        card.appendChild(del);
      }

      const activatePreset = async () => {
        setOutlinePreviewToggle(false);
        const ps = { ...p.settings };
        // Bug report preset turns computer audio on where available
        if (p.id === 'bug-report' && !state.systemAudioInfo.nativeLoopbackSupported && state.systemAudioInfo.virtualDevices.length === 0) {
          ps.computerAudio = false;
          showToast('Bug report preset applied (computer audio unavailable on this macOS setup; mic enabled).');
        }
        state.settings = await api.updateSettings({
          lastUsed: {
            presetId: p.id,
            ...ps,
            sourceId: '' // allow source picker to select appropriate display/window for the mode
          }
        });
        syncHomeControlsFromSettings();
        renderPresets();
        await refreshSources();
      };
      card.addEventListener('click', activatePreset);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activatePreset();
        }
      });

      grid.appendChild(card);
    });
  }

  async function refreshLibrary() {
    if (typeof api.syncLibraryFolder === 'function') {
      state.library = await api.syncLibraryFolder();
    } else {
      state.library = await api.listLibrary();
    }
    renderLibrary();
  }

  function renderLibrary() {
    const q = (document.getElementById('librarySearchInput').value || '').trim().toLowerCase();
    const filtered = state.library.filter((item) => {
      if (!q) return true;
      return (
        (item.fileName || '').toLowerCase().includes(q) ||
        (item.caseId || '').toLowerCase().includes(q) ||
        (item.sourceTitle || '').toLowerCase().includes(q)
      );
    });

    const grid = document.getElementById('libraryGrid');
    const empty = document.getElementById('libraryEmpty');
    const searchEmpty = document.getElementById('librarySearchEmpty');
    grid.innerHTML = '';

    if (filtered.length === 0) {
      if (q && state.library.length > 0) {
        empty.classList.add('hidden');
        searchEmpty.classList.remove('hidden');
      } else {
        searchEmpty.classList.add('hidden');
        empty.classList.remove('hidden');
      }
      return;
    }
    empty.classList.add('hidden');
    searchEmpty.classList.add('hidden');

    filtered.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'lib-card';

      const thumbUrl = item.thumbnailPath ? toFileUrl(item.thumbnailPath) : '';
      const dateStr = new Date(item.createdAt).toLocaleString();
      const revealBtnLabel = state.platform === 'win32' ? 'Folder' : 'Finder';
      const explorerOrFinder = state.platform === 'win32' ? 'Explorer' : 'Finder';

      card.innerHTML = `
        <button class="lib-thumb-wrap" type="button" aria-label="Open ${escapeHtml(item.fileName)} in Editor">
          ${thumbUrl ? `<img src="${thumbUrl}" alt="${escapeHtml(item.fileName)}">` : ''}
          <span class="lib-duration-badge">${formatDuration(item.durationSec)}</span>
        </button>
        <div class="lib-body">
          <div class="lib-title">${escapeHtml(item.fileName)}</div>
          ${item.caseId ? `<div><span class="case-pill">Case ${escapeHtml(item.caseId)}</span></div>` : ''}
          <div class="lib-meta">
            <span>${formatSize(item.sizeBytes)} / ${item.width || 0}×${item.height || 0}</span>
            <span>${escapeHtml(dateStr)}</span>
          </div>
          <div class="lib-actions">
            <button class="btn-sm btn-primary act-edit">Edit</button>
            <button class="btn-sm act-copy-file">Copy file</button>
            <button class="btn-sm act-copy-path">Copy path</button>
            <button class="btn-sm act-reveal">${revealBtnLabel}</button>
            <button class="btn-sm act-rename">Rename</button>
            <button class="btn-sm btn-danger-outline act-delete">Delete</button>
          </div>
        </div>
      `;

      card.querySelector('.lib-thumb-wrap').addEventListener('click', () => openInEditor(item));
      card.querySelector('.act-edit').addEventListener('click', () => openInEditor(item));
      card.querySelector('.act-copy-file').addEventListener('click', async () => {
        await api.copyVideoFile(item.filePath);
        showToast(`Video file copied — paste directly into chat, email, or ${explorerOrFinder}.`);
      });
      card.querySelector('.act-copy-path').addEventListener('click', async () => {
        await api.copyFilePath(item.filePath);
        showToast('File path copied.');
      });
      card.querySelector('.act-reveal').addEventListener('click', () => api.revealInFinder(item.filePath));
      card.querySelector('.act-rename').addEventListener('click', async () => {
        const curBase = item.fileName.replace(/\.mp4$/i, '');
        const nextName = window.prompt('Rename recording:', curBase);
        if (!nextName || nextName.trim() === curBase) return;
        const isOpenInEditor = editor.recording && editor.recording.id === item.id;
        const snap = isOpenInEditor ? editor.releaseMediaHandle() : null;
        try {
          const updated = await api.renameRecording(item.id, nextName.trim(), item.caseId);
          if (isOpenInEditor) {
            editor.reloadAfterRename(updated, snap.prevTime, snap.wasPlaying);
          }
          await refreshLibrary();
          showToast('Recording renamed.');
        } catch (err) {
          if (isOpenInEditor) {
            editor.reloadAfterRename(item, snap.prevTime, false);
          }
          showToast(err.message);
        }
      });
      card.querySelector('.act-delete').addEventListener('click', async () => {
        if (!window.confirm(`Delete "${item.fileName}" permanently?`)) return;
        const isOpenInEditor = editor.recording && editor.recording.id === item.id;
        if (isOpenInEditor) {
          editor.releaseMediaHandle();
        }
        await api.deleteRecording(item.id);
        if (isOpenInEditor) {
          editor.clearRecording();
          document.getElementById('navEditorBtn').classList.add('hidden');
        }
        await refreshLibrary();
        showToast('Recording deleted.');
      });

      grid.appendChild(card);
    });
  }

  // Recording flow
  async function startOrStopRecording() {
    if (startStopInFlight) return;
    if (recorder.state === 'recording' || recorder.state === 'paused') {
      await handleStopRecording();
      return;
    }
    if (recorder.state !== 'idle') return;

    startStopInFlight = true;
    try {
      const perms = await refreshPermissions();
      if (!perms.screen.granted) {
        setOutlinePreviewToggle(false);
        document.getElementById('permissionsModal').classList.remove('hidden');
        showToast('Screen Recording permission is required to capture video.');
        return;
      }

      const lu = state.settings.lastUsed;
      if (!lu.sourceId) {
        await refreshSources();
      }
      const chosen = state.sources.find((s) => s.id === state.settings.lastUsed.sourceId) || state.sources[0];
      if (!chosen) {
        showToast('No screen or window source selected.');
        return;
      }

      let screenSources = state.sources.filter((s) => s && typeof s.id === 'string' && s.id.startsWith('screen:'));
      if (lu.captureMode === 'region') {
        if (typeof api.getDisplays === 'function') {
          state.displays = await api.getDisplays();
        }
        if (screenSources.length === 0 && typeof api.getDesktopSources === 'function') {
          screenSources = await api.getDesktopSources({ types: ['screen'] });
        }
        const geom = typeof window !== 'undefined' ? window.QuickCastRegionGeometry : null;
        let regionInvalid = !state.selectedRegion;
        let wasDisconnected = false;
        if (!regionInvalid && geom && Array.isArray(state.displays) && state.displays.length > 0) {
          const reconciled = geom.reconcileRegionAfterDisplayChange(state.selectedRegion, state.displays);
          if (reconciled.action === 'reset') {
            regionInvalid = true;
            wasDisconnected = true;
            state.selectedRegion = null;
            syncRegionControls();
          } else if (reconciled.action === 'adjusted' && reconciled.region) {
            state.selectedRegion = reconciled.region;
            syncRegionControls();
          }
        }
        if (regionInvalid) {
          if (wasDisconnected) {
            showToast('Selected display disconnected — select a new region.');
          }
          const picked = await pickCaptureRegion(chosen.display_id);
          if (!picked) {
            showToast('Region selection cancelled.');
            return;
          }
        }
      }

      editor.pause();
      document.getElementById('audioWarningBanner').classList.add('hidden');
      stopMicMeter();
      try {
        await recorder.start({
          captureMode: lu.captureMode,
          sourceId: chosen.id,
          sourceName: chosen.name,
          displayId: (state.selectedRegion && state.selectedRegion.displayId) || chosen.display_id,
          region: lu.captureMode === 'region' ? state.selectedRegion : null,
          screenSources,
          quality: lu.quality,
          fps: state.settings.fps === 60 ? 60 : 30,
          caseId: document.getElementById('caseIdInput').value.trim(),
          cameraEnabled: Boolean(lu.cameraEnabled) && perms.camera.granted,
          cameraVisible: state.settings.bubbleVisible !== false,
          cameraDeviceId: document.getElementById('cameraSelect').value,
          micEnabled: Boolean(lu.micEnabled) && perms.microphone.granted,
          micDeviceId: document.getElementById('micSelect').value,
          micMuted: state.micMuted,
          computerAudio: Boolean(lu.computerAudio),
          countdown: Boolean(lu.countdown),
          clickHighlight: Boolean(lu.clickHighlight),
          keystrokeOverlay: Boolean(lu.keystrokeOverlay)
        });
      } catch (err) {
        showToast(`Could not start recording: ${err.message}`);
        await api.setRecordingState({ status: 'idle' });
        startMicMeter();
      }
    } finally {
      startStopInFlight = false;
    }
  }

  async function handleStopRecording() {
    if (stopInFlight) return;
    stopInFlight = true;
    try {
      showToast('Finalizing MP4 recording...');
      const entry = await recorder.stop();
      startMicMeter();
      if (!entry) return;

      state.lastSavedEntry = entry;
      document.getElementById('postRecordTitle').textContent = `Saved: ${entry.fileName}`;
      document.getElementById('postRecordSub').textContent =
        `${formatDuration(entry.durationSec)} / ${formatSize(entry.sizeBytes)} / ${entry.width}×${entry.height}`;
      document.getElementById('postRecordBanner').classList.remove('hidden');

      await refreshLibrary();
      openInEditor(entry);
      showToast('Recording saved as MP4.');
    } catch (err) {
      showToast(`Error finalizing recording: ${err.message}`);
      startMicMeter();
    } finally {
      stopInFlight = false;
    }
  }

  recorder.onStateChange = (st) => {
    const bigBtn = document.getElementById('bigRecordBtn');
    const bigLabel = document.getElementById('bigRecordLabel');
    const bigIcon = document.getElementById('bigRecordIcon');
    const aperture = document.getElementById('tallyAperture');
    const liveRow = document.getElementById('liveControlsRow');
    const stateLbl = document.getElementById('liveStateLabel');
    const pauseBtn = document.getElementById('homePauseBtn');
    const timerEl = document.getElementById('liveTimerText');

    const recProgress = document.getElementById('recordingProgressCard');
    const recProgressFill = document.getElementById('recordingProgressFill');
    const recProgressPct = document.getElementById('recordingProgressPct');

    const active = st === 'recording' || st === 'paused';
    if (st && st !== 'idle') {
      setOutlinePreviewToggle(false, { notify: false });
    }
    bigBtn.classList.toggle('is-recording', active);
    bigBtn.disabled = st === 'countdown' || st === 'finalizing';
    liveRow.classList.toggle('hidden', !active);
    aperture.setAttribute('data-state', st || 'idle');

    if (st === 'finalizing') {
      recProgress.classList.remove('hidden');
      recProgressFill.style.width = '0%';
      recProgressPct.textContent = '0%';
    } else {
      recProgress.classList.add('hidden');
    }

    if (st === 'countdown') {
      bigLabel.textContent = 'Starting...';
      stateLbl.textContent = 'Countdown';
    } else if (st === 'recording') {
      bigLabel.textContent = 'Stop recording';
      bigIcon.innerHTML = '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>';
      stateLbl.textContent = 'Recording';
      const pauseSym = formatAccelerator((state.settings && state.settings.hotkeys && state.settings.hotkeys.pauseResume) || 'CommandOrControl+Shift+P');
      pauseBtn.textContent = `Pause (${pauseSym})`;
    } else if (st === 'paused') {
      bigLabel.textContent = 'Stop recording';
      bigIcon.innerHTML = '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>';
      stateLbl.textContent = 'Paused';
      const pauseSym = formatAccelerator((state.settings && state.settings.hotkeys && state.settings.hotkeys.pauseResume) || 'CommandOrControl+Shift+P');
      pauseBtn.textContent = `Resume (${pauseSym})`;
    } else if (st === 'finalizing') {
      bigLabel.textContent = 'Saving MP4...';
      stateLbl.textContent = 'Encoding MP4';
    } else {
      bigLabel.textContent = 'Start recording';
      bigIcon.innerHTML = '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2.4" fill="currentColor" stroke="none"/>';
      stateLbl.textContent = 'Ready';
      timerEl.textContent = '00:00';
    }
  };

  recorder.onElapsed = (sec) => {
    document.getElementById('liveTimerText').textContent = formatDuration(sec);
  };

  recorder.onNotice = (msg) => showToast(msg, 4500);
  recorder.onAudioWarning = (msg) => {
    document.getElementById('audioWarningText').textContent = msg;
    document.getElementById('audioWarningBanner').classList.remove('hidden');
    showToast(msg, 6000);
  };
  recorder.onAutoStop = () => handleStopRecording();

  // 3-second mic/camera self-test
  async function runSelfTest() {
    const runBtn = document.getElementById('selfTestRunBtn');
    const statusEl = document.getElementById('selfTestStatus');
    const meterEl = document.getElementById('selfTestMeter');
    const vidEl = document.getElementById('selfTestVideo');

    runBtn.disabled = true;
    vidEl.srcObject = null;
    vidEl.src = '';
    vidEl.controls = false;
    statusEl.textContent = 'Recording 3s test...';

    let stream = null;
    let ctx = null;
    let raf = null;

    try {
      const micId = document.getElementById('micSelect').value;
      const camId = document.getElementById('cameraSelect').value;
      const hasCam = state.permissions.camera.granted && camId;
      const hasMic = state.permissions.microphone.granted;

      if (!hasCam && !hasMic) {
        statusEl.textContent = 'Grant Camera or Microphone permission first.';
        runBtn.disabled = false;
        return;
      }

      stream = await navigator.mediaDevices.getUserMedia({
        video: hasCam ? { deviceId: { exact: camId }, width: { ideal: 640 }, height: { ideal: 360 } } : false,
        audio: hasMic ? (micId ? { deviceId: { exact: micId } } : true) : false
      });

      vidEl.srcObject = stream;
      vidEl.muted = true;
      await vidEl.play().catch(() => {});

      if (hasMic) {
        ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          if (!ctx) return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i += 1) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          meterEl.style.width = `${Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 340))}%`;
          raf = requestAnimationFrame(loop);
        };
        loop();
      }

      const chunks = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      await new Promise((resolve) => {
        mr.onstop = resolve;
        mr.start();
        setTimeout(() => mr.stop(), 3000);
      });

      if (raf) cancelAnimationFrame(raf);
      if (ctx) await ctx.close().catch(() => {});
      ctx = null;
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      meterEl.style.width = '0%';

      const blob = new Blob(chunks, { type: mr.mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      vidEl.srcObject = null;
      vidEl.src = url;
      vidEl.muted = false;
      vidEl.controls = true;
      statusEl.textContent = 'Playing back your 3s test clip...';
      await vidEl.play().catch(() => {});
      vidEl.onended = () => {
        statusEl.textContent = 'Self-test complete.';
      };
    } catch (err) {
      statusEl.textContent = `Self-test failed: ${err.message}`;
    } finally {
      if (raf) cancelAnimationFrame(raf);
      if (ctx) ctx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
      runBtn.disabled = false;
    }
  }

  // Crash recovery check
  async function checkRecovery() {
    const items = await api.checkRecoverableRecordings();
    if (!items || items.length === 0) return;
    const modal = document.getElementById('recoveryModal');
    const list = document.getElementById('recoveryList');
    list.innerHTML = '';

    items.forEach((it) => {
      const row = document.createElement('div');
      row.className = 'perm-row';
      row.innerHTML = `
        <div>
          <div style="font-weight:600;">${escapeHtml(it.sourceTitle || 'Unfinished Recording')}</div>
          <div class="helper-text mono-readout">
            ${new Date(it.createdAt).toLocaleString()} / ${formatSize(it.sizeBytes)}${it.caseId ? ` / Case ${escapeHtml(it.caseId)}` : ''}
          </div>
        </div>
        <div class="row-inline">
          <button class="btn-sm btn-discard">Discard</button>
          <button class="btn-sm btn-primary btn-recover">Recover MP4</button>
        </div>
      `;
      row.querySelector('.btn-recover').addEventListener('click', async (e) => {
        e.target.disabled = true;
        e.target.textContent = 'Recovering...';
        try {
          const entry = await api.recoverRecording(it.sessionId);
          row.remove();
          await refreshLibrary();
          openInEditor(entry);
          showToast('Recovered unfinished recording into MP4.');
          if (list.children.length === 0) modal.classList.add('hidden');
        } catch (err) {
          showToast(`Recovery failed: ${err.message}`);
          e.target.disabled = false;
          e.target.textContent = 'Recover MP4';
        }
      });
      row.querySelector('.btn-discard').addEventListener('click', async () => {
        await api.discardRecovery(it.sessionId);
        row.remove();
        if (list.children.length === 0) modal.classList.add('hidden');
      });
      list.appendChild(row);
    });

    modal.classList.remove('hidden');
    setOutlinePreviewToggle(false);
  }

  async function pickCaptureRegion(displayId) {
    if (typeof api.selectRegion !== 'function') return null;
    setOutlinePreviewToggle(false);
    clearHoverOutlinePreview();
    const disp = getActiveDisplay(displayId);
    const targetDisplayId = displayId || (disp && disp.id) || null;
    const initialRegion =
      (state.selectedRegion && (targetDisplayId == null || String(state.selectedRegion.displayId) === String(targetDisplayId)))
        ? state.selectedRegion
        : getSavedRegionForDisplay(targetDisplayId);
    const rect = await api.selectRegion({ displayId: targetDisplayId, initialRegion });
    if (rect && rect.width >= 16 && rect.height >= 16) {
      const saved = await persistRegionForDisplay({
        ...rect,
        displayId: rect.displayId ?? targetDisplayId
      });
      syncHomeControlsFromSettings();
      return saved;
    }
    return null;
  }

  function openSettingsModal() {
    editor.pause();
    const s = state.settings;
    document.getElementById('setSaveFolderInput').value = s.saveFolder;
    document.getElementById('setDefaultQuality').value = s.defaultQuality || '1080p';
    const fpsSel = document.getElementById('setDefaultFpsSelect');
    if (fpsSel) fpsSel.value = String(s.fps === 60 ? 60 : 30);
    const encSel = document.getElementById('setEncoderMode');
    if (encSel) encSel.value = s.encoderMode || 'auto';
    const silInput = document.getElementById('setSilenceThresholdInput');
    if (silInput) silInput.value = String(s.silenceThresholdSec || 1.5);
    document.getElementById('setBubbleSize').value = s.bubbleSize || 'M';
    document.getElementById('setBubbleCorner').value = s.bubbleCorner || 'bottom-right';
    document.getElementById('setMenuBarToggle').checked = Boolean(s.menuBarIcon);
    document.getElementById('setCountdownToggle').checked = Boolean(s.countdown);
    document.getElementById('setComputerAudioToggle').checked = Boolean(s.computerAudioDefault);
    const dateFoldersToggle = document.getElementById('setDateFoldersToggle');
    if (dateFoldersToggle) dateFoldersToggle.checked = Boolean(s.organizeByDateFolders);
    const errNote = document.getElementById('hotkeysErrorNote');
    if (errNote) errNote.classList.add('hidden');
    syncHotkeyLabels();
    updateSystemAudioHints();
    if (guideController && typeof guideController.syncSettingsUI === 'function') {
      guideController.syncSettingsUI().catch(() => {});
    }
    document.getElementById('settingsModal').classList.remove('hidden');
    resetModalScroll('settingsModal');
    setOutlinePreviewToggle(false);
  }

  function wireUIEvents() {
    document.getElementById('navHomeBtn').addEventListener('click', () => showView('home'));
    document.getElementById('navEditorBtn').addEventListener('click', () => showView('editor'));
    const navGuidesBtn = document.getElementById('navGuidesBtn');
    if (navGuidesBtn) navGuidesBtn.addEventListener('click', () => showView('guides'));
    document.getElementById('edBackBtn').addEventListener('click', () => showView('home'));

    document.getElementById('bigRecordBtn').addEventListener('click', startOrStopRecording);
    document.getElementById('homePauseBtn').addEventListener('click', () => recorder.togglePause());
    document.getElementById('homeMarkerBtn').addEventListener('click', () => {
      const m = recorder.addChapterMarker();
      if (m) showToast(`Added "${m.title}" at ${m.timeSec.toFixed(1)}s`);
    });

    const caseInput = document.getElementById('caseIdInput');
    caseInput.addEventListener('input', updateFilenamePreview);
    caseInput.addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { caseId: e.target.value.trim() } });
      updateFilenamePreview();
    });

    const dismissWelcomeBtn = document.getElementById('dismissWelcomeBtn');
    if (dismissWelcomeBtn) {
      dismissWelcomeBtn.addEventListener('click', async () => {
        state.settings = await api.updateSettings({ welcomeDismissed: true });
        syncWelcomeBanner();
      });
    }

    document.getElementById('refreshSourcesBtn').addEventListener('click', refreshSources);

    const previewOutlineBtn = document.getElementById('previewOutlineBtn');
    if (previewOutlineBtn) {
      previewOutlineBtn.addEventListener('click', () => {
        setOutlinePreviewToggle(!state.outlinePreviewToggle);
      });
    }
    const sourcesGridEl = document.getElementById('sourcesGrid');
    if (sourcesGridEl) {
      sourcesGridEl.addEventListener('mouseleave', () => {
        clearHoverOutlinePreview();
      });
    }

    document.getElementById('captureModeSeg').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      const mode = btn.dataset.mode;
      setOutlinePreviewToggle(false);
      clearHoverOutlinePreview();
      state.settings = await api.updateSettings({
        lastUsed: { captureMode: mode, sourceId: '' }
      });
      syncHomeControlsFromSettings();
      await refreshSources();
      if (mode === 'region') {
        const chosen = state.sources.find((s) => s.id === state.settings.lastUsed.sourceId) || state.sources[0];
        await pickCaptureRegion(chosen && chosen.display_id);
      }
    });

    const selectRegionBtn = document.getElementById('selectRegionBtn');
    if (selectRegionBtn) {
      selectRegionBtn.addEventListener('click', async () => {
        const chosen = state.sources.find((s) => s.id === state.settings.lastUsed.sourceId) || state.sources[0];
        await pickCaptureRegion(chosen && chosen.display_id);
      });
    }

    const onRegionInputChange = async () => {
      setOutlinePreviewToggle(false);
      const disp = getActiveDisplay();
      const geom = typeof window !== 'undefined' ? window.QuickCastRegionGeometry : null;
      const bounds = (disp && disp.bounds) || { x: 0, y: 0, width: 1920, height: 1080 };
      const base =
        state.selectedRegion ||
        (geom && typeof geom.computeDefaultRegionForDisplay === 'function'
          ? geom.computeDefaultRegionForDisplay(disp, state.displays)
          : {
              x: bounds.x,
              y: bounds.y,
              width: Math.min(1280, bounds.width),
              height: Math.min(720, bounds.height)
            });
      const rawX = document.getElementById('regionXInput')?.value;
      const rawY = document.getElementById('regionYInput')?.value;
      const rawW = document.getElementById('regionWInput')?.value;
      const rawH = document.getElementById('regionHInput')?.value;
      await persistRegionForDisplay({
        x: rawX !== '' && rawX != null ? Number(rawX) : base.x,
        y: rawY !== '' && rawY != null ? Number(rawY) : base.y,
        width: rawW !== '' && rawW != null ? Number(rawW) : base.width,
        height: rawH !== '' && rawH != null ? Number(rawH) : base.height,
        displayId: disp ? disp.id : base.displayId
      });
      syncHomeControlsFromSettings();
    };
    ['regionXInput', 'regionYInput', 'regionWInput', 'regionHInput'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', onRegionInputChange);
    });

    document.getElementById('qualitySeg').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-quality]');
      if (!btn) return;
      state.settings = await api.updateSettings({ lastUsed: { quality: btn.dataset.quality } });
      syncHomeControlsFromSettings();
    });

    const fpsSeg = document.getElementById('fpsSeg');
    if (fpsSeg) {
      fpsSeg.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-fps]');
        if (!btn) return;
        const fps = Number(btn.dataset.fps) === 60 ? 60 : 30;
        state.settings = await api.updateSettings({ fps });
        syncHomeControlsFromSettings();
      });
    }

    document.getElementById('micSelect').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { micDeviceId: e.target.value } });
      startMicMeter();
    });

    document.getElementById('micMuteBtn').addEventListener('click', () => {
      state.micMuted = !state.micMuted;
      document.getElementById('micMuteBtn').textContent = state.micMuted ? 'Unmute' : 'Mute';
      document.getElementById('micStatusNote').textContent = state.micMuted ? 'Mic muted' : 'Mic on';
      if (recorder.state === 'recording' || recorder.state === 'paused') {
        recorder.toggleMicMute();
      } else {
        startMicMeter();
      }
      updateSummaryText();
    });

    document.getElementById('cameraSelect').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { cameraDeviceId: e.target.value } });
      if (state.bubblePreviewActive) {
        await api.updateBubbleConfig({ previewActive: true, deviceId: e.target.value });
      }
    });

    document.getElementById('cameraToggle').addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      state.settings = await api.updateSettings({ lastUsed: { cameraEnabled: enabled } });
      const deviceId = document.getElementById('cameraSelect').value;
      if (recorder.state === 'recording' || recorder.state === 'paused') {
        await recorder.setCameraEnabled(enabled, { cameraDeviceId: deviceId });
      } else {
        state.bubblePreviewActive = enabled;
        if (typeof api.setBubblePreview === 'function') {
          await api.setBubblePreview(enabled, { deviceId });
        } else {
          await api.setBubbleStreamActive(enabled);
        }
        document.getElementById('bubblePreviewBtn').textContent = enabled ? 'Hide Preview' : 'Preview';
      }
      updateSummaryText();
    });

    document.getElementById('bubbleSizeSeg').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-size]');
      if (!btn) return;
      state.settings = await api.updateBubbleConfig({
        size: btn.dataset.size,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
      syncHomeControlsFromSettings();
    });

    document.getElementById('bubbleCornerSelect').addEventListener('change', async (e) => {
      state.settings = await api.updateBubbleConfig({
        corner: e.target.value,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
    });

    document.getElementById('bubbleMirrorBtn').addEventListener('click', async () => {
      state.settings = await api.updateBubbleConfig({
        mirrored: !state.settings.bubbleMirrored,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
      syncHomeControlsFromSettings();
    });

    document.getElementById('bubblePreviewBtn').addEventListener('click', async () => {
      state.bubblePreviewActive = !state.bubblePreviewActive;
      await api.updateBubbleConfig({
        visible: true,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
      document.getElementById('bubblePreviewBtn').textContent = state.bubblePreviewActive ? 'Hide Preview' : 'Preview';
    });

    document.getElementById('computerAudioToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { computerAudio: e.target.checked } });
      updateSummaryText();
    });
    document.getElementById('countdownToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { countdown: e.target.checked } });
    });
    document.getElementById('clickRingToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { clickHighlight: e.target.checked } });
    });
    document.getElementById('keystrokeToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { keystrokeOverlay: e.target.checked } });
    });

    document.getElementById('saveCustomPresetBtn').addEventListener('click', async () => {
      const inp = document.getElementById('customPresetNameInput');
      const name = inp.value.trim();
      if (!name) return showToast('Enter a name for your custom preset.');
      state.presets = await api.saveCustomPreset({ name, settings: state.settings.lastUsed });
      inp.value = '';
      renderPresets();
      showToast(`Saved preset "${name}".`);
    });

    document.getElementById('librarySearchInput').addEventListener('input', renderLibrary);
    document.getElementById('clearLibrarySearchBtn').addEventListener('click', () => {
      document.getElementById('librarySearchInput').value = '';
      renderLibrary();
    });
    document.getElementById('audioWarningDismissBtn').addEventListener('click', () => {
      document.getElementById('audioWarningBanner').classList.add('hidden');
    });

    // Post-record quick share buttons
    document.getElementById('postCopyFileBtn').addEventListener('click', async () => {
      if (!state.lastSavedEntry) return;
      await api.copyVideoFile(state.lastSavedEntry.filePath);
      showToast('Video file copied to clipboard.');
    });
    document.getElementById('postCopyPathBtn').addEventListener('click', async () => {
      if (!state.lastSavedEntry) return;
      await api.copyFilePath(state.lastSavedEntry.filePath);
      showToast('File path copied.');
    });
    document.getElementById('postRevealBtn').addEventListener('click', () => {
      if (state.lastSavedEntry) api.revealInFinder(state.lastSavedEntry.filePath);
    });
    document.getElementById('postEditBtn').addEventListener('click', () => {
      if (state.lastSavedEntry) openInEditor(state.lastSavedEntry);
    });

    // Permissions modal buttons
    document.getElementById('btnOpenPermissions').addEventListener('click', async () => {
      editor.pause();
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
      resetModalScroll('permissionsModal');
    });
    document.getElementById('permBannerFixBtn').addEventListener('click', async () => {
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
      resetModalScroll('permissionsModal');
    });
    async function probeScreenCaptureRegistration() {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return;
      let stream = null;
      try {
        const sources = await api.getDesktopSources({ types: ['screen'] });
        const src = Array.isArray(sources) && sources[0];
        if (!src || !src.id) return;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: src.id,
              maxWidth: 64,
              maxHeight: 36
            }
          }
        });
      } catch {
        // Expected when Screen Recording is not yet granted; still registers QuickCast.app in macOS TCC
      } finally {
        if (stream && typeof stream.getTracks === 'function') {
          stream.getTracks().forEach((t) => t.stop());
        }
      }
    }

    let screenRequestInFlight = false;
    document.getElementById('permScreenRequestBtn').addEventListener('click', async () => {
      if (screenRequestInFlight) return;
      screenRequestInFlight = true;
      const btn = document.getElementById('permScreenRequestBtn');
      btn.disabled = true;
      try {
        let perms = await api.requestPermission('screen');
        if (!perms.screen.granted && !perms.screen.needsRelaunch) {
          await probeScreenCaptureRegistration();
          perms = await refreshPermissions();
        } else {
          renderPermissions(perms);
        }
        if (!perms.screen.granted && !perms.screen.needsRelaunch) {
          await api.openPermissionSettings('screen');
          const helpBanner = document.getElementById('permScreenHelpBanner');
          if (helpBanner) helpBanner.classList.remove('hidden');
        }
      } finally {
        screenRequestInFlight = false;
        if (state.permissions && !state.permissions.screen.granted) {
          btn.disabled = false;
        }
      }
    });
    document.getElementById('permScreenOpenBtn').addEventListener('click', () => api.openPermissionSettings('screen'));
    const permScreenResetBtn = document.getElementById('permScreenResetBtn');
    if (permScreenResetBtn) {
      permScreenResetBtn.addEventListener('click', async () => {
        if (screenRequestInFlight || typeof api.resetScreenPermission !== 'function') return;
        screenRequestInFlight = true;
        permScreenResetBtn.disabled = true;
        try {
          let perms = await api.resetScreenPermission();
          if (!perms.screen.granted && !perms.screen.needsRelaunch) {
            await probeScreenCaptureRegistration();
            perms = await refreshPermissions();
          } else {
            renderPermissions(perms);
          }
          if (!perms.screen.granted && !perms.screen.needsRelaunch) {
            await api.openPermissionSettings('screen');
            const helpBanner = document.getElementById('permScreenHelpBanner');
            if (helpBanner) helpBanner.classList.remove('hidden');
          }
        } finally {
          screenRequestInFlight = false;
          permScreenResetBtn.disabled = false;
        }
      });
    }
    window.addEventListener('focus', () => {
      const modal = document.getElementById('permissionsModal');
      if (state.capabilities.needsPermissionsFlow && modal && !modal.classList.contains('hidden')) {
        refreshPermissions().catch(() => {});
      }
    });
    document.getElementById('permCameraRequestBtn').addEventListener('click', async () => {
      renderPermissions(await api.requestPermission('camera'));
      await populateMediaDevices();
    });
    document.getElementById('permCameraOpenBtn').addEventListener('click', () => api.openPermissionSettings('camera'));
    document.getElementById('permMicRequestBtn').addEventListener('click', async () => {
      renderPermissions(await api.requestPermission('microphone'));
      await populateMediaDevices();
    });
    document.getElementById('permMicOpenBtn').addEventListener('click', () => api.openPermissionSettings('microphone'));
    const permAxReqBtn = document.getElementById('permAxRequestBtn');
    if (permAxReqBtn) {
      permAxReqBtn.addEventListener('click', async () => {
        renderPermissions(await api.requestPermission('accessibility'));
      });
    }
    const permAxOpenBtn = document.getElementById('permAxOpenBtn');
    if (permAxOpenBtn) {
      permAxOpenBtn.addEventListener('click', () => api.openPermissionSettings('accessibility'));
    }
    document.getElementById('permRefreshBtn').addEventListener('click', async () => {
      await refreshPermissions();
      await populateMediaDevices();
      await refreshSources();
    });
    document.getElementById('relaunchAppBtn').addEventListener('click', () => api.relaunchApp());
    document.getElementById('permContinueBtn').addEventListener('click', () => {
      document.getElementById('permissionsModal').classList.add('hidden');
      if (!state.settings.firstRunCompleted) {
        document.getElementById('welcomeSavePath').textContent = state.settings.saveFolder;
        document.getElementById('welcomeModal').classList.remove('hidden');
      }
    });

    document.getElementById('welcomeDoneBtn').addEventListener('click', async () => {
      state.settings = await api.markFirstRunComplete();
      document.getElementById('welcomeModal').classList.add('hidden');
    });

    // Self-test modal
    document.getElementById('btnSelfTest').addEventListener('click', () => {
      editor.pause();
      document.getElementById('selfTestModal').classList.remove('hidden');
      setOutlinePreviewToggle(false);
    });
    document.getElementById('selfTestCloseBtn').addEventListener('click', () => {
      const vid = document.getElementById('selfTestVideo');
      vid.pause();
      vid.src = '';
      document.getElementById('selfTestModal').classList.add('hidden');
    });
    document.getElementById('selfTestRunBtn').addEventListener('click', runSelfTest);

    document.getElementById('recoveryDismissBtn').addEventListener('click', () => {
      document.getElementById('recoveryModal').classList.add('hidden');
    });

    // Settings modal
    document.getElementById('btnOpenSettings').addEventListener('click', openSettingsModal);
    document.getElementById('setPickFolderBtn').addEventListener('click', async () => {
      const folder = await api.pickSaveFolder();
      if (folder) {
        state.settings.saveFolder = folder;
        document.getElementById('setSaveFolderInput').value = folder;
        document.getElementById('emptySaveFolder').textContent = folder;
        showToast('Save folder updated.');
      }
    });
    document.getElementById('setDefaultQuality').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ defaultQuality: e.target.value });
    });
    const setDefaultFpsSelect = document.getElementById('setDefaultFpsSelect');
    if (setDefaultFpsSelect) {
      setDefaultFpsSelect.addEventListener('change', async (e) => {
        const fps = Number(e.target.value) === 60 ? 60 : 30;
        state.settings = await api.updateSettings({ fps });
        syncHomeControlsFromSettings();
      });
    }
    const setEncoderMode = document.getElementById('setEncoderMode');
    if (setEncoderMode) {
      setEncoderMode.addEventListener('change', async (e) => {
        state.settings = await api.updateSettings({ encoderMode: e.target.value });
      });
    }
    const setSilenceThresholdInput = document.getElementById('setSilenceThresholdInput');
    if (setSilenceThresholdInput) {
      setSilenceThresholdInput.addEventListener('change', async (e) => {
        const val = Math.max(0.4, Math.min(10, Number(e.target.value) || 1.5));
        e.target.value = String(val);
        state.settings = await api.updateSettings({ silenceThresholdSec: val });
        const edSil = document.getElementById('silenceThresholdInput');
        if (edSil) edSil.value = String(val);
      });
    }
    let activeHotkeyCleanup = null;
    function cancelHotkeyCapture() {
      if (typeof activeHotkeyCleanup === 'function') {
        activeHotkeyCleanup();
        activeHotkeyCleanup = null;
      }
    }

    function keyEventToAccelerator(ev) {
      const code = String(ev.code || '');
      if (/^Key[A-Z]$/.test(code)) return code.slice(3);
      if (/^Digit[0-9]$/.test(code)) return code.slice(5);
      if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
      const codeMap = {
        Space: 'Space',
        ArrowUp: 'Up',
        ArrowDown: 'Down',
        ArrowLeft: 'Left',
        ArrowRight: 'Right',
        Backspace: 'Backspace',
        Delete: 'Delete',
        Tab: 'Tab',
        Enter: 'Return',
        Minus: '-',
        Equal: '=',
        BracketLeft: '[',
        BracketRight: ']',
        Backslash: '\\',
        Semicolon: ';',
        Quote: "'",
        Comma: ',',
        Period: '.',
        Slash: '/',
        Backquote: '`'
      };
      if (codeMap[code]) return codeMap[code];
      const key = String(ev.key || '');
      if (!key || ['Meta', 'Shift', 'Control', 'Alt'].includes(key)) return '';
      return key.length === 1 ? key.toUpperCase() : key;
    }

    const setShowWelcomeBtn = document.getElementById('setShowWelcomeBtn');
    if (setShowWelcomeBtn) {
      setShowWelcomeBtn.addEventListener('click', async () => {
        cancelHotkeyCapture();
        state.settings = await api.updateSettings({ welcomeDismissed: false });
        syncWelcomeBanner();
        document.getElementById('settingsModal').classList.add('hidden');
        showView('home');
      });
    }

    // Customizable Global Hotkeys
    document.querySelectorAll('[data-hotkey-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cancelHotkeyCapture();
        const action = btn.dataset.hotkeyAction;
        btn.classList.add('capturing');
        btn.textContent = 'Press keys…';
        const errNote = document.getElementById('hotkeysErrorNote');
        if (errNote) errNote.classList.add('hidden');

        const cleanup = () => {
          window.removeEventListener('keydown', onKey, true);
          btn.classList.remove('capturing');
          syncHotkeyLabels();
        };

        const onKey = async (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (ev.key === 'Escape') {
            cancelHotkeyCapture();
            return;
          }
          if (['Meta', 'Shift', 'Control', 'Alt'].includes(ev.key)) return;
          const mods = [];
          if (ev.metaKey || ev.ctrlKey) mods.push('CommandOrControl');
          if (ev.shiftKey) mods.push('Shift');
          if (ev.altKey) mods.push('Alt');
          if (mods.length === 0) return;

          const keyName = keyEventToAccelerator(ev);
          if (!keyName) return;
          const accel = `${mods.join('+')}+${keyName}`;
          activeHotkeyCleanup = null;
          cleanup();

          if (typeof api.updateHotkeys === 'function') {
            const next = { ...(state.settings.hotkeys || {}), [action]: accel };
            const res = await api.updateHotkeys(next);
            if (res && res.ok) {
              state.settings.hotkeys = res.hotkeys;
              syncHotkeyLabels();
              showToast('Global hotkey updated.');
            } else {
              syncHotkeyLabels();
              if (errNote) {
                errNote.textContent = (res && res.error) || 'Could not register hotkey (conflict with system shortcut).';
                errNote.classList.remove('hidden');
              }
            }
          }
        };
        activeHotkeyCleanup = cleanup;
        window.addEventListener('keydown', onKey, true);
      });
    });

    const resetHotkeysBtn = document.getElementById('resetHotkeysBtn');
    if (resetHotkeysBtn) {
      resetHotkeysBtn.addEventListener('click', async () => {
        cancelHotkeyCapture();
        if (typeof api.resetHotkeys === 'function') {
          const res = await api.resetHotkeys();
          if (res && res.hotkeys) {
            state.settings.hotkeys = res.hotkeys;
            syncHotkeyLabels();
            const errNote = document.getElementById('hotkeysErrorNote');
            if (errNote) errNote.classList.add('hidden');
            showToast('Global hotkeys reset to defaults.');
          }
        }
      });
    }

    // Import MP4 + Drag-and-Drop MP4 into Library & Editor
    async function handleImportPaths(paths, openFirstInEditor = false) {
      if (!paths || paths.length === 0 || typeof api.importFiles !== 'function') return;
      const imported = await api.importFiles(paths);
      await refreshLibrary();
      if (imported && imported.length > 0) {
        showToast(`Imported ${imported.length} MP4 ${imported.length === 1 ? 'file' : 'files'}.`);
        if (openFirstInEditor) {
          openInEditor(imported[0]);
        }
      }
    }

    const importBtn = document.getElementById('libraryImportBtn');
    if (importBtn) {
      importBtn.addEventListener('click', async () => {
        if (typeof api.pickImportFiles !== 'function') return;
        const paths = await api.pickImportFiles();
        await handleImportPaths(paths, false);
      });
    }

    const syncLibraryBtn = document.getElementById('syncLibraryBtn');
    if (syncLibraryBtn) {
      syncLibraryBtn.addEventListener('click', async () => {
        if (typeof api.syncLibraryFolder === 'function') {
          await api.syncLibraryFolder();
        }
        await refreshLibrary();
        showToast('Library synced with save folder.');
      });
    }

    [
      { el: document.getElementById('homeView'), openInEd: false },
      { el: document.getElementById('editorView'), openInEd: true }
    ].forEach(({ el, openInEd }) => {
      if (!el) return;
      el.addEventListener('dragover', (e) => {
        e.preventDefault();
        el.classList.add('drop-target-active');
      });
      el.addEventListener('dragleave', () => {
        el.classList.remove('drop-target-active');
      });
      el.addEventListener('drop', async (e) => {
        e.preventDefault();
        el.classList.remove('drop-target-active');
        const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
        const mp4Paths = files
          .map((f) => f.path)
          .filter((p) => p && p.toLowerCase().endsWith('.mp4'));
        await handleImportPaths(mp4Paths, openInEd);
      });
    });
    document.getElementById('setBubbleSize').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ bubbleSize: e.target.value });
      syncHomeControlsFromSettings();
    });
    document.getElementById('setBubbleCorner').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ bubbleCorner: e.target.value, bubblePosition: null });
      syncHomeControlsFromSettings();
    });
    document.getElementById('setMenuBarToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ menuBarIcon: e.target.checked });
    });
    document.getElementById('setCountdownToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ countdown: e.target.checked });
    });
    document.getElementById('setComputerAudioToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ computerAudioDefault: e.target.checked });
    });
    const setDateFoldersToggle = document.getElementById('setDateFoldersToggle');
    if (setDateFoldersToggle) {
      setDateFoldersToggle.addEventListener('change', async (e) => {
        state.settings = await api.updateSettings({ organizeByDateFolders: e.target.checked });
        updateFilenamePreview();
      });
    }
    document.getElementById('setOpenPermissionsBtn').addEventListener('click', async () => {
      cancelHotkeyCapture();
      document.getElementById('settingsModal').classList.add('hidden');
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
      resetModalScroll('permissionsModal');
    });
    const DEFAULT_RELEASES_URL = 'https://github.com/smedikon/QuickCast/releases';
    let pendingUpdate = null;
    let updateInstalling = false;
    let updateChecking = false;
    let bannerReleaseUrl = DEFAULT_RELEASES_URL;

    function formatBytesMb(bytes) {
      const n = Number(bytes) || 0;
      if (n <= 0) return '';
      return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    }

    function setUpdateStatusState(text, kind = '') {
      const status = document.getElementById('setUpdateStatus');
      if (!status) return;
      status.textContent = text;
      status.classList.toggle('is-ok', kind === 'ok');
      status.classList.toggle('is-error', kind === 'error');
      status.classList.toggle('is-warning', kind === 'warning');
    }

    function renderUpdateBanner(info) {
      const banner = document.getElementById('updateBanner');
      const titleEl = document.getElementById('updateBannerTitle');
      const detailEl = document.getElementById('updateBannerDetail');
      const installBtn = document.getElementById('setInstallUpdateBtn');
      const retryBtn = document.getElementById('setRetryUpdateCheckBtn');
      const cancelBtn = document.getElementById('setCancelUpdateBtn');
      const releaseBtn = document.getElementById('setOpenReleasePageBtn');
      const progressWrap = document.getElementById('updateProgressWrap');
      if (!banner) return;

      if (!info) {
        banner.classList.add('hidden');
        banner.classList.remove('is-error', 'is-warning');
        banner.setAttribute('role', 'status');
        if (progressWrap) progressWrap.classList.add('hidden');
        if (retryBtn) retryBtn.classList.add('hidden');
        return;
      }

      if (info.kind === 'error') {
        banner.classList.remove('is-warning');
        banner.classList.add('is-error');
        banner.setAttribute('role', 'alert');
        if (titleEl) {
          titleEl.textContent = 'Could not check for updates';
        }
        if (detailEl) {
          detailEl.textContent =
            info.error || 'Could not reach GitHub Releases. Check your connection or open the Releases page.';
        }
        if (installBtn) installBtn.classList.add('hidden');
        if (cancelBtn) cancelBtn.classList.add('hidden');
        if (progressWrap) progressWrap.classList.add('hidden');
        if (retryBtn) {
          retryBtn.classList.remove('hidden');
          retryBtn.disabled = updateChecking;
        }
        bannerReleaseUrl = info.releasesUrl || DEFAULT_RELEASES_URL;
        if (releaseBtn) {
          releaseBtn.textContent = 'Open Releases';
          releaseBtn.classList.toggle('hidden', typeof api.openExternalUrl !== 'function');
        }
        banner.classList.remove('hidden');
        if (typeof banner.scrollIntoView === 'function') {
          banner.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (!info.updateAvailable) {
        banner.classList.add('hidden');
        banner.classList.remove('is-error', 'is-warning');
        banner.setAttribute('role', 'status');
        if (progressWrap) progressWrap.classList.add('hidden');
        if (retryBtn) retryBtn.classList.add('hidden');
        return;
      }

      banner.classList.remove('is-error');
      banner.setAttribute('role', 'status');
      if (retryBtn) retryBtn.classList.add('hidden');

      const canInstall =
        Boolean(info.asset && info.asset.downloadUrl) &&
        info.canDirectInstall !== false &&
        typeof api.downloadAndInstallUpdate === 'function';
      banner.classList.toggle('is-warning', !canInstall);

      if (titleEl) {
        titleEl.textContent = canInstall
          ? `QuickCast v${info.latestVersion} is available`
          : `QuickCast v${info.latestVersion} is available (manual download)`;
      }
      if (detailEl) {
        const asset = info.asset;
        if (canInstall && asset && asset.name) {
          const sizeTxt = formatBytesMb(asset.size);
          detailEl.textContent = sizeTxt
            ? `${asset.name} (${sizeTxt}) — verified with SHA-256 before install.`
            : `${asset.name} — verified with SHA-256 before install.`;
        } else {
          detailEl.textContent = `No direct installer for this platform was found on v${info.latestVersion}. Open GitHub Releases to check available downloads.`;
        }
      }
      if (installBtn) {
        installBtn.classList.toggle('hidden', !canInstall);
        installBtn.disabled = updateInstalling;
        installBtn.textContent = updateInstalling ? 'Updating...' : 'Download & Update';
      }
      if (cancelBtn) {
        cancelBtn.classList.toggle('hidden', !updateInstalling);
        cancelBtn.disabled = false;
      }
      bannerReleaseUrl = info.releaseUrl || info.releasesUrl || DEFAULT_RELEASES_URL;
      if (releaseBtn) {
        releaseBtn.textContent = canInstall ? 'Release notes' : 'Open Releases';
        releaseBtn.classList.toggle('hidden', !bannerReleaseUrl || typeof api.openExternalUrl !== 'function');
      }
      banner.classList.remove('hidden');
      if (typeof banner.scrollIntoView === 'function') {
        banner.scrollIntoView({ block: 'nearest' });
      }
    }

    async function runUpdateCheck() {
      if (updateInstalling || updateChecking) return;
      const btn = document.getElementById('setCheckUpdatesBtn');
      const retryBtn = document.getElementById('setRetryUpdateCheckBtn');
      updateChecking = true;
      if (btn) btn.disabled = true;
      if (retryBtn) retryBtn.disabled = true;
      setUpdateStatusState('Checking for updates...', '');
      try {
        const res = await api.checkForUpdates();
        if (!res || typeof res !== 'object' || res.ok === false || Boolean(res.error)) {
          pendingUpdate = null;
          const errMsg =
            (res && res.error) || 'Could not check for updates. Check your connection or open Releases.';
          const releasesUrl = (res && res.releasesUrl) || DEFAULT_RELEASES_URL;
          renderUpdateBanner({ kind: 'error', error: errMsg, releasesUrl });
          setUpdateStatusState('Update check failed', 'error');
          showToast(`Update check failed: ${errMsg}`);
        } else if (res.updateAvailable) {
          pendingUpdate = res;
          const canInstall =
            Boolean(res.asset && res.asset.downloadUrl) &&
            res.canDirectInstall !== false &&
            typeof api.downloadAndInstallUpdate === 'function';
          setUpdateStatusState(
            canInstall
              ? `Update available: v${res.latestVersion}`
              : `Update v${res.latestVersion} available (manual download)`,
            canInstall ? '' : 'warning'
          );
          renderUpdateBanner(res);
          showToast(`QuickCast v${res.latestVersion} is available.`);
        } else if (res.ok === true || res.upToDate === true) {
          pendingUpdate = null;
          renderUpdateBanner(null);
          setUpdateStatusState(
            `Up to date (v${res.currentVersion || state.version || '2.0.3'})`,
            'ok'
          );
          showToast('You are running the latest version.');
        } else {
          pendingUpdate = null;
          const errMsg = 'Received an unexpected update check response.';
          renderUpdateBanner({ kind: 'error', error: errMsg, releasesUrl: DEFAULT_RELEASES_URL });
          setUpdateStatusState('Update check failed', 'error');
          showToast(`Update check failed: ${errMsg}`);
        }
      } catch (err) {
        pendingUpdate = null;
        const errMsg = (err && err.message) || 'Network error.';
        renderUpdateBanner({ kind: 'error', error: errMsg, releasesUrl: DEFAULT_RELEASES_URL });
        setUpdateStatusState('Update check failed', 'error');
        showToast(`Update check failed: ${errMsg}`);
      } finally {
        updateChecking = false;
        if (btn) btn.disabled = false;
        if (retryBtn) retryBtn.disabled = false;
      }
    }

    document.getElementById('setCheckUpdatesBtn').addEventListener('click', runUpdateCheck);
    const setRetryUpdateCheckBtn = document.getElementById('setRetryUpdateCheckBtn');
    if (setRetryUpdateCheckBtn) {
      setRetryUpdateCheckBtn.addEventListener('click', runUpdateCheck);
    }

    const setInstallUpdateBtn = document.getElementById('setInstallUpdateBtn');
    if (setInstallUpdateBtn) {
      setInstallUpdateBtn.addEventListener('click', async () => {
        if (updateInstalling || !pendingUpdate || typeof api.downloadAndInstallUpdate !== 'function') return;
        const checkBtn = document.getElementById('setCheckUpdatesBtn');
        const cancelBtn = document.getElementById('setCancelUpdateBtn');
        const progressWrap = document.getElementById('updateProgressWrap');
        const progressFill = document.getElementById('updateProgressFill');
        const progressText = document.getElementById('updateProgressText');
        const status = document.getElementById('setUpdateStatus');

        updateInstalling = true;
        setInstallUpdateBtn.disabled = true;
        setInstallUpdateBtn.textContent = 'Updating...';
        if (checkBtn) checkBtn.disabled = true;
        if (cancelBtn) {
          cancelBtn.disabled = false;
          cancelBtn.classList.remove('hidden');
        }
        if (progressWrap) progressWrap.classList.remove('hidden');
        if (progressFill) progressFill.style.width = '0%';
        if (progressText) progressText.textContent = `Downloading v${pendingUpdate.latestVersion}...`;
        if (status) status.textContent = `Downloading v${pendingUpdate.latestVersion}...`;

        try {
          const res = await api.downloadAndInstallUpdate(pendingUpdate);
          if (res && res.ok) {
            if (cancelBtn) cancelBtn.classList.add('hidden');
            if (progressFill) progressFill.style.width = '100%';
            const msg = `Installing v${res.version || pendingUpdate.latestVersion} and relaunching...`;
            if (progressText) progressText.textContent = msg;
            if (status) status.textContent = msg;
            showToast(msg);
          } else if (res && res.cancelled) {
            updateInstalling = false;
            if (progressWrap) progressWrap.classList.add('hidden');
            if (cancelBtn) {
              cancelBtn.disabled = false;
              cancelBtn.classList.add('hidden');
            }
            setInstallUpdateBtn.disabled = false;
            setInstallUpdateBtn.textContent = 'Download & Update';
            if (checkBtn) checkBtn.disabled = false;
            if (status) status.textContent = 'Update download cancelled.';
            showToast('Update download cancelled.');
          } else {
            updateInstalling = false;
            if (progressWrap) progressWrap.classList.add('hidden');
            if (cancelBtn) {
              cancelBtn.disabled = false;
              cancelBtn.classList.add('hidden');
            }
            setInstallUpdateBtn.disabled = false;
            setInstallUpdateBtn.textContent = 'Retry update';
            if (checkBtn) checkBtn.disabled = false;
            const errMsg = (res && res.error) || 'Update failed.';
            if (status) status.textContent = errMsg;
            showToast(errMsg);
          }
        } catch (err) {
          updateInstalling = false;
          if (progressWrap) progressWrap.classList.add('hidden');
          if (cancelBtn) {
            cancelBtn.disabled = false;
            cancelBtn.classList.add('hidden');
          }
          setInstallUpdateBtn.disabled = false;
          setInstallUpdateBtn.textContent = 'Retry update';
          if (checkBtn) checkBtn.disabled = false;
          const errMsg = `Update failed: ${err.message}`;
          if (status) status.textContent = errMsg;
          showToast(errMsg);
        }
      });
    }

    const setCancelUpdateBtn = document.getElementById('setCancelUpdateBtn');
    if (setCancelUpdateBtn) {
      setCancelUpdateBtn.addEventListener('click', async () => {
        if (typeof api.cancelUpdateDownload === 'function') {
          setCancelUpdateBtn.disabled = true;
          await api.cancelUpdateDownload();
        }
      });
    }

    const setOpenReleasePageBtn = document.getElementById('setOpenReleasePageBtn');
    if (setOpenReleasePageBtn) {
      setOpenReleasePageBtn.addEventListener('click', async () => {
        const targetUrl =
          (pendingUpdate && (pendingUpdate.releaseUrl || pendingUpdate.releasesUrl)) ||
          bannerReleaseUrl ||
          DEFAULT_RELEASES_URL;
        if (targetUrl && typeof api.openExternalUrl === 'function') {
          await api.openExternalUrl(targetUrl);
        }
      });
    }

    if (typeof api.onUpdateProgress === 'function') {
      api.onUpdateProgress((payload = {}) => {
        if (!updateInstalling) return;
        const progressWrap = document.getElementById('updateProgressWrap');
        const progressFill = document.getElementById('updateProgressFill');
        const progressText = document.getElementById('updateProgressText');
        const cancelBtn = document.getElementById('setCancelUpdateBtn');
        const status = document.getElementById('setUpdateStatus');
        if (progressWrap) progressWrap.classList.remove('hidden');
        if (progressFill && typeof payload.pct === 'number') {
          progressFill.style.width = `${Math.max(0, Math.min(100, payload.pct))}%`;
        }
        if (payload.message) {
          if (progressText) progressText.textContent = payload.message;
          if (status) status.textContent = payload.message;
        }
        if (cancelBtn && payload.stage && payload.stage !== 'downloading') {
          cancelBtn.classList.add('hidden');
        }
      });
    }
    document.getElementById('setCloseBtn').addEventListener('click', () => {
      cancelHotkeyCapture();
      document.getElementById('settingsModal').classList.add('hidden');
    });

    api.onProgress(({ task, pct }) => {
      if (task === 'finalize') {
        document.getElementById('recordingProgressFill').style.width = `${pct}%`;
        document.getElementById('recordingProgressPct').textContent = `${pct}%`;
      }
    });

    // Global & control bar commands
    api.onControlCommand(({ action }) => {
      if (action === 'toggle-record') {
        startOrStopRecording();
      } else if (action === 'stop') {
        handleStopRecording();
      } else if (action === 'toggle-pause') {
        recorder.togglePause();
      } else if (action === 'toggle-mic') {
        document.getElementById('micMuteBtn').click();
      } else if (action === 'toggle-camera') {
        recorder.toggleCamera({
          cameraDeviceId: document.getElementById('cameraSelect').value
        });
      } else if (action === 'add-marker') {
        const m = recorder.addChapterMarker();
        if (m) showToast(`Chapter marker dropped at ${m.timeSec.toFixed(1)}s`);
      } else if (action === 'toggle-guide' && guideController) {
        guideController.toggleCapture();
      }
    });

    api.onOpenSettings(openSettingsModal);
    api.onOpenPermissions(async () => {
      setOutlinePreviewToggle(false);
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
      resetModalScroll('permissionsModal');
    });

    // Clear hover-only outline if window loses focus while pointer is over a card (hide-only, never shows on focus)
    window.addEventListener('blur', () => {
      clearHoverOutlinePreview();
    });
  }

  async function init() {
    const boot = await api.getBootstrap();
    state.platform = boot.platform || 'darwin';
    state.version = boot.version || '2.0.3';
    state.capabilities = Object.assign(
      {
        needsPermissionsFlow: state.platform === 'darwin',
        hasMenuBarToggle: state.platform === 'darwin',
        fileManagerLabel: state.platform === 'win32' ? 'Open folder' : 'Reveal in Finder',
        hardwareEncoderLabel: state.platform === 'win32' ? 'Auto (GPU if available)' : 'Auto (VideoToolbox)',
        systemAudioHint:
          state.platform === 'win32'
            ? 'Uses native Windows WASAPI loopback audio (no extra drivers needed).'
            : 'Uses native macOS system audio capture (or BlackHole if installed).'
      },
      boot.capabilities || {}
    );
    if (typeof document !== 'undefined' && document.body && document.body.dataset) {
      document.body.dataset.platform = state.platform;
    }

    state.settings = boot.settings;
    state.presets = boot.presets;
    state.library = boot.library;

    wireUIEvents();
    const GuideCtrl = (typeof GuideModeController === 'function' && GuideModeController) ||
      (typeof window !== 'undefined' && typeof window.GuideModeController === 'function' && window.GuideModeController);
    if (GuideCtrl) {
      guideController = new GuideCtrl(api, showToast, state.settings.guideMode || {}, () => showView('guides'));
      guideController.init().catch(() => {});
    }
    applyCapabilitiesUI(boot);
    renderPermissions(boot.permissions);
    syncHomeControlsFromSettings();
    renderPresets();
    renderLibrary();
    await populateMediaDevices();
    await refreshSources();

    const screenMissing = !boot.permissions.screen.granted;

    if (state.capabilities.needsPermissionsFlow && (!boot.settings.firstRunCompleted || screenMissing)) {
      document.getElementById('permissionsModal').classList.remove('hidden');
    }

    await checkRecovery();

    if (
      state.settings.lastUsed &&
      state.settings.lastUsed.cameraEnabled &&
      boot.permissions.camera.granted &&
      typeof api.setBubblePreview === 'function'
    ) {
      state.bubblePreviewActive = true;
      await api.setBubblePreview(true, {
        deviceId: document.getElementById('cameraSelect').value
      });
      const prevBtn = document.getElementById('bubblePreviewBtn');
      if (prevBtn) prevBtn.textContent = 'Hide Preview';
    }
  }

  window.addEventListener('DOMContentLoaded', init);
})();
