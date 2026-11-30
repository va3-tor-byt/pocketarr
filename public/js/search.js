'use strict';
/* Universal search: your library first, then new titles from Sonarr + Radarr lookups (TVDB / TMDB). */

Routes.search = async ([qArg] = []) => {
  const s = App.config.services;
  const canTv = s.sonarr?.enabled, canMovie = s.radarr?.enabled;
  setScreen('dashboard', `<div class="screen no-nav search-screen">
    <div class="search-top">
      <button class="icon-btn" data-back="#/dashboard">${icon('back', 26)}</button>
      <input id="sq" type="search" placeholder="Search Movies, TV..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="${esc(decodeURIComponent(qArg || ''))}">
      <button class="icon-btn" id="sclear">${icon('close', 26)}</button>
    </div>
    <div id="sres"></div></div>`);
  const input = $('#sq');
  setTimeout(() => input.focus(), 60);
  if (canTv) loadItems('sonarr').catch(() => {});
  if (canMovie) loadItems('radarr').catch(() => {});

  const recent = () => App.prefs.recentSearches || [];
  const remember = (q) => { App.prefs.recentSearches = [q, ...recent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8); savePrefs(); };

  const row = (r) => {
    if (r.kind === 'person') {
      return `<button class="sr-row" data-k="${r.key}">
        <div class="sr-avatar">${r.img ? `<img src="${esc(r.img)}" alt="" loading="lazy" onerror="this.remove()">` : icon('user', 30)}</div>
        <div class="grow"><div class="sr-t">${esc(r.title)}</div><div class="sr-kind" style="margin-top:3px">${esc(r.dept || 'Person')}</div>
          ${r.knownFor ? `<div class="sr-o">${esc(r.knownFor)}</div>` : ''}</div></button>`;
    }
    const sub = r.kind === 'tv' ? 'sonarr' : 'radarr';
    return `<button class="sr-row svc-${sub}" data-k="${r.key}">
      ${r.img ? thumbHTML(r.img, r.title) : `<div class="thumb sr-noimg">${icon(r.kind === 'tv' ? 'tv' : 'film', 26)}</div>`}
      <div class="grow"><div class="sr-t">${esc(r.title)}</div>
        <div class="sr-y">${r.year || ''}<span class="sr-kind">${r.kind === 'tv' ? 'TV' : 'Movie'}${r.network ? ` · ${esc(r.network)}` : ''}</span>${r.inLib ? '<span class="tag green">In library</span>' : ''}</div>
        ${r.overview ? `<div class="sr-o">${esc(r.overview)}</div>` : ''}</div></button>`;
  };

  let results = new Map(), seq = 0, tmr;
  const showRecent = () => {
    const rs = recent();
    $('#sres').innerHTML = rs.length ? `<div class="sec-h" style="margin-top:18px"><h2 style="font-size:17px">Recent searches</h2><button id="rclear">Clear</button></div>
      ${rs.map((q) => `<button class="sr-recent" data-q="${esc(q)}">${icon('history', 20)}<span>${esc(q)}</span></button>`).join('')}`
      : `<div class="empty">${icon('search', 48, 1.5)}Search your library, or find something new to add.</div>`;
    $('#rclear')?.addEventListener('click', () => { App.prefs.recentSearches = []; savePrefs(); showRecent(); });
  };

  const search = async () => {
    const q = input.value.trim();
    history.replaceState(history.state, '', `#/search${q ? '/' + encodeURIComponent(q) : ''}`);
    lastRouted = location.hash;
    if (q.length < 2) { results.clear(); return showRecent(); }
    const my = ++seq;
    const ql = q.toLowerCase();
    // 1) library matches, instantly
    const lib = [
      ...(App.cache.sonarr?.items || []).map((i) => ({ kind: 'tv', i })),
      ...(App.cache.radarr?.items || []).map((i) => ({ kind: 'movie', i })),
    ].filter(({ i }) => i.title.toLowerCase().includes(ql) || (i.alternateTitles || []).some((a) => a.title?.toLowerCase().includes(ql)))
      .slice(0, 12).map(({ kind, i }) => ({
        key: `${kind}-lib-${i.id}`, kind, id: i.id, inLib: true, title: i.title, year: i.year, network: kind === 'tv' ? i.network : i.studio,
        overview: i.overview, img: arrImage(kind === 'tv' ? 'sonarr' : 'radarr', i),
      }));
    results = new Map(lib.map((r) => [r.key, r]));
    const draw = (loading) => {
      if (my !== seq) return;
      const all = [...results.values()];
      const mine = all.filter((r) => r.inLib), fresh = all.filter((r) => !r.inLib && r.kind !== 'person'), people = all.filter((r) => r.kind === 'person');
      $('#sres').innerHTML = (mine.length ? `<div class="sr-h">In your library</div>${mine.map(row).join('')}` : '') +
        (fresh.length ? `<div class="sr-h">Movies &amp; TV</div>${fresh.map(row).join('')}` : '') +
        (people.length ? `<div class="sr-h">People</div>${people.map(row).join('')}` : '') +
        (loading ? '<div class="spinner sm" style="margin:22px auto"></div>' : (!all.length ? `<div class="empty">No results for “${esc(q)}”.</div>` : ''));
    };
    draw(true);
    // 2) online lookups through Sonarr / Radarr
    const lookups = [];
    if (canTv) lookups.push(arr('sonarr').get(`series/lookup?term=${encodeURIComponent(q)}`).then((list) => list.slice(0, 20).map((r, n) => ({ kind: 'tv', n, r }))).catch(() => []));
    if (canMovie) lookups.push(arr('radarr').get(`movie/lookup?term=${encodeURIComponent(q)}`).then((list) => list.slice(0, 20).map((r, n) => ({ kind: 'movie', n, r }))).catch(() => []));
    const peopleP = tmdbOn() ? tmdb('search/person', { query: q, include_adult: 'false' }).then((d) => (d.results || []).filter((x) => x.popularity > 0.5 || x.profile_path).slice(0, 5)).catch(() => []) : Promise.resolve([]);
    const [found, people] = await Promise.all([Promise.all(lookups).then((x) => x.flat()), peopleP]);
    if (my !== seq) return;
    // interleave TV and movies by each service's own relevance order; exact title matches first
    found.sort((a, b) => ((b.r.title || '').toLowerCase() === ql) - ((a.r.title || '').toLowerCase() === ql) || a.n - b.n || (a.kind === 'tv' ? -1 : 1));
    for (const { kind, r } of found) {
      const inLib = r.id > 0;
      const libKey = `${kind}-lib-${r.id}`;
      if (inLib && results.has(libKey)) continue;
      const key = inLib ? libKey : `${kind}-new-${r.tvdbId || r.tmdbId || r.title}`;
      results.set(key, {
        key, kind, id: r.id, inLib, raw: r, title: r.title, year: r.year, network: kind === 'tv' ? r.network : r.studio,
        overview: r.overview, img: r.remotePoster || (r.images || []).find((i) => i.coverType === 'poster')?.remoteUrl || '',
      });
    }
    for (const pp of people) {
      results.set(`person-${pp.id}`, {
        key: `person-${pp.id}`, kind: 'person', id: pp.id, title: pp.name, dept: pp.known_for_department,
        knownFor: (pp.known_for || []).map((k) => k.title || k.name).filter(Boolean).slice(0, 3).join(', '), img: tmdbImg(pp.profile_path, 'w185'),
      });
    }
    draw(false);
  };

  input.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(search, 350); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(tmr); if (input.value.trim()) remember(input.value.trim()); search(); input.blur(); } });
  $('#sclear').addEventListener('click', () => { input.value = ''; input.focus(); search(); });
  $('#sres').addEventListener('click', (e) => {
    const rq = e.target.closest('[data-q]');
    if (rq) { input.value = rq.dataset.q; search(); return; }
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const r = results.get(b.dataset.k);
    if (!r) return;
    if (input.value.trim()) remember(input.value.trim());
    if (r.kind === 'person') { location.hash = `#/person/${r.id}`; return; }
    const svc = r.kind === 'tv' ? 'sonarr' : 'radarr';
    if (r.inLib) { location.hash = `#/${svc}/${ARR[svc].item}/${r.id}`; return; }
    // open the overview page; adding happens from there
    const pid = r.kind === 'tv' ? r.raw?.tvdbId : r.raw?.tmdbId;
    if (pid) { location.hash = `#/preview/${r.kind}/${pid}`; return; }
    document.body.dataset.svc = svc;
    addSheet(svc, r.raw);
  });
  if (input.value.trim()) search(); else showRecent();
};
