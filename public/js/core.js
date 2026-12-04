'use strict';
/* Pocketarr core: state, api, helpers, icons, UI primitives, router */

const DEMO = !!window.POCKETARR_DEMO || new URLSearchParams(location.search).has('demo');

const App = {
  config: null,
  cache: {},            // per-service data caches
  timers: [],           // polling intervals for the current view
  prefs: Object.assign({
    startup: 'dashboard',
    cols: 3,
    sonarr: { tab: 'all', sort: 'added', filter: 'all' },
    radarr: { tab: 'all', sort: 'added', filter: 'all' },
    qbit: { tab: 'all', sort: 'added' },
  }, (() => { try { return JSON.parse(localStorage.getItem('pocketarr.prefs') || '{}'); } catch { return {}; } })()),
};
function savePrefs() { try { localStorage.setItem('pocketarr.prefs', JSON.stringify(App.prefs)); } catch { /* private mode */ } }

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, form, raw } = {}) {
  if (DEMO) return Mock.handle(method, path, body ?? form);
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (form) { opts.body = new URLSearchParams(form); opts.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(path, opts);
  if (r.status === 401 && path !== '/api/login') { location.hash = '#/login'; throw new Error('Not logged in'); }
  const text = await r.text();
  let data = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* plain text */ }
  if (!r.ok) {
    const msg = (data && (data.error || data.message || (Array.isArray(data) && data[0]?.errorMessage))) || `${r.status} ${r.statusText}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return raw ? text : data;
}
const arr = (svc) => ({
  get: (p) => api(`/api/${svc}/${p}`),
  post: (p, body) => api(`/api/${svc}/${p}`, { method: 'POST', body }),
  put: (p, body) => api(`/api/${svc}/${p}`, { method: 'PUT', body }),
  del: (p, body) => api(`/api/${svc}/${p}`, { method: 'DELETE', body }),
  command: (name, extra = {}) => api(`/api/${svc}/command`, { method: 'POST', body: { name, ...extra } }),
});
const tautulli = (cmd, params = {}) => api(`/api/tautulli/${cmd}?${new URLSearchParams(params)}`).then((r) => r?.response?.data ?? r);

/* ---------- local cache: show the last known data instantly, refresh in the background ---------- */
const idb = (() => {
  let opening = null;
  const open = () => opening || (opening = new Promise((res) => {
    try {
      const r = indexedDB.open('pocketarr', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('c');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch { res(null); }
  }));
  const tx = (mode, fn) => open().then((db) => new Promise((res) => {
    if (!db) return res(undefined);
    try { const st = db.transaction('c', mode).objectStore('c'); const q = fn(st); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch { res(undefined); }
  }));
  return { get: (k) => tx('readonly', (st) => st.get(k)), set: (k, v) => tx('readwrite', (st) => st.put(v, k)), clear: () => tx('readwrite', (st) => st.clear()) };
})();
const memCache = new Map();
const ckey = (k) => (DEMO ? 'demo:' : '') + k;
async function cacheGet(key) {
  const k = ckey(key);
  if (memCache.has(k)) return memCache.get(k);
  const v = await idb.get(k);
  if (v !== undefined) memCache.set(k, v);
  return v;
}
function cacheSet(key, v) { const k = ckey(key); memCache.set(k, v); idb.set(k, v); }
function cacheClear() { memCache.clear(); return idb.clear(); }
App.routeSeq = 0;
// Draw cached data right away (if any), then fetch, store and redraw only if it changed.
// Rendering stops if the person has moved to another screen meanwhile.
async function swr(key, fetcher, render, { spinner } = {}) {
  const seq = App.routeSeq;
  const old = await cacheGet(key);
  let shown = false;
  if (old !== undefined && seq === App.routeSeq) {
    try { await render(old, true); shown = true; } catch (e) { console.warn('cached render failed', e); }
  } else if (spinner && seq === App.routeSeq) loading(spinner);
  let fresh;
  try { fresh = await fetcher(); } catch (e) { if (shown) { console.warn(e); return old; } throw e; }
  cacheSet(key, fresh);
  if (seq !== App.routeSeq) return fresh;
  if (!shown || JSON.stringify(old) !== JSON.stringify(fresh)) {
    const y = window.scrollY;
    await render(fresh, false);
    if (shown) window.scrollTo(0, y);
  }
  return fresh;
}

/* ---------- formatting ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmtBytes(b, dp = 1) {
  if (!b || b < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  const v = b / 1024 ** i;
  return `${v >= 100 || i < 2 ? Math.round(v) : v.toFixed(dp).replace(/\.0$/, '')} ${u[i]}`;
}
const fmtSpeed = (b) => `${fmtBytes(b)}/s`;
function fmtDate(d, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!d) return '—';
  const dt = typeof d === 'number' ? new Date(d * 1000) : new Date(d);
  return isNaN(dt) ? '—' : dt.toLocaleDateString(undefined, opts);
}
function fmtTime(d) { const dt = new Date(d); return isNaN(dt) ? '' : dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
function ago(d) {
  const dt = typeof d === 'number' ? new Date(d * 1000) : new Date(d);
  const s = (Date.now() - dt) / 1000;
  if (s < 0) return inFuture(dt);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(dt);
}
function inFuture(dt) {
  const days = Math.round((new Date(dt).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return `Today ${fmtTime(dt)}`;
  if (days === 1) return `Tomorrow ${fmtTime(dt)}`;
  if (days < 7) return new Date(dt).toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + fmtTime(dt);
  return fmtDate(dt, { month: 'short', day: 'numeric' });
}
function fmtEta(sec) {
  if (sec == null || sec < 0 || sec >= 8640000) return '∞';
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}
const pad2 = (n) => String(n).padStart(2, '0');
const epCode = (s, e) => `S${pad2(s)}E${pad2(e)}`;
const rating1 = (v) => (v ? (+v).toFixed(1) : '—');

/* ---------- icons (stroke, 24px grid) ---------- */
const ICONS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  chevRight: '<path d="m9 6 6 6-6 6"/>',
  arrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  arrowDown: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  layout: '<rect x="4" y="5" width="16" height="6" rx="2"/><rect x="4" y="13" width="16" height="6" rx="2"/>',
  download: '<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9m-5 5 5-5 5 5M5 4h14"/>',
  cloudOff: '<path d="M3 3l18 18M8 7.5A6 6 0 0 1 18 10a4 4 0 0 1 2.5 6.8M17 18H7a4.5 4.5 0 0 1-1.6-8.7"/>',
  film: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  queue: '<path d="M12 3v10m-4-4 4 4 4-4M5 17h14M7 21h10"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 3"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  web: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 16v-6m-3 3 3-3 3 3M3 8h18"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  sync: '<path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  searchX: '<circle cx="13" cy="11" r="6"/><path d="m21 19-3.8-3.8M3 15l4 4m0-4-4 4"/>',
  auto: '<circle cx="12" cy="12" r="9"/><path d="m8.5 16 3.5-9 3.5 9M9.8 13h4.4"/>',
  userSearch: '<circle cx="9" cy="8" r="4"/><path d="M3 20a6 6 0 0 1 8.5-5.4"/><circle cx="17" cy="16" r="3"/><path d="m21.5 20.5-2.3-2.3"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  bookmarkFill: '<path d="M6 4h12v17l-6-4-6 4z" fill="currentColor"/>',
  broom: '<path d="M9 3v8M6 11h6l1 3H5zM5 14l-1 7h10l-1-7M7 17v4M10 17v4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" fill="currentColor" stroke="none"/>',
  circleX: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  dots: '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>',
  play: '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  magnet: '<path d="M6 4v7a6 6 0 0 0 12 0V4h-4v7a2 2 0 0 1-4 0V4zM6 8h4M14 8h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  dash: '<rect x="4" y="5" width="9" height="14" rx="2" transform="rotate(-12 8 12)" fill="currentColor" stroke="none" opacity=".85"/><path d="M16 6l2 1M17 10l3 0"/>',
  alert: '<path d="M12 3 2 20h20zM12 10v4M12 17h.01"/>',
  hdd: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13 8 5h8l3 8M7 16.5h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 15l-3-3 2-4c3-5 8-6 12-5 1 4 0 9-5 12l-4 2zM15 9h.01"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  playlist: '<path d="M4 6h12M4 11h12M4 16h7"/><path d="M15 15.5v-1l6-2v6"/><circle cx="13.5" cy="18.5" r="2"/>',
  sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>',
};
function icon(name, size = 24, sw = 2) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}
// Simple service marks (original designs, not the projects' logos)
function svcMark(svc, size = 40) {
  const c = { playlists: '#4caf50', calendar: '#6fbf73', dashboard: '#9a9cab', sonarr: '#35c5f4', radarr: '#ffc230', qbit: '#8c6cf2', tautulli: '#f0a33a', settings: '#9a9cab' }[svc];
  const ic = { playlists: 'playlist', calendar: 'calendar', dashboard: 'dash', sonarr: 'tv', radarr: 'film', qbit: 'magnet', tautulli: 'chart', settings: 'settings' }[svc];
  return `<span class="nav-ico" style="width:${size}px;height:${size}px;background:${c}26;color:${c}">${icon(ic, Math.round(size * 0.55))}</span>`;
}
const SVC_NAMES = { dashboard: 'Dashboard', calendar: 'Calendar', playlists: 'Playlists', qbit: 'Torrents', sonarr: 'Sonarr', radarr: 'Radarr', tautulli: 'Tautulli', settings: 'Settings' };

/* ---------- poster ---------- */
function hashHue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
function phStyle(title) {
  const h = hashHue(title);
  return `background:linear-gradient(160deg,hsl(${h} 45% 42%),hsl(${(h + 40) % 360} 50% 18%))`;
}
function posterHTML(src, title, extra = '') {
  const ph = `<div class="ph" style="${phStyle(title)}">${esc(title)}</div>`;
  return `<div class="poster">${ph}${src ? `<img loading="lazy" src="${esc(src)}" alt="" onerror="this.remove()">` : ''}${extra}</div>`;
}
function thumbHTML(src, title) {
  return `<div class="thumb"><div class="ph" style="${phStyle(title)}"></div>${src ? `<img loading="lazy" src="${esc(src)}" alt="" onerror="this.remove()">` : ''}</div>`;
}
function arrImage(svc, item, type = 'poster') {
  const img = (item?.images || []).find((i) => i.coverType === type);
  if (!img) return item?.remotePoster && type === 'poster' ? item.remotePoster : '';
  if (img.url && !DEMO && img.url.startsWith('/')) return `/img/${svc}${img.url}`;
  return img.remoteUrl || img.url || '';
}
function tautulliImg(path, w = 300, h = 450) {
  if (!path || DEMO) return '';
  return `/api/tautulli/pms_image_proxy?${new URLSearchParams({ img: path, width: w, height: h, fallback: 'poster' })}`;
}

/* ---------- UI primitives ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function toast(msg, isErr = false) {
  let host = $('.toast-host');
  if (!host) { host = document.createElement('div'); host.className = 'toast-host'; document.body.appendChild(host); }
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  host.appendChild(t);
  setTimeout(() => t.remove(), isErr ? 4500 : 2400);
}
const toastErr = (e) => toast(e?.message || String(e), true);

// Bottom sheet. content: html string; onMount(el, close)
function sheet(content, onMount) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet"><div class="grab"></div>${content}</div>`;
  // inherit service accent
  const svc = document.body.dataset.svc;
  if (svc) wrap.classList.add('svc-' + svc);
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('show'));
  const close = () => { wrap.classList.remove('show'); setTimeout(() => wrap.remove(), 180); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  onMount && onMount(wrap.querySelector('.sheet'), close);
  return close;
}
// Menu: items [{icon,label,danger,checked,onClick}]
function menu(title, items, sub) {
  const html = `${title ? `<h2>${esc(title)}</h2>` : ''}${sub ? `<div class="sub">${esc(sub)}</div>` : ''}` +
    items.map((it, i) => `<button class="menu-item ${it.danger ? 'danger' : ''} ${it.checked ? 'sel' : ''}" data-i="${i}">
      ${it.icon ? `<span class="ico">${icon(it.icon, 26)}</span>` : ''}<span>${esc(it.label)}</span>
      ${it.checked ? `<span class="check">${icon('check', 22)}</span>` : ''}</button>`).join('');
  sheet(html, (el, close) => {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('.menu-item');
      if (!b) return;
      close();
      items[+b.dataset.i].onClick?.();
    });
  });
}
function confirmSheet(title, text, okLabel = 'Confirm', danger = false, extraHTML = '') {
  return new Promise((resolve) => {
    let done = false;
    sheet(`<h2>${esc(title)}</h2><p class="muted" style="margin:0 4px 18px;line-height:1.5">${esc(text)}</p>${extraHTML}
      <div class="btn-row"><button class="btn" data-a="no">Cancel</button><button class="btn ${danger ? 'danger' : 'solid'}" data-a="ok">${esc(okLabel)}</button></div>`,
    (el, close) => {
      el.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a) return;
        done = true;
        const extras = Object.fromEntries($$('.switch', el).map((s) => [s.dataset.k, s.classList.contains('on')]));
        close();
        resolve(a === 'ok' ? extras : false);
      });
      el.addEventListener('click', (e) => { const s = e.target.closest('.switch'); if (s) s.classList.toggle('on'); });
      el.closest('.sheet-wrap').addEventListener('click', (e) => { if (e.target.classList.contains('sheet-wrap') && !done) resolve(false); });
    });
  });
}
function toggleRow(label, key, on) { return `<div class="toggle-row"><span>${esc(label)}</span><button class="switch ${on ? 'on' : ''}" data-k="${key}"></button></div>`; }

