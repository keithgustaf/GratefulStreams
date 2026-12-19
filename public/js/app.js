// Grateful Streams — Grateful Dead live archive player.
// Router, actions, playback orchestration and bootstrap.

import { icon } from "./icons.js";
import { store } from "./store.js";
import { player } from "./player.js";
import { startStarfield } from "./visualizer.js";
import * as D from "./data.js";
import {
  e,
  toast,
  loadingHTML,
  errorHTML,
  notFoundHTML,
  isStandalone,
  isIOS,
} from "./ui.js";
import { homeHTML, browseHTML, libraryHTML, playlistHTML } from "./views.js";
import { initSearchState, searchPageHTML, resultsHTML, syncSearchTabs } from "./searchview.js";
import { showSkeletonHTML, showHTML, songHTML } from "./showview.js";
import { NowPlayingUI, paintRange } from "./np.js";

const view = document.getElementById("view");
const overlay = document.getElementById("overlay");
const playerbar = document.getElementById("playerbar");

const np = new NowPlayingUI({ overlay, playerbar, player });

// ------------------------------------------------------------ runtime state
let activeShow = null; // { detail, source, sets, tracks, date }
const showSourceChoice = new Map();
let searchState = null;
let searchResults = { shows: [], songs: [] };
let searchTimer = null;
let renderToken = 0;
let modalOpen = false;
let sleepStep = 0;
const SLEEP_STEPS = [0, 15, 30, 45, 60, 90];

// ------------------------------------------------------------ router

function parseRoute() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs = ""] = raw.split("?");
  const parts = path
    .split("/")
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });
  return { parts, params: new URLSearchParams(qs) };
}

function setActiveTab(first) {
  const map = { "": "home", home: "home", search: "search", browse: "browse", library: "library" };
  const tab = map[first ?? ""] || "";
  document.querySelectorAll("#tabbar a").forEach((a) => {
    a.classList.toggle("active", a.dataset.tab === tab);
  });
}

function closeModal() {
  if (!modalOpen) return;
  modalOpen = false;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML = "";
}

function openModal(html) {
  if (np.isOpen) np.close();
  overlay.innerHTML = `<div class="backdrop" data-action="close-modal"></div><div class="modal-wrap" role="dialog" aria-modal="true"><div class="modal">${html}</div></div>`;
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  modalOpen = true;
}

async function route() {
  if (np.isOpen) np.close();
  if (modalOpen) closeModal();

  const token = ++renderToken;
  const { parts, params } = parseRoute();
  setActiveTab(parts[0]);
  window.scrollTo(0, 0);

  try {
    switch (parts[0] || "home") {
      case "home":
        view.innerHTML = homeHTML();
        break;
      case "search":
        searchRoute(params);
        break;
      case "browse":
        view.innerHTML = browseHTML();
        break;
      case "library": {
        const tab = ["favorites", "playlists", "history", "stats"].includes(params.get("tab"))
          ? params.get("tab")
          : "favorites";
        view.innerHTML = libraryHTML(tab);
        break;
      }
      case "playlist": {
        const html = playlistHTML(parts[1] || "");
        view.innerHTML = html || notFoundHTML();
        break;
      }
      case "show":
        await showRoute(parts[1], token);
        break;
      case "song":
        songRoute(parts.slice(1).join("/"));
        break;
      default:
        view.innerHTML = notFoundHTML();
    }
  } catch (err) {
    console.error(err);
    if (token === renderToken) {
      view.innerHTML = errorHTML(err?.message || "Unexpected error");
    }
  }
}

// ------------------------------------------------------------ show + song routes

async function showRoute(date, token) {
  if (!date || !D.byDate.has(date)) {
    view.innerHTML = notFoundHTML();
    return;
  }
  view.innerHTML = showSkeletonHTML(D.byDate.get(date));
  let detail;
  try {
    detail = await D.getShow(date);
  } catch (err) {
    console.error(err);
    if (token === renderToken) {
      view.innerHTML = errorHTML(
        "Couldn't load this show. It may not be saved on this device yet — connect to the internet and try again."
      );
    }
    return;
  }
  if (token !== renderToken) return;
  await renderShow(detail, { keepScroll: false, token });
}

