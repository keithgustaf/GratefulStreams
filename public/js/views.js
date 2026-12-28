// Home, Browse and Library pages.

import { icon, bear, turtle } from "./icons.js";
import * as D from "./data.js";
import { store, trackKey } from "./store.js";
import {
  e,
  posterHTML,
  showCardHTML,
  historyRowHTML,
  showRowHTML,
  songRowHTML,
  favSongRowHTML,
  emptyHTML,
  isStandalone,
} from "./ui.js";

const ERA_DEFS = [
  { label: "1960s", prefix: "196", hue: 280, hue2: 330, sub: "Acid tests & primal Dead" },
  { label: "1970s", prefix: "197", hue: 18, hue2: 330, sub: "Europe ’72 to Cornell ’77" },
  { label: "1980s", prefix: "198", hue: 200, hue2: 275, sub: "Nassau, Brent & In the Dark" },
  { label: "1990s", prefix: "199", hue: 38, hue2: 160, sub: "Without a Net & the final tour" },
];

const fmtNum = (n) => Number(n || 0).toLocaleString("en-US");

function bearsRow() {
  // Bears and Terrapin turtles alternate; an even count keeps the loop seamless.
  const unit = Array.from({ length: 14 }, (_, i) => (i % 2 ? turtle() : bear())).join("");
  const track = `<div class="bears-track">${unit}</div>`;
  return `<div class="bears" aria-hidden="true">${track}${track}</div>`;
}

// ------------------------------------------------------------------ home

export function homeHTML() {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const meta = D.meta || { shows: D.shows.length, songs: 0, performances: 0, sources: 0 };

  let otd = D.onThisDay(now);
  let otdTitle = "On this day";
  let otdSub = D.shortDate(iso);
  if (!otd.length) {
    otd = D.thisWeek(now);
    otdTitle = "This week in Dead history";
    otdSub = "The past seven days";
  }
  if (!otd.length) {
    otd = D.topRated(6);
    otdTitle = "Fan favorites";
    otdSub = "Highest rated shows";
  }

  const top = D.topRated(10);
  const recent = store.state.history.slice(0, 4);
  const recentHTML = recent.map((h, i) => historyRowHTML(h, i)).join("");
  const topSongs = D.topSongs(6).map((s) => songRowHTML(s)).join("");

  const eras = ERA_DEFS.map((era) => {
    const count = D.shows.filter((s) => s.date.startsWith(era.prefix)).length;
    return `<a class="era-card" href="#/search?year=${era.label}" style="--eh:${era.hue};--eh2:${era.hue2}">
      <span class="era-year">${era.label.slice(2)}</span>
      <span class="era-label">${era.label}</span>
      <span class="era-sub">${era.sub} · ${count} shows</span>
    </a>`;
  }).join("");

  const installBanner =
    !isStandalone() && !store.setting("installDismissed")
      ? `<div class="install-banner">
          <span class="ib-ic">${icon("download")}</span>
          <div class="ib-text"><b>Add to your Home Screen</b>Full-screen on iPhone, with your favorites &amp; history saved on device.</div>
          <button class="btn btn-ghost btn-sm" data-action="open-install">How</button>
          <button class="icon-btn" data-action="dismiss-install" aria-label="Dismiss">${icon("x", "sm")}</button>
        </div>`
      : "";

  return `<div class="view view-home">
    <header class="home-hero">
      <div class="hero-top">
        <div class="brand">
          <img class="brand-logo" src="icons/logo.png" alt="" width="44" height="44" />
          <div>
            <div class="brand-title">GRATEFUL DEAD</div>
            <div class="brand-sub">GRATEFUL STREAMS · LIVE ARCHIVE</div>
          </div>
        </div>
        <button class="icon-btn solid" data-action="open-install" aria-label="About &amp; install">${icon("info")}</button>
      </div>

      <h1 class="hero-h">Every show.<br /><em>A long strange trip.</em></h1>
      <p class="hero-p">${fmtNum(meta.shows)} concerts · ${fmtNum(meta.songs || 3900)} songs · ${fmtNum(meta.performances || 40000)} performances. Streamed from the Internet Archive, searchable by year, city, song, venue &amp; fan rating.</p>
      <div class="hero-actions">
        <button class="btn btn-primary" data-action="take-a-trip">${icon("sparkles", "sm")} Take a trip</button>
        <a class="btn btn-ghost" href="#/search">${icon("search", "sm")} Search the archive</a>
      </div>
      ${bearsRow()}
      ${installBanner}
    </header>

    <section class="section">
      <div class="section-head"><h2>${otdTitle}</h2><span class="section-sub">${e(otdSub)}</span></div>
      <div class="hscroll">${otd.slice(0, 8).map(showCardHTML).join("")}</div>
    </section>

    ${
      recent.length
        ? `<section class="section">
            <div class="section-head"><h2>Recently played</h2><a class="link" href="#/library?tab=history">Full history →</a></div>
            <div class="panel glass" style="padding:6px 8px">${recentHTML}</div>
          </section>`
        : ""
    }

    <section class="section">
      <div class="section-head"><h2>Top rated shows</h2><a class="link" href="#/search?sort=rating">All shows →</a></div>
      <div class="hscroll">${top.map(showCardHTML).join("")}</div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Explore the eras</h2><a class="link" href="#/browse">Browse →</a></div>
      <div class="era-grid">${eras}</div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Most played songs</h2><a class="link" href="#/search?tab=songs">Find a song →</a></div>
      <div class="panel glass" style="padding:6px 8px">${topSongs}</div>
    </section>

    <footer class="foot">
      <div class="foot-brand"><img class="foot-logo" src="icons/logo.png" alt="" width="18" height="18" /> GRATEFUL STREAMS</div>
      <p>Audio streams from the Internet Archive's Live Music Archive, with setlist and venue data via Relisten and jerrygarcia.com. Fan ratings come from archive.org reviewers. This is a personal, non-commercial fan project — not affiliated with the Grateful Dead or Rhino.</p>
      <p>Catalog: ${fmtNum(meta.shows)} shows · ${fmtNum(meta.songs)} songs · ${fmtNum(meta.sources)} recordings · 1965–1995.<br>
      Your favorites and listening history stay on this device. <button class="link" data-action="open-install">Add to Home Screen</button> for the full app feel.</p>
    </footer>
  </div>`;
}

