# Grateful Streams · Grateful Dead Live

A visually cosmic, iOS-friendly player and field guide for **2,064 Grateful Dead concerts (1965–1995)**.
Search by year, city, song, venue, tour or fan rating, stream any of the 18,000+ recordings from the Internet Archive, and keep favorites and a listening history — all in a no-build-step PWA that installs to the iPhone Home Screen.

> *"Every show. A long strange trip."*

---

## Quick start

```bash
cd "grateful dead"
npm run serve          # → http://localhost:8000
```

Then open <http://localhost:8000> in Safari on your iPhone (same Wi-Fi: use the **Network** URL the server prints), or any desktop browser.

No dependencies, no build step, no npm install required. You need Node 18+ only to run the local server and the optional data scripts. Any static host works too (Netlify, Cloudflare Pages, GitHub Pages, nginx, …) — just publish the `public/` folder.

> **Why a server?** The app uses ES modules and `fetch()`, which browsers block on `file://`. It must be opened over `http://` or `https://`.

### Install on iPhone

1. Serve the `public/` folder over **HTTPS** (or `localhost` / `127.0.0.1`) for full offline support.
2. In Safari on iOS, tap **Share** → **Add to Home Screen**.
3. Launch it from the Home Screen — it runs full-screen with a dark status bar, its own icon and splash color.

On plain `http://` LAN addresses the app plays and behaves fine, and the in-app **Install** button shows the same instructions. The service worker (offline shell, cached setlists) only registers on HTTPS or localhost, which is a browser rule. To test on a phone with full PWA support, put it behind HTTPS — e.g. `npx localtunnel --port 8000`, `ngrok http 8000`, Cloudflare Tunnel, or deploy `public/` to Netlify Drop / Cloudflare Pages.

### Deploy with GitHub Pages

The repo ships with `.github/workflows/pages.yml`, which publishes **`public/`** to GitHub Pages on every push to `main`.

- Repository: <https://github.com/keithgustaf/GratefulStreams>
- Default Pages URL: <https://keithgustaf.github.io/GratefulStreams/>
- Custom domain: <https://gratefulstreams.com/>

**Live site:** <https://gratefulstreams.com/>

1. Push this folder to `main` on `keithgustaf/GratefulStreams`.
2. On GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The workflow also tries to enable Pages and set the custom domain automatically; if that API call is rejected, set the custom domain by hand in **Settings → Pages → Custom domain** (`gratefulstreams.com`) and save.
3. Watch the **Actions** tab. When the deploy job finishes, the default URL is live.
4. Open the site in Safari on your iPhone → **Share → Add to Home Screen**.

#### Custom domain DNS (Cloudflare)

`gratefulstreams.com` is registered/configured at Cloudflare. Add these records, all set to **DNS only** (grey cloud, *not* proxied) so GitHub can issue its HTTPS certificate:

| Type | Name | Value |
| --- | --- | --- |
| `A` | `@` | `185.199.108.153` |
| `A` | `@` | `185.199.109.153` |
| `A` | `@` | `185.199.110.153` |
| `A` | `@` | `185.199.111.153` |
| `AAAA` | `@` | `2606:50c0:8000::153` |
| `AAAA` | `@` | `2606:50c0:8001::153` |
| `AAAA` | `@` | `2606:50c0:8002::153` |
| `AAAA` | `@` | `2606:50c0:8003::153` |
| `CNAME` | `www` | `keithgustaf.github.io` |

Remove any conflicting Cloudflare parking/redirect records first. After DNS resolves, return to **Settings → Pages** and enable **Enforce HTTPS**.

Everything uses relative paths, so the app also works from the `/<repo-name>/` subpath on the default Pages URL. `.cache/` (the ~340 MB raw API cache) is git-ignored and not needed for deployment; only `public/` is published. Re-run `npm run build:index` locally and commit the refreshed `public/data/` to update the live catalog. If you change shell files after the first deploy, bump `CACHE_VERSION` in `public/sw.js` so installed clients refresh.

---

## What's inside

