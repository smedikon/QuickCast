'use strict';

const PROVIDER_CATALOG = {
  gemini: {
    id: 'gemini',
    wireFormat: 'gemini',
    label: 'Gemini (Google AI Studio)',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    keyPageUrl: 'https://aistudio.google.com/apikey',
    helpSteps: [
      'Sign in at Google AI Studio (aistudio.google.com/apikey).',
      'Click "Create API key" and select or create a Google Cloud project.',
      'Copy the generated key and paste it here.'
    ],
    billingNotice: 'Usage is billed directly to your own Google AI account.'
  },
  anthropic: {
    id: 'anthropic',
    wireFormat: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    keyPageUrl: 'https://console.anthropic.com/settings/keys',
    helpSteps: [
      'Sign in at Anthropic Console (console.anthropic.com/settings/keys).',
      'Click "Create Key", give it a name, and copy it immediately.',
      'Note: Claude Code subscriptions do not provide a pasteable key; use an Anthropic API key here or use Claude Code via Prompt Bundle.'
    ],
    billingNotice: 'Usage is billed directly to your own Anthropic API account.'
  },
  openai: {
    id: 'openai',
    wireFormat: 'openai-compatible',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyPageUrl: 'https://platform.openai.com/api-keys',
    helpSteps: [
      'Sign in at OpenAI Platform (platform.openai.com/api-keys).',
      'Click "Create new secret key" and copy the key.',
      'Paste it here with Base URL https://api.openai.com/v1.'
    ],
    billingNotice: 'Usage is billed directly to your own OpenAI account.'
  },
  openrouter: {
    id: 'openrouter',
    wireFormat: 'openai-compatible',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    keyPageUrl: 'https://openrouter.ai/keys',
    helpSteps: [
      'Sign in at OpenRouter (openrouter.ai/keys).',
      'Click "Create Key" and copy your key.',
      'Use Base URL https://openrouter.ai/api/v1 and your chosen model slug.'
    ],
    billingNotice: 'Usage is billed directly to your own OpenRouter account.'
  },
  perplexity: {
    id: 'perplexity',
    wireFormat: 'openai-compatible',
    label: 'Perplexity',
    defaultBaseUrl: 'https://api.perplexity.ai',
    defaultModel: 'sonar-pro',
    keyPageUrl: 'https://www.perplexity.ai/settings/api',
    helpSteps: [
      'Sign in at Perplexity Settings (perplexity.ai/settings/api).',
      'Generate an API key under the API section and copy it.',
      'Use Base URL https://api.perplexity.ai and a supported Perplexity model.'
    ],
    billingNotice: 'Usage is billed directly to your own Perplexity account.'
  }
};

const TRUSTED_KEY_PAGE_URLS = new Set(Object.values(PROVIDER_CATALOG).map((p) => p.keyPageUrl));

function isTrustedProviderKeyUrl(url) {
  return typeof url === 'string' && TRUSTED_KEY_PAGE_URLS.has(url);
}

function validateBaseUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!s) return { ok: false, error: 'Base URL cannot be empty.' };
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, error: 'Base URL is not a valid URL.' };
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return { ok: false, error: 'Base URL must use https:// (http:// is allowed only for localhost/127.0.0.1).' };
  }
  return { ok: true, url: s };
}

function getProviderMeta(providerId) {
  return PROVIDER_CATALOG[providerId] || {
    id: 'openai-compatible',
    wireFormat: 'openai-compatible',
    label: 'OpenAI-compatible endpoint',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyPageUrl: 'https://platform.openai.com/api-keys',
    helpSteps: ['Enter your endpoint Base URL, Model name, and API key.'],
    billingNotice: 'Usage is billed directly to your own account with that provider.'
  };
}

module.exports = {
  PROVIDER_CATALOG,
  isTrustedProviderKeyUrl,
  validateBaseUrl,
  getProviderMeta
};
