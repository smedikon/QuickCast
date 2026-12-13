'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Selection = require('../../src/renderer/timeline-selection');
const ffmpegService = require('../../src/main/ffmpeg-service');

test('createDefaultSelection initializes pristine full clip or empty for 0 duration', () => {
  const empty = Selection.createDefaultSelection(0);
  assert.equal(empty.duration, 0);
  assert.deepEqual(empty.sections, []);
  assert.equal(empty.activeSectionId, null);
  assert.equal(empty.isPristineFullClip, true);

  const full = Selection.createDefaultSelection(24.5);
  assert.equal(full.duration, 24.5);
  assert.deepEqual(full.sections, [{ id: 'sec-1', start: 0, end: 24.5 }]);
  assert.equal(full.activeSectionId, 'sec-1');
  assert.equal(full.isPristineFullClip, true);
  assert.equal(Selection.getTotalKeptDuration(full), 24.5);
});

test('addOrReplaceSection replaces pristine full clip on first drag and supports reverse drags', () => {
  let state = Selection.createDefaultSelection(30);

  // Drags shorter than MIN_SECTION_SEC (0.2s) are ignored
  const ignored = Selection.addOrReplaceSection(state, 5.0, 5.15);
  assert.equal(ignored.isPristineFullClip, true);
  assert.deepEqual(ignored.sections, [{ id: 'sec-1', start: 0, end: 30 }]);

  // Reverse drag [14, 4] clamps & orders cleanly and replaces [0, 30]
  state = Selection.addOrReplaceSection(state, 14.0, 4.0);
  assert.equal(state.isPristineFullClip, false);
  assert.equal(state.sections.length, 1);
  assert.deepEqual(state.sections[0], { id: state.activeSectionId, start: 4, end: 14 });
  assert.equal(Selection.getTotalKeptDuration(state), 10);
});

test('addOrReplaceSection creates multiple sorted sections and merges overlapping or touching sections', () => {
  let state = Selection.createDefaultSelection(30);
  state = Selection.addOrReplaceSection(state, 15, 20);
  state = Selection.addOrReplaceSection(state, 2, 8);
  assert.equal(state.sections.length, 2);
  assert.deepEqual(Selection.getKeptIntervals(state), [
    { start: 2, end: 8 },
    { start: 15, end: 20 }
  ]);

  // Overlapping drag [6, 16] merges both sections into [2, 20]
  state = Selection.addOrReplaceSection(state, 6, 16);
  assert.equal(state.sections.length, 1);
  assert.deepEqual(Selection.getKeptIntervals(state), [{ start: 2, end: 20 }]);

  // Touching within < 0.05s merges cleanly
  state = Selection.addOrReplaceSection(state, 20.03, 25);
  assert.equal(state.sections.length, 1);
  assert.deepEqual(Selection.getKeptIntervals(state), [{ start: 2, end: 25 }]);
});

test('resizeSection clamps against clip bounds, MIN_SECTION_SEC (anti-inversion), and neighbor sections (anti-overlap)', () => {
  let state = Selection.createDefaultSelection(30);
  state = Selection.addOrReplaceSection(state, 3, 10);
  const firstId = state.activeSectionId;
  state = Selection.addOrReplaceSection(state, 15, 22);
  const secondId = state.activeSectionId;

  // Cannot invert start past end - 0.2s
  state = Selection.resizeSection(state, firstId, 'start', 12);
  assert.equal(state.sections[0].start, 9.8);
  assert.equal(state.sections[0].end, 10);

  // Restore start to 3, then try to drag end past neighbor's start (15)
  state = Selection.resizeSection(state, firstId, 'start', 3);
  state = Selection.resizeSection(state, firstId, 'end', 18);
  assert.equal(state.sections[0].end, 15);
  assert.equal(state.sections[1].start, 15);

  // Neighbor's start cannot cross into first section's end (15)
  state = Selection.resizeSection(state, secondId, 'start', 10);
  assert.equal(state.sections[1].start, 15);

  // Cannot exceed [0, duration]
  state = Selection.resizeSection(state, firstId, 'start', -5);
  assert.equal(state.sections[0].start, 0);
  state = Selection.resizeSection(state, secondId, 'end', 99);
  assert.equal(state.sections[1].end, 30);
});