async function run(label, fn) {
  try { await fn(); if (label) toast(label); } catch (e) { toastErr(e); }
}

/* ---------- shell: drawer & bottom nav ---------- */
function enabledServices() {
  const s = App.config?.services || {};
  return ['qbit', 'sonarr', 'radarr', 'tautulli'].filter((n) => s[n]?.enabled);
}
function renderDrawer(active) {
  const items = ['dashboard', ...(App.config?.services?.sonarr?.enabled || App.config?.services?.radarr?.enabled ? ['calendar'] : []), ...(App.config?.services?.playlistarr?.enabled ? ['playlists'] : []), ...enabledServices()];
  $('#drawer').innerHTML = `
    <div class="brand">
      <svg width="46" height="46" viewBox="0 0 48 48"><rect x="6" y="4" width="36" height="40" rx="10" fill="#2c3a30"/><path d="M17 33V15h8a6 6 0 0 1 0 12h-8" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="31" cy="33" r="3" fill="#4caf50"/></svg>
      <div class="brand-name">pocket<span>arr</span></div></div>
    ${items.map((n) => `<a class="nav-item ${n === active ? 'on' : ''}" href="#/${n}">${svcMark(n)}<span>${SVC_NAMES[n]}</span></a>`).join('')}
    <div class="foot">
      <a class="gear" href="#/settings">${icon('settings', 28)}</a>
      <div class="prof">${icon('server', 30)}<div style="min-width:0"><small>SERVER</small><b>${esc(DEMO ? 'Demo data' : location.host)}</b></div></div>
    </div>`;
}
function openDrawer() { document.body.classList.add('drawer-open'); }
function closeDrawer() { document.body.classList.remove('drawer-open'); }

