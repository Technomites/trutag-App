'use strict';

// TRUTAG Signal · Encoding station — Electron main process.
// Holds the station token (encrypted at rest), the operator session, the reader and each tag's
// keys. The renderer is local files only and talks to us through the preload bridge.

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, Menu, dialog, safeStorage, session } = require('electron');
const { Config } = require('./config');
const { StationApi, ApiError, normalizeBaseUrl } = require('./api');
const { Engine } = require('./engine');
const { ReaderManager } = require('./reader');
const { loadNtag424, SIM_ID } = require('./reader/simulated');

const RENDERER_DIR = path.join(__dirname, 'renderer');
const INDEX_HTML = path.join(RENDERER_DIR, 'index.html');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
  app.whenReady().then(boot);
}

app.on('window-all-closed', () => app.quit());

// Every new web contents: no new windows, no navigation away from the app, no webviews.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e, url) => {
    if (url !== fileUrl(INDEX_HTML)) e.preventDefault();
  });
  contents.on('will-redirect', (e) => e.preventDefault());
  contents.on('will-attach-webview', (e) => e.preventDefault());
});

function fileUrl(p) {
  return require('node:url').pathToFileURL(p).toString();
}

let win = null;
let engine = null;
let config = null;
let api = null;
let readers = null;

function log(...args) {
  if (!app.isPackaged) console.log('[station]', ...args);
}

function allowSimulator() {
  const v = config.get('simulator');
  return v == null ? !app.isPackaged : !!v;
}

function lockDownSession() {
  const ses = session.defaultSession;
  // The renderer never needs the network: block every non-file request it could make.
  ses.webRequest.onBeforeRequest((details, cb) => {
    const ok = details.url.startsWith('file:') || details.url.startsWith('devtools:') || details.url.startsWith('chrome-extension:');
    cb({ cancel: !ok });
  });
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onHeadersReceived((details, cb) => {
    cb({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': ["default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"],
      },
    });
  });
}

function buildMenu() {
  const view = [
    { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' },
  ];
  if (!app.isPackaged) view.push({ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Station', submenu: [{ role: 'quit', label: 'Quit' }] },
    { label: 'View', submenu: view },
  ]));
}

async function boot() {
  config = new Config({ dir: app.getPath('userData'), safeStorage });
  lockDownSession();
  buildMenu();

  let baseUrl;
  try { baseUrl = normalizeBaseUrl(config.get('apiUrl')); } catch { baseUrl = 'http://localhost:4200'; }
  const token = config.getToken();
  api = new StationApi({ baseUrl, stationToken: token });

  let pcsc = null;
  try {
    pcsc = require('./reader/pcsc');
    if (!pcsc.pcscAvailable()) {
      log('PC/SC unavailable:', pcsc.pcscUnavailableReason());
      pcsc = null;
    }
  } catch (e) {
    log('PC/SC failed to load:', e.message);
    pcsc = null;
  }
  readers = new ReaderManager({ pcsc, allowSimulator });

  engine = new Engine({
    api,
    readers,
    loadNtag: loadNtag424,
    initial: { hasToken: !!token, station: config.get('station') },
    persist: {
      saveStation: (t, st) => config.setToken(t, st),
      clearToken: () => config.clearToken(),
      saveReader: (id) => config.set('readerId', id),
    },
    log,
  });
  engine.on('state', (s) => {
    if (win && !win.isDestroyed()) win.webContents.send('station:state', s);
  });

  engine.refreshReaders();
  const def = readers.pickDefault(config.get('readerId'));
  if (def) {
    try { engine.setReader(def); } catch (e) { log('reader select failed', e.message); }
  }
  readers.watch(() => {
    const list = engine.refreshReaders();
    // Auto-pick a reader that was just plugged in when none is chosen.
    if (!readers.selectedId) {
      const pick = readers.pickDefault(config.get('readerId'));
      if (pick && list.some((r) => r.id === pick)) {
        try { engine.setReader(pick); } catch { /* busy */ }
      }
    }
  });

  registerIpc();
  createWindow();
  if (token) engine.verifyStation(token);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: config.get('theme') === 'light' ? '#F6F7F4' : '#0B0204',
    title: 'TRUTAG Encoding station',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(INDEX_HTML);
  win.on('closed', () => { win = null; });
}

