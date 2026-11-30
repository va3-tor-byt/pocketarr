'use strict';
/* Overview pages for titles not in the library, people pages, cast and "where to watch" (TMDB). */

const tmdbOn = () => !!App.config?.tmdb?.enabled;
const tmdb = (p, params = {}) => api(`/api/tmdb/${p}?${new URLSearchParams(params)}`);
const tmdbImg = (path, size = 'w342') => (path && !DEMO ? `https://image.tmdb.org/t/p/${size}${path}` : '');
const money = (n) => (n ? '$' + Math.round(n).toLocaleString('en-US') : '—');
const fmtRuntime = (m) => (m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`) : '');

/* ---------- shared cards ---------- */
function castCardHTML(cast) {
  if (!cast?.length) return '';
  return `<div class="card" style="padding:18px 0"><h3 style="padding:0 18px">Cast</h3><div class="hscroll cast-row">${cast.slice(0, 20).map((c) => `
    <a class="cast" href="#/person/${c.id}">
      <div class="cast-pic">${c.profile_path && !DEMO ? `<img src="${esc(tmdbImg(c.profile_path, 'w185'))}" alt="" loading="lazy" onerror="this.remove()">` : icon('user', 30)}</div>
      <div class="cast-n">${esc(c.name)}</div><div class="cast-c">${esc(c.character || (c.roles || [])[0]?.character || '')}</div></a>`).join('')}</div></div>`;
}
function watchCardHTML(prov, title) {
  const region = App.config?.tmdb?.region || 'CA';
  const r = prov?.results?.[region];
  if (!r) return `<div class="card"><h3>Where to Watch</h3><p class="muted" style="margin:0">Not available to stream, rent or buy in ${esc(region)} right now.</p></div>`;
  const group = (label, list) => (list?.length ? `<div class="wtw-g"><div class="wtw-l">${label}</div><div class="wtw-logos">${list.map((p) => `
    <span class="wtw-p">${p.logo_path && !DEMO ? `<img src="${esc(tmdbImg(p.logo_path, 'w92'))}" alt="" loading="lazy">` : ''}<small>${esc(p.provider_name)}</small></span>`).join('')}</div></div>` : '');
  return `<div class="card"><h3>Where to Watch <span class="muted" style="font-size:13px;font-weight:600">${esc(region)}</span></h3>
    ${group('Stream', r.flatrate)}${group('Free', [...(r.free || []), ...(r.ads || [])])}${group('Rent', r.rent)}${group('Buy', r.buy)}
    <p class="muted" style="font-size:12px;margin:10px 0 0">Availability data from JustWatch via TMDB.${r.link ? ` <a href="${esc(r.link)}" target="_blank" rel="noopener" style="color:var(--accent)">See all options</a>` : ''}</p></div>`;
}
// TMDB id for a Sonarr series (newer Sonarr has tmdbId; otherwise look it up from the TVDB id)
async function tmdbTvId(series) {
  if (series.tmdbId) return series.tmdbId;
  if (!series.tvdbId) return null;
  const f = await tmdb(`find/${series.tvdbId}`, { external_source: 'tvdb_id' });
  return f.tv_results?.[0]?.id || null;
}
// Append Cast (and Where to Watch) to a library detail page
async function enrichDetail(kind, item) {
  if (!tmdbOn()) return;
  try {
    const id = kind === 'movie' ? item.tmdbId : await tmdbTvId(item);
    if (!id) return;
    const d = await tmdb(`${kind === 'movie' ? 'movie' : 'tv'}/${id}`, { append_to_response: kind === 'movie' ? 'credits' : 'aggregate_credits' });
    const cast = kind === 'movie' ? d.credits?.cast : d.aggregate_credits?.cast;
    const host = $('.detail');
    if (host && cast?.length) {
      const anchor = $$('.detail .card', host).find((c) => /Details/.test(c.querySelector('h3')?.textContent || ''));
      anchor ? anchor.insertAdjacentHTML('beforebegin', castCardHTML(cast)) : host.insertAdjacentHTML('beforeend', castCardHTML(cast));
    }
  } catch { /* enrichment is optional */ }
}

/* ---------- overview page for a title that isn't in the library ---------- */
// #/preview/movie/<tmdbId>   #/preview/tv/<tvdbId>
Routes.preview = async ([kind, rawId]) => {
  const isTv = kind === 'tv';
  const svc = isTv ? 'sonarr' : 'radarr';
  const id = +rawId;
  loading(svc);
  if (!App.config.services[svc]?.enabled) return setScreen(svc, `<div class="screen no-nav">${errorBox(`${ARR[svc].name} isn't configured.`)}</div>`);
  let item;
  if (isTv) item = (await arr('sonarr').get(`series/lookup?term=${encodeURIComponent('tvdb:' + id)}`))[0];
  else {
    item = await arr('radarr').get(`movie/lookup/tmdb?tmdbId=${id}`).catch(() => null);
    if (!item || Array.isArray(item)) item = (await arr('radarr').get(`movie/lookup?term=${encodeURIComponent('tmdb:' + id)}`))[0];
  }
  if (!item) return setScreen(svc, `<div class="screen no-nav">${errorBox('Could not find that title.')}</div>`);
  if (item.id > 0) { history.replaceState(history.state, '', `#/${svc}/${ARR[svc].item}/${item.id}`); return route(true); }

  let t = null; // TMDB extras
  if (tmdbOn()) {
    try {
      const tid = isTv ? await tmdbTvId(item) : id;
      if (tid) t = await tmdb(`${isTv ? 'tv' : 'movie'}/${tid}`, { append_to_response: isTv ? 'aggregate_credits,watch/providers,videos,content_ratings' : 'credits,watch/providers,videos,release_dates' });
    } catch { t = null; }
  }

  const img = (type) => (item.images || []).find((i) => i.coverType === type)?.remoteUrl || (type === 'poster' ? item.remotePoster : '') || '';
  const poster = img('poster') || tmdbImg(t?.poster_path);
  const fan = img('fanart') || tmdbImg(t?.backdrop_path, 'w1280');
  const trailerKey = item.youTubeTrailerId || (t?.videos?.results || []).find((v) => v.site === 'YouTube' && v.type === 'Trailer')?.key;
  const region = App.config?.tmdb?.region || 'CA';
  let cert = item.certification;
  if (!cert && t) {
    cert = isTv ? (t.content_ratings?.results || []).find((r) => r.iso_3166_1 === region || r.iso_3166_1 === 'US')?.rating
      : ((t.release_dates?.results || []).find((r) => r.iso_3166_1 === region) || (t.release_dates?.results || []).find((r) => r.iso_3166_1 === 'US'))?.release_dates?.find((d) => d.certification)?.certification;
  }
  const runtime = item.runtime || t?.runtime || t?.episode_run_time?.[0];
  const r = item.ratings || {};
  const big = isTv ? r.value || t?.vote_average : r.tmdb?.value || t?.vote_average;
  const subs = isTv ? [] : [
    r.imdb?.value && `<span style="color:#f5c542">${rating1(r.imdb.value)}</span> IMDb`,
    r.metacritic?.value && `<span style="color:#6fd174">${r.metacritic.value}</span> Meta`,
    r.rottenTomatoes?.value && `<span style="color:#fa5b4a">${r.rottenTomatoes.value}%</span> RT`,
  ].filter(Boolean);
  const dateCol = (ic, label, d) => `<div>${icon(ic, 26)}${label}<b class="${d ? '' : 'muted'}" style="${d ? '' : 'font-weight:500'}">${d ? fmtDate(d, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Unknown'}</b></div>`;
  const profit = t && t.budget && t.revenue ? t.revenue - t.budget : null;

  setScreen(svc, `<div class="detail">
    <div class="hero">
      <div class="bg" style="${fan ? `background-image:url('${esc(fan)}')` : phStyle(item.title)}"></div>
      <div class="topbtns"><button data-back="#/search">${icon('back', 24)}</button></div>
      ${trailerKey ? `<a class="trailer-btn" href="https://www.youtube.com/watch?v=${esc(trailerKey)}" target="_blank" rel="noopener" aria-label="Play trailer">${icon('play', 34)}</a>` : ''}
      <div class="hero-body">${posterHTML(poster, item.title)}
        <div class="info"><h1>${esc(item.title)}</h1>
          <div class="meta">${cert ? `<span class="cert">${esc(cert)}</span> · ` : ''}${item.year || ''}${runtime ? ` · ${fmtRuntime(runtime)}` : ''}${isTv && item.network ? ` · ${esc(item.network)}` : ''}</div>
          <div class="genres">${esc((item.genres || []).slice(0, 3).join(' · '))}</div></div></div></div>
    <div class="pills">
      <button class="pill-btn q" id="addBtn" style="flex:1">${icon('plus', 20)} Add to ${ARR[svc].name}</button>
      <div class="pill-btn r"><span class="big"><span class="star">${icon('star', 22)}</span>${rating1(big)}</span>${subs.length ? `<span class="subs">${subs.join('<br>')}</span>` : ''}</div>
    </div>
    ${item.overview || t?.overview ? `<div class="card"><h3>Overview</h3><div class="overview open">${esc(item.overview || t.overview)}</div></div>` : ''}
    <div class="card"><h3>Details</h3>
      ${isTv ? `
        ${kv('circleX', 'Status', esc(item.status ? item.status[0].toUpperCase() + item.status.slice(1) : '—'))}
        ${kv('tv', 'Network', esc(item.network || '—'))}
        ${kv('layout', 'Seasons', String(item.statistics?.seasonCount || (item.seasons || []).filter((x) => x.seasonNumber > 0).length || '—'))}
        ${kv('calendar', 'First Aired', fmtDate(item.firstAired))}
        ${kv('globe', 'Original Language', esc(item.originalLanguage?.name || '—'))}`
      : `<div class="season-stats" style="border-bottom:1px solid rgba(255,255,255,.08)">
          ${dateCol('film', 'Theaters', item.inCinemas)}${dateCol('web', 'Digital', item.digitalRelease)}${dateCol('hdd', 'Physical', item.physicalRelease)}</div>
        ${kv('globe', 'Original Language', esc(item.originalLanguage?.name || '—'))}
        ${kv('film', 'Studio', esc(item.studio || '—'))}
        ${t && (t.budget || t.revenue) ? `<div class="kv" style="display:block"><div class="k">Budget / Revenue</div>
          <div style="margin-top:6px;font-size:16px">${money(t.budget)} / ${money(t.revenue)}${profit != null ? ` <span style="color:${profit >= 0 ? '#6fd174' : '#ff7a7e'}">(${profit >= 0 ? 'Profit' : 'Loss'} ${profit >= 0 ? '' : '-'}${money(Math.abs(profit))})</span>` : ''}</div></div>` : ''}`}
    </div>
    ${t ? watchCardHTML(t['watch/providers'], item.title) : ''}
    ${t ? castCardHTML(isTv ? t.aggregate_credits?.cast : t.credits?.cast) : ''}
  </div>`);
  $('#addBtn').addEventListener('click', () => addSheet(svc, item));
};