async function renderShow(detail, { keepScroll = false, token = renderToken } = {}) {
  const date = detail.date;
  const chosenId = showSourceChoice.get(date) ?? detail.setSourceId;
  let resolved;
  try {
    resolved = await D.resolveSource(detail, chosenId);
  } catch (err) {
    console.warn("source fetch failed", err);
    resolved = {
      sets: detail.sets,
      source: detail.sources.find((s) => s.id === detail.setSourceId) || detail.sources[0] || null,
    };
    toast("Couldn't reach that recording — using the default source", "info");
  }
  if (token !== renderToken) return;
  if (!resolved.source) {
    resolved = { sets: [], source: null };
  }
  const tracks = D.makeTracks(detail, resolved.source, resolved.sets, {
    hideJunk: !!store.setting("hideNonSongs"),
  });
  activeShow = { detail, source: resolved.source, sets: resolved.sets, tracks, date };
  const y = keepScroll ? window.scrollY : 0;
  view.innerHTML = showHTML(detail, activeShow);
  if (keepScroll) window.scrollTo(0, y);
  else window.scrollTo(0, 0);
  updateTrackHighlight();
}

async function rerenderShow(date) {
  const token = renderToken;
  let detail;
  try {
    detail = await D.getShow(date);
  } catch {
    return;
  }
  if (token !== renderToken) return;
  await renderShow(detail, { keepScroll: true, token });
}

function songRoute(name) {
  const info = D.songInfo(name);
  if (!info) {
    view.innerHTML = notFoundHTML();
    return;
  }
  view.innerHTML = songHTML(info);
}

// ------------------------------------------------------------ search

function searchRoute(params) {
  searchState = initSearchState(params);
  searchResults = { shows: [], songs: [] };
  view.innerHTML = searchPageHTML(searchState);
  runSearch();
}

function syncSearchURL() {
  const s = searchState;
  if (!s) return;
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  if (s.year) p.set("year", s.year);
  if (s.minRating) p.set("min", s.minRating);
  if (s.sbd) p.set("sbd", "1");
  if (s.region) p.set("region", s.region);
  if (s.country) p.set("country", s.country);
  if (s.sort && s.sort !== "rating") p.set("sort", s.sort);
  if (s.tab === "songs") p.set("tab", "songs");
  const hash = "#/search" + (p.toString() ? "?" + p.toString() : "");
  if (location.hash !== hash) history.replaceState(null, "", hash);
}

function runSearch() {
  const s = searchState;
  if (!s) return;
  const isDecade = /s$/.test(s.year);
  const shows = D.searchShows({
    q: s.q,
    year: isDecade ? "" : s.year,
    decade: isDecade ? s.year : "",
    minRating: s.minRating || 0,
    sbd: s.sbd,
    sort: s.sort,
    region: s.region,
    country: s.country,
    isFav: (d) => store.isFavShow(d),
  });
  searchResults = {
    shows,
    songs: s.q.trim() ? D.searchSongs(s.q, 300) : [],
  };
  syncSearchTabs(s, searchResults);
  const box = document.getElementById("search-results");
  if (box) box.innerHTML = resultsHTML(s, searchResults);
  syncSearchURL();
}

function renderSearchPage() {
  if (!searchState) return;
  view.innerHTML = searchPageHTML(searchState);
  runSearch();
}

// ------------------------------------------------------------ playback orchestration

async function loadPlayable(date, sourceId) {
  const detail = await D.getShow(date);
  const srcId = sourceId ?? showSourceChoice.get(date) ?? detail.setSourceId;
  const { sets, source } = await D.resolveSource(detail, srcId);
  if (!source) throw new Error("No recordings available for this show.");
  const tracks = D.makeTracks(detail, source, sets, {
    hideJunk: !!store.setting("hideNonSongs"),
  });
  return { detail, source, sets, tracks };
}

