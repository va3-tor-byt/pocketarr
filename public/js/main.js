'use strict';
/* Dashboard, settings, login, boot */

Routes.dashboard = async () => {
  const svc = 'dashboard';
  const s = App.config.services;
  setScreen(svc, `<div class="screen no-nav">
    <div class="row" style="margin:0 12px;gap:8px"><button class="icon-btn" data-menu>${icon('menu', 28)}</button>
      <label class="dsearch">${icon('search', 22)}<input id="dq" type="search" placeholder="Search Movies, TV..." autocomplete="off"></label>
      <a class="icon-btn" href="#/calendar">${icon('calendar', 26)}</a></div>
    <div id="d-search"></div>
    <div id="d-main">
      <div id="d-hero"></div><div id="d-play"></div><div id="d-dl"></div><div id="d-son"></div><div id="d-rad"></div><div id="d-next"></div>
      ${!enabledServices().length ? `<div class="empty">${icon('server', 48, 1.5)}No services configured yet.<br>Add your Sonarr / Radarr / qBittorrent / Tautulli URLs and keys to the container's environment.</div>` : ''}
    </div></div>`);

  const section = (id, title, color, more, body) => {
    const el = $(id);
    if (el) el.innerHTML = `<div class="sec-h"><h2><span class="dot" style="background:${color}"></span>${esc(title)}</h2>${more ? `<button onclick="location.hash='${more}'">See all ${icon('chevRight', 16)}</button>` : ''}</div>${body}`;
  };

  // --- library search across Sonarr + Radarr
  $('#dq').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    $('#d-main').classList.toggle('hidden', !!q);
    if (!q) { $('#d-search').innerHTML = ''; return; }
    const hits = [
      ...(App.cache.sonarr?.items || []).map((i) => ({ sv: 'sonarr', i })),
      ...(App.cache.radarr?.items || []).map((i) => ({ sv: 'radarr', i })),
    ].filter(({ i }) => i.title.toLowerCase().includes(q)).slice(0, 30);
    $('#d-search').innerHTML = hits.length
      ? `<div class="grid" style="--cols:${App.prefs.cols};margin-top:18px">${hits.map(({ sv, i }) => `<div class="svc-${sv}">${tileHTML(sv, i)}</div>`).join('')}</div>`
      : `<div class="empty">Nothing in your library matches “${esc(q)}”.<br><br>
          ${s.sonarr?.enabled ? '<a class="btn" href="#/sonarr/add">Add a series</a> ' : ''}${s.radarr?.enabled ? '<a class="btn" href="#/radarr/add">Add a movie</a>' : ''}</div>`;
  });

  const jobs = [];
  const libs = [];
  if (s.sonarr?.enabled) libs.push(loadItems('sonarr').catch(() => []));
  if (s.radarr?.enabled) libs.push(loadItems('radarr').catch(() => []));

  // --- hero carousel: newest additions with artwork
  jobs.push(Promise.all(libs).then(() => {
    const feat = [
      ...(App.cache.sonarr?.items || []).map((i) => ({ sv: 'sonarr', i })),
      ...(App.cache.radarr?.items || []).map((i) => ({ sv: 'radarr', i })),
    ].filter((x) => x.i.added).sort((a, b) => new Date(b.i.added) - new Date(a.i.added)).slice(0, 10);
    if (!feat.length) return;
    $('#d-hero').innerHTML = `<div class="hero-car" id="car">${feat.map(({ sv, i }) => {
      const fan = arrImage(sv, i, 'fanart') || arrImage(sv, i);
      const r = itemRating(sv, i);
      return `<a class="slide svc-${sv}" href="#/${sv}/${ARR[sv].item}/${i.id}">
        <div class="sbg" style="${phStyle(i.title)}"></div>${fan ? `<img src="${esc(fan)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
        <div class="scap"><div class="smark">${svcMark(sv, 34)}</div><div class="stitle">${esc(i.title)}</div>
          <div class="smeta">${r ? `<span class="rate-badge">${rating1(r)} ${icon('star', 13)}</span> •` : ''} ${i.year || ''} • ${sv === 'sonarr' ? esc(i.network || 'TV') : esc(i.studio || 'Movie')}</div></div></a>`;
    }).join('')}</div><div class="car-dots" id="cdots">${feat.map((_, k) => `<i class="${k ? '' : 'on'}"></i>`).join('')}</div>`;
    const car = $('#car');
    const idx = () => Math.round(car.scrollLeft / car.clientWidth);
    car.addEventListener('scroll', () => $$('#cdots i').forEach((d, k) => d.classList.toggle('on', k === idx())), { passive: true });
    let touched = false;
    car.addEventListener('touchstart', () => { touched = true; }, { passive: true });
    poll(() => { if (!touched && car.isConnected) car.scrollTo({ left: ((idx() + 1) % feat.length) * car.clientWidth, behavior: 'smooth' }); }, 6000);
  }));

  if (s.tautulli?.enabled) jobs.push(tautulli('get_activity').then((a) => {
    const ss = a.sessions || [];
    if (ss.length) section('#d-play', `Now Playing · ${ss.length}`, '#f0a33a', '#/tautulli', `<div class="hscroll svc-tautulli">${ss.map(streamCard).join('')}</div>`);
  }));

  if (s.qbit?.enabled) jobs.push(api('/api/qbit/sync/maindata?rid=0').then((d) => {
    const active = Object.values(d.torrents || {}).filter((t) => t.progress < 1 && !/^(paused|stopped)/.test(t.state)).sort((a, b) => b.dlspeed - a.dlspeed).slice(0, 3);
    if (!active.length) return;
    section('#d-dl', `Downloading · ${fmtSpeed(d.server_state?.dl_info_speed || 0)}`, '#8c6cf2', '#/qbit', `<div class="svc-qbit">${active.map((t) => `<a class="torrent" href="#/qbit"><div class="tn">${esc(t.name)}</div>
      <div class="bar"><i style="width:${t.progress * 100}%"></i></div>
      <div class="tm"><span>${(t.progress * 100).toFixed(1)}% · ${fmtBytes(t.size)}</span><span>↓ ${fmtSpeed(t.dlspeed)} · ETA ${fmtEta(t.eta)}</span></div></a>`).join('')}</div>`);
  }));

  // --- recently downloaded (from history imports), grouped by series
  const recentCard = async (sv, el) => {
    const isTv = sv === 'sonarr';
    const h = await arr(sv).get(`history?page=1&pageSize=60&sortKey=date&sortDirection=descending&eventType=3&${ARR[sv].historyInclude}`);
    const recs = (h.records || []).filter((r) => /Imported$/.test(r.eventType));
    const groups = [];
    for (const r of recs) {
      const media = r.series || r.movie;
      if (!media) continue;
      let g = groups.find((x) => x.media.id === media.id);
      if (!g) { if (groups.length >= 6) continue; g = { media, items: [] }; groups.push(g); }
      if (isTv ? !g.items.some((x) => x.episode?.id === r.episode?.id) : !g.items.length) g.items.push(r);
    }
    if (!groups.length) return;
    const wide = (m) => { const src = arrImage(sv, m, 'fanart') || arrImage(sv, m); return `<div class="wide"><div class="ph" style="${phStyle(m.title)}">${esc(m.title)}</div>${src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>`; };
    const line = (r) => isTv && r.episode ? `${r.episode.seasonNumber}x${pad2(r.episode.episodeNumber)}  •  ${r.episode.title || ''}` : [r.movie?.year, r.movie?.studio].filter(Boolean).join('  •  ');
    const extra = (r) => `<div class="rx"><span>${isTv && r.episode?.airDateUtc ? fmtDate(r.episode.airDateUtc, { weekday: 'short', month: 'short', day: 'numeric' }) : esc(r.quality?.quality?.name || '')}</span><span>${r.data?.size ? fmtBytes(+r.data.size) + ' · ' : ''}${ago(r.date)}</span></div>`;
    $(el).innerHTML = `<div class="rd-card svc-${sv}">
      <a class="rd-head" href="#/${sv}/history">${svcMark(sv, 46)}<div class="grow"><small>From ${ARR[sv].name}</small><b>Recently Downloaded</b></div>${icon('chevRight', 26)}</a>
      ${groups.map((g, gi) => g.items.length > 1
        ? `<button class="rd-item" data-g="${gi}">${wide(g.media)}<div class="rinfo"><div class="rt">${esc(g.media.title)}</div><div class="rs">${g.items.length} episodes</div></div><span class="chev">${icon('chevDown', 26)}</span></button>
           <div class="rd-sub hidden" id="rd-${sv}-${gi}">${g.items.map((r) => `<a href="#/${sv}/${ARR[sv].item}/${g.media.id}"><div class="rs" style="color:#fff">${esc(line(r))}</div>${extra(r)}</a>`).join('')}</div>`
        : `<a class="rd-item" href="#/${sv}/${ARR[sv].item}/${g.media.id}">${wide(g.media)}<div class="rinfo"><div class="rt">${esc(g.media.title)}</div><div class="rs">${esc(line(g.items[0]))}</div>${extra(g.items[0])}</div></a>`).join('')}
    </div>`;
    $(el).addEventListener('click', (e) => {
      const b = e.target.closest('button[data-g]');
      if (!b) return;
      b.classList.toggle('open');
      $(`#rd-${sv}-${b.dataset.g}`).classList.toggle('hidden');
    });
  };
  if (s.sonarr?.enabled) jobs.push(recentCard('sonarr', '#d-son'));
  if (s.radarr?.enabled) jobs.push(recentCard('radarr', '#d-rad'));

  // --- up next (next 7 days) → calendar
  if (s.sonarr?.enabled || s.radarr?.enabled) {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 8 * 86400000);
    jobs.push(loadCalendar(start, end).then((ev) => {
      ev = ev.filter((e) => e.when >= start).sort((a, b) => a.sortTime - b.sortTime).slice(0, 20);
      if (!ev.length) return;
      section('#d-next', 'Up Next', '#6fbf73', '#/calendar', `<div class="hscroll">${ev.map((e) => `<a class="tile svc-${e.kind === 'tv' ? 'sonarr' : 'radarr'}" href="${e.href}">
        ${posterHTML(e.img, e.title, `<span class="date-chip">${esc(e.kind === 'tv' ? inFuture(e.when) : fmtDate(e.when, { weekday: 'short', month: 'short', day: 'numeric' }))}</span>`)}
        <div class="t">${esc(e.title)}</div><div class="s">${esc(e.kind === 'tv' ? e.sub.split('  •')[0] : e.sub)}</div></a>`).join('')}</div>`);
    }));
  }
  await Promise.allSettled(jobs);
};

