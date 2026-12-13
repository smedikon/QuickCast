'use strict';

const fs = require('fs');
const path = require('path');
const { createZipBuffer } = require('./zip-writer');
const { slugifyTitle, sanitizeFilenamePart } = require('../../shared/guide-types');
const { resolveContainedPath } = require('./guide-store');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeYamlString(str) {
  return `"${String(str || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

function getExportSteps(guide) {
  if (Array.isArray(guide && guide.smartSteps)) return guide.smartSteps;
  return Array.isArray(guide && guide.rawSteps) ? guide.rawSteps : [];
}

function buildGuideExportBaseName(guide) {
  const title = sanitizeFilenamePart((guide && guide.title) || 'QuickCast Guide') || 'QuickCast Guide';
  const caseId = sanitizeFilenamePart((guide && guide.caseId) || '');
  return caseId ? `${caseId} - ${title}` : title;
}

function readStepImageBase64(guideDir, relPath) {
  if (!guideDir || !relPath) return null;
  try {
    const abs = resolveContainedPath(guideDir, relPath);
    if (!fs.existsSync(abs)) return null;
    return fs.readFileSync(abs).toString('base64');
  } catch {
    return null;
  }
}

function buildGuideHtml(guide, guideDir) {
  const steps = getExportSteps(guide);
  const generatedOn = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });

  const stepBlocks = steps.map((step, idx) => {
    const num = idx + 1;
    const title = escapeHtml(step.title || step.rawTitle || `Step ${num}`);
    const desc = escapeHtml(step.description || '');
    const b64 = readStepImageBase64(guideDir, step.imagePath);
    const imgHtml = b64
      ? `<div class="step-media"><img src="data:image/png;base64,${b64}" alt="Step ${num}: ${title}"></div>`
      : '';
    return [
      `<section class="step">`,
      `  <div class="step-head"><span class="step-num">${num}</span><h2>${title}</h2></div>`,
      desc ? `  <p class="step-desc">${desc}</p>` : '',
      imgHtml ? `  ${imgHtml}` : '',
      `</section>`
    ].filter(Boolean).join('\n');
  }).join('\n');

  const summaryHtml = guide.summary
    ? `<p class="summary">${escapeHtml(guide.summary)}</p>`
    : '';
  const caseHtml = guide.caseId
    ? `<span>Case: ${escapeHtml(guide.caseId)}</span>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(guide.title || 'QuickCast Guide')}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px 56px;
      background: #f6f7f9;
      color: #181c24;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 15px;
      line-height: 1.55;
    }
    .doc {
      max-width: 860px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #dfe3ea;
      border-radius: 10px;
      padding: 32px 36px;
    }
    .doc-header {
      border-bottom: 1px solid #e5e8ef;
      padding-bottom: 18px;
      margin-bottom: 24px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 26px;
      line-height: 1.2;
      font-weight: 650;
      color: #11151d;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 13px;
      color: #5a6375;
    }
    .summary {
      margin: 14px 0 0;
      font-size: 15px;
      color: #2d3442;
    }
    .step {
      break-inside: avoid;
      page-break-inside: avoid;
      padding: 18px 0;
      border-bottom: 1px solid #eef0f5;
    }
    .step:last-child { border-bottom: none; }
    .step-head {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }
    .step-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 28px;
      height: 28px;
      border-radius: 999px;
      background: #1d2330;
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      flex-shrink: 0;
    }
    h2 {
      margin: 0;
      font-size: 17px;
      line-height: 1.3;
      font-weight: 600;
      color: #141923;
    }
    .step-desc {
      margin: 0 0 12px 40px;
      color: #343c4c;
    }
    .step-media {
      margin: 0 0 0 40px;
    }
    .step-media img {
      display: block;
      max-width: 100%;
      height: auto;
      border: 1px solid #dce1ea;
      border-radius: 6px;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .doc { border: none; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <article class="doc">
    <header class="doc-header">
      <h1>${escapeHtml(guide.title || 'QuickCast Guide')}</h1>
      <div class="meta">
        <span>Generated on ${escapeHtml(generatedOn)}</span>
        <span>${steps.length} ${steps.length === 1 ? 'step' : 'steps'}</span>
        ${caseHtml}
      </div>
      ${summaryHtml}
    </header>
    ${stepBlocks}
  </article>
</body>
</html>`;
}

function exportGuideHtml(guide, guideDir, outputPath) {
  const html = buildGuideHtml(guide, guideDir);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, 'utf8');
  return { outputPath, bytes: Buffer.byteLength(html, 'utf8') };
}

async function exportGuidePdf(guide, guideDir, outputPath, htmlToPdfRenderer) {
  if (typeof htmlToPdfRenderer !== 'function') {
    throw new Error('PDF renderer is unavailable.');
  }
  const html = buildGuideHtml(guide, guideDir);
  const pdfBuffer = await htmlToPdfRenderer(html);
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
    throw new Error('PDF generation produced an empty file.');
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, pdfBuffer);
  return { outputPath, bytes: pdfBuffer.length };
}

function exportGuideMarkdownZip(guide, guideDir, outputPath) {
  const steps = getExportSteps(guide);
  const lines = [
    `# ${guide.title || 'QuickCast Guide'}`,
    ''
  ];
  if (guide.summary) {
    lines.push(guide.summary, '');
  }
  const entries = [];

  steps.forEach((step, idx) => {
    const num = idx + 1;
    const title = step.title || step.rawTitle || `Step ${num}`;
    lines.push(`## ${num}. ${title}`, '');
    if (step.description) {
      lines.push(step.description, '');
    }
    if (step.imagePath && guideDir) {
      try {
        const abs = resolveContainedPath(guideDir, step.imagePath);
        if (fs.existsSync(abs)) {
          const assetName = `assets/step-${String(num).padStart(2, '0')}.png`;
          entries.push({ name: assetName, data: fs.readFileSync(abs) });
          lines.push(`![Step ${num}: ${title}](${assetName})`, '');
        }
      } catch {
        // Ignore invalid asset paths safely
      }
    }
  });

  const mdContent = lines.join('\n');
  entries.unshift({ name: 'guide.md', data: mdContent });
  const zipBuf = createZipBuffer(entries);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, zipBuf);
  return { outputPath, bytes: zipBuf.length };
}

