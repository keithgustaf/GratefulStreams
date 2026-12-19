// Persistent local state: favorites, listening history, settings.
// Stored in localStorage so it survives offline and works in iOS standalone mode.

// Kept from the app's original name so existing favorites/history survive the
// rename to Grateful Streams.
const KEY = "the-other-one.v1";
const HISTORY_MAX = 1500;

const DEFAULTS = () => ({
  favorites: { shows: [], songs: [] },
  history: [],
  settings: {
    installDismissed: false,
    hideNonSongs: true,
    visualizer: true,
    volume: 0.85,
  },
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
    this.save();
    this.#emit("favorites", { kind: "import" });
    this.#emit("history", { import: true });
    return { shows: shows.length, songs: favSongs.length, plays: history.length };
  }
}

export const store = new Store();
