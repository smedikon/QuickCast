'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  encodePngRgba,
  decodePngRgba,
  bgraToRgba,
  computeCropRect,
  cropRgba,
  drawClickRing,
  applyBlurRegions,
  computeImageDiffRatio,
  downscaleRgbaMaxWidth
} = require('../../src/main/guide/image-ops');

function makeCheckerboard(width, height, cellSize = 8) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const white = ((Math.floor(x / cellSize) + Math.floor(y / cellSize)) % 2) === 0;
      const v = white ? 240 : 20;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

function pixelVariance(img, rx, ry, rw, rh) {
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = ry; y < ry + rh; y += 1) {
    for (let x = rx; x < rx + rw; x += 1) {
      const idx = (y * img.width + x) * 4;
      const lum = img.data[idx];
      sum += lum;
      sumSq += lum * lum;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

test('PNG encode/decode round-trip and bgraToRgba conversion', () => {
  const img = makeCheckerboard(32, 24);
  const png = encodePngRgba(img);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const decoded = decodePngRgba(png);
  assert.equal(decoded.width, 32);
  assert.equal(decoded.height, 24);
  assert.deepEqual(decoded.data, img.data);

  const bgra = Buffer.from([10, 20, 30, 255]); // B=10, G=20, R=30, A=255
  const rgba = bgraToRgba(bgra);
  assert.deepEqual(Array.from(rgba), [30, 20, 10, 255]);
});

test('computeCropRect centers on click and clamps to display bounds (including negative-origin)', () => {
  const disp = { x: -1920, y: 0, width: 1920, height: 1080 };
  const center = computeCropRect(-960, 540, disp, 960, 640);
  assert.deepEqual(center, { x: 480, y: 220, width: 960, height: 640 });

  // Top-left corner clamp
  const tl = computeCropRect(-1910, 10, disp, 960, 640);
  assert.deepEqual(tl, { x: 0, y: 0, width: 960, height: 640 });

  // Bottom-right corner clamp
  const br = computeCropRect(-5, 1075, disp, 960, 640);
  assert.deepEqual(br, { x: 960, y: 440, width: 960, height: 640 });

  // Small display smaller than target crop
  const small = computeCropRect(100, 100, { x: 0, y: 0, width: 800, height: 600 }, 960, 640);
  assert.deepEqual(small, { x: 0, y: 0, width: 800, height: 600 });
});

test('drawClickRing draws gold and white ring centered at click point', () => {
  const img = { width: 100, height: 100, data: Buffer.alloc(100 * 100 * 4, 20) };
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;

  drawClickRing(img, 50, 50);

  // Outer gold ring at radius 18 -> (68, 50) should be warm amber (R > 200, G > 140)
  const goldIdx = (50 * 100 + 68) * 4;
  assert.ok(img.data[goldIdx] > 200, `Expected gold R>200, got ${img.data[goldIdx]}`);
  assert.ok(img.data[goldIdx + 1] > 140, `Expected gold G>140, got ${img.data[goldIdx + 1]}`);

  // Far corner (5, 5) untouched
  const cornerIdx = (5 * 100 + 5) * 4;
  assert.equal(img.data[cornerIdx], 20);
});

test('applyBlurRegions blurs inside box and leaves outside pixels sharp', () => {
  const img = makeCheckerboard(120, 120, 4);
  const beforeInside = pixelVariance(img, 10, 10, 40, 40);
  const beforeOutside = pixelVariance(img, 70, 70, 40, 40);

  applyBlurRegions(img, [{ x: 0, y: 0, w: 0.5, h: 0.5 }], 8);

  const afterInside = pixelVariance(img, 10, 10, 40, 40);
  const afterOutside = pixelVariance(img, 70, 70, 40, 40);

  assert.ok(afterInside < beforeInside * 0.35, `Expected blurred variance drop (${afterInside} vs ${beforeInside})`);
  assert.equal(afterOutside, beforeOutside, 'Pixels outside blur region must remain untouched');
});

test('computeImageDiffRatio and downscaleRgbaMaxWidth', () => {
  const a = makeCheckerboard(128, 128, 8);
  const b = makeCheckerboard(128, 128, 8);
  assert.equal(computeImageDiffRatio(a, b), 0);

  // Invert b
  for (let i = 0; i < b.data.length; i += 4) {
    b.data[i] = 255 - b.data[i];
    b.data[i + 1] = 255 - b.data[i + 1];
    b.data[i + 2] = 255 - b.data[i + 2];
  }
  assert.ok(computeImageDiffRatio(a, b) > 0.5);

  const cropped = cropRgba(a, { x: 16, y: 16, width: 64, height: 64 });
  assert.equal(cropped.width, 64);
  assert.equal(cropped.height, 64);

  const scaled = downscaleRgbaMaxWidth(a, 64);
  assert.equal(scaled.width, 64);
  assert.equal(scaled.height, 64);
});
