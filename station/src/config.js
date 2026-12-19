'use strict';

// station.json in Electron's userData folder. The station token is stored encrypted with
// safeStorage (Windows DPAPI, tied to this Windows user); it is never written in plain text.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_API_URL = 'http://localhost:4200';

class Config {
  constructor({ dir, safeStorage, defaults = {} }) {
    this.file = path.join(dir, 'station.json');
    this.safe = safeStorage;
    this.data = { apiUrl: DEFAULT_API_URL, tokenEnc: null, station: null, theme: 'dark', readerId: null, simulator: null, ...defaults };
    this.memToken = null; // used only when OS encryption is unavailable (never persisted)
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (raw && typeof raw === 'object') Object.assign(this.data, raw);
    } catch { /* first run */ }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get(key) { return this.data[key]; }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  encryptionAvailable() {
    try { return !!(this.safe && this.safe.isEncryptionAvailable()); } catch { return false; }
  }

  getToken() {
    if (this.memToken) return this.memToken;
    if (!this.data.tokenEnc || !this.encryptionAvailable()) return null;
    try {
      return this.safe.decryptString(Buffer.from(this.data.tokenEnc, 'base64'));
    } catch {
      return null; // copied from another PC/user: DPAPI can't open it
    }
  }

  setToken(token, station) {
    if (this.encryptionAvailable()) {
      this.data.tokenEnc = this.safe.encryptString(token).toString('base64');
      this.memToken = null;
    } else {
      this.data.tokenEnc = null;
      this.memToken = token;
    }
    this.data.station = station ? { id: station.id, name: station.name, location: station.location } : null;
    this.save();
  }

  clearToken() {
    this.data.tokenEnc = null;
    this.memToken = null;
    this.save();
  }

  publicView() {
    return {
      apiUrl: this.data.apiUrl,
      theme: this.data.theme === 'light' ? 'light' : 'dark',
      station: this.data.station,
      hasToken: !!this.getToken(),
      encryption: this.encryptionAvailable(),
      simulator: !!this.data.simulator,
    };
  }
}

module.exports = { Config, DEFAULT_API_URL };