function bottomNav(svc, tabs, active, fab) {
  return `<nav class="bnav">${tabs.map((t, i) => {
    const btn = `<button class="${t.id === active ? 'on' : ''}" data-tab="${t.id}"><span class="pill">${icon(t.icon, 26)}${t.count ? `<span class="count">${t.count}</span>` : ''}</span>${esc(t.label)}</button>`;
    return fab && i === Math.floor(tabs.length / 2) ? `<button class="fab" data-fab>${icon('plus', 30, 2.4)}</button>${btn}` : btn;
  }).join('')}</nav>`;
}

/* ---------- router ---------- */
const Routes = {}; // name -> fn(args)
function clearTimers() { App.timers.forEach(clearInterval); App.timers = []; }
function poll(fn, ms) { App.timers.push(setInterval(() => { if (!document.hidden) fn(); }, ms)); }
function setScreen(svc, html) {
  document.body.dataset.svc = svc;
  document.body.className = document.body.className.replace(/\bsvc-\S+/g, '').trim() + ' svc-' + svc;
  $('#view').innerHTML = html;
  window.scrollTo(0, 0);
}
function viewEl() { return $('#view').firstElementChild; } // fresh per render, so listeners don't stack
function loading(svc) { setScreen(svc, `<div class="screen no-nav"><div class="spinner"></div></div>`); }
function errorBox(e) { return `<div class="err-box"><b>Something went wrong</b><br>${esc(e?.message || e)}</div>`; }

