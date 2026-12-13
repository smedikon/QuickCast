'use strict';

const fs = require('fs');
const path = require('path');
const { SmartStepsProvider } = require('./smart-provider');
const { getProviderMeta, validateBaseUrl } = require('./ai-providers');
const { extractJsonPayload, validateSmartResult } = require('./smart-schema');
const { decodePngRgba, encodePngRgba, downscaleRgbaMaxWidth } = require('./image-ops');
const { resolveContainedPath } = require('./guide-store');

const SYSTEM_PROMPT = [
  'You are distilling raw desktop click captures into a clear, accurate step-by-step tutorial.',
  'STRICT RULE: Do NOT invent UI elements, menu items, or results not visible in the screenshots or step metadata.',
  'Every stepId from the input must appear in either "kept" or "dropped" exactly once.',
  'Return ONLY valid JSON with shape: { "summary": string, "kept": [{ "stepId": string, "stepType"?: "click"|"doubleClick", "title": string, "description": string }], "dropped": [string] }.'
].join(' ');

function redactKeyFromMessage(msg, apiKey) {
  let out = String(msg || 'Request failed.');
  if (apiKey && out.includes(apiKey)) {
    out = out.split(apiKey).join('[redacted]');
  }
  return out;
}

function loadDownscaledImageBase64(step, guideDir) {
  if (!guideDir || !step.imagePath) return null;
  try {
    const abs = resolveContainedPath(guideDir, step.imagePath);
    if (!fs.existsSync(abs)) return null;
    const rawBuf = fs.readFileSync(abs);
    const decoded = decodePngRgba(rawBuf);
    const scaled = downscaleRgbaMaxWidth(decoded, 768);
    const png = scaled === decoded ? rawBuf : encodePngRgba(scaled);
    return png.toString('base64');
  } catch {
    return null;
  }
}

function buildStepPayload(guide, guideDir) {
  const rawSteps = Array.isArray(guide.rawSteps) ? guide.rawSteps : [];
  const maxImages = 20;
  let imageBudgetBytes = 12 * 1024 * 1024;
  let imageCount = 0;

  const steps = rawSteps.map((s) => {
    let imageBase64 = null;
    if (imageCount < maxImages && imageBudgetBytes > 0) {
      const b64 = loadDownscaledImageBase64(s, guideDir);
      if (b64 && b64.length < imageBudgetBytes) {
        imageBase64 = b64;
        imageBudgetBytes -= b64.length;
        imageCount += 1;
      }
    }
    return {
      stepId: s.id,
      timestampMs: s.timestampMs,
      type: s.type,
      button: s.button || 'left',
      appName: s.appName || '',
      windowTitle: s.redacted ? '[redacted]' : (s.windowTitle || ''),
      elementLabel: s.redacted ? null : (s.elementLabel || null),
      redacted: Boolean(s.redacted),
      rawTitle: s.rawTitle || '',
      imageBase64
    };
  });

  return { title: guide.title || 'Untitled Guide', steps };
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs, apiKey) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(url, { ...init, signal: controller.signal });
    if (!resp.ok) {
      let detail = '';
      try {
        detail = (await resp.text()).slice(0, 200);
      } catch {
        detail = '';
      }
      const cleanDetail = redactKeyFromMessage(detail, apiKey);
      throw new Error(`Provider returned HTTP ${resp.status}${cleanDetail ? `: ${cleanDetail}` : ''}`);
    }
    return await resp.json();
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('AI provider request timed out.');
    }
    throw new Error(redactKeyFromMessage(err && err.message ? err.message : 'Network request failed.', apiKey));
  } finally {
    clearTimeout(timer);
  }
}

