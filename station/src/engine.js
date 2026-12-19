'use strict';

// Encoding station state machine (design/docs/03 F12 + F13). Runs in the MAIN process.
// It owns the API client (station token + operator session) and the per-tag keys; the renderer
// only ever receives snapshot() — never a token, a session or a key.
//
// Screens: connect | revoked | signin | idle | ready | encoding | saved | set_aside |
//          reader_lost | offline | finished

const { EventEmitter } = require('node:events');
const { ApiError } = require('./api');

const STEP_NAMES = ['Read UID', 'Write link', 'Signed link', 'Change keys', 'Lock', 'Test read'];
const TOKEN_RE = /^stn_[A-Za-z0-9_-]{20,}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const READER_CODES = new Set(['reader_lost', 'card_removed', 'no_card', 'busy', 'reader_error']);

function msg(code, message, field) {
  return { code, message, ...(field ? { field } : {}) };
}

function wipe(keys) {
  if (!keys) return;
  for (const k of Object.values(keys)) if (Buffer.isBuffer(k)) k.fill(0);
}

function toHexUid(uid) {
  if (uid == null) return null;
  if (Buffer.isBuffer(uid) || uid instanceof Uint8Array) return Buffer.from(uid).toString('hex').toUpperCase();
  return String(uid).replace(/[^0-9a-f]/gi, '').toUpperCase();
}

function parseKeys(k) {
  const out = {};
  for (const name of ['k0', 'k1', 'k2', 'k3', 'k4']) {
    const hex = k && k[name];
    if (typeof hex !== 'string' || !/^[0-9a-fA-F]{32}$/.test(hex)) {
      wipe(out);
      throw new ApiError({ status: 500, code: 'server_error', message: 'The server sent keys this station can’t use.' });
    }
    out[name] = Buffer.from(hex, 'hex');
  }
  return out;
}

// Link written to the tag: <VERIFY_BASE_URL>/t/<KEYBATCH> (ntag424 adds ?picc=..&cmac=..).
function sdmBaseUrl(sdm) {
  const base = String((sdm && sdm.base_url) || '').replace(/\/+$/, '');
  if (!base) throw new ApiError({ status: 500, code: 'server_error', message: 'The server sent no link for this tag.' });
  if (/\/t\/[^/]+$/.test(base) || !sdm.key_batch_code) return base;
  return `${base}/t/${encodeURIComponent(sdm.key_batch_code)}`;
}

function readerErrorOf(e) {
  if (!e) return null;
  if (e.name === 'ReaderError' || (READER_CODES.has(e.code) && !(e instanceof ApiError))) return e;
  if (e.cause) return readerErrorOf(e.cause);
  return null;
}

class Engine extends EventEmitter {
  constructor({ api, readers, loadNtag, persist = {}, initial = {}, log = () => {} }) {
    super();
    this.api = api;
    this.readers = readers;
    this.loadNtag = loadNtag;
    this.persist = persist; // { saveStation(token, station), clearToken(), saveReader(id) }
    this.logger = log;
    this.s = {
      screen: initial.hasToken ? 'signin' : 'connect',
      station: initial.station || null,
      operator: null,
      reader: { id: null, name: null, simulated: false, connected: false, card: false },
      readers: [],
      batches: [],
      batchesLoading: false,
      run: null,
      serial: null, // reserved serial: kept after a set-aside, cleared after a save
      tag: null, // { serial, index, step, failedStep, uid, phase }
      outcome: null, // last tag result shown on saved / set_aside
      paused: false,
      pauseRequested: false,
      log: [],
      summary: null,
      busy: null,
      error: null, // { scope, code, message, field }
      notice: null,
      pendingResult: null, // a result the server hasn't recorded yet (offline)
      lastScreen: null,
    };
    this.busyTag = false;
    this.awaitingRemoval = false;
    this.readerStatus = { connected: false, card: false };
    this.readerLostDuringTag = false;
    readers.on('status', (st) => this.onReaderStatus(st));
  }

  // ---------- state ----------
  set(patch) {
    Object.assign(this.s, patch);
    this.emit('state', this.snapshot());
  }

