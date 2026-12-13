'use strict';

const fs = require('fs');
const path = require('path');

/**
 * OS-keychain-backed secret store using Electron safeStorage.
 * Keys are stored only as encrypted base64 blobs in <userData>/secrets/guide-ai-keys.enc.
 * Never falls back to plaintext storage when encryption is unavailable.
 */
class SecretStore {
  constructor(userDataDir, safeStorage) {
    this.userDataDir = userDataDir;
    this.safeStorage = safeStorage;
    this.secretsDir = path.join(userDataDir, 'secrets');
    this.filePath = path.join(this.secretsDir, 'guide-ai-keys.enc');
  }

  isAvailable() {
    return Boolean(this.safeStorage && typeof this.safeStorage.isEncryptionAvailable === 'function' && this.safeStorage.isEncryptionAvailable());
  }

  _readMap() {
    if (!fs.existsSync(this.filePath)) return {};
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch {
      return {};
    }
  }

  _writeMap(map) {
    fs.mkdirSync(this.secretsDir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // ignore chmod on Windows
    }
  }

  setKey(providerId, apiKey) {
    if (!this.isAvailable()) {
      throw new Error('OS keychain encryption is unavailable; cannot store API key securely.');
    }
    const clean = String(apiKey || '').trim();
    if (!clean) {
      this.clearKey(providerId);
      return false;
    }
    const encrypted = this.safeStorage.encryptString(clean);
    const map = this._readMap();
    map[String(providerId)] = Buffer.from(encrypted).toString('base64');
    this._writeMap(map);
    return true;
  }

  getKey(providerId) {
    if (!this.isAvailable()) return '';
    const map = this._readMap();
    const b64 = map[String(providerId)];
    if (!b64) return '';
    try {
      return this.safeStorage.decryptString(Buffer.from(b64, 'base64'));
    } catch {
      return '';
    }
  }

  hasKey(providerId) {
    const map = this._readMap();
    return Boolean(map[String(providerId)]);
  }

  clearKey(providerId) {
    const map = this._readMap();
    if (Object.prototype.hasOwnProperty.call(map, String(providerId))) {
      delete map[String(providerId)];
      this._writeMap(map);
    }
    return true;
  }
}

module.exports = { SecretStore };