test('deleteSection removes middle/first/last sections and resets to full clip when last section is deleted', () => {
  let state = Selection.createDefaultSelection(30);
  state = Selection.addOrReplaceSection(state, 2, 6);
  const id1 = state.activeSectionId;
  state = Selection.addOrReplaceSection(state, 10, 14);
  const id2 = state.activeSectionId;
  state = Selection.addOrReplaceSection(state, 18, 22);
  const id3 = state.activeSectionId;

  // Delete middle
  state = Selection.deleteSection(state, id2);
  assert.equal(state.resetToFull, false);
  assert.deepEqual(Selection.getKeptIntervals(state), [
    { start: 2, end: 6 },
    { start: 18, end: 22 }
  ]);
  assert.equal(state.activeSectionId, id3);

  // Delete first
  state = Selection.deleteSection(state, id1);
  assert.equal(state.resetToFull, false);
  assert.deepEqual(Selection.getKeptIntervals(state), [{ start: 18, end: 22 }]);
  assert.equal(state.activeSectionId, id3);

  // Delete last -> resets to pristine full clip with resetToFull: true
  state = Selection.deleteSection(state, id3);
  assert.equal(state.resetToFull, true);
  assert.equal(state.isPristineFullClip, true);
  assert.deepEqual(Selection.getKeptIntervals(state), [{ start: 0, end: 30 }]);
});

test('subtractCut splits sections, trims edges, drops tiny fragments, and resets if all removed', () => {
  let state = Selection.createDefaultSelection(20);
  state = Selection.subtractCut(state, 5, 10);
  assert.deepEqual(Selection.getKeptIntervals(state), [
    { start: 0, end: 5 },
    { start: 10, end: 20 }
  ]);

  // Cut overlapping edge leaving < 0.2s fragment drops that fragment
  state = Selection.subtractCut(state, 0.1, 5);
  assert.deepEqual(Selection.getKeptIntervals(state), [{ start: 10, end: 20 }]);

  // Cutting entire remaining section restores full clip
  state = Selection.subtractCut(state, 9, 20);
  assert.equal(state.resetToFull, true);
  assert.equal(state.isPristineFullClip, true);
  assert.deepEqual(Selection.getKeptIntervals(state), [{ start: 0, end: 20 }]);
});

test('Equivalence: mouse drag selection vs handle resize / in-out / cut produce identical state and FFmpeg intervals', () => {
  // 1. Single section: mouse drag [5, 15] vs handle resize from [0, 30]
  const mouseSingle = Selection.addOrReplaceSection(Selection.createDefaultSelection(30), 5, 15);
  let handleSingle = Selection.createDefaultSelection(30);
  handleSingle = Selection.resizeSection(handleSingle, 'sec-1', 'start', 5);
  handleSingle = Selection.resizeSection(handleSingle, 'sec-1', 'end', 15);

  assert.deepEqual(Selection.getKeptIntervals(mouseSingle), Selection.getKeptIntervals(handleSingle));
  assert.deepEqual(Selection.toLegacyTrimAndCuts(mouseSingle), Selection.toLegacyTrimAndCuts(handleSingle));

  // 2. Multi-section: mouse drags [2, 10] + [15, 25] vs trim [2, 25] + subtractCut(10, 15)
  let mouseMulti = Selection.createDefaultSelection(30);
  mouseMulti = Selection.addOrReplaceSection(mouseMulti, 2, 10);
  mouseMulti = Selection.addOrReplaceSection(mouseMulti, 15, 25);

  let legacyMulti = Selection.createDefaultSelection(30);
  legacyMulti = Selection.resizeSection(legacyMulti, 'sec-1', 'start', 2);
  legacyMulti = Selection.resizeSection(legacyMulti, 'sec-1', 'end', 25);
  legacyMulti = Selection.subtractCut(legacyMulti, 10, 15);

  assert.deepEqual(Selection.getKeptIntervals(mouseMulti), Selection.getKeptIntervals(legacyMulti));
  const legacyObj = Selection.toLegacyTrimAndCuts(mouseMulti);
  assert.equal(legacyObj.trimStart, 2);
  assert.equal(legacyObj.trimEnd, 25);
  assert.equal(legacyObj.cuts.length, 1);
  assert.equal(legacyObj.cuts[0].start, 10);
  assert.equal(legacyObj.cuts[0].end, 15);

  // Matches ffmpegService.computeKeptIntervals
  const ffmpegKept = ffmpegService.computeKeptIntervals(legacyObj.trimStart, legacyObj.trimEnd, legacyObj.cuts);
  assert.deepEqual(ffmpegKept, Selection.getKeptIntervals(mouseMulti));

  // Exact 0.05s gap is not merged by addOrReplaceSection and must emit a cut in toLegacyTrimAndCuts
  let exactGap = Selection.createDefaultSelection(20);
  exactGap = Selection.addOrReplaceSection(exactGap, 2, 5);
  exactGap = Selection.addOrReplaceSection(exactGap, 5.05, 10);
  assert.equal(exactGap.sections.length, 2);
  const exactLegacy = Selection.toLegacyTrimAndCuts(exactGap);
  assert.equal(exactLegacy.cuts.length, 1);
  assert.deepEqual({ start: exactLegacy.cuts[0].start, end: exactLegacy.cuts[0].end }, { start: 5, end: 5.05 });
});
