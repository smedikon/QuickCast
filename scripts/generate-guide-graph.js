'use strict';

/**
 * Generate the interactive Guide Mode subgraph page and static poster PNG from
 * `graphify-out/graph.json`, and vendor `vis-network` in `docs/graphify-out/graph.html`.
 *
 * Outputs:
 *   1. `docs/graphify-out/guide-mode-graph.html` — interactive vis-network (9.1.6)
 *      subgraph of the Guide Mode modules and their direct 1-hop QuickCast neighbors,
 *      reusing the Graphify HTML UI chrome with zoom/fit controls, pan, drag, search,
 *      community toggles, theme switcher, and click-to-inspect Node Info panel.
 *   2. `docs/graphify-out/graph.html` — post-processed copy of `graphify-out/graph.html`
 *      pointing at the local vendored `../assets/vendor/vis-network.min.js`.
 *      IMPORTANT: Because Graphify's generator re-emits the unpkg.com CDN script tag
 *      on every refresh (`graphify update .` / `graphify export html`), vendoring
 *      `docs/graphify-out/graph.html` is intentionally performed as a post-processing
 *      step by this script. Always re-run `node scripts/generate-guide-graph.js` after
 *      any Graphify refresh.
 *   3. `docs/images/guide-mode-graph.png` — static 2x fallback/poster snapshot
 *      regenerated from the same refreshed `graphify-out/graph.json` data.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const PKG_PATH = path.join(ROOT_DIR, 'package.json');
const GRAPH_JSON_PATH = path.join(ROOT_DIR, 'graphify-out', 'graph.json');
const SOURCE_FULL_GRAPH_HTML = path.join(ROOT_DIR, 'graphify-out', 'graph.html');
const DOCS_FULL_GRAPH_HTML = path.join(ROOT_DIR, 'docs', 'graphify-out', 'graph.html');
const DOCS_SUBGRAPH_HTML = path.join(ROOT_DIR, 'docs', 'graphify-out', 'guide-mode-graph.html');
const DOCS_POSTER_PNG = path.join(ROOT_DIR, 'docs', 'images', 'guide-mode-graph.png');
const VENDOR_VIS_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'vendor', 'vis-network.min.js');

const VIS_VERSION = '9.1.6';
const VIS_EXPECTED_SHA384 = 'Ux6phic9PEHJ38YtrijhkzyJ8yQlH8i/+buBR8s3mAZOJrP1gwyvAcIYl3GWtpX1';
const LOCAL_VIS_REL_SRC = '../assets/vendor/vis-network.min.js';

const CDN_SCRIPT_BLOCK_REGEX =
  /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\/(?:[^"']*?(?:unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com)[^"']*?)vis-network[^"']*["'][^>]*>\s*<\/script>/gi;
const ANY_CDN_VIS_REGEX =
  /(?:https?:)?\/\/[^"'\s<>]*(?:unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com)[^"'\s<>]*vis-network/i;

// Direct 1-hop QuickCast integration neighbors (AST + Electron IPC / native helper / renderer shell)
// matching the canonical Guide Mode module subgraph scope.
const RUNTIME_NEIGHBOR_FILES = [
  'native/macos/quickcast-mac-helper.swift',
  'src/main/platform/darwin.js',
  'src/main/platform/win32.js',
  'src/main/platform/index.js',
  'src/main/store.js',
  'src/main/main.js',
  'src/main/backend-helpers.js',
  'src/preload/main-preload.js',
  'src/renderer/app.js',
  'src/renderer/controlbar.js',
  'src/renderer/index.html',
];

// Documented runtime / IPC / script-load edges not visible to static CommonJS AST analysis.
const RUNTIME_BRIDGE_EDGES = [
  { from: 'src/main/main.js', to: 'src/preload/main-preload.js', label: 'Electron IPC bridge' },
  { from: 'src/preload/main-preload.js', to: 'src/renderer/guide-editor.js', label: 'window.quickcast IPC' },
  { from: 'src/preload/main-preload.js', to: 'src/renderer/app.js', label: 'window.quickcast IPC' },
  { from: 'src/preload/main-preload.js', to: 'src/renderer/controlbar.js', label: 'window.quickcast IPC' },
  { from: 'src/renderer/index.html', to: 'src/renderer/guide-editor.js', label: 'loads script' },
  { from: 'src/renderer/index.html', to: 'src/renderer/app.js', label: 'loads script' },
  { from: 'src/renderer/app.js', to: 'src/renderer/guide-editor.js', label: 'mounts GuideModeController' },
  { from: 'src/main/guide/capture-source.js', to: 'src/main/platform/index.js', label: 'click monitor & context' },
  { from: 'src/main/platform/darwin.js', to: 'native/macos/quickcast-mac-helper.swift', label: 'spawns native helper' },
];

const LAYER_ORDER = [
  {
    id: 'platform-capture',
    title: 'PLATFORM & CAPTURE',
    label: 'Platform & Capture',
    files: [
      'native/macos/quickcast-mac-helper.swift',
      'src/main/platform/darwin.js',
      'src/main/platform/win32.js',
      'src/main/platform/index.js',
      'src/main/guide/capture-source.js',
      'src/main/guide/capture-session.js',
      'src/main/guide/image-ops.js',
    ],
  },
  {
    id: 'data-security',
    title: 'DATA, SECURITY & SEAM',
    label: 'Data, Security & Seam',
    files: [
      'src/shared/guide-types.js',
      'src/main/guide/guide-store.js',
      'src/main/guide/secret-store.js',
      'src/main/guide/entitlements.js',
      'src/main/guide/transcription-provider.js',
      'src/main/store.js',
    ],
  },
  {
    id: 'smart-exports',
    title: 'SMART STEPS & EXPORTS',
    label: 'Smart Steps & Exports',
    files: [
      'src/main/guide/smart-provider.js',
      'src/main/guide/smart-schema.js',
      'src/main/guide/route-local.js',
      'src/main/guide/route-prompt.js',
      'src/main/guide/route-api.js',
      'src/main/guide/ai-providers.js',
      'src/main/guide/exporters.js',
      'src/main/guide/zip-writer.js',
    ],
  },
  {
    id: 'shell-renderer',
    title: 'APP SHELL & RENDERER',
    label: 'App Shell & Renderer',
    files: [
      'src/main/main.js',
      'src/main/backend-helpers.js',
      'src/preload/main-preload.js',
      'src/renderer/guide-editor.js',
      'src/renderer/app.js',
      'src/renderer/controlbar.js',
      'src/renderer/index.html',
    ],
  },
];

function isGuideModule(filePath) {
  if (!filePath) return false;
  return (
    filePath.startsWith('src/main/guide/') ||
    filePath === 'src/shared/guide-types.js' ||
    filePath === 'src/renderer/guide-editor.js'
  );
}

function isRuntimeCodeFile(filePath) {
  if (!filePath) return false;
  return filePath.startsWith('src/') || filePath.startsWith('native/');
}

function verifyVendoredVisNetwork() {
  if (!fs.existsSync(VENDOR_VIS_PATH)) {
    throw new Error(
      `Missing vendored vis-network@${VIS_VERSION} at ${path.relative(ROOT_DIR, VENDOR_VIS_PATH)}`
    );
  }
  const buf = fs.readFileSync(VENDOR_VIS_PATH);
  const actualSha384 = crypto.createHash('sha384').update(buf).digest('base64');
  if (actualSha384 !== VIS_EXPECTED_SHA384) {
    throw new Error(
      `Vendored vis-network SHA-384 mismatch: expected ${VIS_EXPECTED_SHA384}, got ${actualSha384}`
    );
  }
  return { bytes: buf.length, sha384: actualSha384 };
}

function safeJsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getLayerMeta(filePath) {
  for (let colIdx = 0; colIdx < LAYER_ORDER.length; colIdx++) {
    const layer = LAYER_ORDER[colIdx];
    const rowIdx = layer.files.indexOf(filePath);
    if (rowIdx !== -1) {
      return { colIdx, rowIdx, layerId: layer.id, layerTitle: layer.title, layerLabel: layer.label };
    }
  }
  if (filePath.startsWith('src/main/guide/')) {
    return { colIdx: 2, rowIdx: 99, layerId: 'smart-exports', layerTitle: 'SMART STEPS & EXPORTS', layerLabel: 'Smart Steps & Exports' };
  }
  if (filePath.startsWith('src/renderer/') || filePath.startsWith('src/preload/')) {
    return { colIdx: 3, rowIdx: 99, layerId: 'shell-renderer', layerTitle: 'APP SHELL & RENDERER', layerLabel: 'App Shell & Renderer' };
  }
  return { colIdx: 0, rowIdx: 99, layerId: 'platform-capture', layerTitle: 'PLATFORM & CAPTURE', layerLabel: 'Platform & Capture' };
}

function buildSubgraphData(graph) {
  const nodeById = new Map();
  const symbolsByFile = new Map();
  const symbolDegree = new Map();

  for (const n of graph.nodes) {
    nodeById.set(n.id, n);
    if (!n.source_file) continue;
    if (!symbolsByFile.has(n.source_file)) symbolsByFile.set(n.source_file, []);
    symbolsByFile.get(n.source_file).push(n);
  }

  for (const l of graph.links) {
    symbolDegree.set(l.source, (symbolDegree.get(l.source) || 0) + 1);
    symbolDegree.set(l.target, (symbolDegree.get(l.target) || 0) + 1);
  }

  const guideFiles = new Set();
  for (const file of symbolsByFile.keys()) {
    if (isGuideModule(file)) guideFiles.add(file);
  }

  const neighborFiles = new Set();
  for (const l of graph.links) {
    const s = nodeById.get(l.source);
    const t = nodeById.get(l.target);
    if (!s || !t || !s.source_file || !t.source_file || s.source_file === t.source_file) continue;
    const sg = guideFiles.has(s.source_file);
    const tg = guideFiles.has(t.source_file);
    if (sg && !tg && isRuntimeCodeFile(t.source_file)) neighborFiles.add(t.source_file);
    if (tg && !sg && isRuntimeCodeFile(s.source_file)) neighborFiles.add(s.source_file);
  }

  for (const f of RUNTIME_NEIGHBOR_FILES) {
    if (symbolsByFile.has(f) && !guideFiles.has(f)) {
      neighborFiles.add(f);
    }
  }

  const selectedFiles = new Set([...guideFiles, ...neighborFiles]);

  // Aggregate AST cross-module edges from graphify-out/graph.json
  const astEdgeMap = new Map();
  let guideTouchingAstPairs = 0;

  for (const l of graph.links) {
    const s = nodeById.get(l.source);
    const t = nodeById.get(l.target);
    if (!s || !t || !s.source_file || !t.source_file || s.source_file === t.source_file) continue;
    if (!selectedFiles.has(s.source_file) || !selectedFiles.has(t.source_file)) continue;

    const pairKey = [s.source_file, t.source_file].sort().join('||');
    if (!astEdgeMap.has(pairKey)) {
      astEdgeMap.set(pairKey, {
        from: s.source_file,
        to: t.source_file,
        count: 0,
        relations: new Set(),
        touchesGuide: guideFiles.has(s.source_file) || guideFiles.has(t.source_file),
      });
    }
    const entry = astEdgeMap.get(pairKey);
    entry.count += 1;
    if (l.relation) entry.relations.add(l.relation);
  }

  const edges = [];
  const existingPairs = new Set();

  for (const [pairKey, info] of astEdgeMap.entries()) {
    existingPairs.add(pairKey);
    if (info.touchesGuide) guideTouchingAstPairs += 1;
    const relList = [...info.relations].sort().join(', ');
    const width = Math.min(4.2, Math.max(1.2, 1 + Math.log2(info.count + 1) * 0.85));
    edges.push({
      from: info.from,
      to: info.to,
      kind: 'ast',
      dashes: false,
      width: Number(width.toFixed(2)),
      color: info.touchesGuide
        ? { color: 'rgba(242, 142, 43, 0.58)', highlight: '#F5B041', hover: '#F5B041' }
        : { color: 'rgba(78, 121, 167, 0.50)', highlight: '#76B2F5', hover: '#76B2F5' },
      title: `AST: ${relList || 'references'} (${info.count} symbol ${info.count === 1 ? 'link' : 'links'})`,
      astCount: info.count,
      relations: relList,
    });
  }

  let runtimeEdgeCount = 0;
  for (const bridge of RUNTIME_BRIDGE_EDGES) {
    if (!selectedFiles.has(bridge.from) || !selectedFiles.has(bridge.to)) continue;
    const pairKey = [bridge.from, bridge.to].sort().join('||');
    if (existingPairs.has(pairKey)) continue;
    existingPairs.add(pairKey);
    runtimeEdgeCount += 1;
    edges.push({
      from: bridge.from,
      to: bridge.to,
      kind: 'runtime',
      dashes: [6, 5],
      width: 1.4,
      color: { color: 'rgba(138, 164, 196, 0.48)', highlight: '#76B2F5', hover: '#76B2F5' },
      title: `Runtime / IPC: ${bridge.label}`,
      astCount: 0,
      relations: bridge.label,
    });
  }

  const degreeByFile = new Map();
  for (const e of edges) {
    degreeByFile.set(e.from, (degreeByFile.get(e.from) || 0) + 1);
    degreeByFile.set(e.to, (degreeByFile.get(e.to) || 0) + 1);
  }

  const orderedFiles = [...selectedFiles].sort((a, b) => {
    const la = getLayerMeta(a);
    const lb = getLayerMeta(b);
    if (la.colIdx !== lb.colIdx) return la.colIdx - lb.colIdx;
    if (la.rowIdx !== lb.rowIdx) return la.rowIdx - lb.rowIdx;
    return a.localeCompare(b);
  });

  // Compute clean initial grid positions by architectural column so initial render is well-structured
  const colGroups = [[], [], [], []];
  for (const file of orderedFiles) {
    const meta = getLayerMeta(file);
    colGroups[meta.colIdx].push(file);
  }

  const nodes = [];
  let totalSymbols = 0;

  for (const file of orderedFiles) {
    const meta = getLayerMeta(file);
    const colList = colGroups[meta.colIdx];
    const idxInCol = colList.indexOf(file);
    const guide = guideFiles.has(file);
    const syms = (symbolsByFile.get(file) || []).slice().sort((a, b) => {
      return (symbolDegree.get(b.id) || 0) - (symbolDegree.get(a.id) || 0);
    });
    totalSymbols += syms.length;
    const topSymbols = syms.slice(0, 12).map((s) => s.label);
    const allSymbolNames = syms.map((s) => s.label);
    const degree = degreeByFile.get(file) || 0;
    const basename = path.basename(file);
    const dir = path.dirname(file);

    const x = (meta.colIdx - 1.5) * 280;
    const y = (idxInCol - (colList.length - 1) / 2) * 98;
    const size = Number(Math.min(28, Math.max(15, 13.5 + Math.sqrt(syms.length) * 1.85)).toFixed(1));

    const bgColor = guide ? '#F28E2B' : '#4E79A7';
    const borderColor = guide ? '#F5B041' : '#76B2F5';

    nodes.push({
      id: file,
      label: basename,
      dir,
      source_file: file,
      file_type: 'module',
      role: guide ? 'guide' : 'neighbor',
      community: guide ? 0 : 1,
      community_name: guide ? 'Guide Mode Modules' : '1-Hop QuickCast Neighbors',
      layer: meta.layerLabel,
      layer_id: meta.layerId,
      symbol_count: syms.length,
      top_symbols: topSymbols,
      search_index: `${basename} ${file} ${meta.layerLabel} ${allSymbolNames.join(' ')}`.toLowerCase(),
      degree,
      size,
      x: Math.round(x),
      y: Math.round(y),
      color: {
        background: bgColor,
        border: borderColor,
        highlight: { background: '#ffffff', border: bgColor },
        hover: { background: borderColor, border: '#ffffff' },
      },
      font: { size: 13, color: '#ffffff', face: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
      title: `${basename} (${dir}) — ${syms.length} symbols · ${degree} connections`,
    });
  }

  const legend = [
    { cid: 0, label: 'Guide Mode Modules', color: '#F28E2B', count: guideFiles.size },
    { cid: 1, label: '1-Hop QuickCast Neighbors', color: '#4E79A7', count: neighborFiles.size },
  ];

  return {
    nodes,
    edges,
    legend,
    stats: {
      moduleCount: nodes.length,
      guideCount: guideFiles.size,
      neighborCount: neighborFiles.size,
      edgeCount: edges.length,
      astEdgeCount: astEdgeMap.size,
      guideTouchingAstEdges: guideTouchingAstPairs,
      runtimeEdgeCount,
      totalSymbols,
    },
  };
}

function renderSubgraphHtml(subgraph, version) {
  const { nodes, edges, legend, stats } = subgraph;
  const statsText = `${stats.moduleCount} modules &middot; ${stats.edgeCount} edges (${stats.astEdgeCount} AST, ${stats.runtimeEdgeCount} IPC/runtime) &middot; ${stats.totalSymbols} symbols`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>graphify - QuickCast v${escapeXml(version)} Guide Mode Module Subgraph</title>
<script src="${LOCAL_VIS_REL_SRC}"></script>
<style>
  :root {
    --bg: #0f0f1a; --panel: #1a1a2e; --border: #2a2a4e; --input-border: #3a3a5e;
    --text: #e0e0e0; --text-2: #aaa; --text-3: #ccc; --muted: #777; --count: #888;
    --neighbor-border: #333; --node-label: #ffffff; --chip-bg: #242442;
  }
  [data-theme="light"] {
    --bg: #ffffff; --panel: #f8f9fa; --border: #d9dee5; --input-border: #c3cad4;
    --text: #222222; --text-2: #555555; --text-3: #333333; --muted: #777777; --count: #666666;
    --neighbor-border: #ccc; --node-label: #222222; --chip-bg: #e9edf3;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; display: flex; height: 100vh; overflow: hidden; }
  #graph-stage { position: relative; flex: 1; min-width: 0; height: 100%; }
  #graph { width: 100%; height: 100%; }
  #canvas-toolbar {
    position: absolute; bottom: 12px; left: 12px; z-index: 10;
    display: flex; align-items: center; gap: 6px;
    background: var(--panel); border: 1px solid var(--border);
    border-radius: 8px; padding: 5px 7px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
  }
  #canvas-toolbar button {
    background: var(--bg); color: var(--text); border: 1px solid var(--input-border);
    border-radius: 5px; padding: 4px 9px; font-size: 12px; font-weight: 600;
    cursor: pointer; line-height: 1.2; min-width: 28px;
  }
  #canvas-toolbar button:hover { border-color: #4E79A7; background: var(--border); }
  #canvas-toolbar .toolbar-hint {
    font-size: 11px; color: var(--text-2); padding: 0 4px; white-space: nowrap;
  }
  #sidebar { width: 296px; flex-shrink: 0; background: var(--panel); border-left: 1px solid var(--border); display: flex; flex-direction: column; overflow: hidden; }
  #theme-wrap { display: flex; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--border); }
  #theme-wrap button { flex: 1; background: var(--bg); color: var(--text-2); border: 1px solid var(--input-border); border-radius: 4px; padding: 3px 0; font-size: 11px; cursor: pointer; }
  #theme-wrap button:hover { color: var(--text); }
  #theme-wrap button[aria-pressed="true"] { background: #4E79A7; border-color: #4E79A7; color: #fff; }
  #search-wrap { padding: 12px; border-bottom: 1px solid var(--border); }
  #search-row { display: flex; gap: 6px; align-items: center; }
  #search { width: 100%; background: var(--bg); border: 1px solid var(--input-border); color: var(--text); padding: 7px 10px; border-radius: 6px; font-size: 13px; outline: none; }
  #search:focus { border-color: #4E79A7; }
  #search-clear {
    display: none; background: var(--bg); color: var(--text-2); border: 1px solid var(--input-border);
    border-radius: 5px; padding: 5px 8px; font-size: 11px; cursor: pointer; flex-shrink: 0;
  }
  #search-clear:hover { color: var(--text); border-color: #4E79A7; }
  #search-results { max-height: 132px; overflow-y: auto; padding: 4px 0 0; display: none; }
  .search-item { padding: 5px 8px; cursor: pointer; border-radius: 4px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .search-item:hover { background: var(--border); }
  .search-item small { color: var(--text-2); margin-left: 6px; font-size: 10px; }
  #info-panel { padding: 12px 14px; border-bottom: 1px solid var(--border); flex: 1; overflow-y: auto; min-height: 100px; }
  #info-panel h3 { font-size: 12px; color: var(--text-2); margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.05em; }
  #info-content { font-size: 12.5px; color: var(--text-3); line-height: 1.55; }
  #info-content .field { margin-bottom: 5px; word-break: break-word; }
  #info-content .field b { color: var(--text); }
  #info-content .empty { color: var(--muted); font-style: italic; }
  .role-badge {
    display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 600;
    letter-spacing: 0.03em; vertical-align: middle; margin-left: 6px;
  }
  .role-badge.guide { background: rgba(242, 142, 43, 0.2); color: #F5B041; border: 1px solid rgba(242, 142, 43, 0.5); }
  .role-badge.neighbor { background: rgba(78, 121, 167, 0.22); color: #76B2F5; border: 1px solid rgba(78, 121, 167, 0.55); }
  [data-theme="light"] .role-badge.guide { color: #9c5207; }
  [data-theme="light"] .role-badge.neighbor { color: #245282; }
  .symbol-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
  .symbol-chip {
    background: var(--chip-bg); color: var(--text-3); font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10.5px; padding: 2px 6px; border-radius: 4px; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
  }
  .neighbor-link { display: block; padding: 3px 7px; margin: 2px 0; border-radius: 3px; cursor: pointer; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-left: 3px solid var(--neighbor-border); }
  .neighbor-link:hover { background: var(--border); }
  #neighbors-list { max-height: 150px; overflow-y: auto; margin-top: 4px; }
  #legend-wrap { padding: 12px 14px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
  #legend-wrap h3 { font-size: 12px; color: var(--text-2); margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.05em; }
  #legend-controls { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
  #legend-controls label { display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: var(--text-2); user-select: none; }
  #legend-controls label:hover { color: var(--text); }
  .legend-item { display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer; border-radius: 4px; font-size: 12px; }
  .legend-item:hover { background: var(--border); padding-left: 4px; }
  .legend-item.dimmed { opacity: 0.35; }
  .legend-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; }
  .legend-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .legend-count { color: var(--count); font-size: 11px; }
  .legend-cb, #select-all-cb { appearance: none; -webkit-appearance: none; width: 14px; height: 14px; border: 1.5px solid var(--input-border); border-radius: 3px; background: var(--bg); cursor: pointer; position: relative; flex-shrink: 0; }
  .legend-cb:checked, #select-all-cb:checked { background: #4E79A7; border-color: #4E79A7; }
  .legend-cb:checked::after, #select-all-cb:checked::after { content: ''; position: absolute; left: 3.5px; top: 1px; width: 4px; height: 7px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
  #select-all-cb:indeterminate { background: #4E79A7; border-color: #4E79A7; }
  #select-all-cb:indeterminate::after { content: ''; position: absolute; left: 2px; top: 5px; width: 8px; height: 2px; background: #fff; border: none; transform: none; }
  .edge-key { margin-top: 8px; font-size: 11px; color: var(--text-2); display: flex; gap: 12px; flex-wrap: wrap; }
  .edge-key span { display: inline-flex; align-items: center; gap: 5px; }
  .edge-sample-solid { display: inline-block; width: 16px; border-top: 2px solid #F28E2B; }
  .edge-sample-dashed { display: inline-block; width: 16px; border-top: 2px dashed #76B2F5; }
  #stats { padding: 9px 14px; font-size: 11px; color: var(--muted); flex-shrink: 0; }
  @media (max-width: 720px) {
    body { flex-direction: column; }
    #graph-stage { height: 52%; flex: none; }
    #sidebar { width: 100%; height: 48%; border-left: 0; border-top: 1px solid var(--border); overflow-y: auto; }
    #info-panel { flex: 0 0 auto; min-height: 92px; overflow-y: visible; }
    #neighbors-list { max-height: 120px; }
    #canvas-toolbar .toolbar-hint { display: none; }
  }
</style>
<script id="graphify-theme-init">
(function () {
  var pref = null;
  try { pref = localStorage.getItem('graphify-theme'); } catch (e) {}
  var t = pref === 'light' ? 'light'
    : pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light'
    : 'dark';
  document.documentElement.setAttribute('data-theme', t);
})();
</script>
</head>
<body>
<div id="graph-stage">
  <div id="canvas-toolbar" role="toolbar" aria-label="Graph zoom and view controls">
    <button type="button" id="zoom-in" title="Zoom in" aria-label="Zoom in">+</button>
    <button type="button" id="zoom-out" title="Zoom out" aria-label="Zoom out">&minus;</button>
    <button type="button" id="zoom-fit" title="Fit graph to view" aria-label="Fit graph to view">Fit</button>
    <span class="toolbar-hint">Drag nodes &middot; Scroll to zoom &middot; Click to inspect</span>
  </div>
  <div id="graph"></div>
</div>
<div id="sidebar">
  <div id="theme-wrap" role="group" aria-label="Theme">
    <button type="button" data-theme-choice="light">Light</button>
    <button type="button" data-theme-choice="dark">Dark</button>
    <button type="button" data-theme-choice="system">System</button>
  </div>
  <div id="search-wrap">
    <div id="search-row">
      <input id="search" type="text" placeholder="Search modules or symbols..." autocomplete="off" aria-label="Search modules or symbols">
      <button type="button" id="search-clear" title="Clear search">Clear</button>
    </div>
    <div id="search-results" role="listbox" aria-label="Matching modules"></div>
  </div>
  <div id="info-panel">
    <h3>Node Info</h3>
    <div id="info-content"><span class="empty">Click a module node to inspect its source path, symbols, and connections.</span></div>
  </div>
  <div id="legend-wrap">
    <h3>Groups</h3>
    <div id="legend-controls">
      <label><input type="checkbox" id="select-all-cb" checked onchange="toggleAllCommunities(!this.checked)">Select All</label>
    </div>
    <div id="legend"></div>
    <div class="edge-key">
      <span><i class="edge-sample-solid"></i>AST import/call</span>
      <span><i class="edge-sample-dashed"></i>IPC / runtime</span>
    </div>
  </div>
  <div id="stats">${statsText}</div>
</div>
<script>
const RAW_NODES = ${safeJsonForScript(nodes)};
const RAW_EDGES = ${safeJsonForScript(edges)};
const LEGEND = ${safeJsonForScript(legend)};

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const nodesDS = new vis.DataSet(RAW_NODES.map(n => ({
  id: n.id,
  label: n.label,
  color: n.color,
  size: n.size,
  font: Object.assign({}, n.font),
  title: n.title,
  x: n.x,
  y: n.y,
  community: n.community,
  community_name: n.community_name,
  role: n.role,
  layer: n.layer,
  source_file: n.source_file,
  file_type: n.file_type,
  symbol_count: n.symbol_count,
  top_symbols: n.top_symbols,
  degree: n.degree,
})));

const edgesDS = new vis.DataSet(RAW_EDGES.map((e, i) => ({
  id: i,
  from: e.from,
  to: e.to,
  label: '',
  title: e.title,
  dashes: e.dashes,
  width: e.width,
  color: e.color,
  kind: e.kind,
  arrows: { to: { enabled: true, scaleFactor: 0.45 } },
})));

const container = document.getElementById('graph');
const network = new vis.Network(container, { nodes: nodesDS, edges: edgesDS }, {
  physics: {
    enabled: true,
    solver: 'forceAtlas2Based',
    forceAtlas2Based: {
      gravitationalConstant: -75,
      centralGravity: 0.008,
      springLength: 145,
      springConstant: 0.05,
      damping: 0.45,
      avoidOverlap: 0.9,
    },
    stabilization: { iterations: 110, fit: true },
  },
  interaction: {
    hover: true,
    tooltipDelay: 120,
    dragNodes: true,
    dragView: true,
    zoomView: true,
    hideEdgesOnDrag: false,
    navigationButtons: false,
    keyboard: false,
  },
  nodes: { shape: 'dot', borderWidth: 2 },
  edges: { smooth: { type: 'continuous', roundness: 0.18 }, selectionWidth: 2.5 },
});

function fitWithPadding(animate) {
  network.fit({ animation: false });
  const scale = network.getScale();
  const pos = network.getViewPosition();
  network.moveTo({
    position: { x: pos.x, y: pos.y + 18 },
    scale: scale * 0.92,
    animation: animate ? { duration: 240, easingFunction: 'easeInOutQuad' } : false,
  });
}

network.once('stabilizationIterationsDone', () => {
  network.setOptions({ physics: { enabled: false } });
  fitWithPadding(false);
});

// Zoom & fit toolbar buttons
document.getElementById('zoom-in').addEventListener('click', () => {
  const scale = network.getScale();
  network.moveTo({ scale: Math.min(scale * 1.28, 4), animation: { duration: 180, easingFunction: 'easeInOutQuad' } });
});
document.getElementById('zoom-out').addEventListener('click', () => {
  const scale = network.getScale();
  network.moveTo({ scale: Math.max(scale / 1.28, 0.2), animation: { duration: 180, easingFunction: 'easeInOutQuad' } });
});
document.getElementById('zoom-fit').addEventListener('click', () => {
  fitWithPadding(true);
});

// Theme toggle (Graphify pattern: Light / Dark / System persisted in localStorage)
const THEME_KEY = 'graphify-theme';
const themeMQ = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
let themeLabelColor = '#ffffff';
function themePref() {
  let p = null;
  try { p = localStorage.getItem(THEME_KEY); } catch (e) {}
  return (p === 'light' || p === 'dark' || p === 'system') ? p : null;
}
function applyTheme(pref) {
  const t = pref === 'light' ? 'light' : (pref === 'system' && themeMQ && themeMQ.matches) ? 'light' : 'dark';
  const root = document.documentElement;
  if (!root) return;
  root.setAttribute('data-theme', t);
  document.querySelectorAll('[data-theme-choice]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.themeChoice === (pref || 'dark')));
  });
  const labelColor = getComputedStyle(root).getPropertyValue('--node-label').trim();
  if (labelColor && labelColor !== themeLabelColor) {
    themeLabelColor = labelColor;
    nodesDS.update(nodesDS.get().map(n => ({ id: n.id, font: Object.assign({}, n.font, { color: labelColor }) })));
  }
}
document.querySelectorAll('[data-theme-choice]').forEach(b => {
  b.addEventListener('click', () => {
    const pref = b.dataset.themeChoice;
    try { localStorage.setItem(THEME_KEY, pref); } catch (e) {}
    applyTheme(pref);
  });
});
if (themeMQ) {
  const onSchemeChange = () => { if (themePref() === 'system') applyTheme('system'); };
  if (themeMQ.addEventListener) themeMQ.addEventListener('change', onSchemeChange);
  else if (themeMQ.addListener) themeMQ.addListener(onSchemeChange);
}
applyTheme(themePref());

function showInfo(nodeId) {
  const n = nodesDS.get(nodeId);
  if (!n) return;
  const neighborIds = network.getConnectedNodes(nodeId);
  const neighborItems = neighborIds.map(nid => {
    const nb = nodesDS.get(nid);
    const color = nb && nb.color && nb.color.background ? nb.color.background : '#555';
    return '<span class="neighbor-link" style="border-left-color:' + esc(color) + '" data-nid="' + esc(nid) + '">' + esc(nb ? nb.label : nid) + '</span>';
  }).join('');
  const badgeClass = n.role === 'guide' ? 'guide' : 'neighbor';
  const badgeText = n.role === 'guide' ? 'GUIDE' : 'NEIGHBOR';
  let html = '<div class="field"><b>' + esc(n.label) + '</b><span class="role-badge ' + badgeClass + '">' + badgeText + '</span></div>';
  html += '<div class="field">Group: ' + esc(n.community_name || '') + '</div>';
  html += '<div class="field">Layer: ' + esc(n.layer || '') + '</div>';
  html += '<div class="field">Source: <code>' + esc(n.source_file || '-') + '</code></div>';
  html += '<div class="field">AST Symbols: ' + esc(n.symbol_count) + ' &middot; Connections: ' + esc(neighborIds.length) + '</div>';
  if (Array.isArray(n.top_symbols) && n.top_symbols.length) {
    html += '<div class="field" style="margin-top:6px;color:var(--text-2);font-size:11px">Key Symbols</div><div class="symbol-chips">' +
      n.top_symbols.map(sym => '<span class="symbol-chip">' + esc(sym) + '</span>').join('') +
      '</div>';
  }
  if (neighborIds.length) {
    html += '<div class="field" style="margin-top:8px;color:var(--text-2);font-size:11px">Neighbors (' + neighborIds.length + ')</div><div id="neighbors-list">' + neighborItems + '</div>';
  }
  document.getElementById('info-content').innerHTML = html;
}

function focusNode(nodeId) {
  const n = nodesDS.get(nodeId);
  if (n && hiddenCommunities.has(n.community)) {
    setCommunityVisible(n.community, true);
  }
  clearSearchDim();
  network.focus(nodeId, { scale: 1.35, animation: { duration: 240, easingFunction: 'easeInOutQuad' } });
  network.selectNodes([nodeId]);
  showInfo(nodeId);
}

document.addEventListener('click', e => {
  const el = e.target.closest('.neighbor-link');
  if (el && el.dataset.nid !== undefined) focusNode(el.dataset.nid);
});

let hoveredNodeId = null;
network.on('hoverNode', params => {
  hoveredNodeId = params.node;
  container.style.cursor = 'pointer';
});
network.on('blurNode', () => {
  hoveredNodeId = null;
  container.style.cursor = 'default';
});
network.on('click', params => {
  if (params.nodes.length > 0) {
    showInfo(params.nodes[0]);
  } else if (hoveredNodeId !== null) {
    showInfo(hoveredNodeId);
    network.selectNodes([hoveredNodeId]);
  } else {
    document.getElementById('info-content').innerHTML = '<span class="empty">Click a module node to inspect its source path, symbols, and connections.</span>';
  }
});

// Search / filter box
const searchInput = document.getElementById('search');
const searchResults = document.getElementById('search-results');
const searchClear = document.getElementById('search-clear');

function clearSearchDim() {
  nodesDS.update(RAW_NODES.map(n => ({ id: n.id, opacity: 1 })));
}

function applySearchFilter(query) {
  const q = query.toLowerCase().trim();
  searchResults.innerHTML = '';
  searchClear.style.display = q ? 'inline-block' : 'none';
  if (!q) {
    searchResults.style.display = 'none';
    clearSearchDim();
    return [];
  }
  const matches = RAW_NODES.filter(n => n.search_index.includes(q));
  const matchIds = new Set(matches.map(m => m.id));
  nodesDS.update(RAW_NODES.map(n => ({ id: n.id, opacity: matchIds.has(n.id) ? 1 : 0.16 })));

  if (!matches.length) {
    searchResults.style.display = 'block';
    const empty = document.createElement('div');
    empty.className = 'search-item';
    empty.style.color = 'var(--muted)';
    empty.style.cursor = 'default';
    empty.textContent = 'No matching modules';
    searchResults.appendChild(empty);
    return [];
  }

  searchResults.style.display = 'block';
  matches.slice(0, 20).forEach(n => {
    const el = document.createElement('div');
    el.className = 'search-item';
    el.setAttribute('role', 'option');
    el.dataset.nodeId = n.id;
    el.style.borderLeft = '3px solid ' + n.color.background;
    el.style.paddingLeft = '8px';
    el.innerHTML = esc(n.label) + '<small>' + esc(n.dir) + '</small>';
    el.onclick = () => {
      focusNode(n.id);
      searchResults.style.display = 'none';
    };
    searchResults.appendChild(el);
  });
  return matches;
}

searchInput.addEventListener('input', () => {
  applySearchFilter(searchInput.value);
});
searchInput.addEventListener('focus', () => {
  if (searchInput.value.trim()) applySearchFilter(searchInput.value);
});
searchInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const matches = applySearchFilter(searchInput.value);
    if (matches.length > 0) {
      focusNode(matches[0].id);
      searchResults.style.display = 'none';
    }
  } else if (e.key === 'Escape') {
    searchInput.value = '';
    applySearchFilter('');
  }
});
searchClear.addEventListener('click', () => {
  searchInput.value = '';
  applySearchFilter('');
  searchInput.focus();
});
document.addEventListener('click', e => {
  if (!searchResults.contains(e.target) && e.target !== searchInput) {
    searchResults.style.display = 'none';
  }
});

// Group / community visibility toggles
const hiddenCommunities = new Set();
const selectAllCb = document.getElementById('select-all-cb');

function updateSelectAllState() {
  const total = LEGEND.length;
  const hidden = hiddenCommunities.size;
  selectAllCb.checked = hidden === 0;
  selectAllCb.indeterminate = hidden > 0 && hidden < total;
}

function setCommunityVisible(cid, visible) {
  const item = document.querySelector('.legend-item[data-community="' + cid + '"]');
  const cb = item ? item.querySelector('.legend-cb') : null;
  if (visible) {
    hiddenCommunities.delete(cid);
    if (item) item.classList.remove('dimmed');
  } else {
    hiddenCommunities.add(cid);
    if (item) item.classList.add('dimmed');
  }
  if (cb) cb.checked = visible;
  nodesDS.update(
    RAW_NODES.filter(n => n.community === cid).map(n => ({ id: n.id, hidden: !visible }))
  );
  updateSelectAllState();
}

function toggleAllCommunities(hide) {
  document.querySelectorAll('.legend-item').forEach(item => {
    hide ? item.classList.add('dimmed') : item.classList.remove('dimmed');
  });
  document.querySelectorAll('.legend-cb').forEach(cb => {
    cb.checked = !hide;
  });
  LEGEND.forEach(c => {
    if (hide) hiddenCommunities.add(c.cid); else hiddenCommunities.delete(c.cid);
  });
  nodesDS.update(RAW_NODES.map(n => ({ id: n.id, hidden: hide })));
  updateSelectAllState();
}

const legendEl = document.getElementById('legend');
LEGEND.forEach(c => {
  const item = document.createElement('div');
  item.className = 'legend-item';
  item.dataset.community = String(c.cid);
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'legend-cb';
  cb.checked = true;
  cb.addEventListener('change', e => {
    e.stopPropagation();
    setCommunityVisible(c.cid, cb.checked);
  });
  item.innerHTML = '<div class="legend-dot" style="background:' + esc(c.color) + '"></div>' +
    '<span class="legend-label">' + esc(c.label) + '</span>' +
    '<span class="legend-count">' + esc(c.count) + '</span>';
  item.prepend(cb);
  item.onclick = e => {
    if (e.target === cb) return;
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event('change'));
  };
  legendEl.appendChild(item);
});
</script>
</body>
</html>
`;
}

function patchFullGraphHtml() {
  const sourcePath = fs.existsSync(SOURCE_FULL_GRAPH_HTML)
    ? SOURCE_FULL_GRAPH_HTML
    : DOCS_FULL_GRAPH_HTML;

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Missing full graph HTML at ${path.relative(ROOT_DIR, sourcePath)}`);
  }

  let html = fs.readFileSync(sourcePath, 'utf8');
  const replacement = `<script src="${LOCAL_VIS_REL_SRC}"></script>`;

  if (CDN_SCRIPT_BLOCK_REGEX.test(html)) {
    CDN_SCRIPT_BLOCK_REGEX.lastIndex = 0;
    html = html.replace(CDN_SCRIPT_BLOCK_REGEX, replacement);
  } else if (!html.includes(LOCAL_VIS_REL_SRC)) {
    throw new Error(
      `Could not locate vis-network script tag in ${path.relative(ROOT_DIR, sourcePath)}`
    );
  }

  if (ANY_CDN_VIS_REGEX.test(html)) {
    throw new Error(
      `CDN vis-network reference still present after patching ${path.relative(ROOT_DIR, DOCS_FULL_GRAPH_HTML)}`
    );
  }

  fs.mkdirSync(path.dirname(DOCS_FULL_GRAPH_HTML), { recursive: true });
  fs.writeFileSync(DOCS_FULL_GRAPH_HTML, html, 'utf8');
  return { source: path.relative(ROOT_DIR, sourcePath), output: path.relative(ROOT_DIR, DOCS_FULL_GRAPH_HTML) };
}

function buildPosterSvg(subgraph, version) {
  const width = 1280;
  const height = 692;
  const colW = 285;
  const colGap = 28;
  const startX = 28;
  const startY = 92;
  const cardH = 54;
  const cardGap = 14;

  const nodePos = new Map();
  const colNodes = LAYER_ORDER.map((layer) => ({
    ...layer,
    items: subgraph.nodes.filter((n) => n.layer_id === layer.id),
  }));

  colNodes.forEach((col, cIdx) => {
    const x = startX + cIdx * (colW + colGap);
    col.items.forEach((n, rIdx) => {
      const y = startY + rIdx * (cardH + cardGap);
      nodePos.set(n.id, { x, y, cx: x + colW / 2, cy: y + cardH / 2, col: cIdx });
    });
  });

  const edgePaths = [];
  for (const e of subgraph.edges) {
    if (e.kind !== 'ast') continue;
    const p1 = nodePos.get(e.from);
    const p2 = nodePos.get(e.to);
    if (!p1 || !p2) continue;
    let x1 = p1.cx;
    let y1 = p1.cy;
    let x2 = p2.cx;
    let y2 = p2.cy;
    if (p1.col < p2.col) {
      x1 = p1.x + colW;
      x2 = p2.x;
    } else if (p1.col > p2.col) {
      x1 = p1.x;
      x2 = p2.x + colW;
    }
    const midX = (x1 + x2) / 2;
    const curveOffset = p1.col === p2.col ? 26 : 0;
    const stroke = e.color && e.color.color && e.color.color.includes('242')
      ? 'rgba(229, 175, 54, 0.34)'
      : 'rgba(118, 178, 245, 0.28)';
    edgePaths.push(
      `<path d="M ${x1} ${y1} C ${midX + curveOffset} ${y1}, ${midX + curveOffset} ${y2}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="1.3"/>`
    );
  }

  const columnHeaders = [];
  const cards = [];

  colNodes.forEach((col, cIdx) => {
    const x = startX + cIdx * (colW + colGap);
    columnHeaders.push(
      `<text x="${x}" y="76" fill="#9BA2B0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" letter-spacing="1.2">${escapeXml(col.title)}</text>`
    );
    col.items.forEach((n) => {
      const pos = nodePos.get(n.id);
      const isGuide = n.role === 'guide';
      const stroke = isGuide ? '#E5AF36' : '#5898E8';
      const badgeBg = isGuide ? '#3A2E14' : '#1A2D46';
      const badgeFg = isGuide ? '#E5AF36' : '#76B2F5';
      const badgeLabel = isGuide ? 'GUIDE' : 'NEIGHBOR';
      const badgeW = isGuide ? 52 : 68;
      const badgeX = pos.x + colW - badgeW - 10;
      const titleFontSize = n.label.length > 22 ? 12.5 : 13.5;

      cards.push(`
      <g>
        <rect x="${pos.x}" y="${pos.y}" width="${colW}" height="${cardH}" rx="9" fill="#171A21" stroke="${stroke}" stroke-width="1.4"/>
        <text x="${pos.x + 14}" y="${pos.y + 23}" fill="#ECEEF2" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="${titleFontSize}" font-weight="600">${escapeXml(n.label)}</text>
        <text x="${pos.x + 14}" y="${pos.y + 42}" fill="#9BA2B0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">${escapeXml(n.dir)} &middot; ${n.symbol_count} sym</text>
        <rect x="${badgeX}" y="${pos.y + 11}" width="${badgeW}" height="20" rx="4" fill="${badgeBg}"/>
        <text x="${badgeX + badgeW / 2}" y="${pos.y + 24.5}" text-anchor="middle" fill="${badgeFg}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" font-weight="700">${badgeLabel}</text>
      </g>`);
    });
  });

  const subtitle = `Amber = Guide Mode modules (${subgraph.stats.guideCount}) · Blue = direct 1-hop QuickCast neighbors (${subgraph.stats.neighborCount}) · ${subgraph.stats.astEdgeCount} AST cross-module edges`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#111318"/>
  <text x="28" y="34" fill="#ECEEF2" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="19" font-weight="700">Guide Mode Module Subgraph (Graphify AST &middot; v${escapeXml(version)})</text>
  <text x="28" y="54" fill="#9BA2B0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5">${escapeXml(subtitle)}</text>
  <g>${edgePaths.join('\n')}</g>
  <g>${columnHeaders.join('\n')}</g>
  <g>${cards.join('\n')}</g>
</svg>`;
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

function regeneratePosterPng(subgraph, version) {
  const chrome = findChromeBinary();
  if (!chrome) {
    throw new Error('Could not find Chrome/Chromium binary to rasterize docs/images/guide-mode-graph.png');
  }
  const svg = buildPosterSvg(subgraph, version);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-graph-poster-'));
  const htmlPath = path.join(tmpDir, 'poster.html');
  try {
    fs.writeFileSync(
      htmlPath,
      `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#111318;overflow:hidden;width:1280px;height:692px;}svg{display:block;width:1280px;height:692px;}</style></head><body>${svg}</body></html>`,
      'utf8'
    );
    fs.mkdirSync(path.dirname(DOCS_POSTER_PNG), { recursive: true });
    const profileDir = path.join(tmpDir, 'chrome-profile');
    fs.mkdirSync(profileDir, { recursive: true });
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--hide-scrollbars',
        `--user-data-dir=${profileDir}`,
        '--force-device-scale-factor=2',
        '--window-size=1280,692',
        '--default-background-color=111318',
        `--screenshot=${DOCS_POSTER_PNG}`,
        `file://${htmlPath}`,
      ],
      { stdio: 'pipe', timeout: 30000 }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return path.relative(ROOT_DIR, DOCS_POSTER_PNG);
}

function main() {
  if (!fs.existsSync(GRAPH_JSON_PATH)) {
    throw new Error(`Missing ${path.relative(ROOT_DIR, GRAPH_JSON_PATH)} — run Graphify first.`);
  }
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  const version = pkg.version;
  const vendorInfo = verifyVendoredVisNetwork();
  const graph = JSON.parse(fs.readFileSync(GRAPH_JSON_PATH, 'utf8'));

  const subgraph = buildSubgraphData(graph);
  const subgraphHtml = renderSubgraphHtml(subgraph, version);

  if (ANY_CDN_VIS_REGEX.test(subgraphHtml)) {
    throw new Error('Generated guide-mode-graph.html unexpectedly contains a CDN vis-network reference.');
  }

  fs.mkdirSync(path.dirname(DOCS_SUBGRAPH_HTML), { recursive: true });
  fs.writeFileSync(DOCS_SUBGRAPH_HTML, subgraphHtml, 'utf8');

  const fullPatch = patchFullGraphHtml();
  const posterRel = regeneratePosterPng(subgraph, version);

  console.log(
    `[generate-guide-graph] v${version}: wrote ${path.relative(ROOT_DIR, DOCS_SUBGRAPH_HTML)} ` +
      `(${subgraph.stats.moduleCount} modules: ${subgraph.stats.guideCount} Guide + ${subgraph.stats.neighborCount} neighbors, ` +
      `${subgraph.stats.edgeCount} edges [${subgraph.stats.astEdgeCount} AST + ${subgraph.stats.runtimeEdgeCount} IPC/runtime])`
  );
  console.log(
    `[generate-guide-graph] vendored vis-network@${VIS_VERSION} (${vendorInfo.bytes} bytes, sha384-${vendorInfo.sha384}) ` +
      `and patched ${fullPatch.output} from ${fullPatch.source}`
  );
  console.log(`[generate-guide-graph] regenerated static fallback poster ${posterRel}`);
}

main();
