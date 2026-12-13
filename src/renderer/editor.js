(function (global) {
  const Selection =
    global.QuickCastTimelineSelection ||
    (typeof globalThis !== 'undefined' ? globalThis.QuickCastTimelineSelection : null) ||
    (typeof require === 'function' ? require('./timeline-selection') : null);

  function toFileUrl(filePath) {
    if (!filePath) return '';
    let normalized = String(filePath).replace(/\\/g, '/');
    if (normalized.startsWith('/')) normalized = normalized.slice(1);
    return `file:///${encodeURI(normalized).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
  }

  class QuickCastEditor {
    constructor(api, showToast, onLibraryChanged) {
      this.api = api;
      this.showToast = showToast;
      this.onLibraryChanged = onLibraryChanged;

      this.recording = null;
      this.duration = 0;
      this.selectionState = Selection.createDefaultSelection(0);
      this.sections = this.selectionState.sections;
      this.activeSectionId = this.selectionState.activeSectionId;
      this.trimStart = 0;
      this.trimEnd = 0;
      this.cuts = [];
      this.undoStack = [];
      this.cutLabels = new Map();
      this.blurs = [];
      this.chapters = [];
      this.detectedSilences = [];
      this.crop = null;
      this.isCropping = false;
      this.cropAspect = 'original';
      this.cropEditState = null;

      this.isDrawingBlur = false;
      this.dragMode = null; // 'trimStart' | 'trimEnd' | 'handle' | 'seek' | 'select'
      this.timelineDrag = null;
      this.draftSelection = null;
      this.blurStartPt = null;
      this.blurDraftRect = null;
      this.blurEditState = null;
      this.waveformPeaks = [];
      this.hasExportedCurrentEdits = false;
      this.lastExported = null;
      this._pendingRestore = null;

      this._bindElements();
      this._bindEvents();
    }

    _bindElements() {
      this.video = document.getElementById('editorVideo');
      this.blurCanvas = document.getElementById('blurOverlayCanvas');
      this.blurCtx = this.blurCanvas.getContext('2d');

      this.titleEl = document.getElementById('editorTitle');
      this.subtitleEl = document.getElementById('editorSubtitle');
      this.playPauseBtn = document.getElementById('edPlayPauseBtn');
      this.timeDisplay = document.getElementById('edTimeDisplay');
      this.keptDisplay = document.getElementById('edKeptDisplay');

      this.trackEl = document.getElementById('timelineTrack');
      this.waveformCanvas = document.getElementById('timelineWaveformCanvas');
      this.waveformCtx = this.waveformCanvas && this.waveformCanvas.getContext ? this.waveformCanvas.getContext('2d') : null;
      this.hoverTooltipEl = document.getElementById('timelineHoverTooltip');
      this.keptBarEl = document.getElementById('timelineKeptBar');
      this.sectionsLayerEl = document.getElementById('timelineSectionsLayer');
      this.draftBandEl = document.getElementById('timelineDraftBand');
      this.cutsLayerEl = document.getElementById('timelineCutsLayer');
      this.markersLayerEl = document.getElementById('timelineMarkersLayer');
      this.trimStartHandle = document.getElementById('trimStartHandle');
      this.trimEndHandle = document.getElementById('trimEndHandle');
      this.playheadEl = document.getElementById('timelinePlayhead');

      this.trimStartInput = document.getElementById('trimStartInput');
      this.trimEndInput = document.getElementById('trimEndInput');
      this.cutStartInput = document.getElementById('cutStartInput');
      this.cutEndInput = document.getElementById('cutEndInput');
      this.sectionsListEl = document.getElementById('sectionsList');
      this.cutsListEl = document.getElementById('cutsList');

      this.silenceThresholdInput = document.getElementById('silenceThresholdInput');
      this.silencePreviewBox = document.getElementById('silencePreviewBox');
      this.silenceSummaryEl = document.getElementById('silenceSummary');

      this.toggleDrawBlurBtn = document.getElementById('edToggleDrawBlurBtn');
      this.blurDrawHint = document.getElementById('blurDrawHint');
      this.blursListEl = document.getElementById('blursList');
      this.markersListEl = document.getElementById('markersList');

      this.cropOverlay = document.getElementById('cropOverlay');
      this.cropBox = document.getElementById('cropBox');
      this.toggleCropBtn = document.getElementById('edToggleCropBtn');
      this.resetCropBtn = document.getElementById('edResetCropBtn');
      this.cropAspectSeg = document.getElementById('cropAspectSeg');
      this.cropReadout = document.getElementById('edCropReadout');

      this.progressCard = document.getElementById('editorProgressCard');
      this.progressLabel = document.getElementById('editorProgressLabel');
      this.progressPct = document.getElementById('editorProgressPct');
      this.progressFill = document.getElementById('editorProgressFill');
      this.cancelExportBtn = document.getElementById('edCancelExportBtn');

      this.exportResultCard = document.getElementById('editorExportResult');
      this.exportResultTitle = document.getElementById('edExportResultTitle');
      this.exportResultSub = document.getElementById('edExportResultSub');
    }

    _bindEvents() {
      this.playPauseBtn.addEventListener('click', () => this.togglePlay());

      this.video.addEventListener('loadedmetadata', () => {
        if (!this.duration || this.duration < 0.1) {
          this.duration = this.video.duration || 0;
          if (!this.selectionState || this.selectionState.isPristineFullClip || this.selectionState.sections.length === 0) {
            this._applySelectionState(Selection.createDefaultSelection(this.duration), { markDirty: false });
          } else {
            this.selectionState.duration = this.duration;
          }
        }
        if (this._pendingRestore) {
          const { time, play } = this._pendingRestore;
          this._pendingRestore = null;
          this.video.currentTime = Math.max(0, Math.min(this.duration || time, time));
          if (play) {
            this.video.play().catch(() => {});
          }
        }
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this._renderBlurOverlay();
        this._renderCropOverlay();
        this._updateCropReadout();
      });

      this.video.addEventListener('timeupdate', () => {
        const t = this.video.currentTime;
        const sections = this.selectionState ? this.selectionState.sections : [];
        if (sections.length > 0 && !this.video.paused) {
          const firstStart = sections[0].start;
          const lastEnd = sections[sections.length - 1].end;
          if (t < firstStart - 0.04) {
            this.video.currentTime = firstStart;
          } else if (t >= lastEnd) {
            this.video.pause();
            this.video.currentTime = firstStart;
          } else {
            for (let i = 0; i < sections.length - 1; i += 1) {
              if (t >= sections[i].end - 0.04 && t < sections[i + 1].start - 0.04) {
                this.video.currentTime = sections[i + 1].start;
                break;
              }
            }
          }
        } else if (t >= this.trimEnd && !this.video.paused) {
          this.video.pause();
          this.video.currentTime = this.trimStart;
        }
        this._updateTimeDisplay();
        this._renderPlayhead();
        this._renderBlurOverlay();
      });

      this.video.addEventListener('play', () => {
        this.playPauseBtn.textContent = 'Pause';
      });
      this.video.addEventListener('pause', () => {
        this.playPauseBtn.textContent = 'Play';
      });

      // Timeline handle dragging, section selection & seeking
      this.trimStartHandle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        const sections = this.selectionState.sections;
        const secId = (this.trimStartHandle.dataset && this.trimStartHandle.dataset.sectionId) || (sections[0] && sections[0].id);
        this.dragMode = 'trimStart';
        this.timelineDrag = {
          mode: 'handle',
          sectionId: secId,
          edge: 'start',
          startState: Selection.cloneState(this.selectionState),
          changed: false
        };
      });
      this.trimEndHandle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        const sections = this.selectionState.sections;
        const last = sections[sections.length - 1];
        const secId = (this.trimEndHandle.dataset && this.trimEndHandle.dataset.sectionId) || (last && last.id);
        this.dragMode = 'trimEnd';
        this.timelineDrag = {
          mode: 'handle',
          sectionId: secId,
          edge: 'end',
          startState: Selection.cloneState(this.selectionState),
          changed: false
        };
      });
      this.trackEl.addEventListener('mousedown', (e) => {
        if (this.duration <= 0) return;
        const t = this._timeFromClientX(e.clientX);
        const startX = Number(e.clientX) || 0;
        const hitSection = Selection.findSectionAtTime(this.selectionState, t);
        const shouldSelect = this.selectionState.isPristineFullClip || !hitSection || Boolean(e.shiftKey);

        this.timelineDrag = {
          mode: shouldSelect ? 'selectCandidate' : 'seek',
          startX,
          startTime: t,
          currentTime: t,
          hitSectionId: hitSection ? hitSection.id : null,
          moved: false
        };
        if (!shouldSelect) {
          this.dragMode = 'seek';
          this.video.currentTime = t;
          this._updateTimeDisplay();
          this._renderPlayhead();
          this._renderBlurOverlay();
        } else {
          this.dragMode = 'select';
        }
      });
      this.trackEl.addEventListener('mousemove', (e) => {
        if (!this.hoverTooltipEl || !this.duration) return;
        const rect = this.trackEl.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const sec = ratio * this.duration;
        this.hoverTooltipEl.textContent = `${sec.toFixed(1)}s`;
        this.hoverTooltipEl.style.left = `${(ratio * 100).toFixed(2)}%`;
        this.hoverTooltipEl.classList.remove('hidden');
      });
      this.trackEl.addEventListener('mouseleave', () => {
        if (this.hoverTooltipEl) this.hoverTooltipEl.classList.add('hidden');
      });
      window.addEventListener('mousemove', (e) => {
        if (this.timelineDrag) {
          this._handleTimelinePointer(e);
        }
      });
      window.addEventListener('mouseup', (e) => {
        if (this.timelineDrag) {
          this._finishTimelineDrag(e);
        }
        this.dragMode = null;
        this.timelineDrag = null;
      });

      this.trimStartInput.addEventListener('change', () => {
        const active = Selection.getActiveSection(this.selectionState);
        if (!active) return;
        const raw = Number(this.trimStartInput.value);
        if (!Number.isFinite(raw)) return this._syncInputs();
        const next = Selection.resizeSection(this.selectionState, active.id, 'start', raw);
        this._applySelectionState(next, { pushUndo: true });
        const updated = Selection.getActiveSection(this.selectionState);
        if (updated) this.video.currentTime = updated.start;
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this._renderBlurOverlay();
      });

      this.trimEndInput.addEventListener('change', () => {
        const active = Selection.getActiveSection(this.selectionState);
        if (!active) return;
        const raw = Number(this.trimEndInput.value);
        if (!Number.isFinite(raw)) return this._syncInputs();
        const next = Selection.resizeSection(this.selectionState, active.id, 'end', raw);
        this._applySelectionState(next, { pushUndo: true });
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this._renderBlurOverlay();
      });

      const setCutStartBtn = document.getElementById('setCutStartBtn');
      if (setCutStartBtn) {
        setCutStartBtn.addEventListener('click', () => {
          const t = Math.max(0, Math.min(this.duration, Number(this.video.currentTime || 0)));
          this.cutStartInput.value = t.toFixed(1);
        });
      }
      const setCutEndBtn = document.getElementById('setCutEndBtn');
      if (setCutEndBtn) {
        setCutEndBtn.addEventListener('click', () => {
          const t = Math.max(0, Math.min(this.duration, Number(this.video.currentTime || 0)));
          this.cutEndInput.value = t.toFixed(1);
        });
      }

      document.getElementById('edAddCutBtn').addEventListener('click', () => {
        const s = Number(this.cutStartInput.value);
        const e = Number(this.cutEndInput.value);
        if (!Number.isFinite(s) || !Number.isFinite(e) || e - s < 0.2) {
          return this.showToast('Cut range must be at least 0.2 seconds.');
        }
        const next = Selection.subtractCut(this.selectionState, s, e);
        this._applySelectionState(next, { pushUndo: true });
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        if (next.resetToFull) {
          this.showToast('All sections removed — full clip restored.');
        }
      });

      document.getElementById('edUndoCutBtn').addEventListener('click', () => {
        if (this.undoStack.length === 0) return;
        const prev = this.undoStack.pop();
        this._applySelectionState(prev, { pushUndo: false });
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this._renderBlurOverlay();
      });

      document.getElementById('edResetEditsBtn').addEventListener('click', () => {
        this.undoStack = [];
        this.cutLabels.clear();
        this.blurs = [];
        this.detectedSilences = [];
        this._applySelectionState(Selection.createDefaultSelection(this.duration), { pushUndo: false, markDirty: false });
        this._resetCrop(true);
        this.silencePreviewBox.classList.add('hidden');
        this.video.currentTime = 0;
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderBlurs();
        this._renderTimeline();
        this._renderBlurOverlay();
        this.showToast('All edits reset.');
      });

      // Silence auto-trim
      document.getElementById('edAutoTrimBtn').addEventListener('click', async () => {
        if (!this.recording) return;
        const thresholdSec = Math.max(0.4, Number(this.silenceThresholdInput.value) || 1.5);
        this.showToast(`Scanning for pauses ≥ ${thresholdSec}s...`);
        try {
          const silences = await this.api.detectSilences({
            inputPath: this.recording.filePath,
            thresholdSec
          });
          this.detectedSilences = silences;
          if (silences.length === 0) {
            this.silencePreviewBox.classList.add('hidden');
            return this.showToast(`No pauses longer than ${thresholdSec}s detected.`);
          }
          const totalSec = silences.reduce((acc, s) => acc + s.duration, 0);
          this.silenceSummaryEl.textContent = `Found ${silences.length} pause(s) totaling ${totalSec.toFixed(1)}s.`;
          this.silencePreviewBox.classList.remove('hidden');
        } catch (err) {
          this.showToast(`Silence scan failed: ${err.message}`);
        }
      });

      document.getElementById('edApplySilencesBtn').addEventListener('click', () => {
        let next = Selection.cloneState(this.selectionState);
        for (const s of this.detectedSilences) {
          const cs = Number(s.start.toFixed(2));
          const ce = Number(s.end.toFixed(2));
          this.cutLabels.set(`${cs.toFixed(2)}-${ce.toFixed(2)}`, 'Silence');
          next = Selection.subtractCut(next, cs, ce);
        }
        this._applySelectionState(next, { pushUndo: true });
        this.detectedSilences = [];
        this.silencePreviewBox.classList.add('hidden');
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this.showToast('Silent pauses added to cut list.');
      });

      document.getElementById('edDiscardSilencesBtn').addEventListener('click', () => {
        this.detectedSilences = [];
        this.silencePreviewBox.classList.add('hidden');
      });

      // Blur region drawing directly on video preview
      this.toggleDrawBlurBtn.addEventListener('click', () => {
        if (this.isDrawingBlur) {
          this._exitBlurDrawMode();
        } else {
          if (this.isCropping) this._exitCropMode();
          this.isDrawingBlur = true;
          this.blurCanvas.classList.add('drawing');
          this.blurDrawHint.classList.remove('hidden');
          this.toggleDrawBlurBtn.textContent = 'Cancel draw';
        }
      });

      if (this.toggleCropBtn) {
        this.toggleCropBtn.addEventListener('click', () => {
          if (this.isCropping) this._exitCropMode();
          else this._enterCropMode();
        });
      }

      if (this.resetCropBtn) {
        this.resetCropBtn.addEventListener('click', () => {
          this._resetCrop(false);
        });
      }

      if (this.cropAspectSeg) {
        this.cropAspectSeg.addEventListener('click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('button[data-crop-aspect]') : null;
          if (!btn) return;
          if (!this.isCropping) this._enterCropMode();
          this._applyCropAspect(btn.dataset.cropAspect);
        });
      }

      if (this.cropOverlay) {
        this.cropOverlay.addEventListener('mousedown', (e) => {
          if (!this.isCropping) return;
          const handleEl = e.target && e.target.closest ? e.target.closest('[data-crop-handle]') : null;
          const handle = (handleEl && handleEl.dataset && handleEl.dataset.cropHandle) ||
            (e.target && e.target.dataset && e.target.dataset.cropHandle) || null;
          const mode = handle || 'move';
          const pt = this._getNormalizedVideoPoint(e);
          if (!pt) return;
          if (!this.crop) this.crop = { x: 0, y: 0, width: 1, height: 1 };
          this.cropEditState = {
            mode,
            startPt: pt,
            orig: { ...this.crop }
          };
        });
      }

      this.blurCanvas.addEventListener('mousedown', (e) => {
        const pt = this._getNormalizedVideoPoint(e);
        if (!pt) return;
        if (this.isDrawingBlur) {
          this.blurStartPt = pt;
          this.blurDraftRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
          return;
        }
        const hit = this._hitTestBlur(pt);
        if (hit) {
          const b = this.blurs[hit.index];
          this.blurEditState = {
            index: hit.index,
            mode: hit.mode,
            startPt: pt,
            orig: { x: b.x, y: b.y, w: b.w, h: b.h }
          };
        }
      });

      const handleBlurMove = (e) => {
        if (this.isDrawingBlur && this.blurStartPt) {
          const pt = this._getNormalizedVideoPoint(e);
          if (!pt) return;
          const x = Math.min(this.blurStartPt.x, pt.x);
          const y = Math.min(this.blurStartPt.y, pt.y);
          const w = Math.abs(pt.x - this.blurStartPt.x);
          const h = Math.abs(pt.y - this.blurStartPt.y);
          this.blurDraftRect = { x, y, w, h };
          this._renderBlurOverlay();
          return;
        }
        if (this.blurEditState) {
          const pt = this._getNormalizedVideoPoint(e);
          if (!pt) return;
          const { index, mode, startPt, orig } = this.blurEditState;
          const b = this.blurs[index];
          if (!b) return;
          const dx = pt.x - startPt.x;
          const dy = pt.y - startPt.y;
          const minSize = 0.03;

          if (mode === 'move') {
            b.x = Number(Math.max(0, Math.min(1 - orig.w, orig.x + dx)).toFixed(4));
            b.y = Number(Math.max(0, Math.min(1 - orig.h, orig.y + dy)).toFixed(4));
          } else {
            let nx = orig.x;
            let ny = orig.y;
            let nw = orig.w;
            let nh = orig.h;
            if (mode.includes('e')) nw = Math.max(minSize, Math.min(1 - nx, orig.w + dx));
            if (mode.includes('s')) nh = Math.max(minSize, Math.min(1 - ny, orig.h + dy));
            if (mode.includes('w')) {
              const right = orig.x + orig.w;
              nx = Math.max(0, Math.min(right - minSize, orig.x + dx));
              nw = right - nx;
            }
            if (mode.includes('n')) {
              const bottom = orig.y + orig.h;
              ny = Math.max(0, Math.min(bottom - minSize, orig.y + dy));
              nh = bottom - ny;
            }
            b.x = Number(nx.toFixed(4));
            b.y = Number(ny.toFixed(4));
            b.w = Number(nw.toFixed(4));
            b.h = Number(nh.toFixed(4));
          }
          this.exportedSinceEdit = false;
          this._renderBlurOverlay();
        }
      };

      const handleBlurUp = () => {
        if (this.blurEditState) {
          this.blurEditState = null;
          this._renderBlurs();
        }
        if (!this.isDrawingBlur || !this.blurStartPt) return;
        const draft = this.blurDraftRect;
        this.blurStartPt = null;
        this.blurDraftRect = null;
        if (draft && draft.w > 0.02 && draft.h > 0.02) {
          const cur = this.video.currentTime || 0;
          const start = Number(Math.max(0, cur).toFixed(1));
          const end = Number(Math.min(this.duration, start + 5).toFixed(1));
          this.blurs.push({
            id: `blur-${Date.now()}`,
            x: Number(draft.x.toFixed(4)),
            y: Number(draft.y.toFixed(4)),
            w: Number(draft.w.toFixed(4)),
            h: Number(draft.h.toFixed(4)),
            start,
            end: Math.max(start + 0.5, end)
          });
          this.exportedSinceEdit = false;
          this._exitBlurDrawMode();
          this._renderBlurs();
        }
        this._renderBlurOverlay();
      };

      this.blurCanvas.addEventListener('mousemove', handleBlurMove);
      this.blurCanvas.addEventListener('mouseup', handleBlurUp);
      window.addEventListener('mousemove', (e) => {
        handleBlurMove(e);
        this._handleCropMove(e);
      });
      window.addEventListener('mouseup', () => {
        handleBlurUp();
        this.cropEditState = null;
      });
      window.addEventListener('beforeunload', () => {
        this.releaseMediaHandle();
      });

      // Chapter markers
      document.getElementById('edAddMarkerBtn').addEventListener('click', async () => {
        if (!this.recording) return;
        const t = Number((this.video.currentTime || 0).toFixed(2));
        this.chapters.push({
          timeSec: t,
          title: `Chapter ${this.chapters.length + 1}`
        });
        this.chapters.sort((a, b) => a.timeSec - b.timeSec);
        await this.api.updateRecordingMetadata(this.recording.id, { chapters: this.chapters });
        this._renderMarkers();
        this._renderTimeline();
      });

      // Top action buttons
      document.getElementById('edSaveOriginalBtn').addEventListener('click', () => {
        this.showToast(`Original MP4 kept intact: ${this.recording.fileName}`);
      });
      document.getElementById('edCopyFileBtn').addEventListener('click', async () => {
        if (!this.recording) return;
        await this.api.copyVideoFile(this.recording.filePath);
        this.showToast('Video file copied — paste directly into chat, email, or Finder.');
      });
      const edCopyPathBtn = document.getElementById('edCopyPathBtn');
      if (edCopyPathBtn) {
        edCopyPathBtn.addEventListener('click', async () => {
          if (!this.recording) return;
          await this.api.copyFilePath(this.recording.filePath);
          this.showToast('File path copied.');
        });
      }
      document.getElementById('edRevealBtn').addEventListener('click', () => {
        if (this.recording) this.api.revealInFinder(this.recording.filePath);
      });
      document.getElementById('edRenameBtn').addEventListener('click', async () => {
        if (!this.recording) return;
        const curBase = this.recording.fileName.replace(/\.mp4$/i, '');
        const nextName = window.prompt('Rename recording:', curBase);
        if (!nextName || nextName.trim() === curBase) return;
        const snap = this.releaseMediaHandle();
        try {
          const updated = await this.api.renameRecording(this.recording.id, nextName.trim(), this.recording.caseId);
          this.reloadAfterRename(updated, snap.prevTime, snap.wasPlaying);
          this.onLibraryChanged();
          this.showToast('Recording renamed.');
        } catch (err) {
          this.reloadAfterRename(this.recording, snap.prevTime, false);
          this.showToast(err.message);
        }
      });
      document.getElementById('edDeleteBtn').addEventListener('click', async () => {
        if (!this.recording) return;
        if (!window.confirm(`Delete "${this.recording.fileName}" permanently?`)) return;
        const targetId = this.recording.id;
        this.releaseMediaHandle();
        await this.api.deleteRecording(targetId);
        this.clearRecording();
        this.onLibraryChanged();
        document.getElementById('edBackBtn').click();
        this.showToast('Recording deleted.');
      });

      if (this.cancelExportBtn) {
        this.cancelExportBtn.addEventListener('click', async () => {
          this.cancelExportBtn.disabled = true;
          try {
            await this.api.cancelExport();
          } finally {
            this.cancelExportBtn.disabled = false;
          }
        });
      }

      // Export actions
      document.getElementById('edExportSharePointBtn').addEventListener('click', () => this._runExport('sharepoint'));
      document.getElementById('edExportEmailBtn').addEventListener('click', () => this._runExport('email'));
      document.getElementById('edExportGifBtn').addEventListener('click', () => this._runGifExport());

      document.getElementById('edExportCopyFileBtn').addEventListener('click', async () => {
        if (!this.lastExported) return;
        await this.api.copyVideoFile(this.lastExported.filePath);
        this.showToast('Exported file copied to clipboard.');
      });
      document.getElementById('edExportCopyPathBtn').addEventListener('click', async () => {
        if (!this.lastExported) return;
        await this.api.copyFilePath(this.lastExported.filePath);
        this.showToast('File path copied.');
      });
      document.getElementById('edExportRevealBtn').addEventListener('click', () => {
        if (this.lastExported) this.api.revealInFinder(this.lastExported.filePath);
      });

      this.api.onProgress(({ task, pct }) => {
        if (task === 'export' || task === 'gif') {
          this.progressFill.style.width = `${pct}%`;
          this.progressPct.textContent = `${pct}%`;
        }
      });

      window.addEventListener('keydown', (e) => this._handleKeyDown(e));
      window.addEventListener('resize', () => this._renderBlurOverlay());
    }

    pause() {
      if (this.video && !this.video.paused) {
        this.video.pause();
      }
    }

    releaseMediaHandle() {
      const prevTime = this.video ? (this.video.currentTime || 0) : 0;
      const wasPlaying = this.video ? !this.video.paused : false;
      if (this.video) {
        this.video.pause();
        if (typeof this.video.removeAttribute === 'function') {
          this.video.removeAttribute('src');
        } else {
          this.video.src = '';
        }
        this.video.load();
      }
      return { prevTime, wasPlaying };
    }

    reloadAfterRename(updated, prevTime = 0, wasPlaying = false) {
      this.recording = updated;
      this.titleEl.textContent = updated.fileName;
      this._pendingRestore = { time: prevTime, play: wasPlaying };
      this.video.src = toFileUrl(updated.filePath);
    }

    clearRecording() {
      this.releaseMediaHandle();
      this.recording = null;
      this._pendingRestore = null;
    }

    _exitBlurDrawMode() {
      this.isDrawingBlur = false;
      this.blurStartPt = null;
      this.blurDraftRect = null;
      this.blurCanvas.classList.remove('drawing');
      this.blurDrawHint.classList.add('hidden');
      this.toggleDrawBlurBtn.textContent = 'Draw blur region';
      this._renderBlurOverlay();
    }

    _handleKeyDown(e) {
      const editorView = document.getElementById('editorView');
      if (!editorView || editorView.classList.contains('hidden')) return;
      const modalOpen = ['permissionsModal', 'welcomeModal', 'selfTestModal', 'recoveryModal', 'settingsModal']
        .some((id) => !document.getElementById(id).classList.contains('hidden'));
      if (modalOpen) return;

      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
      }

      if (e.key === 'Escape' && this.isDrawingBlur) {
        e.preventDefault();
        this._exitBlurDrawMode();
        return;
      }

      if (e.key === 'Escape' && this.isCropping) {
        e.preventDefault();
        this._exitCropMode();
        return;
      }

      if (e.key === 'Escape' && this.selectionState && this.selectionState.activeSectionId) {
        e.preventDefault();
        this._applySelectionState(Selection.selectSection(this.selectionState, null), { pushUndo: false, markDirty: false });
        this._syncInputs();
        this._renderSections();
        this._renderTimeline();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        this.togglePlay();
        return;
      }

      if (e.key === 'i' || e.key === 'I') {
        const active = Selection.getActiveSection(this.selectionState);
        if (!active) return;
        e.preventDefault();
        const t = Number((this.video.currentTime || 0).toFixed(2));
        const next = Selection.resizeSection(this.selectionState, active.id, 'start', t);
        this._applySelectionState(next, { pushUndo: true });
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        return;
      }

      if (e.key === 'o' || e.key === 'O') {
        const active = Selection.getActiveSection(this.selectionState);
        if (!active) return;
        e.preventDefault();
        const t = Number((this.video.currentTime || 0).toFixed(2));
        const next = Selection.resizeSection(this.selectionState, active.id, 'end', t);
        this._applySelectionState(next, { pushUndo: true });
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        return;
      }

      if (e.key === '[' || e.key === ']') {
        const { state: next, section } = Selection.cycleSection(this.selectionState, e.key === '[' ? -1 : 1);
        if (!section) return;
        e.preventDefault();
        this._applySelectionState(next, { pushUndo: false, markDirty: false });
        this.video.currentTime = section.start;
        this._syncInputs();
        this._renderSections();
        this._renderTimeline();
        this._renderBlurOverlay();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.selectionState && this.selectionState.activeSectionId) {
          e.preventDefault();
          this._deleteSectionById(this.selectionState.activeSectionId);
          return;
        }
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const activeEl = document.activeElement;
        const handleSectionId = activeEl && activeEl.dataset && activeEl.dataset.sectionId;
        const handleEdge = activeEl && activeEl.dataset && activeEl.dataset.sectionEdge;
        if (activeEl === this.trimStartHandle || activeEl === this.trimEndHandle || (handleSectionId && handleEdge)) {
          const step = e.shiftKey ? 1.0 : 0.1;
          const edge = activeEl === this.trimStartHandle ? 'start' : (activeEl === this.trimEndHandle ? 'end' : handleEdge);
          const sections = this.selectionState.sections;
          const targetId = handleSectionId || (edge === 'start' ? (sections[0] && sections[0].id) : (sections[sections.length - 1] && sections[sections.length - 1].id));
          const sec = sections.find((s) => s.id === targetId);
          if (sec) {
            const next = Selection.resizeSection(this.selectionState, sec.id, edge, sec[edge] + dir * step);
            this._applySelectionState(next, { pushUndo: false });
            const updated = next.sections.find((s) => s.id === sec.id);
            if (updated) this.video.currentTime = updated[edge];
            this._syncInputs();
            this._renderSections();
            this._renderCuts();
            this._renderTimeline();
            this._renderBlurOverlay();
          }
        } else {
          const step = e.shiftKey ? 5 : 1;
          this.video.currentTime = Math.max(0, Math.min(this.duration, (this.video.currentTime || 0) + dir * step));
          this._updateTimeDisplay();
          this._renderPlayhead();
          this._renderBlurOverlay();
        }
      }
    }

    async loadRecording(entry) {
      this.recording = entry;
      this.lastExported = null;
      this.exportResultCard.classList.add('hidden');
      this.progressCard.classList.add('hidden');
      this.silencePreviewBox.classList.add('hidden');

      let probed = null;
      try {
        probed = await this.api.probeVideo(entry.filePath);
      } catch {
        // fallback to entry metadata
      }

      this.duration = (probed && probed.durationSec) || entry.durationSec || 0;
      this.undoStack = [];
      this.cutLabels.clear();
      this._applySelectionState(Selection.createDefaultSelection(this.duration), { pushUndo: false, markDirty: false });
      this.blurs = [];
      this.waveformPeaks = [];
      this.hasExportedCurrentEdits = false;
      this._resetCrop(true);
      this.chapters = Array.isArray(entry.chapters) ? [...entry.chapters] : [];
      if (probed && probed.chapters && probed.chapters.length > 0 && this.chapters.length === 0) {
        this.chapters = probed.chapters;
      }

      this.titleEl.textContent = entry.fileName;
      const mb = ((entry.sizeBytes || 0) / (1024 * 1024)).toFixed(1);
      this.subtitleEl.textContent = `${entry.width || probed?.width || 0}×${entry.height || probed?.height || 0} / ${mb} MB${entry.caseId ? ` / Case ${entry.caseId}` : ''}`;

      const fileUrl = toFileUrl(entry.filePath);
      this.video.src = fileUrl;
      this.cutStartInput.value = '0';
      this.cutEndInput.value = Math.min(5, this.duration).toFixed(1);

      this._syncInputs();
      this._renderSections();
      this._renderCuts();
      this._renderBlurs();
      this._renderMarkers();
      this._renderTimeline();
      this._loadWaveform(entry.filePath);
    }

    hasUnsavedEdits() {
      if (!this.recording || this.hasExportedCurrentEdits) return false;
      const trimmed =
        (!this.selectionState.isPristineFullClip && this.sections.length > 0) &&
        (this.sections.length !== 1 ||
          this.trimStart > 0.05 ||
          (this.duration > 0 && this.trimEnd < this.duration - 0.05));
      return trimmed || this.cuts.length > 0 || this.blurs.length > 0 || Boolean(this.getExportCrop());
    }

    confirmDiscardUnsaved() {
      if (!this.hasUnsavedEdits()) return true;
      return window.confirm('You have unexported trims, cuts, or blur regions. Leave the editor and discard these edits?');
    }

    async _loadWaveform(filePath) {
      if (!this.api || typeof this.api.getWaveform !== 'function' || !filePath) return;
      try {
        const res = await this.api.getWaveform(filePath, 160);
        this.waveformPeaks = Array.isArray(res) ? res : (res && Array.isArray(res.peaks) ? res.peaks : []);
        this._renderWaveform();
      } catch {
        this.waveformPeaks = [];
      }
    }

    _renderWaveform() {
      if (!this.waveformCanvas || !this.waveformCtx) return;
      const w = this.waveformCanvas.clientWidth || 800;
      const h = this.waveformCanvas.clientHeight || 40;
      this.waveformCanvas.width = w;
      this.waveformCanvas.height = h;
      const ctx = this.waveformCtx;
      ctx.clearRect(0, 0, w, h);
      if (!this.waveformPeaks || this.waveformPeaks.length === 0) return;

      const rootStyles = getComputedStyle(document.documentElement);
      ctx.fillStyle = rootStyles.getPropertyValue('--color-cool').trim() || 'rgb(104, 181, 250)';
      const barW = Math.max(1, w / this.waveformPeaks.length);
      for (let i = 0; i < this.waveformPeaks.length; i += 1) {
        const peak = Math.max(0.05, Math.min(1, Number(this.waveformPeaks[i]) || 0));
        const bh = Math.max(2, peak * (h - 6));
        const x = i * barW;
        const y = (h - bh) / 2;
        ctx.fillRect(x, y, Math.max(1, barW - 1), bh);
      }
    }

    _hitTestBlur(pt) {
      const t = this.video.currentTime || 0;
      const handleRadius = 0.035;
      for (let i = this.blurs.length - 1; i >= 0; i -= 1) {
        const b = this.blurs[i];
        if (t < b.start || t > b.end) continue;
        const corners = [
          { mode: 'nw', cx: b.x, cy: b.y },
          { mode: 'ne', cx: b.x + b.w, cy: b.y },
          { mode: 'sw', cx: b.x, cy: b.y + b.h },
          { mode: 'se', cx: b.x + b.w, cy: b.y + b.h }
        ];
        for (const c of corners) {
          if (Math.abs(pt.x - c.cx) <= handleRadius && Math.abs(pt.y - c.cy) <= handleRadius) {
            return { index: i, mode: c.mode };
          }
        }
        if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
          return { index: i, mode: 'move' };
        }
      }
      return null;
    }

    togglePlay() {
      if (this.video.paused) {
        const sections = this.selectionState ? this.selectionState.sections : [];
        if (sections.length > 0) {
          const t = this.video.currentTime || 0;
          const inside = sections.find((s) => t >= s.start && t < s.end - 0.04);
          if (!inside) {
            const next = sections.find((s) => s.end > t) || sections[0];
            this.video.currentTime = next.start;
          }
        } else if (this.video.currentTime < this.trimStart || this.video.currentTime >= this.trimEnd) {
          this.video.currentTime = this.trimStart;
        }
        this.video.play();
      } else {
        this.video.pause();
      }
    }

    _timeFromClientX(clientX) {
      const rect = this.trackEl.getBoundingClientRect();
      if (rect.width <= 0 || this.duration <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, ((Number(clientX) || 0) - rect.left) / rect.width));
      return Number((ratio * this.duration).toFixed(2));
    }

    _applySelectionState(nextState, { pushUndo = false, markDirty = true } = {}) {
      if (pushUndo && this.selectionState) {
        this.undoStack.push(Selection.cloneState(this.selectionState));
      }
      this.selectionState = Selection.cloneState(nextState);
      this.sections = this.selectionState.sections;
      this.activeSectionId = this.selectionState.activeSectionId;

      const legacy = Selection.toLegacyTrimAndCuts(this.selectionState, this.duration);
      this.trimStart = legacy.trimStart;
      this.trimEnd = legacy.trimEnd;
      this.cuts = legacy.cuts.map((c) => {
        const label = this.cutLabels.get(`${c.start.toFixed(2)}-${c.end.toFixed(2)}`);
        return label ? { ...c, label } : c;
      });
      if (markDirty) {
        this.hasExportedCurrentEdits = false;
      }
    }

    _deleteSectionById(id) {
      if (!id) return;
      const next = Selection.deleteSection(this.selectionState, id);
      this._applySelectionState(next, { pushUndo: true });
      this._syncInputs();
      this._renderSections();
      this._renderCuts();
      this._renderTimeline();
      this._renderBlurOverlay();
      if (next.resetToFull) {
        this.showToast('Last section removed — full clip restored.');
      }
    }

    _handleTimelinePointer(e) {
      const drag = this.timelineDrag;
      if (!drag || this.duration <= 0) return;
      const t = this._timeFromClientX(e.clientX);

      if (drag.mode === 'handle') {
        const next = Selection.resizeSection(this.selectionState, drag.sectionId, drag.edge, t);
        const curSec = next.sections.find((s) => s.id === drag.sectionId);
        const prevSec = this.selectionState.sections.find((s) => s.id === drag.sectionId);
        if (curSec && (!prevSec || curSec[drag.edge] !== prevSec[drag.edge])) {
          drag.changed = true;
        }
        this._applySelectionState(next, { pushUndo: false });
        if (curSec) {
          this.video.currentTime = curSec[drag.edge];
        }
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this._renderBlurOverlay();
        return;
      }

      if (drag.mode === 'selectCandidate' || drag.mode === 'select') {
        const dx = Math.abs((Number(e.clientX) || 0) - drag.startX);
        if (dx >= 4) {
          drag.moved = true;
          drag.mode = 'select';
          drag.currentTime = t;
          this.draftSelection = {
            start: Math.min(drag.startTime, t),
            end: Math.max(drag.startTime, t)
          };
          this._renderDraftBand();
        }
        return;
      }

      if (drag.mode === 'seek') {
        if (Math.abs((Number(e.clientX) || 0) - drag.startX) >= 4) {
          drag.moved = true;
        }
        this.video.currentTime = t;
        this._updateTimeDisplay();
        this._renderPlayhead();
        this._renderBlurOverlay();
      }
    }

    _finishTimelineDrag() {
      const drag = this.timelineDrag;
      this.draftSelection = null;
      this._renderDraftBand();
      if (!drag) return;

      if (drag.mode === 'handle') {
        if (drag.changed && drag.startState) {
          this.undoStack.push(drag.startState);
        }
        return;
      }

      if (drag.mode === 'select' && drag.moved) {
        const s = Math.min(drag.startTime, drag.currentTime);
        const e = Math.max(drag.startTime, drag.currentTime);
        if (e - s < Selection.MIN_SECTION_SEC) {
          this.video.currentTime = drag.startTime;
          this.showToast(`Selection must be at least ${Selection.MIN_SECTION_SEC}s.`);
          this._updateTimeDisplay();
          this._renderPlayhead();
          return;
        }
        const next = Selection.addOrReplaceSection(this.selectionState, s, e);
        this._applySelectionState(next, { pushUndo: true });
        this.video.currentTime = s;
        this._syncInputs();
        this._renderSections();
        this._renderCuts();
        this._renderTimeline();
        this._renderBlurOverlay();
        return;
      }

      if (drag.mode === 'seek' && drag.moved) {
        return;
      }

      // Click without drag (< 4px): seek to clicked timestamp and select section if inside one
      this.video.currentTime = drag.startTime;
      if (drag.hitSectionId) {
        const next = Selection.selectSection(this.selectionState, drag.hitSectionId);
        this._applySelectionState(next, { pushUndo: false, markDirty: false });
        this._syncInputs();
        this._renderSections();
        this._renderTimeline();
      } else {
        this._updateTimeDisplay();
        this._renderPlayhead();
      }
      this._renderBlurOverlay();
    }

    _renderDraftBand() {
      if (!this.draftBandEl) return;
      if (!this.draftSelection || this.duration <= 0) {
        this.draftBandEl.classList.add('hidden');
        return;
      }
      const dur = Math.max(0.01, this.duration);
      const leftPct = (this.draftSelection.start / dur) * 100;
      const widthPct = Math.max(0.4, ((this.draftSelection.end - this.draftSelection.start) / dur) * 100);
      this.draftBandEl.style.left = `${leftPct}%`;
      this.draftBandEl.style.width = `${widthPct}%`;
      this.draftBandEl.classList.remove('hidden');
    }

    _computeKeptDuration() {
      if (this.selectionState && Selection) {
        return Selection.getTotalKeptDuration(this.selectionState);
      }
      let total = Math.max(0, this.trimEnd - this.trimStart);
      for (const c of this.cuts) {
        const s = Math.max(this.trimStart, c.start);
        const e = Math.min(this.trimEnd, c.end);
        if (e > s) total -= e - s;
      }
      return Math.max(0, total);
    }

    _syncInputs() {
      const active = Selection.getActiveSection(this.selectionState);
      this.trimStartInput.value = (active ? active.start : this.trimStart).toFixed(1);
      this.trimEndInput.value = (active ? active.end : this.trimEnd).toFixed(1);
      this._updateTimeDisplay();
    }

    _updateTimeDisplay() {
      const cur = this.video.currentTime || 0;
      const kept = this._computeKeptDuration();
      this.timeDisplay.textContent = `${this._fmt(cur)} / ${this._fmt(this.duration)}`;
      this.keptDisplay.textContent = `Kept: ${kept.toFixed(1)}s`;
    }

    _fmt(sec) {
      const s = Math.max(0, sec || 0);
      const m = Math.floor(s / 60);
      const r = (s % 60).toFixed(1).padStart(4, '0');
      return `${String(m).padStart(2, '0')}:${r}`;
    }

    _renderTimeline() {
      const dur = Math.max(0.01, this.duration);
      const sections = this.selectionState ? this.selectionState.sections : [];
      const activeId = this.selectionState ? this.selectionState.activeSectionId : null;
      const leftPct = (this.trimStart / dur) * 100;
      const rightPct = (this.trimEnd / dur) * 100;

      if (sections.length > 0) {
        const first = sections[0];
        const last = sections[sections.length - 1];
        this.trimStartHandle.style.left = `${(first.start / dur) * 100}%`;
        this.trimEndHandle.style.left = `${(last.end / dur) * 100}%`;
        if (this.trimStartHandle.dataset) {
          this.trimStartHandle.dataset.sectionId = first.id;
          this.trimStartHandle.dataset.sectionEdge = 'start';
        }
        if (this.trimEndHandle.dataset) {
          this.trimEndHandle.dataset.sectionId = last.id;
          this.trimEndHandle.dataset.sectionEdge = 'end';
        }
      } else {
        this.trimStartHandle.style.left = `${leftPct}%`;
        this.trimEndHandle.style.left = `${rightPct}%`;
      }

      this.keptBarEl.style.left = `${leftPct}%`;
      this.keptBarEl.style.width = `${Math.max(0, rightPct - leftPct)}%`;
      if (this.sectionsLayerEl) {
        const activeEl = document.activeElement;
        const focusedHandle =
          activeEl &&
          activeEl !== this.trimStartHandle &&
          activeEl !== this.trimEndHandle &&
          activeEl.dataset &&
          activeEl.dataset.sectionId &&
          activeEl.dataset.sectionEdge
            ? { sectionId: activeEl.dataset.sectionId, edge: activeEl.dataset.sectionEdge }
            : null;
        let handleToRefocus = null;

        this.keptBarEl.classList.add('is-sections-managed');
        this.sectionsLayerEl.innerHTML = '';

        // Dimmed excluded regions outside kept sections
        let cursor = 0;
        for (const s of sections) {
          if (s.start > cursor) {
            const mask = document.createElement('div');
            mask.className = 'timeline-excluded-mask';
            mask.style.left = `${(cursor / dur) * 100}%`;
            mask.style.width = `${((s.start - cursor) / dur) * 100}%`;
            this.sectionsLayerEl.appendChild(mask);
          }
          cursor = Math.max(cursor, s.end);
        }
        if (cursor < this.duration) {
          const mask = document.createElement('div');
          mask.className = 'timeline-excluded-mask';
          mask.style.left = `${(cursor / dur) * 100}%`;
          mask.style.width = `${((this.duration - cursor) / dur) * 100}%`;
          this.sectionsLayerEl.appendChild(mask);
        }

        sections.forEach((s, idx) => {
          const band = document.createElement('div');
          band.className = `timeline-section-band${s.id === activeId ? ' active' : ''}`;
          if (band.dataset) band.dataset.sectionId = s.id;
          band.style.left = `${(s.start / dur) * 100}%`;
          band.style.width = `${Math.max(0.5, ((s.end - s.start) / dur) * 100)}%`;
          band.title = `Section ${idx + 1}: ${this._fmt(s.start)} – ${this._fmt(s.end)}`;

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'timeline-section-delete';
          delBtn.setAttribute('aria-label', `Remove section ${idx + 1}`);
          delBtn.textContent = '×';
          delBtn.addEventListener('mousedown', (ev) => ev.stopPropagation());
          delBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            this._deleteSectionById(s.id);
          });
          band.appendChild(delBtn);
          this.sectionsLayerEl.appendChild(band);

          // Interior handles (first section start & last section end use #trimStartHandle / #trimEndHandle)
          if (idx > 0) {
            const hStart = document.createElement('div');
            hStart.className = 'timeline-handle timeline-section-handle';
            hStart.setAttribute('tabindex', '0');
            hStart.setAttribute('role', 'slider');
            hStart.setAttribute('aria-label', `Section ${idx + 1} start`);
            if (hStart.dataset) {
              hStart.dataset.sectionId = s.id;
              hStart.dataset.sectionEdge = 'start';
            }
            hStart.style.left = `${(s.start / dur) * 100}%`;
            hStart.addEventListener('mousedown', (ev) => {
              ev.stopPropagation();
              this.dragMode = 'handle';
              this.timelineDrag = {
                mode: 'handle',
                sectionId: s.id,
                edge: 'start',
                startState: Selection.cloneState(this.selectionState),
                changed: false
              };
            });
            this.sectionsLayerEl.appendChild(hStart);
            if (focusedHandle && focusedHandle.sectionId === s.id && focusedHandle.edge === 'start') {
              handleToRefocus = hStart;
            }
          }

          if (idx < sections.length - 1) {
            const hEnd = document.createElement('div');
            hEnd.className = 'timeline-handle timeline-section-handle';
            hEnd.setAttribute('tabindex', '0');
            hEnd.setAttribute('role', 'slider');
            hEnd.setAttribute('aria-label', `Section ${idx + 1} end`);
            if (hEnd.dataset) {
              hEnd.dataset.sectionId = s.id;
              hEnd.dataset.sectionEdge = 'end';
            }
            hEnd.style.left = `${(s.end / dur) * 100}%`;
            hEnd.addEventListener('mousedown', (ev) => {
              ev.stopPropagation();
              this.dragMode = 'handle';
              this.timelineDrag = {
                mode: 'handle',
                sectionId: s.id,
                edge: 'end',
                startState: Selection.cloneState(this.selectionState),
                changed: false
              };
            });
            this.sectionsLayerEl.appendChild(hEnd);
            if (focusedHandle && focusedHandle.sectionId === s.id && focusedHandle.edge === 'end') {
              handleToRefocus = hEnd;
            }
          }
        });
        if (handleToRefocus && typeof handleToRefocus.focus === 'function') {
          handleToRefocus.focus();
        }
      }

      this.cutsLayerEl.innerHTML = '';
      for (const c of this.cuts) {
        const div = document.createElement('div');
        div.className = 'timeline-cut-band';
        div.style.left = `${(c.start / dur) * 100}%`;
        div.style.width = `${Math.max(0.5, ((c.end - c.start) / dur) * 100)}%`;
        this.cutsLayerEl.appendChild(div);
      }

      this.markersLayerEl.innerHTML = '';
      for (const m of this.chapters) {
        const pin = document.createElement('div');
        pin.className = 'timeline-marker-pin';
        pin.style.left = `${(m.timeSec / dur) * 100}%`;
        pin.title = `${m.title} (${m.timeSec.toFixed(1)}s)`;
        this.markersLayerEl.appendChild(pin);
      }

      this._renderPlayhead();
    }

    _renderSections() {
      if (!this.sectionsListEl) return;
      this.sectionsListEl.innerHTML = '';
      const sections = this.selectionState ? this.selectionState.sections : [];
      if (sections.length === 0) {
        this.sectionsListEl.innerHTML = '<div class="helper-text">No sections selected.</div>';
        return;
      }
      const activeId = this.selectionState.activeSectionId;
      sections.forEach((s, idx) => {
        const row = document.createElement('div');
        row.className = `list-item-row section-row${s.id === activeId ? ' active' : ''}`;
        const label = document.createElement('span');
        label.className = 'mono-readout';
        label.textContent = `#${idx + 1}  ${this._fmt(s.start)} – ${this._fmt(s.end)} (${(s.end - s.start).toFixed(1)}s)`;
        row.appendChild(label);

        const del = document.createElement('button');
        del.className = 'btn-sm btn-icon btn-quiet';
        del.setAttribute('aria-label', `Remove section ${idx + 1}`);
        del.innerHTML = '<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
        del.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this._deleteSectionById(s.id);
        });
        row.appendChild(del);

        row.addEventListener('click', () => {
          this._applySelectionState(Selection.selectSection(this.selectionState, s.id), { pushUndo: false, markDirty: false });
          this.video.currentTime = s.start;
          this._syncInputs();
          this._renderSections();
          this._renderTimeline();
          this._renderBlurOverlay();
        });
        this.sectionsListEl.appendChild(row);
      });
    }

    _renderPlayhead() {
      const dur = Math.max(0.01, this.duration);
      const pct = Math.max(0, Math.min(100, ((this.video.currentTime || 0) / dur) * 100));
      this.playheadEl.style.left = `${pct}%`;
    }

    _renderCuts() {
      this.cutsListEl.innerHTML = '';
      if (this.cuts.length === 0) {
        this.cutsListEl.innerHTML = '<div class="helper-text">No cuts added.</div>';
        return;
      }
      this.cuts.forEach((c, idx) => {
        const row = document.createElement('div');
        row.className = 'list-item-row';
        row.innerHTML = `<span class="mono-readout">${c.label || `Cut ${idx + 1}`}: ${c.start.toFixed(1)}s to ${c.end.toFixed(1)}s</span>`;
        const del = document.createElement('button');
        del.className = 'btn-sm btn-icon btn-quiet';
        del.setAttribute('aria-label', `Remove ${c.label || `Cut ${idx + 1}`}`);
        del.innerHTML = '<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
        del.addEventListener('click', () => {
          const secs = this.selectionState ? this.selectionState.sections : [];
          const leftSec = secs.find((s) => Math.abs(s.end - c.start) <= 0.05);
          const rightSec = secs.find((s) => Math.abs(s.start - c.end) <= 0.05);
          const bridgeStart = leftSec ? leftSec.start : c.start;
          const bridgeEnd = rightSec ? rightSec.end : c.end;
          const next = Selection.addOrReplaceSection(this.selectionState, bridgeStart, bridgeEnd);
          this._applySelectionState(next, { pushUndo: true });
          this._syncInputs();
          this._renderSections();
          this._renderCuts();
          this._renderTimeline();
        });
        row.appendChild(del);
        this.cutsListEl.appendChild(row);
      });
    }

    _renderBlurs() {
      this.blursListEl.innerHTML = '';
      if (this.blurs.length === 0) {
        this.blursListEl.innerHTML = '<div class="helper-text">No blur regions.</div>';
        return;
      }
      this.blurs.forEach((b, idx) => {
        const row = document.createElement('div');
        row.className = 'list-item-row';
        row.style.flexDirection = 'column';
        row.style.alignItems = 'stretch';

        const top = document.createElement('div');
        top.className = 'row-inline';
        top.style.justifyContent = 'space-between';
        top.innerHTML = `<strong>Blur #${idx + 1}</strong>`;
        const del = document.createElement('button');
        del.className = 'btn-sm btn-danger-outline';
        del.textContent = 'Delete';
        del.addEventListener('click', () => {
          this.blurs.splice(idx, 1);
          this._renderBlurs();
          this._renderBlurOverlay();
        });
        top.appendChild(del);

        const times = document.createElement('div');
        times.className = 'row-inline';
        times.innerHTML = `<label class="helper-text">From <input type="number" step="0.1" value="${b.start}" style="width:62px;padding:3px 6px;"></label>
          <label class="helper-text">To <input type="number" step="0.1" value="${b.end}" style="width:62px;padding:3px 6px;"></label>`;
        const inputs = times.querySelectorAll('input');
        inputs[0].addEventListener('change', () => {
          b.start = Math.max(0, Number(inputs[0].value) || 0);
          this._renderBlurOverlay();
        });
        inputs[1].addEventListener('change', () => {
          b.end = Math.min(this.duration, Math.max(b.start + 0.1, Number(inputs[1].value) || this.duration));
          this._renderBlurOverlay();
        });

        row.appendChild(top);
        row.appendChild(times);
        this.blursListEl.appendChild(row);
      });
    }

    _renderMarkers() {
      this.markersListEl.innerHTML = '';
      if (this.chapters.length === 0) {
        this.markersListEl.innerHTML = '<div class="helper-text">No chapter markers.</div>';
        return;
      }
      this.chapters.forEach((m, idx) => {
        const row = document.createElement('div');
        row.className = 'list-item-row';

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = m.title;
        inp.style.flex = '1';
        inp.style.padding = '4px 6px';
        inp.addEventListener('change', async () => {
          m.title = inp.value.trim() || `Chapter ${idx + 1}`;
          await this.api.updateRecordingMetadata(this.recording.id, { chapters: this.chapters });
          this._renderTimeline();
        });

        const jump = document.createElement('button');
        jump.className = 'btn-sm mono-readout';
        jump.textContent = `${m.timeSec.toFixed(1)}s`;
        jump.addEventListener('click', () => {
          this.video.currentTime = m.timeSec;
        });

        const del = document.createElement('button');
        del.className = 'btn-sm btn-icon btn-quiet';
        del.setAttribute('aria-label', `Delete marker ${m.title}`);
        del.innerHTML = '<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
        del.addEventListener('click', async () => {
          this.chapters.splice(idx, 1);
          await this.api.updateRecordingMetadata(this.recording.id, { chapters: this.chapters });
          this._renderMarkers();
          this._renderTimeline();
        });

        row.appendChild(jump);
        row.appendChild(inp);
        row.appendChild(del);
        this.markersListEl.appendChild(row);
      });
    }

    _getDisplayedVideoBox() {
      const cw = this.blurCanvas.clientWidth;
      const ch = this.blurCanvas.clientHeight;
      const vw = this.video.videoWidth || cw;
      const vh = this.video.videoHeight || ch;
      const scale = Math.min(cw / vw, ch / vh);
      const w = vw * scale;
      const h = vh * scale;
      return {
        canvasW: cw,
        canvasH: ch,
        x: (cw - w) / 2,
        y: (ch - h) / 2,
        w,
        h
      };
    }

    _getNormalizedVideoPoint(e) {
      const rect = this.blurCanvas.getBoundingClientRect();
      const box = this._getDisplayedVideoBox();
      const localX = e.clientX - rect.left - box.x;
      const localY = e.clientY - rect.top - box.y;
      return {
        x: Math.max(0, Math.min(1, localX / Math.max(1, box.w))),
        y: Math.max(0, Math.min(1, localY / Math.max(1, box.h)))
      };
    }

    _renderBlurOverlay() {
      const box = this._getDisplayedVideoBox();
      this.blurCanvas.width = box.canvasW;
      this.blurCanvas.height = box.canvasH;
      const ctx = this.blurCtx;
      ctx.clearRect(0, 0, box.canvasW, box.canvasH);

      const rootStyles = getComputedStyle(document.documentElement);
      const blurFill = rootStyles.getPropertyValue('--color-blur-fill').trim() || 'rgba(21, 37, 56, 0.72)';
      const coolStroke = rootStyles.getPropertyValue('--color-cool').trim() || '#76B2F5';
      const accentStroke = rootStyles.getPropertyValue('--color-accent').trim() || '#E5AF36';

      const t = this.video.currentTime || 0;
      for (const b of this.blurs) {
        if (t >= b.start && t <= b.end) {
          const rx = box.x + b.x * box.w;
          const ry = box.y + b.y * box.h;
          const rw = b.w * box.w;
          const rh = b.h * box.h;

          ctx.save();
          ctx.fillStyle = blurFill;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = coolStroke;
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);
          ctx.fillStyle = accentStroke;
          const hs = 6;
          ctx.fillRect(rx - hs / 2, ry - hs / 2, hs, hs);
          ctx.fillRect(rx + rw - hs / 2, ry - hs / 2, hs, hs);
          ctx.fillRect(rx - hs / 2, ry + rh - hs / 2, hs, hs);
          ctx.fillRect(rx + rw - hs / 2, ry + rh - hs / 2, hs, hs);
          ctx.restore();
        }
      }

      if (this.blurDraftRect) {
        const d = this.blurDraftRect;
        ctx.save();
        ctx.fillStyle = blurFill;
        ctx.fillRect(box.x + d.x * box.w, box.y + d.y * box.h, d.w * box.w, d.h * box.h);
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 2;
        ctx.strokeRect(box.x + d.x * box.w, box.y + d.y * box.h, d.w * box.w, d.h * box.h);
        ctx.restore();
      }
    }

    _isFullFrameCrop(crop) {
      if (!crop) return true;
      return crop.x <= 0.001 && crop.y <= 0.001 && crop.width >= 0.999 && crop.height >= 0.999;
    }

    getExportCrop() {
      if (this._isFullFrameCrop(this.crop)) return null;
      return {
        x: Number(this.crop.x.toFixed(4)),
        y: Number(this.crop.y.toFixed(4)),
        width: Number(this.crop.width.toFixed(4)),
        height: Number(this.crop.height.toFixed(4))
      };
    }

    _enterCropMode() {
      if (this.isDrawingBlur) this._exitBlurDrawMode();
      this.isCropping = true;
      if (!this.crop) {
        this.crop = { x: 0, y: 0, width: 1, height: 1 };
      }
      if (this.toggleCropBtn) {
        this.toggleCropBtn.textContent = 'Done cropping';
        this.toggleCropBtn.classList.add('active');
      }
      this._renderCropOverlay();
      this._updateCropReadout();
    }

    _exitCropMode() {
      this.isCropping = false;
      this.cropEditState = null;
      if (this._isFullFrameCrop(this.crop)) {
        this.crop = null;
      }
      if (this.toggleCropBtn) {
        this.toggleCropBtn.textContent = 'Crop frame';
        this.toggleCropBtn.classList.remove('active');
      }
      this._renderCropOverlay();
      this._updateCropReadout();
    }

    _resetCrop(exitMode = false) {
      this.cropAspect = 'original';
      if (this.cropAspectSeg) {
        this.cropAspectSeg.querySelectorAll('button[data-crop-aspect]').forEach((b) => {
          b.classList.toggle('active', b.dataset.cropAspect === 'original');
        });
      }
      this.crop = (this.isCropping && !exitMode) ? { x: 0, y: 0, width: 1, height: 1 } : null;
      if (exitMode && this.isCropping) {
        this._exitCropMode();
        return;
      }
      this._renderCropOverlay();
      this._updateCropReadout();
    }

    _applyCropAspect(aspect) {
      this.cropAspect = aspect || 'original';
      if (this.cropAspectSeg) {
        this.cropAspectSeg.querySelectorAll('button[data-crop-aspect]').forEach((b) => {
          b.classList.toggle('active', b.dataset.cropAspect === this.cropAspect);
        });
      }
      if (this.cropAspect === 'original') {
        this.crop = this.isCropping ? { x: 0, y: 0, width: 1, height: 1 } : null;
      } else {
        const [aw, ah] = this.cropAspect.split(':').map(Number);
        const targetRatio = aw / ah;
        const srcW = (this.video && this.video.videoWidth) || (this.recording && this.recording.width) || 1920;
        const srcH = (this.video && this.video.videoHeight) || (this.recording && this.recording.height) || 1080;
        const vidRatio = srcW / Math.max(1, srcH);
        let width = 1;
        let height = 1;
        if (vidRatio > targetRatio) {
          width = targetRatio / vidRatio;
        } else {
          height = vidRatio / targetRatio;
        }
        this.crop = {
          x: Number(((1 - width) / 2).toFixed(4)),
          y: Number(((1 - height) / 2).toFixed(4)),
          width: Number(width.toFixed(4)),
          height: Number(height.toFixed(4))
        };
      }
      this.hasExportedCurrentEdits = false;
      this._renderCropOverlay();
      this._updateCropReadout();
    }

    _handleCropMove(e) {
      if (!this.isCropping || !this.cropEditState || !this.crop) return;
      const pt = this._getNormalizedVideoPoint(e);
      if (!pt) return;
      const { mode, startPt, orig } = this.cropEditState;
      const dx = pt.x - startPt.x;
      const dy = pt.y - startPt.y;
      const minSize = 0.05;

      if (mode === 'move') {
        this.crop = {
          x: Number(Math.max(0, Math.min(1 - orig.width, orig.x + dx)).toFixed(4)),
          y: Number(Math.max(0, Math.min(1 - orig.height, orig.y + dy)).toFixed(4)),
          width: orig.width,
          height: orig.height
        };
      } else {
        let nx = orig.x;
        let ny = orig.y;
        let nw = orig.width;
        let nh = orig.height;
        if (mode.includes('e')) nw = Math.max(minSize, Math.min(1 - nx, orig.width + dx));
        if (mode.includes('s')) nh = Math.max(minSize, Math.min(1 - ny, orig.height + dy));
        if (mode.includes('w')) {
          const right = orig.x + orig.width;
          nx = Math.max(0, Math.min(right - minSize, orig.x + dx));
          nw = right - nx;
        }
        if (mode.includes('n')) {
          const bottom = orig.y + orig.height;
          ny = Math.max(0, Math.min(bottom - minSize, orig.y + dy));
          nh = bottom - ny;
        }
        this.crop = {
          x: Number(nx.toFixed(4)),
          y: Number(ny.toFixed(4)),
          width: Number(nw.toFixed(4)),
          height: Number(nh.toFixed(4))
        };
      }
      this.hasExportedCurrentEdits = false;
      this._renderCropOverlay();
      this._updateCropReadout();
    }

    _renderCropOverlay() {
      if (!this.cropOverlay || !this.cropBox) return;
      const show = this.isCropping || !this._isFullFrameCrop(this.crop);
      this.cropOverlay.classList.toggle('hidden', !show);
      this.cropOverlay.classList.toggle('interactive', this.isCropping);
      if (!show) return;
      const box = this._getDisplayedVideoBox();
      const c = this.crop || { x: 0, y: 0, width: 1, height: 1 };
      this.cropBox.style.left = `${box.x + c.x * box.w}px`;
      this.cropBox.style.top = `${box.y + c.y * box.h}px`;
      this.cropBox.style.width = `${c.width * box.w}px`;
      this.cropBox.style.height = `${c.height * box.h}px`;
    }

    _updateCropReadout() {
      if (!this.cropReadout) return;
      const srcW = (this.video && this.video.videoWidth) || (this.recording && this.recording.width) || 0;
      const srcH = (this.video && this.video.videoHeight) || (this.recording && this.recording.height) || 0;
      const c = this.getExportCrop();
      if (!c) {
        this.cropReadout.textContent = srcW > 0 && srcH > 0 ? `Full frame (${srcW}×${srcH})` : 'Full frame';
        return;
      }
      const wBase = srcW || 1920;
      const hBase = srcH || 1080;
      const px = Math.round(c.x * wBase);
      const py = Math.round(c.y * hBase);
      const pw = Math.max(16, Math.round(c.width * wBase) & ~1);
      const ph = Math.max(16, Math.round(c.height * hBase) & ~1);
      this.cropReadout.textContent = `${pw}×${ph} at (${px}, ${py})`;
    }

    async _runExport(preset) {
      if (!this.recording) return;
      this.progressCard.classList.remove('hidden');
      this.exportResultCard.classList.add('hidden');
      this.progressFill.style.width = '0%';
      this.progressPct.textContent = '0%';
      this.progressLabel.textContent =
        preset === 'email' ? 'Exporting 720p MP4 (<10 MB)...' : 'Exporting edited 1080p MP4...';

      try {
        const res = await this.api.exportEdited({
          recordingId: this.recording.id,
          inputPath: this.recording.filePath,
          trimStart: this.trimStart,
          trimEnd: this.trimEnd,
          cuts: this.cuts,
          keptIntervals: Selection.getKeptIntervals(this.selectionState),
          blurs: this.blurs,
          chapters: this.chapters,
          crop: this.getExportCrop(),
          preset
        });
        if (res && res.cancelled) {
          this.showToast('Export cancelled.');
          return;
        }
        this.lastExported = { filePath: res.entry.filePath, fileName: res.entry.fileName };
        this.exportResultTitle.textContent = `Exported: ${res.entry.fileName}`;
        const mb = (res.entry.sizeBytes / (1024 * 1024)).toFixed(2);
        this.exportResultSub.textContent = `${res.entry.durationSec.toFixed(1)}s / ${mb} MB${res.warning ? ` / Note: ${res.warning}` : ''}`;
        this.exportResultCard.classList.remove('hidden');
        this.onLibraryChanged();
        if (res.warning) {
          this.showToast(res.warning);
        } else {
          this.showToast('Edited MP4 exported successfully.');
        }
      } catch (err) {
        this.showToast(`Export failed: ${err.message}`);
      } finally {
        this.progressCard.classList.add('hidden');
      }
    }

    async _runGifExport() {
      if (!this.recording) return;
      const kept = this._computeKeptDuration();
      if (kept > 15.05) {
        return this.showToast(`GIF export supports up to 15s (selection is ${kept.toFixed(1)}s). Trim shorter first.`);
      }
      this.progressCard.classList.remove('hidden');
      this.exportResultCard.classList.add('hidden');
      this.progressLabel.textContent = 'Exporting animated GIF...';
      this.progressFill.style.width = '0%';
      this.progressPct.textContent = '0%';

      try {
        const res = await this.api.exportGif({
          inputPath: this.recording.filePath,
          trimStart: this.trimStart,
          trimEnd: this.trimEnd,
          cuts: this.cuts,
          keptIntervals: Selection.getKeptIntervals(this.selectionState),
          blurs: this.blurs,
          crop: this.getExportCrop()
        });
        if (res && res.cancelled) {
          this.showToast('GIF export cancelled.');
          return;
        }
        const fileName = res.outputPath.split(/[\\/]/).pop();
        this.lastExported = { filePath: res.outputPath, fileName };
        this.hasExportedCurrentEdits = true;
        this.exportResultTitle.textContent = `GIF exported: ${fileName}`;
        const kb = (res.sizeBytes / 1024).toFixed(0);
        this.exportResultSub.textContent = `${res.durationSec.toFixed(1)}s / ${kb} KB`;
        this.exportResultCard.classList.remove('hidden');
        this.showToast('Animated GIF exported.');
      } catch (err) {
        this.showToast(`GIF export failed: ${err.message}`);
      } finally {
        this.progressCard.classList.add('hidden');
      }
    }
  }

  global.toFileUrl = toFileUrl;
  global.QuickCastEditor = QuickCastEditor;
})(window);