async function playShow(date, opts = {}) {
  const { startIndex = 0, shuffle = false, sourceId = null, addToQueue = false, songName = null } = opts;
  try {
    const ctx = await loadPlayable(date, sourceId);
    if (!ctx.tracks.length) throw new Error("No playable tracks in this set.");
    if (addToQueue) {
      const n = player.addToQueue(ctx.tracks);
      toast(`Added ${n} track${n === 1 ? "" : "s"} to the queue`, "queue");
      return;
    }
    let idx = startIndex;
    if (songName) {
      const target = D.normalize(songName);
      const found = ctx.tracks.findIndex((t) =>
        D.songsInTitle(t.rawTitle || t.title).some((p) => D.normalize(p) === target)
      );
      if (found >= 0) idx = found;
    }
    if (idx < 0 || idx >= ctx.tracks.length) idx = 0;
    player.setShuffle(!!shuffle);
    const ok = player.playQueue(ctx.tracks, idx, {
      label: "Show · " + D.fullDate(date),
      date,
    });
    if (!ok) throw new Error("Nothing to play.");
  } catch (err) {
    console.error(err);
    toast(err?.message || "Couldn't start playback", "info");
  }
}

async function playSong(name, { random = true } = {}) {
  const info = D.songInfo(name);
  if (!info || !info.performances.length) {
    toast("No performances found for that song", "info");
    return;
  }
  const perf = random
    ? info.performances[Math.floor(Math.random() * info.performances.length)]
    : info.performances[0];
  await playShow(perf.date, { songName: name });
}

async function replayHistory(index) {
  const h = store.state.history[index];
  if (!h) return;
  try {
    const detail = await D.getShow(h.date);
    const srcId = h.sourceId ?? detail.setSourceId;
    let resolved;
    try {
      resolved = await D.resolveSource(detail, srcId);
    } catch {
      resolved = {
        sets: detail.sets,
        source: detail.sources.find((s) => s.id === detail.setSourceId) || detail.sources[0],
      };
    }
    if (!resolved.source) throw new Error("No recording available.");
    let tracks = D.makeTracks(detail, resolved.source, resolved.sets, {
      hideJunk: !!store.setting("hideNonSongs"),
    });
    let idx = tracks.findIndex((t) => t.file === h.file);
    if (idx < 0) {
      tracks = D.makeTracks(detail, resolved.source, resolved.sets, { hideJunk: false });
      idx = tracks.findIndex((t) => t.file === h.file);
    }
    if (idx < 0) idx = 0;
    player.setShuffle(false);
    player.playQueue(tracks, idx, { label: "Show · " + D.fullDate(h.date), date: h.date });
  } catch (err) {
    console.error(err);
    toast("Couldn't replay that track — try opening the show instead.", "info");
  }
}

// ------------------------------------------------------------ playlists

let pendingPlaylistTracks = [];

function playlistTracks(pl) {
  return pl.tracks
    .map((t) => ({
      uid: `pl|${t.identifier}|${t.file}`,
      url: D.audioUrl(t.identifier, t.file),
      title: t.title,
      rawTitle: t.title,
      date: t.date,
      venue: t.venue,
      location: t.location || "",
      duration: Number(t.duration) || 0,
      file: t.file,
      identifier: t.identifier,
      sourceId: t.sourceId,
      sourceLabel: "",
      setName: t.setName || "Set",
      showDate: t.date,
    }))
    .filter((t) => t.url);
}

function playPlaylist(id, { startIndex = 0, shuffle = false } = {}) {
  const pl = store.playlist(id);
  if (!pl) return;
  const tracks = playlistTracks(pl);
  if (!tracks.length) {
    toast("This playlist is empty", "info");
    return;
  }
  player.setShuffle(!!shuffle);
  const idx = Math.max(0, Math.min(startIndex, tracks.length - 1));
  if (player.playQueue(tracks, idx, { label: "Playlist · " + pl.name })) {
    toast(`Playing ${pl.name}`, "play");
  }
}

