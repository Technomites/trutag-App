'use strict';

// Station API client (CONTRACT.md "Station API"). Main process only: it holds the station token
// and the operator session, neither of which is ever sent to the renderer.

class ApiError extends Error {
  constructor({ status = 0, code = 'server_error', message = '', field } = {}) {
    super(message || code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (field) this.field = field;
  }
  get offline() {
    return this.code === 'offline';
  }
}

// http:// only for this PC; everything else must be https:// because keys travel over it.
function normalizeBaseUrl(input) {
  const raw = String(input || '').trim().replace(/\/+$/, '');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new ApiError({ status: 400, code: 'validation', field: 'api_url', message: 'Enter the server address, like https://api.example.com' });
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    throw new ApiError({ status: 400, code: 'validation', field: 'api_url', message: 'Use an https:// address. http:// only works for this PC (localhost)' });
  }
  if (u.username || u.password || u.search || u.hash) {
    throw new ApiError({ status: 400, code: 'validation', field: 'api_url', message: 'Enter only the server address, without a path or query' });
  }
  return u.origin + (u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, ''));
}

class StationApi {
  constructor({ baseUrl, stationToken = null, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
    this.baseUrl = baseUrl;
    this.stationToken = stationToken;
    this.session = null;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  setBaseUrl(url) { this.baseUrl = url; }
  setStationToken(t) { this.stationToken = t; }
  setSession(s) { this.session = s; }

  async request(method, path, body, { auth = true, station = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (station && this.stationToken) headers['X-Station-Token'] = this.stationToken;
    if (auth && this.session) headers.Authorization = 'Bearer ' + this.session;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetch(this.baseUrl + '/station/api' + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        redirect: 'error',
      });
    } catch (e) {
      throw new ApiError({ code: 'offline', message: 'This PC can’t reach the server.' });
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    const text = await res.text().catch(() => '');
    if (text) {
      try { data = JSON.parse(text); } catch { data = null; }
    }
    if (!res.ok) {
      const e = (data && data.error) || {};
      // A gateway in front of an API that is down looks like being offline to the operator.
      if (!data && [502, 503, 504].includes(res.status)) throw new ApiError({ status: res.status, code: 'offline', message: 'This PC can’t reach the server.' });
      throw new ApiError({ status: res.status, code: e.code || (res.status >= 500 ? 'server_error' : 'error'), message: e.message || `Server answered ${res.status}`, field: e.field });
    }
    return data || {};
  }

  connect(token) { return this.request('POST', '/connect', { token }, { auth: false, station: false }); }
  signIn(body) { return this.request('POST', '/sign-in', body, { auth: false }); }
  signOut() { return this.request('POST', '/sign-out', {}); }
  batches() { return this.request('GET', '/batches'); }
  startRun(batchId, howMany) { return this.request('POST', '/runs', { batch_id: batchId, how_many: howMany }); }
  next(runId) { return this.request('POST', `/runs/${runId}/next`, {}); }
  keys(runId, serial, uid) { return this.request('POST', `/runs/${runId}/keys`, { serial, uid }); }
  result(runId, body) { return this.request('POST', `/runs/${runId}/result`, body); }
  finish(runId) { return this.request('POST', `/runs/${runId}/finish`, {}); }
}

module.exports = { StationApi, ApiError, normalizeBaseUrl };
