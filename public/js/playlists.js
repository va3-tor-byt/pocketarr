'use strict';
/* Playlists: Pocketarr's phone UI for Playlistarr (which keeps running as its own container). */

const plOn = () => !!App.config?.services?.playlistarr?.enabled;
const pla = (p, opts) => api(`/api/playlistarr/${p}`, opts);
const PLS = { resp: null, draft: null, items: [], prompt: '', back: '#/playlists' };

const PL_STATUS = {
  in_library: ['green', 'check', 'In library'],
  missing: ['accent', 'download', 'Will grab'],
  new: ['accent', 'sparkles', 'New match'],
  grabbing: ['blue', 'search', 'Searching'],
  downloading: ['blue', 'download', 'Downloading'],
  arriving: ['teal', 'clock', 'Arriving in Plex'],
  not_found: ['red', 'alert', 'Not found yet'],
  skipped: ['', 'close', 'Skipped'],
};
const PL_INFLIGHT = ['grabbing', 'downloading', 'arriving'];
const PL_QREASON = { stalled: 'orange', failed: 'red', import_blocked: 'red', importing: 'teal', queued: '', paused: '', delayed: '', client_down: 'red' };
const PL_EXAMPLES = ['Christmas episodes from Bob’s Burgers', 'All things Lord of the Rings, in story order', 'Every Thanksgiving episode in my library', 'Which shows have great Christmas episodes?'];

