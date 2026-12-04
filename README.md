<p align="center"><img src="assets/pocketarr-unraid.png" width="128" alt="Pocketarr"></p>

<h1 align="center">Pocketarr</h1>

A phone-first web dashboard for **Sonarr, Radarr, qBittorrent and Tautulli**, laid out like nzb360. It runs as one small Docker container. Add it to your home screen on iOS or Android and it opens full-screen like a native app.

- **Dashboard** with a bottom tab bar, like nzb360:
  - **Movies / TV Shows**: a swipeable banner of your newest titles, Recently Downloaded (episodes grouped by show), and what's airing or releasing soon
  - **Calendar**: see below
  - **Server**: Tautulli streams and weekly stats, plus active downloads (Unraid metrics are planned)
- **Universal search**: one search bar for your library, new movies and shows (via Sonarr/Radarr lookups) and, with a TMDB key, people. Recent searches are remembered
- **Overview pages for new titles**: backdrop, trailer, ratings (TMDB, IMDb, Metacritic, Rotten Tomatoes), release dates and an *Add to Radarr / Sonarr* button. With a TMDB key: budget/revenue, Where to Watch and cast
- **Playlists** (with [Playlistarr](https://github.com/va3-tor-byt/playlistarr)): describe a playlist in plain English, review what's in your library and what will be grabbed, then create it. Each playlist shows live download status (stalled downloads, retries), Plex sync status and an *Add more…* box. *Add to playlist…* is on every show and movie page, and the Sonarr/Radarr queues label downloads that are for a playlist. Playlistarr keeps running as its own container
- **Fast**: every screen shows what it last loaded on this device straight away and refreshes in the background, playlists are pre-loaded, and playlist pages load the list before the Plex check. Pair it with Playlistarr 3.4+ (library snapshot) for near-instant playlists
- **Computer, tablet and phone layouts**: on wide screens the menu stays open on the left, section tabs move to the top, more posters fit per row, detail pages use columns and dialogs open in the middle
- **People pages** (TMDB): photo, age and birthplace, biography, and the full filmography filtered by All / Movies / TV, sorted newest, oldest, most popular or highest rated, grouped by year, marking what's already in your library
- **Universal Calendar**: month grid with movie and TV dots and *New Season* markers, plus the selected day's releases
- **Sonarr / Radarr**: poster library with filters, sort and search; detail pages with per-season and per-episode monitoring; automatic and manual (interactive) search; delete files; queue; history; RSS sync / refresh / search-all-missing; health and disk space; add new series or movies
- **qBittorrent**: live list with speeds, pause/resume, force start, recheck, category, delete (with or without files), add magnets
- **Tautulli**: live streams (with terminate), history, recently added, 30-day stats

The phone only talks to Pocketarr. Your API keys stay on the server, in the container's environment variables.

## Try the demo

Open `http://<host>:8484/?demo` to use the app with fake data and no services connected.

## Install on Unraid

1. Download the template:
   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/my-pocketarr.xml \
     https://raw.githubusercontent.com/va3-tor-byt/pocketarr/main/unraid/pocketarr.xml
   ```
2. Go to **Docker → Add Container** and choose **pocketarr** from the *Template* dropdown.
3. Fill in an **App password** and the URLs and API keys for the services you use. Click **Apply**, then turn on **Autostart**.
4. Open `http://<unraid-ip>:8484` on your phone and add it to your home screen.

To update, use Unraid's normal **Check for Updates**, then **Apply update**. Every push to `main` builds a new `ghcr.io/va3-tor-byt/pocketarr:latest` image (amd64 + arm64). Tags like `v1.2.0` also publish `:1.2.0` and `:1.2`, so you can pin a version.

**Docker Compose** works too: see `docker-compose.yml`, and swap `build: .` for `image: ghcr.io/va3-tor-byt/pocketarr:latest`.

## Environment variables

| Variable | Purpose |
|---|---|
| `APP_PASSWORD` | Login password. Without it, anyone who can reach the port can control your stack. |
| `SONARR_URL`, `SONARR_API_KEY` | e.g. `http://192.168.1.10:8989`. Include the URL base if you use one (`…/sonarr`). |
| `RADARR_URL`, `RADARR_API_KEY` | |
| `QBIT_URL`, `QBIT_USERNAME`, `QBIT_PASSWORD` | Leave the username blank if qBittorrent bypasses auth for Pocketarr's subnet. |
| `TAUTULLI_URL`, `TAUTULLI_API_KEY` | |
| `PLAYLISTARR_URL`, `PLAYLISTARR_PASSWORD` (optional) | Your Playlistarr container and its `APP_PASSWORD`. Turns on the Playlists tab. |
| `PLAYLISTARR_WEB_URL` (optional) | Address for the *Open Playlistarr* links. |
| `TMDB_API_KEY` (optional) | A TMDB v3 API key or v4 read access token. Turns on people search, cast, budget/revenue and Where to Watch. |
| `TMDB_REGION` | Country for Where to Watch. Default `CA`. |
| `*_WEB_URL` (optional) | The address "View on Web" opens, if it differs from the internal URL. |
| `PORT` | Default `8484`. |

If a service has no URL, it's hidden from the app.

## Add to your home screen

- **iPhone (Safari):** Share → *Add to Home Screen*
- **Android (Chrome):** ⋮ → *Install app* / *Add to Home screen*

**For access away from home**, connect through your VPN (WireGuard or Tailscale) rather than opening the port to the internet. If you put it behind a reverse proxy, the login cookie works over HTTPS without any changes.

## Notes

- qBittorrent 4.x and 5.x are both supported (pause/resume vs. stop/start is detected automatically).
- If qBittorrent says "Unauthorized" after login, turn off *Host header validation* in its Web UI settings, or add the container's IP to the whitelist.
- Manual searches can take up to 3 minutes, because every indexer is queried.
- Code layout: `server.js` (the proxy, no dependencies) and `public/` (plain JS, no build step). `public/js/arr.js` has the Sonarr and Radarr screens, and `calendar.js` the calendar. Run `npm test` for the smoke test.

This product uses the TMDB API but is not endorsed or certified by TMDB. Where to Watch data is provided by JustWatch.
