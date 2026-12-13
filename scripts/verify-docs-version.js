'use strict';

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;

if (!version) {
  console.error('package.json is missing a "version" field.');
  process.exit(1);
}

const fullInstallerDocFiles = ['README.md', 'docs/DOCUMENTATION.md', 'docs/index.html'];
const versionDocFiles = [
  'README.md',
  'docs/DOCUMENTATION.md',
  'docs/index.html',
  'docs/guide-mode.html',
  'GUIDE_MODE.md'
];
const expectedInstallers = [
  `QuickCast-${version}-universal.dmg`,
  `QuickCast-${version}-universal.zip`,
  `QuickCast-Setup-${version}.exe`,
  `QuickCast-Portable-${version}.exe`
];

const staleVersionRegex = /\bv?(?:1\.(?:0|1|2)|2\.0)\.\d+\b/g;
const installerVersionRegex = /QuickCast-(?:Setup-|Portable-)?(\d+\.\d+\.\d+)(?:-universal)?\.(?:dmg|zip|exe)/g;
const staleRepoRegex = /smedikon\/QuickCast_Mac\/releases/g;

const errors = [];

for (const relPath of versionDocFiles) {
  const fullPath = path.join(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing documentation file: ${relPath}`);
    continue;
  }

  const content = fs.readFileSync(fullPath, 'utf8');
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    const staleMatches = [];
    for (const match of line.matchAll(staleVersionRegex)) {
      const m = match[0];
      const norm = m.replace(/^v/i, '');
      if (norm === version) continue;
      if (norm === '1.2.5' && /\bsince\s+[`']?$/i.test(line.slice(0, match.index))) {
        continue;
      }
      staleMatches.push(m);
    }
    if (staleMatches.length > 0) {
      errors.push(`${relPath}:${lineNum} contains stale version (${staleMatches.join(', ')}) — expected ${version}`);
    }
    for (const match of line.matchAll(installerVersionRegex)) {
      if (match[1] !== version) {
        errors.push(`${relPath}:${lineNum} contains stale installer filename (${match[0]}) — expected ${version}`);
      }
    }
    if (staleRepoRegex.test(line)) {
      errors.push(`${relPath}:${lineNum} contains stale smedikon/QuickCast_Mac/releases link`);
    }
    staleRepoRegex.lastIndex = 0;
  });

  if (!content.includes(`v${version}`)) {
    errors.push(`${relPath} is missing current version marker v${version}`);
  }

  if (fullInstallerDocFiles.includes(relPath)) {
    for (const installer of expectedInstallers) {
      if (!content.includes(installer)) {
        errors.push(`${relPath} is missing v${version} installer filename: ${installer}`);
      }
    }
  } else if (relPath === 'docs/guide-mode.html') {
    const dmg = `QuickCast-${version}-universal.dmg`;
    if (!content.includes(dmg)) {
      errors.push(`${relPath} is missing v${version} installer filename: ${dmg}`);
    }
  }
}

function collectPagesHtmlFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (rel === 'docs/graphify-out') continue;
      results.push(...collectPagesHtmlFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      results.push({ full, rel });
    }
  }
  return results;
}

