'use strict';

/**
 * QuickCast Lightweight Editor
 * - Video preview with trim-range playback and cut skipping
 * - Draggable In/Out trim handles + exact numeric inputs
 * - Middle range cuts + Undo last cut + Reset all edits
 * - Auto-trim pauses via FFmpeg silencedetect (preview, apply, discard)
 * - Drawable, time-bounded Blur Regions with live canvas preview
 * - Editable Chapter markers
 * - Non-destructive Export ("teams" 1080p MP4, "email" 720p <10MB MP4, "gif" <=15s)
 */
window.QuickCastEditor = (() => {
  const state = {
    record: null,
    duration: 0,
    trimStart: 0,
    trimEnd: 0,
    selStart: 0,
    selEnd: 0,
    cuts: [],
    cutsUndoStack: [],
    pendingSilences: [],
    blurs: [],
    chapters: [],
    isDrawingBlur: false,
    drawDraft: null,
    blurDrag: null, // { id, mode: 'move'|'nw'|'ne'|'sw'|'se', startX, startY, orig }
    waveformPeaks: [],
    hasPendingExportEdits: false,
    isExporting: false,
    exportCanceled: false,
    onBack: null,
    onRecordUpdated: null,
    onRecordDeleted: null,
    onToast: null,
    onShowDialog: null,
  };

  const els = {};

  function fmtSec(sec) {
    const val = Math.max(0, Number(sec) || 0);
    const m = Math.floor(val / 60);
    const s = (val % 60).toFixed(1).padStart(4, '0');
    return `${String(m).padStart(2, '0')}:${s}`;
  }

  function toFileUrl(filePath) {
    const normalized = String(filePath || '').replace(/\\/g, '/');
    return encodeURI(normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`);
  }

  function init(callbacks) {
    state.onBack = callbacks.onBack;
    state.onRecordUpdated = callbacks.onRecordUpdated;
    state.onRecordDeleted = callbacks.onRecordDeleted;
    state.onToast = callbacks.onToast;
    state.onShowDialog = callbacks.onShowDialog;

    const ids = [
      'editorView', 'btnEditorBack', 'editorTitle', 'editorCaseBadge', 'editorMeta',
      'btnEditorCopyFile', 'btnEditorCopyPath', 'btnEditorOpenFolder',
      'editorVideo', 'editorBlurCanvas', 'btnEditorPlay', 'editorTimeDisplay',
      'editorEditedDurDisplay', 'btnAddChapterAtPlayhead', 'btnUndoCut', 'btnResetEdits',
      'timelineTrack', 'timelineWaveform', 'timelineHoverTip', 'timelineKeptRange', 'timelineCutsLayer', 'timelineSelectionBlock',
      'timelineBlursLayer', 'timelineChaptersLayer', 'trimHandleStart', 'trimHandleEnd',
      'timelinePlayhead', 'inputTrimStart', 'inputTrimEnd', 'inputSelStart', 'inputSelEnd',
      'btnSetSelStart', 'btnSetSelEnd', 'btnCutSelection',
      'inputSilenceThreshold', 'btnAutoTrimPauses', 'silencePreviewBox', 'silenceSummaryText',
      'btnApplySilences', 'btnDiscardSilences', 'cutsList',
      'btnToggleDrawBlur', 'inputBlurStart', 'inputBlurEnd', 'blursList',
      'chaptersList', 'exportPresetSelect', 'btnExportEdited', 'btnSaveOriginal',
      'btnEditorRename', 'btnEditorDelete', 'exportProgressBox', 'exportProgressLabel',
      'exportProgressPct', 'exportProgressFill', 'btnCancelExport', 'exportResultBanner',
    ];
    ids.forEach((id) => {
      els[id] = document.getElementById(id);
    });

    bindEvents();
  }

  function getEditedDuration() {
    const dur = Math.max(0.1, state.duration || 0.1);
    const start = Math.max(0, Math.min(dur - 0.1, state.trimStart));
    const end = Math.max(start + 0.1, Math.min(dur, state.trimEnd));

    const clamped = state.cuts
      .map((c) => ({ start: Math.max(start, c.start), end: Math.min(end, c.end) }))
      .filter((c) => c.end - c.start >= 0.05)
      .sort((a, b) => a.start - b.start);

    const merged = [];
    for (const c of clamped) {
      const last = merged[merged.length - 1];
      if (last && c.start <= last.end + 0.01) last.end = Math.max(last.end, c.end);
      else merged.push({ ...c });
    }

    let cutSum = 0;
    for (const c of merged) cutSum += c.end - c.start;
    return Math.max(0, end - start - cutSum);
  }

  function pushCutUndo() {
    state.cutsUndoStack.push(state.cuts.map((c) => ({ ...c })));
    if (state.cutsUndoStack.length > 30) state.cutsUndoStack.shift();
  }

  function getVideoDisplayBox() {
    const canvas = els.editorBlurCanvas;
    const video = els.editorVideo;
    const cw = canvas.clientWidth || 1;
    const ch = canvas.clientHeight || 1;
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    const scale = Math.min(cw / vw, ch / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;
    return { cw, ch, dx, dy, dw, dh };
  }

  function renderBlurOverlayCanvas() {
    const canvas = els.editorBlurCanvas;
    const box = getVideoDisplayBox();
    if (canvas.width !== box.cw || canvas.height !== box.ch) {
      canvas.width = box.cw;
      canvas.height = box.ch;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, box.cw, box.ch);

    const t = els.editorVideo.currentTime || 0;
    let activeCount = 0;
    for (const b of state.blurs) {
      const active = t >= b.start && t <= b.end;
      const rx = box.dx + b.nx * box.dw;
      const ry = box.dy + b.ny * box.dh;
      const rw = b.nw * box.dw;
      const rh = b.nh * box.dh;

      if (active) {
        activeCount += 1;
        ctx.save();
        ctx.fillStyle = 'rgba(23, 26, 32, 0.86)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = '#68B5FA';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);
        // Corner resize handles
        const hs = 8;
        ctx.fillStyle = '#EFF1F5';
        for (const [hx, hy] of [
          [rx, ry],
          [rx + rw, ry],
          [rx, ry + rh],
          [rx + rw, ry + rh],
        ]) {
          ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
        }
        ctx.fillStyle = '#EFF1F5';
        ctx.font = '600 12px "Host Grotesk", "Segoe UI", sans-serif';
        ctx.fillText('Blurred', rx + 8, ry + 16);
        ctx.restore();
      } else if (state.isDrawingBlur) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#F2B233';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
      }
    }
    canvas.classList.toggle('has-active-blurs', activeCount > 0 && !state.isDrawingBlur);

    if (state.drawDraft) {
      const d = state.drawDraft;
      ctx.save();
      ctx.fillStyle = 'rgba(104, 181, 250, 0.22)';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#EFF1F5';
      ctx.lineWidth = 2;
      ctx.strokeRect(d.x, d.y, d.w, d.h);
      ctx.restore();
    }
  }

  function renderTimeline() {
    const dur = Math.max(0.1, state.duration || 0.1);
    const pct = (sec) => `${Math.max(0, Math.min(100, (sec / dur) * 100)).toFixed(3)}%`;

    const startPct = (state.trimStart / dur) * 100;
    const endPct = (state.trimEnd / dur) * 100;
    els.timelineKeptRange.style.left = `${startPct}%`;
    els.timelineKeptRange.style.width = `${Math.max(0, endPct - startPct)}%`;

    els.trimHandleStart.style.left = pct(state.trimStart);
    els.trimHandleEnd.style.left = pct(state.trimEnd);

    els.inputTrimStart.value = state.trimStart.toFixed(1);
    els.inputTrimEnd.value = state.trimEnd.toFixed(1);

    // Selection range
    if (state.selEnd > state.selStart + 0.05) {
      els.timelineSelectionBlock.classList.remove('hidden');
      els.timelineSelectionBlock.style.left = pct(state.selStart);
      els.timelineSelectionBlock.style.width = `${Math.max(0.2, ((state.selEnd - state.selStart) / dur) * 100)}%`;
    } else {
      els.timelineSelectionBlock.classList.add('hidden');
    }

    // Cuts layer
    els.timelineCutsLayer.innerHTML = '';
    for (const c of state.cuts) {
      const div = document.createElement('div');
      div.className = 'timeline-cut-block';
      div.style.left = pct(c.start);
      div.style.width = `${Math.max(0.3, ((c.end - c.start) / dur) * 100)}%`;
      div.title = `Cut: ${c.start.toFixed(1)}s – ${c.end.toFixed(1)}s`;
      els.timelineCutsLayer.appendChild(div);
    }

    // Blurs layer
    els.timelineBlursLayer.innerHTML = '';
    for (const b of state.blurs) {
      const div = document.createElement('div');
      div.className = 'timeline-blur-bar';
      div.style.left = pct(b.start);
      div.style.width = `${Math.max(0.4, ((b.end - b.start) / dur) * 100)}%`;
      div.title = `Blur: ${b.start.toFixed(1)}s – ${b.end.toFixed(1)}s`;
      els.timelineBlursLayer.appendChild(div);
    }

    // Chapters layer
    els.timelineChaptersLayer.innerHTML = '';
    for (const ch of state.chapters) {
      const pin = document.createElement('div');
      pin.className = 'timeline-chapter-pin';
      pin.style.left = pct(ch.time);
      pin.title = `${ch.title} (${fmtSec(ch.time)})`;
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        els.editorVideo.currentTime = ch.time;
      });
      els.timelineChaptersLayer.appendChild(pin);
    }

    const editedDur = getEditedDuration();
    els.editorEditedDurDisplay.textContent = `Edited: ${fmtSec(editedDur)}`;
    updatePlayheadUi();
  }

  function updatePlayheadUi() {
    const dur = Math.max(0.1, state.duration || 0.1);
    const cur = els.editorVideo.currentTime || 0;
    els.timelinePlayhead.style.left = `${Math.max(0, Math.min(100, (cur / dur) * 100)).toFixed(3)}%`;
    els.editorTimeDisplay.textContent = `${fmtSec(cur)} / ${fmtSec(dur)}`;
    renderBlurOverlayCanvas();
  }

  function renderLists() {
    // Cuts list
    els.cutsList.innerHTML = '';
    if (state.cuts.length === 0) {
      els.cutsList.innerHTML = '<div class="muted">No cuts added yet.</div>';
    } else {
      state.cuts.forEach((c) => {
        const row = document.createElement('div');
        row.className = 'tool-item';
        const label = document.createElement('span');
        label.textContent = `${c.source === 'silence' ? 'Pause' : 'Cut'}: ${c.start.toFixed(1)}s – ${c.end.toFixed(1)}s (${(c.end - c.start).toFixed(1)}s)`;
        const btn = document.createElement('button');
        btn.className = 'btn-ghost btn-sm';
        btn.textContent = 'Remove';
        btn.addEventListener('click', () => {
          pushCutUndo();
          state.cuts = state.cuts.filter((x) => x.id !== c.id);
          renderTimeline();
          renderLists();
        });
        row.append(label, btn);
        els.cutsList.appendChild(row);
      });
    }
    els.btnUndoCut.disabled = state.cutsUndoStack.length === 0;

    // Blurs list
    els.blursList.innerHTML = '';
    if (state.blurs.length === 0) {
      els.blursList.innerHTML = '<div class="muted">No blur regions added.</div>';
    } else {
      state.blurs.forEach((b, idx) => {
        const row = document.createElement('div');
        row.className = 'tool-item';
        const label = document.createElement('span');
        label.textContent = `Region ${idx + 1} (${b.start.toFixed(1)}s–${b.end.toFixed(1)}s)`;
        const btns = document.createElement('div');
        btns.className = 'row';
        const seekBtn = document.createElement('button');
        seekBtn.className = 'btn-ghost btn-sm';
        seekBtn.textContent = 'Jump';
        seekBtn.addEventListener('click', () => {
          els.editorVideo.currentTime = b.start;
        });
        const delBtn = document.createElement('button');
        delBtn.className = 'btn-ghost btn-sm';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => {
          state.blurs = state.blurs.filter((x) => x.id !== b.id);
          renderTimeline();
          renderLists();
          renderBlurOverlayCanvas();
        });
        btns.append(seekBtn, delBtn);
        row.append(label, btns);
        els.blursList.appendChild(row);
      });
    }

    // Chapters list
    els.chaptersList.innerHTML = '';
    if (state.chapters.length === 0) {
      els.chaptersList.innerHTML = '<div class="muted">No chapters yet. Click + Chapter marker above.</div>';
    } else {
      state.chapters
        .slice()
        .sort((a, b) => a.time - b.time)
        .forEach((ch) => {
          const row = document.createElement('div');
          row.className = 'tool-item';
          const timeBtn = document.createElement('button');
          timeBtn.className = 'btn-ghost btn-sm mono';
          timeBtn.style.padding = '2px 6px';
          timeBtn.textContent = fmtSec(ch.time);
          timeBtn.addEventListener('click', () => {
            els.editorVideo.currentTime = ch.time;
          });

          const inp = document.createElement('input');
          inp.type = 'text';
          inp.value = ch.title || 'Chapter';
          inp.style.flex = '1';
          inp.style.padding = '3px 7px';
          inp.addEventListener('change', async () => {
            ch.title = inp.value.trim() || 'Chapter';
            renderTimeline();
            if (state.record) {
              const updated = await window.quickcast.updateChapters(state.record.id, state.chapters);
              state.record = updated;
              if (state.onRecordUpdated) state.onRecordUpdated(updated);
            }
          });

          const delBtn = document.createElement('button');
          delBtn.className = 'btn-ghost btn-sm';
          delBtn.setAttribute('aria-label', 'Delete chapter');
          delBtn.innerHTML = '<svg class="icon-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><line x1="3.5" y1="3.5" x2="12.5" y2="12.5"></line><line x1="12.5" y1="3.5" x2="3.5" y2="12.5"></line></svg>';
          delBtn.addEventListener('click', async () => {
            state.chapters = state.chapters.filter((x) => x.id !== ch.id);
            renderTimeline();
            renderLists();
            if (state.record) {
              const updated = await window.quickcast.updateChapters(state.record.id, state.chapters);
              state.record = updated;
              if (state.onRecordUpdated) state.onRecordUpdated(updated);
            }
          });

          row.append(timeBtn, inp, delBtn);
          els.chaptersList.appendChild(row);
        });
    }
  }

  function renderWaveformCanvas() {
    const canvas = els.timelineWaveform;
    if (!canvas) return;
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 48;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const peaks = state.waveformPeaks || [];
    if (peaks.length === 0) return;

    const barW = Math.max(1, w / peaks.length);
    const midY = h / 2;
    ctx.fillStyle = 'rgba(104, 181, 250, 0.42)';
    for (let i = 0; i < peaks.length; i += 1) {
      const amp = Math.max(0.06, peaks[i]) * (h * 0.82);
      ctx.fillRect(i * barW, midY - amp / 2, Math.max(1, barW - 1), amp);
    }
  }

  function hasUnsavedEdits() {
    if (!state.record) return false;
    const trimmed = state.trimStart > 0.05 || Math.abs(state.trimEnd - state.duration) > 0.25;
    return trimmed || state.cuts.length > 0 || state.blurs.length > 0;
  }

  function open(record, defaultSilenceThreshold = 1.5) {
    state.record = record;
    state.duration = Math.max(0.1, Number(record.duration) || 0.1);
    state.trimStart = 0;
    state.trimEnd = state.duration;
    state.selStart = 0;
    state.selEnd = 0;
    state.cuts = [];
    state.cutsUndoStack = [];
    state.pendingSilences = [];
    state.blurs = [];
    state.waveformPeaks = [];
    state.hasPendingExportEdits = false;
    state.chapters = Array.isArray(record.chapters) ? record.chapters.map((c) => ({ ...c })) : [];
    state.isDrawingBlur = false;
    state.drawDraft = null;
    state.blurDrag = null;

    els.editorTitle.textContent = record.fileName;
    if (record.caseId) {
      els.editorCaseBadge.textContent = record.caseId;
      els.editorCaseBadge.classList.remove('hidden');
    } else {
      els.editorCaseBadge.classList.add('hidden');
    }
    const mb = ((Number(record.sizeBytes) || 0) / (1024 * 1024)).toFixed(1);
    els.editorMeta.innerHTML = '';
    const dimSpan = document.createElement('span');
    dimSpan.className = 'meta-item mono';
    dimSpan.textContent = `${record.width || '?'}x${record.height || '?'}`;
    const sizeSpan = document.createElement('span');
    sizeSpan.className = 'meta-item mono';
    sizeSpan.textContent = `${mb} MB`;
    const srcSpan = document.createElement('span');
    srcSpan.className = 'meta-item';
    srcSpan.textContent = record.sourceName || 'Screen';
    els.editorMeta.append(dimSpan, sizeSpan, srcSpan);

    els.inputSilenceThreshold.value = String(defaultSilenceThreshold || 1.5);
    els.inputSelStart.value = '0.0';
    els.inputSelEnd.value = Math.min(5, state.duration).toFixed(1);
    els.inputBlurStart.value = '0.0';
    els.inputBlurEnd.value = Math.min(5, state.duration).toFixed(1);
    els.silencePreviewBox.classList.add('hidden');
    els.exportProgressBox.classList.add('hidden');
    els.exportResultBanner.classList.add('hidden');
    els.btnToggleDrawBlur.classList.remove('is-active');
    els.editorBlurCanvas.classList.remove('is-drawing');
    els.exportPresetSelect.value = 'teams';
    els.btnExportEdited.textContent = 'Export edited MP4';

    els.editorVideo.src = `${toFileUrl(record.filePath)}?t=${Date.now()}`;
    els.editorVideo.load();

    els.editorView.classList.remove('hidden');
    renderTimeline();
    renderLists();
    renderWaveformCanvas();
    if (window.quickcast.getWaveformPeaks) {
      const targetId = record.id;
      window.quickcast
        .getWaveformPeaks(record.filePath)
        .then((peaks) => {
          if (state.record && state.record.id === targetId && Array.isArray(peaks)) {
            state.waveformPeaks = peaks;
            renderWaveformCanvas();
          }
        })
        .catch(() => {});
    }
  }

  function releaseVideoHandle() {
    els.editorVideo.pause();
    els.editorVideo.removeAttribute('src');
    els.editorVideo.load();
  }

  function pausePlayback() {
    if (els.editorVideo && !els.editorVideo.paused) {
      els.editorVideo.pause();
    }
  }

  function close() {
    releaseVideoHandle();
    els.editorView.classList.add('hidden');
    state.record = null;
  }

  function bindEvents() {
    els.btnEditorBack.addEventListener('click', () => {
      if (hasUnsavedEdits() && state.onShowDialog) {
        state.onShowDialog({
          title: 'Unsaved Timeline Edits',
          message: 'You have unexported trim, cuts, or blur edits. Leave the editor without exporting?',
          confirmText: 'Leave Editor',
          onConfirm: () => {
            close();
            if (state.onBack) state.onBack();
          },
        });
        return;
      }
      close();
      if (state.onBack) state.onBack();
    });

    els.btnEditorCopyFile.addEventListener('click', async () => {
      if (!state.record) return;
      await window.quickcast.copyVideoFile(state.record.filePath);
      state.onToast('Video file copied to clipboard — paste directly into chat or email.');
    });

    els.btnEditorCopyPath.addEventListener('click', async () => {
      if (!state.record) return;
      await window.quickcast.copyFilePath(state.record.filePath);
      state.onToast('File path copied to clipboard.');
    });

    els.btnEditorOpenFolder.addEventListener('click', () => {
      if (!state.record) return;
      window.quickcast.openContainingFolder(state.record.filePath);
    });

    els.editorVideo.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(els.editorVideo.duration) && els.editorVideo.duration > 0) {
        const wasFull = Math.abs(state.trimEnd - state.duration) < 0.25;
        state.duration = els.editorVideo.duration;
        if (wasFull || state.trimEnd > state.duration) {
          state.trimEnd = state.duration;
        }
        renderTimeline();
      }
      renderBlurOverlayCanvas();
    });

    // Respect trim range & skip cut ranges during preview playback
    els.editorVideo.addEventListener('timeupdate', () => {
      const t = els.editorVideo.currentTime;
      if (!els.editorVideo.paused) {
        if (t < state.trimStart) {
          els.editorVideo.currentTime = state.trimStart;
          return;
        }
        if (t >= state.trimEnd) {
          els.editorVideo.pause();
          els.editorVideo.currentTime = state.trimStart;
          return;
        }
        const activeCut = state.cuts.find((c) => t >= c.start && t < c.end - 0.04);
        if (activeCut) {
          els.editorVideo.currentTime = Math.min(state.trimEnd, activeCut.end);
          return;
        }
      }
      updatePlayheadUi();
    });

    els.editorVideo.addEventListener('play', () => {
      if (els.editorVideo.currentTime < state.trimStart || els.editorVideo.currentTime >= state.trimEnd) {
        els.editorVideo.currentTime = state.trimStart;
      }
      els.btnEditorPlay.textContent = 'Pause';
    });

    els.editorVideo.addEventListener('pause', () => {
      els.btnEditorPlay.textContent = 'Play';
    });

    els.btnEditorPlay.addEventListener('click', () => {
      if (els.editorVideo.paused) {
        els.editorVideo.play().catch(() => {});
      } else {
        els.editorVideo.pause();
      }
    });

    // Timeline seek & trim handle dragging
    let draggingHandle = null;
    const clientXToTime = (clientX) => {
      const rect = els.timelineTrack.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return Number((ratio * state.duration).toFixed(2));
    };

    els.trimHandleStart.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      draggingHandle = 'start';
    });
    els.trimHandleEnd.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      draggingHandle = 'end';
    });

    els.trimHandleStart.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = e.shiftKey ? 2 : 0.5;
      const delta = e.key === 'ArrowRight' ? step : -step;
      state.trimStart = Math.max(0, Math.min(state.trimEnd - 0.2, state.trimStart + delta));
      renderTimeline();
    });
    els.trimHandleEnd.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = e.shiftKey ? 2 : 0.5;
      const delta = e.key === 'ArrowRight' ? step : -step;
      state.trimEnd = Math.min(state.duration, Math.max(state.trimStart + 0.2, state.trimEnd + delta));
      renderTimeline();
    });

    window.addEventListener('keydown', (e) => {
      if (els.editorView.classList.contains('hidden')) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (els.editorVideo.paused) els.editorVideo.play().catch(() => {});
        else els.editorVideo.pause();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (document.activeElement === els.trimHandleStart || document.activeElement === els.trimHandleEnd) return;
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        const nextTime = (els.editorVideo.currentTime || 0) + (e.key === 'ArrowRight' ? step : -step);
        els.editorVideo.currentTime = Math.max(0, Math.min(state.duration, nextTime));
        updatePlayheadUi();
      } else if (e.key === 'Escape' && state.isDrawingBlur) {
        state.isDrawingBlur = false;
        els.btnToggleDrawBlur.classList.remove('is-active');
        els.editorBlurCanvas.classList.remove('is-drawing');
        renderBlurOverlayCanvas();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!draggingHandle) return;
      const t = clientXToTime(e.clientX);
      if (draggingHandle === 'start') {
        state.trimStart = Math.max(0, Math.min(state.trimEnd - 0.2, t));
      } else {
        state.trimEnd = Math.min(state.duration, Math.max(state.trimStart + 0.2, t));
      }
      renderTimeline();
    });

    window.addEventListener('mouseup', () => {
      draggingHandle = null;
    });

    els.timelineTrack.addEventListener('click', (e) => {
      if (draggingHandle) return;
      const t = clientXToTime(e.clientX);
      els.editorVideo.currentTime = t;
      updatePlayheadUi();
    });

    if (els.timelineHoverTip) {
      els.timelineTrack.addEventListener('mousemove', (e) => {
        const rect = els.timelineTrack.getBoundingClientRect();
        const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const t = (relX / Math.max(1, rect.width)) * state.duration;
        els.timelineHoverTip.textContent = fmtSec(t);
        els.timelineHoverTip.style.left = `${relX}px`;
        els.timelineHoverTip.classList.remove('hidden');
      });
      els.timelineTrack.addEventListener('mouseleave', () => {
        els.timelineHoverTip.classList.add('hidden');
      });
    }

    // Exact trim numeric inputs
    els.inputTrimStart.addEventListener('change', () => {
      const val = Number(els.inputTrimStart.value) || 0;
      state.trimStart = Math.max(0, Math.min(state.trimEnd - 0.2, val));
      renderTimeline();
    });
    els.inputTrimEnd.addEventListener('change', () => {
      const val = Number(els.inputTrimEnd.value) || state.duration;
      state.trimEnd = Math.min(state.duration, Math.max(state.trimStart + 0.2, val));
      renderTimeline();
    });

    // Cut selection controls
    const syncSelFromInputs = () => {
      state.selStart = Math.max(0, Math.min(state.duration, Number(els.inputSelStart.value) || 0));
      state.selEnd = Math.max(0, Math.min(state.duration, Number(els.inputSelEnd.value) || 0));
      renderTimeline();
    };
    els.inputSelStart.addEventListener('change', syncSelFromInputs);
    els.inputSelEnd.addEventListener('change', syncSelFromInputs);

    els.btnSetSelStart.addEventListener('click', () => {
      state.selStart = Number((els.editorVideo.currentTime || 0).toFixed(1));
      els.inputSelStart.value = state.selStart.toFixed(1);
      if (state.selEnd <= state.selStart) {
        state.selEnd = Math.min(state.duration, Number((state.selStart + 2).toFixed(1)));
        els.inputSelEnd.value = state.selEnd.toFixed(1);
      }
      renderTimeline();
    });

    els.btnSetSelEnd.addEventListener('click', () => {
      state.selEnd = Number((els.editorVideo.currentTime || 0).toFixed(1));
      els.inputSelEnd.value = state.selEnd.toFixed(1);
      renderTimeline();
    });

    els.btnCutSelection.addEventListener('click', () => {
      const s = Math.max(state.trimStart, Number(els.inputSelStart.value) || 0);
      const e = Math.min(state.trimEnd, Number(els.inputSelEnd.value) || 0);
      if (e - s < 0.2) {
        state.onToast('Select at least 0.2 seconds to cut.');
        return;
      }
      pushCutUndo();
      state.cuts.push({
        id: `cut-${Date.now()}`,
        start: Number(s.toFixed(2)),
        end: Number(e.toFixed(2)),
        source: 'manual',
      });
      state.selStart = 0;
      state.selEnd = 0;
      renderTimeline();
      renderLists();
    });

    els.btnUndoCut.addEventListener('click', () => {
      if (state.cutsUndoStack.length === 0) return;
      state.cuts = state.cutsUndoStack.pop();
      renderTimeline();
      renderLists();
    });

    els.btnResetEdits.addEventListener('click', () => {
      state.trimStart = 0;
      state.trimEnd = state.duration;
      state.cuts = [];
      state.cutsUndoStack = [];
      state.blurs = [];
      state.pendingSilences = [];
      els.silencePreviewBox.classList.add('hidden');
      renderTimeline();
      renderLists();
      renderBlurOverlayCanvas();
      state.onToast('All timeline edits reset.');
    });

    // Auto-trim pauses
    els.btnAutoTrimPauses.addEventListener('click', async () => {
      if (!state.record) return;
      const threshold = Math.max(0.4, Number(els.inputSilenceThreshold.value) || 1.5);
      els.btnAutoTrimPauses.disabled = true;
      els.btnAutoTrimPauses.textContent = 'Scanning…';
      try {
        const silences = await window.quickcast.detectSilences(state.record.filePath, threshold);
        state.pendingSilences = silences;
        if (silences.length === 0) {
          els.silencePreviewBox.classList.add('hidden');
          state.onToast(`No silent stretches >= ${threshold}s found.`);
        } else {
          const total = silences.reduce((acc, s) => acc + (s.end - s.start), 0);
          els.silenceSummaryText.textContent = `Found ${silences.length} pause(s) totaling ${total.toFixed(1)}s`;
          els.silencePreviewBox.classList.remove('hidden');
        }
      } catch (err) {
        state.onToast(`Silence detection failed: ${err.message || err}`);
      } finally {
        els.btnAutoTrimPauses.disabled = false;
        els.btnAutoTrimPauses.textContent = 'Auto-trim pauses';
      }
    });

    els.btnApplySilences.addEventListener('click', () => {
      if (state.pendingSilences.length === 0) return;
      pushCutUndo();
      state.cuts.push(...state.pendingSilences);
      state.pendingSilences = [];
      els.silencePreviewBox.classList.add('hidden');
      renderTimeline();
      renderLists();
      state.onToast('Silent pauses added to cuts list.');
    });

    els.btnDiscardSilences.addEventListener('click', () => {
      state.pendingSilences = [];
      els.silencePreviewBox.classList.add('hidden');
    });

    // Blur rectangle drawing on preview canvas
    els.btnToggleDrawBlur.addEventListener('click', () => {
      state.isDrawingBlur = !state.isDrawingBlur;
      els.btnToggleDrawBlur.classList.toggle('is-active', state.isDrawingBlur);
      els.editorBlurCanvas.classList.toggle('is-drawing', state.isDrawingBlur);
      if (state.isDrawingBlur) {
        const cur = Number((els.editorVideo.currentTime || 0).toFixed(1));
        els.inputBlurStart.value = cur.toFixed(1);
        els.inputBlurEnd.value = Math.min(state.duration, cur + 5).toFixed(1);
      }
      renderBlurOverlayCanvas();
    });

    const hitTestBlur = (px, py) => {
      const box = getVideoDisplayBox();
      const t = els.editorVideo.currentTime || 0;
      const pad = 9;
      for (let i = state.blurs.length - 1; i >= 0; i -= 1) {
        const b = state.blurs[i];
        if (t < b.start || t > b.end) continue;
        const rx = box.dx + b.nx * box.dw;
        const ry = box.dy + b.ny * box.dh;
        const rw = b.nw * box.dw;
        const rh = b.nh * box.dh;
        const corners = [
          ['nw', rx, ry],
          ['ne', rx + rw, ry],
          ['sw', rx, ry + rh],
          ['se', rx + rw, ry + rh],
        ];
        for (const [mode, cx, cy] of corners) {
          if (Math.abs(px - cx) <= pad && Math.abs(py - cy) <= pad) {
            return { blur: b, mode };
          }
        }
        if (px >= rx && px <= rx + rw && py >= ry && py <= ry + rh) {
          return { blur: b, mode: 'move' };
        }
      }
      return null;
    };

    let drawStartPt = null;
    els.editorBlurCanvas.addEventListener('mousedown', (e) => {
      const rect = els.editorBlurCanvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      if (state.isDrawingBlur) {
        drawStartPt = { x: px, y: py };
        state.drawDraft = { x: drawStartPt.x, y: drawStartPt.y, w: 0, h: 0 };
        return;
      }
      const hit = hitTestBlur(px, py);
      if (hit) {
        state.blurDrag = {
          id: hit.blur.id,
          mode: hit.mode,
          startX: px,
          startY: py,
          orig: { ...hit.blur },
        };
      }
    });

    els.editorBlurCanvas.addEventListener('mousemove', (e) => {
      const rect = els.editorBlurCanvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (state.blurDrag) {
        const box = getVideoDisplayBox();
        const dnx = (px - state.blurDrag.startX) / Math.max(1, box.dw);
        const dny = (py - state.blurDrag.startY) / Math.max(1, box.dh);
        const target = state.blurs.find((b) => b.id === state.blurDrag.id);
        if (target) {
          const o = state.blurDrag.orig;
          if (state.blurDrag.mode === 'move') {
            target.nx = Math.max(0, Math.min(1 - o.nw, o.nx + dnx));
            target.ny = Math.max(0, Math.min(1 - o.nh, o.ny + dny));
          } else {
            let x1 = o.nx;
            let y1 = o.ny;
            let x2 = o.nx + o.nw;
            let y2 = o.ny + o.nh;
            if (state.blurDrag.mode.includes('w')) x1 = Math.max(0, Math.min(x2 - 0.03, o.nx + dnx));
            if (state.blurDrag.mode.includes('e')) x2 = Math.min(1, Math.max(x1 + 0.03, o.nx + o.nw + dnx));
            if (state.blurDrag.mode.includes('n')) y1 = Math.max(0, Math.min(y2 - 0.03, o.ny + dny));
            if (state.blurDrag.mode.includes('s')) y2 = Math.min(1, Math.max(y1 + 0.03, o.ny + o.nh + dny));
            target.nx = x1;
            target.ny = y1;
            target.nw = x2 - x1;
            target.nh = y2 - y1;
          }
          renderBlurOverlayCanvas();
        }
        return;
      }

      if (state.isDrawingBlur && drawStartPt) {
        state.drawDraft = {
          x: Math.min(drawStartPt.x, px),
          y: Math.min(drawStartPt.y, py),
          w: Math.abs(px - drawStartPt.x),
          h: Math.abs(py - drawStartPt.y),
        };
        renderBlurOverlayCanvas();
        return;
      }

      if (!state.isDrawingBlur) {
        const hit = hitTestBlur(px, py);
        if (!hit) els.editorBlurCanvas.style.cursor = 'default';
        else if (hit.mode === 'move') els.editorBlurCanvas.style.cursor = 'move';
        else if (hit.mode === 'nw' || hit.mode === 'se') els.editorBlurCanvas.style.cursor = 'nwse-resize';
        else els.editorBlurCanvas.style.cursor = 'nesw-resize';
      }
    });

    window.addEventListener('mouseup', () => {
      if (state.blurDrag) {
        state.blurDrag = null;
        return;
      }
      if (!state.isDrawingBlur || !drawStartPt || !state.drawDraft) {
        drawStartPt = null;
        return;
      }
      const d = state.drawDraft;
      drawStartPt = null;
      state.drawDraft = null;

      if (d.w >= 12 && d.h >= 12) {
        const box = getVideoDisplayBox();
        const x1 = Math.max(box.dx, Math.min(box.dx + box.dw, d.x));
        const y1 = Math.max(box.dy, Math.min(box.dy + box.dh, d.y));
        const x2 = Math.max(box.dx, Math.min(box.dx + box.dw, d.x + d.w));
        const y2 = Math.max(box.dy, Math.min(box.dy + box.dh, d.y + d.h));

        if (x2 - x1 >= 8 && y2 - y1 >= 8) {
          const bStart = Math.max(0, Number(els.inputBlurStart.value) || 0);
          const bEnd = Math.min(state.duration, Math.max(bStart + 0.2, Number(els.inputBlurEnd.value) || state.duration));
          state.blurs.push({
            id: `blur-${Date.now()}`,
            nx: (x1 - box.dx) / box.dw,
            ny: (y1 - box.dy) / box.dh,
            nw: (x2 - x1) / box.dw,
            nh: (y2 - y1) / box.dh,
            start: Number(bStart.toFixed(2)),
            end: Number(bEnd.toFixed(2)),
          });
          state.isDrawingBlur = false;
          els.btnToggleDrawBlur.classList.remove('is-active');
          els.editorBlurCanvas.classList.remove('is-drawing');
          renderTimeline();
          renderLists();
        }
      }
      renderBlurOverlayCanvas();
    });

    // Chapters
    els.btnAddChapterAtPlayhead.addEventListener('click', async () => {
      if (!state.record) return;
      const t = Number((els.editorVideo.currentTime || 0).toFixed(2));
      const ch = {
        id: `ch-${Date.now()}`,
        time: t,
        title: `Chapter ${state.chapters.length + 1}`,
      };
      state.chapters.push(ch);
      renderTimeline();
      renderLists();
      const updated = await window.quickcast.updateChapters(state.record.id, state.chapters);
      state.record = updated;
      if (state.onRecordUpdated) state.onRecordUpdated(updated);
    });

    // Export preset change
    els.exportPresetSelect.addEventListener('change', () => {
      const val = els.exportPresetSelect.value;
      els.btnExportEdited.textContent = val === 'gif' ? 'Export GIF' : 'Export edited MP4';
    });

    els.btnSaveOriginal.addEventListener('click', () => {
      state.onToast('Original recording kept intact in your Library.');
      close();
      if (state.onBack) state.onBack();
    });

    els.btnExportEdited.addEventListener('click', async () => {
      if (!state.record || state.isExporting) return;
      const presetVal = els.exportPresetSelect.value;
      const format = presetVal === 'gif' ? 'gif' : 'mp4';
      const editedDur = getEditedDuration();
      if (format === 'gif' && editedDur > 15.05) {
        state.onToast(`GIF export requires an edited selection of 15s or less (currently ${editedDur.toFixed(1)}s). Trim or cut first.`);
        return;
      }

      state.isExporting = true;
      state.exportCanceled = false;
      els.btnExportEdited.disabled = true;
      els.exportProgressBox.classList.remove('hidden');
      els.exportResultBanner.classList.add('hidden');
      els.exportProgressFill.style.setProperty('--fill-scale', '0.05');
      els.exportProgressPct.textContent = '5%';
      els.exportProgressLabel.textContent = format === 'gif' ? 'Rendering animated GIF' : 'Exporting edited MP4';

      try {
        const res = await window.quickcast.exportEdited({
          recordingId: state.record.id,
          format,
          preset: presetVal === 'email' ? 'email' : 'teams',
          trimStart: state.trimStart,
          trimEnd: state.trimEnd,
          cuts: state.cuts,
          blurs: state.blurs,
          chapters: state.chapters,
        });

        els.exportProgressFill.style.setProperty('--fill-scale', '1');
        els.exportProgressPct.textContent = '100%';
        const sizeMb = ((Number(res.sizeBytes) || 0) / (1024 * 1024)).toFixed(2);
        const warnText = res.exceedsEmailLimit
          ? ' Warning: file exceeds 10 MB even at 720p compression — try trimming shorter for email.'
          : '';

        els.exportResultBanner.innerHTML = '';
        const msg = document.createElement('div');
        msg.className = 'row-between';
        const txt = document.createElement('span');
        txt.textContent = `Exported ${res.outputPath.split(/[\\/]/).pop()} (${sizeMb} MB${res.usedStreamCopy ? ', fast stream-copy' : ''}).${warnText}`;
        const acts = document.createElement('div');
        acts.className = 'row';
        const copyBtn = document.createElement('button');
        copyBtn.className = 'btn-primary btn-sm';
        copyBtn.textContent = format === 'gif' ? 'Copy path' : 'Copy video file';
        copyBtn.addEventListener('click', async () => {
          if (format === 'gif') await window.quickcast.copyFilePath(res.outputPath);
          else await window.quickcast.copyVideoFile(res.outputPath);
          state.onToast('Copied to clipboard.');
        });
        const openBtn = document.createElement('button');
        openBtn.className = 'btn-secondary btn-sm';
        openBtn.textContent = 'Open folder';
        openBtn.addEventListener('click', () => window.quickcast.openContainingFolder(res.outputPath));
        acts.append(copyBtn, openBtn);
        msg.append(txt, acts);
        els.exportResultBanner.appendChild(msg);
        els.exportResultBanner.classList.remove('hidden');

        if (res.record && state.onRecordUpdated) {
          state.onRecordUpdated(res.record);
        }
        state.trimStart = 0;
        state.trimEnd = state.duration;
        state.cuts = [];
        state.cutsUndoStack = [];
        state.blurs = [];
        renderTimeline();
        renderLists();
      } catch (err) {
        if (state.exportCanceled) {
          state.onToast('Export canceled.');
        } else {
          state.onToast(`Export failed: ${err.message || err}`);
        }
      } finally {
        state.isExporting = false;
        state.exportCanceled = false;
        els.btnExportEdited.disabled = false;
        els.exportProgressBox.classList.add('hidden');
      }
    });

    if (els.btnCancelExport) {
      els.btnCancelExport.addEventListener('click', async () => {
        if (!state.isExporting) return;
        state.exportCanceled = true;
        await window.quickcast.cancelExport();
      });
    }

    window.quickcast.onExportProgress((pct) => {
      if (!state.isExporting) return;
      const clamped = Math.max(0, Math.min(1, (Number(pct) || 0) / 100));
      els.exportProgressFill.style.setProperty('--fill-scale', clamped.toFixed(3));
      els.exportProgressPct.textContent = `${pct}%`;
    });

    els.btnEditorRename.addEventListener('click', () => {
      if (!state.record || !state.onShowDialog) return;
      state.onShowDialog({
        title: 'Rename Recording / Edit Case ID',
        fields: [
          { id: 'name', label: 'File Name (without .mp4)', value: state.record.fileName.replace(/\.mp4$/i, '') },
          { id: 'caseId', label: 'Case / Ticket / Project ID (updates .txt sidecar)', value: state.record.caseId || '' },
        ],
        confirmText: 'Save Changes',
        onConfirm: async (vals) => {
          const prevTime = els.editorVideo.currentTime || 0;
          releaseVideoHandle();
          await new Promise((r) => setTimeout(r, 60));
          const updated = await window.quickcast.renameRecording(state.record.id, {
            newFileName: vals.name,
            newCaseId: vals.caseId,
          });
          state.record = updated;
          els.editorTitle.textContent = updated.fileName;
          if (updated.caseId) {
            els.editorCaseBadge.textContent = updated.caseId;
            els.editorCaseBadge.classList.remove('hidden');
          } else {
            els.editorCaseBadge.classList.add('hidden');
          }
          els.editorVideo.src = `${toFileUrl(updated.filePath)}?t=${Date.now()}`;
          els.editorVideo.addEventListener(
            'loadedmetadata',
            () => {
              els.editorVideo.currentTime = Math.min(prevTime, els.editorVideo.duration || prevTime);
            },
            { once: true }
          );
          els.editorVideo.load();
          if (state.onRecordUpdated) state.onRecordUpdated(updated);
          state.onToast('Recording renamed.');
        },
      });
    });

    els.btnEditorDelete.addEventListener('click', () => {
      if (!state.record || !state.onShowDialog) return;
      state.onShowDialog({
        title: 'Delete Recording',
        message: `Permanently delete "${state.record.fileName}" from disk? This cannot be undone.`,
        confirmText: 'Delete Recording',
        onConfirm: async () => {
          const delId = state.record.id;
          close();
          await new Promise((r) => setTimeout(r, 60));
          await window.quickcast.deleteRecording(delId);
          if (state.onRecordDeleted) state.onRecordDeleted(delId);
          if (state.onBack) state.onBack();
        },
      });
    });
  }

  return {
    init,
    open,
    close,
    pausePlayback,
    hasUnsavedEdits,
  };
})();