/* ---------- person page ---------- */
Routes.person = async ([rawId]) => {
  loading('dashboard');
  const p = await tmdb(`person/${+rawId}`, { append_to_response: 'combined_credits' });
  const lib = {
    movie: new Map((App.cache.radarr?.items || []).map((m) => [m.tmdbId, m])),
    tv: new Map((App.cache.sonarr?.items || []).filter((s) => s.tmdbId).map((s) => [s.tmdbId, s])),
  };
  const seen = new Set();
  const credits = [...(p.combined_credits?.cast || []), ...(p.combined_credits?.crew || [])]
    .filter((c) => (c.media_type === 'movie' || c.media_type === 'tv') && !seen.has(c.media_type + c.id) && seen.add(c.media_type + c.id))
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 60);
  const age = p.birthday ? Math.floor((new Date(p.deathday || Date.now()) - new Date(p.birthday)) / 31557600000) : null;
  setScreen('dashboard', `<div class="detail">
    <div class="hero person-hero"><div class="topbtns"><button data-back="#/search">${icon('back', 24)}</button></div>
      <div class="hero-body"><div class="person-pic">${p.profile_path && !DEMO ? `<img src="${esc(tmdbImg(p.profile_path, 'h632'))}" alt="">` : icon('user', 60)}</div>
        <div class="info"><h1>${esc(p.name)}</h1><div class="meta">${esc(p.known_for_department || '')}</div>
          <div class="genres">${p.birthday ? `Born ${fmtDate(p.birthday)}${age != null && !p.deathday ? ` (${age})` : ''}` : ''}${p.place_of_birth ? `<br>${esc(p.place_of_birth)}` : ''}</div></div></div></div>
    ${p.biography ? `<div class="card"><h3>Biography</h3><div class="overview">${esc(p.biography)}</div></div>` : ''}
    <div class="sec-h"><h2>Known For</h2></div>
    <div class="grid" style="--cols:${App.prefs.cols}">${credits.map((c) => {
      const isTv = c.media_type === 'tv';
      const have = lib[isTv ? 'tv' : 'movie'].get(c.id);
      const title = c.title || c.name;
      const year = (c.release_date || c.first_air_date || '').slice(0, 4);
      const href = have ? `#/${isTv ? 'sonarr' : 'radarr'}/${isTv ? 'series' : 'movie'}/${have.id}` : isTv ? '' : `#/preview/movie/${c.id}`;
      return `<a class="tile svc-${isTv ? 'sonarr' : 'radarr'}" ${href ? `href="${href}"` : `data-tvtmdb="${c.id}"`}>
        ${posterHTML(tmdbImg(c.poster_path), title, have ? `<span class="badge">${icon('check', 14)} In library</span>` : '')}
        <div class="t">${esc(title)}</div><div class="s">${year}${c.character ? ` · ${esc(c.character)}` : c.job ? ` · ${esc(c.job)}` : ''}</div></a>`;
    }).join('')}</div>
  </div>`);
  $('.overview')?.addEventListener('click', (e) => e.currentTarget.classList.toggle('open'));
  viewEl().addEventListener('click', async (e) => {
    const a = e.target.closest('[data-tvtmdb]');
    if (!a) return;
    e.preventDefault();
    try {
      const ids = await tmdb(`tv/${a.dataset.tvtmdb}/external_ids`);
      if (!ids.tvdb_id) return toast('This show is not on TVDB, so Sonarr cannot add it', true);
      location.hash = `#/preview/tv/${ids.tvdb_id}`;
    } catch (err) { toastErr(err); }
  });
};
