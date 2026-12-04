'use strict';
/* Sonarr + Radarr screens (shared implementation) */

const ARR = {
  sonarr: {
    name: 'Sonarr', list: 'series', item: 'series', noun: 'Series', icon: 'tv',
    tabs: [['all', 'All'], ['upcoming', 'Upcoming'], ['missing', 'Missing']],
    sorts: [['added', 'Date Added'], ['title', 'Title'], ['year', 'Year'], ['rating', 'Rating'], ['size', 'Size'], ['next', 'Next Airing']],
    filters: [['all', 'All'], ['monitored', 'Monitored'], ['unmonitored', 'Unmonitored'], ['continuing', 'Continuing'], ['ended', 'Ended']],
    queueInclude: 'includeSeries=true&includeEpisode=true&includeUnknownSeriesItems=true',
    historyInclude: 'includeSeries=true&includeEpisode=true',
    refreshCmd: 'RefreshSeries', missingCmd: 'MissingEpisodeSearch',
  },
  radarr: {
    name: 'Radarr', list: 'movie', item: 'movie', noun: 'Movies', icon: 'film',
    tabs: [['all', 'All'], ['upcoming', 'Upcoming'], ['missing', 'Missing']],
    sorts: [['added', 'Date Added'], ['title', 'Title'], ['year', 'Year'], ['rating', 'Rating'], ['size', 'Size'], ['release', 'Release Date']],
    filters: [['all', 'All'], ['monitored', 'Monitored'], ['unmonitored', 'Unmonitored'], ['downloaded', 'Downloaded'], ['notdownloaded', 'Not Downloaded']],
    queueInclude: 'includeMovie=true&includeUnknownMovieItems=true',
    historyInclude: 'includeMovie=true',
    refreshCmd: 'RefreshMovie', missingCmd: 'MissingMoviesSearch',
  },
};
const ARR_TABS = [
  { id: 'library', label: 'Library', icon: null },
  { id: 'queue', label: 'Queue', icon: 'queue' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'server', label: 'Server', icon: 'server' },
];
function arrTabs(svc) {
  const c = App.cache[svc] || {};
  return ARR_TABS.map((t) => ({ ...t, icon: t.icon || ARR[svc].icon, count: t.id === 'queue' && c.queueCount ? c.queueCount : 0 }));
}

Routes.sonarr = (a) => arrRoute('sonarr', a);
Routes.radarr = (a) => arrRoute('radarr', a);

