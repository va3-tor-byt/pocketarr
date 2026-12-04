// Pocketarr — a mobile-first web dashboard for Sonarr, Radarr, qBittorrent and Tautulli.
// Zero dependencies: Node 18+ (uses built-in fetch).
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const stripSlash = (u) => u.replace(/\/+$/, '');

const PORT = parseInt(env('PORT', '8484'), 10);
const APP_PASSWORD = env('APP_PASSWORD');
const PUBLIC_DIR = path.join(__dirname, 'public');
const TIMEOUT_MS = parseInt(env('UPSTREAM_TIMEOUT_MS', '20000'), 10);

const services = {
  sonarr: { url: stripSlash(env('SONARR_URL')), key: env('SONARR_API_KEY'), web: stripSlash(env('SONARR_WEB_URL')) },
  radarr: { url: stripSlash(env('RADARR_URL')), key: env('RADARR_API_KEY'), web: stripSlash(env('RADARR_WEB_URL')) },
  tautulli: { url: stripSlash(env('TAUTULLI_URL')), key: env('TAUTULLI_API_KEY'), web: stripSlash(env('TAUTULLI_WEB_URL')) },
  playlistarr: { url: stripSlash(env('PLAYLISTARR_URL')), pass: env('PLAYLISTARR_PASSWORD'), web: stripSlash(env('PLAYLISTARR_WEB_URL')) },
  qbit: { url: stripSlash(env('QBIT_URL')), user: env('QBIT_USERNAME'), pass: env('QBIT_PASSWORD'), web: stripSlash(env('QBIT_WEB_URL')) },
};
const TMDB_KEY = env('TMDB_API_KEY');
const TMDB_BASE = stripSlash(env('TMDB_BASE', 'https://api.themoviedb.org/3'));
const TMDB_REGION = (env('TMDB_REGION', 'CA') || 'CA').toUpperCase();
const enabled = (name) => {
  const s = services[name];
  if (!s.url) return false;
  if (name === 'qbit' || name === 'playlistarr') return true; // auth optional
  return !!s.key;
};

// ---------- auth ----------
const SECRET = crypto.createHash('sha256').update('pocketarr:' + APP_PASSWORD).digest();
const TOKEN = crypto.createHmac('sha256', SECRET).update('session-v1').digest('hex');
const loginAttempts = new Map(); // ip -> {count, until}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isAuthed(req) {
  if (!APP_PASSWORD) return true;
  const t = parseCookies(req).pa_session || '';
  return t.length === TOKEN.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(TOKEN));
}

// ---------- helpers ----------
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf ? 'application/octet-stream' : typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
    ...headers,
  });
  res.end(payload);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) { reject(new Error('Body too large')); req.destroy(); }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function relay(res, upstream, extraHeaders = {}, name = 'upstream') {
  // An upstream 401/403 means a bad API key/credentials — don't let the browser mistake it for our own login.
  if (upstream.status === 401 || (upstream.status === 403 && name !== 'qbittorrent')) {
    return send(res, 502, { error: `${name} rejected the credentials (HTTP ${upstream.status}). Check the API key.` });
  }
  const buf = Buffer.from(await upstream.arrayBuffer());
  const headers = { 'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream', ...extraHeaders };
  res.writeHead(upstream.status, headers);
  res.end(buf);
}
function upstreamError(res, name, err) {
  console.error(`[${name}]`, err.message);
  const timedOut = err.name === 'TimeoutError' || /aborted due to timeout/i.test(err.message);
  send(res, timedOut ? 504 : 502, { error: timedOut ? `${name} took too long to answer. Try again in a moment.` : `Could not reach ${name}: ${err.message}` });
}

// ---------- *arr proxy ----------
async function proxyArr(name, req, res, subpath, search) {
  const s = services[name];
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
  const url = `${s.url}/api/v3/${subpath}${search}`;
  try {
    const r = await fetch(url, {
      method: req.method,
      headers: { 'X-Api-Key': s.key, 'Content-Type': req.headers['content-type'] || 'application/json', Accept: 'application/json' },
      body: body && body.length ? body : undefined,
      // interactive release searches hit every indexer and can take a while
      signal: AbortSignal.timeout(subpath.startsWith('release') ? Math.max(TIMEOUT_MS, 180000) : TIMEOUT_MS),
    });
    await relay(res, r, { 'Cache-Control': 'no-store' }, name);
  } catch (e) { upstreamError(res, name, e); }
}

