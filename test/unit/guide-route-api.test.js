'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { PROVIDER_CATALOG, isTrustedProviderKeyUrl, validateBaseUrl } = require('../../src/main/guide/ai-providers');
const { SecretStore } = require('../../src/main/guide/secret-store');
const { ApiSmartStepsProvider, testProviderKey } = require('../../src/main/guide/route-api');
const { createGuideObject, createStepObject } = require('../../src/shared/guide-types');
const { encodePngRgba } = require('../../src/main/guide/image-ops');

function makePngBuffer() {
  const data = Buffer.alloc(16 * 16 * 4, 128);
  return encodePngRgba({ width: 16, height: 16, data });
}

test('ai-providers catalog includes canonical key URLs, steps, billing notice, and URL allowlist', () => {
  assert.equal(PROVIDER_CATALOG.gemini.keyPageUrl, 'https://aistudio.google.com/apikey');
  assert.equal(PROVIDER_CATALOG.anthropic.keyPageUrl, 'https://console.anthropic.com/settings/keys');
  assert.equal(PROVIDER_CATALOG.openai.keyPageUrl, 'https://platform.openai.com/api-keys');
  assert.equal(PROVIDER_CATALOG.openrouter.keyPageUrl, 'https://openrouter.ai/keys');
  assert.equal(PROVIDER_CATALOG.perplexity.keyPageUrl, 'https://www.perplexity.ai/settings/api');

  for (const [id, entry] of Object.entries(PROVIDER_CATALOG)) {
    assert.ok(Array.isArray(entry.helpSteps) && entry.helpSteps.length >= 2, `${id} missing helpSteps`);
    assert.match(entry.billingNotice, /billed|own account/i);
    assert.equal(isTrustedProviderKeyUrl(entry.keyPageUrl), true);
  }
  assert.equal(isTrustedProviderKeyUrl('https://evil.example.com/apikey'), false);
  assert.equal(isTrustedProviderKeyUrl('http://aistudio.google.com/apikey'), false);

  assert.equal(validateBaseUrl('https://api.openai.com/v1').ok, true);
  assert.equal(validateBaseUrl('http://localhost:11434/v1').ok, true);
  assert.equal(validateBaseUrl('http://127.0.0.1:8080/v1').ok, true);
  assert.equal(validateBaseUrl('http://remote.example.com/v1').ok, false, 'Must reject remote plaintext http://');
});