function arrRoute(svc, [page, id]) {
  if (!App.config?.services?.[svc]?.enabled) return setScreen(svc, `<div class="screen no-nav">${errorBox(`${ARR[svc].name} isn't configured. Set ${svc.toUpperCase()}_URL and ${svc.toUpperCase()}_API_KEY.`)}</div>`);
  App.cache[svc] = App.cache[svc] || {};
  switch (page) {
    case 'queue': return arrQueue(svc);
    case 'history': return arrHistory(svc);
    case 'server': return arrServer(svc);
    case 'add': return arrAdd(svc);
    case 'series': return seriesDetail(+id);
    case 'movie': return movieDetail(+id);
    default: return arrLibrary(svc);
  }
}

// Last known library from this device (instant), or undefined
async function peekItems(svc) {
  const c = App.cache[svc] || (App.cache[svc] = {});
  if (!c.items) { const hit = await cacheGet(`items:${svc}`); if (hit && !c.items) { c.items = hit; c.itemsAt = 0; } }
  return c.items;
}
async function loadItems(svc, force) {
  const c = App.cache[svc] || (App.cache[svc] = {});
  if (!force && c.items && Date.now() - c.itemsAt < 60000) return c.items;
  if (!c.loading) {
    c.loading = arr(svc).get(ARR[svc].list).then((v) => { c.items = v; c.itemsAt = Date.now(); cacheSet(`items:${svc}`, v); return v; })
      .finally(() => { c.loading = null; });
  }
  return c.loading;
}
async function loadProfiles(svc) {
  const c = App.cache[svc] || (App.cache[svc] = {});
  if (!c.profiles) c.profiles = await arr(svc).get('qualityprofile');
  return c.profiles;
}
async function loadRoots(svc) {
  const c = App.cache[svc];
  if (!c.roots) c.roots = await arr(svc).get('rootfolder');
  return c.roots;
}
function refreshQueueCount(svc) {
  arr(svc).get('queue/status').then((s) => {
    const n = s?.totalCount ?? s?.count ?? 0;
    App.cache[svc].queueCount = n;
    const pill = $(`.bnav [data-tab="queue"] .pill`);
    if (!pill) return;
    $('.count', pill)?.remove();
    if (n) pill.insertAdjacentHTML('beforeend', `<span class="count">${n}</span>`);
  }).catch(() => {});
}
function wireNav(svc) {
  const nav = $('.bnav');
  if (!nav) return;
  nav.addEventListener('click', (e) => {
    if (e.target.closest('[data-fab]')) { location.hash = `#/${svc}/add`; return; }
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    const t = b.dataset.tab;
    const target = t === 'library' ? `#/${svc}` : `#/${svc}/${t}`;
    if (location.hash === target || (t === 'library' && location.hash === `#/${svc}/library`)) route(); else location.hash = target;
  });
}

/* ---------- item helpers ---------- */
const isSeries = (svc) => svc === 'sonarr';
function itemRating(svc, it) {
  if (isSeries(svc)) return it.ratings?.value;
  const r = it.ratings || {};
  return r.tmdb?.value || r.imdb?.value || r.value;
}
function itemSize(svc, it) { return isSeries(svc) ? it.statistics?.sizeOnDisk || 0 : it.sizeOnDisk || it.movieFile?.size || 0; }
function seriesCounts(s) { const st = s.statistics || {}; return { have: st.episodeFileCount || 0, tot: st.episodeCount || 0 }; }
function movieRelease(m) { return m.digitalRelease || m.physicalRelease || m.inCinemas || null; }

function badgeHTML(svc, it) {
  if (isSeries(svc)) {
    const { have, tot } = seriesCounts(it);
    if (!tot && !have) return '';
    const size = itemSize(svc, it);
    const cls = !it.monitored ? 'grey' : have >= tot ? '' : 'red';
    return `<span class="badge ${cls}" style="${cls === 'red' ? 'padding-right:9px' : ''}">${icon('download', 15)} ${have}/${tot}${size ? ` · ${fmtBytes(size, 0)}` : ''}</span>`;
  }
  if (it.hasFile) return `<span class="badge">${icon('download', 15)} ${fmtBytes(itemSize(svc, it), 0)}</span>`;
  if (!it.monitored) return '';
  if (it.isAvailable) return `<span class="badge red">${icon('cloudOff', 15)} Missing<span class="bsearch" data-search="${it.id}">${icon('search', 15)}</span></span>`;
  return `<span class="badge accent">${icon('film', 15)}</span>`;
}
function tileHTML(svc, it) {
  const rating = itemRating(svc, it);
  const href = `#/${svc}/${ARR[svc].item}/${it.id}`;
  return `<a class="tile ${it.monitored ? '' : 'unmon'}" href="${href}">
    ${posterHTML(arrImage(svc, it), it.title, badgeHTML(svc, it))}
    <div class="t">${esc(it.title)}</div>
    <div class="s">${it.year || '—'}${rating ? ` · <span class="star">${icon('star', 14)}</span><span style="color:var(--yellow)">${rating1(rating)}</span>` : ''}</div>
  </a>`;
}

/* ---------- library ---------- */
async function arrLibrary(svc) {
  const cfg = ARR[svc];
  const p = App.prefs[svc];
  const tabs = cfg.tabs.map(([id, l]) => `<button class="seg ${p.tab === id ? 'on' : ''}" data-seg="${id}">${l}</button>`).join('');
  setScreen(svc, `<div class="screen">
    <div class="topbar sticky"><button class="icon-btn" data-menu>${icon('menu', 28)}</button>
      <input id="q" type="search" placeholder="Search library..." autocomplete="off" value="${esc(App.cache[svc].q || '')}"></div>
    <div class="segs">${tabs}<a class="seg-plus" href="#/${svc}/add">${icon('plus', 26, 2.4)}</a></div>
    <div class="toolbar">
      <button class="chip-btn" id="sortBtn">${esc(cfg.sorts.find((s) => s[0] === p.sort)?.[1] || 'Date Added')} ${icon('arrowDown', 20)}</button>
      <button class="chip-btn" id="filterBtn">${icon('filter', 20)} ${p.filter === 'all' ? 'Filters' : esc(cfg.filters.find((f) => f[0] === p.filter)?.[1])} ${icon('chevDown', 18)}</button>
      <span class="spacer"></span>
      <button class="round-btn" id="colsBtn">${icon('layout', 22)}</button>
    </div>
    <div id="lib"><div class="spinner"></div></div>
  </div>${bottomNav(svc, arrTabs(svc), 'library', true)}`);
  wireNav(svc);
  refreshQueueCount(svc);

  const draw = () => drawLibrary(svc);
  $('#q').addEventListener('input', (e) => { App.cache[svc].q = e.target.value; draw(); });
  $$('[data-seg]').forEach((b) => b.addEventListener('click', () => {
    p.tab = b.dataset.seg; savePrefs();
    $$('[data-seg]').forEach((x) => x.classList.toggle('on', x === b)); draw();
  }));
  $('#sortBtn').addEventListener('click', () => menu('Sort by', cfg.sorts.map(([id, l]) => ({
    label: l, checked: p.sort === id, onClick: () => { p.sort = id; savePrefs(); arrLibrary(svc); },
  }))));
  $('#filterBtn').addEventListener('click', () => menu('Filter', cfg.filters.map(([id, l]) => ({
    label: l, checked: p.filter === id, onClick: () => { p.filter = id; savePrefs(); arrLibrary(svc); },
  }))));
  $('#colsBtn').addEventListener('click', () => { App.prefs.cols = App.prefs.cols === 3 ? 4 : App.prefs.cols === 4 ? 2 : 3; savePrefs(); draw(); });
  $('#lib').addEventListener('click', (e) => {
    const s = e.target.closest('[data-search]');
    if (!s) return;
    e.preventDefault(); e.stopPropagation();
    run('Searching for movie…', () => arr(svc).command('MoviesSearch', { movieIds: [+s.dataset.search] }));
  });

  try {
    if (await peekItems(svc)) draw();
    await loadItems(svc, true);
    draw();
  } catch (e) { $('#lib').innerHTML = errorBox(e); }
}

function drawLibrary(svc) {
  const el = $('#lib');
  if (!el) return;
  const p = App.prefs[svc];
  const now = Date.now();
  let items = (App.cache[svc].items || []).slice();
  const q = (App.cache[svc].q || '').trim().toLowerCase();
  if (q) items = items.filter((i) => i.title.toLowerCase().includes(q) || (i.alternateTitles || []).some((a) => a.title?.toLowerCase().includes(q)));

  // tab
  if (isSeries(svc)) {
    if (p.tab === 'upcoming') items = items.filter((s) => s.status === 'upcoming' || (s.nextAiring && new Date(s.nextAiring) > now));
    if (p.tab === 'missing') items = items.filter((s) => { const c = seriesCounts(s); return s.monitored && c.have < c.tot; });
  } else {
    if (p.tab === 'upcoming') items = items.filter((m) => m.monitored && !m.hasFile && !m.isAvailable);
    if (p.tab === 'missing') items = items.filter((m) => m.monitored && !m.hasFile && m.isAvailable);
  }
  // filter
  const f = p.filter;
  if (f === 'monitored') items = items.filter((i) => i.monitored);
  if (f === 'unmonitored') items = items.filter((i) => !i.monitored);
  if (f === 'continuing') items = items.filter((i) => i.status === 'continuing');
  if (f === 'ended') items = items.filter((i) => i.status === 'ended');
  if (f === 'downloaded') items = items.filter((i) => i.hasFile);
  if (f === 'notdownloaded') items = items.filter((i) => !i.hasFile);

  // sort
  const by = {
    added: (a, b) => new Date(b.added) - new Date(a.added),
    title: (a, b) => (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title),
    year: (a, b) => (b.year || 0) - (a.year || 0),
    rating: (a, b) => (itemRating(svc, b) || 0) - (itemRating(svc, a) || 0),
    size: (a, b) => itemSize(svc, b) - itemSize(svc, a),
    next: (a, b) => (a.nextAiring ? new Date(a.nextAiring) : Infinity) - (b.nextAiring ? new Date(b.nextAiring) : Infinity),
    release: (a, b) => new Date(movieRelease(b) || 0) - new Date(movieRelease(a) || 0),
  }[p.tab === 'upcoming' && isSeries(svc) ? 'next' : p.sort] || (() => 0);
  items.sort(by);

  const style = `style="--cols:${App.prefs.cols}"`;
  if (!items.length) { el.innerHTML = `<div class="empty">${icon(ARR[svc].icon, 48, 1.5)}Nothing here${q ? ` matching “${esc(q)}”` : ''}.</div>`; return; }

  if (p.sort === 'added' && !(p.tab === 'upcoming' && isSeries(svc))) {
    const groups = [];
    for (const it of items) {
      const k = it.added ? new Date(it.added).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Unknown';
      if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, items: [] });
      groups[groups.length - 1].items.push(it);
    }
    const collapsed = App.cache[svc].collapsed || (App.cache[svc].collapsed = new Set());
    el.innerHTML = groups.map((g) => `<div class="group-h" data-g="${esc(g.k)}">${esc(g.k)} <span style="transform:rotate(${collapsed.has(g.k) ? -90 : 0}deg);display:inline-block">${icon('chevDown', 20)}</span></div>
      ${collapsed.has(g.k) ? '' : `<div class="grid" ${style}>${g.items.map((i) => tileHTML(svc, i)).join('')}</div>`}`).join('');
    $$('[data-g]', el).forEach((h) => h.addEventListener('click', () => {
      const k = h.dataset.g; collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k); drawLibrary(svc);
    }));
  } else {
    el.innerHTML = `<div class="grid" ${style} style="margin-top:16px">${items.map((i) => tileHTML(svc, i)).join('')}</div>`;
  }
}