const plThumb = (path, title) => thumbHTML(!path ? '' : /^https?:/.test(path) ? path : DEMO ? '' : `/api/playlistarr/thumb?path=${encodeURIComponent(path)}`, title || '');
const sxe = (s, e) => `S${pad2(s || 0)}E${pad2(e || 0)}`;
const canGrabPL = (it, arrs) => (it.type === 'movie' ? !!arrs.radarr : !!arrs.sonarr);
function plStatusTag(it) {
  if (it.status === 'downloading' && it.queue_reason && it.queue_text) {
    return `<span class="tag ${PL_QREASON[it.queue_reason] ?? ''}">${icon('alert', 12)} ${esc(it.queue_text)}${it.stalled_hours ? ` · ${it.stalled_hours} h` : ''}</span>`;
  }
  const [cls, ic, label] = PL_STATUS[it.status] || ['', 'info', it.status];
  return `<span class="tag ${cls}">${icon(ic, 12)} ${label}${it.status === 'downloading' && it.progress != null ? ` ${it.progress}%` : ''}</span>`;
}
function plSub(it, withShow) {
  if (it.type === 'movie') return `Movie${it.year ? ' · ' + it.year : ''}`;
  const ep = it.special ? 'Special' : sxe(it.season, it.episode);
  return `${withShow && it.show ? esc(it.show) + ' · ' : ''}${ep}${it.airdate ? ' · ' + esc(it.airdate) : ''}`;
}
function plContents(r) {
  const names = [...(r.wishlist_shows || []).map((s) => s.title), ...(r.wish_movies || []).map((m) => m.title)];
  return names.length ? names.join(', ') : r.scope === 'library' ? 'From your library' : 'No shows yet';
}
function plLocalSummary(items) {
  const inc = items.filter((i) => i.checked);
  return { in_library: inc.filter((i) => i.status === 'in_library').length, to_grab: inc.filter((i) => ['missing', 'new'].includes(i.status)).length,
    in_progress: inc.filter((i) => PL_INFLIGHT.includes(i.status)).length, not_found: inc.filter((i) => i.status === 'not_found').length,
    episodes: inc.filter((i) => i.type === 'episode').length, movies: inc.filter((i) => i.type === 'movie').length };
}
function plStats(s, mode) {
  return `<div class="tiles pl-tiles">
    <div class="stile"><div class="sv">${s.episodes + s.movies}</div><div class="sl">${mode === 'draft' ? 'Selected' : 'In playlist'}</div></div>
    <div class="stile"><div class="sv" style="color:#6fd174">${s.in_library}</div><div class="sl">In library</div></div>
    <div class="stile"><div class="sv" style="color:#35c5f4">${mode === 'draft' ? s.to_grab : s.in_progress}</div><div class="sl">${mode === 'draft' ? 'To grab' : 'On the way'}</div></div>
    <div class="stile"><div class="sv" style="${s.not_found ? 'color:#ff7a7e' : ''}">${mode === 'draft' ? s.movies : s.not_found + s.to_grab}</div><div class="sl">${mode === 'draft' ? 'Movies' : 'Waiting'}</div></div></div>`;
}
function plGroups(items, d) {
  const n = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (d?.sort === 'story' && (d.story_order || []).length) {
    const order = d.story_order;
    const idx = (it) => { const i = order.findIndex((e) => (it.type === 'movie' ? e.type === 'movie' && n(e.title) === n(it.title) : e.type === 'show' && n(e.title) === n(it.show))); return i < 0 ? order.length : i; };
    return new Map([['In story order', [...items].sort((a, b) => idx(a) - idx(b) || String(a.airdate || '').localeCompare(String(b.airdate || '')) || (a.season || 99) - (b.season || 99) || (a.episode || 0) - (b.episode || 0))]]);
  }
  if (d?.sort === 'airdate') return new Map([['In release order', [...items].sort((a, b) => String(a.airdate || '9999').localeCompare(String(b.airdate || '9999')) || (a.episode || 0) - (b.episode || 0))]]);
  const g = new Map();
  [...items].sort((a, b) => (a.type === 'movie') - (b.type === 'movie') || String(a.show || '').localeCompare(String(b.show || '')) || (a.season || 99) - (b.season || 99) || (a.episode || 0) - (b.episode || 0))
    .forEach((it) => { const k = it.type === 'movie' ? 'Movies' : it.show || 'Episodes'; if (!g.has(k)) g.set(k, []); g.get(k).push(it); });
  return g;
}
// mode 'draft' = local checkboxes; 'rule' = live (toggles call Playlistarr)
function plItemList(items, mode, arrs, d) {
  let html = '';
  for (const [name, list] of plGroups(items, d)) {
    html += `<div class="group-h">${esc(name)} <span class="muted" style="font-weight:600;font-size:13px">${list.filter((i) => i.checked).length} of ${list.length}</span></div><div class="card pl-list">`;
    for (const it of list) {
      const grabOff = !canGrabPL(it, arrs) && ['missing', 'new'].includes(it.status);
      const locked = mode === 'rule' && PL_INFLIGHT.includes(it.status);
      const acts = [];
      if (mode === 'rule' && it.status === 'not_found') acts.push(`<button class="btn xs" data-act="retry" data-k="${esc(it.key)}">${icon('refresh', 14)} Retry</button>`);
      if (mode === 'rule' && it.status === 'new') acts.push(`<button class="btn xs" data-act="skip" data-k="${esc(it.key)}">Skip</button>`);
      if (mode === 'rule' && it.kind === 'wish' && it.status === 'downloading') acts.push(`<button class="btn xs" data-act="another" data-k="${esc(it.key)}">${icon('refresh', 14)} Another release</button>`);
      if (mode === 'rule' && it.kind === 'wish' && ['downloading', 'grabbing'].includes(it.status)) acts.push(`<button class="btn xs ghost" data-act="cancel" data-k="${esc(it.key)}">Cancel</button>`);
      html += `<div class="pl-item ${it.checked ? '' : 'off'}" data-k="${esc(it.key)}" data-kind="${it.kind}">
        <button class="cbox ${it.checked ? 'on' : ''}" ${locked || grabOff ? 'disabled' : ''} aria-label="Include">${icon('check', 16, 3)}</button>
        ${plThumb(it.thumb, it.title)}
        <div class="grow"><div class="l1">${esc(it.title || 'Untitled')}</div><div class="l2">${plSub(it, name.startsWith('In '))}</div>
          <div class="pl-tags">${plStatusTag(it)}${it.reason === 'part' && it.detail ? `<span class="tag teal">${esc(it.detail)}</span>` : ''}${it.retries ? `<span class="tag">${icon('refresh', 12)} Retried ${it.retries}×</span>` : ''}${grabOff ? `<span class="tag">Needs ${it.type === 'movie' ? 'Radarr' : 'Sonarr'}</span>` : ''}</div>
          ${it.status === 'downloading' && !['queued', 'paused', 'import_blocked', 'importing'].includes(it.queue_reason) ? `<div class="bar" style="margin-top:8px"><i style="width:${it.progress || 0}%"></i></div>` : ''}
          ${it.note && mode === 'rule' ? `<div class="l2" style="white-space:normal">${esc(it.note)}</div>` : ''}
          ${acts.length ? `<div class="pl-acts">${acts.join('')}</div>` : ''}</div></div>`;
    }
    html += '</div>';
  }
  return html;
}
function plOrderPicker(d) {
  if ((d.wishlist_shows || []).length + (d.wish_movies || []).length < 2 && !d.include_movies) return '';
  return `<div class="pl-order"><span class="muted">Order</span>
    <button class="chip-btn ${d.sort === 'story' ? 'on' : ''}" data-order="story" ${(d.story_order || []).length ? '' : 'disabled'}>Story order</button>
    <button class="chip-btn ${d.sort === 'airdate' ? 'on' : ''}" data-order="airdate">Release order</button></div>`;
}
function askBoxHTML(id, placeholder) {
  return `<form class="ask" id="${id}"><textarea rows="1" placeholder="${esc(placeholder)}" enterkeyhint="send"></textarea>
    <button class="ask-go" type="submit" aria-label="Ask">${icon('send', 22)}</button></form>`;
}
function bindAsk(id, onAsk) {
  const f = $(`#${id}`), ta = $('textarea', f), btn = $('.ask-go', f);
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = ta.value.trim();
    if (!q || btn.disabled) return;
    btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>';
    try { await onAsk(q); } catch (err) { toastErr(err); } finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = icon('send', 22); } }
  });
  return { set: (v) => { ta.value = v; grow(); }, focus: () => ta.focus() };
}