// ------------------------------------------------------------------ browse

export function browseHTML() {
  const years = D.getYears().sort((a, b) => a.year.localeCompare(b.year));
  const yearCells = years
    .map(
      (y, i) => `<a class="year-cell" href="#/search?year=${y.year}" style="--yh:${(i * 24 + 260) % 360}">
        <span class="yc-year">${y.year}</span>
        <span class="yc-count">${y.count} shows</span>
        <span class="yc-rate">${icon("star")}${y.avgRating.toFixed(1)}</span>
      </a>`
    )
    .join("");

  const regions = D.getRegions()
    .slice(0, 14)
    .map(
      ([r, n]) =>
        `<a class="chip" href="#/search?region=${encodeURIComponent(r)}">${e(r)} <span class="dim">${n}</span></a>`
    )
    .join("");

  const countries = D.getCountries()
    .filter(([, n]) => n >= 4)
    .slice(0, 8)
    .map(
      ([c, n]) =>
        `<a class="chip" href="#/search?country=${encodeURIComponent(c)}">${e(c)} <span class="dim">${n}</span></a>`
    )
    .join("");

  const tours = D.getTours()
    .slice(0, 14)
    .map(
      (t, i) => `<a class="tour-row" href="#/search?q=${encodeURIComponent(t.name)}">
        <span class="tr-num">${i + 1}</span>
        <span class="tr-main">
          <span class="tr-name">${e(t.name)}</span>
          <span class="tr-sub">${t.count} shows · ${t.years[0]}${t.years.length > 1 ? "–" + t.years[t.years.length - 1] : ""} · ★ ${t.avgRating.toFixed(1)}</span>
        </span>
        ${icon("chevronRight", "sm")}
      </a>`
    )
    .join("");

  const venues = D.getTopVenues(12)
    .map(
      (v, i) => `<a class="tour-row" href="#/search?q=${encodeURIComponent(v.name)}">
        <span class="tr-num">${i + 1}</span>
        <span class="tr-main">
          <span class="tr-name">${e(v.name)}</span>
          <span class="tr-sub">${e(v.location || "")} · ${v.count} show${v.count === 1 ? "" : "s"}</span>
        </span>
        ${icon("chevronRight", "sm")}
      </a>`
    )
    .join("");

  return `<div class="view view-browse">
    <header class="view-head">
      <h1>Browse the archive</h1>
      <p>Thirty years of shows, from the Fillmore to Soldier Field.</p>
    </header>

    <section class="section" style="margin-top:8px">
      <div class="section-head"><h2>By year</h2><span class="section-sub">1965 – 1995</span></div>
      <div class="year-grid">${yearCells}</div>
    </section>

    <section class="section">
      <div class="section-head"><h2>By state &amp; region</h2></div>
      <div class="chips-scroll" style="flex-wrap:wrap;overflow:visible;margin:0;padding:0">${regions}</div>
    </section>

    ${countries ? `<section class="section"><div class="section-head"><h2>Around the world</h2></div><div class="chips-scroll" style="flex-wrap:wrap;overflow:visible;margin:0;padding:0">${countries}</div></section>` : ""}

    <section class="section">
      <div class="section-head"><h2>Tours</h2><a class="link" href="#/search">Search all →</a></div>
      <div class="panel glass" style="padding:6px 8px">${tours}</div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Most visited venues</h2></div>
      <div class="panel glass" style="padding:6px 8px">${venues}</div>
    </section>
  </div>`;
}