/* ---------- manual search (releases) ---------- */
function manualSearch(svc, query, title) {
  sheet(`<h2>Manual Search</h2><div class="sub">${esc(title)}</div><div id="rels"><div class="spinner"></div><p class="muted" style="text-align:center;margin-top:-40px">Searching indexers…</p></div>`, async (el, close) => {
    try {
      const rels = await arr(svc).get(`release?${query}`);
      const box = $('#rels', el);
      if (!rels.length) { box.innerHTML = `<div class="empty">No releases found.</div>`; return; }
      rels.sort((a, b) => (a.rejected - b.rejected));
      box.innerHTML = rels.map((r, i) => {
        const age = r.ageHours != null && r.ageHours < 48 ? `${Math.round(r.ageHours)}h` : `${r.age ?? '?'}d`;
        return `<button class="release" data-i="${i}">
          <div class="rt" style="${r.rejected ? 'opacity:.6' : ''}">${esc(r.title)}</div>
          <div class="rm">
            <span class="tag accent">${esc(r.quality?.quality?.name || '?')}</span>
            <span class="tag">${fmtBytes(r.size)}</span>
            <span class="tag">${age}</span>
            <span class="tag">${esc(r.indexer || '')}</span>
            ${r.protocol === 'torrent' ? `<span class="tag ${r.seeders > 0 ? 'green' : 'red'}">${r.seeders ?? 0}↑ ${r.leechers ?? 0}↓</span>` : '<span class="tag">usenet</span>'}
            ${r.customFormatScore ? `<span class="tag">CF ${r.customFormatScore}</span>` : ''}
          </div>
          ${r.rejected ? `<div class="rej">${esc((r.rejections || []).map((x) => x.reason || x).join(' · '))}</div>` : ''}
        </button>`;
      }).join('');
      box.addEventListener('click', async (e) => {
        const b = e.target.closest('.release');
        if (!b) return;
        const r = rels[+b.dataset.i];
        const ok = await confirmSheet('Grab release?', r.title, 'Download');
        if (!ok) return;
        close();
        run('Sent to download client', () => arr(svc).post('release', { guid: r.guid, indexerId: r.indexerId }));
      });
    } catch (e) { $('#rels', el).innerHTML = errorBox(e); }
  });
}

/* ---------- shared detail bits ---------- */
function heroHTML(svc, it, statusLabel, statusCls, meta, genres) {
  const fan = arrImage(svc, it, 'fanart');
  return `<div class="hero">
    <div class="bg" style="${fan ? `background-image:url('${esc(fan)}')` : phStyle(it.title)}"></div>
    <div class="topbtns"><button data-back="#/${svc}">${icon('back', 24)}</button>
      <div class="r">${typeof plOn === 'function' && plOn() ? `<button id="plBtn" aria-label="Add to playlist">${icon('playlist', 22)}</button>` : ''}<button id="refreshBtn">${icon('refresh', 22)}</button><button id="deleteBtn">${icon('trash', 22)}</button></div></div>
    <div class="hero-body">${posterHTML(arrImage(svc, it), it.title)}
      <div class="info"><span class="status-chip ${statusCls}">${icon(/ended/i.test(statusLabel) ? 'circleX' : /continuing|released/i.test(statusLabel) ? 'check' : 'clock', 18)} ${esc(statusLabel)}</span>
        <h1>${esc(it.title)}</h1><div class="meta">${meta}</div><div class="genres">${esc((genres || []).slice(0, 3).join(' · '))}</div></div>
    </div></div>`;
}
function pillsHTML(svc, it, profiles, ratingsHTML) {
  const prof = profiles.find((p) => p.id === it.qualityProfileId);
  return `<div class="pills">
    <button class="pill-btn mon ${it.monitored ? 'on' : ''}" id="monBtn">${icon(it.monitored ? 'bookmarkFill' : 'bookmark', 28)}</button>
    <button class="pill-btn q" id="profBtn">${esc(prof?.name || 'Profile')}</button>
    <div class="pill-btn r">${ratingsHTML}</div></div>`;
}
function wireCommonDetail(svc, it, profiles, reload) {
  const endpoint = `${ARR[svc].item}/${it.id}`;
  $('#monBtn').addEventListener('click', () => run(it.monitored ? 'Unmonitored' : 'Monitored', async () => {
    await arr(svc).put(endpoint, { ...it, monitored: !it.monitored }); App.cache[svc].itemsAt = 0; reload();
  }));
  $('#profBtn').addEventListener('click', () => menu('Quality Profile', profiles.map((p) => ({
    label: p.name, checked: p.id === it.qualityProfileId,
    onClick: () => run('Profile updated', async () => { await arr(svc).put(endpoint, { ...it, qualityProfileId: p.id }); reload(); }),
  }))));
  $('#refreshBtn').addEventListener('click', () => run('Refresh started', () =>
    arr(svc).command(ARR[svc].refreshCmd, isSeries(svc) ? { seriesId: it.id } : { movieIds: [it.id] })));
  $('#deleteBtn').addEventListener('click', async () => {
    const ok = await confirmSheet(`Delete ${it.title}?`, `Removes it from ${ARR[svc].name}.`, 'Delete', true, toggleRow('Also delete files from disk', 'files', false));
    if (!ok) return;
    run('Deleted', async () => {
      const q = isSeries(svc) ? `deleteFiles=${ok.files}&addImportListExclusion=false` : `deleteFiles=${ok.files}&addImportExclusion=false`;
      await arr(svc).del(`${endpoint}?${q}`);
      App.cache[svc].itemsAt = 0;
      location.hash = `#/${svc}`;
    });
  });
  $('.overview')?.addEventListener('click', (e) => e.currentTarget.classList.toggle('open'));
  $('#plBtn')?.addEventListener('click', () => addToPlaylist(it.title, isSeries(svc) ? 'tv' : 'movie', it.year));
}
const kv = (ic, k, v) => `<div class="kv"><span class="ico">${icon(ic, 24)}</span><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`;