/* ---------- Playlists tab (inside the dashboard) ---------- */
async function playlistsInto(host) {
  if (!plOn()) { host.innerHTML = `<div class="empty">${icon('playlist', 48, 1.5)}Connect Playlistarr to make playlists here.<br>Set <b>PLAYLISTARR_URL</b> (and its password) in Pocketarr's container settings.</div>`; return; }
  host.innerHTML = `<div class="pl-home">
    <div class="row" style="margin:0 -6px"><button class="icon-btn" data-menu>${icon('menu', 28)}</button><span style="flex:1"></span><a class="icon-btn" href="#/settings">${icon('settings', 24)}</a></div>
    <h1 class="pl-h1">What do you want to <span>watch?</span></h1>
    ${askBoxHTML('plask', 'Describe a playlist…')}
    <div class="pl-examples">${PL_EXAMPLES.map((e) => `<button class="chip-btn">${esc(e)}</button>`).join('')}</div>
    <div class="pl-mode muted" id="plmode"></div>
    <div class="sec-h" style="margin-left:4px"><h2>${icon('playlist', 22)} Your playlists</h2>${App.config.services.playlistarr.webUrl ? `<a class="muted" style="font-size:14px;font-weight:600" href="${esc(App.config.services.playlistarr.webUrl)}" target="_blank" rel="noopener">Open Playlistarr</a>` : ''}</div>
    <div id="plist"><div class="spinner"></div></div></div>`;
  const box = bindAsk('plask', async (q) => { PLS.prompt = q; plOpenReview(await pla('ask', { method: 'POST', body: { prompt: q } })); });
  $$('.pl-examples .chip-btn').forEach((b) => b.addEventListener('click', () => { box.set(b.textContent); $('#plask').requestSubmit(); }));
  pla('status').then((st) => { const el = $('#plmode'); if (el) el.innerHTML = st.ok ? (st.claude ? `${icon('sparkles', 14)} Smart mode with Claude` : 'Basic mode · add a Claude key in Playlistarr for smarter requests') : `${icon('alert', 14)} Playlistarr can't reach Plex: ${esc(st.error || '')}`; }).catch(() => {});
  const listHTML = (rules) => rules.length ? `<div class="card" style="padding:4px 16px">${rules.map((r) => {
      const wc = r.wish_counts || {};
      const coming = (wc.queued || 0) + (wc.searching || 0) + (wc.downloading || 0) + (wc.downloaded || 0) + (wc.pack || 0);
      const fresh = (wc.pending || 0) + (wc.wanted || 0);
      const tags = [];
      if (r.last_run?.count != null) tags.push(`<span class="tag">${r.last_run.count} in Plex</span>`);
      if (coming) tags.push(`<span class="tag blue">${icon('download', 12)} ${coming} on the way</span>`);
      if (fresh) tags.push(`<span class="tag accent">${icon('sparkles', 12)} ${fresh} new</span>`);
      if (wc.not_found) tags.push(`<span class="tag red">${wc.not_found} not found</span>`);
      if (r.season?.enabled && !r.in_season) tags.push('<span class="tag">Off season</span>');
      return `<a class="list-row" href="#/playlists/p/${esc(r.id)}"><span class="pl-ico">${icon(r.output === 'collection' ? 'film' : 'playlist', 24)}</span>
        <div class="grow"><div class="l1">${esc(r.playlist_title)}</div><div class="l2">${esc(plContents(r))}</div><div class="pl-tags">${tags.join('')}</div></div>
        <span class="chev">${icon('chevRight', 20)}</span></a>`;
    }).join('')}</div>` : `<div class="empty" style="padding:30px">Your playlists will show up here.</div>`;
  try {
    const seq = App.routeSeq;
    const rules = await swr('pl-rules', () => pla('rules'), (r) => { const el = $('#plist'); if (el) el.innerHTML = listHTML(r); });
    plPrefetch(rules, seq);
  } catch (e) { const el = $('#plist'); if (el) el.innerHTML = errorBox(e); }
}
// Load every playlist's items in the background so opening one is instant
async function plPrefetch(rules, seq) {
  for (const r of (rules || []).slice(0, 12)) {
    if (seq !== App.routeSeq) return;
    try { cacheSet(`pl-items:${r.id}`, await pla(`rules/${r.id}/items`)); } catch { return; }
  }
}
Routes.playlists = async ([page, id] = []) => {
  if (page === 'new') return plReview();
  if (page === 'p' && id) return plPage(id);
  return Routes.dashboard(['playlists']);
};