// ------------------------------------------------------------------ library

function favoritesBody(favShows, favSongs) {
  if (!favShows.length && !favSongs.length) {
    return `<div class="panel glass">${emptyHTML(
      "heart",
      "Nothing saved yet",
      "Tap the heart on any show or song to keep it here — it stays on this device."
    )}<div class="more-btn" style="padding-top:0;gap:8px;display:flex;justify-content:center;flex-wrap:wrap">
      <a class="btn btn-ghost btn-sm" href="#/search">Search shows</a>
      <a class="btn btn-ghost btn-sm" href="#/search?tab=songs">Find songs</a>
    </div></div>`;
  }
  const shows = favShows.length
    ? `<div class="cards-grid">${favShows.map(showCardHTML).join("")}</div>`
    : `<div class="panel glass">${emptyHTML("heart", "No favorite shows yet", "Tap the heart on any show to keep it here.")}</div>`;
  const songs = favSongs.length
    ? `<div class="panel glass" style="padding:6px 8px"><div class="list">${favSongs.map(favSongRowHTML).join("")}</div></div>`
    : `<div class="panel glass">${emptyHTML("music", "No favorite songs yet", "Open a song or use the heart in the player to save one.")}</div>`;

  return `<section>
      <div class="lib-section-title"><h2>Shows <span class="muted" style="font-family:var(--sans);font-size:13px">${favShows.length}</span></h2></div>
      ${shows}
    </section>
    <section>
      <div class="lib-section-title"><h2>Songs <span class="muted" style="font-family:var(--sans);font-size:13px">${favSongs.length}</span></h2></div>
      ${songs}
    </section>`;
}

// ------------------------------------------------------------------ playlists

const playlistSecs = (pl) => pl.tracks.reduce((n, t) => n + (Number(t.duration) || 0), 0);