/* ---------- series detail ---------- */
async function seriesDetail(id, fresh) {
  const fetcher = async () => {
    const [s, eps, profiles] = await Promise.all([arr('sonarr').get(`series/${id}`), arr('sonarr').get(`episode?seriesId=${id}`), loadProfiles('sonarr')]);
    return { s, eps, profiles };
  };
  if (fresh) { const d = await fetcher(); cacheSet(`series:${id}`, d); return renderSeries(id, d); }
  return swr(`series:${id}`, fetcher, (d) => renderSeries(id, d), { spinner: 'sonarr' });
}
function renderSeries(id, { s, eps, profiles }) {
  const svc = 'sonarr';
  App.cache[svc] = App.cache[svc] || {};
  const open = App.cache[svc].openSeason ?? null;
  const reload = () => seriesDetail(id, true);
  const st = s.statistics || {};
  const seasons = (s.seasons || []).slice().sort((a, b) => (a.seasonNumber === 0) - (b.seasonNumber === 0) || b.seasonNumber - a.seasonNumber);
  const r = s.ratings?.value;
  const now = Date.now();

  const epRow = (e) => {
    const aired = e.airDateUtc && new Date(e.airDateUtc) < now;
    const tag = e.hasFile ? '<span class="tag green">Downloaded</span>'
      : !e.monitored ? '<span class="tag">Unmonitored</span>'
        : aired ? '<span class="tag red">Missing</span>' : `<span class="tag accent">${e.airDateUtc ? inFuture(e.airDateUtc) : 'TBA'}</span>`;
    return `<div class="ep"><span class="num">${e.episodeNumber}</span>
      <div class="grow"><div class="et">${esc(e.title || 'TBA')}</div><div class="ed">${e.airDateUtc ? fmtDate(e.airDateUtc) : 'TBA'}</div></div>
      ${tag}
      <button class="icon-btn" style="width:36px;height:36px;color:${e.monitored ? 'var(--accent)' : 'var(--dim)'}" data-epmon="${e.id}">${icon(e.monitored ? 'bookmarkFill' : 'bookmark', 20)}</button>
      <button class="icon-btn" style="width:30px;height:36px;color:var(--accent)" data-epmore="${e.id}">${icon('dots', 20)}</button></div>`;
  };

  const seasonHTML = (se) => {
    const ss = se.statistics || {};
    const have = ss.episodeFileCount || 0, tot = ss.episodeCount || 0;
    const missing = Math.max(0, tot - have);
    const pct = tot ? (have / tot) * 100 : 0;
    const isOpen = open === se.seasonNumber;
    const list = isOpen ? eps.filter((e) => e.seasonNumber === se.seasonNumber).sort((a, b) => b.episodeNumber - a.episodeNumber) : [];
    return `<div class="season">
      <div class="season-head">
        <button class="bm ${se.monitored ? '' : 'off'}" data-smon="${se.seasonNumber}">${icon(se.monitored ? 'bookmarkFill' : 'bookmark', 24)}</button>
        <button class="row" data-sopen="${se.seasonNumber}" style="gap:10px;flex:1;min-width:0">
          <span class="name">${se.seasonNumber === 0 ? 'Specials' : `Season ${se.seasonNumber}`}</span><span class="cnt">${have}/${tot}</span>
          ${missing && se.monitored ? `<span class="tag red">${missing} Missing</span>` : ''}</button>
        <button class="more" data-smore="${se.seasonNumber}">${icon('dots', 24)}</button>
      </div>
      <div class="bar ${have >= tot && tot ? 'green' : ''}"><i style="width:${pct}%"></i></div>
      ${isOpen ? `<div class="eps">${list.map(epRow).join('') || '<div class="muted" style="padding:10px 0">No episodes</div>'}</div>` : ''}
    </div>`;
  };

  setScreen(svc, `<div class="detail">
    ${heroHTML(svc, s, s.status === 'continuing' ? 'Continuing' : s.status === 'upcoming' ? 'Upcoming' : 'Ended', s.status,
      `${esc(s.network || '')}${s.year ? ` · ${s.year}` : ''}${s.runtime ? ` · ${s.runtime}m` : ''}`, s.genres)}
    ${pillsHTML(svc, s, profiles, `<span class="big"><span class="star">${icon('star', 22)}</span>${rating1(r)}</span>${s.ratings?.votes ? `<span class="subs muted">${s.ratings.votes.toLocaleString()}<br>votes</span>` : ''}`)}
    ${s.overview ? `<div class="card"><h3>Overview</h3><div class="overview">${esc(s.overview)}</div></div>` : ''}
    <div class="card"><h3>Seasons</h3>
      <div class="season-stats">
        <div>${icon('download', 26)}Downloaded<b>${st.episodeFileCount || 0}/${st.episodeCount || 0}</b></div>
        <div>${icon('folder', 26)}On Disk<b>${fmtBytes(st.sizeOnDisk)}</b></div>
        <div>${icon('calendar', 26)}Next<b>${s.nextAiring ? esc(inFuture(s.nextAiring)) : '—'}</b></div>
      </div>
      ${seasons.map(seasonHTML).join('')}
    </div>
    <div class="card"><h3>Details</h3>
      ${kv('circleX', 'Status', esc(s.status ? s.status[0].toUpperCase() + s.status.slice(1) : '—'))}
      ${kv('tv', 'Network', esc(s.network || '—'))}
      ${kv('clock', 'Air Time', esc(s.airTime || '—'))}
      ${kv('globe', 'Original Language', esc(s.originalLanguage?.name || '—'))}
      ${kv('info', 'Type', esc(s.seriesType || 'standard'))}
      ${kv('folder', 'Path', esc(s.path || '—'))}
      ${kv('calendar', 'Added', fmtDate(s.added))}
    </div>
  </div>`);
  wireCommonDetail(svc, s, profiles, reload);
  enrichDetail('tv', s);

  const v = viewEl();
  const putSeries = (patch) => arr(svc).put(`series/${s.id}`, { ...s, ...patch });
  v.addEventListener('click', (e) => {
    const t = (sel) => e.target.closest(sel);
    let b;
    if ((b = t('[data-sopen]'))) {
      const n = +b.dataset.sopen;
      App.cache[svc].openSeason = open === n ? null : n;
      const y = window.scrollY; renderSeries(id, { s, eps, profiles }); window.scrollTo(0, y);
    } else if ((b = t('[data-smon]'))) {
      const n = +b.dataset.smon;
      const seasons2 = s.seasons.map((x) => (x.seasonNumber === n ? { ...x, monitored: !x.monitored } : x));
      run(null, async () => { await putSeries({ seasons: seasons2 }); const y = window.scrollY; await seriesDetail(id, true); window.scrollTo(0, y); });
    } else if ((b = t('[data-smore]'))) {
      const n = +b.dataset.smore;
      const se = s.seasons.find((x) => x.seasonNumber === n);
      const label = n === 0 ? 'Specials' : `Season ${n}`;
      menu(label, [
        { icon: 'auto', label: 'Automatic Season Search', onClick: () => run(`Searching ${label}…`, () => arr(svc).command('SeasonSearch', { seriesId: s.id, seasonNumber: n })) },
        { icon: 'userSearch', label: 'Manual Season Search', onClick: () => manualSearch(svc, `seriesId=${s.id}&seasonNumber=${n}`, `${s.title} — ${label}`) },
        { icon: 'bookmark', label: se.monitored ? 'Stop Monitoring' : 'Start Monitoring', onClick: () => b.closest('.season').querySelector('[data-smon]').click() },
        { icon: 'trash', label: 'Delete All Episode Files', danger: true, onClick: async () => {
          const ok = await confirmSheet(`Delete ${label} files?`, 'This permanently deletes every episode file in this season from disk.', 'Delete Files', true);
          if (!ok) return;
          run('Episode files deleted', async () => {
            const files = (await arr(svc).get(`episodefile?seriesId=${s.id}`)).filter((f) => f.seasonNumber === n);
            if (files.length) await arr(svc).del('episodefile/bulk', { episodeFileIds: files.map((f) => f.id) });
            seriesDetail(id, true);
          });
        } },
      ]);
    } else if ((b = t('[data-epmon]'))) {
      const ep = eps.find((x) => x.id === +b.dataset.epmon);
      run(null, async () => { await arr(svc).put('episode/monitor', { episodeIds: [ep.id], monitored: !ep.monitored }); const y = window.scrollY; await seriesDetail(id, true); window.scrollTo(0, y); });
    } else if ((b = t('[data-epmore]'))) {
      const ep = eps.find((x) => x.id === +b.dataset.epmore);
      const code = epCode(ep.seasonNumber, ep.episodeNumber);
      menu(`${code} · ${ep.title || ''}`, [
        { icon: 'auto', label: 'Automatic Search', onClick: () => run(`Searching ${code}…`, () => arr(svc).command('EpisodeSearch', { episodeIds: [ep.id] })) },
        { icon: 'userSearch', label: 'Manual Search', onClick: () => manualSearch(svc, `episodeId=${ep.id}`, `${s.title} ${code}`) },
        ...(ep.hasFile ? [{ icon: 'trash', label: 'Delete Episode File', danger: true, onClick: async () => {
          if (!(await confirmSheet('Delete file?', `${s.title} ${code}`, 'Delete', true))) return;
          run('File deleted', async () => { await arr(svc).del(`episodefile/${ep.episodeFileId}`); seriesDetail(id, true); });
        } }] : []),
      ], ep.overview || undefined);
    }
  });
}

