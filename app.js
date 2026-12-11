/* Article reader PWA: theme, text size, progress, install, offline. */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);

  /* ---------- theme ----------
     Light is the default for everyone; the toolbar button still switches to
     dark and that choice is remembered in this browser. */
  const THEME_KEY = 'sc.theme';
  const stored = localStorage.getItem(THEME_KEY);
  setTheme(stored === 'dark' ? 'dark' : 'light', false);

  function setTheme(mode, persist = true) {
    root.dataset.theme = mode;
    const btn = $('themeBtn');
    if (btn) btn.setAttribute('aria-pressed', String(mode === 'dark'));
    if (persist) localStorage.setItem(THEME_KEY, mode);
  }

  $('themeBtn')?.addEventListener('click', () => {
    setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  });

  /* ---------- text size ---------- */
  const SCALE_KEY = 'sc.scale';
  let scale = clamp(parseFloat(localStorage.getItem(SCALE_KEY)) || 1, 0.85, 1.5);

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function applyScale() {
    root.style.setProperty('--scale', scale.toFixed(2));
    localStorage.setItem(SCALE_KEY, String(scale));
  }
  applyScale();

  $('fontUp')?.addEventListener('click', () => { scale = clamp(scale + 0.08, 0.85, 1.5); applyScale(); });
  $('fontDown')?.addEventListener('click', () => { scale = clamp(scale - 0.08, 0.85, 1.5); applyScale(); });

  /* ---------- reading progress ---------- */
  const bar = $('progressBar');
  const article = $('article');
  let ticking = false;

  // Declared before updateProgress() runs: updateProgress -> savePosition
  // touches saveTimer, and `let` bindings throw if read before initialisation.
  const POS_KEY = 'sc.position';
  let saveTimer = null;

  function savePosition(y) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(POS_KEY, JSON.stringify({ y: Math.round(y), at: Date.now() })); } catch {}
    }, 400);
  }

  function updateProgress() {
    const rect = article.getBoundingClientRect();
    const total = article.offsetHeight - window.innerHeight;
    const scrolled = clamp(-rect.top, 0, Math.max(total, 1));
    const pct = total > 0 ? (scrolled / total) * 100 : 0;
    if (bar) bar.style.width = pct.toFixed(1) + '%';
    savePosition(scrolled);
    ticking = false;
  }

  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(updateProgress); }
  }, { passive: true });
  window.addEventListener('resize', updateProgress, { passive: true });
  updateProgress();

  /* ---------- resume reading ---------- */
  const resumeBtn = $('resumeBtn');
  const saved = (() => {
    try { return JSON.parse(localStorage.getItem(POS_KEY) || 'null'); } catch { return null; }
  })();

  if (resumeBtn && saved && saved.y > 200) {
    resumeBtn.hidden = false;
    resumeBtn.addEventListener('click', () => {
      window.scrollTo({ top: saved.y, behavior: 'smooth' });
      resumeBtn.hidden = true;
    });
  }

  /* ---------- read time ---------- */
  const words = (article?.innerText || '').trim().split(/\s+/).length;
  const mins = Math.max(1, Math.round(words / 220));
  const rt = $('readTime');
  if (rt) rt.textContent = mins + ' min read';

  /* ---------- online / offline ---------- */
  const netState = $('netState');
  function renderNet() {
    if (!netState) return;
    netState.textContent = navigator.onLine ? 'Online' : 'Offline — served from cache';
    netState.style.color = navigator.onLine ? '' : 'var(--accent)';
  }
  window.addEventListener('online', renderNet);
  window.addEventListener('offline', renderNet);
  renderNet();

  /* ---------- install prompt ---------- */
  const installBtn = $('installBtn');
  let deferred = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    if (installBtn) installBtn.hidden = false;
  });

  async function promptInstall() {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    if (installBtn) installBtn.hidden = true;
  }

  installBtn?.addEventListener('click', promptInstall);

  window.addEventListener('appinstalled', () => {
    if (installBtn) installBtn.hidden = true;
    deferred = null;
  });

  /* ---------- "my work": per-visitor editable section ----------
     Every visitor keeps their own copy in this browser's localStorage, so
     what one person writes is never shown to anybody else. The published
     my-work.txt is only the starting text, and what Reset returns to. */
  const MYWORK_KEY = 'sc.myWork.v1';

  const mw = {
    host: $('myWork'),
    body: $('myWorkBody'),
    title: $('myWorkTitle'),
    pill: $('myWorkPill'),
    edit: $('myWorkEdit'),
    reset: $('myWorkReset'),
    editor: $('myWorkEditor'),
    text: $('myWorkText'),
    save: $('myWorkSave'),
    cancel: $('myWorkCancel'),
    status: $('myWorkStatus'),
    notice: $('myWorkNotice'),
    account: $('myWorkAccount'),
    who: $('myWorkWho'),
    signInBtn: $('myWorkSignInBtn'),
    signOutBtn: $('myWorkSignOutBtn'),
    authForm: $('myWorkAuth'),
    authTitle: $('myWorkAuthTitle'),
    user: $('myWorkUser'),
    pass: $('myWorkPass'),
    authSubmit: $('myWorkAuthSubmit'),
    authAlt: $('myWorkAuthAlt'),
    authStatus: $('myWorkAuthStatus'),
    accountBtn: $('accountBtn'),
    dialog: $('accountDialog'),
    acctMember: $('acctMember'),
    acctWho: $('acctWho'),
    acctSignOut: $('acctSignOut'),
    acctClose: $('acctClose'),
    session: null,
    remote: null,       // last content known to be on the server
    authMode: 'in',
    starting: null,     // last known published text
    editing: false,
    resetArmed: false,
    resetTimer: null,
    noticeTimer: null,
  };

  const readMine = () => { try { return localStorage.getItem(MYWORK_KEY); } catch { return null; } };
  const writeMine = (v) => { try { localStorage.setItem(MYWORK_KEY, v); return true; } catch { return false; } };
  const dropMine = () => { try { localStorage.removeItem(MYWORK_KEY); } catch {} };

  /* Safe renderer: text is never parsed as HTML. Only **bold** and *italic*. */
  function renderRich(target, text) {
    const frag = document.createDocumentFragment();
    let list = null, quote = null;
    const closeBlocks = () => { list = null; quote = null; };

    const inline = (el, raw) => {
      for (const tok of raw.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean)) {
        if (/^\*\*[^*]+\*\*$/.test(tok)) {
          const b = document.createElement('strong'); b.textContent = tok.slice(2, -2); el.appendChild(b);
        } else if (/^\*[^*]+\*$/.test(tok)) {
          const i = document.createElement('em'); i.textContent = tok.slice(1, -1); el.appendChild(i);
        } else {
          el.appendChild(document.createTextNode(tok));
        }
      }
    };

    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('%%')) continue;           // authoring notes: never shown
      if (line === '') { closeBlocks(); continue; }
      if (line.startsWith('### ')) {
        closeBlocks();
        const h = document.createElement('h3'); inline(h, line.slice(4)); frag.appendChild(h);
      } else if (line.startsWith('## ')) {
        closeBlocks();
        const h = document.createElement('h2'); inline(h, line.slice(3)); frag.appendChild(h);
      } else if (line.startsWith('- ')) {
        quote = null;
        if (!list) { list = document.createElement('ul'); frag.appendChild(list); }
        const li = document.createElement('li'); inline(li, line.slice(2)); list.appendChild(li);
      } else if (line.startsWith('> ')) {
        list = null;
        if (!quote) { quote = document.createElement('blockquote'); frag.appendChild(quote); }
        const p = document.createElement('p'); inline(p, line.slice(2)); quote.appendChild(p);
      } else {
        list = null; quote = null;
        const p = document.createElement('p'); inline(p, line); frag.appendChild(p);
      }
    }
    const count = frag.childNodes.length;
    target.replaceChildren(frag);
    return count > 0;
  }

  function paintMyWork() {
    if (!mw.host || !mw.body) return;
    const mine = readMine();
    const hasMine = mine !== null;
    const text = hasMine ? mine : (mw.starting || '');

    if (mw.title) mw.title.replaceChildren();
    const rendered = renderRich(mw.body, text);

    if (!rendered) {
      const p = document.createElement('p');
      p.className = 'my-work__empty';
      p.textContent = hasMine
        ? 'Your version is empty. Press Edit to write something, or Reset to bring back the starting text.'
        : 'Nothing here yet. Press Edit to write your own version — only you will see it.';
      mw.body.appendChild(p);
    }

    // The leading ## heading sits on the same line as the Edit button.
    const first = mw.body.firstElementChild;
    if (first && first.tagName === 'H2' && mw.title) mw.title.appendChild(first);

    if (mw.pill) mw.pill.hidden = !hasMine;
    if (mw.reset) mw.reset.hidden = !hasMine;
    mw.host.hidden = false;
  }

  function say(msg, bad) {
    if (!mw.notice) return;
    clearTimeout(mw.noticeTimer);
    mw.notice.textContent = msg || '';
    mw.notice.classList.toggle('my-work__notice--bad', !!bad);
    mw.notice.hidden = !msg;
    if (msg) mw.noticeTimer = setTimeout(() => { mw.notice.hidden = true; }, 8000);
  }

  function openEditor() {
    if (!mw.editor || !mw.text) return;
    const mine = readMine();
    mw.text.value = mine !== null ? mine : (mw.starting || '');
    mw.editing = true;
    mw.editor.hidden = false;
    mw.body.hidden = true;
    if (mw.edit) { mw.edit.hidden = true; mw.edit.setAttribute('aria-expanded', 'true'); }
    if (mw.reset) { mw.reset.hidden = true; disarmReset(); }
    if (mw.status) { mw.status.textContent = ''; mw.status.classList.remove('my-work__status--bad'); }
    mw.host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    mw.text.focus();
    mw.text.setSelectionRange(mw.text.value.length, mw.text.value.length);
  }

  function closeEditor() {
    if (!mw.editor || !mw.text) return;
    mw.editing = false;
    mw.editor.hidden = true;
    mw.body.hidden = false;
    if (mw.edit) { mw.edit.hidden = false; mw.edit.setAttribute('aria-expanded', 'false'); }
    paintMyWork();
  }

  function saveEditor() {
    if (!mw.text) return;
    const value = mw.text.value;
    if (!writeMine(value)) {
      if (mw.status) {
        mw.status.textContent = 'This browser is blocking storage, so nothing was saved.';
        mw.status.classList.add('my-work__status--bad');
      }
      return;
    }
    closeEditor();
    if (AUTH_ON && (mw.session || loadSession())) syncNow(value);
    else say('Saved — only you can see this, in this browser.');
  }

  function disarmReset() {
    mw.resetArmed = false;
    clearTimeout(mw.resetTimer);
    if (mw.reset) {
      mw.reset.textContent = 'Reset';
      mw.reset.classList.remove('my-work__btn--danger');
    }
  }

  function pressReset() {
    if (!mw.reset) return;
    if (!mw.resetArmed) {                       // two-step: no ugly confirm() dialog
      mw.resetArmed = true;
      mw.reset.textContent = 'Confirm reset';
      mw.reset.classList.add('my-work__btn--danger');
      mw.resetTimer = setTimeout(disarmReset, 4000);
      return;
    }
    disarmReset();
    dropMine();
    paintMyWork();
    say('Starting text restored.');
  }

  /* ---------- optional account: carry the text across devices ----------
     Username + password against Supabase using fetch only (no SDK, no CDN,
     nothing loaded from a third party). A username is mapped to an internal
     address that is never mailed, so signing up needs no inbox — which is
     what makes this usable on the locked-down work computer. */
  const cfg = window.SC_CONFIG || {};
  const AUTH_ON = Boolean(cfg.url && cfg.anonKey);
  const SESSION_KEY = 'sc.session.v1';
  const PENDING_KEY = 'sc.myWork.pending';

  const apiUrl = (path) => String(cfg.url).replace(/\/+$/, '') + path;
  const toAddress = (username) =>
    String(username).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '') + '@users.thegaurdian.mooo.com';

  async function apiCall(path, { method = 'GET', body, token, headers: extra = {} } = {}) {
    const headers = Object.assign({ apikey: cfg.anonKey, 'Content-Type': 'application/json' }, extra);
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = await res.text().catch(() => '');
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!res.ok) {
      const detail = (data && (data.error_description || data.msg || data.message || data.error || data.hint)) || ('HTTP ' + res.status);
      const err = new Error(String(detail));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function loadSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
  }
  function storeSession(data) {
    if (!data || !data.access_token) return null;
    const email = (data.user && data.user.email) || '';
    const s = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      user: { id: data.user && data.user.id, name: email ? email.split('@')[0] : '' },
    };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch {}
    mw.session = s;
    return s;
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    mw.session = null;
  }

  async function activeSession() {
    const s = mw.session || loadSession();
    if (!s) return null;
    if (s.expires_at && s.expires_at - 60000 > Date.now()) { mw.session = s; return s; }
    try {
      return storeSession(await apiCall('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: s.refresh_token },
      }));
    } catch (err) {
      if (err.status === 400 || err.status === 401) clearSession();
      return null;
    }
  }

  async function pullRemote(session) {
    const rows = await apiCall('/rest/v1/my_work?select=content', { token: session.access_token });
    if (!Array.isArray(rows) || !rows.length) return null;
    return typeof rows[0].content === 'string' ? rows[0].content : '';
  }
  async function pushRemote(session, content) {
    await apiCall('/rest/v1/my_work?on_conflict=user_id', {
      method: 'POST',
      token: session.access_token,
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: { user_id: session.user.id, content, updated_at: new Date().toISOString() },
    });
  }

  const hasPending = () => { try { return localStorage.getItem(PENDING_KEY) === '1'; } catch { return false; } };
  const setPending = (on) => {
    try { on ? localStorage.setItem(PENDING_KEY, '1') : localStorage.removeItem(PENDING_KEY); } catch {}
  };

  /* 401/403/409 from the database mean the sign-in is gone (deleted account,
     revoked token) rather than the network being down — retrying forever
     would only show a misleading "will sync later". */
  const isDeadSession = (err) => Boolean(err) && [401, 403, 409].includes(err.status);

  function dropDeadSession() {
    clearSession();
    setPending(false);
    mw.remote = null;
    renderAccount();
    paintMyWork();
    say('That sign-in is no longer valid — sign in again to carry your text across devices.', true);
  }

  async function syncNow(content, opts = {}) {
    const s = await activeSession();
    if (!s) return false;
    try {
      await pushRemote(s, content);
      setPending(false);
      mw.remote = content;
      if (!opts.quiet) say('Saved — synced to your account.');
      return true;
    } catch (err) {
      if (isDeadSession(err)) { dropDeadSession(); return false; }
      setPending(true);
      if (!opts.quiet) say('Saved here — will sync to your account when you are back online.');
      return false;
    }
  }

  function friendlyAuthError(message) {
    const m = String(message || '');
    if (/invalid login credentials/i.test(m)) return 'Wrong username or password.';
    if (/already registered|already been registered|user already/i.test(m)) return 'That username is taken — switch to “Sign in”, or pick another.';
    if (/password/i.test(m) && /(least|short|characters)/i.test(m)) return 'Password must be at least 6 characters.';
    if (/failed to fetch|network|load failed/i.test(m)) return 'Could not reach the server — check your connection.';
    return m || 'Something went wrong.';
  }

  function renderAccount() {
    if (!AUTH_ON) return;
    const s = mw.session;
    const on = Boolean(s);
    const name = (s && s.user && s.user.name) || 'you';

    // Top-right icon: present on every page load, not just inside "My work".
    if (mw.accountBtn) {
      mw.accountBtn.hidden = false;
      mw.accountBtn.classList.toggle('toolbar__btn--on', on);
      const label = on ? 'Account — signed in as ' + name : 'Sign in or create an account';
      mw.accountBtn.setAttribute('aria-label', label);
      mw.accountBtn.title = label;
    }

    if (mw.account) {
      mw.account.hidden = false;
      mw.who.textContent = on
        ? 'Signed in as ' + name + ' — your text follows you to any device'
        : 'Not signed in — your text stays in this browser';
      mw.who.classList.toggle('my-work__who--on', on);
      if (mw.signInBtn) mw.signInBtn.hidden = on;
      if (mw.signOutBtn) mw.signOutBtn.hidden = !on;
    }

    if (mw.acctMember) mw.acctMember.hidden = !on;
    if (mw.acctWho) mw.acctWho.textContent = on ? 'Signed in as ' + name : '';
    if (mw.authForm) mw.authForm.hidden = on;
  }

  function applyAuthMode(mode) {
    mw.authMode = mode;
    const up = mode === 'up';
    if (mw.authTitle) mw.authTitle.textContent = up ? 'Create your account' : 'Sign in';
    if (mw.authSubmit) mw.authSubmit.textContent = up ? 'Create account' : 'Sign in';
    if (mw.authAlt) mw.authAlt.textContent = up ? 'I already have one' : 'Create an account';
    if (mw.authStatus) { mw.authStatus.textContent = ''; mw.authStatus.classList.remove('my-work__status--bad'); }
    mw.pass?.setAttribute('autocomplete', up ? 'new-password' : 'current-password');
  }

  function openAccount() {
    if (!AUTH_ON) return;
    if (mw.dialog && !mw.dialog.open) {
      if (typeof mw.dialog.showModal === 'function') mw.dialog.showModal();
      else mw.dialog.setAttribute('open', '');
    }
    if (mw.session) {
      renderAccount();
      return;
    }
    applyAuthMode(mw.authMode || 'in');
    if (mw.authForm) mw.authForm.hidden = false;
    mw.user?.focus();
  }

  async function afterSignIn() {
    const s = await activeSession();
    if (!s) return;
    let remote;
    try { remote = await pullRemote(s); }
    catch (err) {
      if (isDeadSession(err)) { dropDeadSession(); return; }
      say('Signed in, but your saved text could not be loaded right now.', true);
      return;
    }
    const local = readMine();
    if (remote !== null && remote.trim() !== '') {
      if (remote !== local) { writeMine(remote); paintMyWork(); }
      mw.remote = remote;
    } else if (local !== null && local.trim() !== '') {
      await syncNow(local, { quiet: true });   // first device: adopt what is here
    } else {
      mw.remote = remote;
    }
  }

  async function submitAuth(event) {
    event.preventDefault();
    if (!AUTH_ON || !mw.user || !mw.pass) return;
    const username = mw.user.value.trim();
    const password = mw.pass.value;
    if (!username || password.length < 6) {
      if (mw.authStatus) mw.authStatus.textContent = 'Enter a username and a password of at least 6 characters.';
      return;
    }
    if (mw.authSubmit) mw.authSubmit.disabled = true;
    if (mw.authStatus) {
      mw.authStatus.classList.remove('my-work__status--bad');
      mw.authStatus.textContent = mw.authMode === 'up' ? 'Creating…' : 'Signing in…';
    }
    try {
      const data = mw.authMode === 'up'
        ? await apiCall('/auth/v1/signup', { method: 'POST', body: { email: toAddress(username), password } })
        : await apiCall('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: toAddress(username), password } });

      if (!data || !data.access_token) {
        throw new Error('This project still asks for email confirmation. Turn it off in Authentication → Providers → Email.');
      }
      storeSession(data);
      mw.pass.value = '';
      await afterSignIn();
      const done = mw.authMode === 'up' ? 'Account created — you are signed in.' : 'Signed in.';
      applyAuthMode('in');
      renderAccount();
      say(done);
    } catch (err) {
      if (mw.authStatus) {
        mw.authStatus.textContent = friendlyAuthError(err.message);
        mw.authStatus.classList.add('my-work__status--bad');
      }
    } finally {
      if (mw.authSubmit) mw.authSubmit.disabled = false;
    }
  }

  async function signOut() {
    const local = readMine();
    if (hasPending() && local !== null) await syncNow(local, { quiet: true });
    clearSession();
    if (mw.remote !== null && local === mw.remote) dropMine();  // nothing unsaved → clear this machine
    mw.remote = null;
    applyAuthMode('in');
    renderAccount();
    paintMyWork();
    say('Signed out.');
  }

  async function initAccount() {
    if (!AUTH_ON) return;
    renderAccount();
    const s = await activeSession();
    renderAccount();
    if (!s) return;
    try {
      const remote = await pullRemote(s);
      const local = readMine();
      if (remote !== null && remote.trim() !== '') {
        if (remote !== local) { writeMine(remote); paintMyWork(); }
        mw.remote = remote;
      } else if (local !== null && local.trim() !== '') {
        await syncNow(local, { quiet: true });
      } else {
        mw.remote = remote;
      }
    } catch (err) {
      // offline or an unknown error: the local copy keeps working
      if (isDeadSession(err)) dropDeadSession();
    }

    if (hasPending() && readMine() !== null && navigator.onLine) syncNow(readMine(), { quiet: true });
  }

  if (AUTH_ON) {
    mw.accountBtn?.addEventListener('click', openAccount);
    mw.signInBtn?.addEventListener('click', openAccount);
    mw.signOutBtn?.addEventListener('click', signOut);
    mw.acctSignOut?.addEventListener('click', signOut);
    mw.acctClose?.addEventListener('click', () => mw.dialog?.close());
    mw.authAlt?.addEventListener('click', () => applyAuthMode(mw.authMode === 'up' ? 'in' : 'up'));
    mw.authForm?.addEventListener('submit', submitAuth);

    // Clicking the dimmed backdrop closes the dialog. Compare against the
    // dialog element itself so keyboard activation of inner buttons (which
    // reports 0,0 coordinates) never closes it by accident.
    mw.dialog?.addEventListener('click', (e) => {
      if (e.target === mw.dialog) mw.dialog.close();
    });

    window.addEventListener('online', () => {
      if (mw.session && hasPending() && readMine() !== null) syncNow(readMine(), { quiet: true });
    });
  }

  if (mw.host) {
    paintMyWork();                              // local copy shows immediately

    fetch('my-work.txt', { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((text) => { mw.starting = text; if (!mw.editing) paintMyWork(); })
      .catch(() => {});                         // local copy still works offline

    mw.edit?.addEventListener('click', () => (mw.editing ? closeEditor() : openEditor()));
    mw.save?.addEventListener('click', saveEditor);
    mw.cancel?.addEventListener('click', () => { closeEditor(); say(''); });
    mw.reset?.addEventListener('click', pressReset);

    mw.text?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); mw.text.blur(); closeEditor(); say(''); return; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveEditor(); }
    });

    // Keep other tabs on this site in step when one of them edits.
    window.addEventListener('storage', (e) => {
      if (e.key === MYWORK_KEY) { if (!mw.editing) paintMyWork(); }
    });

    $('myWorkJump')?.addEventListener('click', (e) => {
      e.preventDefault();
      if (!mw.editing) openEditor();
      else { mw.host.scrollIntoView({ behavior: 'smooth', block: 'start' }); mw.text?.focus(); }
    });

    initAccount();
  }

  /* ---------- service worker ---------- */
  function registerSW() {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        if (!sw) return;
        // sw.js calls skipWaiting()/clients.claim(), so the new shell takes
        // effect on the next navigation. Nothing to prompt the reader about.
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed') console.info('New version cached; applies on next visit.');
        });
      });
    }).catch((err) => console.warn('SW registration failed:', err));
  }

  if ('serviceWorker' in navigator) {
    // Register as soon as the shell is ready; do not depend on a `load`
    // event that may already have fired (e.g. restores, back/forward cache).
    if (document.readyState === 'complete') registerSW();
    else window.addEventListener('load', registerSW, { once: true });
  }
})();
