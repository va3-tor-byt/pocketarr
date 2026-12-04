'use strict';
/* Universal Calendar — Sonarr episodes + Radarr releases on one month grid */

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Radarr release dates are date-only values stored as UTC midnight; keep the calendar day as-is
const utcDayKey = (iso) => String(iso).slice(0, 10);

async function loadCalendar(start, end) {
  const s = App.config.services;
  const range = `start=${start.toISOString()}&end=${end.toISOString()}`;
  const [eps, movies] = await Promise.all([
    s.sonarr?.enabled ? arr('sonarr').get(`calendar?${range}&includeSeries=true&unmonitored=false`).catch(() => []) : [],
    s.radarr?.enabled ? arr('radarr').get(`calendar?${range}&unmonitored=false`).catch(() => []) : [],
  ]);
  const events = [];
  for (const e of eps) {
    if (!e.airDateUtc) continue;
    const d = new Date(e.airDateUtc);
    events.push({
      kind: 'tv', key: dayKey(d), when: d, sortTime: d.getTime(),
      title: e.series?.title || 'Episode', sub: `${e.seasonNumber}x${pad(e.episodeNumber)}  •  ${e.title || 'TBA'}`,
      premiere: e.episodeNumber === 1 && e.seasonNumber > 0, hasFile: e.hasFile,
      img: arrImage('sonarr', e.series), href: `#/sonarr/series/${e.seriesId}`, timeText: fmtTime(d),
    });
  }
  const labels = { inCinemas: 'In Cinemas', digitalRelease: 'Digital Release', physicalRelease: 'Physical Release' };
  for (const m of movies) {
    for (const f of Object.keys(labels)) {
      if (!m[f]) continue;
      const key = utcDayKey(m[f]);
      const [y, mo, da] = key.split('-').map(Number);
      const local = new Date(y, mo - 1, da);
      if (local < start || local > end) continue;
      events.push({
        kind: 'movie', key, when: local, sortTime: local.getTime() - 1, title: m.title, sub: labels[f], hasFile: m.hasFile,
        img: arrImage('radarr', m), href: `#/radarr/movie/${m.id}`, timeText: '',
      });
    }
  }
  return events;
}

Routes.calendar = () => Routes.dashboard(['calendar']);

async function calendarInto(host) {
  host.innerHTML = '<div id="cal"></div>';
  const st = App.cache.calendar || (App.cache.calendar = {});
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (!st.month) st.month = new Date(today.getFullYear(), today.getMonth(), 1);
  if (!st.selected) st.selected = dayKey(today);
  let events = [];

  const draw = () => {
    if (!$('#cal')) return;
    const m = st.month;
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const gridStart = new Date(first); gridStart.setDate(1 - first.getDay());
    const last = new Date(m.getFullYear(), m.getMonth() + 1, 0);
    const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
    const byDay = {};
    for (const e of events) (byDay[e.key] = byDay[e.key] || []).push(e);
    const cells = [];
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(gridStart); d.setDate(gridStart.getDate() + i);
      const k = dayKey(d);
      const ev = byDay[k] || [];
      const hasMovie = ev.some((e) => e.kind === 'movie'), hasTv = ev.some((e) => e.kind === 'tv');
      const premiere = ev.some((e) => e.premiere);
      cells.push(`<button class="cal-day ${d.getMonth() !== m.getMonth() ? 'out' : ''} ${k === dayKey(today) ? 'today' : ''} ${k === st.selected ? 'sel' : ''}" data-k="${k}">
        <span class="cal-num">${d.getDate()}</span>
        <span class="cal-dots">${hasMovie ? '<i class="y"></i>' : ''}${premiere ? '<span class="cal-pill" title="Season premiere">NEW</span>' : hasTv ? '<i class="b"></i>' : ''}</span></button>`);
    }
    const sel = (byDay[st.selected] || []).sort((a, b) => a.sortTime - b.sortTime);
    const [sy, sm, sd] = st.selected.split('-').map(Number);
    const selDate = new Date(sy, sm - 1, sd);
    const dateText = selDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    $('#cal').innerHTML = `
      <div class="cal-card">
        <div class="cal-head">
          <button class="icon-btn" data-menu style="margin-left:-8px">${icon('menu', 26)}</button>
          <div class="grow"><div class="cal-kicker">${icon('calendar', 16)} Universal Calendar</div>
            <div class="cal-month">${m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div></div>
          <button class="cal-today" id="todayBtn">Today</button>
        </div>
        <div class="cal-nav"><button class="icon-btn" id="prevM">${icon('back', 22)}</button>
          <span class="cal-legend"><i class="y"></i>Movies <i class="b"></i>TV <span class="cal-pill">NEW</span>Premiere</span>
          <button class="icon-btn" id="nextM" style="transform:scaleX(-1)">${icon('back', 22)}</button></div>
        <div class="cal-wd">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="cal-grid" id="grid">${cells.join('')}</div>
      </div>
      <div class="cal-divider"></div>
      <div id="agenda">${sel.length ? sel.map((e) => `<a class="cal-ev ${e.kind}" href="${e.href}">
          <span class="cal-bar"></span>${thumbHTML(e.img, e.title)}
          <div class="grow"><div class="cal-t">${esc(e.title)}</div><div class="cal-s">${esc(e.sub)}</div>
          <div class="cal-s">${esc(dateText)}${e.timeText ? ` at ${esc(e.timeText)}` : ''}${e.hasFile ? ` · <span style="color:#6fd174">Downloaded</span>` : ''}</div></div></a>`).join('')
        : `<div class="empty" style="padding:40px 30px">Nothing scheduled for ${esc(dateText)}.</div>`}</div>`;

    $('#grid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      st.selected = b.dataset.k;
      const [y, mo] = st.selected.split('-').map(Number);
      if (mo - 1 !== st.month.getMonth()) { st.month = new Date(y, mo - 1, 1); load(); } else draw();
    });
    $('#todayBtn').addEventListener('click', () => { st.selected = dayKey(today); st.month = new Date(today.getFullYear(), today.getMonth(), 1); load(); });
    $('#prevM').addEventListener('click', () => shift(-1));
    $('#nextM').addEventListener('click', () => shift(1));
    // swipe between months
    const g = $('#grid'); let x0 = null;
    g.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    g.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) shift(dx < 0 ? 1 : -1); });
  };
  const shift = (n) => { st.month = new Date(st.month.getFullYear(), st.month.getMonth() + n, 1); st.selected = dayKey(st.month); load(); };
  let loadTok = 0;
  const load = async () => {
    const m = st.month;
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const start = new Date(first); start.setDate(1 - first.getDay());
    const end = new Date(start); end.setDate(start.getDate() + 42); end.setMilliseconds(-1);
    const key = `cal:${start.toDateString()}`;
    const tok = ++loadTok;
    events = [];
    if (!(await cacheGet(key))) draw();
    try {
      await swr(key, () => loadCalendar(start, end), (ev) => { if (tok !== loadTok) return; events = ev.map((e) => ({ ...e, when: new Date(e.when) })); draw(); });
    } catch (e) { toastErr(e); }
  };
  await load();
}
