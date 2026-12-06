'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

/**
 * Sanitize an arbitrary string so it is safe in Windows/macOS file names.
 */
function sanitizeFilePart(value) {
  return String(value || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
}

/**
 * Format local timestamp as YYYY-MM-DD HHmm.
 */
function formatLocalTimestamp(date = new Date()) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  return `${yyyy}-${mm}-${dd} ${hh}${min}`;
}

function formatReadableDate(date = new Date()) {
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  return `${pad2(mins)}:${pad2(secs)}`;
}

/**
 * Build base file name without extension:
 * "<ID> - QuickCast YYYY-MM-DD HHmm" or "QuickCast YYYY-MM-DD HHmm"
 */
function formatRecordingBaseName(caseId, date = new Date()) {
  const ts = formatLocalTimestamp(date);
  const cleanId = sanitizeFilePart(caseId);
  if (cleanId) {
    return `${cleanId} - QuickCast ${ts}`;
  }
  return `QuickCast ${ts}`;
}

/**
 * Resolve a collision-free output path in `folder` with extension `ext` (including dot).
 */
function resolveUniquePath(folder, baseName, ext = '.mp4', suffix = '') {
  fs.mkdirSync(folder, { recursive: true });
  const safeBase = sanitizeFilePart(baseName) || 'QuickCast';
  let candidate = path.join(folder, `${safeBase}${suffix}${ext}`);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(folder, `${safeBase}${suffix} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

/**
 * Write matching .txt support-case sidecar next to an MP4 file when Case ID is present.
 */
function writeCaseSidecar(mp4Path, metadata) {
  const cleanCaseId = String(metadata.caseId || '').trim();
  if (!cleanCaseId) {
    return null;
  }
  const sidecarPath = mp4Path.replace(/\.[^.]+$/, '.txt');
  const createdDate = metadata.createdAt ? new Date(metadata.createdAt) : new Date();
  const durSec = Number(metadata.duration) || 0;
  const width = Number(metadata.width) || 0;
  const height = Number(metadata.height) || 0;
  const fps = Number(metadata.fps) || 30;
  const sourceLabel = metadata.sourceName || (metadata.sourceType === 'window' ? 'Application Window' : 'Primary Display');

  const lines = [
    `QuickCast Support Recording Summary`,
    `===================================`,
    `Case / Ticket / Project ID : ${cleanCaseId}`,
    `Recorded Date              : ${formatReadableDate(createdDate)} (${createdDate.toISOString()})`,
    `Duration                   : ${formatDuration(durSec)} (${durSec.toFixed(1)}s)`,
    `Recorded Source            : ${sourceLabel} (${metadata.sourceType === 'window' ? 'Window' : 'Display'})`,
    `Resolution                 : ${width > 0 && height > 0 ? `${width}x${height}` : 'Unknown'} @ ${fps} fps`,
    `Video File                 : ${path.basename(mp4Path)}`,
    ``,
  ];

  if (Array.isArray(metadata.chapters) && metadata.chapters.length > 0) {
    lines.push(`Chapters:`);
    for (const ch of metadata.chapters) {
      lines.push(`  - [${formatDuration(ch.time)}] ${ch.title || 'Chapter'}`);
    }
    lines.push(``);
  }

  fs.writeFileSync(sidecarPath, lines.join('\r\n'), 'utf8');
  return sidecarPath;
}

function retrySyncOnBusy(fn) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return fn();
    } catch (err) {
      if ((err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 3) {
        const until = Date.now() + 40 * (attempt + 1);
        while (Date.now() < until) { /* wait briefly for file handle release */ }
        continue;
      }
      throw err;
    }
  }
  return undefined;
}

/**
 * Rename an existing MP4 recording (and its matching .txt sidecar if present or if Case ID is set).
 */
function renameRecordingFiles(record, { newFileName, newCaseId }) {
  const oldPath = record.filePath;
  if (!fs.existsSync(oldPath)) {
    throw new Error('Recording file does not exist on disk.');
  }

  const dir = path.dirname(oldPath);
  const ext = path.extname(oldPath) || '.mp4';
  const rawName = sanitizeFilePart(String(newFileName || '').replace(/\.[^.]+$/, ''));
  if (!rawName) {
    throw new Error('File name cannot be empty.');
  }

  let targetPath = path.join(dir, `${rawName}${ext}`);
  if (targetPath.toLowerCase() !== oldPath.toLowerCase()) {
    if (fs.existsSync(targetPath)) {
      targetPath = resolveUniquePath(dir, rawName, ext);
    }
    retrySyncOnBusy(() => fs.renameSync(oldPath, targetPath));
  }

  const oldSidecar = oldPath.replace(/\.[^.]+$/, '.txt');
  const nextCaseId = newCaseId !== undefined ? String(newCaseId || '').trim() : String(record.caseId || '').trim();

  if (fs.existsSync(oldSidecar)) {
    const newSidecarTarget = targetPath.replace(/\.[^.]+$/, '.txt');
    if (oldSidecar.toLowerCase() !== newSidecarTarget.toLowerCase()) {
      retrySyncOnBusy(() => fs.renameSync(oldSidecar, newSidecarTarget));
    }
  }

  let sidecarPath = null;
  if (nextCaseId) {
    sidecarPath = writeCaseSidecar(targetPath, {
      ...record,
      caseId: nextCaseId,
    });
  } else {
    const maybeSidecar = targetPath.replace(/\.[^.]+$/, '.txt');
    if (fs.existsSync(maybeSidecar)) {
      retrySyncOnBusy(() => fs.unlinkSync(maybeSidecar));
    }
  }

  const stat = fs.statSync(targetPath);
  return {
    ...record,
    filePath: targetPath,
    fileName: path.basename(targetPath),
    caseId: nextCaseId,
    sidecarPath,
    sizeBytes: stat.size,
  };
}

/**
 * Put the actual MP4 file on the OS clipboard (Windows FileDropList so Teams/Outlook/Explorer paste the file).
 */
function copyVideoFileToClipboard(filePath, electronClipboard) {
  return new Promise((resolve, reject) => {
    if (!filePath || !fs.existsSync(filePath)) {
      reject(new Error('Video file not found on disk.'));
      return;
    }

    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms',
        '$col = New-Object System.Collections.Specialized.StringCollection',
        '[void]$col.Add($env:QC_CLIP_FILE)',
        '[System.Windows.Forms.Clipboard]::SetFileDropList($col)',
      ].join('; ');

      execFile(
        'powershell.exe',
        ['-NoProfile', '-Sta', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        {
          windowsHide: true,
          env: { ...process.env, QC_CLIP_FILE: filePath },
        },
        (err) => {
          if (!err) {
            resolve({ ok: true, mode: 'file-drop' });
            return;
          }
          try {
            if (electronClipboard) {
              electronClipboard.writeBuffer('FileNameW', Buffer.from(`${filePath}\0`, 'ucs2'));
              resolve({ ok: true, mode: 'filenamew-fallback' });
              return;
            }
          } catch (clipErr) {
            reject(clipErr);
            return;
          }
          reject(err);
        }
      );
      return;
    }

    if (electronClipboard) {
      electronClipboard.writeText(filePath);
    }
    resolve({ ok: true, mode: 'path-fallback' });
  });
}

module.exports = {
  sanitizeFilePart,
  formatLocalTimestamp,
  formatReadableDate,
  formatDuration,
  formatRecordingBaseName,
  resolveUniquePath,
  writeCaseSidecar,
  renameRecordingFiles,
  copyVideoFileToClipboard,
};