function playlistsBody() {
  const lists = store.playlists;
  const head = `<div class="lib-section-title">
      <h2>Playlists <span class="muted" style="font-family:var(--sans);font-size:13px">${lists.length}</span></h2>
      <button class="link" data-action="new-playlist">New playlist</button>
    </div>`;
  if (!lists.length) {
    return `${head}<div class="panel glass">
      ${emptyHTML("queue", "No playlists yet", "Collect jams into a playlist and they'll be waiting here whenever you need them.")}
      <div style="display:flex;justify-content:center;padding-bottom:18px">
        <button class="btn btn-primary btn-sm" data-action="new-playlist">${icon("plus", "sm")} New playlist</button>
      </div>
    </div>`;
  }
  const rows = lists
    .map((pl) => {
      const secs = playlistSecs(pl);
      return `<div class="q-line">
        <a class="q-row" href="#/playlist/${encodeURIComponent(pl.id)}">
          <span class="q-idx">${icon("queue", "xs")}</span>
          <span class="q-main">
            <span class="q-title">${e(pl.name)}</span>
            <span class="q-sub">${pl.tracks.length} track${pl.tracks.length === 1 ? "" : "s"}${secs ? ` · ${D.fmtDuration(secs)}` : ""}</span>
          </span>
          ${icon("chevronRight", "xs")}
        </a>
        <button class="q-x" data-action="playlist-play" data-id="${e(pl.id)}" aria-label="Play playlist">${icon("play", "xs")}</button>
      </div>`;
    })
    .join("");
  return `${head}<div class="panel glass" style="padding:6px 8px">${rows}</div>`;
}

export function playlistHTML(id) {
  const pl = store.playlist(id);
  if (!pl) return null;
  const secs = playlistSecs(pl);
  const rows = pl.tracks
    .map(
      (t, i) => `<div class="q-line">
        <button class="q-row" data-action="playlist-play" data-id="${e(pl.id)}" data-index="${i}">
          <span class="q-idx">${i + 1}</span>
          <span class="q-main">
            <span class="q-title">${D.titleHTML(t.title)}</span>
            <span class="q-sub">${e(t.venue)} · ${e(D.shortDate(t.date))}</span>
          </span>
          <span class="q-dur">${D.fmtTime(t.duration)}</span>
        </button>
        <button class="q-x" data-action="playlist-remove" data-id="${e(pl.id)}" data-key="${e(trackKey(t))}" aria-label="Remove from playlist">${icon("x", "xs")}</button>
      </div>`
    )
    .join("");

  return `<div class="view view-playlist">
    <header class="view-head pl-head">
      <div class="eyebrow">Playlist</div>
      <h1>${e(pl.name)}</h1>
      <p>${pl.tracks.length} track${pl.tracks.length === 1 ? "" : "s"}${secs ? ` · ${D.fmtDuration(secs)}` : ""} · kept on this device</p>
      <div class="show-actions">
        <button class="btn btn-primary" data-action="playlist-play" data-id="${e(pl.id)}">${icon("play", "sm")} Play</button>
        <button class="btn btn-ghost" data-action="playlist-shuffle" data-id="${e(pl.id)}">${icon("shuffle", "sm")} Shuffle</button>
        <button class="btn btn-ghost" data-action="playlist-rename" data-id="${e(pl.id)}">Rename</button>
        <button class="btn btn-ghost" data-action="playlist-delete" data-id="${e(pl.id)}">${icon("trash", "sm")} Delete</button>
      </div>
    </header>
    ${
      pl.tracks.length
        ? `<div class="panel glass" style="padding:6px 8px">${rows}</div>`
        : `<div class="panel glass">${emptyHTML("queue", "This playlist is empty", "Open a show and tap + next to any track to add it here.")}</div>`
    }
  </div>`;
}

function historyBody(hist) {
  if (!hist.length) {
    return `<div class="panel glass">${emptyHTML(
      "clock",
      "No listening history yet",
      "Every track you play gets logged here so you can retrace your trip. It never leaves this device."
    )}</div>`;
  }
  const rows = hist.slice(0, 120).map((h, i) => historyRowHTML(h, i)).join("");
  return `<div class="lib-section-title">
      <h2>Recently played</h2>
      <button class="link" data-action="clear-history">Clear history</button>
    </div>
    <div class="panel glass" style="padding:6px 8px">${rows}</div>
    ${hist.length > 120 ? `<div class="result-summary" style="text-align:center">Showing the latest 120 of ${fmtNum(hist.length)} plays</div>` : ""}`;
}

