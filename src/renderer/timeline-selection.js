(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.QuickCastTimelineSelection = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_SECTION_SEC = 0.2;
  const MERGE_GAP_SEC = 0.05;

  function roundTime(t) {
    const n = Number(t);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100) / 100;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function cloneState(state) {
    if (!state || typeof state !== 'object') {
      return createDefaultSelection(0);
    }
    return {
      duration: Math.max(0, roundTime(state.duration || 0)),
      sections: Array.isArray(state.sections)
        ? state.sections.map((s) => ({
            id: String(s.id),
            start: roundTime(s.start),
            end: roundTime(s.end)
          }))
        : [],
      activeSectionId: state.activeSectionId ? String(state.activeSectionId) : null,
      isPristineFullClip: Boolean(state.isPristineFullClip),
      nextSeq: Number.isFinite(state.nextSeq) ? state.nextSeq : (Array.isArray(state.sections) ? state.sections.length + 1 : 1),
      resetToFull: Boolean(state.resetToFull)
    };
  }

  function createDefaultSelection(duration) {
    const dur = Math.max(0, roundTime(Number(duration) || 0));
    if (dur <= 0) {
      return {
        duration: 0,
        sections: [],
        activeSectionId: null,
        isPristineFullClip: true,
        nextSeq: 1,
        resetToFull: false
      };
    }
    return {
      duration: dur,
      sections: [{ id: 'sec-1', start: 0, end: dur }],
      activeSectionId: 'sec-1',
      isPristineFullClip: true,
      nextSeq: 2,
      resetToFull: false
    };
  }

  function addOrReplaceSection(state, rawStart, rawEnd) {
    const base = cloneState(state);
    base.resetToFull = false;
    const dur = base.duration;
    const numA = Number(rawStart);
    const numB = Number(rawEnd);
    if (!Number.isFinite(numA) || !Number.isFinite(numB) || dur <= 0) {
      return base;
    }

    const s = roundTime(clamp(Math.min(numA, numB), 0, dur));
    const e = roundTime(clamp(Math.max(numA, numB), 0, dur));
    if (roundTime(e - s) < MIN_SECTION_SEC) {
      return base;
    }

    const seq = base.nextSeq || base.sections.length + 1;
    const newId = `sec-${seq}`;
    const nextSeq = seq + 1;

    if (base.isPristineFullClip) {
      return {
        duration: dur,
        sections: [{ id: newId, start: s, end: e }],
        activeSectionId: newId,
        isPristineFullClip: false,
        nextSeq,
        resetToFull: false
      };
    }

    const combined = [...base.sections, { id: newId, start: s, end: e }].sort(
      (a, b) => a.start - b.start || a.end - b.end
    );

    const merged = [];
    let activeId = newId;
    for (const item of combined) {
      if (merged.length === 0) {
        merged.push({ ...item });
        continue;
      }
      const prev = merged[merged.length - 1];
      if (roundTime(item.start - prev.end) < MERGE_GAP_SEC) {
        const mergedEnd = roundTime(Math.max(prev.end, item.end));
        if (item.id === newId || prev.id === newId) {
          prev.id = newId;
          activeId = newId;
        }
        prev.end = mergedEnd;
      } else {
        merged.push({ ...item });
      }
    }

    return {
      duration: dur,
      sections: merged,
      activeSectionId: activeId,
      isPristineFullClip: false,
      nextSeq,
      resetToFull: false
    };
  }

  function resizeSection(state, id, edge, newTime) {
    const base = cloneState(state);
    base.resetToFull = false;
    if (edge !== 'start' && edge !== 'end') return base;
    const targetVal = Number(newTime);
    if (!Number.isFinite(targetVal)) return base;

    const idx = base.sections.findIndex((s) => s.id === id);
    if (idx === -1) return base;

    const sec = base.sections[idx];
    let clamped;
    if (edge === 'start') {
      const min = idx > 0 ? base.sections[idx - 1].end : 0;
      const max = roundTime(sec.end - MIN_SECTION_SEC);
      clamped = roundTime(clamp(targetVal, min, Math.max(min, max)));
    } else {
      const min = roundTime(sec.start + MIN_SECTION_SEC);
      const max = idx < base.sections.length - 1 ? base.sections[idx + 1].start : base.duration;
      clamped = roundTime(clamp(targetVal, Math.min(min, max), max));
    }

    const changed = clamped !== sec[edge];
    sec[edge] = clamped;
    base.activeSectionId = id;
    if (changed) {
      base.isPristineFullClip = false;
    }
    return base;
  }

  function deleteSection(state, id) {
    const base = cloneState(state);
    base.resetToFull = false;
    const idx = base.sections.findIndex((s) => s.id === id);
    if (idx === -1) return base;

    const remaining = base.sections.filter((s) => s.id !== id);
    if (remaining.length === 0) {
      const full = createDefaultSelection(base.duration);
      full.resetToFull = true;
      return full;
    }

    const nextActive = remaining[Math.min(idx, remaining.length - 1)].id;
    return {
      duration: base.duration,
      sections: remaining,
      activeSectionId: nextActive,
      isPristineFullClip: false,
      nextSeq: base.nextSeq,
      resetToFull: false
    };
  }

  function subtractCut(state, rawCutStart, rawCutEnd) {
    const base = cloneState(state);
    base.resetToFull = false;
    const dur = base.duration;
    const numA = Number(rawCutStart);
    const numB = Number(rawCutEnd);
    if (!Number.isFinite(numA) || !Number.isFinite(numB) || dur <= 0) {
      return base;
    }

    const cs = roundTime(clamp(Math.min(numA, numB), 0, dur));
    const ce = roundTime(clamp(Math.max(numA, numB), 0, dur));
    if (roundTime(ce - cs) < MERGE_GAP_SEC) {
      return base;
    }

    let seq = base.nextSeq || base.sections.length + 1;
    const nextSections = [];

    for (const s of base.sections) {
      if (ce <= s.start || cs >= s.end) {
        nextSections.push({ ...s });
        continue;
      }
      if (cs <= s.start && ce >= s.end) {
        continue;
      }
      if (cs <= s.start && ce < s.end) {
        if (roundTime(s.end - ce) >= MIN_SECTION_SEC) {
          nextSections.push({ id: s.id, start: ce, end: s.end });
        }
        continue;
      }
      if (cs > s.start && ce >= s.end) {
        if (roundTime(cs - s.start) >= MIN_SECTION_SEC) {
          nextSections.push({ id: s.id, start: s.start, end: cs });
        }
        continue;
      }
      // Cut is strictly inside section: split into left & right
      if (roundTime(cs - s.start) >= MIN_SECTION_SEC) {
        nextSections.push({ id: s.id, start: s.start, end: cs });
      }
      if (roundTime(s.end - ce) >= MIN_SECTION_SEC) {
        const rightId = `sec-${seq++}`;
        nextSections.push({ id: rightId, start: ce, end: s.end });
      }
    }

    if (nextSections.length === 0) {
      const full = createDefaultSelection(dur);
      full.resetToFull = true;
      return full;
    }

    const activeStillExists = nextSections.some((s) => s.id === base.activeSectionId);
    return {
      duration: dur,
      sections: nextSections,
      activeSectionId: activeStillExists ? base.activeSectionId : nextSections[0].id,
      isPristineFullClip: false,
      nextSeq: seq,
      resetToFull: false
    };
  }

  function toLegacyTrimAndCuts(sectionsOrState, duration) {
    const list = Array.isArray(sectionsOrState)
      ? sectionsOrState
      : (sectionsOrState && Array.isArray(sectionsOrState.sections) ? sectionsOrState.sections : []);
    const dur = roundTime(
      Number(
        duration !== undefined
          ? duration
          : (sectionsOrState && !Array.isArray(sectionsOrState) ? sectionsOrState.duration : 0)
      ) || 0
    );

    if (list.length === 0) {
      return { trimStart: 0, trimEnd: dur, cuts: [] };
    }

    const sorted = [...list].sort((a, b) => a.start - b.start || a.end - b.end);
    const cuts = [];
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const gapStart = roundTime(sorted[i].end);
      const gapEnd = roundTime(sorted[i + 1].start);
      if (roundTime(gapEnd - gapStart) >= MERGE_GAP_SEC) {
        cuts.push({
          id: `cut-gap-${i}`,
          start: gapStart,
          end: gapEnd
        });
      }
    }

    return {
      trimStart: roundTime(sorted[0].start),
      trimEnd: roundTime(sorted[sorted.length - 1].end),
      cuts
    };
  }

  function getKeptIntervals(state) {
    if (!state || !Array.isArray(state.sections)) return [];
    return state.sections.map((s) => ({
      start: roundTime(s.start),
      end: roundTime(s.end)
    }));
  }

  function getTotalKeptDuration(state) {
    if (!state || !Array.isArray(state.sections)) return 0;
    const sum = state.sections.reduce((acc, s) => acc + Math.max(0, s.end - s.start), 0);
    return roundTime(sum);
  }

  function findSectionAtTime(state, t) {
    if (!state || !Array.isArray(state.sections)) return null;
    const val = Number(t);
    if (!Number.isFinite(val)) return null;
    return state.sections.find((s) => val >= s.start && val <= s.end) || null;
  }

  function getActiveSection(state) {
    if (!state || !Array.isArray(state.sections) || state.sections.length === 0) return null;
    if (state.activeSectionId) {
      const found = state.sections.find((s) => s.id === state.activeSectionId);
      if (found) return found;
    }
    return state.sections[0];
  }

  function selectSection(state, id) {
    const base = cloneState(state);
    base.resetToFull = false;
    if (id === null) {
      base.activeSectionId = null;
      return base;
    }
    const found = base.sections.find((s) => s.id === id);
    if (found) {
      base.activeSectionId = found.id;
    }
    return base;
  }

  function cycleSection(state, dir = 1) {
    const base = cloneState(state);
    base.resetToFull = false;
    const list = base.sections;
    if (list.length === 0) {
      return { state: base, section: null };
    }
    const curIdx = list.findIndex((s) => s.id === base.activeSectionId);
    let nextIdx;
    if (curIdx === -1) {
      nextIdx = dir >= 0 ? 0 : list.length - 1;
    } else {
      nextIdx = (curIdx + (dir >= 0 ? 1 : -1) + list.length) % list.length;
    }
    const section = list[nextIdx];
    base.activeSectionId = section.id;
    return { state: base, section };
  }

  return {
    MIN_SECTION_SEC,
    MERGE_GAP_SEC,
    roundTime,
    cloneState,
    createDefaultSelection,
    addOrReplaceSection,
    resizeSection,
    deleteSection,
    subtractCut,
    toLegacyTrimAndCuts,
    getKeptIntervals,
    getTotalKeptDuration,
    findSectionAtTime,
    getActiveSection,
    selectSection,
    cycleSection
  };
}));
