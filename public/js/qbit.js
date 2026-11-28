'use strict';
/* qBittorrent screen */

const QSTATE = {
  downloading: ['Downloading', 'accent'], forcedDL: ['Downloading', 'accent'], metaDL: ['Fetching metadata', 'accent'], forcedMetaDL: ['Fetching metadata', 'accent'],
  stalledDL: ['Stalled', 'orange'], queuedDL: ['Queued', ''], checkingDL: ['Checking', ''], allocating: ['Allocating', ''],
  pausedDL: ['Paused', 'grey'], stoppedDL: ['Paused', 'grey'],
  uploading: ['Seeding', 'green'], forcedUP: ['Seeding', 'green'], stalledUP: ['Seeding', 'green'], queuedUP: ['Queued', ''], checkingUP: ['Checking', ''],
  pausedUP: ['Completed', 'grey'], stoppedUP: ['Completed', 'grey'],
  error: ['Error', 'red'], missingFiles: ['Missing files', 'red'], moving: ['Moving', ''], checkingResumeData: ['Checking', ''], unknown: ['Unknown', ''],
};
const isPaused = (t) => /^(paused|stopped)/.test(t.state);
const isDownloading = (t) => /DL$/.test(t.state) && !isPaused(t) || t.state === 'downloading';
const isSeeding = (t) => ['uploading', 'forcedUP', 'stalledUP', 'queuedUP'].includes(t.state);

async function qpost(paths, form) {
  for (const p of [].concat(paths)) {
    try { return await api(`/api/qbit/${p}`, { method: 'POST', form }); } catch (e) {
      if (!/404|Not Found/i.test(e.message) || p === [].concat(paths).slice(-1)[0]) throw e;
    }
  }
}

