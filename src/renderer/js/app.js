'use strict';

/**
 * QuickCast Main Application Controller
 */
(() => {
  const appState = {
    settings: null,
    library: [],
    selectedSource: null,
    displays: [],
    pendingRecoveries: [],
    activeTab: 'home', // 'home' | 'editor' | 'settings'
    isStartingOrStopping: false,
    toastTimer: null,
    selfTestCleanup: null,
  };

  const els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(msg, ms = 3600) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    if (appState.toastTimer) clearTimeout(appState.toastTimer);
    appState.toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, ms);
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtSize(bytes) {
    const mb = (Number(bytes) || 0) / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    return `${Math.max(1, Math.round((Number(bytes) || 0) / 1024))} KB`;
  }

  function toFileUrl(filePath) {
    const normalized = String(filePath || '').replace(/\\/g, '/');
    return encodeURI(normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`);
  }

  function showDialog({ title, message = '', fields = [], confirmText = 'Confirm', onConfirm }) {
    els.dialogTitle.textContent = title;
    els.dialogBody.innerHTML = '';
    if (message) {
      const p = document.createElement('div');
      p.textContent = message;
      els.dialogBody.appendChild(p);
    }

    const inputs = {};
    for (const f of fields) {
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.gap = '4px';
      const lbl = document.createElement('label');
      lbl.className = 'muted';
      lbl.textContent = f.label;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = f.value || '';
      inp.placeholder = f.placeholder || '';
      inputs[f.id] = inp;
      wrap.append(lbl, inp);
      els.dialogBody.appendChild(wrap);
    }

    els.btnDialogConfirm.textContent = confirmText;
    els.dialogModal.classList.remove('hidden');

    const close = () => {
      els.dialogModal.classList.add('hidden');
      els.btnDialogConfirm.onclick = null;
      els.btnDialogCancel.onclick = null;
      els.btnDialogClose.onclick = null;
    };

    els.btnDialogCancel.onclick = close;
    els.btnDialogClose.onclick = close;
    els.btnDialogConfirm.onclick = async () => {
      const values = {};
      for (const [k, inp] of Object.entries(inputs)) {
        values[k] = inp.value;
      }
      try {
        await onConfirm(values);
        close();
      } catch (err) {
        showToast(err.message || String(err));
      }
    };
  }

  function switchTab(tab) {
    if (appState.activeTab === 'editor' && tab !== 'editor') {
      if (window.QuickCastEditor?.hasUnsavedEdits?.()) {
        showDialog({
          title: 'Unsaved Timeline Edits',
          message: 'You have unexported trim, cuts, or blur edits. Leave the editor without exporting?',
          confirmText: 'Leave Editor',
          onConfirm: () => {
            window.QuickCastEditor.close();
            switchTab(tab);
          },
        });
        return;
      }
      if (window.QuickCastEditor?.pausePlayback) {
        window.QuickCastEditor.pausePlayback();
      }
    }
    appState.activeTab = tab;
    els.homeView.classList.toggle('hidden', tab !== 'home');
    els.editorView.classList.toggle('hidden', tab !== 'editor');
    els.settingsView.classList.toggle('hidden', tab !== 'settings');
    els.navHomeBtn.classList.toggle('is-active', tab === 'home' || tab === 'editor');
    els.navSettingsBtn.classList.toggle('is-active', tab === 'settings');
    if (window.QuickCastRecorder?.syncPreviewBubble && appState.settings) {
      window.QuickCastRecorder.syncPreviewBubble(appState.settings, tab === 'home');
    }
  }

  function updateFilenamePreview() {
    const raw = (els.caseIdInput.value || '').replace(/[<>:"/\\|?*]/g, '-').trim();
    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const ts = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}${pad2(now.getMinutes())}`;
    els.filenamePreview.textContent = raw
      ? `${raw} - QuickCast ${ts}.mp4 (+ .txt sidecar)`
      : `QuickCast ${ts}.mp4`;
  }

  function renderSettingsUi() {
    const s = appState.settings;
    if (!s) return;

    // Welcome panel
    els.welcomeFolderPath.textContent = s.saveFolder;
    els.welcomePanel.classList.toggle('hidden', Boolean(s.hasSeenWelcome));

    // Hero & Source controls
    els.btnSourceScreen.classList.toggle('is-active', s.sourceType === 'screen');
    els.btnSourceWindow.classList.toggle('is-active', s.sourceType === 'window');
    if (els.btnSourceRegion) els.btnSourceRegion.classList.toggle('is-active', s.sourceType === 'region');
    els.btnQual1080.classList.toggle('is-active', s.quality === '1080p');
    els.btnQual720.classList.toggle('is-active', s.quality === '720p');
    if (els.btnFps30) els.btnFps30.classList.toggle('is-active', (s.fps || 30) === 30);
    if (els.btnFps60) els.btnFps60.classList.toggle('is-active', s.fps === 60);
    els.toggleCountdown.checked = Boolean(s.countdown);
    els.toggleComputerAudio.checked = Boolean(s.computerAudio);
    els.toggleCamera.checked = Boolean(s.cameraEnabled);
    els.toggleClickHighlight.checked = Boolean(s.clickHighlight);
    els.toggleKeystrokeOverlay.checked = Boolean(s.keystrokeOverlay);

    els.btnMicToggle.textContent = s.micEnabled ? 'Mic On' : 'Mic Muted';
    els.btnMicToggle.classList.remove('btn-primary');
    els.btnMicToggle.classList.add('btn-secondary');
    els.btnMicToggle.classList.toggle('is-active', Boolean(s.micEnabled));

    els.btnCameraMirror.classList.remove('btn-primary');
    els.btnCameraMirror.classList.add('btn-secondary');
    els.btnCameraMirror.classList.toggle('is-active', Boolean(s.cameraMirror));
    document.querySelectorAll('.cam-size-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.size === s.cameraSize);
    });
    els.cameraCornerSelect.value = s.cameraPosition?.preset || 'bottom-left';

    if (s.sourceType === 'region' && s.captureRegion) {
      els.selectedSourceLabel.textContent = `Region (${s.captureRegion.width}x${s.captureRegion.height})`;
    } else if (appState.selectedSource) {
      els.selectedSourceLabel.textContent = appState.selectedSource.name;
    } else {
      els.selectedSourceLabel.textContent =
        s.sourceType === 'window'
          ? 'Click Choose to pick an application window'
          : s.sourceType === 'region'
          ? 'Click Choose to drag a screen region'
          : 'Primary Display (auto)';
    }

    const parts = [
      s.sourceType === 'window' ? 'Window' : s.sourceType === 'region' ? 'Region' : 'Full Screen',
      `${s.quality}${s.lowBitrateMode ? ' compact' : ''} @ ${s.fps || 30} fps`,
      s.micEnabled ? 'Mic On' : 'Mic Muted',
      s.cameraEnabled ? `Camera ${s.cameraSize}` : 'Camera Off',
    ];
    if (s.computerAudio) parts.push('Computer Audio');
    els.heroSummary.innerHTML = '';
    for (const part of parts) {
      const chip = document.createElement('span');
      chip.className = 'spec-chip';
      chip.textContent = part;
      els.heroSummary.appendChild(chip);
    }

    // Settings view inputs
    els.settingsSaveFolder.value = s.saveFolder;
    els.settingsDefaultQuality.value = s.quality;
    if (els.settingsDefaultFps) els.settingsDefaultFps.value = String(s.fps || 30);
    if (els.settingsHardwareEncoder) els.settingsHardwareEncoder.value = s.hardwareEncoding || 'auto';
    els.settingsCountdown.checked = Boolean(s.countdown);
    els.settingsComputerAudio.checked = Boolean(s.computerAudio);
    els.settingsSilenceThreshold.value = String(s.silenceThresholdSec || 1.5);
    els.settingsCamSize.value = s.cameraSize || 'M';
    els.settingsCamPos.value = s.cameraPosition?.preset || 'bottom-left';
    els.settingsCamMirror.checked = Boolean(s.cameraMirror);

    const fmtHk = (accel) => String(accel || '').replace(/CommandOrControl/g, 'Ctrl');
    const hk = s.hotkeys || {};
    if (els.hkHintRecord) els.hkHintRecord.textContent = fmtHk(hk.toggleRecord || 'CommandOrControl+Shift+R');
    if (els.hkHintPause) els.hkHintPause.textContent = fmtHk(hk.togglePause || 'CommandOrControl+Shift+P');
    if (els.hkHintChapter) els.hkHintChapter.textContent = fmtHk(hk.addChapter || 'CommandOrControl+Shift+M');
    if (els.hkHintAnnotate) els.hkHintAnnotate.textContent = fmtHk(hk.toggleAnnotate || 'CommandOrControl+Shift+D');
    if (els.hkValRecord) els.hkValRecord.textContent = fmtHk(hk.toggleRecord || 'CommandOrControl+Shift+R');
    if (els.hkValPause) els.hkValPause.textContent = fmtHk(hk.togglePause || 'CommandOrControl+Shift+P');
    if (els.hkValChapter) els.hkValChapter.textContent = fmtHk(hk.addChapter || 'CommandOrControl+Shift+M');
    if (els.hkValAnnotate) els.hkValAnnotate.textContent = fmtHk(hk.toggleAnnotate || 'CommandOrControl+Shift+D');

    renderPresets();
  }

  function renderPresets() {
    const s = appState.settings;
    if (!s) return;
    const all = [...(s.builtinPresets || []), ...(s.customPresets || [])];
    els.presetsGrid.innerHTML = '';

    for (const p of all) {
      const card = document.createElement('button');
      card.className = `preset-card${s.activePresetId === p.id ? ' is-active' : ''}`;
      const nameEl = document.createElement('div');
      nameEl.className = 'preset-name';
      nameEl.textContent = p.name;
      const descEl = document.createElement('div');
      descEl.className = 'preset-desc';
      descEl.textContent = p.description;
      card.append(nameEl, descEl);

      if (!p.builtin) {
        const del = document.createElement('span');
        del.className = 'preset-delete-btn';
        del.textContent = 'Delete';
        del.addEventListener('click', async (e) => {
          e.stopPropagation();
          appState.settings = await window.quickcast.deleteCustomPreset(p.id);
          renderSettingsUi();
          showToast(`Removed preset "${p.name}".`);
        });
        card.appendChild(del);
      }

      card.addEventListener('click', async () => {
        appState.settings = await window.quickcast.applyPreset(p.id);
        if (appState.settings.sourceType === 'window') {
          await openSourcePickerModal('window');
        } else {
          appState.selectedSource = null;
          await window.quickcast.updateSettings({ selectedSourceId: null });
        }
        renderSettingsUi();
        showToast(`Applied "${p.name}" preset.`);
      });

      els.presetsGrid.appendChild(card);
    }
  }

  function renderLibrary() {
    const query = (els.librarySearchInput.value || '').trim().toLowerCase();
    const filtered = appState.library.filter((item) => {
      if (!query) return true;
      return (
        String(item.fileName || '').toLowerCase().includes(query) ||
        String(item.caseId || '').toLowerCase().includes(query) ||
        String(item.sourceName || '').toLowerCase().includes(query)
      );
    });

    els.libraryCount.textContent = `${filtered.length} recording${filtered.length === 1 ? '' : 's'}`;
    const emptyTitle = els.libraryEmpty.querySelector('.empty-slate-title');
    const emptyBody = els.libraryEmpty.querySelector('.empty-slate-body');
    if (appState.library.length > 0 && filtered.length === 0 && query) {
      if (emptyTitle) emptyTitle.textContent = 'No matching recordings';
      if (emptyBody) emptyBody.textContent = `No recordings matched "${els.librarySearchInput.value.trim()}". Clear the search box to show all recordings.`;
    } else {
      if (emptyTitle) emptyTitle.textContent = 'Your recording deck is clear';
      if (emptyBody) emptyBody.textContent = 'Pick a preset or press Record above to capture your first bug reproduction, demo, or walkthrough as an MP4.';
    }
    els.libraryEmpty.classList.toggle('hidden', filtered.length > 0);
    els.libraryGrid.innerHTML = '';

    for (const item of filtered) {
      const card = document.createElement('article');
      card.className = 'lib-card';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'lib-thumb-wrap';
      thumbWrap.addEventListener('click', () => openInEditor(item));
      if (item.thumbPath) {
        const img = document.createElement('img');
        img.src = toFileUrl(item.thumbPath);
        img.alt = item.fileName;
        thumbWrap.appendChild(img);
      } else {
        const ph = document.createElement('div');
        ph.className = 'muted';
        ph.textContent = 'MP4 Video';
        thumbWrap.appendChild(ph);
      }
      if (item.caseId) {
        const cb = document.createElement('span');
        cb.className = 'lib-case-badge';
        cb.textContent = item.caseId;
        thumbWrap.appendChild(cb);
      }
      const dur = document.createElement('span');
      dur.className = 'lib-duration-badge';
      dur.textContent = fmtDuration(item.duration);
      thumbWrap.appendChild(dur);

      const body = document.createElement('div');
      body.className = 'lib-body';
      const title = document.createElement('div');
      title.className = 'lib-title';
      title.textContent = item.fileName;
      title.addEventListener('click', () => openInEditor(item));

      const dateStr = new Date(item.createdAt).toLocaleString();
      const meta = document.createElement('div');
      meta.className = 'lib-meta';
      const sizeSpan = document.createElement('span');
      sizeSpan.className = 'meta-item mono';
      sizeSpan.textContent = fmtSize(item.sizeBytes);
      const dateSpan = document.createElement('span');
      dateSpan.className = 'meta-item';
      dateSpan.textContent = dateStr;
      meta.append(sizeSpan, dateSpan);

      const actions = document.createElement('div');
      actions.className = 'lib-actions';

      const mkBtn = (label, cls, fn) => {
        const b = document.createElement('button');
        b.className = `${cls} btn-sm`;
        b.textContent = label;
        b.addEventListener('click', fn);
        return b;
      };

      actions.append(
        mkBtn('Edit', 'btn-primary', () => openInEditor(item)),
        mkBtn('Copy file', 'btn-secondary', async () => {
          await window.quickcast.copyVideoFile(item.filePath);
          showToast('Video file copied — paste directly into chat or email.');
        }),
        mkBtn('Copy path', 'btn-secondary', async () => {
          await window.quickcast.copyFilePath(item.filePath);
          showToast('File path copied.');
        }),
        mkBtn('Folder', 'btn-ghost', () => window.quickcast.openContainingFolder(item.filePath)),
        mkBtn('Rename', 'btn-ghost', () => {
          showDialog({
            title: 'Rename Recording',
            fields: [
              { id: 'name', label: 'File Name', value: item.fileName.replace(/\.mp4$/i, '') },
              { id: 'caseId', label: 'Case / Ticket ID', value: item.caseId || '' },
            ],
            confirmText: 'Save',
            onConfirm: async (vals) => {
              await window.quickcast.renameRecording(item.id, {
                newFileName: vals.name,
                newCaseId: vals.caseId,
              });
              await refreshLibrary();
              showToast('Recording renamed.');
            },
          });
        }),
        mkBtn('Delete', 'btn-ghost', () => {
          showDialog({
            title: 'Delete Recording',
            message: `Delete "${item.fileName}" permanently?`,
            confirmText: 'Delete',
            onConfirm: async () => {
              appState.library = await window.quickcast.deleteRecording(item.id);
              renderLibrary();
              showToast('Recording deleted.');
            },
          });
        })
      );

      body.append(title, meta, actions);
      card.append(thumbWrap, body);
      els.libraryGrid.appendChild(card);
    }
  }

  function openInEditor(record) {
    switchTab('editor');
    window.QuickCastEditor.open(record, appState.settings?.silenceThresholdSec || 1.5);
  }

  async function refreshLibrary() {
    appState.library = await window.quickcast.getLibrary();
    renderLibrary();
  }

  async function refreshRecoveries() {
    appState.pendingRecoveries = await window.quickcast.listPendingRecoveries();
    if (appState.pendingRecoveries.length > 0) {
      const top = appState.pendingRecoveries[0];
      const mb = fmtSize(top.sizeBytes);
      els.recoveryDetails.textContent = `${top.sourceName}, ${fmtDuration(top.durationSec)} (${mb}) from ${new Date(top.createdAt).toLocaleString()}`;
      els.recoveryBanner.classList.remove('hidden');
    } else {
      els.recoveryBanner.classList.add('hidden');
    }
  }

  async function openSourcePickerModal(filterType) {
    const sources = await window.quickcast.listSources();
    const filtered = sources.filter((s) => s.type === filterType);
    els.sourceModalTitle.textContent =
      filterType === 'window' ? 'Select Application Window' : 'Select Display / Monitor';
    els.sourceModalGrid.innerHTML = '';

    if (filtered.length === 0) {
      els.sourceModalGrid.innerHTML = '<div class="muted">No matching sources found.</div>';
    } else {
      for (const src of filtered) {
        const tile = document.createElement('button');
        tile.className = `source-tile${appState.selectedSource?.id === src.id ? ' is-selected' : ''}`;
        if (src.thumbnailDataUrl) {
          const img = document.createElement('img');
          img.className = 'source-thumb';
          img.src = src.thumbnailDataUrl;
          tile.appendChild(img);
        }
        const label = document.createElement('div');
        label.className = 'field-label';
        label.textContent = src.name;
        tile.appendChild(label);

        tile.addEventListener('click', async () => {
          appState.selectedSource = src;
          appState.settings = await window.quickcast.updateSettings({
            sourceType: src.type,
            selectedSourceId: src.id,
          });
          renderSettingsUi();
          els.sourcePickerModal.classList.add('hidden');
        });
        els.sourceModalGrid.appendChild(tile);
      }
    }

    els.sourcePickerModal.classList.remove('hidden');
  }

  async function handleStartOrStop(reasonNotice = null) {
    if (appState.isStartingOrStopping) return;
    appState.isStartingOrStopping = true;
    try {
      if (window.QuickCastRecorder.state.isRecording) {
        els.finalizeProgressBox.classList.remove('hidden');
        els.finalizeProgressLabel.textContent = 'Finalizing MP4 recording';
        els.finalizeProgressFill.style.setProperty('--fill-scale', '0.1');
        els.finalizeProgressPct.textContent = '10%';
        try {
          await window.QuickCastRecorder.stopRecording(reasonNotice);
        } catch (err) {
          els.finalizeProgressBox.classList.add('hidden');
          showToast(`Failed to save recording: ${err.message || err}`);
        }
        return;
      }

      try {
        await window.QuickCastRecorder.startRecording({
          settings: appState.settings,
          source: appState.selectedSource,
          caseId: els.caseIdInput.value.trim(),
          countdownUi: {
            overlay: els.countdownOverlay,
            number: els.countdownNumber,
            cancelBtn: els.btnCancelCountdown,
          },
        });
      } catch (err) {
        await window.QuickCastRecorder.startMicMeter(appState.settings.selectedMicId);
        showToast(`Could not start recording: ${err.message || err}`);
      }
    } finally {
      appState.isStartingOrStopping = false;
    }
  }

  function populateDeviceSelects({ mics, cameras }) {
    const s = appState.settings;
    const prevMic = els.micSelect.value || s?.selectedMicId || 'default';
    els.micSelect.innerHTML = '';
    if (mics.length === 0) {
      const opt = document.createElement('option');
      opt.value = 'none';
      opt.textContent = 'No microphone detected (screen-only OK)';
      els.micSelect.appendChild(opt);
      els.micStatusTag.textContent = 'No mic found';
    } else {
      mics.forEach((m, idx) => {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `Microphone ${idx + 1}`;
        els.micSelect.appendChild(opt);
      });
      if ([...els.micSelect.options].some((o) => o.value === prevMic)) {
        els.micSelect.value = prevMic;
      }
      els.micStatusTag.textContent = s?.micEnabled ? 'Mic ready' : 'Mic muted';
    }

    const prevCam = els.cameraSelect.value || s?.selectedCameraId || 'default';
    els.cameraSelect.innerHTML = '';
    if (cameras.length === 0) {
      const opt = document.createElement('option');
      opt.value = 'none';
      opt.textContent = 'No camera detected';
      els.cameraSelect.appendChild(opt);
    } else {
      cameras.forEach((c, idx) => {
        const opt = document.createElement('option');
        opt.value = c.deviceId;
        opt.textContent = c.label || `Camera ${idx + 1}`;
        els.cameraSelect.appendChild(opt);
      });
      if ([...els.cameraSelect.options].some((o) => o.value === prevCam)) {
        els.cameraSelect.value = prevCam;
      }
    }

    const notices = [];
    if (mics.length === 0) notices.push('No microphone found');
    if (cameras.length === 0 && s?.cameraEnabled) notices.push('No camera found');
    if (notices.length > 0) {
      els.heroDeviceNotice.textContent = `${notices.join(', ')}; screen-only recording still works.`;
      els.heroDeviceNotice.classList.remove('hidden');
    } else {
      els.heroDeviceNotice.classList.add('hidden');
    }
  }

  async function bootstrap() {
    [
      'navHomeBtn', 'navSettingsBtn', 'homeView', 'editorView', 'settingsView',
      'recoveryBanner', 'recoveryDetails', 'btnRecoverSession', 'btnDiscardSession',
      'welcomePanel', 'welcomeFolderPath', 'btnDismissWelcome',
      'tallyGate', 'deckStateBadge', 'deckTimecode',
      'btnHeroRecord', 'heroRecordDot', 'heroRecordLabel', 'heroSummary', 'heroDeviceNotice',
      'caseIdInput', 'filenamePreview', 'btnTestSetup',
      'btnSourceScreen', 'btnSourceWindow', 'btnSourceRegion', 'btnChangeSource', 'selectedSourceLabel',
      'btnQual1080', 'btnQual720', 'btnFps30', 'btnFps60', 'toggleCountdown',
      'micSelect', 'btnMicToggle', 'micMeterFill', 'micStatusTag', 'toggleComputerAudio',
      'toggleCamera', 'cameraSelect', 'btnCameraMirror', 'cameraCornerSelect',
      'toggleClickHighlight', 'toggleKeystrokeOverlay',
      'hkHintRecord', 'hkHintPause', 'hkHintChapter', 'hkHintAnnotate',
      'hkValRecord', 'hkValPause', 'hkValChapter', 'hkValAnnotate', 'btnResetHotkeys',
      'finalizeProgressBox', 'finalizeProgressLabel', 'finalizeProgressPct', 'finalizeProgressFill',
      'presetsGrid', 'btnSavePreset',
      'librarySection', 'libraryCount', 'librarySearchInput', 'btnImportMp4', 'btnRefreshLibrary', 'libraryEmpty', 'libraryGrid',
      'settingsSaveFolder', 'btnPickSaveFolder', 'btnOpenSaveFolder', 'settingsDefaultQuality',
      'settingsDefaultFps', 'settingsHardwareEncoder',
      'settingsCountdown', 'settingsComputerAudio', 'settingsSilenceThreshold',
      'settingsCamSize', 'settingsCamPos', 'settingsCamMirror', 'btnShowWelcomeAgain',
      'btnCheckUpdates', 'updateStatusText', 'settingsVersionLabel',
      'sourcePickerModal', 'sourceModalTitle', 'btnCloseSourceModal', 'sourceModalGrid',
      'selfTestModal', 'btnCloseSelfTest', 'selfTestStatus', 'selfTestVideo', 'btnRunSelfTest',
      'dialogModal', 'dialogTitle', 'dialogBody', 'btnDialogClose', 'btnDialogCancel', 'btnDialogConfirm',
      'countdownOverlay', 'countdownNumber', 'btnCancelCountdown', 'toast',
    ].forEach((id) => {
      els[id] = $(id);
    });

    appState.settings = await window.quickcast.getSettings();
    appState.displays = await window.quickcast.getDisplays();

    if (appState.settings.selectedSourceId) {
      const sources = await window.quickcast.listSources();
      appState.selectedSource = sources.find((s) => s.id === appState.settings.selectedSourceId) || null;
    }

    renderSettingsUi();
    updateFilenamePreview();
    if (window.quickcast.syncLibraryFolder) {
      await window.quickcast.syncLibraryFolder().catch(() => {});
    }
    await refreshLibrary();
    await refreshRecoveries();
    if (window.QuickCastRecorder?.syncPreviewBubble && appState.settings) {
      window.QuickCastRecorder.syncPreviewBubble(appState.settings, true);
    }

    // Initialize Editor
    window.QuickCastEditor.init({
      onBack: () => switchTab('home'),
      onRecordUpdated: async () => {
        await refreshLibrary();
      },
      onRecordDeleted: async () => {
        await refreshLibrary();
      },
      onToast: showToast,
      onShowDialog: showDialog,
    });

    // Hook Recorder callbacks
    window.QuickCastRecorder.state.onMeterLevel = (pct) => {
      const clamped = Math.max(0, Math.min(1, (Number(pct) || 0) / 100));
      els.micMeterFill.style.setProperty('--fill-scale', clamped.toFixed(3));
    };
    window.QuickCastRecorder.state.onDevicesUpdated = populateDeviceSelects;
    window.QuickCastRecorder.state.onToast = showToast;
    window.QuickCastRecorder.state.onStateChanged = (recState) => {
      const isRec = Boolean(recState.isRecording);
      const isPaused = isRec && Boolean(recState.paused);
      els.btnHeroRecord.classList.toggle('is-recording', isRec);
      els.heroRecordDot.classList.toggle('is-recording', isRec);
      els.tallyGate.classList.toggle('is-recording', isRec && !isPaused);
      els.tallyGate.classList.toggle('is-paused', isPaused);
      els.deckStateBadge.textContent = isPaused ? 'Paused' : isRec ? 'Recording' : 'Ready';
      els.deckTimecode.textContent = isRec ? fmtDuration(recState.elapsedSec) : '00:00';
      els.heroRecordLabel.textContent = isRec
        ? `Stop recording (${fmtDuration(recState.elapsedSec)})`
        : 'Record';
    };
    window.QuickCastRecorder.state.onFinalizeDone = async (savedRecord) => {
      els.finalizeProgressBox.classList.add('hidden');
      await window.QuickCastRecorder.startMicMeter(appState.settings.selectedMicId);
      await refreshLibrary();
      if (savedRecord) {
        showToast('Recording saved as MP4.');
        openInEditor(savedRecord);
      }
    };

    await window.QuickCastRecorder.enumerateDevices();
    await window.QuickCastRecorder.startMicMeter(appState.settings.selectedMicId);

    // Header navigation
    els.navHomeBtn.addEventListener('click', () => switchTab('home'));
    els.navSettingsBtn.addEventListener('click', () => switchTab('settings'));

    // Welcome & Crash Recovery
    els.btnDismissWelcome.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({ hasSeenWelcome: true });
      renderSettingsUi();
    });

    els.btnRecoverSession.addEventListener('click', async () => {
      const top = appState.pendingRecoveries[0];
      if (!top) return;
      els.finalizeProgressBox.classList.remove('hidden');
      els.finalizeProgressLabel.textContent = 'Recovering unfinished recording…';
      try {
        const recovered = await window.quickcast.recoverSession(top.sessionId);
        els.finalizeProgressBox.classList.add('hidden');
        await refreshRecoveries();
        await refreshLibrary();
        showToast('Unfinished recording recovered!');
        if (recovered) openInEditor(recovered);
      } catch (err) {
        els.finalizeProgressBox.classList.add('hidden');
        showToast(`Recovery failed: ${err.message || err}`);
      }
    });

    els.btnDiscardSession.addEventListener('click', async () => {
      const top = appState.pendingRecoveries[0];
      if (!top) return;
      await window.quickcast.discardRecovery(top.sessionId);
      await refreshRecoveries();
      showToast('Unfinished recording discarded.');
    });

    // Hero Record & Case ID
    els.btnHeroRecord.addEventListener('click', handleStartOrStop);
    els.caseIdInput.addEventListener('input', updateFilenamePreview);

    // Source selection
    els.btnSourceScreen.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({
        sourceType: 'screen',
        selectedSourceId: null,
        activePresetId: null,
      });
      appState.selectedSource = null;
      renderSettingsUi();
      if (appState.displays.length > 1) {
        await openSourcePickerModal('screen');
      }
    });

    els.btnSourceWindow.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({
        sourceType: 'window',
        activePresetId: null,
      });
      renderSettingsUi();
      await openSourcePickerModal('window');
    });

    if (els.btnSourceRegion) {
      els.btnSourceRegion.addEventListener('click', async () => {
        const reg = await window.quickcast.selectCaptureRegion(null);
        if (!reg) return;
        appState.selectedSource = null;
        appState.settings = await window.quickcast.updateSettings({
          sourceType: 'region',
          captureRegion: reg,
          selectedSourceId: null,
          activePresetId: null,
        });
        renderSettingsUi();
        showToast(`Selected region (${reg.width}x${reg.height}).`);
      });
    }

    els.btnChangeSource.addEventListener('click', async () => {
      if (appState.settings.sourceType === 'region') {
        const reg = await window.quickcast.selectCaptureRegion(appState.settings.captureRegion?.displayId || null);
        if (reg) {
          appState.settings = await window.quickcast.updateSettings({ captureRegion: reg });
          renderSettingsUi();
        }
        return;
      }
      await openSourcePickerModal(appState.settings.sourceType === 'window' ? 'window' : 'screen');
    });

    els.btnCloseSourceModal.addEventListener('click', () => {
      els.sourcePickerModal.classList.add('hidden');
    });

    // Quality, Countdown, Audio, Camera, Tutorial aids
    els.btnQual1080.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({
        quality: '1080p',
        lowBitrateMode: false,
        activePresetId: null,
      });
      renderSettingsUi();
    });

    els.btnQual720.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({
        quality: '720p',
        lowBitrateMode: false,
        activePresetId: null,
      });
      renderSettingsUi();
    });

    if (els.btnFps30) {
      els.btnFps30.addEventListener('click', async () => {
        appState.settings = await window.quickcast.updateSettings({ fps: 30, activePresetId: null });
        renderSettingsUi();
      });
    }
    if (els.btnFps60) {
      els.btnFps60.addEventListener('click', async () => {
        appState.settings = await window.quickcast.updateSettings({ fps: 60, activePresetId: null });
        renderSettingsUi();
      });
    }

    els.toggleCountdown.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        countdown: els.toggleCountdown.checked,
      });
      renderSettingsUi();
    });

    els.micSelect.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        selectedMicId: els.micSelect.value,
      });
      await window.QuickCastRecorder.startMicMeter(els.micSelect.value);
    });

    els.btnMicToggle.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({
        micEnabled: !appState.settings.micEnabled,
      });
      renderSettingsUi();
    });

    els.toggleComputerAudio.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        computerAudio: els.toggleComputerAudio.checked,
      });
      renderSettingsUi();
    });

    els.toggleCamera.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        cameraEnabled: els.toggleCamera.checked,
      });
      renderSettingsUi();
      await window.QuickCastRecorder.syncPreviewBubble(appState.settings, appState.activeTab === 'home');
    });

    els.cameraSelect.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        selectedCameraId: els.cameraSelect.value,
      });
      await window.QuickCastRecorder.syncPreviewBubble(appState.settings, appState.activeTab === 'home');
    });

    els.btnCameraMirror.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({
        cameraMirror: !appState.settings.cameraMirror,
      });
      renderSettingsUi();
      await window.QuickCastRecorder.syncPreviewBubble(appState.settings, appState.activeTab === 'home');
    });

    document.querySelectorAll('.cam-size-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        appState.settings = await window.quickcast.updateSettings({
          cameraSize: btn.dataset.size,
        });
        renderSettingsUi();
        await window.QuickCastRecorder.syncPreviewBubble(appState.settings, appState.activeTab === 'home');
      });
    });

    els.cameraCornerSelect.addEventListener('change', async () => {
      const preset = els.cameraCornerSelect.value;
      if (preset === 'custom') return;
      const pos = window.QuickCastRecorder.getCornerNormalized(preset);
      appState.settings = await window.quickcast.updateSettings({ cameraPosition: pos });
      renderSettingsUi();
      await window.QuickCastRecorder.syncPreviewBubble(appState.settings, appState.activeTab === 'home');
    });

    els.toggleClickHighlight.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        clickHighlight: els.toggleClickHighlight.checked,
      });
    });

    els.toggleKeystrokeOverlay.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        keystrokeOverlay: els.toggleKeystrokeOverlay.checked,
      });
    });

    // Save custom preset
    els.btnSavePreset.addEventListener('click', () => {
      showDialog({
        title: 'Save Current Settings as Preset',
        fields: [
          { id: 'name', label: 'Preset Name', placeholder: 'e.g. Customer Bug Repro' },
          { id: 'desc', label: 'Short Description (optional)', placeholder: 'Auto-generated if left blank' },
        ],
        confirmText: 'Save Preset',
        onConfirm: async (vals) => {
          appState.settings = await window.quickcast.saveCustomPreset(vals.name, vals.desc);
          renderSettingsUi();
          showToast(`Saved preset "${vals.name}".`);
        },
      });
    });

    // Self-Test ("Test my setup")
    els.btnTestSetup.addEventListener('click', () => {
      els.selfTestVideo.srcObject = null;
      els.selfTestVideo.src = '';
      els.selfTestVideo.controls = false;
      els.selfTestStatus.textContent = 'Ready to record a 3-second test clip using your selected microphone and camera.';
      els.selfTestModal.classList.remove('hidden');
    });

    els.btnRunSelfTest.addEventListener('click', async () => {
      if (appState.selfTestCleanup) {
        appState.selfTestCleanup();
        appState.selfTestCleanup = null;
      }
      els.btnRunSelfTest.disabled = true;
      appState.selfTestCleanup = await window.QuickCastRecorder.runSelfTest({
        micId: appState.settings.selectedMicId,
        cameraId: appState.settings.selectedCameraId,
        videoEl: els.selfTestVideo,
        statusEl: els.selfTestStatus,
      });
      els.btnRunSelfTest.disabled = false;
    });

    els.btnCloseSelfTest.addEventListener('click', () => {
      if (appState.selfTestCleanup) {
        appState.selfTestCleanup();
        appState.selfTestCleanup = null;
      }
      els.selfTestModal.classList.add('hidden');
    });

    // Library search, sync & import
    els.librarySearchInput.addEventListener('input', renderLibrary);
    els.btnRefreshLibrary.addEventListener('click', async () => {
      if (window.quickcast.syncLibraryFolder) {
        const res = await window.quickcast.syncLibraryFolder();
        if (res?.added > 0) showToast(`Added ${res.added} MP4 file(s) from save folder.`);
      }
      await refreshLibrary();
    });

    if (els.btnImportMp4) {
      els.btnImportMp4.addEventListener('click', async () => {
        const paths = await window.quickcast.pickMp4ToImport();
        if (!paths || paths.length === 0) return;
        const res = await window.quickcast.importMp4Files(paths);
        await refreshLibrary();
        if (res?.imported?.length > 0) {
          showToast(`Imported ${res.imported.length} MP4 file(s).`);
        }
      });
    }

    if (els.librarySection) {
      els.librarySection.addEventListener('dragover', (e) => {
        e.preventDefault();
        els.librarySection.classList.add('is-dragover');
      });
      els.librarySection.addEventListener('dragleave', () => {
        els.librarySection.classList.remove('is-dragover');
      });
      els.librarySection.addEventListener('drop', async (e) => {
        e.preventDefault();
        els.librarySection.classList.remove('is-dragover');
        const files = Array.from(e.dataTransfer?.files || [])
          .map((f) => f.path)
          .filter((p) => p && /\.mp4$/i.test(p));
        if (files.length === 0) return;
        const res = await window.quickcast.importMp4Files(files);
        await refreshLibrary();
        if (res?.imported?.length > 0) {
          showToast(`Imported ${res.imported.length} MP4 file(s).`);
        }
      });
    }

    // Settings view handlers
    els.btnPickSaveFolder.addEventListener('click', async () => {
      const updated = await window.quickcast.pickSaveFolder();
      if (updated) {
        appState.settings = updated;
        renderSettingsUi();
        showToast('Save folder updated.');
      }
    });

    els.btnOpenSaveFolder.addEventListener('click', () => {
      window.quickcast.openContainingFolder(null);
    });

    els.settingsDefaultQuality.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        quality: els.settingsDefaultQuality.value,
      });
      renderSettingsUi();
    });

    if (els.settingsDefaultFps) {
      els.settingsDefaultFps.addEventListener('change', async () => {
        appState.settings = await window.quickcast.updateSettings({
          fps: Number(els.settingsDefaultFps.value) === 60 ? 60 : 30,
        });
        renderSettingsUi();
      });
    }

    if (els.settingsHardwareEncoder) {
      els.settingsHardwareEncoder.addEventListener('change', async () => {
        appState.settings = await window.quickcast.updateSettings({
          hardwareEncoding: els.settingsHardwareEncoder.value,
        });
        renderSettingsUi();
      });
    }

    // Customizable Global Hotkeys
    document.querySelectorAll('.hk-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const keyName = btn.dataset.hk;
        btn.textContent = 'Press shortcut...';
        const onKey = async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
          const parts = [];
          if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
          if (e.altKey) parts.push('Alt');
          if (e.shiftKey) parts.push('Shift');
          if (parts.length === 0) {
            showToast('Include Ctrl, Alt, or Shift in a global shortcut.');
            window.removeEventListener('keydown', onKey, true);
            btn.textContent = 'Change';
            return;
          }
          const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
          parts.push(k);
          const accel = parts.join('+');
          window.removeEventListener('keydown', onKey, true);
          btn.textContent = 'Change';
          appState.settings = await window.quickcast.updateSettings({
            hotkeys: { [keyName]: accel },
          });
          renderSettingsUi();
          const status = await window.quickcast.getHotkeyStatus();
          if (status?.failed?.some((f) => f.action === keyName || f.accelerator === accel)) {
            showToast(`Shortcut ${accel.replace(/CommandOrControl/g, 'Ctrl')} is in use by another app.`);
          } else {
            showToast(`Shortcut updated to ${accel.replace(/CommandOrControl/g, 'Ctrl')}.`);
          }
        };
        window.addEventListener('keydown', onKey, true);
      });
    });

    if (els.btnResetHotkeys) {
      els.btnResetHotkeys.addEventListener('click', async () => {
        appState.settings = await window.quickcast.updateSettings({
          hotkeys: {
            toggleRecord: 'CommandOrControl+Shift+R',
            togglePause: 'CommandOrControl+Shift+P',
            addChapter: 'CommandOrControl+Shift+M',
            toggleAnnotate: 'CommandOrControl+Shift+D',
          },
        });
        renderSettingsUi();
        showToast('Global hotkeys reset to defaults.');
      });
    }

    els.settingsCountdown.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        countdown: els.settingsCountdown.checked,
      });
      renderSettingsUi();
    });

    els.settingsComputerAudio.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({
        computerAudio: els.settingsComputerAudio.checked,
      });
      renderSettingsUi();
    });

    els.settingsSilenceThreshold.addEventListener('change', async () => {
      const v = Math.max(0.4, Number(els.settingsSilenceThreshold.value) || 1.5);
      appState.settings = await window.quickcast.updateSettings({ silenceThresholdSec: v });
      renderSettingsUi();
    });

    els.settingsCamSize.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({ cameraSize: els.settingsCamSize.value });
      renderSettingsUi();
    });

    els.settingsCamPos.addEventListener('change', async () => {
      const pos = window.QuickCastRecorder.getCornerNormalized(els.settingsCamPos.value);
      appState.settings = await window.quickcast.updateSettings({ cameraPosition: pos });
      renderSettingsUi();
    });

    els.settingsCamMirror.addEventListener('change', async () => {
      appState.settings = await window.quickcast.updateSettings({ cameraMirror: els.settingsCamMirror.checked });
      renderSettingsUi();
    });

    els.btnShowWelcomeAgain.addEventListener('click', async () => {
      appState.settings = await window.quickcast.updateSettings({ hasSeenWelcome: false });
      renderSettingsUi();
      switchTab('home');
    });

    if (els.settingsVersionLabel) {
      els.settingsVersionLabel.textContent = `QuickCast v${window.quickcast.appVersion || '1.0.1'}`;
    }

    if (els.btnCheckUpdates) {
      els.btnCheckUpdates.addEventListener('click', async () => {
        els.btnCheckUpdates.disabled = true;
        els.updateStatusText.textContent = 'Checking GitHub Releases...';
        els.updateStatusText.innerHTML = 'Checking GitHub Releases...';
        try {
          const res = await window.quickcast.checkForUpdates();
          if (res.updateAvailable) {
            els.updateStatusText.innerHTML = '';
            const link = document.createElement('button');
            link.type = 'button';
            link.className = 'btn-secondary btn-sm';
            link.textContent = `Update available: v${res.latestVersion} (Open release)`;
            link.addEventListener('click', () => window.quickcast.openExternalUrl(res.releaseUrl));
            els.updateStatusText.appendChild(link);
          } else {
            els.updateStatusText.textContent = `Up to date (v${res.currentVersion})`;
          }
        } catch (err) {
          els.updateStatusText.textContent = `Could not check updates: ${err.message || err}`;
        } finally {
          els.btnCheckUpdates.disabled = false;
        }
      });
    }

    // Global hotkeys & Floating Control Bar commands
    window.quickcast.onHotkey((action) => {
      if (action === 'toggle-record') handleStartOrStop();
      else if (action === 'toggle-pause') window.QuickCastRecorder.togglePause();
      else if (action === 'add-chapter') window.QuickCastRecorder.addChapterMarker();
    });

    window.quickcast.onControlBarCommand((cmd) => {
      if (cmd === 'stop') handleStartOrStop();
      else if (cmd === 'toggle-pause') window.QuickCastRecorder.togglePause();
      else if (cmd === 'toggle-mute') window.QuickCastRecorder.toggleMute();
      else if (cmd === 'toggle-camera') window.QuickCastRecorder.toggleCameraVisibility(appState.settings);
      else if (cmd === 'toggle-annotate') {
        window.quickcast.setAnnotateMode(!window.QuickCastRecorder.state.annotateActive);
      } else if (cmd === 'add-chapter') window.QuickCastRecorder.addChapterMarker();
    });

    if (window.quickcast.onAnnotateStrokes) {
      window.quickcast.onAnnotateStrokes((strokes) => {
        window.QuickCastRecorder.handleAnnotationStrokes(strokes);
      });
    }
    if (window.quickcast.onAnnotateModeChanged) {
      window.quickcast.onAnnotateModeChanged((active) => {
        window.QuickCastRecorder.setAnnotateActive(active);
      });
    }

    window.quickcast.onSourceClosed((info) => {
      if (window.QuickCastRecorder.state.isRecording) {
        handleStartOrStop(
          `"${info?.sourceName || 'Recorded window'}" closed — stopping gracefully and saving captured video.`
        );
      }
    });

    if (window.quickcast.onInputOverlayWarning) {
      window.quickcast.onInputOverlayWarning((msg) => {
        if (msg) showToast(msg);
      });
    }

    window.quickcast.onInputEvent((evt) => {
      window.QuickCastRecorder.handleInputEvent(evt);
    });

    window.quickcast.onBubbleMoved((pos) => {
      window.QuickCastRecorder.handleBubbleMoved(pos);
      if (appState.settings) {
        appState.settings.cameraPosition = pos;
        els.cameraCornerSelect.value = pos.preset || 'custom';
      }
    });

    window.quickcast.onFinalizeProgress((pct) => {
      const clamped = Math.max(0, Math.min(1, (Number(pct) || 0) / 100));
      els.finalizeProgressFill.style.setProperty('--fill-scale', clamped.toFixed(3));
      els.finalizeProgressPct.textContent = `${pct}%`;
    });
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
