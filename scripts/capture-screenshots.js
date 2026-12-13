const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');

/**
 * Dev-only visual screenshot harness invoked when QUICKCAST_SCREENSHOT_DIR is set.
 * Excluded from packaged app.asar builds via electron-builder.config.js.
 * Uses 100% synthetic canvas mockups so real user screens, company data,
 * hardware IDs, and home-directory paths never appear in public documentation.
 */
function runScreenshotCapture({
  app,
  mainWindow,
  createOrShowControlBar,
  hideControlBar,
  getControlBarWindow,
  setRecordingState,
  ffmpegService,
  markQuitting
}) {
  const { execFileSync } = require('child_process');
  const platform = process.env.QUICKCAST_SCREENSHOT_PLATFORM === 'win32' || process.env.QUICKCAST_SCREENSHOT_PLATFORM === 'darwin'
    ? process.env.QUICKCAST_SCREENSHOT_PLATFORM
    : process.platform;
  const isWin = platform === 'win32';
  const outDir = path.resolve(process.env.QUICKCAST_SCREENSHOT_DIR);
  fs.mkdirSync(outDir, { recursive: true });
  mainWindow.setSize(1280, 960);
  mainWindow.center();

  mainWindow.webContents.once('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, 2000));
    const tmpDemoPng = path.join(os.tmpdir(), `quickcast-doc-frame-${Date.now()}.png`);
    const tmpDemoMp4 = path.join(os.tmpdir(), `quickcast-doc-demo-${Date.now()}.mp4`);
    const homedir = os.homedir();

    try {
      // 1. Replace source previews, device labels, permission banner, and library with 100% synthetic mockups
      await mainWindow.webContents.executeJavaScript(`
        (async () => {
          if (document.fonts && document.fonts.ready) await document.fonts.ready;

          const isWin = ${JSON.stringify(isWin)};
          document.body.dataset.platform = ${JSON.stringify(platform)};

          // Stub enumerateDevices so real hardware names never appear
          if (navigator.mediaDevices) {
            navigator.mediaDevices.addEventListener = () => {};
            navigator.mediaDevices.enumerateDevices = async () => [];
          }

          // Ensure Full Screen mode is active and wait for any async source refresh to settle
          const screenBtn = document.querySelector('#captureModeSeg button[data-mode="screen"]');
          if (screenBtn && !screenBtn.classList.contains('active')) {
            screenBtn.click();
          }
          await new Promise((r) => setTimeout(r, 600));

          // Hide transient banners so main workbench looks clean and ready
          ['welcomeBanner', 'permWarningBanner', 'audioWarningBanner', 'recordingProgressCard', 'librarySearchEmpty'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
          });

          if (isWin) {
            ['btnOpenPermissions', 'setOpenPermissionsBtn', 'menuBarFieldGroup', 'permWarningBanner'].forEach((id) => {
              const el = document.getElementById(id);
              if (el) el.classList.add('hidden');
            });
          }

          const fnPreview = document.getElementById('filenamePreview');
          if (fnPreview) fnPreview.textContent = 'QuickCast 2026-12-05 1042.mp4';

          // Sanitize microphone & camera dropdowns (no real USB IDs)
          const micSel = document.getElementById('micSelect');
          if (micSel) {
            micSel.innerHTML = '<option value="default">Default — Built-in Microphone</option>';
          }
          const camSel = document.getElementById('cameraSelect');
          if (camSel) {
            camSel.innerHTML = '<option value="default">Built-in HD Camera</option>';
          }

          // Apply platform-specific labels, shortcuts, encoder option, and audio hint
          const hotkeyMap = isWin
            ? { '⌘⇧R': 'Ctrl+Shift+R', '⌘⇧P': 'Ctrl+Shift+P', '⌘⇧M': 'Ctrl+Shift+M', '⌘⇧D': 'Ctrl+Shift+D' }
            : { 'Ctrl+Shift+R': '⌘⇧R', 'Ctrl+Shift+P': '⌘⇧P', 'Ctrl+Shift+M': '⌘⇧M', 'Ctrl+Shift+D': '⌘⇧D' };
          document.querySelectorAll('kbd, .hotkey-pill, .hotkey-badge, [data-hotkey]').forEach((el) => {
            let txt = el.textContent || '';
            Object.entries(hotkeyMap).forEach(([from, to]) => {
              if (txt.includes(from)) txt = txt.split(from).join(to);
            });
            el.textContent = txt;
          });

          const encSelect = document.getElementById('setEncoderMode') || document.getElementById('setEncoderSelect');
          if (encSelect) {
            Array.from(encSelect.options).forEach((opt) => {
              if (opt.value === 'auto' || /auto/i.test(opt.textContent)) {
                opt.textContent = isWin ? 'Auto (GPU if available)' : 'Auto (VideoToolbox)';
              }
            });
          }

          const sysAudioHint = document.getElementById('sysAudioHint');
          if (sysAudioHint && isWin) {
            sysAudioHint.textContent = 'Uses native Windows WASAPI loopback audio (no extra drivers needed).';
          }
          const setAudioNote = document.getElementById('setComputerAudioNote');
          if (setAudioNote && isWin) {
            setAudioNote.textContent = 'Uses native Windows WASAPI loopback audio (no extra drivers needed).';
          }

          // Unconditionally replace Capture source cards with 100% synthetic dark desktop previews
          const makeDesktopThumb = (label, accent, isSecondary) => {
            const c = document.createElement('canvas');
            c.width = 480; c.height = 270;
            const g = c.getContext('2d');
            g.fillStyle = '#090B0E'; g.fillRect(0, 0, 480, 270);
            g.fillStyle = '#171A20'; g.fillRect(0, 0, 480, 18);
            g.fillStyle = '#969CA8'; g.fillRect(12, 6, 32, 6);
            g.fillStyle = '#171A20'; g.fillRect(28, 30, 424, 214);
            g.fillStyle = '#1E222A'; g.fillRect(28, 30, 424, 26);
            if (isWin) {
              g.strokeStyle = '#969CA8'; g.lineWidth = 1.5;
              g.beginPath(); g.moveTo(410, 43); g.lineTo(420, 43); g.stroke();
              g.strokeRect(426, 39, 8, 8);
              g.beginPath(); g.moveTo(440, 39); g.lineTo(448, 47); g.moveTo(448, 39); g.lineTo(440, 47); g.stroke();
            } else {
              g.fillStyle = '#EF4444'; g.beginPath(); g.arc(44, 43, 3.5, 0, Math.PI * 2); g.fill();
              g.fillStyle = '#F2B233'; g.beginPath(); g.arc(56, 43, 3.5, 0, Math.PI * 2); g.fill();
              g.fillStyle = '#57C885'; g.beginPath(); g.arc(68, 43, 3.5, 0, Math.PI * 2); g.fill();
            }
            g.fillStyle = '#090B0E'; g.fillRect(28, 56, 108, 188);
            g.fillStyle = accent; g.fillRect(42, 74, 72, 8);
            g.fillStyle = '#2D3139'; g.fillRect(42, 94, 64, 7); g.fillRect(42, 110, 56, 7);
            if (!isSecondary) {
              g.fillStyle = '#68B5FA'; g.fillRect(156, 76, 140, 10);
              g.fillStyle = '#2D3139';
              g.fillRect(156, 100, 260, 8);
              g.fillRect(156, 118, 220, 8);
              g.fillRect(156, 136, 240, 8);
              g.fillStyle = '#1E222A'; g.fillRect(156, 162, 268, 64);
              g.fillStyle = '#F2B233'; g.fillRect(172, 178, 96, 8);
              g.fillStyle = '#969CA8'; g.fillRect(172, 196, 190, 7);
            } else {
              g.fillStyle = '#57C885'; g.fillRect(156, 76, 110, 10);
              g.fillStyle = '#2D3139';
              g.fillRect(156, 102, 250, 54);
              g.fillRect(156, 168, 250, 54);
            }
            g.fillStyle = '#969CA8'; g.font = '500 11px monospace';
            g.fillText(label, 12, 260);
            return c.toDataURL('image/png');
          };

          const grid = document.getElementById('sourcesGrid');
          if (grid) {
            const primaryTitle = isWin ? 'Primary Display (1920×1080)' : 'Built-in Retina Display';
            const thumb1 = makeDesktopThumb(isWin ? '1920x1080' : '2880x1800', '#68B5FA', false);
            const thumb2 = makeDesktopThumb('2560x1440', '#57C885', true);
            grid.innerHTML =
              '<button class="source-card active" type="button">' +
                '<img src="' + thumb1 + '" alt="' + primaryTitle + '">' +
                '<div class="source-label">' + primaryTitle + '</div>' +
              '</button>' +
              '<button class="source-card" type="button">' +
                '<img src="' + thumb2 + '" alt="External Display">' +
                '<div class="source-label">External Display</div>' +
              '</button>';
          }

          // Unconditionally populate Recent recordings with 100% synthetic thumbnails
          const libEmpty = document.getElementById('libraryEmpty');
          const libGrid = document.getElementById('libraryGrid');
          const revealLabel = isWin ? 'Folder' : 'Finder';
          if (libEmpty && libGrid) {
            libEmpty.classList.add('hidden');
            const makeLibThumb = (title, accent, chip) => {
              const cv = document.createElement('canvas');
              cv.width = 480; cv.height = 270;
              const ctx = cv.getContext('2d');
              ctx.fillStyle = '#090B0E'; ctx.fillRect(0, 0, 480, 270);
              ctx.fillStyle = '#171A20'; ctx.fillRect(20, 18, 440, 234);
              ctx.fillStyle = '#1E222A'; ctx.fillRect(20, 18, 440, 30);
              ctx.fillStyle = accent; ctx.fillRect(36, 66, 150, 12);
              ctx.fillStyle = '#2D3139'; ctx.fillRect(36, 92, 310, 10); ctx.fillRect(36, 112, 240, 10);
              ctx.fillStyle = '#090B0E'; ctx.fillRect(36, 140, 408, 92);
              ctx.fillStyle = '#969CA8'; ctx.font = '500 13px monospace';
              ctx.fillText(chip + '  ' + title, 48, 174);
              return cv.toDataURL('image/png');
            };
            const items = [
              { file: 'ISSUE-4821 - QuickCast 2026-12-05 1042.mp4', dur: '00:42', caseId: 'ISSUE-4821', meta: '8.4 MB / 1920x1080', date: 'Dec 5, 10:42 AM', thumb: makeLibThumb('API 504 Retry Check', '#EF4444', 'WINDOW') },
              { file: 'PRJ-104 - Auth Flow Walkthrough.mp4', dur: '02:15', caseId: 'PRJ-104', meta: '21.6 MB / 1920x1080', date: 'Dec 4, 4:18 PM', thumb: makeLibThumb('OAuth PKCE Redirect Check', '#68B5FA', 'SCREEN + CAM') },
              { file: 'QuickCast 2026-12-04 1618 - clip.mp4', dur: '00:14', caseId: '', meta: '2.1 MB / 1280x720', date: 'Dec 4, 2:05 PM', thumb: makeLibThumb('Scroll Threshold Regression', '#F2B233', '720P COMPACT') }
            ];
            libGrid.innerHTML = items.map(it => (
              '<div class="lib-card">' +
                '<button class="lib-thumb-wrap" type="button">' +
                  '<img src="' + it.thumb + '" alt="' + it.file + '">' +
                  '<span class="lib-duration-badge">' + it.dur + '</span>' +
                '</button>' +
                '<div class="lib-body">' +
                  '<div class="lib-title">' + it.file + '</div>' +
                  (it.caseId ? '<div><span class="case-pill">Case ' + it.caseId + '</span></div>' : '') +
                  '<div class="lib-meta"><span>' + it.meta + '</span><span>' + it.date + '</span></div>' +
                  '<div class="lib-actions"><button class="btn-sm btn-primary">Edit</button><button class="btn-sm">Copy file</button><button class="btn-sm">' + revealLabel + '</button></div>' +
                '</div>' +
              '</div>'
            )).join('');
          }

          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          const emptyPath = document.getElementById('emptySaveFolder');
          if (emptyPath) {
            emptyPath.textContent = isWin ? 'C:\\\\Users\\\\demo\\\\Videos\\\\QuickCast' : '~/Movies/QuickCast';
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 350));
      await mainWindow.webContents.executeJavaScript(`
        document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
      `);
      await new Promise((r) => setTimeout(r, 100));
      const mainShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-idle.png'), mainShot.toPNG());

      // 2. Capture Permissions modal (macOS only)
      if (!isWin) {
        await mainWindow.webContents.executeJavaScript(`
          (() => {
            document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
            document.getElementById('permissionsModal').classList.remove('hidden');
          })();
        `);
        await new Promise((r) => setTimeout(r, 250));
        const permShot = await mainWindow.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'permissions-modal.png'), permShot.toPNG());
      }

      // 3. Capture Settings modal (mask personal home directory)
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          const isWin = ${JSON.stringify(isWin)};
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          document.getElementById('btnOpenSettings').click();
          const folderInput = document.getElementById('setSaveFolderInput');
          if (folderInput) {
            folderInput.value = isWin
              ? 'C:\\\\Users\\\\demo\\\\Videos\\\\QuickCast'
              : (folderInput.value || '~/Movies/QuickCast').replace(${JSON.stringify(homedir)}, '~');
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 250));
      const settingsShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'settings-modal.png'), settingsShot.toPNG());

      // 4. Switch UI into live Recording state (readout only, no capture hardware touched)
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          const isWin = ${JSON.stringify(isWin)};
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          document.getElementById('caseIdInput').value = 'ISSUE-4821';
          const fnPreview = document.getElementById('filenamePreview');
          if (fnPreview) fnPreview.textContent = 'ISSUE-4821 - QuickCast 2026-12-05 1042.mp4';
          document.getElementById('tallyAperture').setAttribute('data-state', 'recording');
          document.getElementById('liveStateLabel').textContent = 'Recording';
          document.getElementById('liveTimerText').textContent = '00:42';
          const btn = document.getElementById('bigRecordBtn');
          btn.classList.add('is-recording');
          document.getElementById('bigRecordLabel').textContent = 'Stop recording';
          document.getElementById('bigRecordIcon').innerHTML = '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>';
          document.getElementById('liveControlsRow').classList.remove('hidden');
          const pauseBtn = document.getElementById('homePauseBtn');
          const markerBtn = document.getElementById('homeMarkerBtn');
          if (pauseBtn) pauseBtn.textContent = isWin ? 'Pause (Ctrl+Shift+P)' : 'Pause (⌘⇧P)';
          if (markerBtn) markerBtn.textContent = isWin ? '+ Marker (Ctrl+Shift+M)' : '+ Marker (⌘⇧M)';
        })();
      `);
      await new Promise((r) => setTimeout(r, 300));
      const recShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-recording.png'), recShot.toPNG());

      // 5. Capture compact floating control bar in active recording state
      setRecordingState({
        status: 'recording',
        elapsedSec: 42,
        micMuted: false,
        cameraEnabled: true,
        cameraVisible: true,
        annotatorDrawing: false,
        annotatorTool: 'pen',
        annotatorLaserFade: false
      });
      createOrShowControlBar();
      const barWin = getControlBarWindow();
      if (barWin && !barWin.isDestroyed()) {
        await new Promise((r) => setTimeout(r, 400));
        const barShot = await barWin.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'floating-controlbar.png'), barShot.toPNG());
      }
      hideControlBar();

      // 6. Generate 100% synthetic 1280x720 API Inspector frame for Editor screenshot (zero real screen data)
      const demoFrameDataUrl = await mainWindow.webContents.executeJavaScript(`
        (() => {
          const isWin = ${JSON.stringify(isWin)};
          const c = document.createElement('canvas');
          c.width = 1280; c.height = 720;
          const g = c.getContext('2d');
          g.fillStyle = '#090B0E'; g.fillRect(0, 0, 1280, 720);
          g.fillStyle = '#171A20'; g.fillRect(48, 36, 1184, 648);
          g.strokeStyle = '#2D3139'; g.lineWidth = 2; g.strokeRect(48, 36, 1184, 648);
          g.fillStyle = '#1E222A'; g.fillRect(48, 36, 1184, 44);
          if (isWin) {
            g.strokeStyle = '#969CA8'; g.lineWidth = 2;
            g.beginPath(); g.moveTo(1140, 58); g.lineTo(1154, 58); g.stroke();
            g.strokeRect(1168, 51, 13, 13);
            g.beginPath(); g.moveTo(1196, 51); g.lineTo(1209, 64); g.moveTo(1209, 51); g.lineTo(1196, 64); g.stroke();
          } else {
            g.fillStyle = '#EF4444'; g.beginPath(); g.arc(76, 58, 6, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#F2B233'; g.beginPath(); g.arc(98, 58, 6, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#57C885'; g.beginPath(); g.arc(120, 58, 6, 0, Math.PI * 2); g.fill();
          }
          g.fillStyle = '#EFF1F5'; g.font = '600 15px -apple-system, sans-serif';
          g.fillText('API Inspector — Checkout Service (ISSUE-4821)', isWin ? 72 : 152, 63);
          g.fillStyle = '#090B0E'; g.fillRect(88, 96, 356, 72);
          g.fillStyle = '#969CA8'; g.font = '500 13px monospace';
          g.fillText('Authorization: Bearer demo_secret_9821', 102, 124);
          g.fillText('Tenant: staging-sandbox-04', 102, 148);
          g.fillStyle = '#090B0E'; g.fillRect(88, 192, 530, 456);
          g.fillStyle = '#090B0E'; g.fillRect(646, 192, 546, 456);
          g.fillStyle = '#68B5FA'; g.font = '600 15px monospace';
          g.fillText('POST /v2/checkout/retry', 114, 230);
          g.fillStyle = '#EF4444';
          g.fillText('504 Gateway Timeout (1,842 ms)', 672, 230);
          g.fillStyle = '#969CA8'; g.font = '400 14px monospace';
          ['{', '  "orderId": "ord_94812",', '  "retryAttempt": 3,', '  "idempotencyKey": "idk_7721a"', '}'].forEach((ln, idx) => {
            g.fillText(ln, 114, 274 + idx * 28);
          });
          ['{', '  "error": "UPSTREAM_TIMEOUT",', '  "status": 504,', '  "traceId": "tr_4821_checkout"', '}'].forEach((ln, idx) => {
            g.fillText(ln, 672, 274 + idx * 28);
          });
          return c.toDataURL('image/png');
        })();
      `);
      fs.writeFileSync(tmpDemoPng, Buffer.from(demoFrameDataUrl.split(',')[1], 'base64'));

      const ffmpegBin = ffmpegService.resolveFfmpegPath();
      execFileSync(
        ffmpegBin,
        [
          '-y', '-hide_banner',
          '-loop', '1', '-i', tmpDemoPng,
          '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
          '-t', '24',
          '-r', '30',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-shortest',
          tmpDemoMp4
        ],
        { stdio: 'ignore' }
      );
      const demoUrl = pathToFileURL(tmpDemoMp4).href;
      await mainWindow.webContents.executeJavaScript(`
        (async () => {
          const isWin = ${JSON.stringify(isWin)};
          document.getElementById('homeView').classList.add('hidden');
          document.getElementById('editorView').classList.remove('hidden');
          document.getElementById('navHomeBtn').classList.remove('active');
          const navEd = document.getElementById('navEditorBtn');
          navEd.classList.remove('hidden');
          navEd.classList.add('active');

          const revealBtn = document.getElementById('edRevealBtn');
          if (revealBtn) revealBtn.textContent = isWin ? 'Open folder' : 'Reveal in Finder';

          document.getElementById('editorTitle').textContent = 'ISSUE-4821 - QuickCast 2026-12-05 1042.mp4';
          document.getElementById('editorSubtitle').textContent = '1280×720 / 4.2 MB / Case ISSUE-4821';

          const vid = document.getElementById('editorVideo');
          await new Promise((resolve) => {
            vid.onloadeddata = resolve;
            vid.src = ${JSON.stringify(demoUrl)};
          });
          vid.currentTime = 4.0;
          await new Promise((resolve) => {
            vid.onseeked = resolve;
          });

          document.getElementById('trimStartInput').value = '2.0';
          document.getElementById('trimEndInput').value = '22.0';
          document.getElementById('cutStartInput').value = '9.0';
          document.getElementById('cutEndInput').value = '13.0';
          document.getElementById('edTimeDisplay').textContent = '00:04.0 / 00:24.0';
          document.getElementById('edKeptDisplay').textContent = 'Kept: 16.0s';

          document.getElementById('trimStartHandle').style.left = '8.33%';
          document.getElementById('trimEndHandle').style.left = '91.67%';
          const keptBar = document.getElementById('timelineKeptBar');
          keptBar.style.left = '8.33%';
          keptBar.style.width = '83.34%';
          document.getElementById('timelinePlayhead').style.left = '16.67%';
          document.getElementById('timelineCutsLayer').innerHTML =
            '<div class="timeline-cut-band" style="left:37.5%;width:16.67%;"></div>';
          document.getElementById('timelineMarkersLayer').innerHTML =
            '<div class="timeline-marker-pin" style="left:12%;"></div><div class="timeline-marker-pin" style="left:62%;"></div>';

          document.getElementById('cutsList').innerHTML =
            '<div class="list-item-row"><span class="mono-readout">Cut 1: 9.0s to 13.0s</span><button class="btn-sm btn-icon btn-quiet" aria-label="Remove Cut 1"><svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>';
          document.getElementById('blursList').innerHTML =
            '<div class="list-item-row" style="flex-direction:column;align-items:stretch;"><div class="row-inline" style="justify-content:space-between;"><strong>Blur #1</strong><button class="btn-sm btn-danger-outline">Delete</button></div><div class="row-inline"><label class="helper-text">From <input type="number" step="0.1" value="2.0" style="width:62px;padding:3px 6px;"></label><label class="helper-text">To <input type="number" step="0.1" value="7.5" style="width:62px;padding:3px 6px;"></label></div></div>';
          document.getElementById('markersList').innerHTML =
            '<div class="list-item-row"><button class="btn-sm mono-readout">3.0s</button><input type="text" value="Trigger 504 error" style="flex:1;padding:4px 6px;"><button class="btn-sm btn-icon btn-quiet" aria-label="Delete marker"><svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>';

          const cvs = document.getElementById('blurOverlayCanvas');
          cvs.width = cvs.clientWidth;
          cvs.height = cvs.clientHeight;
          const ctx = cvs.getContext('2d');
          const bx = cvs.width * 0.06;
          const by = cvs.height * 0.12;
          const bw = cvs.width * 0.30;
          const bh = cvs.height * 0.13;
          ctx.fillStyle = 'rgba(21, 37, 56, 0.85)';
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = '#68B5FA';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.setLineDash([]);
          ctx.fillStyle = '#EFF1F5';
          ctx.strokeStyle = '#68B5FA';
          ctx.lineWidth = 1.5;
          [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]].forEach(([hx, hy]) => {
            ctx.fillRect(hx - 4, hy - 4, 8, 8);
            ctx.strokeRect(hx - 4, hy - 4, 8, 8);
          });

          const wf = document.getElementById('timelineWaveformCanvas');
          if (wf && wf.clientWidth > 0 && wf.clientHeight > 0) {
            wf.width = wf.clientWidth;
            wf.height = wf.clientHeight;
            const wctx = wf.getContext('2d');
            wctx.fillStyle = 'rgba(104, 181, 250, 0.38)';
            const bars = 96;
            const step = wf.width / bars;
            const mid = wf.height / 2;
            for (let i = 0; i < bars; i++) {
              const amp = 0.2 + 0.65 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.13));
              const h = Math.max(3, amp * (wf.height - 6));
              wctx.fillRect(i * step + 1, mid - h / 2, Math.max(1.5, step - 2), h);
            }
          }
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
        })();
      `);
      await new Promise((r) => setTimeout(r, 350));
      const editorShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'editor-view.png'), editorShot.toPNG());

      // 8. Capture Guide Mode (Smart Capture) UI screenshots (100% synthetic data)
      createOrShowControlBar();
      const guideBarWin = getControlBarWindow();
      if (guideBarWin && !guideBarWin.isDestroyed()) {
        const b = guideBarWin.getBounds();
        guideBarWin.setBounds({ x: b.x, y: b.y, width: 360, height: 54 });
        guideBarWin.webContents.send('controlbar:state', {
          mode: 'guide',
          status: 'recording',
          elapsedSec: 28,
          clickCount: 14
        });
        await guideBarWin.webContents.executeJavaScript('document.activeElement && document.activeElement.blur();');
        await new Promise((r) => setTimeout(r, 400));
        const pillShot = await guideBarWin.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'guide-pill.png'), pillShot.toPNG());
      }
      hideControlBar();

      await mainWindow.webContents.executeJavaScript(`
        (() => {
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          const navGuides = document.getElementById('navGuidesBtn');
          if (navGuides) navGuides.click();
        })();
      `);
      await new Promise((r) => setTimeout(r, 350));
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          const libPane = document.getElementById('guidesLibraryPane');
          const edPane = document.getElementById('guideEditorPane');
          if (libPane) libPane.classList.remove('hidden');
          if (edPane) edPane.classList.add('hidden');
          const empty = document.getElementById('guidesEmpty');
          if (empty) empty.classList.add('hidden');
          const list = document.getElementById('guidesList');
          if (list) {
            list.innerHTML = [
              { title: 'Configure SSO SAML Provider in Okta', meta: '10 steps (35 raw clicks) · Google Chrome · 2026-12-12' },
              { title: 'Reset MFA Token for Staging Admin', meta: '6 steps (14 raw clicks) · System Settings · 2026-12-12' }
            ].map((g) => (
              '<div class="guide-library-row">' +
                '<div>' +
                  '<div class="guide-library-title">' + g.title + '</div>' +
                  '<div class="helper-text mono-readout">' + g.meta + '</div>' +
                '</div>' +
                '<div class="row-inline">' +
                  '<button class="btn-sm btn-primary" type="button">Open</button>' +
                  '<button class="btn-sm" type="button">Rename</button>' +
                  '<button class="btn-sm" type="button">Duplicate</button>' +
                  '<button class="btn-sm btn-danger-outline" type="button">Delete</button>' +
                '</div>' +
              '</div>'
            )).join('');
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 300));
      fs.writeFileSync(path.join(outDir, 'guide-library.png'), (await mainWindow.webContents.capturePage()).toPNG());

      await mainWindow.webContents.executeJavaScript(`
        (() => {
          const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
          const libPane = document.getElementById('guidesLibraryPane');
          const edPane = document.getElementById('guideEditorPane');
          if (libPane) libPane.classList.add('hidden');
          if (edPane) edPane.classList.remove('hidden');
          ['guideAddManualBtn', 'guideToggleBlurBtn', 'guideClearBlurBtn'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.remove('hidden');
          });

          document.getElementById('guideTitleInput').value = 'Configure SSO SAML Provider in Okta';
          document.getElementById('guideCaseIdInput').value = 'INC-4821';
          document.getElementById('guideSummaryInput').value = 'Distilled 35 raw clicks in Google Chrome into 10 verified setup steps.';
          const badge = document.getElementById('guideSmartStatusBadge');
          if (badge) badge.textContent = 'API · gemini';

          document.querySelectorAll('#guideListModeSeg button').forEach((b) => {
            if (b.dataset.listMode === 'smart') { b.classList.add('active'); b.textContent = 'Smart Steps (10)'; }
            else { b.classList.remove('active'); b.textContent = 'All Clicks (35)'; }
          });

          const makeStepThumb = (heading, highlightLabel, ringX, ringY, isRedacted) => {
            const c = document.createElement('canvas');
            c.width = 960; c.height = 640;
            const g = c.getContext('2d');
            g.fillStyle = '#0F1115'; g.fillRect(0, 0, 960, 640);
            g.fillStyle = '#171A20'; g.fillRect(40, 36, 880, 568);
            g.strokeStyle = '#2D3139'; g.lineWidth = 2; g.strokeRect(40, 36, 880, 568);
            g.fillStyle = '#1E222A'; g.fillRect(40, 36, 880, 46);
            g.fillStyle = '#EFF1F5'; g.font = '600 16px -apple-system, sans-serif';
            g.fillText(heading, 68, 65);
            g.fillStyle = '#969CA8'; g.font = '400 14px -apple-system, sans-serif';
            g.fillText('Identity Provider Metadata URL', 80, 140);
            g.fillStyle = '#090B0E'; g.fillRect(80, 156, 600, 42);
            g.strokeStyle = '#2D3139'; g.strokeRect(80, 156, 600, 42);
            g.fillStyle = '#EFF1F5'; g.font = '400 14px monospace';
            g.fillText(isRedacted ? '••••••••••••••••••••••••' : 'https://idp.example.com/app/saml/metadata', 96, 182);
            if (isRedacted) {
              g.fillStyle = '#1E222A'; g.fillRect(88, 162, 260, 30);
            }
            g.fillStyle = '#F2B233'; g.fillRect(80, 240, 210, 44);
            g.fillStyle = '#0F1115'; g.font = '600 14px -apple-system, sans-serif';
            g.fillText(highlightLabel, 118, 267);
            g.strokeStyle = '#F2B233'; g.lineWidth = 4;
            g.beginPath(); g.arc(ringX, ringY, 24, 0, Math.PI * 2); g.stroke();
            g.strokeStyle = '#FFFFFF'; g.lineWidth = 2;
            g.beginPath(); g.arc(ringX, ringY, 28, 0, Math.PI * 2); g.stroke();
            return c.toDataURL('image/png');
          };

          const thumb1 = makeStepThumb('Admin Console — Security Menu', 'Open Single Sign-On', 185, 262, false);
          const thumb2 = makeStepThumb('Admin Console — Single Sign-On Settings', 'Verify & Save SAML', 185, 262, false);
          const thumb3 = makeStepThumb('Admin Console — Client Secret', 'Save Secret', 185, 178, true);
          window.__guideDemoThumbUrl = thumb2;

          const stepImg = document.getElementById('guideStepImage');
          const noImg = document.getElementById('guideNoImageState');
          if (stepImg) { stepImg.src = thumb2; stepImg.classList.remove('hidden'); }
          if (noImg) noImg.classList.add('hidden');
          const metaEl = document.getElementById('guideStepMeta');
          if (metaEl) metaEl.textContent = 'Google Chrome · Admin Console — SSO Settings · Element: Verify & Save SAML';

          const stepsList = document.getElementById('guideStepsList');
          const smartSample = [
            { n: 1, app: 'Google Chrome', title: 'Open SSO Settings in Admin Console', desc: 'Navigate to Security > Single Sign-On.', thumb: thumb1 },
            { n: 2, app: 'Google Chrome', title: 'Click "Verify & Save SAML"', desc: 'Confirm metadata URL and save the identity provider.', thumb: thumb2 },
            { n: 3, app: 'Google Chrome · Redacted', title: 'Enter Client Secret in protected field', desc: 'Paste the generated secret from your vault.', thumb: thumb3 }
          ];
          if (stepsList) {
            stepsList.innerHTML = smartSample.map((s, idx) => (
              '<div class="guide-step-card' + (idx === 1 ? ' selected' : '') + '">' +
                '<div class="guide-step-thumb-wrap"><img class="guide-step-thumb" src="' + s.thumb + '" alt=""></div>' +
                '<div class="guide-step-body">' +
                  '<div class="row-inline" style="justify-content:space-between;">' +
                    '<div class="row-inline"><span class="guide-step-num">' + s.n + '</span><span class="helper-text mono-readout">' + esc(s.app) + '</span></div>' +
                    '<div class="row-inline"><button class="btn-sm">Up</button><button class="btn-sm">Down</button><button class="btn-sm btn-danger-outline">Remove</button></div>' +
                  '</div>' +
                  '<input class="step-title-input" type="text" value="' + esc(s.title) + '">' +
                  '<textarea class="step-desc-input" rows="2">' + esc(s.desc) + '</textarea>' +
                '</div>' +
              '</div>'
            )).join('');
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 300));
      fs.writeFileSync(path.join(outDir, 'guide-editor.png'), (await mainWindow.webContents.capturePage()).toPNG());

      await mainWindow.webContents.executeJavaScript(`
        (() => {
          const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
          ['guideAddManualBtn', 'guideToggleBlurBtn', 'guideClearBlurBtn'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
          });
          document.querySelectorAll('#guideListModeSeg button').forEach((b) => {
            if (b.dataset.listMode === 'raw') { b.classList.add('active'); b.textContent = 'All Clicks (35)'; }
            else { b.classList.remove('active'); b.textContent = 'Smart Steps (10)'; }
          });
          const dataUrl = window.__guideDemoThumbUrl || '';
          const stepsList = document.getElementById('guideStepsList');
          if (stepsList) {
            const rawSample = [
              { n: 1, app: 'Google Chrome · 0.4s · Security', title: 'Click "Security" in Admin Console', note: 'Raw click #1 · 1280×960 · Read-only history' },
              { n: 2, app: 'Google Chrome · 1.2s · Single Sign-On', title: 'Click "Single Sign-On" in Admin Console', note: 'Raw click #2 · 1280×960 · Read-only history' },
              { n: 3, app: 'Google Chrome · 1.5s', title: 'Click in Google Chrome', note: 'Raw click #3 · Dropped by Smart Steps (duplicate frame)' },
              { n: 4, app: 'Google Chrome · 4.1s · Verify & Save SAML', title: 'Click "Verify & Save SAML" in Google Chrome', note: 'Raw click #4 · 1280×960 · Read-only history' }
            ];
            stepsList.innerHTML = rawSample.map((s, idx) => (
              '<div class="guide-step-card' + (idx === 0 ? ' selected' : '') + '">' +
                '<div class="guide-step-thumb-wrap"><img class="guide-step-thumb" src="' + dataUrl + '" alt=""></div>' +
                '<div class="guide-step-body">' +
                  '<div class="row-inline"><span class="guide-step-num">' + s.n + '</span><span class="helper-text mono-readout">' + esc(s.app) + '</span></div>' +
                  '<div class="guide-raw-title">' + esc(s.title) + '</div>' +
                  '<div class="helper-text mono-readout">' + esc(s.note) + '</div>' +
                '</div>' +
              '</div>'
            )).join('');
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 250));
      fs.writeFileSync(path.join(outDir, 'guide-all-clicks.png'), (await mainWindow.webContents.capturePage()).toPNG());

      // 9. Capture Guide AI Settings section inside Settings modal
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          document.getElementById('btnOpenSettings').click();
          const modalCard = document.querySelector('#settingsModal .modal-card');
          if (modalCard) modalCard.scrollTop = modalCard.scrollHeight;
        })();
      `);
      await new Promise((r) => setTimeout(r, 250));
      fs.writeFileSync(path.join(outDir, 'guide-settings.png'), (await mainWindow.webContents.capturePage()).toPNG());

      console.log(JSON.stringify({ screenshotsCaptured: true, platform, outDir }));
    } catch (err) {
      console.error('SCREENSHOT_FAIL:', err);
      process.exit(1);
    } finally {
      if (fs.existsSync(tmpDemoPng)) {
        try { fs.unlinkSync(tmpDemoPng); } catch {}
      }
      if (fs.existsSync(tmpDemoMp4)) {
        try { fs.unlinkSync(tmpDemoMp4); } catch {}
      }
      markQuitting();
      app.quit();
    }
  });
}

module.exports = { runScreenshotCapture };
