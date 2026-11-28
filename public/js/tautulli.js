'use strict';
/* Tautulli screens */

const T_TABS = [
  { id: 'activity', label: 'Activity', icon: 'play' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'recent', label: 'Recent', icon: 'plus' },
  { id: 'stats', label: 'Stats', icon: 'chart' },
];

function streamTitle(s) {
  if (s.media_type === 'episode') return { t: s.grandparent_title, sub: `${epCode(s.parent_media_index, s.media_index)} · ${s.title}` };
  if (s.media_type === 'track') return { t: s.title, sub: `${s.grandparent_title} — ${s.parent_title}` };
  return { t: s.title || s.full_title, sub: s.year || '' };
}
function streamCard(s) {
  const { t, sub } = streamTitle(s);
  const thumb = s.media_type === 'episode' ? s.grandparent_thumb : s.thumb;
  const decision = (s.transcode_decision || 'direct play').replace(/\b\w/g, (c) => c.toUpperCase());
  const stateIcon = s.state === 'paused' ? 'pause' : s.state === 'buffering' ? 'clock' : 'play';
  return `<div class="stream" data-sk="${esc(s.session_key)}">
    <div class="art" style="${s.art && !DEMO ? `background-image:url('${esc(tautulliImg(s.art, 600, 340))}')` : phStyle(t)}"></div>
    <div class="in">${posterHTML(tautulliImg(thumb), t)}
      <div class="grow"><div class="st">${esc(t)}</div><div class="ss">${esc(sub)}</div>
        <div class="ss" style="color:#d6d7de;margin-top:6px;display:flex;gap:6px;align-items:center">${icon('user', 14)} ${esc(s.friendly_name || s.user)} · ${esc(s.player || s.product || '')}</div>
        <div class="tags"><span class="tag accent">${icon(stateIcon, 12)} ${esc(s.state || '')}</span>
          <span class="tag ${s.transcode_decision === 'transcode' ? 'orange' : 'green'}">${esc(decision)}</span>
          ${s.stream_video_full_resolution || s.video_full_resolution ? `<span class="tag">${esc(s.stream_video_full_resolution || s.video_full_resolution)}</span>` : ''}
          ${s.location ? `<span class="tag">${esc(s.location.toUpperCase())}</span>` : ''}</div>
        <div class="bar"><i style="width:${+s.progress_percent || 0}%"></i></div>
      </div></div></div>`;
}