/* ---------- movie detail ---------- */
async function movieDetail(id, fresh) {
  const fetcher = async () => {
    const [m, profiles] = await Promise.all([arr('radarr').get(`movie/${id}`), loadProfiles('radarr')]);
    return { m, profiles };
  };
  if (fresh) { const d = await fetcher(); cacheSet(`movie:${id}`, d); return renderMovie(id, d); }
  return swr(`movie:${id}`, fetcher, (d) => renderMovie(id, d), { spinner: 'radarr' });
}
function renderMovie(id, { m, profiles }) {
  const svc = 'radarr';
  const reload = () => movieDetail(id, true);
  const r = m.ratings || {};
  const f = m.movieFile;
  const status = m.status === 'released' ? 'Released' : m.status === 'inCinemas' ? 'In Cinemas' : m.status === 'announced' ? 'Announced' : (m.status || 'TBA');
  const subs = [r.imdb?.value && `<span style="color:#f5c542">${rating1(r.imdb.value)}</span> IMDb`, r.rottenTomatoes?.value && `<span style="color:#fa5b4a">${r.rottenTomatoes.value}%</span> RT`].filter(Boolean);
  const mi = f?.mediaInfo || {};

  setScreen(svc, `<div class="detail">
    ${heroHTML(svc, m, status, (m.status || '').toLowerCase(), `${esc(m.studio || '')}${m.year ? ` · ${m.year}` : ''}${m.runtime ? ` · ${m.runtime}m` : ''}`, m.genres)}
    ${pillsHTML(svc, m, profiles, `<span class="big"><span class="star">${icon('star', 22)}</span>${rating1(r.tmdb?.value || r.imdb?.value)}</span>${subs.length ? `<span class="subs">${subs.join('<br>')}</span>` : ''}`)}
    ${m.overview ? `<div class="card"><h3>Overview</h3><div class="overview">${esc(m.overview)}</div></div>` : ''}
    <div class="card"><h3>File ${m.hasFile ? '<span class="tag green">Downloaded</span>' : m.isAvailable && m.monitored ? '<span class="tag red">Missing</span>' : '<span class="tag">Not available</span>'}</h3>
      ${f ? `${kv('film', 'Quality', esc(f.quality?.quality?.name || '—'))}
        ${kv('hdd', 'Size', fmtBytes(f.size))}
        ${mi.videoCodec ? kv('tv', 'Video', esc(`${mi.resolution || ''} ${mi.videoCodec}${mi.videoDynamicRangeType ? ' ' + mi.videoDynamicRangeType : ''}`)) : ''}
        ${mi.audioCodec ? kv('info', 'Audio', esc(`${mi.audioCodec} ${mi.audioChannels || ''}`)) : ''}
        ${kv('folder', 'File', esc(f.relativePath || f.path || '—'))}` : ''}
      <div class="btn-row" style="margin-top:${f ? 14 : 0}px">
        <button class="btn" id="autoBtn">${icon('auto', 20)} Auto Search</button>
        <button class="btn" id="manBtn">${icon('userSearch', 20)} Manual</button>
      </div>
      ${f ? `<button class="btn danger block" id="delFileBtn" style="margin-top:10px">${icon('trash', 20)} Delete File</button>` : ''}
    </div>
    <div class="card"><h3>Details</h3>
      ${kv('circleX', 'Status', esc(status))}
      ${kv('film', 'Studio', esc(m.studio || '—'))}
      ${kv('calendar', 'In Cinemas', fmtDate(m.inCinemas))}
      ${kv('calendar', 'Digital', fmtDate(m.digitalRelease))}
      ${kv('calendar', 'Physical', fmtDate(m.physicalRelease))}
      ${kv('info', 'Certification', esc(m.certification || '—'))}
      ${kv('globe', 'Original Language', esc(m.originalLanguage?.name || '—'))}
      ${kv('rocket', 'Min. Availability', esc(m.minimumAvailability || '—'))}
      ${kv('folder', 'Path', esc(m.path || '—'))}
      ${kv('clock', 'Added', fmtDate(m.added))}
    </div>
  </div>`);
  wireCommonDetail(svc, m, profiles, reload);
  enrichDetail('movie', m);
  $('#autoBtn').addEventListener('click', () => run('Searching…', () => arr(svc).command('MoviesSearch', { movieIds: [m.id] })));
  $('#manBtn').addEventListener('click', () => manualSearch(svc, `movieId=${m.id}`, m.title));
  $('#delFileBtn')?.addEventListener('click', async () => {
    if (!(await confirmSheet('Delete movie file?', 'The file is removed from disk; the movie stays in Radarr.', 'Delete', true))) return;
    run('File deleted', async () => { await arr(svc).del(`moviefile/${f.id}`); App.cache[svc].itemsAt = 0; reload(); });
  });
}