/* ---------- review a new playlist ---------- */
function plOpenReview(r, back) {
  PLS.resp = r; PLS.draft = r.draft; PLS.back = back || '#/playlists';
  const arrs = { sonarr: r.sonarr, radarr: r.radarr };
  PLS.items = (r.items || []).map((i) => ({ ...i, checked: i.checked !== false && !(i.status === 'missing' && !canGrabPL(i, arrs)) }));
  location.hash = '#/playlists/new';
}
async function plReview() {
  if (!PLS.resp) { location.hash = '#/playlists'; return; }
  const r = PLS.resp, d = PLS.draft;
  setScreen('playlists', `<div class="screen no-nav pl-screen">
    <div class="topbar sticky"><button class="icon-btn" data-back="${esc(PLS.back)}">${icon('back', 26)}</button><div class="title">New playlist</div></div>
    <div class="card">${PLS.prompt ? `<div class="muted" style="font-style:italic;margin-bottom:6px">“${esc(PLS.prompt)}”</div>` : ''}
      <div style="font-size:16px;line-height:1.5">${esc(r.answer || '')} <span class="tag ${r.source === 'claude' ? 'accent' : ''}">${r.source === 'claude' ? icon('sparkles', 12) + ' Claude' : 'Basic'}</span></div>
      ${r.claude_error ? `<p class="muted" style="color:#ff7a7e">Claude didn’t answer (${esc(r.claude_error)}), so the basic parser was used.</p>` : ''}
      ${(r.resolved || []).filter((x) => !x.match).map((x) => `<p style="color:#ff7a7e;margin:8px 0 0">Couldn’t find a ${x.kind === 'movie' ? 'movie' : 'show'} called “${esc(x.query)}”.</p>`).join('')}</div>
    <div id="sugs"></div>
    <div class="card"><div class="field" style="margin:0"><label>Playlist name</label><input id="r_name" value="${esc(d.playlist_title || '')}"></div><div id="r_order"></div></div>
    <div id="r_list"></div>
    <div class="pl-bar"><button class="btn" data-back="${esc(PLS.back)}">Cancel</button><button class="btn solid" id="r_create"></button></div>
  </div>`);
  $('#r_name').addEventListener('input', (e) => { d.playlist_title = e.target.value; d.name = e.target.value; });
  $('#r_create').addEventListener('click', plCreate);
  const sugs = r.suggestions || [];
  if (sugs.length) {
    $('#sugs').innerHTML = `<div class="sec-h"><h2>${icon('sparkles', 20)} Suggested shows</h2></div><div class="card" style="padding:4px 16px">${sugs.map((x, i) => `<div class="list-row">
      ${thumbHTML(x.show.poster, x.show.title)}<div class="grow"><div class="l1">${esc(x.show.title)} ${x.show.year ? `<span class="muted">(${x.show.year})</span>` : ''}</div>
      <div class="l2" style="white-space:normal">${x.matches} matching episode${x.matches === 1 ? '' : 's'}${x.in_library ? ` · ${x.in_library} in your library` : ''}${x.why ? ` · ${esc(x.why)}` : ''}</div></div>
      <button class="btn xs solid" data-sug="${i}">${icon('plus', 14)} Add</button></div>`).join('')}</div>`;
    $$('[data-sug]').forEach((b) => b.addEventListener('click', () => {
      const x = sugs[+b.dataset.sug];
      d.wishlist_shows = [...(d.wishlist_shows || []), { id: x.show.id, title: x.show.title, year: x.show.year, tvdb_id: x.show.tvdb_id, poster: x.show.poster }];
      d.scope = 'shows'; b.disabled = true; b.innerHTML = icon('check', 14); plRefreshDraft();
    }));
  }
  plDrawReview();
}
function plDrawReview() {
  const r = PLS.resp, d = PLS.draft, arrs = { sonarr: r.sonarr, radarr: r.radarr };
  const s = plLocalSummary(PLS.items);
  $('#r_order').innerHTML = plOrderPicker(d);
  $$('#r_order [data-order]').forEach((b) => b.addEventListener('click', () => { d.sort = b.dataset.order; plDrawReview(); }));
  const missEp = PLS.items.filter((i) => i.status === 'missing' && i.type !== 'movie').length;
  $('#r_list').innerHTML = `${plStats(s, 'draft')}
    ${missEp && !arrs.sonarr ? `<div class="err-box" style="margin:10px 14px">${missEp} episodes aren’t in your library. Connect Sonarr in Playlistarr to grab them.</div>` : ''}
    ${(r.errors || []).map((e) => `<div class="err-box" style="margin:10px 14px">${esc(e)}</div>`).join('')}
    ${PLS.items.length ? `<div class="toolbar" style="border:0;padding-bottom:0"><span class="muted">Tap to include or leave out</span><span class="spacer"></span>
      <button class="chip-btn" id="r_all">${icon('check', 16)} All</button><button class="chip-btn" id="r_none">${icon('close', 16)} None</button></div>` : ''}
    ${plItemList(PLS.items, 'draft', arrs, d) || `<div class="empty">Nothing matched yet. Try a different request.</div>`}`;
  $$('#r_list .pl-item').forEach((row) => row.addEventListener('click', () => {
    const it = PLS.items.find((i) => i.key === row.dataset.k && i.kind === row.dataset.kind);
    if (!it || $('.cbox', row).disabled) return;
    it.checked = !it.checked; plDrawReview();
  }));
  $('#r_all')?.addEventListener('click', () => { PLS.items.forEach((i) => { if (i.status !== 'missing' || canGrabPL(i, arrs)) i.checked = true; }); plDrawReview(); });
  $('#r_none')?.addEventListener('click', () => { PLS.items.forEach((i) => { i.checked = false; }); plDrawReview(); });
  const n = s.episodes + s.movies;
  $('#r_create').innerHTML = `${icon('check', 18)} Create playlist${n ? ` · ${n}` : ''}`;
  $('#r_create').disabled = !n;
}
async function plRefreshDraft() {
  $('#r_list').innerHTML = '<div class="spinner"></div>';
  try {
    const off = new Set(PLS.items.filter((i) => !i.checked).map((i) => i.key));
    const r = await pla('draft/preview', { method: 'POST', body: { draft: PLS.draft } });
    Object.assign(PLS.resp, { sonarr: r.sonarr, radarr: r.radarr, errors: r.errors });
    PLS.items = r.items.map((i) => ({ ...i, checked: !off.has(i.key) && !(i.status === 'missing' && !canGrabPL(i, r)) }));
  } catch (e) { toastErr(e); }
  if ($('#r_list')) plDrawReview();
}
async function plCreate(e) {
  const d = PLS.draft;
  if (!(d.playlist_title || '').trim()) { toast('Give the playlist a name', true); $('#r_name').focus(); return; }
  d.name = d.playlist_title;
  e.currentTarget.disabled = true; e.currentTarget.innerHTML = '<span class="spinner sm"></span> Creating…';
  try {
    const r = await pla('drafts/create', { method: 'POST', body: { draft: d, unchecked: PLS.items.filter((i) => !i.checked).map((i) => i.key) } });
    const w = r.event?.wishlist || {};
    toast(`Created${r.event?.targets?.[0]?.count != null ? ` with ${r.event.targets[0].count} in Plex` : ''}${w.requested ? ` · grabbing ${w.requested}` : ''}`);
    PLS.resp = null;
    history.replaceState(history.state, '', `#/playlists/p/${r.rule.id}`);
    route(true);
  } catch (err) { toastErr(err); plDrawReview(); }
}