let lastRouted = null;
async function route(force) {
  // hashchange and popstate can both fire for one navigation; render once
  if (force !== true && typeof force === 'object' && location.hash === lastRouted) return;
  lastRouted = location.hash;
  App.routeSeq += 1;
  clearTimers();
  closeDrawer();
  $$('.sheet-wrap').forEach((s) => s.remove());
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const name = parts[0] || App.prefs.startup || 'dashboard';
  if (App.config?.authRequired && !App.config.authed && name !== 'login') { location.hash = '#/login'; return; }
  const fn = Routes[name] || Routes.dashboard;
  const navName = name === 'dashboard' && ['calendar', 'playlists'].includes(parts[1]) ? parts[1] : name;
  renderDrawer(['dashboard', 'calendar', 'playlists', 'qbit', 'sonarr', 'radarr', 'tautulli'].includes(navName) ? navName : '');
  try { await fn(parts.slice(1)); } catch (e) { console.error(e); setScreen(name, `<div class="screen no-nav">${errorBox(e)}</div>`); }
}

// global delegated handlers
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-menu]')) { openDrawer(); return; }
  if (e.target.closest('#scrim')) { closeDrawer(); return; }
  const back = e.target.closest('[data-back]');
  if (back) {
    const before = location.hash;
    const fallback = back.dataset.back || '#/';
    if (App.navCount > 0) history.back();
    // if going back didn't change anything (opened directly, or the browser ignored it), go to the parent screen
    setTimeout(() => { if (location.hash === before) location.hash = fallback; }, 350);
    if (!(App.navCount > 0)) location.hash = fallback;
  }
});