/* ---------- queue ---------- */
async function arrQueue(svc) {
  setScreen(svc, `<div class="screen">
    <div class="topbar sticky"><button class="icon-btn" data-menu>${icon('menu', 28)}</button><div class="title">Queue</div>
      <button class="icon-btn" id="rssBtn">${icon('sync', 24)}</button></div>
    <div id="q" style="margin-top:14px"><div class="spinner"></div></div></div>${bottomNav(svc, arrTabs(svc), 'queue', true)}`);
  wireNav(svc);
  $('#rssBtn').addEventListener('click', () => run('RSS sync started', () => arr(svc).command('RssSync')));
  let records = [];
  const draw = async (cachedData) => {
    try {
      const data = cachedData || await arr(svc).get(`queue?page=1&pageSize=200&${ARR[svc].queueInclude}`);
      if (!cachedData) cacheSet(`queue:${svc}`, data);
      const plmap = typeof playlistarrQueueIndexNow === 'function' ? playlistarrQueueIndexNow() : null;
      records = data.records || [];
      App.cache[svc].queueCount = data.totalRecords ?? records.length;
      const box = $('#q');
      if (!box) return;
      if (!records.length) { box.innerHTML = `<div class="empty">${icon('queue', 48, 1.5)}The queue is empty.</div>`; return; }
      box.innerHTML = `<div class="card" style="padding:4px 16px">${records.map((r, i) => {
        const media = r.series || r.movie || {};
        const done = r.size ? ((r.size - r.sizeleft) / r.size) * 100 : 0;
        const warn = r.trackedDownloadStatus === 'warning' || r.trackedDownloadStatus === 'error' || r.status === 'failed';
        const title = r.series ? `${media.title} · ${r.episode ? epCode(r.episode.seasonNumber, r.episode.episodeNumber) : ''}` : (media.title || r.title);
        const state = r.trackedDownloadState === 'importPending' ? 'Import pending' : r.trackedDownloadState === 'importing' ? 'Importing'
          : r.status === 'paused' ? 'Paused' : r.status === 'queued' ? 'Queued' : r.status === 'delay' ? 'Delayed' : r.timeleft ? r.timeleft.replace(/^00:/, '') : r.status;
        const msg = warn ? (r.statusMessages?.[0]?.messages?.[0] || r.errorMessage || 'Needs attention') : '';
        return `<button class="list-row" data-i="${i}">${thumbHTML(arrImage(svc, media), media.title || r.title)}
          <div class="grow"><div class="l1">${esc(title)}</div>
            <div class="l2">${esc(r.quality?.quality?.name || '')} · ${esc(r.downloadClient || r.protocol || '')} · ${fmtBytes(r.size)}</div>
            ${plmap ? `<div class="pl-tags">${playlistarrLabel(plmap, r)}</div>` : ''}
            <div class="bar ${warn ? 'red' : ''}" style="margin-top:8px"><i style="width:${done}%"></i></div>
            <div class="l2" style="display:flex;justify-content:space-between"><span style="${warn ? 'color:#ff7a7e' : ''}">${esc(msg || `${Math.round(done)}%`)}</span><span>${esc(state || '')}</span></div>
          </div></button>`;
      }).join('')}</div>`;
    } catch (e) { const b = $('#q'); if (b) b.innerHTML = errorBox(e); }
  };
  $('#q').addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const r = records[+b.dataset.i];
    menu(r.title, [
      { icon: 'trash', label: 'Remove from queue', onClick: () => run('Removed', async () => { await arr(svc).del(`queue/${r.id}?removeFromClient=true&blocklist=false`); draw(); }) },
      { icon: 'circleX', label: 'Remove & blocklist', danger: true, onClick: () => run('Removed & blocklisted', async () => { await arr(svc).del(`queue/${r.id}?removeFromClient=true&blocklist=true`); draw(); }) },
      { icon: 'close', label: 'Remove, keep in client', onClick: () => run('Removed', async () => { await arr(svc).del(`queue/${r.id}?removeFromClient=false&blocklist=false`); draw(); }) },
    ]);
  });
  const cached = await cacheGet(`queue:${svc}`);
  if (cached) await draw(cached);
  await draw();
  poll(() => draw(), 5000);
}

