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

const docFiles = ['README.md', 'docs/DOCUMENTATION.md', 'docs/index.html'];
const expectedInstallers = [
  `QuickCast-${version}-universal.dmg`,
  `QuickCast-${version}-universal.zip`,
  `QuickCast-Setup-${version}.exe`,
  `QuickCast-Portable-${version}.exe`
];

const staleVersionRegex = /\bv?1\.(0|1|2)\.\d+\b/g;
const staleRepoRegex = /smedikon\/QuickCast_Mac\/releases/g;

const errors = [];

for (const relPath of docFiles) {
  const fullPath = path.join(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing documentation file: ${relPath}`);
    continue;
  }

  const content = fs.readFileSync(fullPath, 'utf8');
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    const staleMatches = (line.match(staleVersionRegex) || []).filter(
      (m) => m.replace(/^v/i, '') !== version
    );
    if (staleMatches.length > 0) {
      errors.push(`${relPath}:${lineNum} contains stale version (${staleMatches.join(', ')}) — expected ${version}`);
    }
    if (staleRepoRegex.test(line)) {
      errors.push(`${relPath}:${lineNum} contains stale smedikon/QuickCast_Mac/releases link`);
    }
    staleRepoRegex.lastIndex = 0;
  });

  for (const installer of expectedInstallers) {
    if (!content.includes(installer)) {
      errors.push(`${relPath} is missing v${version} installer filename: ${installer}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Docs version verification failed for v${version}:`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`[verify:docs] All documentation files match v${version} and include all 4 installers.`);
