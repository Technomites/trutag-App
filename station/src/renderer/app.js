'use strict';
/* Encoding station renderer. Vanilla JS; all data comes from window.station (preload bridge).
   It never sees the station token, the operator session or any tag key. */
(function () {
  const api = window.station;
  const $ = (id) => document.getElementById(id);
  const STEP_SAY = {
    1: 'Reading the tag. Keep it still.',
    2: 'Writing the link. Keep the tag still.',
    3: 'Turning on the signed link. Keep the tag still.',
    4: 'Changing keys. Keep the tag still.',
    5: 'Locking the tag. Keep it still.',
    6: 'Test reading the tag. Keep it still.',
  };

  let S = null; // latest engine snapshot
  let cfg = {};
  let theme = 'dark';
  let stageKey = '';
  let lastScreen = null;
  // Sign-in screen → "Use a different station token": shows the token form while the current token stays saved.
  let changing = false;
  let lastAuthMode = null;
  let lastPolite = '';
  let lastAssertive = '';
  let liveFields = new Set(); // fields validated live after a failed submit

  // ---------- helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    }
    return el;
  }
  const svgNS = 'http://www.w3.org/2000/svg';

  function drawRings(svg, base) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    for (let i = 0; i < 10; i++) {
      const r = 60 + i * 38;
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', `M${450 - r} 460 A${r} ${r} 0 0 1 ${450 + r} 460`);
      // stroke-opacity, not opacity: the g-wave entry animation animates opacity to 1 and would override it.
      p.setAttribute('stroke-opacity', String(Math.max(0.04, base - i * (base / 10)).toFixed(2)));
      svg.appendChild(p);
    }
  }

  // Decorative rings only ever use the free band below the content (and, on the auth screen, left of the
  // sign-in panel), so they never run behind headings, text or controls. Too little room: they are hidden.
  const RING_RATIO = 900 / 460;
  function fitRings(svg, host, content, beside) {
    if (!svg || !host) return;
    const hr = host.getBoundingClientRect();
    if (!hr.height || !content) { svg.style.display = 'none'; return; }
    const cr = content.getBoundingClientRect();
    let hgt = Math.min(460, hr.top + host.clientHeight - cr.bottom - 24, host.clientHeight * 0.5);
    let maxW = host.clientWidth;
    if (beside) maxW = Math.min(maxW, beside.getBoundingClientRect().left - hr.left - 32);
    hgt = Math.min(hgt, maxW / RING_RATIO);
    if (!(hgt >= 96)) { svg.style.display = 'none'; return; }
    svg.style.display = 'block';
    svg.style.height = Math.floor(hgt) + 'px';
    svg.style.width = Math.floor(hgt * RING_RATIO) + 'px';
  }
  function fitAllRings() {
    if (!$('authView').hidden) fitRings(document.querySelector('.rings-auth'), $('authView'), document.querySelector('.auth-intro'), document.querySelector('.auth-panel'));
    if (!$('stationView').hidden) fitRings($('stageRings'), document.querySelector('.stage'), $('stage'), null);
  }
  let ringsFrame = 0;
  function queueFitRings() {
    if (ringsFrame) return;
    ringsFrame = requestAnimationFrame(() => { ringsFrame = 0; fitAllRings(); });
  }

  function announce(text, assertive) {
    const el = assertive ? $('liveAssertive') : $('livePolite');
    if (!text) return;
    if (assertive ? text === lastAssertive : text === lastPolite) return;
    if (assertive) lastAssertive = text; else lastPolite = text;
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 30);
  }

  let toastTimer = null;
  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
  }

  async function busy(btn, label, fn) {
    if (btn.getAttribute('aria-busy') === 'true') return;
    const old = btn.textContent;
    btn.textContent = label;
    btn.setAttribute('aria-busy', 'true');
    try { return await fn(); } finally { btn.textContent = old; btn.removeAttribute('aria-busy'); }
  }

  // Field errors: message under the field, aria-invalid, linked by aria-describedby.
  function setFieldError(inputId, errId, message) {
    const input = $(inputId);
    const err = $(errId);
    if (message) {
      err.textContent = message;
      err.hidden = false;
      input.setAttribute('aria-invalid', 'true');
    } else {
      err.textContent = '';
      err.hidden = true;
      input.removeAttribute('aria-invalid');
    }
  }
  function banner(id, text) {
    const b = $(id);
    b.textContent = text || '';
    b.hidden = !text;
  }

  // ---------- tooltip ----------
  // One shared bubble (#tip) for every element with data-tip. Shows after a short hover delay or
  // at once on keyboard focus; placed above the element (below if no room), clamped to the window.
  const tip = (() => {
    const box = $('tip');
    let cur = null;   // element the bubble is shown for
    let desc = null;  // element linked to it by aria-describedby (the focused control, or cur)
    let byFocus = false;
    let timer = null;
    const GAP = 8;
    const PAD = 8;

    function describe(el, on) {
      const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== 'tip');
      if (on) ids.push('tip');
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
    }
    function place() {
      if (!cur) return;
      const r = cur.getBoundingClientRect();
      const w = box.offsetWidth;
      const ht = box.offsetHeight;
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      let x = r.left + r.width / 2 - w / 2;
      x = Math.max(PAD, Math.min(x, vw - w - PAD));
      let y = r.top - ht - GAP;
      if (y < PAD) y = r.bottom + GAP;
      y = Math.max(PAD, Math.min(y, vh - ht - PAD));
      box.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    function show(el, focused) {
      clearTimeout(timer);
      const text = el.dataset.tip;
      if (!text || !el.isConnected) return;
      if (desc) describe(desc, false);
      cur = el;
      desc = focused || el;
      byFocus = !!focused;
      box.textContent = text;
      describe(desc, true);
      place();
      box.classList.add('on');
    }
    function hide() {
      clearTimeout(timer);
      if (desc) describe(desc, false);
      cur = null;
      desc = null;
      byFocus = false;
      box.classList.remove('on');
    }
    function later(el) {
      clearTimeout(timer);
      timer = setTimeout(() => show(el), 1500); // hover 1.5 s before a tooltip shows
    }
    // Elements with data-tip, else any button / link / checkbox / select, using its own label.
    const target = (n) => {
      if (!n || !n.closest) return null;
      const el = n.closest('[data-tip]');
      if (el) return el;
      const c = n.closest('button, a[href], summary, select, input[type="checkbox"], input[type="radio"]');
      if (!c) return null;
      const own = c.getAttribute('aria-label') || (c.labels && c.labels[0] ? c.labels[0].textContent : c.textContent) || '';
      const text = own.replace(/\s+/g, ' ').trim();
      if (!text) return null;
      c.dataset.tip = text;
      return c;
    };

    // One tooltip style: native title attributes become data-tip.
    document.querySelectorAll('[title]').forEach((el) => {
      if (!el.dataset.tip) el.dataset.tip = el.getAttribute('title');
      el.removeAttribute('title');
    });

    document.addEventListener('pointerover', (e) => {
      const el = target(e.target);
      if (!el) return;
      if (el === cur) { clearTimeout(timer); return; }
      later(el);
    });
    document.addEventListener('pointerout', (e) => {
      const el = target(e.target);
      if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
      if (byFocus && el === cur) { clearTimeout(timer); return; } // keyboard focus keeps it up
      hide();
    });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', (e) => {
      const el = target(e.target);
      if (el && e.target.matches(':focus-visible')) show(el, e.target); else hide();
    });
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur) hide(); });
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);

    // After a re-render: drop the bubble if its element went away, or refresh its text.
    function refresh() {
      if (!cur) return;
      if (!cur.isConnected || cur.closest('[hidden]') || !cur.dataset.tip) return hide();
      if (box.textContent !== cur.dataset.tip) { box.textContent = cur.dataset.tip; place(); }
    }
    return { hide, refresh };
  })();

  // ---------- dialog ----------
  let dlgReturn = null;
  function confirmDlg(title, body, okLabel, onOk) {
    dlgReturn = document.activeElement;
    $('dlgTitle').textContent = title;
    $('dlgBody').textContent = body;
    $('dlgOk').textContent = okLabel;
    $('dlgBg').hidden = false;
    $('dlgOk').onclick = () => { closeDlg(); onOk(); };
    $('dlgCancel').focus();
  }
  function closeDlg() {
    $('dlgBg').hidden = true;
    if (dlgReturn && dlgReturn.focus && document.contains(dlgReturn)) dlgReturn.focus();
  }
  $('dlgCancel').addEventListener('click', closeDlg);
  $('dlgBg').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeDlg(); }
    if (e.key === 'Tab') { // trap focus between the two buttons
      const f = [$('dlgCancel'), $('dlgOk')];
      const i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    }
  });

  // ---------- theme ----------
  function applyTheme(t) {
    theme = t === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    const b = $('themeBtn');
    b.setAttribute('aria-pressed', String(theme === 'light'));
    b.setAttribute('aria-label', 'Light mode');
  }
  $('themeBtn').addEventListener('click', () => {
    applyTheme(theme === 'light' ? 'dark' : 'light');
    api.setTheme(theme);
  });

  // ---------- status bar ----------
  function setStatus(id, text, kind, tipText) {
    const li = $(id);
    li.querySelector('.txt').textContent = text;
    li.dataset.tip = tipText;
    const dot = li.querySelector('.dot');
    dot.className = 'dot' + (kind === 'ok' ? ' ok' : kind === 'bad' ? ' bad' : '');
  }

  function renderStatus() {
    const r = S.reader || {};
    if (!r.id) setStatus('stReader', 'No reader chosen', 'bad', 'No NFC reader is chosen. Pick one in the Reader list after you sign in.');
    else if (r.connected) setStatus('stReader', r.simulated ? 'Simulated reader' : 'Reader connected', 'ok', r.simulated ? 'Using the simulated reader for demos and training. No real tag is written.' : `${r.name || 'The NFC reader'} is plugged in and ready.`);
    else setStatus('stReader', 'Reader not found', 'bad', 'The chosen reader isn’t answering. Check its USB cable, or choose another reader.');

    if (S.screen === 'offline') setStatus('stKeys', 'No connection to the server', 'bad', 'This PC can’t reach the server, so it can’t get tag keys. Encoding is stopped.');
    else if (S.run) setStatus('stKeys', 'Keys ' + (S.run.key_batch_code || ''), 'ok', 'The key batch on the server that this run’s tag keys and signed links come from.');
    else setStatus('stKeys', 'No batch loaded', 'muted', 'Load a batch to start a run. Its key batch shows here.');

    if (S.screen === 'revoked') setStatus('stOperator', 'Station revoked', 'bad', 'iinovon turned this station off. It needs a new station token.');
    else if (S.screen === 'connect') setStatus('stOperator', 'Station not set up', 'muted', 'This PC isn’t linked yet. Paste a station token to connect it.');
    else if (S.operator) setStatus('stOperator', 'Operator signed in', 'ok', `Signed in as ${S.operator.name || 'an operator'}.`);
    else setStatus('stOperator', 'Not signed in', 'muted', 'Nobody is signed in on this station.');

    const so = $('signOutBtn');
    so.hidden = !S.operator;
    so.disabled = S.screen === 'encoding';
    if (so.disabled) so.setAttribute('aria-describedby', 'stLock'); else so.removeAttribute('aria-describedby');
  }

  // ---------- auth screens ----------
  function stationLine() {
    const st = S.station;
    return st ? `Station ${st.name}${st.location ? ' · ' + st.location : ''}` : 'This PC';
  }

  function renderAuth() {
    if (S.screen !== 'signin') changing = false;
    const sc = S.screen === 'signin' && changing ? 'change' : S.screen;
    $('authView').hidden = false;
    $('stationView').hidden = true;
    const signIn = sc === 'signin';
    $('backToSignInBtn').hidden = sc !== 'change';
    $('signInForm').hidden = !signIn;
    $('tokenForm').hidden = signIn;
    if (sc === 'signin') {
      $('authEyebrow').textContent = stationLine() + ' · station token found';
      $('authTitle').textContent = 'Operator sign-in';
      $('authLead').textContent = 'Super Admins sign in with email and password; operators also enter their 6-digit code. This PC holds no keys; it asks the server for one tag’s keys at a time.';
    } else if (sc === 'revoked') {
      $('authEyebrow').textContent = (S.station ? `Station ${S.station.name}` : 'This PC') + ' · access turned off';
      $('authTitle').textContent = 'This station is turned off';
      $('authLead').textContent = 'iinovon turned this PC off, so it can’t ask for keys. Ask an iinovon Super Admin to add it again as a new station, then paste the new token below.';
      $('tokenLabel').textContent = 'New station token';
    } else if (sc === 'change') {
      $('authEyebrow').textContent = stationLine() + ' · change station';
      $('authTitle').textContent = 'Use a different station token';
      $('authLead').textContent = 'Paste the token of the station this PC should be. Get it from the iinovon console under Stations. The current token stays until the new one is accepted.';
      $('tokenLabel').textContent = 'New station token';
    } else {
      $('authEyebrow').textContent = 'This PC · not set up yet';
      $('authTitle').textContent = 'Connect this station';
      $('authLead').textContent = 'An iinovon Super Admin adds this PC in the console under Stations → Add station. Paste the token it shows below.';
      $('tokenLabel').textContent = 'Station token';
    }
    const err = S.error;
    if (signIn) {
      const all = err && err.scope === 'signin' ? (err.all || [err]) : [];
      setFieldError('email', 'emailErr', (all.find((x) => x.field === 'email') || {}).message);
      setFieldError('password', 'passwordErr', (all.find((x) => x.field === 'password') || {}).message);
      setFieldError('code', 'codeErr', (all.find((x) => x.field === 'code') || {}).message);
      const general = all.find((x) => !['email', 'password', 'code'].includes(x.field));
      banner('signInBanner', general ? general.message : '');
      const n = S.notice && S.notice.code;
      $('signInInfo').textContent = n === 'connected' ? 'Station connected. Sign in to start encoding.' : n === 'signed_out' ? 'Signed out.' : '';
      $('signInInfo').hidden = !(n === 'connected' || n === 'signed_out') || !!general;
      $('signInBtn').disabled = S.busy === 'signin';
    } else {
      const e = err && err.scope === 'connect' ? err : null;
      setFieldError('token', 'tokenErr', e && e.field === 'token' ? e.message : '');
      banner('tokenBanner', e && e.field !== 'token' ? e.message : '');
    }
    if (lastAuthMode !== sc) {
      lastAuthMode = sc;
      drawRings(document.querySelector('.rings-auth'), 0.4);
      if (sc === 'signin') {
        $('password').value = '';
        $('code').value = '';
        setTimeout(() => ($('email').value ? $('code') : $('email')).focus(), 0);
      } else {
        $('token').value = '';
        setTimeout(() => $('token').focus(), 0);
      }
    }
  }

  $('changeStationBtn').addEventListener('click', () => {
    changing = true;
    liveFields.delete('token');
    render(S);
  });
  $('backToSignInBtn').addEventListener('click', () => {
    changing = false;
    liveFields.delete('token');
    setFieldError('token', 'tokenErr', '');
    banner('tokenBanner', '');
    render(S);
  });

  $('pwEye').addEventListener('click', () => {
    const p = $('password');
    const show = p.type === 'password';
    p.type = show ? 'text' : 'password';
    $('pwEye').setAttribute('aria-pressed', String(show));
    $('pwEye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  // Validate on submit, then live on each field once it has an error.
  function validateSignIn() {
    const em = $('email').value.trim();
    const errs = {};
    if (!em) errs.email = 'Enter your email';
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) errs.email = 'Enter a valid email address';
    if (!$('password').value) errs.password = 'Enter your password';
    const cv = $('code').value.replace(/\s/g, '');
    if (cv && !/^\d{6}$/.test(cv)) errs.code = 'Enter the 6-digit code, or leave it empty';
    return errs;
  }
  function showSignInErrors(errs, focus) {
    for (const f of ['email', 'password', 'code']) {
      if (focus || liveFields.has(f)) setFieldError(f, f + 'Err', errs[f]);
    }
    if (focus) {
      Object.keys(errs).forEach((f) => liveFields.add(f));
      const first = ['email', 'password', 'code'].find((f) => errs[f]);
      if (first) $(first).focus();
    }
  }
  ['email', 'password', 'code'].forEach((f) => $(f).addEventListener('input', () => {
    if (liveFields.has(f)) showSignInErrors(validateSignIn(), false);
  }));
  $('code').addEventListener('input', () => {
    const d = $('code').value.replace(/\D/g, '').slice(0, 6);
    const v = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
    if ($('code').value !== v) $('code').value = v;
  });

  $('signInForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    banner('signInBanner', '');
    const errs = validateSignIn();
    if (Object.keys(errs).length) return showSignInErrors(errs, true);
    const r = await busy($('signInBtn'), 'Checking…', () => api.signIn({ email: $('email').value.trim(), password: $('password').value, code: $('code').value.replace(/\s/g, '') }));
    if (r && !r.ok) {
      $('code').value = '';
      const f = r.error && r.error.field;
      (f === 'email' ? $('email') : f === 'password' ? $('password') : f === 'code' ? $('code') : $('password')).focus();
    } else {
      $('password').value = '';
      liveFields = new Set();
    }
  });

  function tokenError() {
    const v = $('token').value.trim();
    if (!v) return 'Paste the token from the iinovon console';
    if (!/^stn_[A-Za-z0-9_-]{20,}$/.test(v)) return 'That isn’t a station token. It starts with stn_';
    return '';
  }
  $('token').addEventListener('input', () => {
    if (liveFields.has('token')) setFieldError('token', 'tokenErr', tokenError());
  });
  $('tokenForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    banner('tokenBanner', '');
    const err = tokenError();
    if (err) {
      liveFields.add('token');
      setFieldError('token', 'tokenErr', err);
      $('token').focus();
      return;
    }
    const r = await busy($('tokenBtn'), 'Connecting…', () => api.connect($('token').value.trim()));
    if (r && r.ok) {
      changing = false;
      $('token').value = '';
      liveFields.delete('token');
      toast('Station connected. Sign in to start encoding');
    } else {
      $('token').focus();
    }
  });

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api.setApiUrl($('apiUrl').value);
    if (r && r.ok) {
      $('apiUrl').value = r.apiUrl;
      setFieldError('apiUrl', 'apiUrlErr', '');
    } else {
      setFieldError('apiUrl', 'apiUrlErr', (r && r.error && r.error.message) || 'Enter the server address');
      $('apiUrl').focus();
      return;
    }
    const sim = $('simToggle').checked;
    if (sim !== !!cfg.simulator) {
      await api.setSimulator(sim);
      cfg.simulator = sim;
    }
    toast('Station settings saved');
  });

  // ---------- station screens ----------
  function counters(run, setAsideRed) {
    const sa = run ? run.set_aside || 0 : 0;
    return h('div', { class: 'counters' },
      h('div', { 'data-tip': 'Tags written, checked and recorded on the server in this run.' }, h('p', { class: 'k', text: 'Saved' }), h('p', { class: 'v', text: String(run ? run.saved || 0 : 0) })),
      h('div', { 'data-tip': 'Tags that failed in this run. Keep them apart; never use them.' }, h('p', { class: 'k', text: 'Set aside' }), h('p', { class: 'v' + (setAsideRed && sa ? ' bad' : ''), text: String(sa) })),
      h('div', { 'data-tip': 'Tags still to encode in this run.' }, h('p', { class: 'k', text: 'Left in this run' }), h('p', { class: 'v', text: String(run ? run.left : 0) })));
  }

  function steps(mode, step, failed) {
    // mode: idle | progress | done | failed
    const names = S.stepNames;
    const ol = h('ol', { class: 'steps', 'data-tip': 'The six steps each tag goes through, from reading it to a test read.', 'aria-label': mode === 'idle' ? 'Steps for this tag' : `Steps for this tag, step ${Math.max(1, step)} of 6` });
    names.forEach((name, i) => {
      const n = i + 1;
      let cls = '';
      let st = 'not started';
      if (mode === 'done' || (mode === 'progress' && n < step) || (mode === 'failed' && n < failed)) { cls = 'done'; st = 'done'; }
      else if (mode === 'progress' && n === step) { cls = 'active'; st = 'in progress'; }
      else if (mode === 'failed' && n === failed) { cls = 'failed'; st = 'failed'; }
      ol.appendChild(h('li', { class: cls }, h('span', { class: 'bar', 'aria-hidden': 'true' }), h('span', { class: 'lbl' }, `${n} · ${name}`, h('span', { class: 'vh', text: ', ' + st }))));
    });
    return ol;
  }

  function runLine(run, index) {
    const tail = index ? `tag ${Math.min(index, run.planned || index)} of ${run.planned} in this run` : `${run.planned} tag${run.planned === 1 ? '' : 's'} in this run · ${run.serial_from} to ${run.serial_to}`;
    return h('p', { class: 'sub', 'data-tip': 'Batch code · product · where you are in this run.', text: `${run.batch_code} · ${run.product_name} · ${tail}` });
  }

  function simBadge() {
    return S.reader && S.reader.simulated ? h('span', { class: 'sim-badge', 'data-tip': 'The simulated reader is in use. No real tag is written.', text: 'Simulated' }) : null;
  }

  function stepName(n) {
    return `${n} · ${S.stepNames[n - 1] || ''}`;
  }

  function setAsideCopy(o) {
    const kept = o.keptSerial ? ` Serial ${o.keptSerial} is kept for the next tag.` : '';
    switch (o.kind) {
      case 'not_blank':
        return ['This tag isn’t blank: it doesn’t accept the factory key. Nothing on it was changed.', 'Don’t put it back on the reader. Put a new tag on to carry on.' + kept];
      case 'wrong_chip':
        return [`This isn’t an NTAG 424 DNA tag${o.chip ? ` (the reader says: ${o.chip})` : ''}. Nothing on it was changed.`, 'Only NTAG 424 DNA tags can be encoded. Check the tag roll, then put an NTAG 424 DNA tag on to carry on.' + kept];
      case 'refused':
        return [`The server didn’t give keys for this tag: ${o.message || 'it can’t be used'} Nothing on it was changed.`, 'Don’t put it back on the reader. Put a new tag on to carry on.' + kept];
      case 'moved':
        return [`The tag moved off the reader at step ${stepName(o.step)}. Its keys weren’t changed.`, 'Set it aside; don’t use it in this run. Put a new tag on to carry on.' + kept];
      case 'step_failed':
        return [`Step ${stepName(o.step)} didn’t finish. Its keys weren’t changed.`, 'Set it aside; don’t use it in this run. Put a new tag on to carry on.' + kept];
      case 'destroy_moved':
        return [`The tag moved off the reader at step ${stepName(o.step)}. Its keys may already be changed.`, 'Set it aside and destroy it, so it is never used. Put a new tag on to carry on.' + kept];
      case 'destroy':
      default:
        return [`Step ${stepName(o.step)} didn’t finish. Its keys may already be changed.`, 'Set it aside and destroy it, so it is never used. Put a new tag on to carry on.' + kept];
    }
  }

  function stageFor() {
    const sc = S.screen;
    const run = S.run;
    const kids = [];
    let red = false;
    let polite = '';
    let assertive = '';
    const op = S.operator ? S.operator.name : 'Operator';
    if (sc === 'idle') {
      kids.push(h('p', { class: 'sub', text: `Signed in as ${op} on ${S.station ? S.station.name : 'this PC'}` }),
        h('h1', { class: 'headline', tabindex: '-1' }, 'Choose a batch', h('br'), 'to start.'),
        h('p', { class: 'say-lead', text: S.batchesLoading && !S.batches.length ? 'Loading batches…' : S.batches.length ? 'Pick the client, then its batch on the right, and press Load. Nothing touches a tag until you press Start.' : 'There are no open batches. A client admin creates batches in the dashboard; they show here once they have tags left.' }));
      polite = 'Choose a batch to start.';
      if (S.notice && S.notice.code === 'back_online') polite = 'Back online.';
    } else if (sc === 'ready') {
      const left = run.left;
      kids.push(runLine(run), h('p', { class: 'sub', 'data-tip': 'The serial number the next tag on the reader will get.', text: 'Next serial' }), h('h1', { class: 'hero after-label', tabindex: '-1' }, S.nextSerial || '—'));
      if (left > 0) {
        kids.push(h('p', { class: 'say' }, 'Press Start, then put one tag flat on the reader.', simBadge()), h('p', { class: 'say-sub', text: 'Keep other tags at least an arm’s length away.' }));
        polite = `Ready. Next serial ${S.nextSerial}. Press Start, then put one tag flat on the reader.`;
      } else {
        kids.push(h('p', { class: 'say', text: 'Every tag in this run is done.' }), h('p', { class: 'say-sub', text: 'Press Finish batch to see the summary.' }));
        polite = 'Every tag in this run is done. Press Finish batch.';
      }
      if (S.error && S.error.scope && ['ready', 'encoding', 'saved', 'set_aside'].includes(S.error.scope)) kids.push(h('p', { class: 'say-sub', text: S.error.message }));
      kids.push(steps('idle'), counters(run));
    } else if (sc === 'encoding') {
      const t = S.tag || {};
      kids.push(runLine(run, t.index), h('h1', { class: 'hero', tabindex: '-1' }, t.serial || S.nextSerial || '—'));
      let say;
      if (t.step === 0) say = 'Put one tag flat on the reader.';
      else if (t.phase === 'keys') say = 'Getting this tag’s keys from the server. Keep the tag still.';
      else say = STEP_SAY[t.step] || 'Working. Keep the tag still.';
      kids.push(h('p', { class: 'say ok' }, say, simBadge()));
      if (t.step === 0) kids.push(h('p', { class: 'say-sub', text: 'Keep other tags at least an arm’s length away.' }));
      if (S.pauseRequested) kids.push(h('p', { class: 'say-sub', text: 'Pausing after this tag.' }));
      kids.push(steps(t.step === 0 ? 'idle' : 'progress', t.step), counters(run));
      polite = t.step === 0 ? `Serial ${t.serial || S.nextSerial}. Put one tag flat on the reader.` : `Step ${t.step} of 6. ${say}`;
    } else if (sc === 'saved') {
      const o = S.outcome || {};
      kids.push(runLine(run, S.tag && S.tag.index), h('h1', { class: 'hero', tabindex: '-1' }, o.serial || ''));
      const check = document.createElementNS(svgNS, 'svg');
      check.setAttribute('width', '26'); check.setAttribute('height', '26'); check.setAttribute('viewBox', '0 0 24 24');
      check.setAttribute('fill', 'none'); check.setAttribute('stroke', 'currentColor'); check.setAttribute('stroke-width', '2.6'); check.setAttribute('aria-hidden', 'true');
      const pth = document.createElementNS(svgNS, 'path'); pth.setAttribute('d', 'M4 12.5l5 5L20 6.5'); check.appendChild(pth);
      const last = run.left <= 0;
      const msgText = last ? 'Saved. That was the last tag in this run.' : S.paused ? 'Saved. Paused after this tag.' : 'Saved. Take it off and put the next tag on.';
      kids.push(h('p', { class: 'say ok' }, check, msgText));
      kids.push(h('p', { class: 'say-sub', text: `Write ${o.serial} on its backing paper.` + (last ? ' Then press Finish batch.' : S.paused ? ' Press Start to carry on.' : '') }));
      if (S.pendingResult) kids.push(h('p', { class: 'say-sub', text: 'The server hasn’t recorded this tag yet.' }));
      kids.push(steps('done', 6), counters(run));
      polite = `${msgText} Write ${o.serial} on its backing paper.`;
    } else if (sc === 'set_aside') {
      red = true;
      const o = S.outcome || {};
      const [main, sub] = setAsideCopy(o);
      kids.push(runLine(run, S.tag && S.tag.index), h('h1', { class: 'hero warn', tabindex: '-1' }, 'Set this tag aside'),
        h('p', { class: 'say err', text: main }), h('p', { class: 'say-sub', text: sub }), steps('failed', 0, o.step || 1), counters(run, true));
      assertive = 'Set this tag aside. ' + main;
    } else if (sc === 'reader_lost') {
      red = true;
      const keep = S.nextSerial ? ` Serial ${S.nextSerial} is kept for the next tag.` : '';
      kids.push(run ? runLine(run, S.tag && S.tag.index) : null, h('h1', { class: 'hero warn', tabindex: '-1' }, 'Reader not found'),
        h('p', { class: 'say err', text: 'The reader was unplugged or stopped answering. Encoding has stopped.' }),
        h('p', { class: 'say-sub', text: 'Set aside the tag that was on the reader. Plug the reader back in, then press Try again.' + keep }));
      if (S.notice && S.notice.code === 'still_no_reader') kids.push(h('p', { class: 'say-sub', text: 'Still no reader. Check the USB cable, or choose another reader on the right.' }));
      kids.push(h('p', { class: 'retry-row' }, h('button', { type: 'button', class: 'st-retry', id: 'retryBtn', 'data-tip': 'Check for the reader again and carry on where you stopped.', onclick: onRetry }, 'Try again')));
      if (run) kids.push(counters(run));
      assertive = 'Reader not found. The reader was unplugged or stopped answering. Encoding has stopped.';
    } else if (sc === 'offline') {
      red = true;
      const p = S.pendingResult;
      const keep = S.nextSerial ? ` Serial ${S.nextSerial} is kept for the next tag.` : '';
      const sub = p && p.outcome === 'saved'
        ? `Tag ${p.serial} is encoded but the server hasn’t recorded it yet. Keep it, check the network cable or Wi-Fi, then press Try again.`
        : 'Set aside the tag that was on the reader. Check the network cable or Wi-Fi, then press Try again.' + keep;
      kids.push(run ? runLine(run, S.tag && S.tag.index) : null, h('h1', { class: 'hero warn', tabindex: '-1' }, 'Connection lost'),
        h('p', { class: 'say err', text: 'This PC can’t reach the server, so it can’t get keys. Encoding has stopped.' }),
        h('p', { class: 'say-sub', text: sub }),
        h('p', { class: 'retry-row' }, h('button', { type: 'button', class: 'st-retry', id: 'retryBtn', 'data-tip': 'Check the connection to the server again.', onclick: onRetry, 'aria-busy': S.busy === 'retry' ? 'true' : null }, S.busy === 'retry' ? 'Checking…' : 'Try again')));
      if (run) kids.push(counters(run));
      assertive = 'Connection lost. Nothing is encoded without the server.';
    } else if (sc === 'finished') {
      const sum = S.summary || { run: {}, log: [] };
      const r = sum.run || {};
      kids.push(h('p', { class: 'sub', text: `${r.client_name || ''} · ${r.batch_code || ''} · ${r.product_name || ''}` }),
        h('h1', { class: 'headline', tabindex: '-1' }, sum.nothingEncoded ? 'Batch unloaded.' : 'Batch run finished.'),
        h('p', { class: 'say-lead', text: sum.nothingEncoded ? 'Nothing was encoded. You can load this batch again later.' : `${r.saved || 0} saved, ${r.set_aside || 0} set aside, ${r.left || 0} not encoded. You can load batch ${r.batch_code} again later to do the rest.` }));
      if (sum.log && sum.log.length) {
        kids.push(h('ul', { class: 'summary-list', 'aria-label': 'Session log', 'data-tip': 'Every tag from this run with its serial, chip UID and result.' }, [...sum.log].map((e) => h('li', null,
          h('span', { text: e.serial || '' }), h('span', { class: 'm', text: e.uid ? 'UID ' + e.uid : '' }),
          h('span', { class: 'o-' + e.outcome, text: e.outcome === 'saved' ? 'saved' : 'set aside' + (e.step ? ` (step ${e.step})` : '') })))));
      }
      kids.push(h('p', { class: 'retry-row' },
        sum.log && sum.log.length ? h('button', { type: 'button', class: 'btn btn-outline', 'data-tip': 'Save this run’s serials, UIDs and results as a CSV file.', onclick: onExport }, 'Export batch log') : null,
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => api.backToBatches() }, 'Choose another batch')));
      kids.push(counters({ saved: r.saved, set_aside: r.set_aside, left: r.left }));
      polite = sum.nothingEncoded ? 'Batch unloaded. Nothing was encoded.' : `Batch run finished. ${r.saved || 0} saved, ${r.set_aside || 0} set aside.`;
    }
    return { kids, red, polite, assertive };
  }

  function renderStage() {
    const key = JSON.stringify([S.screen, S.run, S.tag, S.outcome, S.nextSerial, S.paused, S.pauseRequested, S.notice, S.busy === 'retry', S.summary, S.batches.length, S.batchesLoading, S.reader && S.reader.simulated, S.pendingResult, S.error && S.error.message]);
    if (key === stageKey) return;
    stageKey = key;
    const hadFocusRetry = document.activeElement && document.activeElement.id === 'retryBtn';
    const { kids, red, polite, assertive } = stageFor();
    const stage = $('stage');
    stage.replaceChildren(...kids.filter(Boolean));
    $('stageRings').classList.toggle('red', red);
    if (assertive) announce(assertive, true); else if (polite) announce(polite, false);
    if (hadFocusRetry && $('retryBtn')) $('retryBtn').focus();
  }

  // ---------- control panel ----------
  function optionList(select, items, value, placeholder) {
    const sig = JSON.stringify([items, placeholder]);
    if (select.dataset.sig !== sig) {
      select.dataset.sig = sig;
      const opts = [];
      if (placeholder) opts.push(h('option', { value: '', text: placeholder }));
      for (const it of items) opts.push(h('option', { value: it.value, text: it.label }));
      select.replaceChildren(...opts);
    }
    if (value != null && select.value !== String(value)) select.value = String(value);
  }

  function renderPanel() {
    const sc = S.screen;
    const run = S.run;
    const tagBusy = sc === 'encoding' && S.tag && S.tag.step > 0;
    const batchSel = $('batchSel');
    const clientSel = $('clientSel');
    if (run) {
      optionList(clientSel, [{ value: 'run', label: run.client_name }], 'run');
      optionList(batchSel, [{ value: String(run.batch_id), label: `${run.batch_code} · ${run.product_name}` }], String(run.batch_id));
    } else {
      // Client first, then that client's batches.
      const seen = new Map();
      for (const b of S.batches) if (!seen.has(String(b.client_id))) seen.set(String(b.client_id), b.client_name);
      const clients = [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
      const curClient = clientSel.value;
      optionList(clientSel, clients, null, S.batchesLoading && !clients.length ? 'Loading clients…' : clients.length ? 'Choose a client' : 'No clients with open batches');
      if (curClient && clients.some((c) => c.value === curClient)) clientSel.value = curClient;
      else if (clients.length === 1) clientSel.value = clients[0].value;
      const pick = clientSel.value;
      const items = pick ? S.batches.filter((b) => String(b.client_id) === pick).map((b) => ({ value: String(b.id), label: `${b.code} · ${b.product_name}` })) : [];
      const cur = batchSel.value;
      optionList(batchSel, items, null, !pick ? 'Choose a client first' : items.length ? 'Choose a batch' : 'No open batches');
      if (cur && items.some((i) => i.value === cur)) batchSel.value = cur;
    }
    clientSel.disabled = !!run;
    batchSel.disabled = !!run || !clientSel.value;
    const hm = $('howMany');
    if (run) hm.value = String(run.planned);
    hm.disabled = !!run;

    const readerItems = (S.readers || []).map((r) => ({ value: r.id, label: r.name }));
    optionList($('readerSel'), readerItems, S.reader && S.reader.id ? S.reader.id : '', readerItems.length ? (S.reader && S.reader.id ? null : 'Choose a reader') : 'No reader found');
    if (!(S.reader && S.reader.id)) $('readerSel').value = '';
    $('readerSel').disabled = sc === 'encoding';

    const loadErr = S.error && S.error.scope === 'load' ? S.error : null;
    setFieldError('batchSel', 'batchErr', loadErr && loadErr.field === 'batch' ? loadErr.message : '');
    setFieldError('howMany', 'howManyErr', loadErr && loadErr.field === 'how_many' ? loadErr.message : '');
    banner('loadBanner', loadErr && !loadErr.field ? loadErr.message : '');

    const showLoad = !run;
    $('loadBtn').hidden = !showLoad;
    $('loadBtn').disabled = S.busy === 'load' || (!S.batches.length && !S.batchesLoading);
    const canStart = run && (sc === 'ready' || ((sc === 'saved' || sc === 'set_aside') && S.paused)) && run.left > 0;
    $('startBtn').hidden = !(run && (sc === 'ready' || ((sc === 'saved' || sc === 'set_aside') && S.paused)));
    $('startBtn').disabled = !canStart;
    const pauseVisible = run && (sc === 'encoding' || ((sc === 'saved' || sc === 'set_aside') && !S.paused));
    $('pauseBtn').hidden = !pauseVisible;
    $('pauseBtn').textContent = sc === 'encoding' ? 'Pause after this tag' : 'Pause';
    if (sc === 'encoding' && tagBusy) $('pauseBtn').setAttribute('aria-pressed', String(!!S.pauseRequested)); else $('pauseBtn').removeAttribute('aria-pressed');
    $('finishBtn').hidden = !run;
    $('finishBtn').disabled = sc === 'encoding' || S.busy === 'finish';
    $('finishBtn').setAttribute('aria-busy', S.busy === 'finish' ? 'true' : 'false');
    $('stLock').hidden = sc !== 'encoding';
    if (sc === 'encoding') $('finishBtn').setAttribute('aria-describedby', 'stLock'); else $('finishBtn').removeAttribute('aria-describedby');

    // simulated reader controls
    const sim = !!(S.reader && S.reader.simulated);
    $('simBox').hidden = !sim;
    if (sim) {
      $('simPlug').dataset.sim = S.reader.connected ? 'unplug' : 'plug';
      $('simPlug').textContent = S.reader.connected ? 'Unplug the reader' : 'Plug the reader back in';
      document.querySelectorAll('[data-sim^="place"], [data-sim="remove"]').forEach((b) => { b.disabled = !S.reader.connected; });
    }

    // session log
    const showLog = !!run;
    $('sessionBox').hidden = !showLog;
    if (showLog) {
      const items = [];
      if (sc === 'encoding' && S.tag && S.tag.step > 0) items.push(h('li', null, h('span', { text: S.tag.serial || '' }), h('span', { class: 'o-working', 'data-tip': 'This tag is being encoded now.', text: 'working' })));
      for (const e of S.log) {
        items.push(h('li', null, h('span', { text: e.outcome === 'set_aside' ? (e.uid ? 'UID ' + e.uid : e.serial || '') : e.serial }), h('span', { class: 'o-' + e.outcome, 'data-tip': e.outcome === 'saved' ? null : `Failed at step ${e.step || 1}. Its serial was kept for the next tag.`, text: e.outcome === 'saved' ? 'saved' : 'set aside' })));
      }
      $('logList').replaceChildren(...items);
      $('exportBtn').hidden = !S.log.length;
      $('sessionBox').hidden = !items.length;
    }
  }

  // ---------- actions ----------
  $('batchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (S.run) return;
    const batchId = $('batchSel').value;
    const howMany = $('howMany').value.trim();
    const b = S.batches.find((x) => String(x.id) === batchId);
    if (!$('clientSel').value) {
      setFieldError('clientSel', 'clientErr', 'Choose a client');
      $('clientSel').focus();
      return;
    }
    if (!batchId || !b) {
      setFieldError('batchSel', 'batchErr', 'Choose a batch');
      $('batchSel').focus();
      return;
    }
    if (howMany && (!/^\d+$/.test(howMany) || +howMany < 1 || +howMany > b.left)) {
      setFieldError('howMany', 'howManyErr', `Enter 1 to ${b.left}, or leave it empty for all left`);
      $('howMany').focus();
      return;
    }
    const r = await busy($('loadBtn'), 'Loading…', () => api.startRun({ batchId, howMany }));
    if (r && r.ok) setTimeout(() => $('startBtn').focus(), 0);
  });
  $('clientSel').addEventListener('change', () => {
    setFieldError('clientSel', 'clientErr', '');
    $('batchSel').value = '';
    if (S.error && S.error.scope === 'load') api.clearError();
    renderPanel();
    if ($('clientSel').value) $('batchSel').focus();
  });
  $('batchSel').addEventListener('change', () => {
    if (!$('batchErr').hidden) setFieldError('batchSel', 'batchErr', $('batchSel').value ? '' : 'Choose a batch');
    if (S.error && S.error.scope === 'load') api.clearError();
  });
  $('howMany').addEventListener('input', () => {
    if ($('howManyErr').hidden) return;
    const b = S.batches.find((x) => String(x.id) === $('batchSel').value);
    const v = $('howMany').value.trim();
    const bad = v && b && (!/^\d+$/.test(v) || +v < 1 || +v > b.left);
    setFieldError('howMany', 'howManyErr', bad ? `Enter 1 to ${b.left}, or leave it empty for all left` : '');
  });
  $('readerSel').addEventListener('change', async () => {
    const r = await api.setReader($('readerSel').value);
    if (r && r.ok === false) toast(r.error ? r.error.message : 'Couldn’t switch reader');
  });
  $('startBtn').addEventListener('click', () => api.start());
  $('pauseBtn').addEventListener('click', () => api.pause());

  function runNumbers() {
    const r = S.run || {};
    return `${r.saved || 0} saved, ${r.set_aside || 0} set aside, ${r.left || 0} not encoded. You can load batch ${r.batch_code} again later to do the rest.`;
  }
  function nothingDone() {
    const r = S.run || {};
    return !(r.saved || 0) && !(r.set_aside || 0);
  }
  $('finishBtn').addEventListener('click', async () => {
    if ($('finishBtn').disabled) return;
    if (nothingDone()) {
      const r = await api.finish();
      if (r && r.ok) toast('Batch unloaded. Nothing was encoded');
      return;
    }
    const saved = (S.run && S.run.saved) || 0;
    confirmDlg('Finish this batch run?', runNumbers(), 'Finish batch', async () => {
      const r = await api.finish();
      if (r && r.ok) toast('Batch run finished · ' + saved + ' saved');
    });
  });
  $('signOutBtn').addEventListener('click', () => {
    if ($('signOutBtn').disabled) return;
    const doIt = async () => { const r = await api.signOut(); if (r && r.ok) toast('Signed out'); };
    if (S.run && !nothingDone()) confirmDlg('Sign out in the middle of a run?', runNumbers(), 'Sign out', doIt);
    else doIt();
  });
  async function onRetry() {
    const r = await api.retry();
    if (r && r.ok) toast(S.screen === 'ready' ? 'Back online. Put the next tag on and press Start' : 'Back online');
  }
  async function onExport() {
    const r = await api.exportLog();
    if (r && r.ok) toast('Batch log exported · ' + r.file);
    else if (r && r.error) toast(r.error.message);
  }
  $('exportBtn').addEventListener('click', onExport);
  document.querySelectorAll('[data-sim]').forEach((b) => b.addEventListener('click', async () => {
    const r = await api.simulate(b.dataset.sim, { step: Number($('simStep').value) });
    if (r && r.ok === false && r.error) toast(r.error.message);
  }));

  // ---------- render ----------
  function render(state) {
    S = state;
    renderStatus();
    const auth = ['connect', 'revoked', 'signin'].includes(S.screen);
    if (auth) {
      renderAuth();
    } else {
      $('authView').hidden = true;
      $('stationView').hidden = false;
      if (lastScreen == null || ['connect', 'revoked', 'signin'].includes(lastScreen)) drawRings($('stageRings'), 0.45);
      renderPanel();
      renderStage();
      // Move focus to the new heading when the screen changes and focus would otherwise be lost.
      if (lastScreen !== S.screen) {
        const a = document.activeElement;
        const lost = !a || a === document.body || $('stage').contains(a) === false && a.disabled;
        if (lost || ['reader_lost', 'offline', 'set_aside', 'finished', 'idle'].includes(S.screen)) {
          const target = ['reader_lost', 'offline'].includes(S.screen) ? $('retryBtn') : S.screen === 'idle' ? $('clientSel') : $('stage').querySelector('h1');
          if (target && (lost || S.screen !== 'set_aside')) target.focus();
        }
      }
    }
    lastScreen = S.screen;
    tip.refresh();
    queueFitRings();
  }

  if (window.ResizeObserver) {
    const ro = new ResizeObserver(queueFitRings);
    ['authView', 'stationView', 'stage'].forEach((id) => ro.observe($(id)));
    ro.observe(document.querySelector('.auth-intro'));
    ro.observe(document.querySelector('.stage'));
  }
  window.addEventListener('resize', queueFitRings);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueFitRings);

  async function init() {
    cfg = await api.getConfig();
    applyTheme(cfg.theme);
    $('apiUrl').value = cfg.apiUrl || '';
    $('simToggle').checked = !!cfg.simulator;
    api.onState(render);
    render(await api.getState());
  }
  init();
})();
