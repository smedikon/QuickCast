'use strict';

/**
 * Standalone screenshot and live CDP inspection harness.
 * Keeps dev-only DOM demo sanitization & capturePage logic out of production src/main/main.js.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { app } = require('electron');

const mainApp = require('../src/main/main.js');

const outDir = process.env.QUICKCAST_SCREENSHOT_DIR
  ? path.resolve(process.env.QUICKCAST_SCREENSHOT_DIR)
  : path.resolve(__dirname, '../docs/screenshots');

app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 250));
  const mainWin = mainApp.getMainWindow();
  if (!mainWin || mainWin.isDestroyed()) {
    console.error('Main window unavailable for screenshot capture.');
    mainApp.setQuitting(true);
    app.quit();
    return;
  }

  const runCapture = async () => {
    try {
      fs.mkdirSync(outDir, { recursive: true });
      await new Promise((r) => setTimeout(r, 1400));

      // Sanitize machine-specific paths and device names for clean public screenshots
      await mainWin.webContents.executeJavaScript(`
        (() => {
          const sanitize = () => {
            const welcomeFolder = document.getElementById('welcomeFolderPath');
            if (welcomeFolder) welcomeFolder.textContent = 'C:\\\\Users\\\\Alex\\\\Videos\\\\QuickCast';
            const settingsFolder = document.getElementById('settingsSaveFolder');
            if (settingsFolder) settingsFolder.value = 'C:\\\\Users\\\\Alex\\\\Videos\\\\QuickCast';

            const micSelect = document.getElementById('micSelect');
            if (micSelect) {
              micSelect.innerHTML = '';
              const opt = document.createElement('option');
              opt.value = 'default';
              opt.textContent = 'USB Studio Microphone';
              micSelect.appendChild(opt);
              micSelect.value = 'default';
            }

            const cameraSelect = document.getElementById('cameraSelect');
            if (cameraSelect) {
              cameraSelect.innerHTML = '';
              const opt = document.createElement('option');
              opt.value = 'default';
              opt.textContent = '1080p HD Webcam';
              cameraSelect.appendChild(opt);
              cameraSelect.value = 'default';
            }
          };
          if (navigator.mediaDevices) {
            navigator.mediaDevices.addEventListener = () => {};
            navigator.mediaDevices.enumerateDevices = async () => [];
          }
          sanitize();
          setTimeout(sanitize, 100);
        })();
      `);

      await new Promise((r) => setTimeout(r, 250));
      const idleImg = await mainWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-idle.png'), idleImg.toPNG());

      // Switch deck into active recording preview + open floating control bar
      await mainWin.webContents.executeJavaScript(`
        (() => {
          const micSelect = document.getElementById('micSelect');
          if (micSelect) {
            micSelect.innerHTML = '';
            const opt = document.createElement('option');
            opt.value = 'default';
            opt.textContent = 'USB Studio Microphone';
            micSelect.appendChild(opt);
            micSelect.value = 'default';
          }
          const cameraSelect = document.getElementById('cameraSelect');
          if (cameraSelect) {
            cameraSelect.innerHTML = '';
            const opt = document.createElement('option');
            opt.value = 'default';
            opt.textContent = '1080p HD Webcam';
            cameraSelect.appendChild(opt);
            cameraSelect.value = 'default';
          }
          const btn = document.getElementById('btnHeroRecord');
          const dot = document.getElementById('heroRecordDot');
          const lbl = document.getElementById('heroRecordLabel');
          const gate = document.getElementById('tallyGate');
          const badge = document.getElementById('deckStateBadge');
          const tc = document.getElementById('deckTimecode');
          if (btn) btn.classList.add('is-recording');
          if (dot) dot.classList.add('is-recording');
          if (lbl) lbl.textContent = 'Stop recording (00:14)';
          if (gate) gate.classList.add('is-recording');
          if (badge) badge.textContent = 'Recording';
          if (tc) tc.textContent = '00:14';
          const meter = document.getElementById('micMeterFill');
          if (meter) meter.style.setProperty('--fill-scale', '0.62');
        })();
      `);

      const bar = mainApp.createControlBarWindow();
      if (bar) {
        await new Promise((r) => {
          if (bar.webContents.isLoading()) bar.webContents.once('did-finish-load', r);
          else r();
        });
        bar.webContents.send('control:state-update', {
          isRecording: true,
          paused: false,
          elapsedSec: 14,
          micMuted: false,
          micAvailable: true,
          cameraVisible: true,
          cameraAvailable: true,
        });
      }

      await new Promise((r) => setTimeout(r, 450));
      const recImg = await mainWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-recording.png'), recImg.toPNG());
      if (bar && !bar.isDestroyed()) {
        const barImg = await bar.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'control-bar-recording.png'), barImg.toPNG());
        bar.hide();
      }

      // 4. Capture Editor view with 100% synthetic API Inspector MP4, waveform, and blur handles
      const tmpDemoPng = path.join(os.tmpdir(), `qc-win-demo-${Date.now()}.png`);
      const tmpDemoMp4 = path.join(os.tmpdir(), `qc-win-demo-${Date.now()}.mp4`);
      try {
        const demoFrameUrl = await mainWin.webContents.executeJavaScript(`
          (() => {
            const c = document.createElement('canvas');
            c.width = 1280; c.height = 720;
            const g = c.getContext('2d');
            g.fillStyle = '#090B0E'; g.fillRect(0, 0, 1280, 720);
            g.fillStyle = '#171A20'; g.fillRect(48, 36, 1184, 648);
            g.strokeStyle = '#2D3139'; g.lineWidth = 2; g.strokeRect(48, 36, 1184, 648);
            g.fillStyle = '#1E222A'; g.fillRect(48, 36, 1184, 44);
            g.fillStyle = '#EF4444'; g.beginPath(); g.arc(76, 58, 6, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#F2B233'; g.beginPath(); g.arc(98, 58, 6, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#57C885'; g.beginPath(); g.arc(120, 58, 6, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#EFF1F5'; g.font = '600 15px sans-serif';
            g.fillText('API Inspector — Checkout Service (BUG-1042)', 152, 63);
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
            ['{', '  "error": "UPSTREAM_TIMEOUT",', '  "status": 504,', '  "traceId": "tr_1042_checkout"', '}'].forEach((ln, idx) => {
              g.fillText(ln, 672, 274 + idx * 28);
            });
            return c.toDataURL('image/png');
          })();
        `);
        fs.writeFileSync(tmpDemoPng, Buffer.from(demoFrameUrl.split(',')[1], 'base64'));
        const ffmpegBin = process.env.QUICKCAST_FFMPEG_BIN || 'ffmpeg';
        execFileSync(
          ffmpegBin,
          [
            '-y', '-hide_banner',
            '-loop', '1', '-i', tmpDemoPng,
            '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
            '-t', '24', '-r', '30',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-shortest',
            tmpDemoMp4
          ],
          { stdio: 'ignore' }
        );
        const demoUrl = `file://${encodeURI(tmpDemoMp4)}`;
        await mainWin.webContents.executeJavaScript(`
          (async () => {
            document.getElementById('welcomePanel')?.classList.add('hidden');
            document.getElementById('homeView')?.classList.add('hidden');
            document.getElementById('settingsView')?.classList.add('hidden');
            document.getElementById('editorView')?.classList.remove('hidden');

            document.getElementById('editorTitle').textContent = 'BUG-1042 - QuickCast 2026-12-05 1405.mp4';
            document.getElementById('editorMeta').textContent = '1280×720 · 4.2 MB · 00:24';
            const badge = document.getElementById('editorCaseBadge');
            if (badge) { badge.textContent = 'Case BUG-1042'; badge.classList.remove('hidden'); }

            const vid = document.getElementById('editorVideo');
            await new Promise((resolve) => { vid.onloadeddata = resolve; vid.src = ${JSON.stringify(demoUrl)}; });
            vid.currentTime = 4.0;
            await new Promise((resolve) => { vid.onseeked = resolve; });

            document.getElementById('inputTrimStart').value = '2.0';
            document.getElementById('inputTrimEnd').value = '22.0';
            document.getElementById('inputSelStart').value = '9.0';
            document.getElementById('inputSelEnd').value = '13.0';
            document.getElementById('editorTimeDisplay').textContent = '00:04.0 / 00:24.0';
            document.getElementById('editorEditedDurDisplay').textContent = 'Edited: 00:16.0';
            document.getElementById('trimHandleStart').style.left = '8.33%';
            document.getElementById('trimHandleEnd').style.left = '91.67%';
            const kept = document.getElementById('timelineKeptRange');
            kept.style.left = '8.33%'; kept.style.width = '83.34%';
            document.getElementById('timelinePlayhead').style.left = '16.67%';
            document.getElementById('timelineCutsLayer').innerHTML =
              '<div class="timeline-cut-band" style="left:37.5%;width:16.67%;"></div>';
            document.getElementById('timelineChaptersLayer').innerHTML =
              '<div class="timeline-chapter-pin" style="left:12%;"></div><div class="timeline-chapter-pin" style="left:62%;"></div>';

            document.getElementById('cutsList').innerHTML =
              '<div class="tool-item"><span class="mono">Cut 1: 9.0s to 13.0s</span></div>';
            document.getElementById('blursList').innerHTML =
              '<div class="tool-item"><strong>Blur #1</strong> <span class="mono">2.0s - 7.5s</span></div>';
            document.getElementById('chaptersList').innerHTML =
              '<div class="tool-item"><span class="mono">3.0s</span> Trigger 504 error</div>';

            const cvs = document.getElementById('editorBlurCanvas');
            cvs.width = cvs.clientWidth; cvs.height = cvs.clientHeight;
            const ctx = cvs.getContext('2d');
            const vidH = cvs.height;
            const vidW = Math.min(cvs.width, vidH * (16 / 9));
            const vx = (cvs.width - vidW) / 2;
            const bx = vx + vidW * 0.068, by = vidH * 0.13, bw = vidW * 0.28, bh = vidH * 0.11;
            ctx.fillStyle = 'rgba(21, 37, 56, 0.85)'; ctx.fillRect(bx, by, bw, bh);
            ctx.strokeStyle = '#68B5FA'; ctx.lineWidth = 2; ctx.setLineDash([5, 3]); ctx.strokeRect(bx, by, bw, bh);
            ctx.setLineDash([]); ctx.fillStyle = '#EFF1F5';
            [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]].forEach(([hx, hy]) => {
              ctx.fillRect(hx - 4, hy - 4, 8, 8); ctx.strokeRect(hx - 4, hy - 4, 8, 8);
            });

            const wf = document.getElementById('timelineWaveform');
            if (wf && wf.clientWidth > 0 && wf.clientHeight > 0) {
              wf.width = wf.clientWidth; wf.height = wf.clientHeight;
              const wctx = wf.getContext('2d');
              wctx.fillStyle = 'rgba(104, 181, 250, 0.38)';
              const bars = 96, step = wf.width / bars, mid = wf.height / 2;
              for (let i = 0; i < bars; i++) {
                const amp = 0.2 + 0.65 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.13));
                const h = Math.max(3, amp * (wf.height - 6));
                wctx.fillRect(i * step + 1, mid - h / 2, Math.max(1.5, step - 2), h);
              }
            }
          })();
        `);
        await new Promise((r) => setTimeout(r, 350));
        const editorImg = await mainWin.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'editor-view.png'), editorImg.toPNG());
      } finally {
        if (fs.existsSync(tmpDemoPng)) try { fs.unlinkSync(tmpDemoPng); } catch {}
        if (fs.existsSync(tmpDemoMp4)) try { fs.unlinkSync(tmpDemoMp4); } catch {}
      }

      // 5. Capture Settings view
      await mainWin.webContents.executeJavaScript(`
        (() => {
          document.getElementById('editorView')?.classList.add('hidden');
          document.getElementById('homeView')?.classList.add('hidden');
          document.getElementById('settingsView')?.classList.remove('hidden');
          document.getElementById('navHomeBtn')?.classList.remove('is-active');
          document.getElementById('navSettingsBtn')?.classList.add('is-active');
          const sf = document.getElementById('settingsSaveFolder');
          if (sf) sf.value = 'C:\\\\Users\\\\Alex\\\\Videos\\\\QuickCast';
          const ver = document.getElementById('settingsVersionLabel');
          if (ver) ver.textContent = 'QuickCast v1.1.1';
        })();
      `);
      await new Promise((r) => setTimeout(r, 250));
      const settingsImg = await mainWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'settings-modal.png'), settingsImg.toPNG());

      console.log('Captured sanitized screenshots to', outDir);
      if (process.env.QUICKCAST_KEEP_OPEN_FOR_CDP !== '1') {
        mainApp.setQuitting(true);
        app.quit();
      }
    } catch (err) {
      console.error('Screenshot capture failed:', err);
      if (process.env.QUICKCAST_KEEP_OPEN_FOR_CDP !== '1') {
        mainApp.setQuitting(true);
        app.quit();
      }
    }
  };

  if (mainWin.webContents.isLoading()) {
    mainWin.webContents.once('did-finish-load', runCapture);
  } else {
    runCapture();
  }
});
