'use strict';

// Reader selection: real PC/SC readers + the simulated reader. Re-emits the selected reader's
// 'status' events so the engine only ever talks to one object.

const { EventEmitter } = require('node:events');
const { SimulatedReader, SIM_ID, SIM_NAME } = require('./simulated');

class ReaderManager extends EventEmitter {
  constructor({ pcsc = null, allowSimulator = () => true, simulator = null } = {}) {
    super();
    this.pcsc = pcsc; // { listPcscReaders, PcscReader } or null (tests)
    this.allowSimulator = allowSimulator;
    this.sim = simulator || new SimulatedReader();
    this.current = null;
    this.onStatus = (s) => this.emit('status', s);
    this.watchTimer = null;
    this.lastList = '';
  }

  list() {
    const items = [];
    if (this.pcsc) {
      try {
        for (const name of this.pcsc.listPcscReaders()) items.push({ id: 'pcsc:' + name, name: shortName(name), fullName: name, simulated: false });
      } catch { /* PC/SC unavailable */ }
    }
    if (this.allowSimulator()) items.push({ id: SIM_ID, name: SIM_NAME, fullName: SIM_NAME, simulated: true });
    return items;
  }

  // Prefer the saved reader, then an ACR122U, then any PC/SC reader, then nothing.
  pickDefault(savedId) {
    const items = this.list();
    if (savedId && items.some((r) => r.id === savedId)) return savedId;
    const acr = items.find((r) => !r.simulated && /ACR122/i.test(r.fullName));
    if (acr) return acr.id;
    const real = items.find((r) => !r.simulated);
    return real ? real.id : null;
  }

  select(id) {
    if (this.current && this.current.id === id) return this.current;
    if (this.current) {
      this.current.off('status', this.onStatus);
      this.current.stop();
    }
    this.current = null;
    if (!id) {
      this.emit('status', { connected: false, card: false });
      return null;
    }
    if (id === SIM_ID) {
      if (!this.allowSimulator()) throw new Error('The simulated reader is turned off');
      this.current = this.sim;
    } else if (id.startsWith('pcsc:') && this.pcsc) {
      this.current = new this.pcsc.PcscReader(id.slice(5));
    } else {
      throw new Error('Unknown reader');
    }
    this.current.on('status', this.onStatus);
    this.current.start();
    this.emit('status', this.current.status());
    return this.current;
  }

  get selectedId() {
    return this.current ? this.current.id : null;
  }

  status() {
    return this.current ? this.current.status() : { connected: false, card: false };
  }

  connect() {
    if (!this.current) {
      const { ReaderError } = require('./errors');
      return Promise.reject(new ReaderError('reader_lost', 'No reader chosen'));
    }
    return this.current.connect();
  }

  // Tell the UI when readers are plugged in / out (list changes), every 1.5 s.
  watch(onChange) {
    if (this.watchTimer) return;
    this.lastList = JSON.stringify(this.list());
    this.watchTimer = setInterval(() => {
      const now = JSON.stringify(this.list());
      if (now !== this.lastList) {
        this.lastList = now;
        onChange(JSON.parse(now));
      }
    }, 1500);
    if (this.watchTimer.unref) this.watchTimer.unref();
  }

  stop() {
    clearInterval(this.watchTimer);
    this.watchTimer = null;
    if (this.current) this.current.stop();
  }
}

// "ACS ACR122 0" → "ACR122U" style short names for the dropdown; keep the rest readable.
function shortName(name) {
  if (/ACR122/i.test(name)) return name.replace(/^ACS\s+/i, '').replace(/ACR122\b/i, 'ACR122U').replace(/\s+0$/, '');
  return name;
}

module.exports = { ReaderManager, shortName };
