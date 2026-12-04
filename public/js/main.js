'use strict';
/* Dashboard, settings, login, boot */

const DASH_TABS = [
  { id: 'movies', label: 'Movies', icon: 'film', svc: 'radarr' },
  { id: 'tv', label: 'TV Shows', icon: 'tv', svc: 'sonarr' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', svc: 'calendar' },
  { id: 'playlists', label: 'Playlists', icon: 'playlist', svc: 'playlists' },
  { id: 'server', label: 'Server', icon: 'chart', svc: 'tautulli' },
];

Routes.dashboard = async ([tabArg] = []) => {
  const s = App.config.services;
  const tabs = DASH_TABS.filter((t) => (t.id === 'movies' ? s.radarr?.enabled : t.id === 'tv' ? s.sonarr?.enabled : t.id === 'calendar' ? (s.sonarr?.enabled || s.radarr?.enabled) : t.id === 'playlists' ? s.playlistarr?.enabled : true));
  let tab = tabArg || App.prefs.dashTab;
  if (!tabs.some((t) => t.id === tab)) tab = tabs[0].id;
  if (App.prefs.dashTab !== tab) { App.prefs.dashTab = tab; savePrefs(); }
  const accent = DASH_TABS.find((t) => t.id === tab).svc;

  setScreen(accent, `<div class="screen">
    ${tab === 'calendar' || tab === 'playlists' ? '' : `<div class="row" style="margin:0 12px;gap:8px"><button class="icon-btn" data-menu>${icon('menu', 28)}</button>
      <a class="dsearch" href="#/search">${icon('search', 22)}<span>Search Movies, TV...</span></a>
      <a class="icon-btn" href="#/settings">${icon('settings', 24)}</a></div>`}
    <div id="d-search"></div>
    <div id="dbody"></div>
  </div>${bottomNav(accent, tabs, tab, false)}`);
  document.body.dataset.svc = 'dashboard';
  $('.bnav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    const target = `#/dashboard/${b.dataset.tab}`;
    if (location.hash === target) route(); else location.hash = target;
  });
  const body = $('#dbody');

  if (tab === 'calendar') return calendarInto(body);
  if (tab === 'playlists') return playlistsInto(body);

  if (s.sonarr?.enabled) loadItems('sonarr').catch(() => {});
  if (s.radarr?.enabled) loadItems('radarr').catch(() => {});

  const section = (el, title, color, more, html) => {
    el.innerHTML = `<div class="sec-h"><h2><span class="dot" style="background:${color}"></span>${esc(title)}</h2>${more ? `<button onclick="location.hash='${more}'">See all ${icon('chevRight', 16)}</button>` : ''}</div>${html}`;
  };
  const slot = () => { const d = document.createElement('div'); body.appendChild(d); return d; };

  if (tab === 'tv' || tab === 'movies') {
    const sv = tab === 'tv' ? 'sonarr' : 'radarr';
    const heroEl = slot(), recentEl = slot(), nextEl = slot();
    const heroIds = (items) => items.filter((i) => i.added).sort((a, b) => new Date(b.added) - new Date(a.added)).slice(0, 10).map((i) => i.id).join();
    await Promise.allSettled([
      (async () => {
        const seq = App.routeSeq;
        const cached = await peekItems(sv);
        if (cached) heroCarousel(heroEl, sv, cached);
        const before = cached ? heroIds(cached) : '';
        const items = await loadItems(sv, true);
        if (seq === App.routeSeq && heroIds(items) !== before) heroCarousel(heroEl, sv, items);
      })(),
      recentCard(sv, recentEl),
      (async () => {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const end = new Date(start.getTime() + (sv === 'sonarr' ? 8 : 60) * 86400000);
        await swr(`next:${sv}:${start.toDateString()}`, () => loadCalendar(start, end), (all) => {
        const ev = all.filter((e) => e.kind === (sv === 'sonarr' ? 'tv' : 'movie') && new Date(e.when) >= start).sort((a, b) => a.sortTime - b.sortTime).slice(0, 20);
        if (!ev.length) { nextEl.innerHTML = ''; return; }
        section(nextEl, sv === 'sonarr' ? 'Airing This Week' : 'Coming Soon', sv === 'sonarr' ? '#35c5f4' : '#ffc230', '#/dashboard/calendar', `<div class="hscroll">${ev.map((e) => `<a class="tile" href="${e.href}">
          ${posterHTML(e.img, e.title, `<span class="date-chip">${esc(e.kind === 'tv' ? inFuture(e.when) : fmtDate(e.when, { weekday: 'short', month: 'short', day: 'numeric' }))}</span>`)}
          <div class="t">${esc(e.title)}</div><div class="s">${esc(e.kind === 'tv' ? e.sub.split('  •')[0] : e.sub)}</div></a>`).join('')}</div>`);
        });
      })(),
    ]);
    if (!body.textContent.trim()) body.innerHTML = `<div class="empty">${icon(sv === 'sonarr' ? 'tv' : 'film', 48, 1.5)}Nothing to show yet.</div>`;
    return;
  }

  // --- server tab (Tautulli for now; Unraid metrics later)
  const playEl = slot(), dlEl = slot(), statsEl = slot();
  const jobs = [];
  if (s.tautulli?.enabled) {
    jobs.push(tautulli('get_activity').then((a) => {
      const ss = a.sessions || [];
      const direct = ss.filter((x) => x.transcode_decision !== 'transcode').length;
      section(playEl, `Now Playing · ${ss.length}`, '#f0a33a', '#/tautulli', `<div class="tiles svc-tautulli" style="margin-top:0">
          <div class="stile"><div class="sv">${ss.length}</div><div class="sl">Streams</div></div>
          <div class="stile"><div class="sv">${((a.total_bandwidth || 0) / 1000).toFixed(1)}<small>Mbps</small></div><div class="sl">Bandwidth</div></div>
          <div class="stile"><div class="sv">${direct}</div><div class="sl"><i style="background:#6fd174"></i>Direct play</div></div>
          <div class="stile"><div class="sv">${ss.length - direct}</div><div class="sl"><i style="background:#ff9a62"></i>Transcoding</div></div></div>
        ${ss.length ? `<div class="svc-tautulli">${ss.map(streamCard).join('')}</div>` : '<div class="card muted" style="margin-top:0">Nothing is playing right now.</div>'}`);
    }));
    jobs.push(tautulli('get_home_stats', { time_range: 7, stats_count: 5 }).then((st) => {
      const pick = (id) => (st || []).find((x) => x.stat_id === id)?.rows || [];
      const blocks = [['top_tv', 'Most Watched Shows'], ['top_movies', 'Most Watched Movies'], ['top_users', 'Top Users']]
        .filter(([id]) => pick(id).length).map(([id, t]) => `<div class="card"><h3>${t}</h3>${pick(id).slice(0, 5).map((r, i) => `<div class="list-row"><span style="width:22px;color:var(--accent);font-weight:800">${i + 1}</span><div class="grow"><div class="l1">${esc(r.title || r.friendly_name || '')}</div></div><span class="muted">${r.total_plays ?? ''} plays</span></div>`).join('')}</div>`);
      if (blocks.length) section(statsEl, 'This Week', '#f0a33a', '#/tautulli/stats', `<div class="svc-tautulli">${blocks.join('')}</div>`);
    }));
  }
  if (s.qbit?.enabled) jobs.push(api('/api/qbit/sync/maindata?rid=0').then((d) => {
    const all = Object.values(d.torrents || {});
    const active = all.filter((t) => t.progress < 1 && !/^(paused|stopped)/.test(t.state)).sort((a, b) => b.dlspeed - a.dlspeed).slice(0, 3);
    section(dlEl, `Downloading · ${fmtSpeed(d.server_state?.dl_info_speed || 0)}`, '#8c6cf2', '#/qbit', active.length
      ? `<div class="svc-qbit">${active.map((t) => `<a class="torrent" href="#/qbit"><div class="tn">${esc(t.name)}</div>
        <div class="bar"><i style="width:${t.progress * 100}%"></i></div>
        <div class="tm"><span>${(t.progress * 100).toFixed(1)}% · ${fmtBytes(t.size)}</span><span>↓ ${fmtSpeed(t.dlspeed)} · ETA ${fmtEta(t.eta)}</span></div></a>`).join('')}</div>`
      : `<div class="card muted" style="margin-top:0">Nothing downloading · ${all.length} torrents idle</div>`);
  }));
  if (!jobs.length) body.innerHTML = `<div class="empty">${icon('server', 48, 1.5)}Connect Tautulli (and qBittorrent) to see server activity here.<br>Unraid metrics are coming.</div>`;
  await Promise.allSettled(jobs);
  poll(() => { if ($('#dbody')) Routes.dashboard(['server']); }, 30000);
};