Routes.settings = () => {
  const svc = 'settings';
  const p = App.prefs;
  const startOpts = ['dashboard', 'calendar', ...enabledServices()];
  setScreen(svc, `<div class="screen no-nav">
    <div class="topbar sticky"><button class="icon-btn" data-back="#/">${icon('back', 26)}</button><div class="title">Settings</div></div>
    <div class="actions" style="margin-top:20px">
      <button class="action" id="startBtn"><span class="ico">${icon('rocket', 26)}</span><span>Startup service<br><small class="muted">${SVC_NAMES[p.startup] || 'Dashboard'}</small></span><span class="arrow">${icon('chevRight', 22)}</span></button>
      <button class="action" id="colsBtn"><span class="ico">${icon('layout', 26)}</span><span>Poster columns<br><small class="muted">${p.cols}</small></span><span class="arrow">${icon('chevRight', 22)}</span></button>
    </div>
    <div class="card"><h3>Services</h3>${['sonarr', 'radarr', 'qbit', 'tautulli'].map((n) => `<div class="list-row">${svcMark(n, 36)}
      <div class="grow"><div class="l1">${SVC_NAMES[n] === 'Torrents' ? 'qBittorrent' : SVC_NAMES[n]}</div><div class="l2">${App.config.services[n]?.enabled ? esc(App.config.services[n].webUrl || 'Connected through server') : 'Not configured'}</div></div>
      <span class="tag ${App.config.services[n]?.enabled ? 'green' : ''}">${App.config.services[n]?.enabled ? 'On' : 'Off'}</span></div>`).join('')}
      <p class="muted" style="font-size:13px;line-height:1.5;margin:12px 0 0">Service URLs and API keys live on the server (container environment variables), never on this device.</p></div>
    <div class="actions">
      ${App.config.authRequired ? `<button class="action" id="logoutBtn"><span class="ico">${icon('logout', 26)}</span>Log out</button>` : ''}
      <button class="action" id="resetBtn"><span class="ico">${icon('refresh', 26)}</span>Reset app preferences</button>
    </div>
    <p class="muted" style="text-align:center;font-size:13px">Pocketarr ${esc(App.config.version || '')} ${DEMO ? '· demo mode' : ''}</p>
  </div>`);
  $('#startBtn').addEventListener('click', () => menu('Startup Service', startOpts.map((n) => ({
    label: SVC_NAMES[n], checked: p.startup === n, onClick: () => { p.startup = n; savePrefs(); Routes.settings(); },
  }))));
  $('#colsBtn').addEventListener('click', () => menu('Poster columns', [2, 3, 4].map((n) => ({
    label: `${n} columns`, checked: p.cols === n, onClick: () => { p.cols = n; savePrefs(); Routes.settings(); },
  }))));
  $('#logoutBtn')?.addEventListener('click', async () => { await api('/api/logout'); App.config.authed = false; location.hash = '#/login'; });
  $('#resetBtn').addEventListener('click', () => { localStorage.removeItem('pocketarr.prefs'); location.reload(); });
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
  window.addEventListener('hashchange', route);
  route();
  if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