function statsBody() {
  const st = store.stats();
  const secs = st.seconds;
  const time =
    secs >= 3600
      ? `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m`
      : secs >= 60
        ? `${Math.floor(secs / 60)}m`
        : `${Math.round(secs)}s`;
  const cards = [
    ["Tracks played", fmtNum(st.plays)],
    ["Time listening", time],
    ["Unique songs", fmtNum(st.uniqueSongs)],
    ["Shows explored", fmtNum(st.uniqueShows)],
  ]
    .map(
      ([label, num]) => `<div class="stat-card glass">
        <div class="stat-num">${num}</div>
        <div class="stat-label">${label}</div>
      </div>`
    )
    .join("");

  const songRows = st.topSongs.length
    ? st.topSongs
        .map(([name, count]) => {
          const max = st.topSongs[0][1] || 1;
          return `<div class="bar-row">
            <a class="bar-name" href="#/song/${encodeURIComponent(name)}">${e(name)}</a>
            <span class="bar-val">${count} play${count === 1 ? "" : "s"}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max(5, Math.round((count / max) * 100))}%"></div></div>
          </div>`;
        })
        .join("")
    : `<div class="result-summary">Play something and your favorites will rise to the top here.</div>`;

  const yearRows = st.topYears.length
    ? st.topYears
        .map(([year, count]) => {
          const max = st.topYears[0][1] || 1;
          return `<div class="bar-row">
            <a class="bar-name" href="#/search?year=${year}">${year}</a>
            <span class="bar-val">${count} play${count === 1 ? "" : "s"}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max(5, Math.round((count / max) * 100))}%"></div></div>
          </div>`;
        })
        .join("")
    : "";

  const meta = D.meta || {};

  return `<div class="stat-grid">${cards}</div>

    <section>
      <div class="lib-section-title"><h2>Your top songs</h2></div>
      <div class="panel glass" style="padding:10px 16px">${songRows}</div>
    </section>

    ${yearRows ? `<section><div class="lib-section-title"><h2>Most played years</h2></div><div class="panel glass" style="padding:10px 16px">${yearRows}</div></section>` : ""}

    <section>
      <div class="lib-section-title"><h2>Backup &amp; restore</h2></div>
      <p class="muted" style="font-size:13px;margin:0 0 12px;max-width:52ch">Your library lives on this device. Export a backup before clearing Safari data or switching phones; import it on another device to bring everything along.</p>
      <div class="data-actions">
        <button class="btn btn-ghost btn-sm" data-action="export-data">${icon("download", "sm")} Export backup</button>
        <button class="btn btn-ghost btn-sm" data-action="import-data">${icon("upload", "sm")} Import backup</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden />
      </div>
      <div class="result-summary" style="margin-top:14px">Archive catalog: ${fmtNum(meta.shows)} shows · ${fmtNum(meta.songs)} songs · ${fmtNum(meta.sources)} recordings.</div>
    </section>`;
}

export function libraryHTML(tab) {
  const favShows = store.state.favorites.shows.map((d) => D.byDate.get(d)).filter(Boolean);
  const favSongs = store.state.favorites.songs.map((n) => D.songInfo(n)).filter(Boolean);
  const hist = store.state.history;

  const tabs = [
    ["favorites", "Favorites", "heart", favShows.length + favSongs.length],
    ["playlists", "Playlists", "queue", store.playlists.length],
    ["history", "History", "clock", hist.length],
    ["stats", "Stats", "gauge", null],
  ];
  const segmented = tabs
    .map(
      ([id, label, ic, count]) =>
        `<a href="#/library?tab=${id}" class="${tab === id ? "active" : ""}">${icon(ic, "sm")} ${label}${count != null ? ` <span class="count">${count}</span>` : ""}</a>`
    )
    .join("");

  const body =
    tab === "history"
      ? historyBody(hist)
      : tab === "stats"
        ? statsBody()
        : tab === "playlists"
          ? playlistsBody()
          : favoritesBody(favShows, favSongs);

  return `<div class="view view-library">
    <header class="view-head">
      <h1>Your library</h1>
      <p>Saved shows, songs and every track you've played — kept on this device.</p>
    </header>
    <div class="segmented">${segmented}</div>
    ${body}
  </div>`;
}