function openAddToPlaylist(tracks) {
  const list = (tracks || []).filter((t) => t?.identifier && t?.file);
  if (!list.length) return;
  pendingPlaylistTracks = list;
  const pls = store.playlists;
  const rows = pls.length
    ? pls
        .map(
          (pl) => `<button class="q-row" data-action="playlist-add-to" data-id="${e(pl.id)}">
            <span class="q-idx">${icon("queue", "xs")}</span>
            <span class="q-main">
              <span class="q-title">${e(pl.name)}</span>
              <span class="q-sub">${pl.tracks.length} track${pl.tracks.length === 1 ? "" : "s"}</span>
            </span>
            ${icon("plus", "xs")}
          </button>`
        )
        .join("")
    : `<div class="result-summary">No playlists yet — name one below.</div>`;
  openModal(`<button class="icon-btn modal-x" data-action="close-modal" aria-label="Close">${icon("x", "sm")}</button>
    <div class="eyebrow">Playlist</div>
    <h2>Add ${list.length === 1 ? e(list[0].title) : `${list.length} tracks`}</h2>
    <div class="pl-pick-list">${rows}</div>
    <div class="pl-new-row">
      <input id="new-playlist-name" placeholder="New playlist name" maxlength="60" autocomplete="off" />
      <button class="btn btn-primary btn-sm" data-action="playlist-create-add">Create</button>
    </div>`);
  setTimeout(() => document.getElementById("new-playlist-name")?.focus(), 60);
}

function openPlaylistNameModal({ id = null } = {}) {
  const pl = id ? store.playlist(id) : null;
  openModal(`<button class="icon-btn modal-x" data-action="close-modal" aria-label="Close">${icon("x", "sm")}</button>
    <div class="eyebrow">${pl ? "Rename" : "New"} playlist</div>
    <h2>${pl ? "Rename playlist" : "Name your playlist"}</h2>
    <input class="pl-input" id="playlist-name-input" placeholder="e.g. Dark Star voyages" maxlength="60" autocomplete="off" value="${pl ? e(pl.name) : ""}" />
    <div class="modal-actions">
      <button class="btn btn-ghost btn-sm" data-action="close-modal">Cancel</button>
      <button class="btn btn-primary btn-sm" data-action="playlist-name-save" data-id="${pl ? e(pl.id) : ""}">${pl ? "Save" : "Create"}</button>
    </div>`);
  setTimeout(() => document.getElementById("playlist-name-input")?.focus(), 60);
}

function trip() {
  const pool = D.shows.filter((s) => s.rating >= 8.9 && s.sourceCount >= 4);
  const show = D.pickRandom(1, pool.length ? pool : D.shows);
  if (!show) return;
  toast("Taking a trip to " + D.fullDate(show.date), "sparkles");
  location.hash = "#/show/" + show.date;
  playShow(show.date);
}

// ------------------------------------------------------------ UI sync helpers

function updateTrackHighlight() {
  const cur = player.track;
  document.querySelectorAll(".track[data-uid]").forEach((el) => {
    const on = !!cur && el.dataset.uid === cur.uid;
    el.classList.toggle("active", on);
    const ic = el.querySelector(".track-play");
    if (ic) ic.innerHTML = icon(on && player.playing ? "pause" : "play");
  });
}

function syncFavs(kind, id) {
  if (kind === "show") {
    document.querySelectorAll("[data-fav-show]").forEach((btn) => {
      if (btn.dataset.favShow !== id) return;
      const on = store.isFavShow(id);
      btn.classList.toggle("heart-on", on);
      btn.innerHTML = icon(on ? "heartFill" : "heart");
    });
  } else if (kind === "song") {
    document.querySelectorAll("[data-fav-song]").forEach((btn) => {
      if (btn.dataset.favSong !== id) return;
      const on = store.isFavSong(id);
      btn.classList.toggle("gold", on);
      btn.innerHTML = icon(on ? "heartFill" : "heart");
    });
  }
  if (np.isOpen) np.updateControls();
}