function extractContentImages(html) {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const matches = stripped.match(/<img\b[^>]*>/gi) || [];
  return matches.filter((tag) => {
    if (/\bid\s*=\s*["']lightboxImg["']/i.test(tag)) return false;
    if (/\bdata-no-lightbox\b/i.test(tag)) return false;
    if (/\baria-hidden\s*=\s*["']true["']/i.test(tag)) return false;
    if (/\brole\s*=\s*["']presentation["']/i.test(tag)) return false;
    if (/\bclass\s*=\s*["'][^"']*\bdecorative-icon\b[^"']*["']/i.test(tag)) return false;
    if (/\bsrc\s*=\s*["'][^"']*favicon[^"']*["']/i.test(tag)) return false;
    return true;
  });
}

const docsDir = path.join(rootDir, 'docs');
const siteCssPath = path.join(docsDir, 'site.css');
const lightboxJsPath = path.join(docsDir, 'lightbox.js');

if (!fs.existsSync(siteCssPath)) {
  errors.push('Missing docs/site.css');
} else {
  const css = fs.readFileSync(siteCssPath, 'utf8');
  const enlargeBtnMatch = css.match(/\.img-enlarge-btn\s*\{([\s\S]*?)\}/);
  if (!enlargeBtnMatch) {
    errors.push('docs/site.css is missing .img-enlarge-btn rule for the visible "+" enlarge button');
  } else {
    const block = enlargeBtnMatch[1];
    if (/opacity\s*:\s*0\b/i.test(block) || /display\s*:\s*none\b/i.test(block) || /visibility\s*:\s*hidden\b/i.test(block)) {
      errors.push('docs/site.css .img-enlarge-btn must remain visible without hovering');
    }
  }
  const lbBodyMatch = css.match(/\.lightbox-body\s*\{([\s\S]*?)\}/);
  if (!lbBodyMatch || !/overflow\s*:\s*auto\b/i.test(lbBodyMatch[1])) {
    errors.push('docs/site.css .lightbox-body must have overflow: auto for panning enlarged images');
  }
  const lbImgMatch = css.match(/\.lightbox-img\s*\{([\s\S]*?)\}/);
  if (!lbImgMatch || !/max-width\s*:\s*none\b/i.test(lbImgMatch[1]) || !/max-height\s*:\s*none\b/i.test(lbImgMatch[1])) {
    errors.push('docs/site.css .lightbox-img must allow native resolution (max-width: none; max-height: none)');
  }
}

if (!fs.existsSync(lightboxJsPath)) {
  errors.push('Missing docs/lightbox.js shared enlarge/lightbox handler');
} else {
  const lbJs = fs.readFileSync(lightboxJsPath, 'utf8');
  if (!lbJs.includes('shotLightbox') || !lbJs.includes('lightboxCloseBtn') || !lbJs.includes('Escape')) {
    errors.push('docs/lightbox.js must wire #shotLightbox, #lightboxCloseBtn, and Escape key close');
  }
  if (!lbJs.includes('querySelectorAll') || !lbJs.includes('img-enlarge-btn') || !lbJs.includes("'+'")) {
    errors.push('docs/lightbox.js must select content images by rule and inject visible "+" .img-enlarge-btn');
  }
}

const pagesHtmlFiles = fs.existsSync(docsDir) ? collectPagesHtmlFiles(docsDir) : [];
let pagesWithImagesCount = 0;

for (const { full, rel } of pagesHtmlFiles) {
  const html = fs.readFileSync(full, 'utf8');
  const contentImgs = extractContentImages(html);
  if (contentImgs.length === 0) continue;
  pagesWithImagesCount += 1;

  const requiredMarkup = ['id="shotLightbox"', 'id="lightboxImg"', 'id="lightboxCloseBtn"', 'lightbox-body'];
  for (const token of requiredMarkup) {
    if (!html.includes(token)) {
      errors.push(`${rel} has ${contentImgs.length} content image(s) but is missing lightbox markup (${token})`);
    }
  }
  if (!/href\s*=\s*["'](?:\.\/|\.\.\/)*site\.css["']/i.test(html)) {
    errors.push(`${rel} has content images but does not link shared site.css`);
  }
  if (!/<script\b[^>]*\bsrc\s*=\s*["'](?:\.\/|\.\.\/)*lightbox\.js["'][^>]*>/i.test(html)) {
    errors.push(`${rel} has ${contentImgs.length} content image(s) but does not load shared lightbox.js handler`);
  }

  for (const tag of contentImgs) {
    const ctrlMatch = tag.match(/\bdata-enlarge-control\s*=\s*["']([^"']+)["']/i);
    if (ctrlMatch && !html.includes(`id="${ctrlMatch[1]}"`)) {
      errors.push(`${rel} references data-enlarge-control="${ctrlMatch[1]}" but no element with that id exists`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Docs verification failed for v${version}:`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[verify:docs] All documentation files match v${version}, include all 4 installers, and ${pagesWithImagesCount} Pages HTML page(s) with content images pass the lightbox/"+" guard.`
);
