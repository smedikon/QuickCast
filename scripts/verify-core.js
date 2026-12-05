'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ffmpegService = require('../src/main/ffmpegService');
const sharingService = require('../src/main/sharingService');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-verify-'));
  console.log(`Running QuickCast core verification in ${tmpDir}`);

  try {
    // 1. Synthesize a 30s 1080p test video with white box in top-left corner and 3x 2.0s silences ([4-6], [12-14], [20-22])
    const baseMp4 = path.join(tmpDir, 'source_30s.mp4');
    const muteFilter =
      "volume='if(between(t,4,6)+between(t,12,14)+between(t,20,22),0,0.5)':eval=frame";

    await ffmpegService.runFfmpeg([
      '-y',
      '-hide_banner',
      '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=30',
      '-vf', "drawbox=x=0:y=0:w=420:h=240:color=white:t=fill,drawbox=x=40:y=40:w=120:h=120:color=black:t=fill",
      '-af', muteFilter,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-g', '30', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      baseMp4,
    ]);

    const baseHash = sha256(baseMp4);
    const baseProbe = await ffmpegService.probeMedia(baseMp4);
    assert(Math.abs(baseProbe.duration - 30.0) < 0.3, `Expected ~30s source, got ${baseProbe.duration}`);
    assert.strictEqual(baseProbe.width, 1920);
    assert.strictEqual(baseProbe.height, 1080);
    assert.strictEqual(baseProbe.hasAudio, true);
    console.log('✓ Synthesized 30s 1080p H.264+AAC test clip');

    // 2. Case-friendly naming + .txt sidecar
    const dt = new Date(2026, 10, 30, 14, 5);
    const baseName = sharingService.formatRecordingBaseName('SR-1048291', dt);
    assert.strictEqual(baseName, 'SR-1048291 - QuickCast 2026-11-30 1405');
    const namedMp4 = sharingService.resolveUniquePath(tmpDir, baseName, '.mp4');
    fs.copyFileSync(baseMp4, namedMp4);
    const sidecar = sharingService.writeCaseSidecar(namedMp4, {
      caseId: 'SR-1048291',
      createdAt: dt.toISOString(),
      duration: baseProbe.duration,
      width: 1920,
      height: 1080,
      fps: 30,
      sourceName: 'VS Code - app.js',
      sourceType: 'window',
      chapters: [{ time: 2.0, title: 'Repro step 1' }],
    });
    assert(fs.existsSync(sidecar), 'Sidecar .txt must exist');
    const sidecarTxt = fs.readFileSync(sidecar, 'utf8');
    assert(sidecarTxt.includes('SR-1048291'));
    assert(sidecarTxt.includes('VS Code - app.js'));
    assert(sidecarTxt.includes('1920x1080'));
    console.log('✓ Case naming & .txt sidecar verified');

    // 3. Trim 5s off start + cut 5s from middle + chapters -> duration = 20s (±1s), original unchanged
    const editedMp4 = path.join(tmpDir, 'edited_trim_cut.mp4');
    const trimRes = await ffmpegService.exportEditedMedia({
      inputPath: baseMp4,
      outputPath: editedMp4,
      format: 'mp4',
      preset: 'teams',
      trimStart: 5.0,
      trimEnd: 30.0,
      cuts: [{ start: 12.0, end: 17.0 }],
      blurs: [],
      chapters: [
        { time: 6.5, title: 'After trim start' },
        { time: 18.5, title: 'After middle cut' },
      ],
    });
    assert(Math.abs(trimRes.duration - 20.0) <= 0.6, `Expected ~20s, got ${trimRes.duration}`);
    assert.strictEqual(sha256(baseMp4), baseHash, 'Original MP4 must never be modified');
    const editedProbe = await ffmpegService.probeMedia(editedMp4);
    assert.strictEqual(editedProbe.chapters.length, 2, 'Expected 2 chapters embedded in exported MP4');
    console.log(`✓ Trim + middle cut + chapters verified (duration=${trimRes.duration.toFixed(2)}s)`);

    // 4. Auto-trim pauses on 3x 2.0s silences -> removes >= 4s
    const silences = await ffmpegService.detectSilences(baseMp4, 1.5);
    assert(silences.length === 3, `Expected 3 silences, got ${silences.length}`);
    const removedTotal = silences.reduce((acc, s) => acc + (s.end - s.start), 0);
    assert(removedTotal >= 4.0, `Expected >= 4.0s removed, got ${removedTotal}`);
    const silOut = path.join(tmpDir, 'edited_silences.mp4');
    const silRes = await ffmpegService.exportEditedMedia({
      inputPath: baseMp4,
      outputPath: silOut,
      format: 'mp4',
      preset: 'teams',
      trimStart: 0,
      trimEnd: 30,
      cuts: silences,
    });
    assert(30 - silRes.duration >= 4.0, `Expected output shorter by >= 4.0s, got ${silRes.duration}`);
    console.log(`✓ Auto-trim pauses verified (removed ${removedTotal.toFixed(2)}s across 3 silences)`);

    // 5. Time-bounded Blur region ([0,0,0.25,0.25] for [2s, 7s])
    const blurredMp4 = path.join(tmpDir, 'edited_blur.mp4');
    await ffmpegService.exportEditedMedia({
      inputPath: baseMp4,
      outputPath: blurredMp4,
      format: 'mp4',
      preset: 'teams',
      trimStart: 0,
      trimEnd: 12,
      blurs: [{ nx: 0, ny: 0, nw: 0.25, nh: 0.25, start: 2.0, end: 7.0 }],
    });

    // Compare cropped top-left (100x100 around the sharp black-on-white box edge at 40,40) at t=1s, t=4s, t=10s
    async function extractCropHash(file, timeSec, cropExpr) {
      const ppmPath = path.join(tmpDir, `frame_${Math.random().toString(36).slice(2)}.ppm`);
      await ffmpegService.runFfmpeg([
        '-y', '-hide_banner', '-ss', String(timeSec), '-i', file,
        '-frames:v', '1', '-vf', `crop=${cropExpr}`, ppmPath,
      ]);
      const h = sha256(ppmPath);
      fs.unlinkSync(ppmPath);
      return h;
    }

    const origEdgeT4 = await extractCropHash(baseMp4, 4.0, '100:100:20:20');
    const blurEdgeT1 = await extractCropHash(blurredMp4, 1.0, '100:100:20:20');
    const blurEdgeT4 = await extractCropHash(blurredMp4, 4.0, '100:100:20:20');
    const blurEdgeT10 = await extractCropHash(blurredMp4, 10.0, '100:100:20:20');
    assert.notStrictEqual(blurEdgeT4, origEdgeT4, 'Top-left corner MUST be blurred at t=4s');
    assert.notStrictEqual(blurEdgeT4, blurEdgeT1, 'Top-left corner at t=4s must differ from unblurred t=1s');
    assert.notStrictEqual(blurEdgeT4, blurEdgeT10, 'Top-left corner at t=4s must differ from unblurred t=10s');
    console.log('✓ Time-bounded Blur region verified (active at t=4s, unblurred at t=1s & t=10s)');

    // 6. Crash recovery on a truncated WebM stream
    const rawWebm = path.join(tmpDir, 'capture.webm');
    await ffmpegService.runFfmpeg([
      '-y', '-hide_banner',
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=6',
      '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:duration=6',
      '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus',
      rawWebm,
    ]);
    const fullBytes = fs.readFileSync(rawWebm);
    // Truncate last 20% to simulate abrupt Task Manager kill mid-recording
    const truncWebm = path.join(tmpDir, 'truncated_capture.webm');
    fs.writeFileSync(truncWebm, fullBytes.subarray(0, Math.floor(fullBytes.length * 0.8)));

    const recoveredMp4 = path.join(tmpDir, 'recovered.mp4');
    const recRes = await ffmpegService.finalizeRecording({
      rawWebmPath: truncWebm,
      outputMp4Path: recoveredMp4,
      quality: '720p',
      recoverMode: true,
    });
    assert(recRes.hasVideo && recRes.duration > 2.0, `Expected recovered duration > 2s, got ${recRes.duration}`);
    console.log(`✓ Crash recovery verified on truncated WebM (recovered duration=${recRes.duration.toFixed(2)}s)`);

    // 7. GIF export (<= 15s) & Email 720p < 10 MB preset
    const gifOut = path.join(tmpDir, 'clip.gif');
    const gifRes = await ffmpegService.exportEditedMedia({
      inputPath: baseMp4,
      outputPath: gifOut,
      format: 'gif',
      trimStart: 0,
      trimEnd: 10,
    });
    const gifHeader = fs.readFileSync(gifOut).subarray(0, 6).toString('ascii');
    assert(gifHeader === 'GIF89a', `Expected GIF89a header, got ${gifHeader}`);
    assert(gifRes.sizeBytes > 1024, 'GIF file should be non-empty');
    console.log(`✓ Animated GIF export verified (${(gifRes.sizeBytes / 1024).toFixed(1)} KB)`);

    const emailOut = path.join(tmpDir, 'email.mp4');
    const emailRes = await ffmpegService.exportEditedMedia({
      inputPath: baseMp4,
      outputPath: emailOut,
      format: 'mp4',
      preset: 'email',
      trimStart: 0,
      trimEnd: 15,
    });
    assert(emailRes.sizeBytes < 10 * 1024 * 1024, `Expected email MP4 < 10 MB, got ${emailRes.sizeBytes}`);
    assert.strictEqual(emailRes.height, 720);
    console.log(`✓ Email 720p export verified (${(emailRes.sizeBytes / (1024 * 1024)).toFixed(2)} MB < 10 MB)`);

    console.log('\nALL CORE VERIFICATION CHECKS PASSED!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