function openInstallModal() {
  const standalone = isStandalone();
  let body;
  if (standalone) {
    body = `<p>You're all set — Grateful Streams is running as an installed app. Your favorites and listening history live on this device.</p>`;
  } else if (isIOS()) {
    body = `<ol>
        <li>Open this page in <b>Safari</b>.</li>
        <li>Tap the <b>Share</b> button <span class="share-demo">${icon("share", "xs")} Share</span> in the toolbar, then scroll down.</li>
        <li>Choose <b>Add to Home Screen</b> and tap <b>Add</b>.</li>
      </ol>
      <p>It opens full-screen like a native app. The catalog is saved on first launch; audio streams whenever you're online.</p>`;
  } else {
    body = `<ol>
        <li>On <b>iPhone / iPad</b>: open in <b>Safari</b> → <b>Share</b> → <b>Add to Home Screen</b>.</li>
        <li>On <b>Android</b>: browser menu → <b>Install app</b> or <b>Add to Home Screen</b>.</li>
        <li>On <b>desktop</b>: click the install icon in the address bar, or use the browser menu.</li>
      </ol>
      <p>Once installed it opens full-screen and browses offline — audio needs a connection.</p>`;
  }
  openModal(`<button class="icon-btn modal-x" data-action="close-modal" aria-label="Close">${icon("x", "sm")}</button>
    <div class="eyebrow">Install</div>
    <h2>Keep it in your pocket</h2>
    ${body}
    <div class="modal-actions"><button class="btn btn-primary btn-sm" data-action="close-modal">${standalone ? "Nice" : "Got it"}</button></div>`);
}

function confirmClearHistory() {
  openModal(`<button class="icon-btn modal-x" data-action="close-modal" aria-label="Close">${icon("x", "sm")}</button>
    <h2>Clear your history?</h2>
    <p>This removes all ${store.state.history.length} logged plays from this device. Your favorites stay put.</p>
    <div class="modal-actions">
      <button class="btn btn-ghost btn-sm" data-action="close-modal">Cancel</button>
      <button class="btn btn-primary btn-sm" data-action="confirm-clear-history">${icon("trash", "sm")} Clear history</button>
    </div>`);
}