Routes.tautulli = async ([tab = 'activity']) => {
  const svc = 'tautulli';
  if (!App.config?.services?.tautulli?.enabled) return setScreen(svc, `<div class="screen no-nav">${errorBox('Tautulli isn\'t configured. Set TAUTULLI_URL and TAUTULLI_API_KEY.')}</div>`);
  setScreen(svc, `<div class="screen">
    <div class="topbar sticky"><button class="icon-btn" data-menu>${icon('menu', 28)}</button><span id="tstats" class="stats"><div class="title" style="padding-left:4px">${esc(T_TABS.find((t) => t.id === tab)?.label || '')}</div></span></div>
    <div id="tc" style="margin-top:14px"><div class="spinner"></div></div></div>${bottomNav(svc, T_TABS, tab, false)}`);
  $('.bnav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    const target = `#/tautulli/${b.dataset.tab}`;
    if (location.hash === target) route(); else location.hash = target;
  });
  const box = () => $('#tc');
  try {
    if (tab === 'activity') {
      let sessions = [];
      const draw = async () => {
        const a = await tautulli('get_activity');
        sessions = a.sessions || [];
        const st = $('#tstats');
        if (st) {
          const direct = sessions.filter((s) => s.transcode_decision !== 'transcode').length;
          st.innerHTML = `<div class="stat"><b>${a.stream_count || sessions.length}</b><span>Streams</span></div>
            <div class="stat"><b>${direct}</b><span>Direct</span></div>
            <div class="stat"><b>${sessions.length - direct}</b><span>Transcode</span></div>
            <div class="stat"><b>${((a.total_bandwidth || 0) / 1000).toFixed(1)}<small>Mbps</small></b><span>Bandwidth</span></div>`;
        }
        if (!box()) return;
        box().innerHTML = sessions.length ? sessions.map(streamCard).join('') : `<div class="empty">${icon('play', 48, 1.5)}Nothing is playing right now.</div>`;
      };
      box().addEventListener('click', (e) => {
        const c = e.target.closest('[data-sk]');
        if (!c) return;
        const s = sessions.find((x) => String(x.session_key) === c.dataset.sk);
        if (!s) return;
        menu(streamTitle(s).t, [
          { icon: 'info', label: `${s.platform || ''} · ${s.ip_address || ''}`, onClick: () => {} },
          { icon: 'stop', label: 'Terminate stream', danger: true, onClick: async () => {
            if (!(await confirmSheet('Terminate stream?', `Stops ${s.friendly_name}'s playback. Requires Plex Pass.`, 'Terminate', true))) return;
            run('Stream terminated', () => tautulli('terminate_session', { session_key: s.session_key, session_id: s.session_id || '', message: 'Stream ended by server admin' }));
          } },
        ], `${s.video_decision || ''} video · ${s.audio_decision || ''} audio · ${s.quality_profile || ''}`);
      });
      await draw();
      poll(() => draw().catch(() => {}), 8000);
    }

    if (tab === 'history') {
      const h = await tautulli('get_history', { length: 60 });
      const rows = h.data || [];
      box().innerHTML = rows.length ? `<div class="card" style="padding:4px 16px">${rows.map((r) => `<div class="list-row">
        ${thumbHTML(tautulliImg(r.media_type === 'episode' ? r.grandparent_thumb : r.thumb, 120, 180), r.full_title)}
        <div class="grow"><div class="l1">${esc(r.media_type === 'episode' ? r.grandparent_title : r.full_title)}</div>
          <div class="l2">${r.media_type === 'episode' ? `${epCode(r.parent_media_index, r.media_index)} · ${esc(r.title)}` : esc(r.year || '')}</div>
          <div class="l2" style="display:flex;gap:6px;margin-top:6px"><span class="tag accent">${icon('user', 12)} ${esc(r.friendly_name)}</span><span class="tag">${esc(r.platform || r.player || '')}</span><span class="tag ${r.watched_status >= 1 ? 'green' : ''}">${r.percent_complete ?? 0}%</span></div></div>
        <span class="muted" style="font-size:12px;flex:none">${ago(r.date)}</span></div>`).join('')}</div>` : '<div class="empty">No history.</div>';
    }

    if (tab === 'recent') {
      const r = await tautulli('get_recently_added', { count: 36 });
      const items = r.recently_added || [];
      box().innerHTML = `<div class="grid" style="--cols:${App.prefs.cols}">${items.map((i) => {
        const title = i.media_type === 'episode' ? i.grandparent_title : i.media_type === 'season' ? i.parent_title : i.title;
        const sub = i.media_type === 'episode' ? epCode(i.parent_media_index, i.media_index) : i.media_type === 'season' ? i.title : i.year;
        const thumb = i.media_type === 'episode' ? i.grandparent_thumb || i.parent_thumb : i.thumb || i.parent_thumb;
        return `<div class="tile">${posterHTML(tautulliImg(thumb), title)}<div class="t">${esc(title)}</div><div class="s">${esc(sub || '')} · ${ago(i.added_at)}</div></div>`;
      }).join('')}</div>`;
    }

    if (tab === 'stats') {
      const stats = await tautulli('get_home_stats', { time_range: 30, stats_count: 5 });
      const want = { top_tv: 'Most Watched Shows', top_movies: 'Most Watched Movies', top_users: 'Top Users', top_platforms: 'Top Platforms', most_concurrent: 'Most Concurrent' };
      box().innerHTML = `<p class="muted" style="margin:0 18px">Last 30 days</p>` + (stats || []).filter((s) => want[s.stat_id] && s.rows?.length).map((s) => `<div class="card"><h3>${want[s.stat_id]}</h3>
        ${s.rows.map((r, i) => `<div class="list-row"><span style="width:22px;color:var(--accent);font-weight:800">${i + 1}</span>
          <div class="grow"><div class="l1">${esc(r.title || r.friendly_name || r.platform || '')}</div></div>
          <span class="muted">${r.total_plays != null ? `${r.total_plays} plays` : r.count != null ? `${r.count} streams` : ''}</span></div>`).join('')}</div>`).join('');
    }
  } catch (e) { if (box()) box().innerHTML = errorBox(e); }
};
