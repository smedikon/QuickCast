'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { GuideStore } = require('../../src/main/guide/guide-store');
const { createZipBuffer } = require('../../src/main/guide/zip-writer');
const {
  buildGuideExportBaseName,
  buildGuideHtml,
  exportGuideHtml,
  exportGuidePdf,
  exportGuideMarkdownZip,
  buildSkillMetadataDefaults,
  buildSkillMarkdown,
  exportGuideSkillMd
} = require('../../src/main/guide/exporters');
const { encodePngRgba } = require('../../src/main/guide/image-ops');
const { createStepObject } = require('../../src/shared/guide-types');

function makePngBuffer() {
  const data = Buffer.alloc(16 * 16 * 4, 200);
  return encodePngRgba({ width: 16, height: 16, data });
}

test('zip-writer creates valid ZIP archive readable by python zipfile', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-zip-'));
  try {
    const zipPath = path.join(tmpDir, 'test.zip');
    const buf = createZipBuffer([
      { name: 'guide.md', data: '# Hello' },
      { name: 'assets/step-01.png', data: makePngBuffer() }
    ]);
    fs.writeFileSync(zipPath, buf);
    const pyOut = execFileSync('python3', [
      '-c',
      'import zipfile, sys; z = zipfile.ZipFile(sys.argv[1]); print(",".join(sorted(z.namelist()))); assert z.testzip() is None',
      zipPath
    ], { encoding: 'utf8' });
    assert.equal(pyOut.trim(), 'assets/step-01.png,guide.md');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('exporters: HTML, PDF, Markdown zip, and SKILL.md from Route A / edited guide state', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-exp-ud-'));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-exp-out-'));
  try {
    const store = new GuideStore(userDataDir);
    const g = store.createGuide({ title: 'Configure <SSO> & Login', caseId: 'CASE-77' });
    const imgPath = store.resolveAssetPath(g.id, 'assets/step-001.png');
    fs.writeFileSync(imgPath, makePngBuffer());

    const smartSteps = [
      createStepObject({
        id: 'step-001',
        index: 1,
        appName: 'Chrome',
        imagePath: 'assets/step-001.png',
        title: 'Open SSO Panel',
        description: 'Click "Single Sign-On" in Chrome.'
      }),
      createStepObject({
        id: 'manual-1',
        index: 2,
        type: 'manual',
        imagePath: null,
        title: 'Verify Token',
        description: 'Confirm the green checkmark appears.'
      })
    ];
    const guide = store.updateGuide(g.id, {
      sourceApp: 'Chrome',
      sourceApps: ['Chrome'],
      summary: 'Two-step SSO setup.',
      rawSteps: [smartSteps[0]],
      smartSteps,
      smartSource: { route: 'local', provider: 'local-heuristics', processedAt: new Date().toISOString() }
    });

    assert.equal(buildGuideExportBaseName(guide), 'CASE-77 - Configure -SSO- & Login');

    // 1. HTML export
    const htmlOut = path.join(outDir, `${buildGuideExportBaseName(guide)}.html`);
    exportGuideHtml(guide, store.getGuideDir(guide.id), htmlOut);
    const html = fs.readFileSync(htmlOut, 'utf8');
    assert.match(html, /Configure &lt;SSO&gt; &amp; Login/);
    assert.match(html, /Two-step SSO setup\./);
    assert.match(html, /Open SSO Panel/);
    assert.match(html, /Verify Token/);
    assert.match(html, /data:image\/png;base64,/);
    assert.doesNotMatch(html, /<script\b/i, 'HTML export must have zero <script> tags');
    assert.doesNotMatch(html, /https?:\/\//i, 'HTML export must have zero external references');

    // 2. Markdown zip export
    const zipOut = path.join(outDir, `${buildGuideExportBaseName(guide)}.zip`);
    exportGuideMarkdownZip(guide, store.getGuideDir(guide.id), zipOut);
    const verifyLinks = execFileSync('python3', [
      '-c',
      [
        'import zipfile, re, sys',
        'z = zipfile.ZipFile(sys.argv[1])',
        'names = set(z.namelist())',
        'md = z.read("guide.md").decode("utf-8")',
        'links = re.findall(r"!\\[[^\\]]*\\]\\(([^)]+)\\)", md)',
        'assert len(links) == 1',
        'assert all(l in names and len(z.read(l)) > 0 for l in links)'
      ].join('\n'),
      zipOut
    ], { encoding: 'utf8' });
    assert.equal(verifyLinks, '');

    // 3. SKILL.md export & YAML frontmatter validation
    const defaults = buildSkillMetadataDefaults(guide);
    assert.equal(defaults.name, 'configure-sso-login');
    assert.ok(defaults.triggers.length >= 1);
    const skillOut = path.join(outDir, `${buildGuideExportBaseName(guide)}-SKILL.md`);
    exportGuideSkillMd(guide, skillOut, { ...defaults, description: 'Custom skill description' });
    const skillMd = fs.readFileSync(skillOut, 'utf8');
    assert.match(skillMd, /^---\n[\s\S]*\n---\n/);
    assert.match(skillMd, /name: "configure-sso-login"/);
    assert.match(skillMd, /description: "Custom skill description"/);
    assert.match(skillMd, /triggers:/);
    assert.match(skillMd, /preconditions:/);
    assert.match(skillMd, /postconditions:/);
    assert.match(skillMd, /## Verification/);

    // 4. PDF export via renderer callback
    const pdfOut = path.join(outDir, `${buildGuideExportBaseName(guide)}.pdf`);
    await exportGuidePdf(guide, store.getGuideDir(guide.id), pdfOut, async (renderedHtml) => {
      assert.ok(renderedHtml.includes('Open SSO Panel'));
      return Buffer.from('%PDF-1.4\n%fake-pdf\n%%EOF');
    });
    assert.ok(fs.readFileSync(pdfOut).subarray(0, 5).toString('ascii') === '%PDF-');
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