function exportData() {
  const blob = new Blob([store.exportJSON()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `grateful-streams-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast("Backup exported", "download");
}

async function handleImport(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const res = store.importJSON(text);
    toast(`Imported ${res.shows} shows, ${res.songs} songs, ${res.plays} plays`, "check");
    route();
  } catch (err) {
    console.error(err);
    toast("That file doesn't look like a backup", "info");
  }
  const inp = document.getElementById("import-file");
  if (inp) inp.value = "";
}

// ------------------------------------------------------------ events

store.addEventListener("change", (ev) => {
  const d = ev.detail;
  if (d.type === "favorites") {
    if (d.kind === "show") {
      toast(d.on ? "Show added to favorites" : "Show removed from favorites", d.on ? "heartFill" : "heart");
      syncFavs("show", d.id);
    } else if (d.kind === "song") {
      toast(d.on ? "Song added to favorites" : "Song removed from favorites", d.on ? "heartFill" : "heart");
      syncFavs("song", d.id);
    }
    // Keep the Library favorites tab in sync when hearts change while it's open.
    const { parts, params } = parseRoute();
    if (parts[0] === "library" && (params.get("tab") || "favorites") === "favorites") {
      const y = window.scrollY;
      view.innerHTML = libraryHTML("favorites");
      window.scrollTo(0, y);
    }
  }
});

player.addEventListener("state", () => {
  np.updateControls();
  updateTrackHighlight();
});
player.addEventListener("time", () => np.updateTime());
player.addEventListener("track", () => {
  np.trackChanged();
  updateTrackHighlight();
});
player.addEventListener("queue", () => np.updateControls());
player.addEventListener("error", (ev) => {
  if (ev.detail?.message) toast(ev.detail.message, "info");
});
player.addEventListener("sleep", (ev) => {
  if (ev.detail?.done) toast("Sleep timer ended playback", "moon");
  np.updateControls();
});

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  try {
    switch (action) {
      case "toggle":
        player.toggle();
        break;
      case "next":
        player.next();
        break;
      case "prev":
        player.prev();
        break;
      case "shuffle":
        player.setShuffle(!player.shuffle);
        break;
      case "repeat":
        player.cycleRepeat();
        break;
      case "open-player":
        np.open();
        break;
      case "close-player":
        np.close();
        break;
      case "close-modal":
        closeModal();
        break;
      case "scroll-queue":
        document.getElementById("np-queue")?.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      case "queue-jump": {
        const i = Number(el.dataset.index);
        if (Number.isFinite(i)) player.jumpToQueue(i);
        break;
      }
      case "play-show":
        await playShow(el.dataset.date);
        break;
      case "shuffle-show":
        await playShow(el.dataset.date, { shuffle: true });
        break;
      case "queue-show":
        await playShow(el.dataset.date, { addToQueue: true });
        break;
      case "play-track": {
        const i = Number(el.dataset.index);
        if (
          activeShow &&
          Number.isFinite(i) &&
          i >= 0 &&
          i < activeShow.tracks.length &&
          el.dataset.uid &&
          activeShow.tracks[i].uid === el.dataset.uid
        ) {
          player.setShuffle(false);
          player.playQueue(activeShow.tracks, i, {
            label: "Show · " + D.fullDate(activeShow.date),
            date: activeShow.date,
          });
        }
        break;
      }
      case "select-source": {
        const id = Number(el.dataset.id);
        showSourceChoice.set(el.dataset.date, id);
        await rerenderShow(el.dataset.date);
        break;
      }
      case "toggle-fav-show":
        store.toggleFavShow(el.dataset.date);
        break;
      case "toggle-fav-song":
        store.toggleFavSong(el.dataset.name);
        break;
      case "play-song":
        await playSong(el.dataset.name, { random: true });
        break;
      case "play-song-first":
        await playSong(el.dataset.name, { random: false });
        break;
      case "play-song-at":
        await playShow(el.dataset.date, { songName: el.dataset.name });
        break;
      case "replay-history":
        await replayHistory(Number(el.dataset.index));
        break;
      case "new-playlist":
        openPlaylistNameModal();
        break;
      case "playlist-name-save": {
        const name = document.getElementById("playlist-name-input")?.value?.trim();
        if (!name) {
          toast("Give the playlist a name", "info");
          break;
        }
        const id = el.dataset.id;
        if (id) {
          store.renamePlaylist(id, name);
          closeModal();
          toast("Playlist renamed", "check");
          route();
        } else {
          const pl = store.createPlaylist(name);
          closeModal();
          toast("Playlist created", "check");
          location.hash = `#/playlist/${encodeURIComponent(pl.id)}`;
        }
        break;
      }
      case "add-to-playlist": {
        let tracks = [];
        if (el.dataset.scope === "np") {
          tracks = player.track ? [player.track] : [];
        } else if (el.dataset.index != null && activeShow) {
          const t = activeShow.tracks[Number(el.dataset.index)];
          if (t) tracks = [t];
        }
        openAddToPlaylist(tracks);
        break;
      }
      case "add-show-to-playlist": {
        const date = el.dataset.date;
        if (activeShow && activeShow.date === date) {
          openAddToPlaylist(activeShow.tracks);
        } else if (date) {
          loadPlayable(date)
            .then((ctx) => openAddToPlaylist(ctx.tracks))
            .catch(() => toast("Couldn't load that show", "info"));
        }
        break;
      }
      case "playlist-add-to": {
        const n = store.addToPlaylist(el.dataset.id, pendingPlaylistTracks);
        pendingPlaylistTracks = [];
        closeModal();
        toast(n ? `Added ${n} track${n === 1 ? "" : "s"} to playlist` : "Already in that playlist", n ? "check" : "info");
        break;
      }
      case "playlist-create-add": {
        const name = document.getElementById("new-playlist-name")?.value?.trim();
        if (!name) {
          toast("Give the playlist a name", "info");
          break;
        }
        const pl = store.createPlaylist(name);
        const n = store.addToPlaylist(pl.id, pendingPlaylistTracks);
        pendingPlaylistTracks = [];
        closeModal();
        toast(`Created “${pl.name}” with ${n} track${n === 1 ? "" : "s"}`, "check");
        break;
      }
      case "playlist-play": {
        const i = el.dataset.index != null ? Number(el.dataset.index) : 0;
        playPlaylist(el.dataset.id, { startIndex: i });
        break;
      }
      case "playlist-shuffle":
        playPlaylist(el.dataset.id, { shuffle: true });
        break;
      case "playlist-remove": {
        const id = el.dataset.id;
        store.removeFromPlaylist(id, el.dataset.key);
        const y = window.scrollY;
        const html = playlistHTML(id);
        if (html) {
          view.innerHTML = html;
          window.scrollTo(0, y);
        }
        toast("Removed from playlist", "trash");
        break;
      }
      case "playlist-rename":
        openPlaylistNameModal({ id: el.dataset.id });
        break;
      case "playlist-delete": {
        const pl = store.playlist(el.dataset.id);
        if (!pl) break;
        openModal(`<button class="icon-btn modal-x" data-action="close-modal" aria-label="Close">${icon("x", "sm")}</button>
          <h2>Delete “${e(pl.name)}”?</h2>
          <p>This removes the playlist and its ${pl.tracks.length} track${pl.tracks.length === 1 ? "" : "s"} from this device. The shows and songs stay in the archive.</p>
          <div class="modal-actions">
            <button class="btn btn-ghost btn-sm" data-action="close-modal">Cancel</button>
            <button class="btn btn-primary btn-sm" data-action="playlist-delete-confirm" data-id="${e(pl.id)}">${icon("trash", "sm")} Delete</button>
          </div>`);
        break;
      }
      case "playlist-delete-confirm": {
        store.deletePlaylist(el.dataset.id);
        closeModal();
        toast("Playlist deleted", "trash");
        location.hash = "#/library?tab=playlists";
        break;
      }
      case "clear-history":
        confirmClearHistory();
        break;
      case "confirm-clear-history":
        store.clearHistory();
        closeModal();
        toast("Listening history cleared", "trash");
        if (location.hash.startsWith("#/library")) route();
        break;
      case "clear-filters": {
        if (!searchState) break;
        searchState.year = "";
        searchState.minRating = "";
        searchState.sbd = false;
        searchState.region = "";
        searchState.country = "";
        searchState.limit = 40;
        const y = window.scrollY;
        renderSearchPage();
        window.scrollTo(0, y);
        break;
      }
      case "clear-search": {
        if (!searchState) break;
        searchState.q = "";
        searchState.limit = 40;
        const inp = document.getElementById("search-input");
        if (inp) {
          inp.value = "";
          inp.focus();
        }
        const clr = document.getElementById("search-clear");
        if (clr) clr.hidden = true;
        runSearch();
        break;
      }
      case "quick-search": {
        if (!searchState) break;
        searchState.q = el.dataset.q || "";
        searchState.tab = "shows";
        searchState.year = "";
        searchState.minRating = "";
        searchState.sbd = false;
        searchState.region = "";
        searchState.country = "";
        searchState.limit = 40;
        renderSearchPage();
        break;
      }
      case "search-tab": {
        if (!searchState) break;
        searchState.tab = el.dataset.tab === "songs" ? "songs" : "shows";
        syncSearchTabs(searchState, searchResults);
        const box = document.getElementById("search-results");
        if (box) box.innerHTML = resultsHTML(searchState, searchResults);
        syncSearchURL();
        break;
      }
      case "more-results": {
        if (!searchState) break;
        searchState.limit += 60;
        const box = document.getElementById("search-results");
        if (box) box.innerHTML = resultsHTML(searchState, searchResults);
        break;
      }
      case "take-a-trip":
        trip();
        break;
      case "open-install":
        openInstallModal();
        break;
      case "dismiss-install":
        store.setSetting("installDismissed", true);
        document.querySelector(".install-banner")?.remove();
        break;
      case "back":
        if (history.length > 1) history.back();
        else location.hash = "#/";
        break;
      case "reload":
        route();
        break;
      case "export-data":
        exportData();
        break;
      case "import-data":
        document.getElementById("import-file")?.click();
        break;
      case "cycle-sleep": {
        sleepStep = (sleepStep + 1) % SLEEP_STEPS.length;
        const mins = SLEEP_STEPS[sleepStep];
        player.setSleep(mins);
        toast(mins ? `Sleep timer set for ${mins} minutes` : "Sleep timer off", "moon");
        np.updateControls();
        break;
      }
      case "toggle-viz": {
        const on = !store.setting("visualizer");
        store.setSetting("visualizer", on);
        if (np.isOpen) {
          np.startViz();
          np.updateControls();
        }
        break;
      }
      default:
        break;
    }
  } catch (err) {
    console.error(err);
    toast("Something went wrong — try again.", "info");
  }
});