  snapshot() {
    const s = this.s;
    return JSON.parse(JSON.stringify({
      screen: s.screen,
      station: s.station,
      operator: s.operator,
      reader: s.reader,
      readers: s.readers,
      batches: s.batches,
      batchesLoading: s.batchesLoading,
      run: s.run,
      nextSerial: s.serial || (s.run && s.run.next_serial) || null,
      tag: s.tag,
      outcome: s.outcome,
      paused: s.paused,
      pauseRequested: s.pauseRequested,
      log: s.log,
      summary: s.summary,
      busy: s.busy,
      error: s.error,
      notice: s.notice,
      pendingResult: s.pendingResult ? { outcome: s.pendingResult.outcome, serial: s.pendingResult.serial } : null,
      stepNames: STEP_NAMES,
    }));
  }

  // ---------- readers ----------
  refreshReaders() {
    const list = this.readers.list();
    this.set({ readers: list });
    return list;
  }

  setReader(id) {
    if (this.busyTag) throw new Error('Wait until this tag is saved');
    const r = this.readers.select(id || null);
    if (this.persist.saveReader) this.persist.saveReader(id || null);
    const info = this.s.readers.find((x) => x.id === id) || (r ? { name: r.name, simulated: r.simulated } : {});
    this.readerStatus = this.readers.status();
    this.awaitingRemoval = this.readerStatus.card;
    this.set({ reader: { id: id || null, name: info.name || null, simulated: !!info.simulated, ...this.readerStatus } });
  }

  onReaderStatus(st) {
    const prev = this.readerStatus;
    this.readerStatus = { connected: !!st.connected, card: !!st.card };
    this.set({ reader: { ...this.s.reader, ...this.readerStatus } });
    const runScreens = ['ready', 'encoding', 'saved', 'set_aside'];
    if (!st.connected && prev.connected && this.s.run && runScreens.includes(this.s.screen)) {
      if (this.busyTag) {
        this.readerLostDuringTag = true; // the running tag fails and routes to reader_lost
      } else {
        this.set({ screen: 'reader_lost', lastScreen: this.s.screen, notice: null });
      }
      return;
    }
    if (!st.card) this.awaitingRemoval = false;
    if (st.card && !prev.card) this.maybeStartTag();
  }

  maybeStartTag() {
    const s = this.s;
    if (this.busyTag || !s.run || this.awaitingRemoval || !this.readerStatus.card) return;
    if (s.screen === 'encoding' && s.tag && s.tag.step === 0) return this.encodeOne();
    if ((s.screen === 'saved' || s.screen === 'set_aside') && !s.paused && s.run.left > 0) return this.encodeOne();
  }

  // ---------- station connection ----------
  async connect(token) {
    const t = String(token || '').trim();
    if (!t) return this.fail('connect', msg('validation', 'Paste the token from the iinovon console', 'token'));
    if (!TOKEN_RE.test(t)) return this.fail('connect', msg('validation', 'That isn’t a station token. It starts with stn_', 'token'));
    this.set({ busy: 'connect', error: null });
    try {
      const r = await this.api.connect(t);
      this.api.setStationToken(t);
      if (this.persist.saveStation) this.persist.saveStation(t, r.station);
      this.set({ busy: null, screen: 'signin', station: r.station, error: null, notice: { code: 'connected' } });
      return { ok: true };
    } catch (e) {
      return this.fail('connect', this.describe(e, 'token'));
    }
  }