// Only our own page may call the bridge.
function trusted(event) {
  const url = event.senderFrame && event.senderFrame.url;
  return url === fileUrl(INDEX_HTML);
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trusted(event)) throw new Error('Blocked');
    try {
      return await fn(...args);
    } catch (e) {
      log(channel, 'failed:', e && e.message);
      return { ok: false, error: { code: e.code || 'error', message: e.message || 'Something went wrong.', field: e.field } };
    }
  });
}

const str = (v, max = 512) => (typeof v === 'string' ? v.slice(0, max) : '');

function registerIpc() {
  handle('station:getState', () => engine.snapshot());
  handle('station:getConfig', () => ({ ...config.publicView(), simulator: allowSimulator(), packaged: app.isPackaged }));

  handle('station:connect', (token) => engine.connect(str(token, 200)));
  handle('station:signIn', (b) => engine.signIn({ email: str(b && b.email, 254), password: str(b && b.password, 256), code: str(b && b.code, 16) }));
  handle('station:signOut', () => engine.signOut());
  handle('station:listBatches', async () => { await engine.loadBatches(); return { ok: true }; });
  handle('station:startRun', (b) => engine.loadBatch({ batchId: b && b.batchId, howMany: b && b.howMany != null ? str(String(b.howMany), 8) : '' }));
  handle('station:start', () => { engine.start(); return { ok: true }; });
  handle('station:pause', () => { engine.pause(); return { ok: true }; });
  handle('station:finish', () => engine.finish());
  handle('station:backToBatches', () => { engine.backToBatches(); return { ok: true }; });
  handle('station:retry', () => engine.retry());
  handle('station:clearError', () => { engine.clearError(); return { ok: true }; });
  handle('station:listReaders', () => engine.refreshReaders());
  handle('station:setReader', (id) => { engine.setReader(str(id, 300) || null); return { ok: true }; });

  handle('station:setApiUrl', (url) => {
    try {
      const u = normalizeBaseUrl(str(url, 300));
      config.set('apiUrl', u);
      api.setBaseUrl(u);
      return { ok: true, apiUrl: u };
    } catch (e) {
      if (e instanceof ApiError) return { ok: false, error: { code: e.code, message: e.message, field: e.field } };
      throw e;
    }
  });
  handle('station:setTheme', (t) => { config.set('theme', t === 'light' ? 'light' : 'dark'); return { ok: true }; });
  handle('station:setSimulator', (on) => {
    config.set('simulator', !!on);
    if (!on && readers.selectedId === SIM_ID) engine.setReader(null);
    engine.refreshReaders();
    return { ok: true };
  });

  handle('station:simulate', async (action, opts) => {
    if (!allowSimulator() || readers.selectedId !== SIM_ID) return { ok: false, error: { code: 'no_simulator', message: 'Choose the simulated reader first.' } };
    const allowed = ['place', 'place_not_blank', 'place_fail', 'remove', 'unplug', 'plug'];
    if (!allowed.includes(action)) return { ok: false };
    const step = opts && Number(opts.step);
    await readers.sim.simulate(action, { step: step >= 1 && step <= 6 ? step : 5 });
    return { ok: true };
  });

  handle('station:exportLog', async () => {
    const s = engine.snapshot();
    const src = s.summary ? s.summary.log : s.log;
    const run = s.summary ? s.summary.run : s.run;
    if (!src || !src.length) return { ok: false, error: { code: 'empty', message: 'Nothing to export yet.' } };
    const name = `trutag-${(run && run.batch_code) || 'batch'}-run-${(run && run.id) || 'log'}.csv`.replace(/[^\w.-]+/g, '_');
    const r = await dialog.showSaveDialog(win, {
      title: 'Export batch log',
      defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, toCsv(run, src), 'utf8');
    return { ok: true, file: path.basename(r.filePath) };
  });

}

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // no formulas when opened in Excel
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(run, rows) {
  const head = ['client', 'batch', 'product', 'key_batch', 'serial', 'uid', 'outcome', 'step', 'reason', 'at'];
  const lines = [head.join(',')];
  for (const r of [...rows].reverse()) {
    lines.push([
      run && run.client_name, run && run.batch_code, run && run.product_name, run && run.key_batch_code,
      r.serial, r.uid, r.outcome === 'set_aside' ? 'set aside' : r.outcome, r.step, r.reason, r.at,
    ].map(csvCell).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

module.exports = { toCsv };
