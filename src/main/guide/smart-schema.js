'use strict';

const { reindexSteps } = require('./guide-store');

const SMART_RESULT_JSON_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'QuickCastSmartStepsResult',
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'kept', 'dropped'],
  properties: {
    summary: { type: 'string', minLength: 1, maxLength: 600 },
    kept: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['stepId', 'title', 'description'],
        properties: {
          stepId: { type: 'string', minLength: 1 },
          stepType: { type: 'string', enum: ['click', 'doubleClick'] },
          title: { type: 'string', minLength: 1, maxLength: 140 },
          description: { type: 'string', minLength: 1, maxLength: 600 }
        }
      }
    },
    dropped: {
      type: 'array',
      items: { type: 'string', minLength: 1 }
    }
  }
};

function extractJsonPayload(text) {
  if (text && typeof text === 'object') return text;
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Empty JSON input.');
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  return JSON.parse(candidate);
}

function validateSmartResult(payload, rawSteps = []) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Smart steps output must be a JSON object.' };
  }
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
  if (!summary || summary.length > 600) {
    return { ok: false, error: 'Smart steps output must include a non-empty summary (max 600 chars).' };
  }
  if (!Array.isArray(payload.kept) || !Array.isArray(payload.dropped)) {
    return { ok: false, error: 'Smart steps output must include "kept" and "dropped" arrays.' };
  }
  if (rawSteps.length > 0 && payload.kept.length === 0) {
    return { ok: false, error: 'Smart steps output cannot drop every captured step.' };
  }

  const rawIdSet = new Set(rawSteps.map((s) => s.id));
  const seenKept = new Set();
  const seenDropped = new Set();
  const cleanKept = [];

  for (let i = 0; i < payload.kept.length; i += 1) {
    const item = payload.kept[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `kept[${i}] must be an object.` };
    }
    const stepId = typeof item.stepId === 'string' ? item.stepId.trim() : '';
    if (!stepId || !rawIdSet.has(stepId)) {
      return { ok: false, error: `kept[${i}].stepId "${stepId}" does not match any captured raw step.` };
    }
    if (seenKept.has(stepId)) {
      return { ok: false, error: `Duplicate stepId "${stepId}" in kept.` };
    }
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const description = typeof item.description === 'string' ? item.description.trim() : '';
    if (!title || title.length > 140) {
      return { ok: false, error: `kept[${i}] ("${stepId}") requires a non-empty title (max 140 chars).` };
    }
    if (!description || description.length > 600) {
      return { ok: false, error: `kept[${i}] ("${stepId}") requires a non-empty description (max 600 chars).` };
    }
    let stepType;
    if (item.stepType !== undefined) {
      if (item.stepType !== 'click' && item.stepType !== 'doubleClick') {
        return { ok: false, error: `kept[${i}].stepType must be "click" or "doubleClick".` };
      }
      stepType = item.stepType;
    }
    seenKept.add(stepId);
    cleanKept.push({ stepId, ...(stepType ? { stepType } : {}), title, description });
  }

  const cleanDropped = [];
  for (let i = 0; i < payload.dropped.length; i += 1) {
    const stepId = typeof payload.dropped[i] === 'string' ? payload.dropped[i].trim() : '';
    if (!stepId || !rawIdSet.has(stepId)) {
      return { ok: false, error: `dropped[${i}] ("${stepId}") does not match any captured raw step.` };
    }
    if (seenKept.has(stepId)) {
      return { ok: false, error: `Step "${stepId}" cannot appear in both kept and dropped.` };
    }
    if (seenDropped.has(stepId)) {
      return { ok: false, error: `Duplicate stepId "${stepId}" in dropped.` };
    }
    seenDropped.add(stepId);
    cleanDropped.push(stepId);
  }

  for (const rawId of rawIdSet) {
    if (!seenKept.has(rawId) && !seenDropped.has(rawId)) {
      return { ok: false, error: `Captured step "${rawId}" is missing from both kept and dropped.` };
    }
  }

  return {
    ok: true,
    data: {
      summary,
      kept: cleanKept,
      dropped: cleanDropped
    }
  };
}

function applySmartResultToGuide(guide, validatedData, smartSource) {
  const rawById = new Map((guide.rawSteps || []).map((s) => [s.id, s]));
  const existingSmartById = new Map(
    (Array.isArray(guide.smartSteps) ? guide.smartSteps : []).map((s) => [s.sourceStepId || s.id, s])
  );
  const existingManuals = Array.isArray(guide.smartSteps)
    ? guide.smartSteps.filter((s) => s.type === 'manual')
    : [];

  const nextSmart = validatedData.kept.map((item, idx) => {
    const raw = rawById.get(item.stepId);
    const prevSmart = existingSmartById.get(raw.id);
    const regions = (prevSmart && Array.isArray(prevSmart.redactionRegions) && prevSmart.redactionRegions.length > 0)
      ? prevSmart.redactionRegions
      : (raw.redactionRegions || []);
    const redacted = Boolean(raw.redacted || (prevSmart && prevSmart.redacted) || regions.length > 0);
    return {
      ...raw,
      id: raw.id,
      index: idx + 1,
      type: item.stepType || raw.type,
      title: item.title,
      description: item.description,
      redacted,
      redactionRegions: regions,
      sourceStepId: raw.id
    };
  });

  for (const manual of existingManuals) {
    nextSmart.push({ ...manual });
  }

  return {
    ...guide,
    summary: validatedData.summary,
    smartSteps: reindexSteps(nextSmart),
    droppedStepIds: [...validatedData.dropped],
    smartSource: {
      route: smartSource.route,
      provider: smartSource.provider,
      ...(smartSource.model ? { model: smartSource.model } : {}),
      processedAt: smartSource.processedAt || new Date().toISOString()
    },
    updatedAt: new Date().toISOString()
  };
}

function computeSmartDiffPreview(guide, validatedData) {
  const currentSteps = Array.isArray(guide.smartSteps) ? guide.smartSteps : guide.rawSteps || [];
  const currentById = new Map(currentSteps.map((s) => [s.sourceStepId || s.id, s]));
  return {
    summary: validatedData.summary,
    keptCount: validatedData.kept.length,
    droppedCount: validatedData.dropped.length,
    changes: validatedData.kept.map((k) => {
      const prev = currentById.get(k.stepId);
      return {
        stepId: k.stepId,
        oldTitle: prev ? prev.title || prev.rawTitle : '',
        newTitle: k.title,
        oldDescription: prev ? prev.description || '' : '',
        newDescription: k.description
      };
    })
  };
}

module.exports = {
  SMART_RESULT_JSON_SCHEMA,
  extractJsonPayload,
  validateSmartResult,
  applySmartResultToGuide,
  computeSmartDiffPreview
};
