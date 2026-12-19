// Persistent local state: favorites, listening history, settings.
// Stored in localStorage so it survives offline and works in iOS standalone mode.

// Kept from the app's original name so existing favorites/history survive the
// rename to Grateful Streams.
const KEY = "the-other-one.v1";
const HISTORY_MAX = 1500;

const DEFAULTS = () => ({
  favorites: { shows: [], songs: [] },
  history: [],
  playlists: [],
  settings: {
    installDismissed: false,
    hideNonSongs: true,
    visualizer: true,
    volume: 0.85,
  },
});

// Stable identity for a track inside a playlist (same recording + file).
export const trackKey = (t) => (t?.identifier && t?.file ? `${t.identifier}|${t.file}` : "");

// Keep only what's needed to replay the track later.
const playlistEntry = (t) => ({
  date: t.date,
  title: t.title,
  venue: t.venue,
  location: t.location || "",
  sourceId: t.sourceId ?? null,
  identifier: t.identifier || "",
  file: t.file || "",
  duration: Number(t.duration) || 0,
  setName: t.setName || "",
});

class Store extends EventTarget {
  constructor() {
    super();
    this.state = this.#load();
    this._saveTimer = null;
  }

  #load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return DEFAULTS();
      const parsed = JSON.parse(raw);
      const base = DEFAULTS();
      return {
        ...base,
        ...parsed,
        favorites: { ...base.favorites, ...(parsed.favorites || {}) },
        settings: { ...base.settings, ...(parsed.settings || {}) },
        history: Array.isArray(parsed.history) ? parsed.history : [],
        playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      };
    } catch {
      return DEFAULTS();
    }
  }

  save() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      try {
        localStorage.setItem(KEY, JSON.stringify(this.state));
      } catch {
        // Quota exceeded: trim history and retry once.
        try {
          this.state.history = this.state.history.slice(0, 300);
          localStorage.setItem(KEY, JSON.stringify(this.state));
        } catch {
          /* give up quietly */
        }
      }
    }, 120);
  }

  #emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent("change", { detail: { type, ...detail } }));
  }

  // ---- favorites -------------------------------------------------------
  isFavShow(date) {
    return this.state.favorites.shows.includes(date);
  }
  toggleFavShow(date) {
    const list = this.state.favorites.shows;
    const i = list.indexOf(date);
    if (i >= 0) list.splice(i, 1);
    else list.unshift(date);
    this.save();
    this.#emit("favorites", { kind: "show", id: date, on: i < 0 });
    return i < 0;
  }

  isFavSong(name) {
    return this.state.favorites.songs.includes(name);
  }
  toggleFavSong(name) {
    const list = this.state.favorites.songs;
    const i = list.indexOf(name);
    if (i >= 0) list.splice(i, 1);
    else list.unshift(name);
    this.save();
    this.#emit("favorites", { kind: "song", id: name, on: i < 0 });
    return i < 0;
  }

  // ---- history ---------------------------------------------------------
  /**
   * Record a track play. Entries:
   * { ts, date, title, venue, location, sourceId, identifier, file, duration, setName, pos }
   */
  addHistory(entry) {
    const last = this.state.history[0];
    if (
      last &&
      last.date === entry.date &&
      last.title === entry.title &&
      last.venue === entry.venue &&
      Date.now() - last.ts < 30000
    ) {
      return;
    }
    this.state.history.unshift({ ...entry, ts: Date.now() });
    if (this.state.history.length > HISTORY_MAX) {
      this.state.history.length = HISTORY_MAX;
    }
    this.save();
    this.#emit("history", { entry });
  }

  clearHistory() {
    this.state.history = [];
    this.save();
    this.#emit("history", { cleared: true });
  }

  // ---- playlists -------------------------------------------------------
  get playlists() {
    return this.state.playlists;
  }
  playlist(id) {
    return this.state.playlists.find((p) => p.id === id) || null;
  }
  createPlaylist(name) {
    const clean = String(name || "").trim().slice(0, 60) || "Untitled playlist";
    const pl = {
      id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: clean,
      created: Date.now(),
      tracks: [],
    };
    this.state.playlists.unshift(pl);
    this.save();
    this.#emit("playlists", { kind: "create", id: pl.id });
    return pl;
  }
  renamePlaylist(id, name) {
    const pl = this.playlist(id);
    const clean = String(name || "").trim().slice(0, 60);
    if (!pl || !clean) return false;
    pl.name = clean;
    this.save();
    this.#emit("playlists", { kind: "rename", id });
    return true;
  }
  deletePlaylist(id) {
    const i = this.state.playlists.findIndex((p) => p.id === id);
    if (i < 0) return false;
    this.state.playlists.splice(i, 1);
    this.save();
    this.#emit("playlists", { kind: "delete", id });
    return true;
  }
  addToPlaylist(id, tracks) {
    const pl = this.playlist(id);
    if (!pl) return 0;
    const have = new Set(pl.tracks.map(trackKey));
    let added = 0;
    for (const t of tracks || []) {
      const key = trackKey(t);
      if (!key || have.has(key)) continue;
      have.add(key);
      pl.tracks.push(playlistEntry(t));
      added++;
    }
    if (added) {
      this.save();
      this.#emit("playlists", { kind: "add", id, added });
    }
    return added;
  }
  removeFromPlaylist(id, key) {
    const pl = this.playlist(id);
    if (!pl) return false;
    const i = pl.tracks.findIndex((t) => trackKey(t) === key);
    if (i < 0) return false;
    pl.tracks.splice(i, 1);
    this.save();
    this.#emit("playlists", { kind: "remove", id });
    return true;
  }

  // ---- settings --------------------------------------------------------
  setting(key) {
    return this.state.settings[key];
  }
  setSetting(key, value) {
    this.state.settings[key] = value;
    this.save();
    this.#emit("settings", { key, value });
  }

  // ---- derived ---------------------------------------------------------
  stats() {
    const h = this.state.history;
    const songs = new Map();
    const shows = new Set();
    const years = new Map();
    let seconds = 0;
    for (const e of h) {
      songs.set(e.title, (songs.get(e.title) || 0) + 1);
      shows.add(e.date);
      const y = e.date.slice(0, 4);
      years.set(y, (years.get(y) || 0) + 1);
      seconds += Number(e.duration) || 0;
    }
    return {
      plays: h.length,
      seconds,
      uniqueSongs: songs.size,
      uniqueShows: shows.size,
      topSongs: [...songs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
      topYears: [...years.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
      lastPlayed: h[0]?.ts || null,
    };
  }

  exportJSON() {
    return JSON.stringify(
      {
        app: "grateful-streams",
        exported: new Date().toISOString(),
        favorites: this.state.favorites,
        history: this.state.history,
        playlists: this.state.playlists,
        settings: this.state.settings,
      },
      null,
      2
    );
  }

  importJSON(text) {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object") throw new Error("Invalid file");
    const incoming = {
      favorites: {
        shows: Array.isArray(data.favorites?.shows) ? data.favorites.shows : [],
        songs: Array.isArray(data.favorites?.songs) ? data.favorites.songs : [],
      },
      history: Array.isArray(data.history) ? data.history.slice(0, HISTORY_MAX) : [],
    };
    // Merge: union favorites, combine history without duplicates.
    const shows = [...new Set([...this.state.favorites.shows, ...incoming.favorites.shows])];
    const favSongs = [...new Set([...this.state.favorites.songs, ...incoming.favorites.songs])];
    const seen = new Set();
    const history = [...this.state.history, ...incoming.history]
      .filter((e) => {
        if (!e || !e.ts) return false;
        const k = `${e.ts}|${e.date}|${e.title}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => b.ts - a.ts)
      .slice(0, HISTORY_MAX);
    this.state.favorites = { shows, songs: favSongs };
    this.state.history = history;

    // Merge playlists by id, unioning their tracks.
    let playlistCount = 0;
    if (Array.isArray(data.playlists)) {
      for (const inc of data.playlists) {
        if (!inc || typeof inc !== "object" || !Array.isArray(inc.tracks)) continue;
        let pl = inc.id ? this.playlist(inc.id) : null;
        if (!pl) {
          pl = {
            id: inc.id || `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            name: String(inc.name || "Imported playlist").slice(0, 60),
            created: Number(inc.created) || Date.now(),
            tracks: [],
          };
          this.state.playlists.push(pl);
        }
        const have = new Set(pl.tracks.map(trackKey));
        for (const t of inc.tracks) {
          const key = trackKey(t);
          if (!key || have.has(key)) continue;
          have.add(key);
          pl.tracks.push(t);
        }
        playlistCount++;
      }
    }

    this.save();
    this.#emit("favorites", { kind: "import" });
    this.#emit("history", { import: true });
    this.#emit("playlists", { kind: "import" });
    return { shows: shows.length, songs: favSongs.length, plays: history.length, playlists: playlistCount };
  }
}

export const store = new Store();