function heroCarousel(el, sv, items) {
  const feat = items.filter((i) => i.added).sort((a, b) => new Date(b.added) - new Date(a.added)).slice(0, 10);
  if (!feat.length) return;
  el.innerHTML = `<div class="hero-car">${feat.map((i) => {
    const fan = arrImage(sv, i, 'fanart') || arrImage(sv, i);
    const r = itemRating(sv, i);
    return `<a class="slide svc-${sv}" href="#/${sv}/${ARR[sv].item}/${i.id}">
      <div class="sbg" style="${phStyle(i.title)}"></div>${fan ? `<img src="${esc(fan)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
      <div class="scap"><div class="smark">${svcMark(sv, 34)}</div><div class="stitle">${esc(i.title)}</div>
        <div class="smeta">${r ? `<span class="rate-badge">${rating1(r)} ${icon('star', 13)}</span> •` : ''} ${i.year || ''} • ${sv === 'sonarr' ? esc(i.network || 'TV') : esc(i.studio || 'Movie')}</div></div></a>`;
  }).join('')}</div><div class="car-dots">${feat.map((_, k) => `<i class="${k ? '' : 'on'}"></i>`).join('')}</div>`;
  const car = $('.hero-car', el);
  const idx = () => Math.round(car.scrollLeft / car.clientWidth);
  car.addEventListener('scroll', () => $$('.car-dots i', el).forEach((d, k) => d.classList.toggle('on', k === idx())), { passive: true });
  let touched = false;
  car.addEventListener('touchstart', () => { touched = true; }, { passive: true });
  poll(() => { if (!touched && car.isConnected) car.scrollTo({ left: ((idx() + 1) % feat.length) * car.clientWidth, behavior: 'smooth' }); }, 6000);
}

// "Recently Downloaded" from history imports, grouped by series
async function recentCard(sv, el) {
  const isTv = sv === 'sonarr';
  return swr(`recent:${sv}`, () => arr(sv).get(`history?page=1&pageSize=60&sortKey=date&sortDirection=descending&eventType=3&${ARR[sv].historyInclude}`),
    (h) => drawRecentCard(sv, el, h));
}
function drawRecentCard(sv, el, h) {
  const isTv = sv === 'sonarr';
  const recs = (h.records || []).filter((r) => /Imported$/.test(r.eventType));
  const groups = [];
  for (const r of recs) {
    const media = r.series || r.movie;
    if (!media) continue;
    let g = groups.find((x) => x.media.id === media.id);
    if (!g) { if (groups.length >= 8) continue; g = { media, items: [] }; groups.push(g); }
    if (isTv ? !g.items.some((x) => x.episode?.id === r.episode?.id) : !g.items.length) g.items.push(r);
  }
  if (!groups.length) return;
  const wide = (m) => { const src = arrImage(sv, m, 'fanart') || arrImage(sv, m); return `<div class="wide"><div class="ph" style="${phStyle(m.title)}">${esc(m.title)}</div>${src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>`; };
  const line = (r) => isTv && r.episode ? `${r.episode.seasonNumber}x${pad2(r.episode.episodeNumber)}  •  ${r.episode.title || ''}` : [r.movie?.year, r.movie?.studio].filter(Boolean).join('  •  ');
  const extra = (r) => `<div class="rx"><span>${isTv && r.episode?.airDateUtc ? fmtDate(r.episode.airDateUtc, { weekday: 'short', month: 'short', day: 'numeric' }) : esc(r.quality?.quality?.name || '')}</span><span>${r.data?.size ? fmtBytes(+r.data.size) + ' · ' : ''}${ago(r.date)}</span></div>`;
  el.innerHTML = `<div class="rd-card svc-${sv}">
    <a class="rd-head" href="#/${sv}/history">${svcMark(sv, 46)}<div class="grow"><small>From ${ARR[sv].name}</small><b>Recently Downloaded</b></div>${icon('chevRight', 26)}</a>
    ${groups.map((g, gi) => g.items.length > 1
      ? `<button class="rd-item" data-g="${gi}">${wide(g.media)}<div class="rinfo"><div class="rt">${esc(g.media.title)}</div><div class="rs">${g.items.length} episodes</div></div><span class="chev">${icon('chevDown', 26)}</span></button>
         <div class="rd-sub hidden" data-sub="${gi}">${g.items.map((r) => `<a href="#/${sv}/${ARR[sv].item}/${g.media.id}"><div class="rs" style="color:#fff">${esc(line(r))}</div>${extra(r)}</a>`).join('')}</div>`
      : `<a class="rd-item" href="#/${sv}/${ARR[sv].item}/${g.media.id}">${wide(g.media)}<div class="rinfo"><div class="rt">${esc(g.media.title)}</div><div class="rs">${esc(line(g.items[0]))}</div>${extra(g.items[0])}</div></a>`).join('')}
  </div>`;
  el.onclick = (e) => {
    const b = e.target.closest('button[data-g]');
    if (!b) return;
    b.classList.toggle('open');
    $(`[data-sub="${b.dataset.g}"]`, el).classList.toggle('hidden');
  };
}

Routes.settings = () => {
  const svc = 'settings';
  const p = App.prefs;
  const startOpts = ['dashboard', ...enabledServices()];
  setScreen(svc, `<div class="screen no-nav">
    <div class="topbar sticky"><button class="icon-btn" data-back="#/">${icon('back', 26)}</button><div class="title">Settings</div></div>
    <div class="actions" style="margin-top:20px">
      <button class="action" id="startBtn"><span class="ico">${icon('rocket', 26)}</span><span>Startup service<br><small class="muted">${SVC_NAMES[p.startup] || 'Dashboard'}</small></span><span class="arrow">${icon('chevRight', 22)}</span></button>
      <button class="action" id="colsBtn"><span class="ico">${icon('layout', 26)}</span><span>Poster columns<br><small class="muted">${p.cols}</small></span><span class="arrow">${icon('chevRight', 22)}</span></button>
    </div>
    <div class="card"><h3>Services</h3>${['sonarr', 'radarr', 'qbit', 'tautulli', 'playlistarr'].map((n) => `<div class="list-row">${svcMark(n === 'playlistarr' ? 'playlists' : n, 36)}
      <div class="grow"><div class="l1">${n === 'qbit' ? 'qBittorrent' : n === 'playlistarr' ? 'Playlistarr' : SVC_NAMES[n]}</div><div class="l2">${App.config.services[n]?.enabled ? esc(App.config.services[n].webUrl || 'Connected through server') : 'Not configured'}</div></div>
      <span class="tag ${App.config.services[n]?.enabled ? 'green' : ''}">${App.config.services[n]?.enabled ? 'On' : 'Off'}</span></div>`).join('')}
      <p class="muted" style="font-size:13px;line-height:1.5;margin:12px 0 0">Service URLs and API keys live on the server (container environment variables), never on this device.</p></div>
    <div class="actions">
      ${App.config.authRequired ? `<button class="action" id="logoutBtn"><span class="ico">${icon('logout', 26)}</span>Log out</button>` : ''}
      <button class="action" id="resetBtn"><span class="ico">${icon('refresh', 26)}</span>Reset app preferences</button>
    </div>
    ${App.config.tmdb?.enabled ? `<p class="muted" style="text-align:center;font-size:12px;margin:0 30px 8px">This product uses the TMDB API but is not endorsed or certified by TMDB. Where to Watch region: ${esc(App.config.tmdb.region)}.</p>` : ''}
    <p class="muted" style="text-align:center;font-size:13px">Pocketarr ${esc(App.config.version || '')} ${DEMO ? '· demo mode' : ''}</p>
  </div>`);
  $('#startBtn').addEventListener('click', () => menu('Startup Service', startOpts.map((n) => ({
    label: SVC_NAMES[n], checked: p.startup === n, onClick: () => { p.startup = n; savePrefs(); Routes.settings(); },
  }))));
  $('#colsBtn').addEventListener('click', () => menu('Poster columns', [2, 3, 4].map((n) => ({
    label: `${n} columns`, checked: p.cols === n, onClick: () => { p.cols = n; savePrefs(); Routes.settings(); },
  }))));
  $('#logoutBtn')?.addEventListener('click', async () => { await api('/api/logout'); await cacheClear(); App.config.authed = false; location.hash = '#/login'; });
  $('#resetBtn').addEventListener('click', async () => { localStorage.removeItem('pocketarr.prefs'); await cacheClear(); location.reload(); });
};

Routes.login = () => {
  setScreen('dashboard', `<div class="login">
    <div class="brand"><div class="brand-name">pocket<span>arr</span></div></div>
    <form id="lf"><div class="field"><label>Password</label><input id="pw" type="password" autocomplete="current-password" autofocus></div>
      <button class="btn solid block" type="submit">Log in</button><p id="lerr" style="color:#ff7a7e;text-align:center"></p></form></div>`);
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/login', { method: 'POST', body: { password: $('#pw').value } });
      App.config = await api('/api/config');
      location.hash = '#/' + (App.prefs.startup || 'dashboard');
    } catch (err) { $('#lerr').textContent = err.message; }
  });
};

/* ---------- boot ---------- */
(async function boot() {
  document.body.insertAdjacentHTML('afterbegin', `<div class="scrim" id="scrim"></div><aside class="drawer" id="drawer"></aside>${DEMO ? '<div class="demo-banner">DEMO</div>' : ''}`);
  try {
    App.config = DEMO ? Mock.config : await api('/api/config');
  } catch (e) {
    setScreen('dashboard', `<div class="screen no-nav">${errorBox(`Can't reach the Pocketarr server: ${e.message}`)}</div>`);
    return;
  }
  // always have a hash, so going "back" to the first screen is a real hash change (iOS doesn't always fire hashchange for an empty fragment)
  if (!location.hash || location.hash === '#') history.replaceState(null, '', `${location.pathname}${location.search}#/${App.prefs.startup || 'dashboard'}`);
  let depth = history.state?.depth || 0;
  if (history.state?.depth == null) history.replaceState({ depth }, '');
  App.navCount = depth;
  window.addEventListener('hashchange', (e) => {
    const d = history.state?.depth;
    if (d == null) { depth += 1; history.replaceState({ depth }, ''); } else depth = d;
    App.navCount = depth;
    route(e);
  });
  window.addEventListener('popstate', (e) => { depth = history.state?.depth || 0; App.navCount = depth; route(e); });
  route(true);
  if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
