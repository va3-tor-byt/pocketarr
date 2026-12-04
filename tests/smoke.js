// Smoke test: fake Sonarr/qBittorrent/Tautulli upstreams + the real server, no dependencies.
'use strict';
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');

let sid = null;
const servers = [
  http.createServer((req, res) => {
    if (req.headers['x-api-key'] !== 'skey') { res.writeHead(401); return res.end(); }
    if (req.url.startsWith('/MediaCover/')) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end('IMG'); }
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ m: req.method, u: req.url, b })); });
  }).listen(19001),
  http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      if (req.url === '/api/v2/auth/login') { sid = 's' + Date.now(); res.writeHead(200, { 'Set-Cookie': `SID=${sid}; path=/` }); return res.end('Ok.'); }
      if (!String(req.headers.cookie).includes(sid)) { res.writeHead(403); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ u: req.url, b }));
    });
  }).listen(19002),
  http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ response: { data: { u: req.url } } })); }).listen(19003),
  http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ u: req.url, auth: req.headers.authorization || null })); }).listen(19004),
  http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      if (req.headers.authorization !== 'Basic ' + Buffer.from('pocketarr:plpw').toString('base64')) { res.writeHead(401); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ m: req.method, u: req.url, b }));
    });
  }).listen(19005),
];

const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT: '19000', APP_PASSWORD: 'pw', SONARR_URL: 'http://127.0.0.1:19001', SONARR_API_KEY: 'skey',
    QBIT_URL: 'http://127.0.0.1:19002', QBIT_USERNAME: 'a', QBIT_PASSWORD: 'b', TAUTULLI_URL: 'http://127.0.0.1:19003', TAUTULLI_API_KEY: 't', TMDB_API_KEY: 'tk', TMDB_BASE: 'http://127.0.0.1:19004', PLAYLISTARR_URL: 'http://127.0.0.1:19005', PLAYLISTARR_PASSWORD: 'plpw' },
  stdio: 'inherit',
});

const B = 'http://127.0.0.1:19000';
const go = (p, o = {}) => fetch(B + p, o);
(async () => {
  for (let i = 0; i < 40; i++) { try { await go('/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  assert.equal((await go('/api/sonarr/series')).status, 401, 'requires login');
  assert.equal((await go('/api/login', { method: 'POST', body: '{"password":"x"}' })).status, 401, 'wrong password');
  const login = await go('/api/login', { method: 'POST', body: '{"password":"pw"}' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const h = { headers: { cookie } };
  const cfg = await (await go('/api/config', h)).json();
  assert.ok(cfg.services.sonarr.enabled && !cfg.services.radarr.enabled);
  const s = await (await go('/api/sonarr/series?x=1', h)).json();
  assert.equal(s.u, '/api/v3/series?x=1');
  const put = await (await go('/api/sonarr/series/3', { method: 'PUT', body: '{"a":1}', headers: { cookie, 'Content-Type': 'application/json' } })).json();
  assert.equal(put.m, 'PUT'); assert.equal(put.b, '{"a":1}');
  assert.equal(await (await go('/img/sonarr/MediaCover/1/poster.jpg', h)).text(), 'IMG');
  const q = await (await go('/api/qbit/torrents/pause', { method: 'POST', body: 'hashes=all', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' } })).json();
  assert.equal(q.b, 'hashes=all');
  const t = await (await go('/api/tautulli/get_activity', h)).json();
  assert.match(t.response.data.u, /cmd=get_activity/);
  assert.equal((await go('/api/radarr/movie', h)).status, 404);
  const tm = await (await go('/api/tmdb/search/person?query=bob', h)).json();
  assert.equal(tm.u, '/search/person?query=bob&api_key=tk');
  assert.equal((await go('/api/tmdb/account/123', h)).status, 400, 'TMDB path allow-list');
  assert.ok(cfg.tmdb.enabled && cfg.tmdb.region === 'CA');
  assert.ok(cfg.services.playlistarr.enabled);
  const pl = await (await go('/api/playlistarr/ask', { method: 'POST', body: '{"prompt":"x"}', headers: { cookie, 'Content-Type': 'application/json' } })).json();
  assert.equal(pl.u, '/api/ask'); assert.equal(pl.m, 'POST'); assert.equal(pl.b, '{"prompt":"x"}');
  assert.equal((await go('/js/playlists.js')).status, 200);
  assert.equal((await go('/sonarr/anything')).status, 200, 'SPA fallback');
  assert.equal((await go('/js/calendar.js')).status, 200);
  assert.equal((await go('/js/search.js')).status, 200);
  console.log('smoke test passed');
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { app.kill(); servers.forEach((x) => x.close()); });