function buildSkillMetadataDefaults(guide) {
  const steps = getExportSteps(guide);
  const title = guide.title || 'QuickCast Guide';
  const apps = Array.isArray(guide.sourceApps) && guide.sourceApps.length > 0
    ? guide.sourceApps
    : guide.sourceApp ? [guide.sourceApp] : [];
  const lastStep = steps[steps.length - 1];

  return {
    name: slugifyTitle(title),
    description: guide.summary || (steps[0] && (steps[0].description || steps[0].title)) || `Step-by-step procedure for ${title}.`,
    triggers: [title, ...apps.map((a) => `Task in ${a}`)].slice(0, 4),
    preconditions: apps.length > 0 ? [`Access to ${apps.join(', ')}`] : ['Required application is open and ready'],
    postconditions: lastStep ? [`Completed: ${lastStep.title || lastStep.rawTitle}`] : ['Workflow completed cleanly']
  };
}

function buildSkillMarkdown(guide, overrides = {}) {
  const defaults = buildSkillMetadataDefaults(guide);
  const meta = {
    name: slugifyTitle(overrides.name || defaults.name),
    description: String(overrides.description || defaults.description).trim(),
    triggers: Array.isArray(overrides.triggers) && overrides.triggers.length > 0 ? overrides.triggers : defaults.triggers,
    preconditions: Array.isArray(overrides.preconditions) && overrides.preconditions.length > 0 ? overrides.preconditions : defaults.preconditions,
    postconditions: Array.isArray(overrides.postconditions) && overrides.postconditions.length > 0 ? overrides.postconditions : defaults.postconditions
  };
  const steps = getExportSteps(guide);
  const yamlList = (arr) => arr.map((item) => `  - ${escapeYamlString(item)}`).join('\n');

  const lines = [
    '---',
    `name: ${escapeYamlString(meta.name)}`,
    `description: ${escapeYamlString(meta.description)}`,
    'triggers:',
    yamlList(meta.triggers),
    'preconditions:',
    yamlList(meta.preconditions),
    'postconditions:',
    yamlList(meta.postconditions),
    '---',
    '',
    `# ${guide.title || 'QuickCast Guide'}`,
    '',
    meta.description,
    '',
    '## Steps',
    ''
  ];

  steps.forEach((step, idx) => {
    const num = idx + 1;
    const title = step.title || step.rawTitle || `Step ${num}`;
    const desc = step.description ? ` — ${step.description}` : '';
    lines.push(`${num}. **${title}**${desc}`);
  });

  lines.push('', '## Verification', '');
  meta.postconditions.forEach((p) => {
    lines.push(`- Confirm: ${p}`);
  });
  lines.push('');

  return lines.join('\n');
}

function exportGuideSkillMd(guide, outputPath, overrides = {}) {
  const content = buildSkillMarkdown(guide, overrides);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, content, 'utf8');
  return { outputPath, bytes: Buffer.byteLength(content, 'utf8') };
}

module.exports = {
  buildGuideExportBaseName,
  buildGuideHtml,
  exportGuideHtml,
  exportGuidePdf,
  exportGuideMarkdownZip,
  buildSkillMetadataDefaults,
  buildSkillMarkdown,
  exportGuideSkillMd
};
