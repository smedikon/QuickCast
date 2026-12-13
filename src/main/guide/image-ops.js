'use strict';

const zlib = require('zlib');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function bgraToRgba(bgraBuf) {
  const out = Buffer.allocUnsafe(bgraBuf.length);
  for (let i = 0; i < bgraBuf.length; i += 4) {
    out[i] = bgraBuf[i + 2];
    out[i + 1] = bgraBuf[i + 1];
    out[i + 2] = bgraBuf[i];
    out[i + 3] = bgraBuf[i + 3];
  }
  return out;
}

function encodePngRgba({ width, height, data }) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = w * 4;
  const raw = Buffer.allocUnsafe(h * (stride + 1));
  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    data.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 3 });

  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgba(pngBuf) {
  if (!Buffer.isBuffer(pngBuf) || pngBuf.length < 24 || !pngBuf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG buffer.');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idatChunks = [];

  while (offset + 8 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > pngBuf.length) break;
    const chunkData = pngBuf.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType}).`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const rgba = Buffer.allocUnsafe(width * height * 4);
  const prevRow = Buffer.alloc(stride);
  const curRow = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (stride + 1);
    const filter = inflated[rowOffset];
    for (let i = 0; i < stride; i += 1) {
      const x = inflated[rowOffset + 1 + i];
      const a = i >= bpp ? curRow[i - bpp] : 0;
      const b = prevRow[i];
      const c = i >= bpp ? prevRow[i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
      curRow[i] = val;
    }
    curRow.copy(prevRow);
    if (bpp === 4) {
      curRow.copy(rgba, y * width * 4);
    } else {
      for (let x = 0; x < width; x += 1) {
        const si = x * 3;
        const di = (y * width + x) * 4;
        rgba[di] = curRow[si];
        rgba[di + 1] = curRow[si + 1];
        rgba[di + 2] = curRow[si + 2];
        rgba[di + 3] = 255;
      }
    }
  }
  return { width, height, data: rgba };
}

function computeCropRect(clickX, clickY, displayBounds, targetW = 960, targetH = 640) {
  const db = displayBounds || { x: 0, y: 0, width: targetW, height: targetH };
  const cropW = Math.min(Math.max(1, Math.round(targetW)), Math.max(1, Math.round(db.width)));
  const cropH = Math.min(Math.max(1, Math.round(targetH)), Math.max(1, Math.round(db.height)));
  const localX = (Number(clickX) || 0) - (Number(db.x) || 0);
  const localY = (Number(clickY) || 0) - (Number(db.y) || 0);
  const x = Math.max(0, Math.min(db.width - cropW, Math.round(localX - cropW / 2)));
  const y = Math.max(0, Math.min(db.height - cropH, Math.round(localY - cropH / 2)));
  return { x, y, width: cropW, height: cropH };
}

function cropRgba(img, rect) {
  const sx = Math.max(0, Math.min(img.width - 1, Math.round(rect.x)));
  const sy = Math.max(0, Math.min(img.height - 1, Math.round(rect.y)));
  const cw = Math.max(1, Math.min(img.width - sx, Math.round(rect.width)));
  const ch = Math.max(1, Math.min(img.height - sy, Math.round(rect.height)));
  const out = Buffer.allocUnsafe(cw * ch * 4);
  for (let row = 0; row < ch; row += 1) {
    const srcStart = ((sy + row) * img.width + sx) * 4;
    img.data.copy(out, row * cw * 4, srcStart, srcStart + cw * 4);
  }
  return { width: cw, height: ch, data: out };
}

function blendPixel(data, idx, r, g, b, alpha) {
  const inv = 1 - alpha;
  data[idx] = Math.round(data[idx] * inv + r * alpha);
  data[idx + 1] = Math.round(data[idx + 1] * inv + g * alpha);
  data[idx + 2] = Math.round(data[idx + 2] * inv + b * alpha);
}

function drawRingArc(img, cx, cy, radius, thickness, rgb, alpha = 1) {
  const half = thickness / 2;
  const rMin = radius - half;
  const rMax = radius + half;
  const x0 = Math.max(0, Math.floor(cx - rMax - 2));
  const x1 = Math.min(img.width - 1, Math.ceil(cx + rMax + 2));
  const y0 = Math.max(0, Math.floor(cy - rMax - 2));
  const y1 = Math.min(img.height - 1, Math.ceil(cy + rMax + 2));

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= rMin - 1 && d <= rMax + 1) {
        const edge = Math.min(d - (rMin - 1), (rMax + 1) - d, 1);
        const a = Math.max(0, Math.min(1, edge)) * alpha;
        if (a > 0.01) {
          blendPixel(img.data, (y * img.width + x) * 4, rgb[0], rgb[1], rgb[2], a);
        }
      }
    }
  }
}

function drawClickRing(img, cx, cy, scale = 1) {
  const s = Math.max(1, scale);
  // Subtle dark halo for contrast on bright backgrounds
  drawRingArc(img, cx, cy, 18 * s, 6 * s, [15, 17, 21], 0.55);
  // Operator amber outer ring (#E5AF36) matching RecorderEngine
  drawRingArc(img, cx, cy, 18 * s, 4 * s, [229, 175, 54], 0.96);
  // Crisp light inner ring (#ECEEF2)
  drawRingArc(img, cx, cy, 11 * s, 2 * s, [236, 238, 242], 0.92);
  return img;
}

function applyBlurRegions(img, regions = [], blockSize = 10) {
  if (!Array.isArray(regions) || regions.length === 0) return img;
  const bs = Math.max(4, Math.round(blockSize));

  for (const reg of regions) {
    if (!reg) continue;
    const x0 = Math.max(0, Math.floor((Number(reg.x) || 0) * img.width));
    const y0 = Math.max(0, Math.floor((Number(reg.y) || 0) * img.height));
    const x1 = Math.min(img.width, Math.ceil(((Number(reg.x) || 0) + (Number(reg.w) || 0)) * img.width));
    const y1 = Math.min(img.height, Math.ceil(((Number(reg.y) || 0) + (Number(reg.h) || 0)) * img.height));
    if (x1 <= x0 || y1 <= y0) continue;

    for (let by = y0; by < y1; by += bs) {
      const bh = Math.min(bs, y1 - by);
      for (let bx = x0; bx < x1; bx += bs) {
        const bw = Math.min(bs, x1 - bx);
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        for (let py = by; py < by + bh; py += 1) {
          for (let px = bx; px < bx + bw; px += 1) {
            const idx = (py * img.width + px) * 4;
            sr += img.data[idx];
            sg += img.data[idx + 1];
            sb += img.data[idx + 2];
            count += 1;
          }
        }
        const ar = Math.round(sr / count);
        const ag = Math.round(sg / count);
        const ab = Math.round(sb / count);
        for (let py = by; py < by + bh; py += 1) {
          for (let px = bx; px < bx + bw; px += 1) {
            const idx = (py * img.width + px) * 4;
            img.data[idx] = ar;
            img.data[idx + 1] = ag;
            img.data[idx + 2] = ab;
          }
        }
      }
    }
  }
  return img;
}

function sampleLuminanceGrid(img, grid = 32) {
  const out = new Float32Array(grid * grid);
  for (let gy = 0; gy < grid; gy += 1) {
    const sy = Math.min(img.height - 1, Math.floor(((gy + 0.5) * img.height) / grid));
    for (let gx = 0; gx < grid; gx += 1) {
      const sx = Math.min(img.width - 1, Math.floor(((gx + 0.5) * img.width) / grid));
      const idx = (sy * img.width + sx) * 4;
      out[gy * grid + gx] = (0.299 * img.data[idx] + 0.587 * img.data[idx + 1] + 0.114 * img.data[idx + 2]) / 255;
    }
  }
  return out;
}

function computeImageDiffRatio(imgA, imgB) {
  if (!imgA || !imgB || !imgA.data || !imgB.data) return 1;
  const gA = sampleLuminanceGrid(imgA, 32);
  const gB = sampleLuminanceGrid(imgB, 32);
  let total = 0;
  for (let i = 0; i < gA.length; i += 1) {
    total += Math.abs(gA[i] - gB[i]);
  }
  return total / gA.length;
}

function downscaleRgbaMaxWidth(img, maxWidth = 768) {
  if (!img || img.width <= maxWidth) return img;
  const scale = maxWidth / img.width;
  const nw = Math.max(1, Math.round(img.width * scale));
  const nh = Math.max(1, Math.round(img.height * scale));
  const out = Buffer.allocUnsafe(nw * nh * 4);
  for (let y = 0; y < nh; y += 1) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < nw; x += 1) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const si = (sy * img.width + sx) * 4;
      const di = (y * nw + x) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = img.data[si + 3];
    }
  }
  return { width: nw, height: nh, data: out };
}

module.exports = {
  bgraToRgba,
  encodePngRgba,
  decodePngRgba,
  computeCropRect,
  cropRgba,
  drawClickRing,
  applyBlurRegions,
  computeImageDiffRatio,
  downscaleRgbaMaxWidth
};
