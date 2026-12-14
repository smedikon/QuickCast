'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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

const staleVersionRegex = /\bv?(?:1\.(?:0|1|2)|2\.\d+)\.\d+\b/g;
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
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const enlargeBtnMatch = cssNoComments.match(/\.img-enlarge-btn\s*\{([\s\S]*?)\}/);
  if (!enlargeBtnMatch) {
    errors.push('docs/site.css is missing .img-enlarge-btn rule for the visible "+" enlarge button');
  } else {
    const block = enlargeBtnMatch[1];
    if (/opacity\s*:\s*0\b/i.test(block) || /display\s*:\s*none\b/i.test(block) || /visibility\s*:\s*hidden\b/i.test(block)) {
      errors.push('docs/site.css .img-enlarge-btn must remain visible without hovering');
    }
  }
  const lbBodyBlocks = Array.from(cssNoComments.matchAll(/(?:^|[\s},])\.lightbox-body\s*\{([\s\S]*?)\}/g), (m) => m[1]);
  const lbBodyJoined = lbBodyBlocks.join('\n');
  if (
    lbBodyBlocks.length === 0 ||
    !/overflow\s*:\s*hidden\b/i.test(lbBodyJoined) ||
    /overflow(?:-[xy])?\s*:\s*(?:auto|scroll)\b/i.test(lbBodyJoined)
  ) {
    errors.push('docs/site.css .lightbox-body must use overflow: hidden (no scrollbars for lightbox images)');
  }
  const lbImgBlocks = Array.from(cssNoComments.matchAll(/(?:^|[\s},])\.lightbox-img\s*\{([\s\S]*?)\}/g), (m) => m[1]);
  const lbImgJoined = lbImgBlocks.join('\n');
  if (
    lbImgBlocks.length === 0 ||
    !/max-width\s*:\s*100%/i.test(lbImgJoined) ||
    !/max-height\s*:\s*100%/i.test(lbImgJoined) ||
    /max-width\s*:\s*none\b/i.test(lbImgJoined) ||
    /max-height\s*:\s*none\b/i.test(lbImgJoined) ||
    /flex-shrink\s*:\s*0\b/i.test(lbImgJoined)
  ) {
    errors.push(
      'docs/site.css .lightbox-img must fit inside the dialog (max-width: 100%; max-height: 100%; no max-width: none, max-height: none, or flex-shrink: 0)'
    );
  }
  const lbImgSvgBlocks = Array.from(cssNoComments.matchAll(/\.lightbox-img-svg\s*\{([\s\S]*?)\}/g), (m) => m[1]);
  if (lbImgSvgBlocks.some((block) => /min-width\s*:/i.test(block))) {
    errors.push('docs/site.css .lightbox-img-svg must not force min-width (SVGs must follow the same fit rule as raster images)');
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

// Guard: vendored vis-network@9.1.6 + no CDN vis-network scripts + iframe embed in guide-mode.html
const vendorVisPath = path.join(docsDir, 'assets', 'vendor', 'vis-network.min.js');
const expectedVisSha384 = 'Ux6phic9PEHJ38YtrijhkzyJ8yQlH8i/+buBR8s3mAZOJrP1gwyvAcIYl3GWtpX1';
if (!fs.existsSync(vendorVisPath)) {
  errors.push('Missing vendored vis-network library: docs/assets/vendor/vis-network.min.js');
} else {
  const actualSha384 = crypto.createHash('sha384').update(fs.readFileSync(vendorVisPath)).digest('base64');
  if (actualSha384 !== expectedVisSha384) {
    errors.push(
      `docs/assets/vendor/vis-network.min.js SHA-384 mismatch (got ${actualSha384}, expected ${expectedVisSha384} for vis-network@9.1.6)`
    );
  }
}

const graphHtmlFiles = [
  'docs/graphify-out/guide-mode-graph.html',
  'docs/graphify-out/graph.html'
];
const cdnVisRegex = /(?:https?:)?\/\/[^"'\s<>]*(?:unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com)[^"'\s<>]*vis-network/i;
const cdnVisScriptTagRegex = /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\/[^"']*(?:unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com)[^"']*vis-network[^"']*["'][^>]*>/i;
const externalScriptTagRegex = /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\/[^"']+["'][^>]*>/i;
const localVisScriptTagRegex = /<script\b[^>]*\bsrc\s*=\s*["']\.\.\/assets\/vendor\/vis-network\.min\.js["'][^>]*>/i;

for (const relPath of graphHtmlFiles) {
  const fullPath = path.join(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing interactive graph HTML file: ${relPath}`);
    continue;
  }
  const graphHtml = fs.readFileSync(fullPath, 'utf8');
  if (cdnVisScriptTagRegex.test(graphHtml) || cdnVisRegex.test(graphHtml)) {
    errors.push(
      `${relPath} contains a CDN script reference (unpkg/jsdelivr/cdnjs) for vis-network — run "node scripts/generate-guide-graph.js" to vendor locally`
    );
  }
  if (externalScriptTagRegex.test(graphHtml)) {
    errors.push(
      `${relPath} contains an external <script src="..."> URL — all graph scripts must be vendored locally`
    );
  }
  if (!localVisScriptTagRegex.test(graphHtml)) {
    errors.push(`${relPath} must load vendored ../assets/vendor/vis-network.min.js`);
  }
}

const guideModeHtmlPath = path.join(docsDir, 'guide-mode.html');
if (fs.existsSync(guideModeHtmlPath)) {
  const guideHtmlNoComments = fs.readFileSync(guideModeHtmlPath, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  if (!/<iframe\b[^>]*\bsrc\s*=\s*["'](?:\.\/)?graphify-out\/guide-mode-graph\.html["'][^>]*>/i.test(guideHtmlNoComments)) {
    errors.push('docs/guide-mode.html is missing the embedded <iframe src="./graphify-out/guide-mode-graph.html"> interactive graph');
  }
  if (!/\bsrc\s*=\s*["'](?:\.\/)?images\/guide-mode-graph\.png["']/i.test(guideHtmlNoComments)) {
    errors.push('docs/guide-mode.html is missing the static fallback poster image ./images/guide-mode-graph.png');
  }
}

// Guard: all version-bearing app, test, lockfile, CSS, diagram, and subgraph files match package.json version
const lockPath = path.join(rootDir, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (lock.version !== version) {
      errors.push(`package-lock.json top-level version is "${lock.version}", expected "${version}"`);
    }
    if (lock.packages && lock.packages[''] && lock.packages[''].version !== version) {
      errors.push(`package-lock.json packages[""].version is "${lock.packages[''].version}", expected "${version}"`);
    }
  } catch (err) {
    errors.push(`package-lock.json could not be parsed: ${err.message}`);
  }
}

const exactMarkerChecks = [
  { rel: 'src/renderer/index.html', needle: `QuickCast v${version}`, desc: `QuickCast v${version}` },
  { rel: 'src/renderer/styles.css', needle: `v${version}`, firstLineOnly: true, desc: `v${version} header` },
  { rel: 'src/main/updater.js', needle: `currentVersion = '${version}'`, desc: `currentVersion = '${version}'` },
  { rel: 'src/main/backend-helpers.js', needle: `currentVersion || '${version}'`, desc: `currentVersion || '${version}'` },
  { rel: 'src/renderer/app.js', needle: `version: '${version}'`, desc: `version: '${version}'` },
  { rel: 'test/unit/parity.test.js', needle: `'${version}'`, desc: `'${version}'` },
  { rel: 'docs/site.css', needle: `v${version}`, firstLineOnly: true, desc: `v${version} header` }
];

for (const chk of exactMarkerChecks) {
  const full = path.join(rootDir, chk.rel);
  if (!fs.existsSync(full)) {
    errors.push(`Missing version-bearing file: ${chk.rel}`);
    continue;
  }
  const raw = fs.readFileSync(full, 'utf8');
  const target = chk.firstLineOnly ? raw.split(/\r?\n/)[0] || '' : raw;
  if (!target.includes(chk.needle)) {
    errors.push(`${chk.rel} is missing expected version marker (${chk.desc})`);
  }
}

const appJsPath = path.join(rootDir, 'src/renderer/app.js');
if (fs.existsSync(appJsPath)) {
  const appJs = fs.readFileSync(appJsPath, 'utf8');
  const staleAppMatches = appJs.match(/\b(?:(?:state|boot)\.version\s*\|\|\s*|version:\s*)'2\.\d+\.\d+'/g) || [];
  for (const m of staleAppMatches) {
    if (!m.includes(`'${version}'`)) {
      errors.push(`src/renderer/app.js contains stale fallback version (${m}), expected '${version}'`);
    }
  }
}

const diagramFiles = [
  'docs/diagrams/architecture.svg',
  'docs/diagrams/architecture-dark.html',
  'docs/diagrams/workflow.svg',
  'docs/diagrams/workflow-dark.html',
  'docs/diagrams/guide-mode-workflow.svg'
];
for (const rel of diagramFiles) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) {
    errors.push(`Missing diagram file: ${rel}`);
    continue;
  }
  const text = fs.readFileSync(full, 'utf8');
  if (!text.includes(`v${version}`)) {
    errors.push(`${rel} is missing current version marker v${version}`);
  }
  const stale = (text.match(staleVersionRegex) || []).filter((m) => m.replace(/^v/i, '') !== version);
  if (stale.length > 0) {
    errors.push(`${rel} contains stale version (${stale.join(', ')}), expected ${version}`);
  }
}

const guideSubgraphPath = path.join(rootDir, 'docs/graphify-out/guide-mode-graph.html');
if (fs.existsSync(guideSubgraphPath)) {
  const sgHtml = fs.readFileSync(guideSubgraphPath, 'utf8');
  const titleMatch = sgHtml.match(/<title>([\s\S]*?)<\/title>/i);
  if (!titleMatch || !titleMatch[1].includes(`v${version}`)) {
    errors.push(`docs/graphify-out/guide-mode-graph.html <title> must include v${version} (run "node scripts/generate-guide-graph.js")`);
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
  `[verify:docs] All documentation files match v${version}, include all 4 installers, ${pagesWithImagesCount} Pages HTML page(s) pass the lightbox/"+" guard, and interactive graph vendoring + iframe checks pass.`
);
