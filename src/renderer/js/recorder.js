'use strict';

/**
 * QuickCast Recorder Controller
 * - Enumerates mic & camera devices + live mic level meter
 * - 3-second Mic/Camera self-test ("Test my setup")
 * - Floating, transparent, draggable Camera Bubble popup window
 * - Unthrottled Web Worker 30fps compositor (Screen/Window + Camera Bubble + Click Highlight + Keystroke Overlay)
 * - WebAudio mixer (Mic + optional Windows loopback computer audio)
 * - Single continuous MediaRecorder stream even across Pause/Resume, streaming chunks every 1s to Main for crash recovery
 */
window.QuickCastRecorder = (() => {
  function buildWorkerSrc(fps) {
    const intervalMs = Math.max(15, Math.round(1000 / (Number(fps) === 60 ? 60 : 30)));
    return `
      let timer = null;
      self.onmessage = (e) => {
        if (e.data === 'start') {
          if (timer) clearInterval(timer);
          timer = setInterval(() => self.postMessage('tick'), ${intervalMs});
        } else if (e.data === 'stop') {
          if (timer) clearInterval(timer);
          timer = null;
        }
      };
    `;
  }

  const state = {
    isRecording: false,
    isPaused: false,
    sessionId: null,
    micAvailable: false,
    cameraAvailable: false,
    micMuted: false,
    cameraVisible: false,
    annotateActive: false,
    cameraMirror: true,
    cameraSize: 'M',
    cameraPosition: { preset: 'bottom-left', nx: 0.03, ny: 0.72 },
    chapters: [],
    activeElapsedMs: 0,
    lastResumeAt: 0,

    // Streams & Nodes
    previewMicStream: null,
    audioCtxMeter: null,
    meterRaf: null,

    recScreenStream: null,
    recCamStream: null,
    recCamVideo: null,
    recMicStream: null,
    recAudioCtx: null,
    micGainNode: null,
    mediaRecorder: null,
    worker: null,
    timerInterval: null,
    bubbleWin: null,
    bubbleVideoEl: null,

    // Visual overlays during recording
    clicks: [], // { nx, ny, createdAt }
    lastKeyOverlay: null, // { combo, createdAt }
    annotationStrokes: [], // [{ tool, color, laser, createdAt, points, start, end }]

    // Callbacks
    onMeterLevel: null,
    onDevicesUpdated: null,
    onStateChanged: null,
    onToast: null,
    onFinalizeDone: null,

    // Chunk write serialization
    chunkQueue: Promise.resolve(),
    countdownAborted: false,
  };

  function getCornerNormalized(preset) {
    switch (preset) {
      case 'bottom-right':
        return { preset, nx: 0.82, ny: 0.72 };
      case 'top-left':
        return { preset, nx: 0.03, ny: 0.05 };
      case 'top-right':
        return { preset, nx: 0.82, ny: 0.05 };
      case 'bottom-left':
      default:
        return { preset: 'bottom-left', nx: 0.03, ny: 0.72 };
    }
  }

  async function enumerateDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return { mics: [], cameras: [] };
    }
    const list = await navigator.mediaDevices.enumerateDevices();
    const mics = list.filter((d) => d.kind === 'audioinput');
    const cameras = list.filter((d) => d.kind === 'videoinput');
    state.micAvailable = mics.length > 0;
    state.cameraAvailable = cameras.length > 0;
    if (state.onDevicesUpdated) {
      state.onDevicesUpdated({ mics, cameras });
    }
    return { mics, cameras };
  }

  async function startMicMeter(deviceId) {
    stopMicMeter();
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const audioConstraints =
        deviceId && deviceId !== 'default'
          ? { deviceId: { ideal: deviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      state.previewMicStream = stream;
      state.micAvailable = true;

      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      state.audioCtxMeter = ctx;

      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastMeterUpdateAt = 0;
      let lastMeterPct = -1;
      const tick = (now = 0) => {
        if (!state.audioCtxMeter) return;
        if (now - lastMeterUpdateAt >= 50) {
          lastMeterUpdateAt = now;
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i += 1) {
            const v = Math.abs(data[i] - 128) / 128;
            if (v > peak) peak = v;
          }
          const pct = Math.min(100, Math.round(peak * 220));
          if (pct !== lastMeterPct) {
            lastMeterPct = pct;
            if (state.onMeterLevel) state.onMeterLevel(pct);
          }
        }
        state.meterRaf = requestAnimationFrame(tick);
      };
      tick();
      await enumerateDevices();
    } catch {
      state.micAvailable = false;
      if (state.onMeterLevel) state.onMeterLevel(0);
    }
  }

  function stopMicMeter() {
    if (state.meterRaf) {
      cancelAnimationFrame(state.meterRaf);
      state.meterRaf = null;
    }
    if (state.audioCtxMeter) {
      state.audioCtxMeter.close().catch(() => {});
      state.audioCtxMeter = null;
    }
    if (state.previewMicStream) {
      state.previewMicStream.getTracks().forEach((t) => t.stop());
      state.previewMicStream = null;
    }
  }

  function renderBubbleDom() {
    if (!state.bubbleWin || state.bubbleWin.closed) return;
    const doc = state.bubbleWin.document;
    doc.title = 'QuickCast Camera Bubble';
    doc.body.innerHTML = '';
    doc.head.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        html, body {
          width: 100%; height: 100%;
          overflow: hidden;
          background: transparent;
          -webkit-app-region: drag;
        }
        .bubble-ring {
          width: 100%;
          height: 100%;
          border-radius: 50%;
          border: 3px solid #68B5FA;
          background: #090B0E;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        video {
          width: 100%;
          height: 100%;
          object-fit: cover;
          border-radius: 50%;
          transform: ${state.cameraMirror ? 'scaleX(-1)' : 'none'};
        }
      </style>
    `;
    const ring = doc.createElement('div');
    ring.className = 'bubble-ring';
    const vid = doc.createElement('video');
    vid.autoplay = true;
    vid.muted = true;
    vid.playsInline = true;
    if (state.recCamStream) {
      vid.srcObject = state.recCamStream;
      vid.play().catch(() => {});
    }
    ring.appendChild(vid);
    doc.body.appendChild(ring);
    state.bubbleVideoEl = vid;
  }

  async function ensureCameraStream(cameraId) {
    if (state.recCamStream) return state.recCamStream;
    try {
      const videoConstraints =
        cameraId && cameraId !== 'default'
          ? { deviceId: { ideal: cameraId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { width: { ideal: 640 }, height: { ideal: 480 } };
      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      state.recCamStream = stream;
      state.cameraAvailable = true;
      return stream;
    } catch {
      state.cameraAvailable = false;
      return null;
    }
  }

  async function openOrUpdateBubbleWindow(settings) {
    state.cameraMirror = Boolean(settings.cameraMirror);
    state.cameraSize = settings.cameraSize || 'M';
    if (settings.cameraPosition) {
      state.cameraPosition = settings.cameraPosition;
    }

    const shouldShow = Boolean(settings.cameraEnabled) && state.cameraVisible;
    if (!shouldShow) {
      if (state.bubbleWin && !state.bubbleWin.closed) {
        await window.quickcast.syncCameraBubbleState({ visible: false });
      }
      return;
    }

    const stream = await ensureCameraStream(settings.selectedCameraId);
    if (!stream) {
      state.cameraVisible = false;
      if (state.onToast) {
        state.onToast('No camera detected — continuing with screen-only capture.');
      }
      return;
    }

    if (!state.bubbleWin || state.bubbleWin.closed) {
      state.bubbleWin = window.open('about:blank', 'cameraBubble');
      if (state.bubbleWin) {
        renderBubbleDom();
      }
    } else if (state.bubbleVideoEl) {
      state.bubbleVideoEl.style.transform = state.cameraMirror ? 'scaleX(-1)' : 'none';
      if (state.bubbleVideoEl.srcObject !== stream) {
        state.bubbleVideoEl.srcObject = stream;
        state.bubbleVideoEl.play().catch(() => {});
      }
    }

    await window.quickcast.syncCameraBubbleState({
      visible: true,
      size: state.cameraSize,
      position: state.cameraPosition,
    });
  }

  function closeBubbleWindow(releaseStream = false) {
    if (state.bubbleWin && !state.bubbleWin.closed) {
      try {
        state.bubbleWin.close();
      } catch {
        // ignore
      }
    }
    state.bubbleWin = null;
    state.bubbleVideoEl = null;
    if (releaseStream && !state.isRecording && state.recCamStream) {
      state.recCamStream.getTracks().forEach((t) => t.stop());
      state.recCamStream = null;
    }
  }

  async function syncPreviewBubble(settings, isHomeView = true) {
    if (state.isRecording) return;
    if (!isHomeView || !settings?.cameraEnabled) {
      state.cameraVisible = false;
      closeBubbleWindow(true);
      return;
    }
    state.cameraVisible = true;
    await openOrUpdateBubbleWindow({
      ...settings,
      cameraEnabled: true,
    });
  }

  function getActiveElapsedSec() {
    if (!state.isRecording) return 0;
    const extra = state.isPaused ? 0 : Date.now() - state.lastResumeAt;
    return (state.activeElapsedMs + extra) / 1000;
  }

  function pushLiveState() {
    const payload = {
      isRecording: state.isRecording,
      paused: state.isPaused,
      elapsedSec: getActiveElapsedSec(),
      micMuted: state.micMuted,
      micAvailable: state.micAvailable,
      cameraVisible: state.cameraVisible,
      cameraAvailable: state.cameraAvailable,
      annotateActive: state.annotateActive,
    };
    window.quickcast.updateRecordingLiveState(payload);
    if (state.onStateChanged) state.onStateChanged(payload);
  }

  function runCountdown(overlayEl, numberEl, cancelBtn) {
    return new Promise((resolve) => {
      state.countdownAborted = false;
      overlayEl.classList.remove('hidden');
      let remaining = 3;
      numberEl.textContent = String(remaining);

      const onCancel = () => {
        state.countdownAborted = true;
        cleanup();
        resolve(false);
      };
      const cleanup = () => {
        clearInterval(iv);
        cancelBtn.removeEventListener('click', onCancel);
        overlayEl.classList.add('hidden');
      };

      cancelBtn.addEventListener('click', onCancel);
      const iv = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          cleanup();
          resolve(true);
        } else {
          numberEl.textContent = String(remaining);
        }
      }, 1000);
    });
  }

  async function ensureCamVideoElement() {
    if (!state.recCamStream) return null;
    if (!state.recCamVideo) {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      state.recCamVideo = v;
    }
    if (state.recCamVideo.srcObject !== state.recCamStream) {
      state.recCamVideo.srcObject = state.recCamStream;
      await state.recCamVideo.play().catch(() => {});
    }
    return state.recCamVideo;
  }

  async function acquireScreenStream(sourceId, includeComputerAudio, targetFps = 30) {
    await window.quickcast.setPendingDisplaySource(sourceId, includeComputerAudio);
    if (includeComputerAudio) {
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        if (displayStream.getAudioTracks().length === 0 && state.onToast) {
          state.onToast('Computer audio loopback was not available; recording with microphone only.');
        }
        return displayStream;
      } catch {
        if (state.onToast) {
          state.onToast('Computer audio loopback could not be captured; recording with microphone only.');
        }
      }
    }

    // Direct desktopCapturer constraint (works seamlessly for both screen & specific window)
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: sourceId,
          maxFrameRate: Number(targetFps) === 60 ? 60 : 30,
        },
      },
    });
  }

  async function startRecording({ settings, source, caseId, countdownUi }) {
    if (state.isRecording) return;

    const targetFps = Number(settings.fps) === 60 ? 60 : 30;
    const region = settings.sourceType === 'region' ? settings.captureRegion : null;

    // Resolve source if not pre-picked
    let targetSource = source;
    if (!targetSource || settings.sourceType === 'region') {
      const all = await window.quickcast.listSources();
      if (settings.sourceType === 'window') {
        targetSource = all.find((s) => s.type === 'window') || all.find((s) => s.type === 'screen');
      } else if (region?.displayId) {
        targetSource =
          all.find((s) => s.type === 'screen' && String(s.displayId) === String(region.displayId)) ||
          all.find((s) => s.type === 'screen' && s.isPrimary) ||
          all.find((s) => s.type === 'screen') ||
          all[0];
      } else {
        targetSource = all.find((s) => s.type === 'screen' && s.isPrimary) || all.find((s) => s.type === 'screen') || all[0];
      }
    }
    if (!targetSource) {
      throw new Error('No screen or application window source available to record.');
    }

    stopMicMeter();

    // Acquire microphone (gracefully allow screen-only if no mic found)
    let micStream = null;
    try {
      const audioConstraint =
        settings.selectedMicId && settings.selectedMicId !== 'default'
          ? { deviceId: { ideal: settings.selectedMicId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };
      micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
      state.micAvailable = true;
    } catch {
      state.micAvailable = false;
      if (state.onToast) {
        state.onToast('No microphone found — recording screen without mic audio.');
      }
    }

    // Acquire camera if enabled (gracefully allow screen-only if missing)
    state.cameraVisible = Boolean(settings.cameraEnabled);
    state.cameraMirror = Boolean(settings.cameraMirror);
    state.cameraSize = settings.cameraSize || 'M';
    state.cameraPosition = settings.cameraPosition || getCornerNormalized('bottom-left');
    if (state.cameraVisible) {
      await openOrUpdateBubbleWindow(settings);
    }

    // Acquire screen/window stream (+ optional Windows loopback system audio)
    let screenStream;
    try {
      screenStream = await acquireScreenStream(targetSource.id, Boolean(settings.computerAudio), targetFps);
    } catch (err) {
      if (micStream) micStream.getTracks().forEach((t) => t.stop());
      if (state.recCamStream) {
        state.recCamStream.getTracks().forEach((t) => t.stop());
        state.recCamStream = null;
      }
      closeBubbleWindow();
      throw err;
    }

    // Optional 3-second countdown before capture begins
    if (settings.countdown && countdownUi) {
      const proceed = await runCountdown(countdownUi.overlay, countdownUi.number, countdownUi.cancelBtn);
      if (!proceed) {
        screenStream.getTracks().forEach((t) => t.stop());
        if (micStream) micStream.getTracks().forEach((t) => t.stop());
        if (state.recCamStream) {
          state.recCamStream.getTracks().forEach((t) => t.stop());
          state.recCamStream = null;
        }
        closeBubbleWindow();
        startMicMeter(settings.selectedMicId);
        return;
      }
    }

    state.recScreenStream = screenStream;
    state.recMicStream = micStream;
    state.micMuted = !settings.micEnabled;
    state.annotateActive = false;
    state.chapters = [];
    state.clicks = [];
    state.lastKeyOverlay = null;
    state.annotationStrokes = [];

    // Prepare hidden video elements for compositor
    const screenVideo = document.createElement('video');
    screenVideo.muted = true;
    screenVideo.playsInline = true;
    screenVideo.srcObject = screenStream;
    await screenVideo.play();

    if (state.recCamStream) {
      await ensureCamVideoElement();
    }

    // Determine output canvas dimensions (720p or 1080p max, downscale only, even integers)
    const fullW = screenVideo.videoWidth || 1920;
    const fullH = screenVideo.videoHeight || 1080;
    const cropX = region ? Math.max(0, Math.round(region.nx * fullW)) : 0;
    const cropY = region ? Math.max(0, Math.round(region.ny * fullH)) : 0;
    const cropW = region ? Math.max(16, Math.min(fullW - cropX, Math.round(region.nw * fullW))) : fullW;
    const cropH = region ? Math.max(16, Math.min(fullH - cropY, Math.round(region.nh * fullH))) : fullH;
    const maxW = settings.quality === '720p' ? 1280 : 1920;
    const maxH = settings.quality === '720p' ? 720 : 1080;
    const scale = Math.min(1, maxW / cropW, maxH / cropH);
    const outW = Math.max(2, Math.floor((cropW * scale) / 2) * 2);
    const outH = Math.max(2, Math.floor((cropH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: false });

    // WebAudio mixer: Mic + Computer Loopback + silent keepalive
    const audioCtx = new AudioContext({ sampleRate: 48000 });
    const dest = audioCtx.createMediaStreamDestination();

    // Silent keepalive ensures audio track stays active even when mic is muted
    const keepAlive = audioCtx.createConstantSource();
    const keepGain = audioCtx.createGain();
    keepGain.gain.value = 0.00001;
    keepAlive.connect(keepGain);
    keepGain.connect(dest);
    keepAlive.start();

    if (micStream && micStream.getAudioTracks().length > 0) {
      const micSrc = audioCtx.createMediaStreamSource(micStream);
      const micGain = audioCtx.createGain();
      micGain.gain.value = state.micMuted ? 0 : 1;
      micSrc.connect(micGain);
      micGain.connect(dest);
      state.micGainNode = micGain;
    }

    if (screenStream.getAudioTracks().length > 0) {
      const sysSrc = audioCtx.createMediaStreamSource(screenStream);
      const sysGain = audioCtx.createGain();
      sysGain.gain.value = 1;
      sysSrc.connect(sysGain);
      sysGain.connect(dest);
    }

    state.recAudioCtx = audioCtx;

    // Begin crash-recoverable session on disk
    const { sessionId } = await window.quickcast.beginRecordingSession({
      caseId,
      sourceId: targetSource.id,
      sourceName: region ? `Region (${outW}x${outH})` : targetSource.name,
      sourceType: targetSource.type,
      displayId: targetSource.displayId,
      quality: settings.quality,
      fps: targetFps,
      hardwareEncoding: settings.hardwareEncoding || 'auto',
      lowBitrateMode: settings.lowBitrateMode,
      width: outW,
      height: outH,
      clickHighlight: Boolean(settings.clickHighlight),
      keystrokeOverlay: Boolean(settings.keystrokeOverlay),
    });

    state.sessionId = sessionId;
    state.isRecording = true;
    state.isPaused = false;
    state.activeElapsedMs = 0;
    state.lastResumeAt = Date.now();
    state.chunkQueue = Promise.resolve();

    // Render one initial frame immediately
    const activeSessionId = sessionId;
    const drawFrame = () => {
      if (!state.isRecording) return;
      if (state.isPaused) return;

      const vw = screenVideo.videoWidth || outW;
      const vh = screenVideo.videoHeight || outH;
      if (vw > 0 && vh > 0) {
        const sx = region ? Math.max(0, Math.round(region.nx * vw)) : 0;
        const sy = region ? Math.max(0, Math.round(region.ny * vh)) : 0;
        const sw = region ? Math.max(16, Math.min(vw - sx, Math.round(region.nw * vw))) : vw;
        const sh = region ? Math.max(16, Math.min(vh - sy, Math.round(region.nh * vh))) : vh;
        const fitScale = Math.min(outW / sw, outH / sh);
        const dw = sw * fitScale;
        const dh = sh * fitScale;
        const dx = (outW - dw) / 2;
        const dy = (outH - dh) / 2;
        if (Math.abs(outW - dw) > 1 || Math.abs(outH - dh) > 1) {
          ctx.fillStyle = '#0F1115';
          ctx.fillRect(0, 0, outW, outH);
        }
        ctx.drawImage(screenVideo, sx, sy, sw, sh, dx, dy, dw, dh);
      } else {
        ctx.fillStyle = '#0F1115';
        ctx.fillRect(0, 0, outW, outH);
      }

      const now = Date.now();

      // Draw live on-screen annotations (persistent & laser-fade strokes)
      state.annotationStrokes = state.annotationStrokes.filter((s) => !s.laser || now - s.createdAt < 2500);
      for (const s of state.annotationStrokes) {
        const alpha = s.laser
          ? (now - s.createdAt < 1600 ? 1 : Math.max(0, 1 - (now - s.createdAt - 1600) / 900))
          : 1;
        if (alpha <= 0) continue;
        const mapX = (nxVal) => (region ? ((nxVal - region.nx) / Math.max(0.01, region.nw)) * outW : nxVal * outW);
        const mapY = (nyVal) => (region ? ((nyVal - region.ny) / Math.max(0.01, region.nh)) * outH : nyVal * outH);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = s.color || '#F2B233';
        ctx.fillStyle = s.color || '#F2B233';
        ctx.lineWidth = Math.max(3, Math.round(outH * 0.004));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (s.tool === 'pen' && Array.isArray(s.points) && s.points.length > 0) {
          ctx.beginPath();
          ctx.moveTo(mapX(s.points[0].x), mapY(s.points[0].y));
          for (let i = 1; i < s.points.length; i += 1) {
            ctx.lineTo(mapX(s.points[i].x), mapY(s.points[i].y));
          }
          ctx.stroke();
        } else if (s.tool === 'box' && s.start && s.end) {
          const x1 = mapX(s.start.x);
          const y1 = mapY(s.start.y);
          const x2 = mapX(s.end.x);
          const y2 = mapY(s.end.y);
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        } else if (s.tool === 'arrow' && s.start && s.end) {
          const x1 = mapX(s.start.x);
          const y1 = mapY(s.start.y);
          const x2 = mapX(s.end.x);
          const y2 = mapY(s.end.y);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const head = Math.max(12, Math.round(outH * 0.015));
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
          ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Draw mouse-click highlight rings
      state.clicks = state.clicks.filter((c) => now - c.createdAt < 480);
      for (const c of state.clicks) {
        const t = (now - c.createdAt) / 480;
        const radius = 14 + t * 34;
        const alpha = 1 - t;
        const relNx = region ? (c.nx - region.nx) / Math.max(0.01, region.nw) : c.nx;
        const relNy = region ? (c.ny - region.ny) / Math.max(0.01, region.nh) : c.ny;
        if (relNx < 0 || relNx > 1 || relNy < 0 || relNy > 1) continue;
        const cx = relNx * outW;
        const cy = relNy * outH;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(104, 181, 250, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(4, radius * 0.45), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(239, 241, 245, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Draw keystroke overlay pill
      if (state.lastKeyOverlay && now - state.lastKeyOverlay.createdAt < 1400) {
        const fadeT = Math.max(0, 1 - Math.max(0, now - state.lastKeyOverlay.createdAt - 950) / 450);
        const label = state.lastKeyOverlay.combo;
        ctx.save();
        ctx.globalAlpha = fadeT;
        ctx.font = 'bold 20px "Host Grotesk", "Segoe UI", sans-serif';
        const textW = ctx.measureText(label).width;
        const pillW = textW + 34;
        const pillH = 40;
        const px = (outW - pillW) / 2;
        const py = outH - 72;
        ctx.fillStyle = '#171A20';
        ctx.strokeStyle = '#4B505B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#EFF1F5';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, outW / 2, py + pillH / 2 + 1);
        ctx.restore();
      }

      // Composite circular webcam bubble (Console instrument blue #68B5FA ring)
      const camVideo = state.recCamVideo;
      if (state.cameraVisible && camVideo && camVideo.readyState >= 2) {
        const sizeRatio = state.cameraSize === 'S' ? 0.12 : state.cameraSize === 'L' ? 0.23 : 0.17;
        const diam = Math.round(outH * sizeRatio);
        const radius = diam / 2;
        const posNx = Number(state.cameraPosition?.nx ?? 0.03);
        const posNy = Number(state.cameraPosition?.ny ?? 0.72);
        const bx = Math.max(12, Math.min(outW - diam - 12, Math.round(posNx * outW)));
        const by = Math.max(12, Math.min(outH - diam - 12, Math.round(posNy * outH)));
        const cx = bx + radius;
        const cy = by + radius;

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();

        const cw = camVideo.videoWidth || 640;
        const ch = camVideo.videoHeight || 480;
        const cropSide = Math.min(cw, ch);
        const sx = (cw - cropSide) / 2;
        const sy = (ch - cropSide) / 2;

        if (state.cameraMirror) {
          ctx.translate(cx * 2, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(camVideo, sx, sy, cropSide, cropSide, bx, by, diam, diam);
        ctx.restore();

        // Crisp Console instrument blue ring
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = '#68B5FA';
        ctx.lineWidth = Math.max(3, Math.round(outH * 0.0045));
        ctx.stroke();
        ctx.restore();
      }
    };

    drawFrame();

    // Unthrottled Web Worker timer at target fps
    const workerBlob = new Blob([buildWorkerSrc(targetFps)], { type: 'application/javascript' });
    const workerUrl = URL.createObjectURL(workerBlob);
    const worker = new Worker(workerUrl);
    URL.revokeObjectURL(workerUrl);
    worker.onmessage = () => drawFrame();
    worker.postMessage('start');
    state.worker = worker;

    // Combine canvas video + mixed audio into single continuous MediaRecorder
    const canvasStream = canvas.captureStream(targetFps);
    const mixedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const mimeCandidates = [
      'video/webm;codecs=h264,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const videoBits = settings.lowBitrateMode
      ? 1_500_000
      : settings.quality === '720p'
      ? 3_000_000
      : 5_000_000;

    const mr = new MediaRecorder(mixedStream, {
      ...(chosenMime ? { mimeType: chosenMime } : {}),
      videoBitsPerSecond: videoBits,
      audioBitsPerSecond: 128_000,
    });

    mr.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0 || !activeSessionId) return;
      state.chunkQueue = state.chunkQueue.then(async () => {
        try {
          const ab = await ev.data.arrayBuffer();
          await window.quickcast.appendRecordingChunk(activeSessionId, ab, {
            durationSec: getActiveElapsedSec(),
            chapters: state.chapters,
            width: outW,
            height: outH,
          });
        } catch (err) {
          console.error('Failed to flush recording chunk:', err);
        }
      });
    };

    mr.start(1000);
    state.mediaRecorder = mr;

    // If the screen/window track ends externally, stop gracefully
    const vTrack = screenStream.getVideoTracks()[0];
    if (vTrack) {
      vTrack.onended = () => {
        if (state.isRecording) {
          stopRecording('Capture source ended — saving recording.');
        }
      };
    }

    state.timerInterval = setInterval(pushLiveState, 400);
    pushLiveState();
  }

  function togglePause() {
    if (!state.isRecording || !state.mediaRecorder) return;
    if (!state.isPaused) {
      state.activeElapsedMs += Date.now() - state.lastResumeAt;
      state.isPaused = true;
      if (state.mediaRecorder.state === 'recording') {
        state.mediaRecorder.pause();
      }
    } else {
      state.isPaused = false;
      state.lastResumeAt = Date.now();
      if (state.mediaRecorder.state === 'paused') {
        state.mediaRecorder.resume();
      }
    }
    pushLiveState();
  }

  function toggleMute() {
    state.micMuted = !state.micMuted;
    if (state.micGainNode) {
      state.micGainNode.gain.value = state.micMuted ? 0 : 1;
    }
    pushLiveState();
    return state.micMuted;
  }

  async function toggleCameraVisibility(settings) {
    if (!state.cameraAvailable && !state.cameraVisible) {
      const s = await ensureCameraStream(settings?.selectedCameraId);
      if (!s) {
        if (state.onToast) state.onToast('No camera detected on this computer.');
        return false;
      }
    }
    state.cameraVisible = !state.cameraVisible;
    await openOrUpdateBubbleWindow({
      ...settings,
      cameraEnabled: state.cameraVisible,
    });
    if (state.cameraVisible && state.recCamStream) {
      await ensureCamVideoElement();
    }
    pushLiveState();
    return state.cameraVisible;
  }

  function addChapterMarker(customTitle) {
    if (!state.isRecording) return null;
    const t = Number(getActiveElapsedSec().toFixed(2));
    const idx = state.chapters.length + 1;
    const ch = {
      id: `ch-${Date.now()}-${idx}`,
      time: t,
      title: customTitle || `Chapter ${idx}`,
    };
    state.chapters.push(ch);
    if (state.onToast) {
      state.onToast(`Added ${ch.title} at ${t.toFixed(1)}s`);
    }
    return ch;
  }

  function handleInputEvent(evt) {
    if (!state.isRecording || state.isPaused || !evt) return;
    if (evt.type === 'click') {
      state.clicks.push({
        nx: Math.max(0, Math.min(1, Number(evt.nx) || 0.5)),
        ny: Math.max(0, Math.min(1, Number(evt.ny) || 0.5)),
        createdAt: Date.now(),
      });
    } else if (evt.type === 'key' && evt.combo) {
      state.lastKeyOverlay = {
        combo: evt.combo,
        createdAt: Date.now(),
      };
    }
  }

  function handleBubbleMoved(pos) {
    if (pos) {
      state.cameraPosition = pos;
    }
  }

  function handleAnnotationStrokes(strokes) {
    state.annotationStrokes = Array.isArray(strokes) ? strokes : [];
  }

  function setAnnotateActive(active) {
    state.annotateActive = Boolean(active);
    pushLiveState();
  }

  async function stopRecording(reasonNotice = null) {
    if (!state.isRecording) return null;

    if (!state.isPaused) {
      state.activeElapsedMs += Date.now() - state.lastResumeAt;
    }
    const finalDuration = state.activeElapsedMs / 1000;
    const sid = state.sessionId;
    const chapters = [...state.chapters];

    state.isRecording = false;
    state.isPaused = false;
    state.sessionId = null;

    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    if (state.worker) {
      state.worker.postMessage('stop');
      state.worker.terminate();
      state.worker = null;
    }

    const mr = state.mediaRecorder;
    state.mediaRecorder = null;

    if (mr && mr.state !== 'inactive') {
      await new Promise((resolve) => {
        mr.addEventListener('stop', resolve, { once: true });
        try {
          if (mr.state === 'paused') mr.resume();
          mr.stop();
        } catch {
          resolve();
        }
      });
    }

    // Wait for all pending 1s chunk writes to flush before finalizing
    await state.chunkQueue;

    if (state.recScreenStream) {
      state.recScreenStream.getTracks().forEach((t) => t.stop());
      state.recScreenStream = null;
    }
    if (state.recMicStream) {
      state.recMicStream.getTracks().forEach((t) => t.stop());
      state.recMicStream = null;
    }
    if (state.recCamVideo) {
      state.recCamVideo.pause();
      state.recCamVideo.srcObject = null;
      state.recCamVideo = null;
    }
    if (state.recCamStream) {
      state.recCamStream.getTracks().forEach((t) => t.stop());
      state.recCamStream = null;
    }
    if (state.recAudioCtx) {
      state.recAudioCtx.close().catch(() => {});
      state.recAudioCtx = null;
      state.micGainNode = null;
    }
    closeBubbleWindow();
    pushLiveState();

    if (reasonNotice && state.onToast) {
      state.onToast(reasonNotice);
    }

    const savedRecord = await window.quickcast.finalizeRecordingSession(sid, {
      durationSec: finalDuration,
      chapters,
    });

    if (state.onFinalizeDone) {
      state.onFinalizeDone(savedRecord);
    }
    return savedRecord;
  }

  /**
   * Built-in 3-second mic + camera self-test ("Test my setup")
   */
  async function runSelfTest({ micId, cameraId, videoEl, statusEl }) {
    let stream = null;
    try {
      const audioConstraint =
        micId && micId !== 'default' ? { deviceId: { ideal: micId } } : true;
      const videoConstraint =
        cameraId && cameraId !== 'default'
          ? { deviceId: { ideal: cameraId }, width: { ideal: 640 }, height: { ideal: 360 } }
          : { width: { ideal: 640 }, height: { ideal: 360 } };

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: videoConstraint });
      } catch {
        // Retry audio-only if no camera is attached
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
      }

      videoEl.srcObject = stream;
      videoEl.muted = true;
      await videoEl.play().catch(() => {});
      statusEl.textContent = 'Recording 3-second test… speak into your mic now.';

      const chunks = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      await new Promise((resolve) => {
        mr.onstop = resolve;
        mr.start();
        setTimeout(() => {
          if (mr.state !== 'inactive') mr.stop();
        }, 3100);
      });

      stream.getTracks().forEach((t) => t.stop());
      stream = null;

      const blob = new Blob(chunks, { type: chunks[0]?.type || 'video/webm' });
      const url = URL.createObjectURL(blob);
      videoEl.srcObject = null;
      videoEl.src = url;
      videoEl.muted = false;
      videoEl.controls = true;
      await videoEl.play().catch(() => {});
      statusEl.textContent = 'Playing back your 3-second test clip — verify audio and video below.';
      return () => {
        videoEl.pause();
        videoEl.src = '';
        URL.revokeObjectURL(url);
      };
    } catch (err) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      statusEl.textContent = `Could not access mic or camera: ${err.message || err}`;
      return () => {};
    }
  }

  return {
    state,
    getCornerNormalized,
    enumerateDevices,
    startMicMeter,
    stopMicMeter,
    openOrUpdateBubbleWindow,
    closeBubbleWindow,
    syncPreviewBubble,
    startRecording,
    stopRecording,
    togglePause,
    toggleMute,
    toggleCameraVisibility,
    addChapterMarker,
    handleInputEvent,
    handleBubbleMoved,
    handleAnnotationStrokes,
    setAnnotateActive,
    runSelfTest,
  };
})();