test('SecretStore encrypts via safeStorage, refuses plaintext fallback, and never leaks keys', () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-secret-'));
  try {
    const fakeSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (str) => Buffer.from(`ENC:${Buffer.from(str, 'utf8').toString('base64')}`, 'utf8'),
      decryptString: (buf) => {
        const s = buf.toString('utf8');
        if (!s.startsWith('ENC:')) throw new Error('Bad ciphertext');
        return Buffer.from(s.slice(4), 'base64').toString('utf8');
      }
    };
    const ss = new SecretStore(userDataDir, fakeSafeStorage);
    const fakeKey = 'secret-test-key-99999';
    ss.setKey('gemini', fakeKey);
    assert.equal(ss.hasKey('gemini'), true);
    assert.equal(ss.getKey('gemini'), fakeKey);

    const rawFile = fs.readFileSync(path.join(userDataDir, 'secrets', 'guide-ai-keys.enc'), 'utf8');
    assert.equal(rawFile.includes(fakeKey), false, 'Key must never appear in plaintext on disk');

    ss.clearKey('gemini');
    assert.equal(ss.hasKey('gemini'), false);

    // Unavailable encryption must refuse
    const noEnc = new SecretStore(userDataDir, { isEncryptionAvailable: () => false });
    assert.throws(() => noEnc.setKey('gemini', 'abc'), /encryption unavailable|keychain/i);
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('Route C builds correct wire formats for gemini, anthropic, and openai-compatible, and fails cleanly without leaking keys', async () => {
  const guideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-api-guide-'));
  try {
    fs.mkdirSync(path.join(guideDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(guideDir, 'assets', 'step-001.png'), makePngBuffer());

    const rawSteps = [
      createStepObject({ id: 'step-001', index: 1, appName: 'Chrome', windowTitle: 'Settings', elementLabel: 'Save', imagePath: 'assets/step-001.png', rawTitle: 'Click "Save" in Chrome' })
    ];
    const guide = createGuideObject({ title: 'Save Settings', rawSteps });
    const aiReply = JSON.stringify({
      summary: 'Save settings in Chrome.',
      kept: [{ stepId: 'step-001', title: 'Save settings', description: 'Click Save in Chrome.' }],
      dropped: []
    });

    // 1. Gemini wire format
    let capturedReq = null;
    const geminiProvider = new ApiSmartStepsProvider({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'gm-test-key',
      fetchImpl: async (url, init) => {
        capturedReq = { url, init };
        return {
          ok: true,
          status: 200,
          json: async () => ({ candidates: [{ content: { parts: [{ text: aiReply }] } }] })
        };
      }
    });
    const gmRes = await geminiProvider.process(guide, { guideDir });
    assert.match(capturedReq.url, /generativelanguage\.googleapis\.com.*gemini-2\.5-flash:generateContent/);
    assert.equal(capturedReq.init.headers['x-goog-api-key'], 'gm-test-key');
    assert.equal(gmRes.kept[0].title, 'Save settings');

    // 2. Anthropic wire format
    const anthProvider = new ApiSmartStepsProvider({
      provider: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      apiKey: 'anth-test-key',
      fetchImpl: async (url, init) => {
        capturedReq = { url, init };
        return {
          ok: true,
          status: 200,
          json: async () => ({ content: [{ type: 'text', text: aiReply }] })
        };
      }
    });
    const anthRes = await anthProvider.process(guide, { guideDir });
    assert.equal(capturedReq.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(capturedReq.init.headers['x-api-key'], 'anth-test-key');
    assert.ok(capturedReq.init.headers['anthropic-version']);
    assert.equal(anthRes.kept[0].title, 'Save settings');

    // 3. OpenAI-compatible custom baseUrl + model
    const oaiProvider = new ApiSmartStepsProvider({
      provider: 'openai-compatible',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      apiKey: 'or-test-key',
      fetchImpl: async (url, init) => {
        capturedReq = { url, init };
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: aiReply } }] })
        };
      }
    });
    const oaiRes = await oaiProvider.process(guide, { guideDir });
    assert.equal(capturedReq.url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(capturedReq.init.headers.Authorization, 'Bearer or-test-key');
    assert.equal(JSON.parse(capturedReq.init.body).model, 'openai/gpt-4o-mini');
    assert.equal(oaiRes.kept[0].title, 'Save settings');

    // 4. Bad key / 401 failure never leaks key
    const secretProbe = 'super-secret-do-not-leak-12345';
    const failProvider = new ApiSmartStepsProvider({
      provider: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: secretProbe,
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        text: async () => `Unauthorized for key ${secretProbe}`
      })
    });
    await assert.rejects(
      () => failProvider.process(guide, { guideDir }),
      (err) => !err.message.includes(secretProbe) && /401|unauthorized|invalid/i.test(err.message)
    );

    // 5. testProviderKey
    const testOk = await testProviderKey({
      provider: 'gemini',
      apiKey: 'gm-test-key',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ candidates: [] }) })
    });
    assert.equal(testOk.ok, true);

    const testFail = await testProviderKey({
      provider: 'gemini',
      apiKey: secretProbe,
      fetchImpl: async () => { throw new Error(`Network failed ${secretProbe}`); }
    });
    assert.equal(testFail.ok, false);
    assert.equal(testFail.error.includes(secretProbe), false);
  } finally {
    fs.rmSync(guideDir, { recursive: true, force: true });
  }
});

test('Static security check: zero embedded developer API keys in src/ or config', () => {
  const ROOT = path.resolve(__dirname, '../..');
  const keyPatterns = [
    /\bAIza[0-9A-Za-z\-_]{30,}\b/,
    /\bsk-ant-[0-9A-Za-z\-_]{20,}\b/,
    /\bsk-proj-[0-9A-Za-z\-_]{20,}\b/,
    /\bsk-or-v1-[0-9A-Za-z\-_]{20,}\b/,
    /\bpplx-[0-9A-Za-z]{20,}\b/
  ];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(js|html|json|swift|m)$/i.test(ent.name)) {
        const content = fs.readFileSync(full, 'utf8');
        for (const re of keyPatterns) {
          assert.equal(re.test(content), false, `Potential embedded API key found in ${full}`);
        }
      }
    }
  };
  walk(path.join(ROOT, 'src'));
});