/* ---------- history ---------- */
const HISTORY_EVENTS = {
  grabbed: ['Grabbed', 'download', 'accent'],
  downloadFolderImported: ['Imported', 'check', 'green'],
  seriesFolderImported: ['Imported', 'check', 'green'],
  movieFolderImported: ['Imported', 'check', 'green'],
  downloadFailed: ['Failed', 'alert', 'red'],
  episodeFileDeleted: ['Deleted', 'trash', 'orange'],
  movieFileDeleted: ['Deleted', 'trash', 'orange'],
  episodeFileRenamed: ['Renamed', 'sync', ''],
  movieFileRenamed: ['Renamed', 'sync', ''],
  downloadIgnored: ['Ignored', 'circleX', ''],
};
async function arrHistory(svc) {
  setScreen(svc, `<div class="screen">
    <div class="topbar sticky"><button class="icon-btn" data-menu>${icon('menu', 28)}</button><div class="title">History</div></div>
    <div id="h" style="margin-top:14px"><div class="spinner"></div></div></div>${bottomNav(svc, arrTabs(svc), 'history', true)}`);
  wireNav(svc);
  let page = 1, all = [];
  const load = async (cachedFirst) => {
    const data = cachedFirst || await arr(svc).get(`history?page=${page}&pageSize=40&sortKey=date&sortDirection=descending&${ARR[svc].historyInclude}`);
    if (page === 1 && !cachedFirst) { cacheSet(`history:${svc}`, data); all = []; }
    all = page === 1 ? (data.records || []) : all.concat(data.records || []);
    const more = data.totalRecords > all.length;
    const box = $('#h');
    if (!box) return;
    if (!all.length) { box.innerHTML = `<div class="empty">${icon('history', 48, 1.5)}No history yet.</div>`; return; }
    box.innerHTML = `<div class="card" style="padding:4px 16px">${all.map((r) => {
      const [label, ic, cls] = HISTORY_EVENTS[r.eventType] || [r.eventType, 'info', ''];
      const media = r.series || r.movie || {};
      const sub = r.episode ? `${epCode(r.episode.seasonNumber, r.episode.episodeNumber)} · ${r.episode.title || ''}` : r.sourceTitle;
      return `<a class="list-row" href="#/${svc}/${ARR[svc].item}/${media.id || ''}">${thumbHTML(arrImage(svc, media), media.title || r.sourceTitle)}
        <div class="grow"><div class="l1">${esc(media.title || r.sourceTitle)}</div><div class="l2">${esc(sub)}</div>
          <div class="l2" style="display:flex;gap:6px;align-items:center;margin-top:6px"><span class="tag ${cls}">${icon(ic, 13)} ${esc(label)}</span><span class="tag">${esc(r.quality?.quality?.name || '')}</span></div></div>
        <span class="muted" style="font-size:12px;flex:none">${ago(r.date)}</span></a>`;
    }).join('')}</div>${more ? '<div style="padding:0 14px"><button class="btn block" id="moreBtn">Load more</button></div>' : ''}`;
    $('#moreBtn')?.addEventListener('click', (e) => { e.target.disabled = true; page++; load().catch(toastErr); });
  };
  const cached = await cacheGet(`history:${svc}`);
  if (cached) await load(cached);
  try { await load(); } catch (e) { if (!cached && $('#h')) $('#h').innerHTML = errorBox(e); }
}

/* ---------- server ---------- */
function arrStatsHTML(svc, items) {
  if (!items) return '<div class="stats"></div>';
  const size = items.reduce((a, i) => a + itemSize(svc, i), 0);
  const [n, u] = fmtBytes(size).split(' ');
  const cells = isSeries(svc)
    ? [[items.length, 'Series'], [items.filter((s) => s.status === 'continuing').length, 'Continuing'], [items.filter((s) => s.monitored).length, 'Monitored']]
    : [[items.length, 'Movies'], [items.filter((m) => m.hasFile).length, 'On Disk'], [items.filter((m) => m.monitored).length, 'Monitored']];
  return `<div class="stats">${cells.map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}
    <div class="stat"><b>${n}<small>${u}</small></b><span>Size</span></div></div>`;
}
async function arrServer(svc) {
  const cfg = ARR[svc];
  await peekItems(svc);
  setScreen(svc, `<div class="screen">
    <div class="topbar sticky"><button class="icon-btn" data-menu>${icon('menu', 28)}</button><span id="stats" style="flex:1;display:flex">${arrStatsHTML(svc, App.cache[svc].items)}</span></div>
    <div class="server-hero"><div class="logo">${icon(cfg.icon, 48)}</div><h2>${cfg.name}</h2><p id="ver">&nbsp;</p></div>
    <div class="actions">
      <button class="action" data-a="settings"><span class="ico">${icon('settings', 28)}</span>Settings<span class="arrow">${icon('arrowRight', 24)}</span></button>
      <button class="action" data-a="web"><span class="ico">${icon('web', 28)}</span>View on Web<span class="arrow">${icon('arrowRight', 24)}</span></button>
    </div>
    <div class="actions">
      <button class="action" data-a="rss"><span class="ico">${icon('sync', 28)}</span>RSS Sync<span class="arrow">${icon('arrowRight', 24)}</span></button>
      <button class="action" data-a="refresh"><span class="ico">${icon('refresh', 28)}</span>Update Library<span class="arrow">${icon('arrowRight', 24)}</span></button>
      <button class="action" data-a="missing"><span class="ico">${icon('searchX', 28)}</span>Search All Missing<span class="arrow">${icon('arrowRight', 24)}</span></button>
    </div>
    <div id="health"></div><div id="disks"></div>
  </div>${bottomNav(svc, arrTabs(svc), 'server', true)}`);
  wireNav(svc);
  const web = App.config.services[svc].webUrl;
  viewEl().addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'web' || a === 'settings') {
      if (!web) return toast(`Set ${svc.toUpperCase()}_WEB_URL to open the web UI`, true);
      window.open(a === 'settings' ? `${web}/settings` : web, '_blank');
    }
    if (a === 'rss') run('RSS sync started', () => arr(svc).command('RssSync'));
    if (a === 'refresh') run('Library refresh started', () => arr(svc).command(cfg.refreshCmd));
    if (a === 'missing') {
      if (await confirmSheet('Search all missing?', `${cfg.name} will search your indexers for every monitored, missing item. This can hit a lot of indexer API calls.`, 'Search')) {
        run('Missing search started', () => arr(svc).command(cfg.missingCmd));
      }
    }
  });
  try {
    const [status, health, disks, items] = await Promise.all([
      arr(svc).get('system/status'), arr(svc).get('health').catch(() => []), arr(svc).get('diskspace').catch(() => []), loadItems(svc),
    ]);
    $('#ver').textContent = `v${status.version}`;
    $('#stats').innerHTML = arrStatsHTML(svc, items);
    if (health.length) {
      $('#health').innerHTML = `<div class="card"><h3>Health</h3>${health.map((h) => `<div class="list-row"><span class="ico" style="color:${h.type === 'error' ? 'var(--red)' : 'var(--yellow)'}">${icon('alert', 22)}</span><div class="grow"><div class="l2" style="white-space:normal;color:#d6d7de;font-size:14px">${esc(h.message)}</div></div></div>`).join('')}</div>`;
    }
    if (disks.length) {
      $('#disks').innerHTML = `<div class="card"><h3>Disk Space</h3>${disks.map((d) => {
        const used = d.totalSpace - d.freeSpace, pct = d.totalSpace ? (used / d.totalSpace) * 100 : 0;
        return `<div style="padding:10px 0"><div class="row" style="justify-content:space-between;font-size:15px"><span>${esc(d.label || d.path)}</span><span class="muted">${fmtBytes(d.freeSpace)} free</span></div>
          <div class="bar ${pct > 90 ? 'red' : ''}" style="margin-top:8px"><i style="width:${pct}%"></i></div></div>`;
      }).join('')}</div>`;
    }
  } catch (e) { $('#ver').textContent = e.message; }
}

