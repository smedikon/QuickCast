'use strict';

const dot = document.getElementById('dot');
const timerEl = document.getElementById('timer');
const btnPause = document.getElementById('btnPause');
const pauseLabel = document.getElementById('pauseLabel');
const btnMute = document.getElementById('btnMute');
const muteLabel = document.getElementById('muteLabel');
const btnCam = document.getElementById('btnCam');
const camLabel = document.getElementById('camLabel');
const btnAnnotate = document.getElementById('btnAnnotate');
const btnChapter = document.getElementById('btnChapter');
const btnStop = document.getElementById('btnStop');

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

window.controlBar.onStateUpdate((state) => {
  if (!state) return;
  timerEl.textContent = fmtTime(state.elapsedSec);
  dot.classList.toggle('paused', Boolean(state.paused));
  pauseLabel.textContent = state.paused ? 'Resume' : 'Pause';
  btnPause.classList.toggle('is-active', Boolean(state.paused));

  if (!state.micAvailable) {
    muteLabel.textContent = 'No Mic';
    btnMute.disabled = true;
    btnMute.classList.remove('is-active');
  } else {
    btnMute.disabled = false;
    muteLabel.textContent = state.micMuted ? 'Mic Muted' : 'Mic On';
    btnMute.classList.toggle('is-active', !state.micMuted);
  }

  if (!state.cameraAvailable) {
    camLabel.textContent = 'No Cam';
    btnCam.disabled = true;
    btnCam.classList.remove('is-active');
  } else {
    btnCam.disabled = false;
    camLabel.textContent = state.cameraVisible ? 'Cam On' : 'Cam Hidden';
    btnCam.classList.toggle('is-active', Boolean(state.cameraVisible));
  }

  if (btnAnnotate) {
    btnAnnotate.classList.toggle('is-active', Boolean(state.annotateActive));
  }
});

btnPause.addEventListener('click', () => window.controlBar.sendCommand('toggle-pause'));
btnMute.addEventListener('click', () => window.controlBar.sendCommand('toggle-mute'));
btnCam.addEventListener('click', () => window.controlBar.sendCommand('toggle-camera'));
if (btnAnnotate) btnAnnotate.addEventListener('click', () => window.controlBar.sendCommand('toggle-annotate'));
btnChapter.addEventListener('click', () => window.controlBar.sendCommand('add-chapter'));
btnStop.addEventListener('click', () => window.controlBar.sendCommand('stop'));