class ApiSmartStepsProvider extends SmartStepsProvider {
  constructor({ provider = 'gemini', baseUrl = '', model = '', apiKey = '', fetchImpl = globalThis.fetch, timeoutMs = 45000 } = {}) {
    super(provider, 'api');
    this.providerId = provider;
    this.meta = getProviderMeta(provider);
    this.wireFormat = this.meta.wireFormat;
    this.baseUrl = String(baseUrl || this.meta.defaultBaseUrl).trim().replace(/\/+$/, '');
    this.model = String(model || this.meta.defaultModel).trim();
    this.apiKey = String(apiKey || '').trim();
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async process(guide, opts = {}) {
    if (!this.apiKey) {
      throw new Error('No API key configured for the selected provider.');
    }
    if (!this.model) {
      throw new Error('Model name is required.');
    }
    const urlCheck = validateBaseUrl(this.baseUrl);
    if (!urlCheck.ok) {
      throw new Error(urlCheck.error);
    }

    const payload = buildStepPayload(guide, opts.guideDir || null);
    const metaOnly = {
      title: payload.title,
      steps: payload.steps.map(({ imageBase64, ...rest }) => ({ ...rest, hasImage: Boolean(imageBase64) }))
    };
    const textPrompt = `Steps metadata:\n${JSON.stringify(metaOnly, null, 2)}`;

    let rawText = '';
    if (this.wireFormat === 'gemini') {
      const parts = [{ text: `${SYSTEM_PROMPT}\n\n${textPrompt}` }];
      for (const s of payload.steps) {
        if (s.imageBase64) {
          parts.push({ text: `Image for ${s.stepId}:` });
          parts.push({ inlineData: { mimeType: 'image/png', data: s.imageBase64 } });
        }
      }
      const url = `${urlCheck.url}/models/${encodeURIComponent(this.model)}:generateContent`;
      const data = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: { responseMimeType: 'application/json' }
          })
        },
        this.timeoutMs,
        this.apiKey
      );
      rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    } else if (this.wireFormat === 'anthropic') {
      const content = [{ type: 'text', text: textPrompt }];
      for (const s of payload.steps) {
        if (s.imageBase64) {
          content.push({ type: 'text', text: `Image for ${s.stepId}:` });
          content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: s.imageBase64 } });
        }
      }
      const url = `${urlCheck.url}/messages`;
      const data = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: this.model,
            max_tokens: 4096,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content }]
          })
        },
        this.timeoutMs,
        this.apiKey
      );
      rawText = data?.content?.map((c) => c.text || '').join('') || '';
    } else {
      const userContent = [{ type: 'text', text: textPrompt }];
      for (const s of payload.steps) {
        if (s.imageBase64) {
          userContent.push({ type: 'text', text: `Image for ${s.stepId}:` });
          userContent.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${s.imageBase64}` } });
        }
      }
      const url = `${urlCheck.url}/chat/completions`;
      const data = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`
          },
          body: JSON.stringify({
            model: this.model,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: userContent }
            ]
          })
        },
        this.timeoutMs,
        this.apiKey
      );
      rawText = data?.choices?.[0]?.message?.content || '';
    }

    const parsed = extractJsonPayload(rawText);
    const validated = validateSmartResult(parsed, guide.rawSteps || []);
    if (!validated.ok) {
      throw new Error(`AI response failed schema check: ${validated.error}`);
    }
    return validated.data;
  }
}

async function testProviderKey({ provider = 'gemini', baseUrl = '', model = '', apiKey = '', fetchImpl = globalThis.fetch } = {}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) return { ok: false, error: 'Enter an API key first.' };
  const meta = getProviderMeta(provider);
  const resolvedBase = String(baseUrl || meta.defaultBaseUrl).trim().replace(/\/+$/, '');
  const resolvedModel = String(model || meta.defaultModel).trim();
  const urlCheck = validateBaseUrl(resolvedBase);
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error };

  try {
    if (meta.wireFormat === 'gemini') {
      const url = `${urlCheck.url}/models/${encodeURIComponent(resolvedModel)}:generateContent`;
      await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleanKey },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with ok' }] }] })
        },
        15000,
        cleanKey
      );
    } else if (meta.wireFormat === 'anthropic') {
      const url = `${urlCheck.url}/messages`;
      await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': cleanKey,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: resolvedModel,
            max_tokens: 16,
            messages: [{ role: 'user', content: 'Reply with ok' }]
          })
        },
        15000,
        cleanKey
      );
    } else {
      const url = `${urlCheck.url}/chat/completions`;
      await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cleanKey}` },
          body: JSON.stringify({
            model: resolvedModel,
            max_tokens: 16,
            messages: [{ role: 'user', content: 'Reply with ok' }]
          })
        },
        15000,
        cleanKey
      );
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: redactKeyFromMessage(err.message, cleanKey) };
  }
}

module.exports = {
  ApiSmartStepsProvider,
  testProviderKey,
  redactKeyFromMessage
};
