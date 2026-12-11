/* Edit page: loads my-work.txt, saves it back through the GitHub Contents API.
   The access key lives only in this browser's localStorage — never in the page source. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const REPO = 'No-name-required/stem-cells-pwa';
  const API = 'https://api.github.com/repos/' + REPO + '/contents/my-work.txt';
  const TOKEN_KEY = 'sc.editToken';

  /* ---------- theme (same storage key as the main site) ---------- */
  const storedTheme = localStorage.getItem('sc.theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = storedTheme || (prefersDark ? 'dark' : 'light');

  /* ---------- UTF-8 safe base64 ---------- */
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(b64.replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------- renderer: same rules as the site ---------- */
  function renderMyWorkInto(host, text) {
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
      if (line.startsWith('%%')) continue;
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
    host.replaceChildren(frag);
    return count > 0;
  }

  /* ---------- state ---------- */
  let sha = null;
  const token = () => localStorage.getItem(TOKEN_KEY) || '';

  function headers(auth) {
    const h = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (auth && token()) h.Authorization = 'Bearer ' + token();
    return h;
  }

  function status(msg, bad) {
    const s = $('status');
    s.textContent = msg;
    s.classList.toggle('editor__status--bad', !!bad);
  }

  function refreshDeviceState() {
    const has = !!token();
    $('setup').hidden = has;
    $('forgetBtn').hidden = !has;
    $('deviceState').textContent = has
      ? 'Saving is enabled on this device. The key lives in this browser only.'
      : 'This device can draft but not save yet — add a key above to enable saving.';
  }

  /* ---------- load ---------- */
  async function init() {
    try {
      const res = await fetch(API, { cache: 'no-store', headers: headers(false) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      sha = data.sha || null;
      $('content').value = data.encoding === 'base64' ? b64decode(data.content) : (data.content || '');
      status('Loaded the latest version from GitHub.');
    } catch (err) {
      try {
        const res = await fetch('my-work.txt', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        $('content').value = await res.text();
        sha = null;
        status('Offline: editing your cached copy. Saving needs to be back online.');
      } catch (err2) {
        $('content').value = '';
        sha = null;
        status('Could not load the current text (' + err2.message + '). You can still type and save later.', true);
      }
    }
  }

  /* ---------- save ---------- */
  async function save() {
    if (!token()) {
      status('Add your access key first — see “One-time setup” above.', true);
      $('setup').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const btn = $('saveBtn');
    btn.disabled = true;
    status('Saving…');
    try {
      const body = {
        message: 'Update my-work from the edit page',
        content: b64encode($('content').value),
        branch: 'main',
      };
      if (sha) body.sha = sha;
      const res = await fetch(API, {
        method: 'PUT',
        headers: { ...headers(true), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 401 || res.status === 403) {
        status('Key rejected (HTTP ' + res.status + '). Check it allows Contents: Read and write for this repo, or paste a fresh one.', true);
        return;
      }
      if (res.status === 409) {
        status('The text changed elsewhere since you loaded it — copy any unsaved edits somewhere safe, then reload this page.', true);
        return;
      }
      if (!res.ok) {
        status('Save failed (HTTP ' + res.status + ').', true);
        return;
      }
      const data = await res.json();
      sha = (data.content && data.content.sha) || sha;
      status('Saved ✓ — it will appear on the site within a minute or two.');
    } catch (err) {
      status('Save failed: ' + err.message + ' — are you online?', true);
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- preview ---------- */
  let previewing = false;
  function togglePreview() {
    previewing = !previewing;
    const ta = $('content');
    const pv = $('preview');
    if (previewing) {
      const had = renderMyWorkInto(pv, ta.value);
      if (!had) pv.appendChild(document.createTextNode('(nothing to preview yet)'));
      pv.hidden = false;
      ta.hidden = true;
      $('previewBtn').textContent = 'Back to editing';
    } else {
      pv.hidden = true;
      pv.replaceChildren();
      ta.hidden = false;
      $('previewBtn').textContent = 'Preview';
    }
  }

  /* ---------- token management ---------- */
  function saveToken() {
    const v = $('tokenInput').value.trim();
    if (!v) { status('Paste the key first, then press “Use on this device”.', true); return; }
    localStorage.setItem(TOKEN_KEY, v);
    $('tokenInput').value = '';
    refreshDeviceState();
    status('This device can now save ✓');
  }

  $('tokenSave').addEventListener('click', saveToken);
  $('tokenInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveToken(); });
  $('forgetBtn').addEventListener('click', () => {
    localStorage.removeItem(TOKEN_KEY);
    refreshDeviceState();
    status('Key removed from this device.');
  });
  $('saveBtn').addEventListener('click', save);
  $('previewBtn').addEventListener('click', togglePreview);

  refreshDeviceState();
  init();
})();