// Images: Sonarr/Radarr return relative MediaCover paths (already including any URL base).
async function proxyArrImage(name, res, imgPath, search) {
  const s = services[name];
  try {
    const origin = new URL(s.url).origin;
    const target = new URL('/' + imgPath.replace(/^\/+/, '') + search, origin);
    const r = await fetch(target, { headers: { 'X-Api-Key': s.key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    await relay(res, r, { 'Cache-Control': r.ok ? 'public, max-age=86400' : 'no-store' });
  } catch (e) { upstreamError(res, name, e); }
}

// ---------- Tautulli ----------
async function proxyTautulli(req, res, cmd, params) {
  const s = services.tautulli;
  params.set('apikey', s.key);
  params.set('cmd', cmd);
  try {
    const r = await fetch(`${s.url}/api/v2?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const cache = cmd === 'pms_image_proxy' && r.ok ? 'public, max-age=86400' : 'no-store';
    await relay(res, r, { 'Cache-Control': cache }, 'tautulli');
  } catch (e) { upstreamError(res, 'tautulli', e); }
}

// ---------- qBittorrent (cookie session) ----------
let qbitSid = null;
async function qbitLogin() {
  const s = services.qbit;
  const r = await fetch(`${s.url}/api/v2/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: s.url, Origin: s.url },
    body: new URLSearchParams({ username: s.user, password: s.pass }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await r.text();
  const cookie = r.headers.get('set-cookie') || '';
  const m = cookie.match(/(SID|QBT_SID_\d+)=([^;]+)/);
  if (!r.ok || !m) throw new Error(`qBittorrent login failed (${r.status} ${text.trim()})`);
  qbitSid = `${m[1]}=${m[2]}`;
}
async function proxyQbit(req, res, subpath, search) {
  const s = services.qbit;
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
  const doFetch = () => fetch(`${s.url}/api/v2/${subpath}${search}`, {
    method: req.method,
    headers: {
      ...(qbitSid ? { Cookie: qbitSid } : {}),
      Referer: s.url, Origin: s.url,
      ...(body ? { 'Content-Type': req.headers['content-type'] || 'application/x-www-form-urlencoded' } : {}),
    },
    body: body && body.length ? body : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  try {
    if (!qbitSid && s.user) await qbitLogin();
    let r = await doFetch();
    if (r.status === 403 && s.user) { await qbitLogin(); r = await doFetch(); }
    if (r.status === 403) return send(res, 502, { error: 'qBittorrent refused the request (403). Check QBIT_USERNAME / QBIT_PASSWORD, or whitelist this container in qBittorrent.' });
    await relay(res, r, { 'Cache-Control': 'no-store' }, 'qbittorrent');
  } catch (e) { upstreamError(res, 'qbittorrent', e); }
}

// ---------- Playlistarr (runs as its own container; Pocketarr is the phone UI) ----------
async function proxyPlaylistarr(req, res, subpath, search) {
  const s = services.playlistarr;
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
  const headers = { Accept: 'application/json' };
  if (s.pass) headers.Authorization = 'Basic ' + Buffer.from(`pocketarr:${s.pass}`).toString('base64');
  if (body && body.length) headers['Content-Type'] = req.headers['content-type'] || 'application/json';
  // asking (Claude), creating and checking playlists talk to Plex/Sonarr and can be slow
  const slow = /^(ask|draft|drafts|status|wishlist|rules\/[^/]+\/(apply|merge|items|wishlist|sync|preview))/.test(subpath);
  try {
    const r = await fetch(`${s.url}/api/${subpath}${search}`, {
      method: req.method, headers, body: body && body.length ? body : undefined,
      signal: AbortSignal.timeout(slow ? Math.max(TIMEOUT_MS, 180000) : TIMEOUT_MS),
    });
    const cache = subpath.startsWith('thumb') && r.ok ? 'public, max-age=86400' : 'no-store';
    await relay(res, r, { 'Cache-Control': cache }, 'playlistarr');
  } catch (e) { upstreamError(res, 'playlistarr', e); }
}

// ---------- TMDB (optional: people, cast, budget, where to watch) ----------
const TMDB_ALLOWED = /^(search\/(person|multi|movie|tv)|movie\/\d+|tv\/\d+(\/external_ids)?|person\/\d+|find\/[\w-]+)$/;
async function proxyTmdb(req, res, subpath, params) {
  if (req.method !== 'GET' || !TMDB_ALLOWED.test(subpath)) return send(res, 400, { error: 'Unsupported TMDB request' });
  const headers = { Accept: 'application/json' };
  // v4 "read access tokens" are JWTs; v3 keys go in the query string
  if (TMDB_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${TMDB_KEY}`; else params.set('api_key', TMDB_KEY);
  try {
    const r = await fetch(`${TMDB_BASE}/${subpath}?${params}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    await relay(res, r, { 'Cache-Control': r.ok ? 'private, max-age=3600' : 'no-store' }, 'tmdb');
  } catch (e) { upstreamError(res, 'tmdb', e); }
}

// ---------- static ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};
// Asset URLs in index.html get ?v=<version> so phones fetch fresh CSS/JS right after an update.
const ASSET_VERSION = encodeURIComponent(env('POCKETARR_VERSION', '') && env('POCKETARR_VERSION') !== 'dev' ? env('POCKETARR_VERSION') : String(Date.now()));
let indexHtml = null;
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // SPA fallback
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');
  if (rel === '/index.html') {
    if (!indexHtml) {
      indexHtml = fs.readFileSync(file, 'utf8')
        .replace(/(src|href)="(\/(?:js\/[\w-]+\.js|app\.css))"/g, `$1="$2?v=${ASSET_VERSION}"`);
    }
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    return res.end(indexHtml);
  }
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found');
    const ext = path.extname(file);
    const versioned = new URL(req.url, 'http://x').searchParams.get('v') === decodeURIComponent(ASSET_VERSION);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // versioned assets never change; anything else must be revalidated
      'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(data);
  });
}

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const search = u.search;

  try {
    if (p === '/api/health') return send(res, 200, { ok: true });

    if (p === '/api/login' && req.method === 'POST') {
      const ip = req.socket.remoteAddress;
      const a = loginAttempts.get(ip) || { count: 0, until: 0 };
      if (a.until > Date.now()) return send(res, 429, { error: 'Too many attempts. Try again in a minute.' });
      let pw = '';
      try { pw = JSON.parse((await readBody(req)).toString() || '{}').password || ''; } catch { /* ignore */ }
      const ok = APP_PASSWORD && pw.length === APP_PASSWORD.length &&
        crypto.timingSafeEqual(Buffer.from(pw), Buffer.from(APP_PASSWORD));
      if (!ok) {
        a.count += 1;
        if (a.count >= 5) { a.count = 0; a.until = Date.now() + 60_000; }
        loginAttempts.set(ip, a);
        return send(res, 401, { error: 'Wrong password' });
      }
      loginAttempts.delete(ip);
      return send(res, 200, { ok: true }, {
        'Set-Cookie': `pa_session=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`,
      });
    }
    if (p === '/api/logout') {
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'pa_session=; Path=/; HttpOnly; Max-Age=0' });
    }

    if (p === '/api/config') {
      return send(res, 200, {
        version: env('POCKETARR_VERSION', 'dev'),
        tmdb: { enabled: !!TMDB_KEY, region: TMDB_REGION },
        authRequired: !!APP_PASSWORD,
        authed: isAuthed(req),
        services: Object.fromEntries(Object.keys(services).map((n) => [n, {
          enabled: enabled(n),
          webUrl: services[n].web || (isAuthed(req) ? services[n].url : ''),
        }])),
      });
    }

    const isApi = p.startsWith('/api/') || p.startsWith('/img/');
    if (isApi && !isAuthed(req)) return send(res, 401, { error: 'Not logged in' });

    let m;
    if ((m = p.match(/^\/api\/(sonarr|radarr)\/(.+)$/))) {
      if (!enabled(m[1])) return send(res, 404, { error: `${m[1]} is not configured` });
      return proxyArr(m[1], req, res, m[2], search);
    }
    if ((m = p.match(/^\/img\/(sonarr|radarr)\/(.+)$/))) {
      if (!enabled(m[1])) return send(res, 404, 'not configured');
      return proxyArrImage(m[1], res, m[2], search);
    }
    if ((m = p.match(/^\/api\/tautulli\/([a-z_]+)$/))) {
      if (!enabled('tautulli')) return send(res, 404, { error: 'tautulli is not configured' });
      return proxyTautulli(req, res, m[1], new URLSearchParams(u.searchParams));
    }
    if ((m = p.match(/^\/api\/qbit\/(.+)$/))) {
      if (!enabled('qbit')) return send(res, 404, { error: 'qbittorrent is not configured' });
      return proxyQbit(req, res, m[1], search);
    }
    if ((m = p.match(/^\/api\/playlistarr\/(.+)$/))) {
      if (!enabled('playlistarr')) return send(res, 404, { error: 'playlistarr is not configured' });
      return proxyPlaylistarr(req, res, m[1], search);
    }
    if ((m = p.match(/^\/api\/tmdb\/(.+)$/))) {
      if (!TMDB_KEY) return send(res, 404, { error: 'TMDB is not configured' });
      return proxyTmdb(req, res, m[1], new URLSearchParams(u.searchParams));
    }
    if (isApi) return send(res, 404, { error: 'Unknown endpoint' });

    return serveStatic(req, res, p);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`Pocketarr ${env('POCKETARR_VERSION', 'dev')} listening on :${PORT}`);
  for (const n of Object.keys(services)) console.log(`  ${n.padEnd(9)} ${enabled(n) ? 'enabled → ' + services[n].url : 'not configured'}`);
  console.log(`  tmdb      ${TMDB_KEY ? 'enabled (region ' + TMDB_REGION + ')' : 'not configured'}`);
  if (!APP_PASSWORD) console.log('  WARNING: APP_PASSWORD not set — anyone who can reach this port can control your stack.');
});