document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.id === "search-input") {
    if (!searchState) return;
    searchState.q = el.value;
    const clr = document.getElementById("search-clear");
    if (clr) clr.hidden = !el.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (!searchState) return;
      searchState.limit = 40;
      runSearch();
    }, 130);
  } else if (el.id === "np-seek") {
    if (np.isOpen) {
      np.beginScrub();
      np.previewScrub(Number(el.value) / 1000);
    }
  } else if (el.id === "np-volume") {
    const v = Number(el.value);
    paintRange(el, v);
    player.setVolume(v);
  }
});

document.addEventListener("change", (ev) => {
  const el = ev.target;
  const y = window.scrollY;
  switch (el.id) {
    case "f-year":
      if (searchState) {
        searchState.year = el.value;
        searchState.limit = 40;
        renderSearchPage();
        window.scrollTo(0, y);
      }
      break;
    case "f-rating":
      if (searchState) {
        searchState.minRating = el.value;
        searchState.limit = 40;
        renderSearchPage();
        window.scrollTo(0, y);
      }
      break;
    case "f-sort":
      if (searchState) {
        searchState.sort = el.value;
        searchState.limit = 40;
        const box = document.getElementById("search-results");
        runSearch();
        if (box) box.innerHTML = resultsHTML(searchState, searchResults);
      }
      break;
    case "f-sbd":
      if (searchState) {
        searchState.sbd = el.checked;
        searchState.limit = 40;
        renderSearchPage();
        window.scrollTo(0, y);
      }
      break;
    case "hide-junk":
      store.setSetting("hideNonSongs", el.checked);
      if (activeShow?.date) rerenderShow(activeShow.date);
      break;
    case "np-seek":
      if (np.isOpen) np.endScrub(Number(el.value) / 1000);
      break;
    case "import-file":
      handleImport(el.files?.[0]);
      break;
    default:
      break;
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    if (np.isOpen) np.close();
    else if (modalOpen) closeModal();
    return;
  }
  const tag = (ev.target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    if (ev.key === "Enter" && ev.target.id === "search-input") {
      ev.preventDefault();
      clearTimeout(searchTimer);
      if (searchState) {
        searchState.limit = 40;
        runSearch();
      }
    } else if (ev.key === "Enter" && ev.target.id === "playlist-name-input") {
      ev.preventDefault();
      document.querySelector('[data-action="playlist-name-save"]')?.click();
    } else if (ev.key === "Enter" && ev.target.id === "new-playlist-name") {
      ev.preventDefault();
      document.querySelector('[data-action="playlist-create-add"]')?.click();
    }
    return;
  }
  if (ev.target !== document.body) return;
  if (ev.key === " " && player.hasQueue) {
    ev.preventDefault();
    player.toggle();
  } else if (ev.key === "ArrowRight" && ev.altKey) {
    player.next();
  } else if (ev.key === "ArrowLeft" && ev.altKey) {
    player.prev();
  }
});

window.addEventListener("hashchange", route);

// ------------------------------------------------------------ boot

function fillStaticUI() {
  document.querySelectorAll("#tabbar [data-icon]").forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
  const pbToggle = document.getElementById("pb-toggle");
  if (pbToggle) pbToggle.innerHTML = icon("play");
  const pbNext = playerbar.querySelector('[data-action="next"]');
  if (pbNext) pbNext.innerHTML = icon("skipFwd");
  np.updateBar();
}

async function boot() {
  fillStaticUI();
  startStarfield(document.getElementById("stars"));
  view.innerHTML = loadingHTML("Loading the archive…");
  try {
    await D.loadData();
  } catch (err) {
    console.error(err);
    view.innerHTML = errorHTML(
      "Couldn't load the show catalog. Serve this folder over HTTP(S) (see the README) and try again."
    );
    return;
  }
  await route();
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  }
}

boot();