  // Re-check the stored token at start-up (refreshes the station name; spots a revoked PC).
  async verifyStation(token) {
    try {
      const r = await this.api.connect(token);
      if (r && r.station) {
        if (this.persist.saveStation) this.persist.saveStation(token, r.station);
        this.set({ station: r.station });
      }
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'station_revoked' || (e.status === 400 && e.field === 'token'))) this.revoked();
    }
  }

  revoked() {
    if (this.persist.clearToken) this.persist.clearToken();
    this.api.setStationToken(null);
    this.api.setSession(null);
    this.busyTag = false;
    this.set({ screen: 'revoked', operator: null, run: null, serial: null, tag: null, busy: null, error: null, notice: null, pendingResult: null, log: [], summary: null });
  }

  // ---------- operator ----------
  async signIn({ email, password, code } = {}) {
    const errors = [];
    const em = String(email || '').trim();
    const cd = String(code || '').replace(/\s/g, '');
    if (!em) errors.push(msg('validation', 'Enter your email', 'email'));
    else if (!EMAIL_RE.test(em)) errors.push(msg('validation', 'Enter a valid email address', 'email'));
    if (!password) errors.push(msg('validation', 'Enter your password', 'password'));
    if (cd && !/^\d{6}$/.test(cd)) errors.push(msg('validation', 'Enter the 6-digit code, or leave it empty', 'code'));
    if (errors.length) {
      this.set({ error: { scope: 'signin', ...errors[0], all: errors } });
      return { ok: false, errors };
    }
    this.set({ busy: 'signin', error: null, notice: null });
    try {
      const r = await this.api.signIn({ email: em, password, code: cd });
      this.api.setSession(r.session_token);
      this.set({ busy: null, operator: r.operator, screen: 'idle', error: null, summary: null });
      this.loadBatches();
      return { ok: true };
    } catch (e) {
      return this.fail('signin', this.describe(e));
    }
  }

  async signOut() {
    if (this.busyTag) return { ok: false };
    if (this.s.run) {
      try { await this.api.finish(this.s.run.id); } catch { /* best effort */ }
    }
    try { await this.api.signOut(); } catch { /* best effort */ }
    this.api.setSession(null);
    this.set({ screen: this.api.stationToken ? 'signin' : 'connect', operator: null, run: null, serial: null, tag: null, outcome: null, log: [], summary: null, busy: null, error: null, notice: { code: 'signed_out' }, pendingResult: null, paused: false, pauseRequested: false });
    return { ok: true };
  }

  sessionEnded() {
    this.api.setSession(null);
    this.busyTag = false;
    this.set({ screen: 'signin', operator: null, run: null, serial: null, tag: null, busy: null, error: { scope: 'signin', code: 'session_expired', message: 'Your session ended. Sign in again to carry on.' } });
  }

  // ---------- batches & runs ----------
  async loadBatches() {
    this.set({ batchesLoading: true });
    try {
      const r = await this.api.batches();
      this.set({ batches: r.items || [], batchesLoading: false });
    } catch (e) {
      this.set({ batchesLoading: false });
      this.handleCommon(e, 'idle');
    }
  }

  async loadBatch({ batchId, howMany } = {}) {
    const batch = this.s.batches.find((b) => String(b.id) === String(batchId));
    if (!batch) return this.fail('load', msg('validation', 'Choose a batch', 'batch'));
    const hm = String(howMany == null ? '' : howMany).trim();
    let n = null;
    if (hm) {
      if (!/^\d+$/.test(hm) || Number(hm) < 1 || Number(hm) > batch.left) {
        return this.fail('load', msg('validation', `Enter 1 to ${batch.left}, or leave it empty for all left`, 'how_many'));
      }
      n = Number(hm);
    }
    this.set({ busy: 'load', error: null });
    try {
      const r = await this.api.startRun(batch.id, n);
      this.awaitingRemoval = this.readerStatus.card;
      this.set({ busy: null, run: r.run, serial: null, tag: null, outcome: null, log: [], summary: null, screen: 'ready', paused: false, pauseRequested: false, notice: null });
      return { ok: true };
    } catch (e) {
      return this.fail('load', this.describe(e, 'batch'));
    }
  }

  start() {
    const s = this.s;
    if (!s.run || this.busyTag) return;
    if (!['ready', 'saved', 'set_aside'].includes(s.screen)) return;
    if (s.run.left <= 0) return;
    if (!this.readerStatus.connected) {
      this.set({ screen: 'reader_lost', lastScreen: s.screen });
      return;
    }
    const index = (s.run.saved || 0) + (s.run.set_aside || 0) + 1;
    this.set({ screen: 'encoding', paused: false, pauseRequested: false, notice: null, outcome: null, tag: { serial: s.serial || s.run.next_serial, index, step: 0, failedStep: null, uid: null, phase: 'waiting' } });
    this.maybeStartTag();
  }

  // During a tag: "Pause after this tag" (toggle). Otherwise: pause now.
  pause() {
    const s = this.s;
    if (this.busyTag) {
      this.set({ pauseRequested: !s.pauseRequested });
      return;
    }
    if (['encoding', 'saved', 'set_aside'].includes(s.screen)) {
      this.set({ screen: 'ready', paused: false, pauseRequested: false, tag: null });
    }
  }

  async finish() {
    const s = this.s;
    if (!s.run || this.busyTag) return { ok: false };
    this.set({ busy: 'finish', error: null });
    try {
      const r = await this.api.finish(s.run.id);
      const run = r.run || s.run;
      const log = Array.isArray(r.log) ? r.log : s.log;
      this.set({ busy: null, screen: 'finished', summary: { run, log, nothingEncoded: !(run.saved || 0) && !(run.set_aside || 0) }, run: null, serial: null, tag: null, outcome: null, log: [], paused: false, pauseRequested: false });
      this.loadBatches();
      return { ok: true };
    } catch (e) {
      this.set({ busy: null });
      this.handleCommon(e, s.screen);
      return { ok: false };
    }
  }

  backToBatches() {
    if (this.s.screen !== 'finished') return;
    this.set({ screen: 'idle', summary: null });
    this.loadBatches();
  }

  async retry() {
    const s = this.s;
    if (s.screen === 'reader_lost') {
      this.readerStatus = this.readers.status();
      if (!this.readerStatus.connected) {
        this.set({ reader: { ...s.reader, ...this.readerStatus }, notice: { code: 'still_no_reader' } });
        return { ok: false };
      }
      this.awaitingRemoval = this.readerStatus.card;
      this.set({ screen: 'ready', notice: null, tag: null, paused: false, pauseRequested: false });
      return { ok: true };
    }
    if (s.screen !== 'offline') return { ok: false };
    this.set({ busy: 'retry', notice: null });
    try {
      await this.api.batches();
      if (s.pendingResult) {
        const p = s.pendingResult;
        const r = await this.api.result(s.run.id, p);
        this.set({ pendingResult: null, run: r.run || s.run });
        if (p.outcome === 'saved') {
          this.set({ busy: null, screen: 'saved', paused: true });
          return { ok: true };
        }
      }
      if (s.run) {
        this.awaitingRemoval = this.readerStatus.card;
        this.set({ busy: null, screen: 'ready', tag: null, notice: { code: 'back_online' } });
      } else if (this.s.operator) {
        this.set({ busy: null, screen: 'idle', notice: { code: 'back_online' } });
        this.loadBatches();
      } else {
        this.set({ busy: null, screen: 'signin' });
      }
      return { ok: true };
    } catch (e) {
      this.set({ busy: null });
      this.handleCommon(e, 'offline');
      return { ok: false };
    }
  }

  // ---------- one tag ----------
  async encodeOne() {
    if (this.busyTag) return;
    this.busyTag = true;
    this.readerLostDuringTag = false;
    const run = this.s.run;
    const index = (run.saved || 0) + (run.set_aside || 0) + 1;
    let card = null;
    let keys = null;
    let uid = null;
    let serial = this.s.serial;
    let step = 1;
    let keysIssued = false;
    const tag = (patch) => this.set({ tag: { ...this.s.tag, ...patch } });
    try {
      this.set({ screen: 'encoding', outcome: null, notice: null, tag: { serial, index, step: 1, failedStep: null, uid: null, phase: 'uid' } });
      if (!serial) {
        const r = await this.api.next(run.id);
        serial = r.serial;
        this.set({ serial });
        tag({ serial });
      }
      card = await this.readers.connect();
      const transceive = (apdu) => card.transceive(apdu);
      const ntag = await this.loadNtag();
      uid = toHexUid(await new ntag.Ntag424(transceive).getUid());
      tag({ uid, phase: 'keys' });
      const k = await this.api.keys(run.id, serial, uid);
      keysIssued = true;
      keys = parseKeys(k.keys);
      const baseUrl = sdmBaseUrl(k.sdm);
      tag({ phase: 'personalize' });
      await ntag.personalize({
        transceive,
        keys,
        baseUrl,
        onStep: (n) => {
          step = n;
          tag({ step: n });
        },
      });
      wipe(keys);
      keys = null;
      step = 6;
      const result = { serial, uid, outcome: 'saved', step: 6, ...(this.s.reader.simulated ? { reason: 'simulated reader' } : {}) };
      const entry = { serial, uid, outcome: 'saved', step: 6, reason: null, at: new Date().toISOString() };
      this.s.log = [entry, ...this.s.log];
      this.set({ serial: null });
      this.awaitingRemoval = true;
      await this.postResult(result, { serial, uid, step: 6, kind: 'saved' });
      const paused = this.s.pauseRequested || (this.s.run && this.s.run.left <= 0);
      this.set({ screen: 'saved', tag: { ...this.s.tag, step: 6, phase: 'done' }, outcome: { kind: 'saved', serial, uid, step: 6, last: this.s.run.left <= 0 }, paused, pauseRequested: false });
    } catch (e) {
      wipe(keys);
      keys = null;
      await this.tagFailed(e, { serial, uid, step, keysIssued, index });
    } finally {
      wipe(keys);
      if (card) {
        try { card.close(); } catch { /* ignore */ }
      }
      this.busyTag = false;
    }
    // A new tag may already be waiting (e.g. operator swapped quickly).
    if (this.s.screen === 'saved' || this.s.screen === 'set_aside') setTimeout(() => this.maybeStartTag(), 0);
  }

  async postResult(body, ctx) {
    try {
      const r = await this.api.result(this.s.run.id, body);
      if (r && r.run) this.set({ run: r.run });
      else this.bumpRun(body.outcome);
    } catch (e) {
      if (e instanceof ApiError && e.offline) {
        this.bumpRun(body.outcome);
        this.set({ pendingResult: body });
      }
      throw Object.assign(e, { resultCtx: ctx });
    }
  }

  bumpRun(outcome) {
    const run = { ...this.s.run };
    if (outcome === 'saved') {
      run.saved = (run.saved || 0) + 1;
      run.left = Math.max(0, (run.left || 0) - 1);
    } else {
      run.set_aside = (run.set_aside || 0) + 1;
    }
    this.set({ run });
  }

  async tagFailed(e, { serial, uid, step, keysIssued }) {
    // Errors after the tag was saved (posting the result) keep the tag as saved.
    if (e.resultCtx && e.resultCtx.kind === 'saved') {
      if (e instanceof ApiError && e.offline) {
        this.set({ screen: 'offline', lastScreen: 'saved', outcome: { kind: 'saved', serial, uid, step: 6 } });
        return;
      }
      return this.handleCommon(e, 'saved');
    }
    if (e.resultCtx) return this.handleCommon(e, 'set_aside');

    const rerr = readerErrorOf(e);
    if (this.readerLostDuringTag || (rerr && rerr.code === 'reader_lost')) {
      if (keysIssued && step >= 2) await this.reportSetAside({ serial, uid, step, reason: 'reader_lost' });
      this.set({ screen: 'reader_lost', lastScreen: 'encoding', tag: { ...this.s.tag, failedStep: step } });
      return;
    }
    if (rerr && rerr.code === 'no_card' && !uid) {
      // The tag left before we could read it: just wait for it again.
      this.set({ tag: { ...this.s.tag, step: 0, phase: 'waiting' } });
      return;
    }
    if (e instanceof ApiError) {
      if (['station_revoked', 'unauthenticated', 'session_expired', 'offline'].includes(e.code) || e.status === 401 || e.status === 403) {
        return this.handleCommon(e, 'encoding');
      }
      // The server refused this tag (e.g. UID already encoded): set it aside, nothing was written.
      const failedStep = 1;
      return this.setAsideAndReport({ serial, uid, step: failedStep, kind: 'refused', reason: e.code, message: e.message }, !!uid);
    }
    // Tag-level failure (Ntag424Error or the tag moving off the reader).
    const failedStep = Number(e.step) || step || 1;
    let kind;
    if (e.code === 'not_blank') kind = 'not_blank';
    else if (e.code === 'wrong_chip') kind = 'wrong_chip';
    else if (rerr && rerr.code === 'card_removed') kind = failedStep >= 4 ? 'destroy_moved' : 'moved';
    else kind = failedStep >= 4 ? 'destroy' : 'step_failed';
    const reason = e.code === 'not_blank' ? 'not_blank' : e.code === 'wrong_chip' ? `wrong_chip: ${e.chip || ''}`.slice(0, 120) : rerr ? rerr.code : (e.code || 'step_failed') + (e.sw ? ` sw=${typeof e.sw === 'number' ? e.sw.toString(16) : e.sw}` : '');
    this.logger('tag failed', { step: failedStep, code: e.code, message: e.message });
    return this.setAsideAndReport({ serial, uid, step: failedStep, kind, reason, chip: e.chip }, !!(uid && keysIssued));
  }

  // Log the tag, tell the server (when it handed out keys for it), then show "Set this tag aside".
  async setAsideAndReport(a, report) {
    const entry = { serial: a.serial, uid: a.uid || '', outcome: 'set_aside', step: a.step, reason: a.reason || a.kind, at: new Date().toISOString() };
    this.s.log = [entry, ...this.s.log];
    if (report) await this.reportSetAside(a);
    else this.bumpRun('set_aside');
    if (this.s.screen !== 'encoding') return; // offline / revoked / signed out took over
    this.setAside(a);
  }

  setAside({ serial, uid, step, kind, message, chip }) {
    this.awaitingRemoval = this.readerStatus.card;
    this.set({ screen: 'set_aside', tag: { ...this.s.tag, failedStep: step }, outcome: { kind, serial, uid, step, message: message || null, chip: chip || null, keptSerial: serial }, paused: !!this.s.pauseRequested, pauseRequested: false });
  }

  async reportSetAside({ serial, uid, step, reason }) {
    try {
      await this.postResult({ serial, uid, outcome: 'set_aside', step, reason }, { kind: 'set_aside' });
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'station_revoked' || e.status === 401)) return this.handleCommon(e, 'set_aside');
      // Offline: pendingResult is queued and sent on Try again. Other errors: the local log keeps it.
      if (!(e instanceof ApiError && e.offline)) this.bumpRun('set_aside');
      else this.set({ screen: 'offline', lastScreen: 'set_aside' });
    }
  }

  // ---------- errors ----------
  describe(e, field) {
    if (e instanceof ApiError) {
      if (e.offline) return msg('offline', 'This PC can’t reach the server. Check the network cable or Wi-Fi, then try again.');
      return msg(e.code, e.message, e.field || (e.status === 400 ? field : undefined));
    }
    return msg('error', e && e.message ? e.message : 'Something went wrong.');
  }

  fail(scope, err) {
    if (err.code === 'station_revoked') {
      this.revoked();
      return { ok: false, error: err };
    }
    if ((err.code === 'unauthenticated' || err.code === 'session_expired') && scope !== 'signin') {
      this.sessionEnded();
      return { ok: false, error: err };
    }
    if (err.code === 'offline' && !['signin', 'connect'].includes(scope)) {
      this.set({ busy: null, screen: 'offline', lastScreen: this.s.screen });
      return { ok: false, error: err };
    }
    this.set({ busy: null, error: { scope, ...err } });
    return { ok: false, error: err };
  }

  handleCommon(e, from) {
    if (e instanceof ApiError) {
      if (e.code === 'station_revoked') return this.revoked();
      if (e.status === 401 || e.code === 'unauthenticated' || e.code === 'session_expired') return this.sessionEnded();
      if (e.offline) return this.set({ screen: 'offline', lastScreen: from, busy: null });
    }
    this.logger('error', e);
    this.set({ busy: null, error: { scope: from, ...this.describe(e) } });
  }

  clearError() {
    this.set({ error: null });
  }
}

module.exports = { Engine, STEP_NAMES, TOKEN_RE, sdmBaseUrl, toHexUid, parseKeys, wipe };
