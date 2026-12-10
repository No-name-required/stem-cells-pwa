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

  /* ---------- "my work" section (editable via GitHub) ---------- */
  function renderMyWork(text) {
    const host = $('myWork');
    if (!host) return;
    const frag = document.createDocumentFragment();
    let list = null, quote = null;
    const closeBlocks = () => { list = null; quote = null; };

    // Safe inline rendering: only **bold** and *italic* are special.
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
    if (frag.childNodes.length) { host.appendChild(frag); host.hidden = false; }
  }

  fetch('my-work.txt', { cache: 'no-store' })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
    .then(renderMyWork)
    .catch(() => { /* section stays hidden until my-work.txt has content */ });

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