| Area | What you get |
| --- | --- |
| **Home** | Show of the Day (pick a date in the Dead's history, or "Take a trip" for a random classic), recently played, top-rated shows, era cards, most-played songs |
| **Search** | Instant search across shows **and songs**; filter by year, decade, minimum fan rating, region, country or soundboard-only; sort by rating, date, venue or source count. Understands cities ("Cornell", "Barton Hall", "Chicago"), venues, tours, weekdays, months, years ("May 1977", "1977-05-08") and song titles |
| **Show pages** | Gradient "poster" art derived from the date, rating + review count alongside each recording (SBD/AUD, remasters, track counts), full setlist with inferred set breaks, encores, segues (`>`) and bonus tracks, hide-tuning/banter switch, tap any track to play from there, add whole show or individual track to queue |
| **Songs** | ~510 canonical songs with full performance history — every date and setlist position — plus one-tap "play this show", "play a random performance" and "first ever". Raw setlist variants ("Scarlet Begonias*", "s2t02 Scarlett Begonias") are normalized onto Relisten's canonical song list |
| **Browse** | Eras, decades, years, states/regions, countries, tours and top venues |
| **Library** | Favorite shows and songs, custom playlists (build from any track or whole show, rename, shuffle, delete), full listening history (1500 entries, grouped by day) with replay, top songs/years, stats, and JSON backup export/import |
| **Player** | Persistent mini player + full-screen Now Playing sheet: scrubber, play/pause, next/prev, shuffle, repeat (off/all/one), queue with jump-to-track, volume, sleep timer (15/30/45/60 min or end of track), animated audio-reactive radial visualizer, lock-screen / Control Center metadata via Media Session |
| **Look & feel** | Deep-space dark theme, Didot-style serif display type, aurora + starfield + film grain, marching bears &amp; Terrapin turtles, generated per-show posters, glassmorphism panels, haptics-free springy motion that respects `prefers-reduced-motion` |

State lives in `localStorage` under `the-other-one.v1` (favorites, playlists, history, settings). Nothing is sent to any server we control — there isn't one.

---

## Project layout

```
grateful dead/
├─ package.json                 scripts: serve, build:index, build:icons
├─ README.md
├─ assets/gratefulstreamslogo.png  master logo (source for all generated icons)
├─ scripts/
│  ├─ build-index.mjs           builds public/data/* from the Relisten API (+ disk cache)
│  ├─ make-icons.mjs            pure-Node icon generator: resizes the logo into every PNG/SVG (no deps)
│  └─ serve.mjs                 tiny static file server with correct MIME types
├─ .cache/relisten/             raw API responses used by build-index (safe to delete)
└─ public/                      ← deploy this folder
   ├─ index.html
   ├─ manifest.webmanifest
   ├─ sw.js                      service worker (precache + runtime caching)
   ├─ css/app.css
   ├─ icons/                     icon.svg, icon-180/192/512.png, logo.png, favicon-64.png
   ├─ js/
   │  ├─ app.js                  router, actions, boot
   │  ├─ data.js                 catalog loading, search, setlist helpers, posters
   │  ├─ store.js                favorites/history/settings + export/import
   │  ├─ player.js               queue engine, Media Session, sleep timer, analyser
   │  ├─ visualizer.js           starfield + audio-reactive Now Playing visualizer
   │  ├─ ui.js / searchview.js / showview.js / views.js / np.js / icons.js
   └─ data/
      ├─ catalog.json            2,064 show summaries (~340 KB)
      ├─ songs.json              511 canonical songs → [date, set, track] performances (~750 KB)
      ├─ meta.json               counts + per-year stats
      └─ shows/YYYY-MM-DD.json   per-show setlists, sources & track metadata (~2,064 files)
```

### Rebuilding the data

```bash
npm run build:index     # refetch/rescan the catalog (~15 s with .cache, longer on first run)
npm run build:icons     # regenerate app icons
```

`build-index.mjs` pulls from Relisten's public API, normalizes show metadata and keeps a raw cache in `.cache/relisten/`. **After rebuilding data, bump `CACHE_VERSION` at the top of `public/sw.js`** so installed clients pick up the new catalog.

---

## How playback works

- Relisten provides show metadata, fan ratings, source info and setlists.
- Audio is streamed directly from the Internet Archive (`https://archive.org/download/<identifier>/<file>`). Most shows default to the highest-rated soundboard (or the best-rated source) and you can switch recordings from the show page.
- `crossorigin="anonymous"` on the `<audio>` element lets the Web Audio API `AnalyserNode` drive the visualizer. If a stream ever fails to load, the player falls back to another source/recording automatically.
- The canonical setlist is shown against the chosen recording; switching to another source fetches that recording's track list live from Relisten.
- Audio is not cached by the service worker (archive.org handles its own delivery); the app shell, catalog, song index and visited setlists are cached so browsing stays fast and works offline.

---

## Data credits

- **Relisten** (<https://relisten.net>, API `api.relisten.net`) — setlists, sources, ratings, track metadata. Huge thanks to the Relisten team and to all the tapers.
- **Internet Archive** (<https://archive.org>) — hosting and streaming the recordings.
- **Grateful Dead** — the music, the tapes, the long strange trip. This is a fan-made player for personal listening; all recordings belong to their respective tapers/rights holders. Please respect archive.org's terms and don't hammer their servers.

*Not affiliated with the Grateful Dead, Rhino, Relisten or the Internet Archive.*

---

## Known limits (v1)

- iOS Safari only shows lock-screen/Control Center controls after playback is actively started; background audio continues while Safari/standalone stays alive, as with most web players. A native SwiftUI wrapper (AVPlayer + MediaPlayer) would be the path to a fully native lock-screen experience later.
- Song titles are normalized onto Relisten's canonical song list plus fuzzy/prefix matching and manual aliases (449 canonical anchors + 62 leftover real songs → 511 songs with 38,024 performances). A rare one-off cover with an odd title may be omitted from song search, and medleys are indexed as individual songs plus the full segue title.
- Switching a show to a non-default recording needs a network round-trip to Relisten.
- Requires a live internet connection to stream audio. The catalog, song index, app shell and recently visited setlists work offline; the Home Screen install guide uses Apple's Share → Add to Home Screen flow (no native wrapper yet).
