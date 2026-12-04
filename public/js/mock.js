'use strict';
/* Demo-mode fake backend so the UI can be explored without a server. All titles are invented. */

const Mock = (() => {
  const GB = 1024 ** 3;
  const now = Date.now();
  const day = 86400000;
  const isoAgo = (d) => new Date(now - d * day).toISOString();
  const isoIn = (d, h = 21) => { const x = new Date(now + d * day); x.setHours(h, 0, 0, 0); return x.toISOString(); };
  let rng = 7;
  const rand = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);

  const showDefs = [
    ['Harbor Lights', 2024, 'continuing', 'Seaboard', ['Drama', 'Mystery'], 8.4, 3, 8, 1, 'Fog rolls into a fishing town where every family keeps a secret about the night the lighthouse went dark.'],
    ['The Quiet Orbit', 2025, 'continuing', 'Nova+', ['Science Fiction', 'Drama'], 7.9, 2, 10, 2, 'Six engineers aboard a failing relay station must decide who goes home first.'],
    ['Copper & Crown', 2022, 'ended', 'Westline', ['Crime', 'Drama'], 8.6, 4, 10, 0, 'A retired safecracker is pulled back in for one last job — for the family that betrayed him.'],
    ['Kitchen Republic', 2019, 'continuing', 'Channel 9', ['Reality'], 8.1, 6, 12, 3, 'Twelve home cooks. One tent. Weekly elimination.'],
    ['Paper Lanterns', 2025, 'ended', 'Hikari TV', ['Animation', 'Comedy'], 7.7, 1, 12, -1, 'After the cities empty, a hotel run by robots keeps its doors open for guests who may never come.'],
    ['Northbound', 2023, 'continuing', 'Atlas', ['Thriller'], 7.4, 2, 8, 5, 'A long-haul trucker stumbles onto a smuggling route that runs straight through her hometown.'],
    ['Saltwater Saints', 2021, 'ended', 'Seaboard', ['Drama'], 8.0, 3, 9, 0, 'Three generations of a lifeboat crew.'],
    ['Signal Fire', 2026, 'upcoming', 'Nova+', ['Science Fiction'], 0, 1, 8, 12, 'An amateur radio operator picks up a broadcast from 1974.'],
    ['Brick by Brick', 2020, 'continuing', 'Channel 9', ['Reality', 'Family'], 7.2, 5, 10, 0, 'Families rebuild houses — and themselves.'],
    ['The Long Table', 2024, 'continuing', 'Westline', ['Comedy', 'Drama'], 7.8, 2, 8, 6, 'A chaotic family restaurant on the edge of bankruptcy.'],
    ['Glass Mountain', 2018, 'ended', 'Atlas', ['Fantasy', 'Adventure'], 6.8, 3, 8, 0, 'A cartographer maps a mountain that rearranges itself every night.'],
    ['Deep Field', 2025, 'continuing', 'Orbit One', ['Documentary'], 8.9, 1, 6, 4, 'The story of the universe told through its oldest light.'],
  ];
  let id = 1;
  const series = showDefs.map(([title, year, status, network, genres, rating, seasons, epsPer, missing, overview], i) => {
    const sid = id++;
    const seasonsArr = Array.from({ length: seasons }, (_, k) => {
      const n = k + 1;
      const isLast = n === seasons;
      const tot = epsPer;
      let have = status === 'upcoming' ? 0 : isLast ? Math.max(0, tot - Math.max(0, missing)) : tot;
      if (missing === -1 && isLast) have = 0;
      return { seasonNumber: n, monitored: true, statistics: { episodeFileCount: have, episodeCount: status === 'upcoming' ? 0 : tot, totalEpisodeCount: tot, sizeOnDisk: have * 1.1 * GB } };
    });
    const have = seasonsArr.reduce((a, s) => a + s.statistics.episodeFileCount, 0);
    const tot = seasonsArr.reduce((a, s) => a + s.statistics.episodeCount, 0);
    return {
      id: sid, tvdbId: 70000 + sid, tmdbId: 80000 + sid, title, sortTitle: title.toLowerCase().replace(/^the /, ''), year, status, network, genres, overview,
      ratings: { value: rating, votes: Math.round(rand() * 20000) },
      monitored: i !== 10, added: isoAgo(i < 7 ? i * 3 + 1 : 30 + i * 9), runtime: [45, 50, 58, 60, 23, 42, 55, 48, 44, 30, 52, 50][i],
      airTime: '21:00', originalLanguage: { name: i === 4 ? 'Japanese' : 'English' }, seriesType: i === 4 ? 'anime' : 'standard',
      path: `/data/media/tv/${title}`, qualityProfileId: i % 3 === 0 ? 2 : 1,
      nextAiring: status === 'continuing' || status === 'upcoming' ? isoIn((i % 6) + (status === 'upcoming' ? 9 : 0)) : null,
      images: [], seasons: seasonsArr,
      statistics: { episodeFileCount: have, episodeCount: tot, sizeOnDisk: seasonsArr.reduce((a, s) => a + s.statistics.sizeOnDisk, 0), seasonCount: seasons },
    };
  });
  const episodes = {};
  for (const s of series) {
    episodes[s.id] = [];
    for (const se of s.seasons) {
      for (let e = 1; e <= se.statistics.totalEpisodeCount; e++) {
        const hasFile = e <= se.statistics.episodeFileCount;
        const future = !hasFile && s.status !== 'ended' && se.seasonNumber === s.seasons.length && e > se.statistics.episodeCount;
        episodes[s.id].push({
          id: s.id * 1000 + se.seasonNumber * 50 + e, seriesId: s.id, seasonNumber: se.seasonNumber, episodeNumber: e,
          title: ['Pilot', 'Undertow', 'Low Tide', 'The Keeper', 'Static', 'Ballast', 'Crosswind', 'Ember', 'Homeward', 'Afterglow', 'Riptide', 'Last Light'][(e - 1) % 12],
          airDateUtc: future ? isoIn(e - se.statistics.episodeCount) : isoAgo((s.seasons.length - se.seasonNumber) * 300 + (20 - e) * 7),
          hasFile, monitored: se.monitored, episodeFileId: hasFile ? s.id * 1000 + se.seasonNumber * 50 + e : 0,
          overview: 'An episode description would appear here.',
        });
      }
    }
  }

  const movieDefs = [
    ['You Can See Me', 2026, 8.9, true, true, 'Thriller', 'Northlight'], ['Maspalomas Sun', 2025, 7.1, false, true, 'Drama', 'Costa Films'],
    ['Sorry About Tuesday', 2018, 6.9, true, true, 'Comedy', 'Annapurna Lane'], ['Sister Moonrise', 2025, 5.7, true, true, 'Comedy', 'Indie Co'],
    ['The Reaping Fields', 2026, 7.5, false, false, 'Adventure', 'Lionsgate West'], ['Fjordland', 2026, 7.6, false, true, 'Drama', 'Neon Harbor'],
    ['Midnight Express Line', 2024, 7.0, true, true, 'Action', 'Railway Pictures'], ['A Small Garden', 2023, 7.9, true, true, 'Drama', 'Green Gate'],
    ['Comet Season', 2026, 0, false, false, 'Science Fiction', 'Starfield'], ['The Last Ferry', 2022, 6.4, true, true, 'Mystery', 'Tideway'],
    ['Velvet Static', 2021, 7.3, true, true, 'Music', 'Loud Records Films'], ['Paper Tigers', 2020, 6.6, true, true, 'Action', 'Golden Hill'],
  ];
  const movies = movieDefs.map(([title, year, rating, hasFile, isAvailable, genre, studio], i) => ({
    id: 100 + i, tmdbId: 90000 + i, youTubeTrailerId: 'dQw4w9WgXcQ', title, sortTitle: title.toLowerCase(), year, hasFile, isAvailable, monitored: i !== 9, studio, genres: [genre],
    status: isAvailable ? 'released' : year >= 2026 ? 'announced' : 'inCinemas',
    ratings: { tmdb: { value: rating }, imdb: { value: Math.max(0, rating - 0.3) }, rottenTomatoes: { value: Math.round(rating * 10) } },
    added: isoAgo(i < 6 ? i * 2 + 1 : 25 + i * 11), runtime: 95 + i * 4, certification: 'PG-13', originalLanguage: { name: 'English' },
    minimumAvailability: 'released', path: `/data/media/movies/${title} (${year})`, qualityProfileId: 1,
    inCinemas: isAvailable ? isoAgo(200 + i * 20) : isoIn(10 + i * 3), digitalRelease: isAvailable ? isoAgo(120 + i * 20) : isoIn(40 + i * 3), physicalRelease: null,
    sizeOnDisk: hasFile ? (1 + (i % 4) * 0.6) * GB : 0,
    movieFile: hasFile ? { id: 500 + i, size: (1 + (i % 4) * 0.6) * GB, quality: { quality: { name: i % 2 ? 'Bluray-1080p' : 'WEBDL-2160p' } }, relativePath: `${title} (${year}).mkv`, mediaInfo: { resolution: i % 2 ? '1920x1080' : '3840x2160', videoCodec: i % 2 ? 'x264' : 'x265', videoDynamicRangeType: i % 2 ? '' : 'HDR10', audioCodec: 'EAC3', audioChannels: 5.1 } } : null,
    overview: 'A short synopsis of the film appears here, describing the premise without spoilers.', images: [],
  }));

  const profiles = [{ id: 1, name: 'HD-1080p' }, { id: 2, name: 'Ultra-HD' }, { id: 3, name: 'Any' }];
  const roots = (p) => [{ path: p, freeSpace: 3.2 * 1024 * GB }];

  const sonarrQueue = () => [
    { id: 1, series: series[0], episode: episodes[1].find((e) => !e.hasFile && e.seasonNumber === 3), title: 'Harbor.Lights.S03E08.1080p.WEB.h264', size: 1.4 * GB, sizeleft: 0.5 * GB, timeleft: '00:04:12', status: 'downloading', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', downloadClient: 'qBittorrent', protocol: 'torrent', quality: { quality: { name: 'WEBDL-1080p' } } },
    { id: 2, series: series[5], episode: episodes[6].find((e) => !e.hasFile), title: 'Northbound.S02E04.1080p', size: 2.1 * GB, sizeleft: 2.1 * GB, timeleft: null, status: 'warning', trackedDownloadStatus: 'warning', trackedDownloadState: 'downloading', statusMessages: [{ messages: ['No seeders available'] }], downloadClient: 'qBittorrent', protocol: 'torrent', quality: { quality: { name: 'HDTV-1080p' } } },
  ];
  const radarrQueue = () => [
    { id: 11, movie: movies[1], title: 'Maspalomas.Sun.2025.1080p.BluRay', size: 9.2 * GB, sizeleft: 3.1 * GB, timeleft: '00:12:40', status: 'downloading', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', downloadClient: 'qBittorrent', protocol: 'torrent', quality: { quality: { name: 'Bluray-1080p' } } },
  ];
  const hist = (svc) => {
    const out = [];
    const types = ['downloadFolderImported', 'grabbed', 'downloadFolderImported', 'grabbed', 'downloadFailed', 'episodeFileRenamed'];
    for (let i = 0; i < 18; i++) {
      const t = types[i % types.length];
      if (svc === 'sonarr') {
        const s = series[i % series.length]; const e = episodes[s.id][i % episodes[s.id].length];
        out.push({ id: i, eventType: t, date: new Date(now - i * 3.3 * 3600000).toISOString(), series: s, episode: e, sourceTitle: `${s.title}.S0${e.seasonNumber}E0${e.episodeNumber}.1080p.WEB`, quality: { quality: { name: 'WEBDL-1080p' } } });
      } else {
        const m = movies[i % movies.length];
        out.push({ id: i, eventType: t.replace('episode', 'movie'), date: new Date(now - i * 5 * 3600000).toISOString(), movie: m, sourceTitle: `${m.title}.${m.year}.1080p.BluRay`, quality: { quality: { name: 'Bluray-1080p' } } });
      }
    }
    return out;
  };
  const releases = (title) => Array.from({ length: 7 }, (_, i) => ({
    guid: 'g' + i, indexerId: 1, title: `${title.replace(/\W+/g, '.')}.${['1080p.WEB-DL.DDP5.1', '2160p.WEB.H265', '720p.HDTV.x264', '1080p.BluRay.x264', '1080p.WEBRip', '2160p.REMUX', 'SDTV'][i]}-GRP`,
    quality: { quality: { name: ['WEBDL-1080p', 'WEBDL-2160p', 'HDTV-720p', 'Bluray-1080p', 'WEBRip-1080p', 'Remux-2160p', 'SDTV'][i] } },
    size: [2.1, 6.8, 0.9, 4.4, 1.9, 38, 0.4][i] * GB, ageHours: i * 30 + 4, age: Math.round((i * 30 + 4) / 24), indexer: ['NZBgeek', 'TorrentLeech', 'DrunkenSlug'][i % 3],
    protocol: i % 3 === 1 ? 'torrent' : 'usenet', seeders: 40 - i * 5, leechers: i, rejected: i >= 5, rejections: i >= 5 ? [{ reason: i === 5 ? 'Size exceeds profile maximum' : 'Quality not wanted in profile' }] : [],
  }));

  const torrents = () => {
    const base = [
      ['Harbor.Lights.S03E08.1080p.WEB.h264-GRP', 0.64, 4.2e6, 80e3, 1.4 * GB, 'downloading', 'tv-sonarr'],
      ['Maspalomas.Sun.2025.1080p.BluRay.x264-GRP', 0.66, 2.9e6, 12e3, 9.2 * GB, 'downloading', 'radarr'],
      ['Northbound.S02E04.1080p.HDTV', 0.0, 0, 0, 2.1 * GB, 'stalledDL', 'tv-sonarr'],
      ['Ubuntu-26.04-desktop-amd64.iso', 1, 0, 350e3, 5.8 * GB, 'uploading', ''],
      ['Copper.and.Crown.S04.COMPLETE.1080p', 1, 0, 0, 22 * GB, 'stoppedUP', 'tv-sonarr'],
      ['Velvet.Static.2021.2160p.WEB', 1, 0, 0, 14 * GB, 'stalledUP', 'radarr'],
    ];
    const jitter = () => 0.85 + rand() * 0.3;
    return Object.fromEntries(base.map(([name, progress, dl, up, size, state, category], i) => ['h' + i, {
      name, progress, dlspeed: dl ? dl * jitter() : 0, upspeed: up ? up * jitter() : 0, size, downloaded: size * progress, state, category,
      eta: dl ? Math.round((size * (1 - progress)) / dl) : 8640000, added_on: Math.floor((now - i * 7200000) / 1000), ratio: progress === 1 ? 1.2 + i * 0.3 : 0.05, num_seeds: 12 - i, num_leechs: i,
    }]));
  };
  const activity = () => ({
    stream_count: 2, total_bandwidth: 18400,
    sessions: [
      { session_key: '1', media_type: 'episode', grandparent_title: 'Harbor Lights', title: 'The Keeper', parent_media_index: 3, media_index: 4, friendly_name: 'Harry', player: 'Living Room TV', platform: 'Android', state: 'playing', transcode_decision: 'direct play', video_decision: 'direct play', audio_decision: 'direct play', stream_video_full_resolution: '1080p', location: 'lan', progress_percent: 42, quality_profile: 'Original' },
      { session_key: '2', media_type: 'movie', title: 'A Small Garden', year: 2023, friendly_name: 'Guest', player: 'iPhone', platform: 'iOS', state: 'paused', transcode_decision: 'transcode', video_decision: 'transcode', audio_decision: 'copy', stream_video_full_resolution: '720p', location: 'wan', progress_percent: 71, quality_profile: '4 Mbps 720p' },
    ],
  });

  function newTitle(svc, term, tmdbId = 12345, tvdbId = 54321) {
    const base = { id: 0, title: term.replace(/\b\w/g, (c) => c.toUpperCase()), year: 2025, overview: 'A brand-new result from the metadata provider. Two strangers cross paths on a night that changes both of their lives.', images: [], genres: ['Drama', 'Mystery'], runtime: 105, originalLanguage: { name: 'English' } };
    return svc === 'sonarr'
      ? { ...base, tvdbId, network: 'Nova+', status: 'continuing', firstAired: isoAgo(400), statistics: { seasonCount: 2 }, seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }], ratings: { value: 7.8 } }
      : { ...base, tmdbId, studio: 'Indie Co', certification: 'NR', youTubeTrailerId: 'dQw4w9WgXcQ', inCinemas: '2025-06-24T00:00:00Z', digitalRelease: null, physicalRelease: null,
          ratings: { tmdb: { value: 7.6 }, imdb: { value: 7.7 }, metacritic: { value: 74 }, rottenTomatoes: { value: 86 } } };
  }
  const people = ['Mara Quinn', 'Theo Lindqvist', 'Aiko Brandt', 'Samuel Osei', 'June Halloway', 'Rafael Ortiz'];
  const tmdbTitle = (tv) => ({
    budget: tv ? 0 : 3000000, revenue: tv ? 0 : 2148548, overview: 'Overview from TMDB.', vote_average: 7.6,
    'watch/providers': { results: { CA: { link: 'https://www.themoviedb.org/', flatrate: [{ provider_name: 'Crave' }, { provider_name: 'Prime Video' }], rent: [{ provider_name: 'Apple TV' }, { provider_name: 'Google Play' }], buy: [{ provider_name: 'Apple TV' }] } } },
    [tv ? 'aggregate_credits' : 'credits']: { cast: people.map((name, i) => ({ id: 500 + i, name, character: ['Neil', 'Brian', 'Wendy', 'Coach', 'Avalyn', 'Deborah'][i] })) },
    videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'dQw4w9WgXcQ' }] },
  });
  const ok = (v) => Promise.resolve(JSON.parse(JSON.stringify(v)));
  const delay = (v, ms = 250) => new Promise((r) => setTimeout(() => r(JSON.parse(JSON.stringify(v))), ms));

  // ---- Playlistarr (fake) ----
  const plItems = () => {
    const sh = series[3];
    return [
      ...[1, 2, 3, 4].map((e) => ({ kind: 'lib', key: `l${e}`, type: 'episode', title: ['Pilot', 'Undertow', 'Low Tide', 'The Keeper'][e - 1], show: sh.title, season: 2, episode: e, airdate: `2021-12-${10 + e}`, thumb: '', status: 'in_library', checked: true })),
      { kind: 'wish', key: 'w1', type: 'episode', title: 'Ember', show: sh.title, season: 3, episode: 8, airdate: '2023-12-20', status: 'downloading', progress: 64, retries: 0, checked: true },
      { kind: 'wish', key: 'w2', type: 'episode', title: 'Homeward', show: sh.title, season: 4, episode: 9, airdate: '2024-12-18', status: 'downloading', queue_reason: 'stalled', queue_text: 'Stalled, no seeders', stalled_hours: 6, retries: 2, checked: true },
      { kind: 'wish', key: 'w3', type: 'episode', title: 'Afterglow', show: series[0].title, season: 1, episode: 7, airdate: '2024-12-24', status: 'grabbing', checked: true },
      { kind: 'wish', key: 'w4', type: 'episode', title: 'Riptide', show: series[0].title, season: 2, episode: 6, airdate: '2025-12-23', status: 'new', checked: false },
      { kind: 'wish', key: 'w5', type: 'movie', title: movies[7].title, year: movies[7].year, status: 'not_found', checked: true, note: 'No releases found on your indexers yet.' },
    ];
  };
  const plRules = [
    { id: 'r1', name: 'Christmas Specials', playlist_title: 'Christmas Specials', output: 'playlist', wishlist_shows: [{ title: series[3].title }, { title: series[0].title }], wish_movies: [{ title: movies[7].title }], last_run: { count: 4 }, wish_counts: { downloading: 2, searching: 1, pending: 1, not_found: 1 }, sort: 'airdate' },
    { id: 'r2', name: 'Thanksgiving', playlist_title: 'Thanksgiving', output: 'playlist', scope: 'library', wishlist_shows: [], last_run: { count: 12 }, wish_counts: {} },
  ];
  const plDraft = (title) => ({ playlist_title: title, name: title, wishlist_shows: [{ title: series[3].title }, { title: series[0].title }], wish_movies: [], sort: 'airdate', story_order: [] });
  function playlistarr(method, p, body) {
    const sub = p.replace('/api/playlistarr/', '');
    if (sub === 'status') return ok({ ok: true, claude: true, server: 'Plex' });
    if (sub === 'rules' && method === 'GET') return delay(plRules);
    if (sub === 'wishlist') return ok({ rules: [{ rule_id: 'r1', playlist: 'Christmas Specials', items: [{ type: 'episode', show: series[0].title, season: 3, episode: 8, retries: 1 }] }] });
    if (sub === 'ask') {
      const items = plItems().map((i) => ({ ...i, status: i.status === 'new' || i.status === 'not_found' ? 'missing' : i.kind === 'wish' ? 'missing' : i.status, checked: true }));
      return delay({ intent: 'playlist', answer: `Here’s a playlist for “${body?.prompt || ''}”: ${items.length} episodes, 4 already in your library.`, source: 'claude', draft: plDraft('Christmas Episodes'), items, sonarr: true, radarr: true, resolved: [], errors: [],
        suggestions: body?.rule_id ? [] : [{ show: { id: 9, title: series[6].title, year: series[6].year, poster: '' }, why: 'Has a beloved Christmas episode', matches: 2, in_library: 0, examples: ['Homeward', 'Afterglow'] }] }, 900);
    }
    if (sub === 'draft/preview') return delay({ items: plItems().map((i) => ({ ...i, status: i.kind === 'wish' ? 'missing' : i.status })), sonarr: true, radarr: true, errors: [] }, 600);
    if (sub === 'drafts/create') return delay({ rule: plRules[0], event: { targets: [{ count: 4 }], wishlist: { requested: 5 } } }, 800);
    if (/^rules\/\w+\/items$/.test(sub)) return delay({ items: plItems(), sonarr: true, radarr: true, library_at: Date.now() / 1000 - 120 });
    if (/^rules\/\w+\/items\/toggle$/.test(sub)) { const it = plItems(); const t = it.find((i) => i.key === body?.key); if (t) t.checked = !!body.on; return delay({ items: it }); }
    if (/^rules\/\w+\/sync$/.test(sub)) return ok(method === 'GET' ? { state: 'idle', pending: 2, exists: true } : { state: 'syncing' });
    if (/^rules\/\w+\/merge$/.test(sub)) return delay({ event: { wishlist: { requested: 2 } } });
    if (/^rules\/\w+\/apply$/.test(sub)) return delay({ targets: [{ count: 4 }], wishlist: { requested: 1 } });
    return delay({ ok: true, started: 1 });
  }

  function handle(method, path, body) {
    const u = new URL(path, 'http://x');
    const p = u.pathname;
    const q = u.searchParams;
    let m;
    if (p.startsWith('/api/playlistarr/')) return playlistarr(method, p, body);
    if (method !== 'GET' && !p.includes('/lookup')) {
      if ((m = p.match(/\/api\/sonarr\/series$/)) && method === 'POST') return ok({ id: series[0].id });
      if ((m = p.match(/\/api\/radarr\/movie$/)) && method === 'POST') return ok({ id: movies[0].id });
      if ((m = p.match(/\/api\/sonarr\/series\/(\d+)$/)) && method === 'PUT') return ok(series.find((s) => s.id === +m[1]));
      if ((m = p.match(/\/api\/radarr\/movie\/(\d+)$/)) && method === 'PUT') return ok(movies.find((s) => s.id === +m[1]));
      return delay({ ok: true }, 300); // commands, deletes, grabs, qbit actions…
    }
    if ((m = p.match(/^\/api\/(sonarr|radarr)\/(.+)$/))) {
      const svc = m[1], r = m[2];
      if (r === 'series') return delay(series);
      if (r === 'movie') return delay(movies);
      if ((m = r.match(/^series\/(\d+)$/))) return ok(series.find((s) => s.id === +m[1]));
      if ((m = r.match(/^movie\/(\d+)$/))) return ok(movies.find((s) => s.id === +m[1]));
      if (r === 'episode') return ok(episodes[+q.get('seriesId')] || []);
      if (r === 'episodefile') return ok([]);
      if (r === 'qualityprofile') return ok(profiles);
      if (r === 'rootfolder') return ok(roots(svc === 'sonarr' ? '/data/media/tv' : '/data/media/movies'));
      if (r === 'queue/status') return ok({ totalCount: svc === 'sonarr' ? 2 : 1 });
      if (r === 'queue') { const rec = svc === 'sonarr' ? sonarrQueue() : radarrQueue(); return delay({ records: rec, totalRecords: rec.length }); }
      if (r === 'history') return delay({ records: hist(svc), totalRecords: 18 });
      if (r === 'system/status') return ok({ version: svc === 'sonarr' ? '4.0.20.3014' : '6.1.1.10360' });
      if (r === 'health') return ok(svc === 'radarr' ? [{ type: 'warning', message: 'Indexer DrunkenSlug is unavailable due to failures for more than 6 hours' }] : []);
      if (r === 'diskspace') return ok([{ path: '/data', label: 'array', freeSpace: 3.2 * 1024 * GB, totalSpace: 12 * 1024 * GB }]);
      if (r === 'calendar') {
        const a = new Date(q.get('start') || now - 7 * day), b = new Date(q.get('end') || now + 30 * day);
        if (svc === 'sonarr') {
          const out = [];
          series.filter((x) => x.status !== 'ended').forEach((x, i) => {
            const wd = (i * 3) % 7; // weekly slot
            let epn = i === 1 ? 9 : 2 + (i % 3) * 2;
            for (let d = new Date(a); d <= b; d = new Date(d.getTime() + day)) {
              if (d.getDay() !== wd) continue;
              const air = new Date(d); air.setHours(20 + (i % 3), i % 2 ? 30 : 0, 0, 0);
              out.push({ id: x.id * 10000 + d.getDate(), seriesId: x.id, series: x, seasonNumber: x.seasons.length + (epn > 10 ? 1 : 0), episodeNumber: epn > 10 ? 1 : epn,
                title: ['Undertow', 'Low Tide', 'The Keeper', 'Static', 'Ballast', 'Crosswind', 'Ember', 'Homeward', 'Afterglow', 'Riptide'][epn % 10], airDateUtc: air.toISOString(), hasFile: air < now });
              epn = epn > 10 ? 2 : epn + 1;
            }
          });
          return delay(out);
        }
        const out = movies.map((mv, i) => {
          const d = new Date(a.getTime() + ((i * 5 + 3) % 40) * day);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T00:00:00Z`;
          return { ...mv, inCinemas: i % 3 === 0 ? key : null, digitalRelease: i % 3 === 1 ? key : null, physicalRelease: i % 3 === 2 ? key : null };
        });
        return delay(out);
      }
      if (r === 'movie/lookup/tmdb') { const t = +q.get('tmdbId'); return delay(movies.find((m) => m.tmdbId === t) || newTitle('radarr', 'Night Harbor', t)); }
      if (r === 'series/lookup' && /^tvdb:/.test(q.get('term') || '')) { const t = +q.get('term').slice(5); return delay([series.find((x) => x.tvdbId === t) || newTitle('sonarr', 'The Signal Keepers', null, t)]); }
      if (r.endsWith('/lookup')) {
        const term = (q.get('term') || '').toLowerCase();
        const lib = svc === 'sonarr' ? series : movies;
        const found = lib.filter((x) => x.title.toLowerCase().includes(term));
        const extra = [newTitle(svc, q.get('term'))];
        return delay([...found, ...extra], 500);
      }
      if (r === 'release') {
        const t = q.get('movieId') ? movies.find((x) => x.id === +q.get('movieId'))?.title : series.find((x) => x.id === +q.get('seriesId'))?.title || 'Episode';
        return delay(releases(t || 'Release'), 1200);
      }
      return ok([]);
    }
    if ((m = p.match(/^\/api\/tmdb\/(.+)$/))) {
      const t = m[1];
      if (t === 'search/person') return delay({ results: people.filter((n) => n.toLowerCase().includes((q.get('query') || '').toLowerCase().slice(0, 3))).slice(0, 3).map((name, i) => ({ id: 500 + people.indexOf(name), name, known_for_department: 'Acting', popularity: 10, known_for: [{ title: movies[i].title }, { name: series[i].title }] })) });
      if (/^movie\/\d+$/.test(t)) return delay(tmdbTitle(false));
      if (/^tv\/\d+\/external_ids$/.test(t)) return ok({ tvdb_id: 54321 });
      if (/^tv\/\d+$/.test(t)) return delay(tmdbTitle(true));
      if (/^find\//.test(t)) return ok({ tv_results: [{ id: 777 }] });
      if (/^person\/\d+$/.test(t)) {
        const i = +t.split('/')[1] - 500;
        return delay({ name: people[i] || 'Unknown', known_for_department: 'Acting', birthday: '1981-02-17', place_of_birth: 'Toronto, Ontario, Canada',
          biography: 'An actor known for quiet, layered performances in independent film and prestige television. Started in theatre before moving to screen work.',
          combined_credits: { cast: [
            ...movies.slice(0, 5).map((mv, k) => ({ media_type: 'movie', id: mv.tmdbId, title: mv.title, release_date: `${mv.year}-01-01`, character: 'Lead', popularity: 20 - k })),
            ...series.slice(0, 3).map((x, k) => ({ media_type: 'tv', id: x.tmdbId, name: x.title, first_air_date: `${x.year}-01-01`, character: 'Guest', popularity: 12 - k })),
            { media_type: 'movie', id: 12345, title: 'Night Harbor', release_date: '2025-06-24', character: 'Neil', popularity: 9 },
            { media_type: 'tv', id: 999, name: 'The Signal Keepers', first_air_date: '2024-03-01', character: 'Ray', popularity: 8 },
          ] } });
      }
      return ok({});
    }
    if (p === '/api/qbit/sync/maindata') return ok({ torrents: torrents(), categories: { 'tv-sonarr': {}, radarr: {} }, server_state: { dl_info_speed: 7.1e6, up_info_speed: 442e3, free_space_on_disk: 3.2 * 1024 * GB } });
    if ((m = p.match(/^\/api\/tautulli\/(\w+)$/))) {
      const wrap = (data) => ok({ response: { result: 'success', data } });
      if (m[1] === 'get_activity') return wrap(activity());
      if (m[1] === 'get_history') return wrap({ data: Array.from({ length: 14 }, (_, i) => {
        const s = series[i % 6]; const e = episodes[s.id][i];
        return i % 3 === 2
          ? { date: Math.floor((now - i * 5e6) / 1000), media_type: 'movie', full_title: movies[i].title, year: movies[i].year, friendly_name: i % 2 ? 'Guest' : 'Harry', platform: 'Android', percent_complete: 100, watched_status: 1 }
          : { date: Math.floor((now - i * 5e6) / 1000), media_type: 'episode', grandparent_title: s.title, full_title: s.title, title: e.title, parent_media_index: e.seasonNumber, media_index: e.episodeNumber, friendly_name: i % 2 ? 'Guest' : 'Harry', platform: i % 2 ? 'iOS' : 'Roku', percent_complete: 60 + i * 3, watched_status: i % 4 ? 1 : 0.5 };
      }) });
      if (m[1] === 'get_recently_added') return wrap({ recently_added: [...movies.filter((x) => x.hasFile).map((x) => ({ media_type: 'movie', title: x.title, year: x.year, added_at: Math.floor(new Date(x.added) / 1000) })), ...series.slice(0, 6).map((s) => ({ media_type: 'episode', grandparent_title: s.title, parent_media_index: 1, media_index: 3, added_at: Math.floor(new Date(s.added) / 1000) }))] });
      if (m[1] === 'get_home_stats') return wrap([
        { stat_id: 'top_tv', rows: series.slice(0, 5).map((s, i) => ({ title: s.title, total_plays: 40 - i * 6 })) },
        { stat_id: 'top_movies', rows: movies.slice(0, 5).map((s, i) => ({ title: s.title, total_plays: 9 - i })) },
        { stat_id: 'top_users', rows: [{ friendly_name: 'Harry', total_plays: 88 }, { friendly_name: 'Guest', total_plays: 31 }] },
        { stat_id: 'top_platforms', rows: [{ platform: 'Android TV', total_plays: 70 }, { platform: 'iOS', total_plays: 29 }, { platform: 'Chrome', total_plays: 20 }] },
      ]);
      return wrap({});
    }
    if (p === '/api/logout') return ok({});
    return ok({});
  }

  const config = {
    authRequired: false, authed: true, tmdb: { enabled: true, region: 'CA' },
    services: { playlistarr: { enabled: true, webUrl: '' }, sonarr: { enabled: true, webUrl: '' }, radarr: { enabled: true, webUrl: '' }, qbit: { enabled: true, webUrl: '' }, tautulli: { enabled: true, webUrl: '' } },
  };
  return { handle, config };
})();
