'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const scanDirs = ['src', 'scripts', 'test'];

function collectJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      results.push(...collectJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

const errors = [];
let checked = 0;

try {
  JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  checked += 1;
} catch (err) {
  errors.push(`package.json: ${err.message}`);
}

for (const dirName of scanDirs) {
  for (const filePath of collectJsFiles(path.join(rootDir, dirName))) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const cleaned = source.startsWith('#!') ? source.replace(/^#![^\n]*\n/, '\n') : source;
    try {
      new vm.Script(cleaned, { filename: rel });
      checked += 1;
    } catch (err) {
      errors.push(`${rel}: ${err.message}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`[lint] Syntax check failed (${errors.length} error(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`[lint] Syntax check passed across ${checked} JS/JSON files.`);
