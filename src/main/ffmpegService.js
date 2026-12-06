'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

/**
 * Resolve bundled ffmpeg binary path (Windows packaged extraResources or local node_modules).
 */
function getFfmpegPath() {
  if (process.env.QUICKCAST_FFMPEG_PATH && fs.existsSync(process.env.QUICKCAST_FFMPEG_PATH)) {
    return process.env.QUICKCAST_FFMPEG_PATH;
  }

  let isPackaged = false;
  try {
    const electron = require('electron');
    isPackaged = Boolean(electron?.app?.isPackaged);
  } catch {
    isPackaged = false;
  }

  if (isPackaged && process.resourcesPath) {
    const exeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const packagedPath = path.join(process.resourcesPath, 'bin', exeName);
    if (fs.existsSync(packagedPath)) {
      return packagedPath;
    }
  }

  try {
    const staticPath = require('ffmpeg-static');
    if (staticPath && fs.existsSync(staticPath)) {
      return staticPath;
    }
  } catch {
    // Fallback below
  }

  const exeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const fallback = path.resolve(__dirname, '../../node_modules/ffmpeg-static', exeName);
  if (fs.existsSync(fallback)) {
    return fallback;
  }

  throw new Error('Bundled FFmpeg binary could not be found.');
}

function parseTimecodeToSeconds(tc) {
  const m = String(tc || '').match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function escapeFfmetadata(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/=/g, '\\=')
    .replace(/;/g, '\\;')
    .replace(/#/g, '\\#')
    .replace(/\r?\n/g, ' ');
}

function buildFfmetadataContent(chapters = [], totalDurationSec = 0) {
  const lines = [';FFMETADATA1'];
  const valid = (chapters || [])
    .map((c) => ({
      time: Math.max(0, Number(c.time) || 0),
      title: String(c.title || 'Chapter').trim() || 'Chapter',
    }))
    .filter((c) => totalDurationSec <= 0 || c.time < totalDurationSec)
    .sort((a, b) => a.time - b.time);

  for (let i = 0; i < valid.length; i += 1) {
    const startMs = Math.round(valid[i].time * 1000);
    const nextSec = i + 1 < valid.length ? valid[i + 1].time : Math.max(valid[i].time + 0.5, totalDurationSec);
    const endMs = Math.max(startMs + 100, Math.round(nextSec * 1000));
    lines.push('[CHAPTER]');
    lines.push('TIMEBASE=1/1000');
    lines.push(`START=${startMs}`);
    lines.push(`END=${endMs}`);
    lines.push(`title=${escapeFfmetadata(valid[i].title)}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Execute ffmpeg asynchronously without blocking the UI, reporting progress if totalDurationSec > 0.
 */
function runFfmpeg(args, { onProgress, totalDurationSec = 0, allowNonZeroExit = false, signal } = {}) {
  const ffmpegBin = getFfmpegPath();
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdoutBuf = '';
    let stderrBuf = '';
    let lastPercent = -1;

    const onAbort = () => {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdoutBuf += text;
      if (onProgress && totalDurationSec > 0) {
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith('out_time_us=')) {
            const us = Number(line.slice('out_time_us='.length));
            if (Number.isFinite(us) && us >= 0) {
              const sec = us / 1_000_000;
              const pct = Math.min(99, Math.max(0, Math.round((sec / totalDurationSec) * 100)));
              if (pct !== lastPercent) {
                lastPercent = pct;
                onProgress(pct);
              }
            }
          } else if (line.startsWith('progress=end')) {
            if (lastPercent !== 100) {
              lastPercent = 100;
              onProgress(100);
            }
          }
        }
      }
    });

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 250000) {
        stderrBuf = stderrBuf.slice(-200000);
      }
    });

    proc.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });

    proc.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (code === 0 || allowNonZeroExit) {
        if (onProgress && code === 0 && lastPercent < 100) {
          onProgress(100);
        }
        resolve({ code, stdout: stdoutBuf, stderr: stderrBuf });
      } else {
        const tail = stderrBuf.trim().split(/\r?\n/).slice(-10).join('\n');
        reject(new Error(`FFmpeg exited with code ${code}: ${tail}`));
      }
    });
  });
}

/**
 * Inspect media duration, resolution, fps, audio presence, and chapters using ffmpeg -i.
 */
async function probeMedia(filePath) {
  const { stderr } = await runFfmpeg(['-hide_banner', '-i', filePath], { allowNonZeroExit: true });

  const durMatch = stderr.match(/Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/);
  const duration = durMatch ? parseTimecodeToSeconds(durMatch[1]) : 0;

  const videoLineMatch = stderr.match(/Stream #0:\d+[^\n]*Video:[^\n]+/);
  let width = 0;
  let height = 0;
  let fps = 30;
  const hasVideo = Boolean(videoLineMatch);
  if (videoLineMatch) {
    const dimMatch = videoLineMatch[0].match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,\[])/);
    if (dimMatch) {
      width = Number(dimMatch[1]);
      height = Number(dimMatch[2]);
    }
    const fpsMatch = videoLineMatch[0].match(/(\d+(?:\.\d+)?)\s*fps/);
    if (fpsMatch) {
      fps = Math.round(Number(fpsMatch[1]));
    }
  }

  const hasAudio = /Stream #0:\d+[^\n]*Audio:/.test(stderr);

  const chapters = [];
  const chapterRegex = /Chapter #\d+:\d+:\s*start\s*(\d+(?:\.\d+)?),\s*end\s*(\d+(?:\.\d+)?)[\s\S]*?(?:Metadata:\s*\n(?:\s+[^\n]+\n)*)?/g;
  let chMatch;
  while ((chMatch = chapterRegex.exec(stderr)) !== null) {
    const block = chMatch[0];
    const titleMatch = block.match(/title\s*:\s*([^\r\n]+)/i);
    chapters.push({
      id: `ch-${chapters.length + 1}`,
      time: Number(chMatch[1]),
      end: Number(chMatch[2]),
      title: titleMatch ? titleMatch[1].trim() : `Chapter ${chapters.length + 1}`,
    });
  }

  return {
    duration,
    width,
    height,
    fps,
    hasVideo,
    hasAudio,
    chapters,
  };
}

let cachedHardwareEncoder = null;

/**
 * Detect a working Windows hardware H.264 encoder (NVENC / QuickSync / AMF) with CPU fallback.
 */
async function detectHardwareEncoder() {
  if (cachedHardwareEncoder) return cachedHardwareEncoder;
  if (process.platform !== 'win32') {
    cachedHardwareEncoder = 'libx264';
    return cachedHardwareEncoder;
  }

  try {
    const { stdout } = await runFfmpeg(['-hide_banner', '-encoders'], { allowNonZeroExit: true });
    const candidates = ['h264_nvenc', 'h264_qsv', 'h264_amf'].filter((enc) => stdout.includes(enc));
    for (const enc of candidates) {
      try {
        const res = await runFfmpeg(
          ['-y', '-hide_banner', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.1', '-c:v', enc, '-f', 'null', '-'],
          { allowNonZeroExit: true }
        );
        if (res.code === 0) {
          cachedHardwareEncoder = enc;
          return cachedHardwareEncoder;
        }
      } catch {
        // try next hardware encoder
      }
    }
  } catch {
    // fallback to libx264
  }

  cachedHardwareEncoder = 'libx264';
  return cachedHardwareEncoder;
}

/**
 * Compute integer pixel crop rectangle (even dimensions) for a normalized region.
 */
function computeRegionCrop(srcW, srcH, region) {
  const wTotal = Math.max(2, Number(srcW) || 1920);
  const hTotal = Math.max(2, Number(srcH) || 1080);
  if (!region) {
    return { x: 0, y: 0, w: Math.floor(wTotal / 2) * 2, h: Math.floor(hTotal / 2) * 2 };
  }
  const nx = Math.max(0, Math.min(0.95, Number(region.nx) || 0));
  const ny = Math.max(0, Math.min(0.95, Number(region.ny) || 0));
  const nw = Math.max(0.05, Math.min(1 - nx, Number(region.nw) || 1));
  const nh = Math.max(0.05, Math.min(1 - ny, Number(region.nh) || 1));

  let x = Math.floor((nx * wTotal) / 2) * 2;
  let y = Math.floor((ny * hTotal) / 2) * 2;
  let w = Math.max(16, Math.floor((nw * wTotal) / 2) * 2);
  let h = Math.max(16, Math.floor((nh * hTotal) / 2) * 2);
  if (x + w > wTotal) w = Math.max(16, Math.floor((wTotal - x) / 2) * 2);
  if (y + h > hTotal) h = Math.max(16, Math.floor((hTotal - y) / 2) * 2);
  return { x, y, w, h };
}

/**
 * Finalize a raw WebM stream (normal or crash-recovered) into a standard H.264 + AAC MP4.
 */
async function finalizeRecording({
  rawWebmPath,
  outputMp4Path,
  chapters = [],
  quality = '1080p',
  fps = 30,
  hardwareEncoding = 'auto',
  lowBitrateMode = false,
  recoverMode = false,
  onProgress,
}) {
  if (!fs.existsSync(rawWebmPath) || fs.statSync(rawWebmPath).size === 0) {
    throw new Error('Recorded temporary stream is empty or missing.');
  }

  fs.mkdirSync(path.dirname(outputMp4Path), { recursive: true });

  let probe = { duration: 0, width: 0, height: 0, fps: 30, hasVideo: true, hasAudio: true };
  try {
    probe = await probeMedia(rawWebmPath);
  } catch {
    // Proceed even if truncated WebM header lacks duration
  }

  const targetFps = Number(fps) === 60 ? 60 : 30;
  const preferredEncoder = hardwareEncoding === 'auto' ? await detectHardwareEncoder() : 'libx264';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-fin-'));
  const metaPath = path.join(tmpDir, 'ffmetadata.txt');

  const runFinalizePass = async (encoderName) => {
    const metaContent = buildFfmetadataContent(chapters, probe.duration);
    fs.writeFileSync(metaPath, metaContent, 'utf8');

    const maxH = quality === '720p' ? 720 : 1080;
    const crf = lowBitrateMode ? '26' : '21';

    const args = ['-y', '-hide_banner'];
    if (recoverMode) {
      args.push('-fflags', '+genpts', '-err_detect', 'ignore_err');
    }
    args.push('-i', rawWebmPath);

    let metaInputIndex = 1;
    const useSyntheticAudio = !probe.hasAudio;

    if (useSyntheticAudio) {
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
      metaInputIndex = 2;
    }

    args.push('-i', metaPath);
    args.push('-map', '0:v:0');
    args.push('-map', useSyntheticAudio ? '1:a:0' : '0:a:0?');
    args.push('-map_metadata', String(metaInputIndex));
    args.push('-map_chapters', String(metaInputIndex));

    const vfScale = `scale='if(gt(ih,${maxH}),-2,trunc(iw/2)*2)':'if(gt(ih,${maxH}),${maxH},trunc(ih/2)*2)'`;
    args.push('-vf', vfScale, '-c:v', encoderName);

    if (encoderName === 'h264_nvenc') {
      args.push('-preset', 'p4', '-cq', crf);
    } else if (encoderName === 'h264_qsv') {
      args.push('-preset', 'veryfast', '-global_quality', crf);
    } else if (encoderName === 'h264_amf') {
      args.push('-quality', 'speed', '-qp_i', crf, '-qp_p', crf);
    } else {
      args.push('-preset', 'superfast', '-crf', crf);
    }

    args.push(
      '-g',
      String(targetFps),
      '-r',
      String(targetFps),
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      lowBitrateMode ? '112k' : '160k',
      '-ar',
      '48000'
    );

    if (useSyntheticAudio) {
      args.push('-shortest');
    }

    args.push('-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', outputMp4Path);

    await runFfmpeg(args, {
      onProgress,
      totalDurationSec: probe.duration || 0,
    });
  };

  try {
    try {
      await runFinalizePass(preferredEncoder);
    } catch (err) {
      if (preferredEncoder !== 'libx264') {
        await runFinalizePass('libx264');
      } else {
        throw err;
      }
    }

    const outProbe = await probeMedia(outputMp4Path);
    return {
      ...outProbe,
      encoderUsed: preferredEncoder,
      sizeBytes: fs.statSync(outputMp4Path).size,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
}

const THUMBNAIL_PAD_COLOR = '#090B0E';

/**
 * Generate a 480x270 JPEG thumbnail for library cards.
 */
async function generateThumbnail(mp4Path, outputJpgPath, durationSec = 0) {
  fs.mkdirSync(path.dirname(outputJpgPath), { recursive: true });
  const seekSec = durationSec > 0.5 ? Math.min(2.0, Math.max(0.1, durationSec * 0.2)) : 0;
  await runFfmpeg([
    '-y',
    '-hide_banner',
    '-ss',
    seekSec.toFixed(2),
    '-i',
    mp4Path,
    '-frames:v',
    '1',
    '-vf',
    `scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:color=${THUMBNAIL_PAD_COLOR}`,
    '-q:v',
    '4',
    outputJpgPath,
  ]);
  return outputJpgPath;
}

/**
 * Detect silent stretches >= thresholdSec using ffmpeg silencedetect.
 * Applies a small 0.06s margin inside each silence to avoid clipping speech transitions.
 */
async function detectSilences(mp4Path, thresholdSec = 1.5, noiseDb = -35) {
  const minDur = Math.max(0.4, Number(thresholdSec) || 1.5);
  const info = await probeMedia(mp4Path);
  if (!info.hasAudio) {
    return [];
  }

  const { stderr } = await runFfmpeg([
    '-hide_banner',
    '-nostats',
    '-i',
    mp4Path,
    '-af',
    `silencedetect=noise=${noiseDb}dB:d=${minDur.toFixed(2)}`,
    '-f',
    'null',
    '-',
  ]);

  const rawRanges = [];
  let openStart = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = line.match(/silence_start:\s*(-?\d+(?:\.\d+)?)/);
    if (startMatch) {
      openStart = Math.max(0, Number(startMatch[1]));
      continue;
    }
    const endMatch = line.match(/silence_end:\s*(\d+(?:\.\d+)?)/);
    if (endMatch) {
      const endVal = Math.min(info.duration || Number(endMatch[1]), Number(endMatch[1]));
      const startVal = openStart !== null ? openStart : Math.max(0, endVal - minDur);
      if (endVal - startVal >= minDur - 0.05) {
        rawRanges.push({ start: startVal, end: endVal });
      }
      openStart = null;
    }
  }

  if (openStart !== null && info.duration - openStart >= minDur - 0.05) {
    rawRanges.push({ start: openStart, end: info.duration });
  }

  return rawRanges
    .map((r, idx) => {
      const pad = r.end - r.start > 0.35 ? 0.06 : 0;
      const start = Number((r.start + pad).toFixed(2));
      const end = Number((r.end - pad).toFixed(2));
      return {
        id: `sil-${Date.now()}-${idx}`,
        start,
        end,
        duration: Number((end - start).toFixed(2)),
        source: 'silence',
      };
    })
    .filter((r) => r.end - r.start >= 0.25);
}

/**
 * Compute sorted, non-overlapping kept [start, end] segments after applying trim and cuts.
 */
function computeKeptSegments(totalDuration, trimStart = 0, trimEnd = null, cuts = []) {
  const dur = Math.max(0.1, Number(totalDuration) || 0.1);
  const start = Math.max(0, Math.min(dur - 0.1, Number(trimStart) || 0));
  const end = trimEnd === null || trimEnd === undefined ? dur : Math.max(start + 0.1, Math.min(dur, Number(trimEnd)));

  const clampedCuts = (cuts || [])
    .map((c) => ({
      start: Math.max(start, Number(c.start) || 0),
      end: Math.min(end, Number(c.end) || 0),
    }))
    .filter((c) => c.end - c.start >= 0.05)
    .sort((a, b) => a.start - b.start);

  const mergedCuts = [];
  for (const c of clampedCuts) {
    const last = mergedCuts[mergedCuts.length - 1];
    if (last && c.start <= last.end + 0.01) {
      last.end = Math.max(last.end, c.end);
    } else {
      mergedCuts.push({ ...c });
    }
  }

  const kept = [];
  let cursor = start;
  for (const c of mergedCuts) {
    if (c.start - cursor >= 0.05) {
      kept.push({ start: Number(cursor.toFixed(3)), end: Number(c.start.toFixed(3)) });
    }
    cursor = Math.max(cursor, c.end);
  }
  if (end - cursor >= 0.05) {
    kept.push({ start: Number(cursor.toFixed(3)), end: Number(end.toFixed(3)) });
  }

  return kept;
}

/**
 * Remap chapter markers from original timeline onto kept-segment edited timeline.
 */
function remapChaptersToEditedTimeline(chapters = [], keptSegments = []) {
  const mapped = [];
  for (const ch of chapters || []) {
    const t = Number(ch.time) || 0;
    let accum = 0;
    for (const seg of keptSegments) {
      if (t >= seg.start - 0.01 && t <= seg.end + 0.01) {
        const rel = Math.max(0, Math.min(seg.end - seg.start, t - seg.start));
        mapped.push({
          ...ch,
          time: Number((accum + rel).toFixed(3)),
        });
        break;
      }
      accum += seg.end - seg.start;
    }
  }
  return mapped.sort((a, b) => a.time - b.time);
}

/**
 * Export edited MP4 ("teams" or "email") or animated GIF (<= 15s) non-destructively.
 */
async function exportEditedMedia({
  inputPath,
  outputPath,
  format = 'mp4',
  preset = 'teams',
  trimStart = 0,
  trimEnd = null,
  cuts = [],
  blurs = [],
  chapters = [],
  onProgress,
  signal,
}) {
  if (!fs.existsSync(inputPath)) {
    throw new Error('Source video file was not found.');
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const info = await probeMedia(inputPath);
  if (!info.hasVideo || info.duration <= 0) {
    throw new Error('Could not read video stream from source file.');
  }

  const keptSegments = computeKeptSegments(info.duration, trimStart, trimEnd ?? info.duration, cuts);
  if (keptSegments.length === 0) {
    throw new Error('Nothing remains after trimming and cuts.');
  }

  const editedDuration = keptSegments.reduce((sum, seg) => sum + (seg.end - seg.start), 0);

  if (format === 'gif' && editedDuration > 15.05) {
    throw new Error(`GIF export supports selections up to 15 seconds (current edited selection is ${editedDuration.toFixed(1)}s).`);
  }

  const validBlurs = (blurs || [])
    .map((b) => ({
      nx: Math.max(0, Math.min(0.98, Number(b.nx) || 0)),
      ny: Math.max(0, Math.min(0.98, Number(b.ny) || 0)),
      nw: Math.max(0.02, Math.min(1, Number(b.nw) || 0.1)),
      nh: Math.max(0.02, Math.min(1, Number(b.nh) || 0.1)),
      start: Math.max(0, Number(b.start) || 0),
      end: Math.min(info.duration, Number(b.end) || info.duration),
    }))
    .filter((b) => b.end > b.start);

  const remappedChapters = remapChaptersToEditedTimeline(chapters, keptSegments);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-exp-'));
  const metaPath = path.join(tmpDir, 'ffmetadata.txt');

  try {
    fs.writeFileSync(metaPath, buildFfmetadataContent(remappedChapters, editedDuration), 'utf8');

    // Fast Stream-Copy path when edits are a single contiguous range, no blur, and Standard 1080p MP4
    const canStreamCopy =
      format === 'mp4' &&
      preset === 'teams' &&
      validBlurs.length === 0 &&
      keptSegments.length === 1;

    if (canStreamCopy) {
      const seg = keptSegments[0];
      const args = [
        '-y',
        '-hide_banner',
        '-ss',
        seg.start.toFixed(3),
        '-to',
        seg.end.toFixed(3),
        '-i',
        inputPath,
        '-i',
        metaPath,
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-map_metadata',
        '1',
        '-map_chapters',
        '1',
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        '-progress',
        'pipe:1',
        '-nostats',
        outputPath,
      ];

      await runFfmpeg(args, { onProgress, totalDurationSec: editedDuration, signal });
      const sizeBytes = fs.statSync(outputPath).size;
      const outProbe = await probeMedia(outputPath);
      return {
        outputPath,
        format: 'mp4',
        usedStreamCopy: true,
        duration: outProbe.duration,
        width: outProbe.width,
        height: outProbe.height,
        sizeBytes,
        exceedsEmailLimit: false,
        chapters: remappedChapters,
      };
    }

    // Filtergraph pipeline (frame-accurate cuts + blur regions + scaling/re-encode or GIF)
    const filters = [];
    let currentVideoLabel = '0:v';

    // 1. Apply blurs in original timeline t BEFORE segment trimming/concat
    const srcW = info.width || 1920;
    const srcH = info.height || 1080;

    validBlurs.forEach((b, idx) => {
      let x = Math.round(b.nx * srcW);
      let y = Math.round(b.ny * srcH);
      let w = Math.round(b.nw * srcW);
      let h = Math.round(b.nh * srcH);

      x = Math.max(0, Math.min(srcW - 4, x - (x % 2)));
      y = Math.max(0, Math.min(srcH - 4, y - (y % 2)));
      w = Math.max(4, Math.min(srcW - x, w + (w % 2)));
      h = Math.max(4, Math.min(srcH - y, h + (h % 2)));

      const baseLbl = `vb_${idx}`;
      const cropLbl = `vc_${idx}`;
      const blurLbl = `vg_${idx}`;
      const outLbl = `vo_${idx}`;

      filters.push(`[${currentVideoLabel}]split=2[${baseLbl}][${cropLbl}]`);
      filters.push(`[${cropLbl}]crop=${w}:${h}:${x}:${y},gblur=sigma=24:steps=3[${blurLbl}]`);
      filters.push(
        `[${baseLbl}][${blurLbl}]overlay=${x}:${y}:enable='between(t,${b.start.toFixed(3)},${b.end.toFixed(3)})'[${outLbl}]`
      );
      currentVideoLabel = outLbl;
    });

    // 2. Trim & concat kept segments
    const includeAudio = format === 'mp4' && info.hasAudio;
    let finalVideoLabel = '';
    let finalAudioLabel = '';

    if (keptSegments.length === 1) {
      const seg = keptSegments[0];
      filters.push(
        `[${currentVideoLabel}]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS[vtrim]`
      );
      finalVideoLabel = 'vtrim';
      if (includeAudio) {
        filters.push(
          `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS[atrim]`
        );
        finalAudioLabel = 'atrim';
      }
    } else {
      const k = keptSegments.length;
      const vSplitLabels = keptSegments.map((_, i) => `vs_${i}`);
      filters.push(`[${currentVideoLabel}]split=${k}${vSplitLabels.map((l) => `[${l}]`).join('')}`);

      let aSplitLabels = [];
      if (includeAudio) {
        aSplitLabels = keptSegments.map((_, i) => `as_${i}`);
        filters.push(`[0:a]asplit=${k}${aSplitLabels.map((l) => `[${l}]`).join('')}`);
      }

      const concatInputs = [];
      keptSegments.forEach((seg, i) => {
        const vOut = `vk_${i}`;
        filters.push(
          `[${vSplitLabels[i]}]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS[${vOut}]`
        );
        concatInputs.push(`[${vOut}]`);
        if (includeAudio) {
          const aOut = `ak_${i}`;
          filters.push(
            `[${aSplitLabels[i]}]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS[${aOut}]`
          );
          concatInputs.push(`[${aOut}]`);
        }
      });

      if (includeAudio) {
        filters.push(`${concatInputs.join('')}concat=n=${k}:v=1:a=1[vcat][acat]`);
        finalVideoLabel = 'vcat';
        finalAudioLabel = 'acat';
      } else {
        filters.push(`${concatInputs.join('')}concat=n=${k}:v=1:a=0[vcat]`);
        finalVideoLabel = 'vcat';
      }
    }

    // 3. Preset scaling / GIF palettegen
    if (format === 'gif') {
      filters.push(
        `[${finalVideoLabel}]fps=12,scale='min(800,iw)':-1:flags=lanczos,split[g0][g1]`,
        `[g0]palettegen=stats_mode=diff[gp]`,
        `[g1][gp]paletteuse=dither=bayer:bayer_scale=5[gifout]`
      );

      const args = [
        '-y',
        '-hide_banner',
        '-i',
        inputPath,
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[gifout]',
        '-loop',
        '0',
        '-progress',
        'pipe:1',
        '-nostats',
        outputPath,
      ];

      await runFfmpeg(args, { onProgress, totalDurationSec: editedDuration, signal });
      const sizeBytes = fs.statSync(outputPath).size;
      return {
        outputPath,
        format: 'gif',
        usedStreamCopy: false,
        duration: editedDuration,
        sizeBytes,
        exceedsEmailLimit: false,
        chapters: [],
      };
    }

    // MP4 re-encode ("teams" 1080p or "email" 720p < 10 MB)
    const maxH = preset === 'email' ? 720 : 1080;
    filters.push(
      `[${finalVideoLabel}]scale='if(gt(ih,${maxH}),-2,trunc(iw/2)*2)':'if(gt(ih,${maxH}),${maxH},trunc(ih/2)*2)',format=yuv420p[vout]`
    );

    const args = ['-y', '-hide_banner', '-i', inputPath];
    let metaInputIndex = 1;
    let synthAudioIdx = null;
    if (!info.hasAudio) {
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
      synthAudioIdx = 1;
      metaInputIndex = 2;
    }
    args.push('-i', metaPath);
    args.push('-filter_complex', filters.join(';'));
    args.push('-map', '[vout]');

    if (includeAudio && finalAudioLabel) {
      args.push('-map', `[${finalAudioLabel}]`);
    } else if (synthAudioIdx !== null) {
      args.push('-map', `${synthAudioIdx}:a:0`, '-shortest');
    }

    args.push('-map_metadata', String(metaInputIndex), '-map_chapters', String(metaInputIndex));

    if (preset === 'email') {
      const targetKbps = Math.floor((9.2 * 8192) / Math.max(1, editedDuration)) - 96;
      const videoKbps = Math.max(140, Math.min(2400, targetKbps));
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-b:v',
        `${videoKbps}k`,
        '-maxrate',
        `${Math.round(videoKbps * 1.15)}k`,
        '-bufsize',
        `${Math.round(videoKbps * 2)}k`,
        '-c:a',
        'aac',
        '-b:a',
        '96k'
      );
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-g',
        '30',
        '-c:a',
        'aac',
        '-b:a',
        '160k'
      );
    }

    args.push('-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', outputPath);

    await runFfmpeg(args, { onProgress, totalDurationSec: editedDuration, signal });

    const sizeBytes = fs.statSync(outputPath).size;
    const outProbe = await probeMedia(outputPath);
    return {
      outputPath,
      format: 'mp4',
      usedStreamCopy: false,
      duration: outProbe.duration,
      width: outProbe.width,
      height: outProbe.height,
      sizeBytes,
      exceedsEmailLimit: preset === 'email' && sizeBytes > 10 * 1024 * 1024,
      chapters: remappedChapters,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

/**
 * Extract normalized [0..1] amplitude peaks for timeline audio waveform rendering.
 */
async function extractWaveformPeaks(filePath, bins = 240) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const info = await probeMedia(filePath);
  if (!info.hasAudio) return [];

  const ffmpegBin = getFfmpegPath();
  return new Promise((resolve) => {
    const proc = spawn(
      ffmpegBin,
      ['-hide_banner', '-i', filePath, '-vn', '-ac', '1', '-ar', '4000', '-f', 's16le', 'pipe:1'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );

    const chunks = [];
    proc.stdout.on('data', (c) => chunks.push(c));
    proc.on('error', () => resolve([]));
    proc.on('close', () => {
      const pcm = Buffer.concat(chunks);
      const totalSamples = Math.floor(pcm.length / 2);
      if (totalSamples === 0) {
        resolve([]);
        return;
      }
      const targetBins = Math.max(16, Math.min(480, Number(bins) || 240));
      const samplesPerBin = Math.max(1, Math.floor(totalSamples / targetBins));
      const peaks = [];
      let maxPeak = 1;
      for (let b = 0; b < targetBins; b += 1) {
        const start = b * samplesPerBin;
        const end = b === targetBins - 1 ? totalSamples : Math.min(totalSamples, start + samplesPerBin);
        let peak = 0;
        for (let i = start; i < end; i += 1) {
          const val = Math.abs(pcm.readInt16LE(i * 2));
          if (val > peak) peak = val;
        }
        if (peak > maxPeak) maxPeak = peak;
        peaks.push(peak);
      }
      resolve(peaks.map((p) => Number((p / maxPeak).toFixed(3))));
    });
  });
}

module.exports = {
  THUMBNAIL_PAD_COLOR,
  getFfmpegPath,
  detectHardwareEncoder,
  computeRegionCrop,
  extractWaveformPeaks,
  buildFfmetadataContent,
  runFfmpeg,
  probeMedia,
  finalizeRecording,
  generateThumbnail,
  detectSilences,
  computeKeptSegments,
  remapChaptersToEditedTimeline,
  exportEditedMedia,
};