/* ---------- one playlist ---------- */
async function plPage(id) {
  let rule = ((await cacheGet('pl-rules')) || []).find((r) => r.id === id);
  if (!rule) {
    loading('playlists');
    const rules = await pla('rules');
    cacheSet('pl-rules', rules);
    rule = rules.find((r) => r.id === id);
  }
  if (!rule) { toast('That playlist no longer exists', true); location.hash = '#/playlists'; return; }
  const web = App.config.services.playlistarr.webUrl;
  setScreen('playlists', `<div class="screen no-nav pl-screen">
    <div class="topbar sticky"><button class="icon-btn" data-back="#/playlists">${icon('back', 26)}</button>
      <div class="title" style="min-width:0"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(rule.playlist_title)}</div>
        <div class="muted" style="font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(plContents(rule))}</div></div>
      <button class="icon-btn" id="p_more">${icon('dots', 24)}</button></div>
    <div class="pl-sync" id="p_sync"><span class="spinner sm"></span><span>Checking Plex…</span></div>
    ${rule.season?.enabled && !rule.in_season ? `<div class="card muted">${icon('calendar', 16)} Off season. It comes back on <b>${esc(rule.season.start)}</b>.</div>` : ''}
    <div class="card" style="padding:10px 10px 10px 14px">${askBoxHTML('more', 'Add more, e.g. “also The Office”')}</div>
    <div id="p_items"><div class="spinner"></div></div></div>`);
  bindAsk('more', (q) => plAddMore(rule, q));
  $('#p_more').addEventListener('click', () => menu(rule.playlist_title, [
    { icon: 'refresh', label: 'Check for new episodes now', onClick: () => run(null, async () => {
      toast('Checking for new episodes…');
      const ev = await pla(`rules/${rule.id}/apply`, { method: 'POST' });
      const w = ev.wishlist || {};
      toast([w.requested ? `Grabbing ${w.requested}` : 'Up to date', w.pending ? `${w.pending} new to review` : ''].filter(Boolean).join(' · '));
      plPage(id);
    }) },
    { icon: 'server', label: 'Refresh from Plex', onClick: () => run('Re-reading your Plex libraries…', async () => {
      await pla('library/refresh', { method: 'POST' });
      setTimeout(() => { if ($('#p_items')) plLoadItems(rule).then(() => plSync(rule.id)); }, 3000);
    }) },
    { icon: 'edit', label: 'Rename', onClick: () => sheet(`<h2>Rename</h2><div class="field"><input id="rn" value="${esc(rule.playlist_title)}"></div><button class="btn solid block" id="rn_go">Save</button>`, (el, close) => {
      $('#rn_go', el).addEventListener('click', () => run('Renamed', async () => {
        const t = $('#rn', el).value.trim(); if (!t) return;
        await pla(`rules/${rule.id}`, { method: 'PUT', body: { playlist_title: t, name: t } }); close(); plPage(id);
      }));
    }) },
    ...(web ? [{ icon: 'settings', label: 'Customize in Playlistarr', onClick: () => window.open(`${web}/#/p/${rule.id}/customize`, '_blank') }] : []),
    { icon: 'trash', label: 'Delete', danger: true, onClick: async () => {
      if (!(await confirmSheet(`Delete “${rule.playlist_title}”?`, `Removes it from Playlistarr. The ${rule.output || 'playlist'} in Plex and any downloaded files are kept.`, 'Delete', true))) return;
      run('Deleted', async () => { await pla(`rules/${rule.id}`, { method: 'DELETE' }); location.hash = '#/playlists'; });
    } },
  ]));
  // items first (from this device instantly if seen before), then the Plex check, so they don't compete
  try {
    await swr(`pl-items:${rule.id}`, () => pla(`rules/${rule.id}/items`), (r) => plDrawItems(rule, r.items, { sonarr: r.sonarr, radarr: r.radarr }, r.library_at));
  } catch (e) { if ($('#p_items')) $('#p_items').innerHTML = errorBox(e); }
  plSync(rule.id);
  poll(() => plLoadItems(rule, true), 20000);
}
async function plLoadItems(rule, quiet) {
  let r;
  try { r = await pla(`rules/${rule.id}/items`); } catch (e) { if (!quiet && $('#p_items')) $('#p_items').innerHTML = errorBox(e); return; }
  cacheSet(`pl-items:${rule.id}`, r);
  if (!$('#p_items')) return;
  plDrawItems(rule, r.items, { sonarr: r.sonarr, radarr: r.radarr }, r.library_at);
}
function plDrawItems(rule, items, arrs, libraryAt) {
  const fresh = items.filter((i) => i.status === 'new'), rest = items.filter((i) => i.status !== 'new');
  const s = plLocalSummary(items);
  const el = $('#p_items');
  el.innerHTML = `${plStats({ ...s, to_grab: fresh.length }, 'rule')}
    ${libraryAt ? `<div class="muted" style="font-size:12px;margin:-4px 18px 6px;text-align:right">Library checked ${ago(libraryAt)}</div>` : ''}
    ${fresh.length ? `<div class="card row" style="border:1px solid rgba(var(--accent-rgb),.4);gap:10px"><span style="color:var(--accent)">${icon('sparkles', 20)}</span>
      <span style="flex:1"><b>${fresh.length} new match${fresh.length === 1 ? '' : 'es'}</b> since you set this up.</span>
      <button class="btn xs solid" id="p_graball">${icon('download', 14)} Grab all</button></div>${plItemList(fresh, 'rule', arrs, rule)}` : ''}
    ${plItemList(rest, 'rule', arrs, rule) || `<div class="empty">Nothing yet. Add a show above.</div>`}`;
  el.onclick = async (e) => {
    const act = e.target.closest('[data-act]');
    if (act) {
      e.stopPropagation();
      const a = act.dataset.act;
      if (a === 'cancel' && !(await confirmSheet('Stop downloading this?', 'It will be left out of the playlist.', 'Stop', true))) return;
      act.disabled = true;
      run({ retry: 'Retrying', skip: 'Skipped', another: 'Blocklisted that release and searching for another', cancel: 'Cancelled' }[a], async () => {
        await pla(`rules/${rule.id}/wishlist/act`, { method: 'POST', body: { keys: [act.dataset.k], action: a } });
        await plLoadItems(rule);
      });
      return;
    }
    const row = e.target.closest('.pl-item');
    if (!row) return;
    const cb = $('.cbox', row);
    if (cb.disabled) return;
    const it = items.find((i) => i.key === row.dataset.k && i.kind === row.dataset.kind);
    cb.disabled = true; cb.innerHTML = '<span class="spinner sm"></span>';
    try {
      const r = await pla(`rules/${rule.id}/items/toggle`, { method: 'POST', body: { kind: it.kind, key: it.key, on: !it.checked } });
      cacheSet(`pl-items:${rule.id}`, { items: r.items, ...arrs, library_at: libraryAt });
      plDrawItems(rule, r.items, arrs, libraryAt); plSync(rule.id);
    } catch (err) { toastErr(err); plDrawItems(rule, items, arrs); }
  };
  $('#p_graball')?.addEventListener('click', (e) => run(null, async () => {
    e.currentTarget.disabled = true;
    const r = await pla(`rules/${rule.id}/wishlist/act`, { method: 'POST', body: { keys: fresh.map((i) => i.key), action: 'approve' } });
    toast(r.started ? `Grabbing ${r.started}` : 'Queued'); plLoadItems(rule);
  }));
}
let plSyncTimer = null;
async function plSync(ruleId) {
  clearTimeout(plSyncTimer);
  const el = $('#p_sync');
  if (!el) return;
  let st;
  try { st = await pla(`rules/${ruleId}/sync`); } catch (e) {
    if (!$('#p_sync')) return;
    el.className = 'pl-sync err';
    el.innerHTML = `${icon('alert', 18)}<span>Couldn’t check Plex: ${esc(e.message)}</span><button class="btn xs" id="sync_retry">Try again</button>`;
    $('#sync_retry').addEventListener('click', () => { el.className = 'pl-sync'; el.innerHTML = '<span class="spinner sm"></span><span>Checking Plex…</span>'; plSync(ruleId); });
    return;
  }
  if (!$('#p_sync')) return;
  if (st.state === 'syncing') { el.className = 'pl-sync'; el.innerHTML = '<span class="spinner sm"></span><span>Syncing to Plex…</span>'; plSyncTimer = setTimeout(() => plSync(ruleId), 1500); return; }
  if (st.state === 'error') {
    el.className = 'pl-sync err';
    el.innerHTML = `${icon('alert', 18)}<span>Couldn’t sync: ${esc(st.error || 'unknown error')}</span><button class="btn xs" id="sync_now">Try again</button>`;
  } else if (st.pending) {
    el.className = 'pl-sync warn';
    el.innerHTML = `${icon('clock', 18)}<span>${st.exists === false ? 'Not in Plex yet' : `${st.pending} change${st.pending === 1 ? '' : 's'} not in Plex yet`}</span><button class="btn xs solid" id="sync_now">Sync now</button>`;
  } else {
    el.className = 'pl-sync ok';
    el.innerHTML = `${icon('check', 18)}<span>Plex is up to date${st.at ? ` · ${ago(st.at)}` : ''}</span>`;
  }
  $('#sync_now')?.addEventListener('click', () => run(null, async () => { await pla(`rules/${ruleId}/sync`, { method: 'POST' }); setTimeout(() => plSync(ruleId), 800); }));
}
// "Add more" → review only the new items in a sheet → merge
async function plAddMore(rule, prompt) {
  const r = await pla('ask', { method: 'POST', body: { prompt, rule_id: rule.id } });
  plMergeSheet(rule, r, () => plPage(rule.id));
}
function plMergeSheet(rule, r, after) {
  const items = (r.items || []).map((i) => ({ ...i, checked: !(i.status === 'missing' && !canGrabPL(i, r)) }));
  sheet(`<h2>Add to ${esc(rule.playlist_title)}</h2><div class="sub">${esc(r.answer || '')}</div><div id="am_body"></div>
    <div class="btn-row" style="margin-top:14px"><button class="btn" id="am_no">Cancel</button><button class="btn solid" id="am_go"></button></div>`, (el, close) => {
    const draw = () => {
      const s = plLocalSummary(items);
      $('#am_body', el).innerHTML = items.length ? plStats(s, 'draft') + plItemList(items, 'draft', r) : '<div class="empty" style="padding:30px">No new matches found.</div>';
      $$('.pl-item', el).forEach((row) => row.addEventListener('click', () => {
        const it = items.find((i) => i.key === row.dataset.k); if (!it || $('.cbox', row).disabled) return; it.checked = !it.checked; draw();
      }));
      const n = s.episodes + s.movies;
      $('#am_go', el).disabled = !n; $('#am_go', el).innerHTML = `${icon('plus', 18)} Add ${n}`;
    };
    draw();
    $('#am_no', el).addEventListener('click', close);
    $('#am_go', el).addEventListener('click', (e) => run(null, async () => {
      e.currentTarget.disabled = true;
      const res = await pla(`rules/${rule.id}/merge`, { method: 'POST', body: { draft: r.draft, unchecked: items.filter((i) => !i.checked).map((i) => i.key) } });
      close();
      const w = res.event?.wishlist || {};
      toast(`Added${w.requested ? ` · grabbing ${w.requested}` : ''}`);
      after && after();
    }));
  });
}

