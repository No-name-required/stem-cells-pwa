/* Article reader PWA: theme, text size, progress, install, offline. */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);

  /* ---------- theme ---------- */
  const THEME_KEY = 'sc.theme';
  const stored = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  setTheme(stored || (prefersDark ? 'dark' : 'light'));

  function setTheme(mode) {
    root.dataset.theme = mode;
    const btn = $('themeBtn');
    if (btn) btn.setAttribute('aria-pressed', String(mode === 'dark'));
    localStorage.setItem(THEME_KEY, mode);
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
    if (!writeMine(mw.text.value)) {
      if (mw.status) {
        mw.status.textContent = 'This browser is blocking storage, so nothing was saved.';
        mw.status.classList.add('my-work__status--bad');
      }
      return;
    }
    closeEditor();
    say('Saved — only you can see this, in this browser.');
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