/* ---------- add ---------- */
async function arrAdd(svc) {
  const cfg = ARR[svc];
  setScreen(svc, `<div class="screen no-nav">
    <div class="topbar sticky"><button class="icon-btn" data-back="#/${svc}">${icon('back', 26)}</button>
      <input id="term" type="search" placeholder="Add ${isSeries(svc) ? 'a series' : 'a movie'}…" autocomplete="off" enterkeyhint="search"></div>
    <div id="res"><div class="empty">${icon('search', 48, 1.5)}Search by title${isSeries(svc) ? ', or tvdb:12345' : ', or tmdb:12345 / imdb:tt…'}</div></div></div>`);
  const input = $('#term');
  setTimeout(() => input.focus(), 50);
  let results = [], tmr, seq = 0;
  const search = async () => {
    const term = input.value.trim();
    if (term.length < 2) return;
    const my = ++seq;
    $('#res').innerHTML = '<div class="spinner"></div>';
    try {
      results = await arr(svc).get(`${cfg.list}/lookup?term=${encodeURIComponent(term)}`);
      if (my !== seq) return;
      if (!results.length) { $('#res').innerHTML = '<div class="empty">No results.</div>'; return; }
      $('#res').innerHTML = `<div class="card" style="padding:4px 16px">${results.slice(0, 40).map((r, i) => {
        const inLib = r.id > 0;
        return `<button class="list-row" data-i="${i}">${thumbHTML(r.remotePoster || arrImage(svc, r), r.title)}
          <div class="grow"><div class="l1">${esc(r.title)}</div>
            <div class="l2">${r.year || ''}${r.network ? ` · ${esc(r.network)}` : ''}${r.studio ? ` · ${esc(r.studio)}` : ''}${r.statistics?.seasonCount ? ` · ${r.statistics.seasonCount} seasons` : ''}</div>
            <div class="l2" style="white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${esc(r.overview || '')}</div></div>
          ${inLib ? '<span class="tag green">In library</span>' : `<span class="chev">${icon('plus', 22)}</span>`}</button>`;
      }).join('')}</div>`;
    } catch (e) { if (my === seq) $('#res').innerHTML = errorBox(e); }
  };
  input.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(search, 450); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(tmr); search(); input.blur(); } });
  $('#res').addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const r = results[+b.dataset.i];
    if (r.id > 0) { location.hash = `#/${svc}/${cfg.item}/${r.id}`; return; }
    addSheet(svc, r);
  });
}

async function addSheet(svc, r) {
  let profiles, roots;
  try { [profiles, roots] = await Promise.all([loadProfiles(svc), loadRoots(svc)]); } catch (e) { return toastErr(e); }
  const last = App.prefs[svc].addDefaults || {};
  const opt = (list, val, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const series = isSeries(svc);
  sheet(`<h2>${esc(r.title)}</h2><div class="sub">${r.year || ''}</div>
    <div class="field"><label>Root folder</label><select id="root">${opt(roots.map((x) => [x.path, `${x.path} (${fmtBytes(x.freeSpace)} free)`]), last.root)}</select></div>
    <div class="field"><label>Quality profile</label><select id="prof">${opt(profiles.map((p) => [p.id, p.name]), last.prof)}</select></div>
    ${series ? `<div class="field"><label>Monitor</label><select id="mon">${opt([['all', 'All Episodes'], ['future', 'Future Episodes'], ['missing', 'Missing Episodes'], ['existing', 'Existing Episodes'], ['firstSeason', 'First Season'], ['lastSeason', 'Latest Season'], ['pilot', 'Pilot Episode'], ['none', 'None']], last.mon || 'all')}</select></div>
      <div class="field"><label>Series type</label><select id="stype">${opt([['standard', 'Standard'], ['anime', 'Anime'], ['daily', 'Daily']], r.seriesType || 'standard')}</select></div>
      ${toggleRow('Season folders', 'seasonFolder', true)}`
    : `<div class="field"><label>Minimum availability</label><select id="avail">${opt([['announced', 'Announced'], ['inCinemas', 'In Cinemas'], ['released', 'Released']], 'released')}</select></div>
      ${toggleRow('Monitored', 'monitored', true)}`}
    ${toggleRow(series ? 'Start search for missing episodes' : 'Start search for movie', 'search', true)}
    <button class="btn solid block" id="addBtn" style="margin-top:14px">${icon('plus', 20)} Add ${series ? 'Series' : 'Movie'}</button>`,
  (el, close) => {
    el.addEventListener('click', (e) => { const s = e.target.closest('.switch'); if (s) s.classList.toggle('on'); });
    const sw = (k) => $(`.switch[data-k="${k}"]`, el)?.classList.contains('on');
    $('#addBtn', el).addEventListener('click', async (e) => {
      e.target.disabled = true;
      const root = $('#root', el).value, prof = +$('#prof', el).value;
      const body = series ? {
        ...r, qualityProfileId: prof, rootFolderPath: root, monitored: true, seasonFolder: sw('seasonFolder'),
        seriesType: $('#stype', el).value,
        addOptions: { monitor: $('#mon', el).value, searchForMissingEpisodes: sw('search'), searchForCutoffUnmetEpisodes: false },
      } : {
        ...r, qualityProfileId: prof, rootFolderPath: root, monitored: sw('monitored'), minimumAvailability: $('#avail', el).value,
        addOptions: { searchForMovie: sw('search'), monitor: 'movieOnly' },
      };
      App.prefs[svc].addDefaults = { root, prof, mon: series ? $('#mon', el).value : undefined, avail: series ? undefined : $('#avail', el).value };
      savePrefs();
      try {
        const added = await arr(svc).post(ARR[svc].list, body);
        close();
        toast(`Added ${r.title}`);
        App.cache[svc].itemsAt = 0;
        location.hash = `#/${svc}/${ARR[svc].item}/${added.id}`;
      } catch (err) { e.target.disabled = false; toastErr(err); }
    });
  });
}