Routes.qbit = async () => {
  const svc = 'qbit';
  if (!App.config?.services?.qbit?.enabled) return setScreen(svc, `<div class="screen no-nav">${errorBox('qBittorrent isn\'t configured. Set QBIT_URL (and QBIT_USERNAME / QBIT_PASSWORD).')}</div>`);
  const p = App.prefs.qbit;
  const tabs = [['all', 'All'], ['downloading', 'Active'], ['seeding', 'Seeding'], ['paused', 'Paused']];
  setScreen(svc, `<div class="screen no-nav">
    <div class="topbar sticky"><button class="icon-btn" data-menu>${icon('menu', 28)}</button><span id="qstats" class="stats"></span></div>
    <div class="segs">${tabs.map(([id, l]) => `<button class="seg ${p.tab === id ? 'on' : ''}" data-seg="${id}">${l}</button>`).join('')}
      <button class="seg-plus" id="addT">${icon('plus', 26, 2.4)}</button></div>
    <div class="toolbar"><button class="chip-btn" id="sortBtn"></button><span class="spacer"></span>
      <button class="round-btn" id="pauseAll" title="Pause / resume all">${icon('pause', 18)}</button></div>
    <div id="tl" style="margin-top:14px"><div class="spinner"></div></div></div>`);

  const sorts = [['added', 'Date Added'], ['name', 'Name'], ['progress', 'Progress'], ['dlspeed', 'Down Speed'], ['upspeed', 'Up Speed'], ['size', 'Size'], ['ratio', 'Ratio']];
  const sortLabel = () => { $('#sortBtn').innerHTML = `${esc(sorts.find((s) => s[0] === p.sort)?.[1] || 'Date Added')} ${icon('arrowDown', 20)}`; };
  sortLabel();
  let torrents = [], cats = {};

  const draw = () => {
    let list = torrents.slice();
    if (p.tab === 'downloading') list = list.filter((t) => isDownloading(t) || t.dlspeed > 0);
    if (p.tab === 'seeding') list = list.filter(isSeeding);
    if (p.tab === 'paused') list = list.filter(isPaused);
    const key = p.sort;
    list.sort((a, b) => key === 'name' ? a.name.localeCompare(b.name) : key === 'added' ? b.added_on - a.added_on : (b[key] || 0) - (a[key] || 0));
    const el = $('#tl');
    if (!el) return;
    if (!list.length) { el.innerHTML = `<div class="empty">${icon('magnet', 48, 1.5)}No torrents.</div>`; return; }
    el.innerHTML = list.map((t) => {
      const [label, cls] = QSTATE[t.state] || [t.state, ''];
      const pct = t.progress * 100;
      const barCls = cls === 'green' ? 'green' : cls === 'red' ? 'red' : cls === 'grey' ? 'grey' : '';
      return `<button class="torrent" data-h="${t.hash}">
        <div class="tn">${esc(t.name)}</div>
        <div class="bar ${barCls}"><i style="width:${pct}%"></i></div>
        <div class="tm"><span>${pct >= 100 ? fmtBytes(t.size) : `${pct.toFixed(1)}% · ${fmtBytes(t.downloaded || t.size * t.progress)} of ${fmtBytes(t.size)}`}</span>
          <span class="tag ${cls}">${esc(label)}</span></div>
        <div class="tm"><span>↓ ${fmtSpeed(t.dlspeed)} &nbsp; ↑ ${fmtSpeed(t.upspeed)}</span>
          <span>${isDownloading(t) && t.eta < 8640000 ? `ETA ${fmtEta(t.eta)}` : `Ratio ${(t.ratio || 0).toFixed(2)}`}${t.category ? ` · ${esc(t.category)}` : ''}</span></div>
      </button>`;
    }).join('');
  };

  const refresh = async () => {
    try {
      const data = await api('/api/qbit/sync/maindata?rid=0');
      torrents = Object.entries(data.torrents || {}).map(([hash, t]) => ({ hash, ...t }));
      cats = data.categories || {};
      const s = data.server_state || {};
      const st = $('#qstats');
      if (st) {
        const [fn, fu] = fmtBytes(s.free_space_on_disk || 0).split(' ');
        st.innerHTML = `<div class="stat"><b>${fmtBytes(s.dl_info_speed || 0).replace(' ', '<small>')}</small></b><span>↓ /s</span></div>
          <div class="stat"><b>${fmtBytes(s.up_info_speed || 0).replace(' ', '<small>')}</small></b><span>↑ /s</span></div>
          <div class="stat"><b>${torrents.length}</b><span>Torrents</span></div>
          <div class="stat"><b>${fn}<small>${fu}</small></b><span>Free</span></div>`;
      }
      draw();
    } catch (e) { const el = $('#tl'); if (el) el.innerHTML = errorBox(e); }
  };

  $$('[data-seg]').forEach((b) => b.addEventListener('click', () => {
    p.tab = b.dataset.seg; savePrefs(); $$('[data-seg]').forEach((x) => x.classList.toggle('on', x === b)); draw();
  }));
  $('#sortBtn').addEventListener('click', () => menu('Sort by', sorts.map(([id, l]) => ({
    label: l, checked: p.sort === id, onClick: () => { p.sort = id; savePrefs(); sortLabel(); draw(); },
  }))));
  $('#pauseAll').addEventListener('click', () => menu('All torrents', [
    { icon: 'pause', label: 'Pause all', onClick: () => run('Paused all', async () => { await qpost(['torrents/stop', 'torrents/pause'], { hashes: 'all' }); refresh(); }) },
    { icon: 'play', label: 'Resume all', onClick: () => run('Resumed all', async () => { await qpost(['torrents/start', 'torrents/resume'], { hashes: 'all' }); refresh(); }) },
  ]));
  $('#tl').addEventListener('click', (e) => {
    const b = e.target.closest('[data-h]');
    if (!b) return;
    const t = torrents.find((x) => x.hash === b.dataset.h);
    if (!t) return;
    const hashes = t.hash;
    menu(t.name, [
      isPaused(t)
        ? { icon: 'play', label: 'Resume', onClick: () => run('Resumed', async () => { await qpost(['torrents/start', 'torrents/resume'], { hashes }); refresh(); }) }
        : { icon: 'pause', label: 'Pause', onClick: () => run('Paused', async () => { await qpost(['torrents/stop', 'torrents/pause'], { hashes }); refresh(); }) },
      { icon: 'bolt', label: 'Force start', onClick: () => run('Force started', async () => { await qpost('torrents/setForceStart', { hashes, value: 'true' }); refresh(); }) },
      { icon: 'refresh', label: 'Force recheck', onClick: () => run('Recheck started', () => qpost('torrents/recheck', { hashes })) },
      { icon: 'sync', label: 'Reannounce', onClick: () => run('Reannounced', () => qpost('torrents/reannounce', { hashes })) },
      { icon: 'folder', label: 'Set category', onClick: () => menu('Category', [['', 'None'], ...Object.keys(cats).map((c) => [c, c])].map(([c, l]) => ({
        label: l, checked: (t.category || '') === c, onClick: () => run('Category set', async () => { await qpost('torrents/setCategory', { hashes, category: c }); refresh(); }),
      }))) },
      { icon: 'trash', label: 'Remove torrent', onClick: () => run('Removed', async () => { await qpost('torrents/delete', { hashes, deleteFiles: 'false' }); refresh(); }) },
      { icon: 'trash', label: 'Remove torrent + files', danger: true, onClick: async () => {
        if (!(await confirmSheet('Delete files too?', t.name, 'Delete', true))) return;
        run('Removed with files', async () => { await qpost('torrents/delete', { hashes, deleteFiles: 'true' }); refresh(); });
      } },
    ], `${fmtBytes(t.size)} · ${t.num_seeds ?? 0} seeds · ${t.num_leechs ?? 0} peers · added ${ago(t.added_on)}`);
  });
  $('#addT').addEventListener('click', () => sheet(`<h2>Add torrent</h2>
    <div class="field"><label>Magnet links or URLs (one per line)</label><textarea id="urls" placeholder="magnet:?xt=…"></textarea></div>
    <div class="field"><label>Category</label><select id="cat"><option value="">None</option>${Object.keys(cats).map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
    ${toggleRow('Start paused', 'paused', false)}
    <button class="btn solid block" id="go">${icon('plus', 20)} Add</button>`, (el, close) => {
    el.addEventListener('click', (e) => { const s = e.target.closest('.switch'); if (s) s.classList.toggle('on'); });
    $('#go', el).addEventListener('click', () => {
      const urls = $('#urls', el).value.trim();
      if (!urls) return;
      const paused = $('.switch', el).classList.contains('on') ? 'true' : 'false';
      close();
      run('Torrent added', async () => { await qpost('torrents/add', { urls, category: $('#cat', el).value, paused, stopped: paused }); refresh(); });
    });
  }));

  await refresh();
  poll(refresh, 3000);
};