/* ---------- "Add to playlist…" from a show or movie page ---------- */
async function addToPlaylist(title, kind, year) {
  if (!plOn()) return;
  let rules = [];
  try { rules = await pla('rules'); } catch (e) { return toastErr(e); }
  const prompt = kind === 'movie' ? `The movie "${title}"${year ? ` (${year})` : ''}` : `Every episode of "${title}"`;
  menu('Add to playlist', [
    { icon: 'plus', label: 'New playlist…', onClick: () => run(null, async () => {
      toast('Asking Playlistarr…');
      PLS.prompt = prompt;
      plOpenReview(await pla('ask', { method: 'POST', body: { prompt } }), location.hash);
    }) },
    ...rules.map((r) => ({ icon: 'playlist', label: r.playlist_title, onClick: () => run(null, async () => {
      toast('Asking Playlistarr…');
      const res = await pla('ask', { method: 'POST', body: { prompt: `also ${prompt}`, rule_id: r.id } });
      plMergeSheet(r, res, null);
    }) })),
  ], `${title} — ${kind === 'movie' ? 'movie' : 'all episodes; you can untick any before saving'}`);
}

/* ---------- label Playlistarr's downloads in the Sonarr/Radarr queues ---------- */
let plWishCache = { at: 0, map: null };
async function playlistarrQueueIndex() {
  if (!plOn()) return null;
  if (plWishCache.map && Date.now() - plWishCache.at < 30000) return plWishCache.map;
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  try {
    const w = await pla('wishlist');
    const map = new Map();
    for (const r of w.rules || []) {
      for (const i of r.items || []) {
        const key = i.type === 'movie' ? `m|${norm(i.title)}` : `e|${norm(i.show)}|${i.season}|${i.episode}`;
        map.set(key, { playlist: r.playlist, retries: i.retries || 0 });
      }
    }
    plWishCache = { at: Date.now(), map };
    return map;
  } catch { return null; }
}
// Non-blocking: returns what we have now and refreshes in the background (next redraw picks it up)
function playlistarrQueueIndexNow() {
  if (!plOn()) return null;
  if (!plWishCache.map || Date.now() - plWishCache.at > 30000) playlistarrQueueIndex();
  return plWishCache.map;
}
function playlistarrLabel(map, rec) {
  if (!map) return '';
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const key = rec.series && rec.episode ? `e|${norm(rec.series.title)}|${rec.episode.seasonNumber}|${rec.episode.episodeNumber}` : rec.movie ? `m|${norm(rec.movie.title)}` : '';
  const hit = key && map.get(key);
  return hit ? `<span class="tag accent">${icon('playlist', 12)} for ${esc(hit.playlist)}</span>${hit.retries ? `<span class="tag">${icon('refresh', 12)} Retried ${hit.retries}×</span>` : ''}` : '';
}
