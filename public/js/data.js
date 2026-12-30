// Catalog, search, setlist helpers and data access.

const API = "https://api.relisten.net/api/v2/artists/grateful-dead";
const DAY = 86400000;

export let meta = null;
/** @type {Array} normalized show summaries, chronological */
export let shows = [];
export const byDate = new Map();
export const byYear = new Map();
let songMap = new Map(); // lower-name -> { name, plays: [[date, setIdx, trackIdx]] }
let showDetailCache = new Map();
const fullShowCache = new Map();
const haystacks = new Map();

// ---------------------------------------------------------------- formatting

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function fullDate(date) {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
export function shortDate(date) {
  const [, m, d] = date.split("-").map(Number);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}`;
}
export function weekday(date) {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
export function yearOf(date) {
  return date.slice(0, 4);
}
export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
export function fmtDuration(sec) {
  sec = Math.round(Number(sec) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}
export function relTime(ts) {
  const diff = Date.now() - ts;
  if (diff < 45000) return "just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 2 * DAY) return "yesterday";
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
}
export function ratingText(r) {
  return r ? Number(r).toFixed(1) : "—";
}

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalize(s) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ---------------------------------------------------------------- track titles

const SEGUE_RE = /\s*(?:-{0,2}>|→|›)\s*/;
const TRAILING_SEGUE_RE = /\s*(?:-{0,2}>|→|›)\s*$/;
const NON_SONG_RE =
  /^(tuning|dead air|take a step back|encore break|set break|crowd|banter|introduction|intro|announcement|radio advert|station id|check|test|jam|drums?|space|drums?\s*\/\s*space|space\s*\/\s*drums?|)$/i;

/** Clean a raw track title for display (track numbers, show ids, arrows). */
export function cleanTrackTitle(raw) {
  let s = String(raw ?? "").replace(/\s+/g, " ").trim();
  s = s.replace(/^\(x\)\s*/i, "");
  s = s.replace(/^[/.]+\s*/, "");
  s = s.replace(/^\d{1,2}:\d{2}(?::\d{2})?\]\s*/, "");
  s = s.replace(/^\d{2}[\s.\-–—)]+/, "");
  s = s.replace(/^\d{1,2}\s*[-–—.)]\s+/, "");
  s = s.replace(/^gd\d{2}[-.]\d{2}[-.]\d{2}[a-z]?\s+/i, "");
  s = s.replace(/^0\d[\s.\-–—)]+/, "");
  s = s.replace(/^encore\s*[:\-–—]\s*/i, "");
  s = s.replace(/^filler\s*[-–—:]\s*/i, "");
  s = s.replace(/\\>/g, " > ");
  s = s.replace(SEGUE_RE, " > ");
  s = s.replace(/\s*\/\/+\s*/g, " / ");
  s = s.replace(/^(?:\/\s*)+/, "");
  s = s.replace(/\s*\/\s*$/, "");
  s = s.replace(/\(\s*\d+[.:]\d+\s*\)\s*$/g, "");
  s = s.replace(/\s*\*{2,}\(.*\)\s*$/g, "");
  return s.replace(TRAILING_SEGUE_RE, "").replace(/\s+/g, " ").trim();
}

export function isNonSongTitle(title) {
  return NON_SONG_RE.test(cleanTrackTitle(title));
}

/** Render "A > B" as pieces with segue glyphs. */
export function titleHTML(title) {
  const parts = cleanTrackTitle(title)
    .split(SEGUE_RE)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return esc(parts[0] || "Untitled");
  return parts
    .map((p, i) => `${i ? '<span class="segue" aria-hidden="true">›</span>' : ""}<span>${esc(p)}</span>`)
    .join("");
}

/** Split a track title into the songs it contains (medleys -> parts). */
export function songsInTitle(title) {
  return cleanTrackTitle(title)
    .split(SEGUE_RE)
    .map((p) => p.trim().replace(/[.,;:]$/, ""))
    .filter((p) => p && !isNonSongTitle(p));
}

export function isJunkTitle(title) {
  const t = cleanTrackTitle(title);
  return (
    isNonSongTitle(t) ||
    /\.mp3$/i.test(t) ||
    /^\d{1,2}[-/]\d{1,2}([-/]\d{2,4})?$/.test(t) ||
    /\b(abbreviated|capitol theatre|stage talk|pre-show|pre-conference)\b/i.test(t) ||
    t.length > 70
  );
}

// ---------------------------------------------------------------- loading

function normalizeShow(s) {
  return {
    date: s.d,
    venue: s.v,
    location: s.l,
    city: s.c,
    region: s.g,
    country: s.o,
    rating: Number(s.r) || 0,
    sourceCount: Number(s.n) || 0,
    sbd: !!s.b,
    tour: s.t || "",
    era: s.e || "",
    trackCount: Number(s.k) || 0,
  };
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function loadData() {
  const base = new URL("../data/", import.meta.url);
  const [catalog, songs, metaData] = await Promise.all([
    fetchJSON(new URL("catalog.json", base)),
    fetchJSON(new URL("songs.json", base)),
    fetchJSON(new URL("meta.json", base)).catch(() => null),
  ]);

  meta = metaData || { shows: catalog.count };
  shows = catalog.shows
    .map(normalizeShow)
    .sort((a, b) => a.date.localeCompare(b.date));
  shows.forEach((s) => {
    byDate.set(s.date, s);
    const y = yearOf(s.date);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(s);
    haystacks.set(
      s.date,
      normalize(
        `${s.date} ${MONTHS[Number(s.date.slice(5, 7)) - 1]} ${s.venue} ${s.location} ${s.tour} ${s.era} ${weekday(s.date)}`
      )
    );
  });

  songMap = new Map();
  for (const [name, plays] of Object.entries(songs.songs || {})) {
    songMap.set(normalize(name), { name, plays });
  }
  return { shows: shows.length, songs: songMap.size };
}

export function getYears() {
  return [...byYear.entries()]
    .map(([year, list]) => ({
      year,
      count: list.length,
      avgRating: list.reduce((n, s) => n + s.rating, 0) / list.length,
      sbd: list.filter((s) => s.sbd).length,
    }))
    .sort((a, b) => b.year.localeCompare(a.year));
}

export function getTours() {
  const map = new Map();
  for (const s of shows) {
    if (!s.tour || /not part of a tour/i.test(s.tour)) continue;
    if (!map.has(s.tour)) map.set(s.tour, { name: s.tour, shows: [], years: new Set() });
    const t = map.get(s.tour);
    t.shows.push(s);
    t.years.add(yearOf(s.date));
  }
  return [...map.values()]
    .map((t) => ({
      name: t.name,
      count: t.shows.length,
      years: [...t.years].sort(),
      avgRating: t.shows.reduce((n, s) => n + s.rating, 0) / t.shows.length,
    }))
    .filter((t) => t.count >= 2)
    .sort((a, b) => b.count - a.count || b.avgRating - a.avgRating);
}

export function getTopVenues(n = 12) {
  const map = new Map();
  for (const s of shows) {
    if (!s.venue || /^various|unknown/i.test(s.venue)) continue;
    if (!map.has(s.venue)) map.set(s.venue, { name: s.venue, location: s.location, count: 0 });
    map.get(s.venue).count++;
  }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, n);
}

export function getRegions() {
  const map = new Map();
  for (const s of shows) {
    if (!s.region) continue;
    map.set(s.region, (map.get(s.region) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

export function getCountries() {
  const map = new Map();
  for (const s of shows) {
    const c = s.country || "Unknown";
    map.set(c, (map.get(c) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

// ---------------------------------------------------------------- search

/** Parse "5/8/77", "05-08-1977", "1977-05-08", or "77" into hints. */
export function parseDateQuery(q) {
  const s = q.trim();
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += y > 30 ? 1900 : 2000;
    const mo = Number(m[1]);
    const da = Number(m[2]);
    if (y >= 1965 && y <= 1995 && mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      return { date: `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}` };
    }
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { date: s };
  if (/^\d{2}$/.test(s)) {
    const n = Number(s);
    if (n >= 65 && n <= 95) return { year: String(1900 + n) };
  }
  return {};
}

const SORTS = {
  rating: (a, b) => b.rating - a.rating || b.date.localeCompare(a.date),
  "date-desc": (a, b) => b.date.localeCompare(a.date),
  "date-asc": (a, b) => a.date.localeCompare(b.date),
  venue: (a, b) => a.venue.localeCompare(b.venue) || a.date.localeCompare(b.date),
  sources: (a, b) => b.sourceCount - a.sourceCount || b.rating - a.rating,
};

/**
 * Search shows by free text + filters.
 * @param {{q?:string, year?:string, decade?:string, minRating?:number, sbd?:boolean,
 *          region?:string, country?:string, favOnly?:boolean, sort?:string}} opts
 */
export function searchShows(opts = {}) {
  const q = (opts.q || "").trim();
  const hints = q ? parseDateQuery(q) : {};
  let tokens = normalize(q)
    .split(" ")
    .filter(Boolean);
  // Date hints are matched specially; don't require them as literal tokens.
  const dates = hints.date ? new Set([hints.date]) : null;
  if (hints.year) {
    // The year appears as a token anyway, unless the user typed the 2-digit shorthand.
    if (!tokens.includes(hints.year)) tokens = tokens.filter((t) => !/^\d{2}$/.test(t));
    opts = { ...opts, year: opts.year || hints.year };
  }
  if (dates && tokens.length && /^\d/.test(q)) tokens = tokens.filter((t) => !/^\d/.test(t));
  // Match tokens as word prefixes: "corn" finds Cornell, but "ny" won't match Albany.
  const tokenRes = tokens.map((t) => new RegExp("(?:^| )" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  const results = shows.filter((s) => {
    if (opts.year && yearOf(s.date) !== String(opts.year)) return false;
    if (opts.decade && yearOf(s.date).slice(0, 3) !== String(opts.decade).slice(0, 3)) return false;
    if (opts.minRating && s.rating < Number(opts.minRating)) return false;
    if (opts.sbd && !s.sbd) return false;
    if (opts.region && s.region !== opts.region) return false;
    if (opts.country && s.country !== opts.country) return false;
    if (opts.favOnly && !opts.isFav?.(s.date)) return false;
    if (dates) return dates.has(s.date);
    if (tokens.length) {
      const hay = haystacks.get(s.date);
      for (const re of tokenRes) if (!re.test(hay)) return false;
    }
    return true;
  });
  return results.sort(SORTS[opts.sort] || SORTS.rating);
}

export function searchSongs(q, limit = 200) {
  const tokens = normalize(q).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const tokenRes = tokens.map((t) => new RegExp("(?:^| )" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  const out = [];
  for (const entry of songMap.values()) {
    const key = normalize(entry.name);
    if (!tokenRes.every((re) => re.test(key))) continue;
    out.push(songStat(entry));
  }
  out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return out.slice(0, limit);
}

function songStat(entry) {
  const plays = entry.plays;
  const dates = plays.map((p) => p[0]).sort();
  return {
    name: entry.name,
    count: plays.length,
    first: dates[0],
    last: dates[dates.length - 1],
    plays,
  };
}

export function songInfo(name) {
  const entry = songMap.get(normalize(name));
  if (!entry) return null;
  return {
    ...songStat(entry),
    performances: entry.plays
      .map(([date, setIndex, trackIndex]) => {
        const show = byDate.get(date);
        if (!show) return null;
        return { date, setIndex, trackIndex, show };
      })
      .filter(Boolean)
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function allSongs() {
  return [...songMap.values()].map(songStat).sort((a, b) => b.count - a.count);
}

export function topSongs(n = 10) {
  return allSongs().slice(0, n);
}

// ---------------------------------------------------------------- picks

export function onThisDay(now = new Date()) {
  const mmdd = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return shows
    .filter((s) => s.date.slice(5) === mmdd)
    .sort((a, b) => b.rating - a.rating);
}

export function thisWeek(now = new Date()) {
  const mmdd = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return shows
    .filter((s) => {
      const d = s.date.slice(5);
      return d <= mmdd && d >= shiftMMDD(mmdd, -6);
    })
    .sort((a, b) => b.rating - a.rating);
}

function shiftMMDD(mmdd, days) {
  const [m, d] = mmdd.split("-").map(Number);
  const dt = new Date(Date.UTC(2000, m - 1, d + days));
  return `${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function topRated(n = 8) {
  return shows
    .filter((s) => s.sourceCount >= 3)
    .slice()
    .sort((a, b) => b.rating - a.rating || b.sourceCount - a.sourceCount)
    .slice(0, n);
}

export function pickRandom(n = 1, pool = shows) {
  const picked = [];
  const copy = pool.slice();
  for (let i = 0; i < n && copy.length; i++) {
    const j = Math.floor(Math.random() * copy.length);
    picked.push(copy[j]);
    copy.splice(j, 1);
  }
  return n === 1 ? picked[0] : picked;
}

// ---------------------------------------------------------------- show details

function normalizeDetail(raw) {
  const summary = byDate.get(raw.date) || {
    date: raw.date,
    venue: raw.venue,
    location: raw.location,
    city: raw.city,
    region: raw.region,
    country: raw.country,
    rating: raw.rating,
    sourceCount: raw.sourceCount,
    sbd: raw.hasSbd,
    tour: raw.tour,
    era: raw.era,
    trackCount: 0,
  };
  return {
    ...summary,
    ...raw,
    summary,
    sources: (raw.sources || []).slice().sort(
      (a, b) => Number(b.sbd) - Number(a.sbd) || b.rating - a.rating || b.reviews - a.reviews
    ),
    sets: raw.sets || [],
    setSourceId: raw.setSourceId,
  };
}

export async function getShow(date) {
  if (showDetailCache.has(date)) return showDetailCache.get(date);
  const base = new URL("../data/", import.meta.url);
  const url = new URL(`shows/${date}.json`, base);
  const raw = await fetchJSON(url);
  const detail = normalizeDetail(raw);
  showDetailCache.set(date, detail);
  return detail;
}

/** Live fetch of all sources (used when switching to a non-default source). */
export async function getFullShow(date) {
  if (fullShowCache.has(date)) return fullShowCache.get(date);
  const raw = await fetchJSON(`${API}/shows/${date}`);
  const sources = (raw.sources || []).map((s) => {
    const liveSets = setsFromLiveSource(s);
    return {
      id: s.id,
      sbd: !!s.is_soundboard,
      remaster: !!s.is_remaster,
      rating: Number(s.avg_rating) || 0,
      reviews: Number(s.num_reviews ?? s.review_count) || 0,
      taper: String(s.taper || "").trim(),
      desc: String(s.source || "").trim(),
      lineage: String(s.lineage || "").trim(),
      identifier: String(s.upstream_identifier || "").trim(),
      tracks: liveSets.reduce((n, set) => n + set.tracks.length, 0),
      liveSets,
    };
  });
  sources.sort((a, b) => Number(b.sbd) - Number(a.sbd) || b.rating - a.rating || b.reviews - a.reviews);
  const full = { sources, setsBySource: new Map(sources.map((s) => [s.id, s.liveSets])) };
  fullShowCache.set(date, full);
  return full;
}

const DERIVATIVE_MP3_RE = /^(.*)_(?:vbr|\d+kb)\.mp3$/i;

/**
 * Relisten sometimes lists both archive.org derivatives of the same track
 * (e.g. "song_vbr.mp3" and "song.mp3") as separate tracks. Drop the derivative
 * copy when the plain file exists, otherwise shows play every song twice.
 */
function dropDerivativeDuplicates(sets) {
  const files = new Set();
  for (const set of sets || []) {
    for (const t of set.tracks || []) {
      if (t.f) files.add(t.f);
    }
  }
  return (sets || []).map((set) => ({
    ...set,
    tracks: (set.tracks || []).filter((t) => {
      const m = String(t.f || "").match(DERIVATIVE_MP3_RE);
      return !(m && files.has(`${m[1]}.mp3`));
    }),
  }));
}

function setsFromLiveSource(source) {
  const sets = (source.sets || []).map((set, si) => {
    let encoreMode = !!set.is_encore;
    let fillerMode = false;
    const tracks = (set.tracks || [])
      .slice()
      .sort((a, b) => (a.track_position || 0) - (b.track_position || 0))
      .map((t) => {
        const raw = String(t.title || "").trim();
        if (/^encore\b/i.test(raw) || /^encore break$/i.test(raw)) encoreMode = true;
        if (/^filler\b/i.test(raw)) fillerMode = true;
        const segue = TRAILING_SEGUE_RE.test(raw);
        const out = {
          t: cleanTrackTitle(raw) || "Untitled",
          d: Number(t.duration) || 0,
          f: decodeURIComponent(String(t.mp3_url || "").split("/").pop() || ""),
        };
        if (encoreMode && !fillerMode) out.e = 1;
        if (fillerMode) out.x = 1;
        if (segue) out.g = 1;
        return out;
      })
      .filter((t) => t.t);
    return {
      name: String(set.name || "").trim() || (set.is_encore ? "Encore" : `Set ${si + 1}`),
      encore: !!set.is_encore,
      tracks,
    };
  });
  return dropDerivativeDuplicates(sets);
}

/**
 * Resolve a source's setlist + metadata. Uses the bundled setlist for the
 * default source, and a live Relisten fetch for any other source.
 * @returns {Promise<{sets:Array, source:Object}>}
 */
export async function resolveSource(detail, sourceId) {
  let source = detail.sources.find((s) => s.id === sourceId) || detail.sources[0];
  if (!source) return { sets: [], source: null };
  if (source.id === detail.setSourceId) {
    return { sets: detail.sets, source };
  }
  const full = await getFullShow(detail.date);
  const live = full.sources.find((s) => s.id === sourceId);
  if (!live) throw new Error("Source not found");
  return { sets: full.setsBySource.get(sourceId) || [], source: live };
}

// ---------------------------------------------------------------- playback helpers

export function audioUrl(identifier, file) {
  if (!identifier || !file) return "";
  return `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(file)}`;
}

/**
 * Build player track objects from a show's sets.
 * @param {object} show normalized or detail show
 * @param {object} source source record (needs identifier)
 * @param {Array} sets setlist [{name, encore, tracks:[{t,d,f,g,e,x}]}]
 */
export function makeTracks(show, source, sets, { hideJunk = true } = {}) {
  const out = [];
  dropDerivativeDuplicates(sets).forEach((set, si) => {
    let pos = 0;
    (set.tracks || []).forEach((track, ti) => {
      if (hideJunk && isJunkTitle(track.t)) return;
      pos++;
      const url = audioUrl(source?.identifier, track.f);
      out.push({
        uid: `${show.date}|${source?.id}|${si}|${ti}`,
        date: show.date,
        title: cleanTrackTitle(track.t),
        rawTitle: track.t,
        duration: Number(track.d) || 0,
        file: track.f,
        url,
        identifier: source?.identifier || "",
        sourceId: source?.id ?? null,
        sourceLabel: sourceLabel(source),
        showDate: show.date,
        venue: show.venue,
        location: show.location,
        rating: show.rating,
        setName: set.name || `Set ${si + 1}`,
        setIndex: si,
        trackIndex: ti,
        pos,
        encore: !!track.e,
        filler: !!track.x,
        segue: !!track.g,
        nonSong: isNonSongTitle(track.t),
      });
    });
  });
  return out;
}

export function sourceLabel(source) {
  if (!source) return "";
  // Poster text from archive.org is usually a long lineage string; keep the
  // label short enough for badges and chord chips.
  if (/\bmatrix\b/i.test(source.desc || "")) return "Matrix";
  if (source.sbd) return source.remaster ? "Remastered SBD" : "Soundboard";
  return "Audience";
}

// ---------------------------------------------------------------- visuals

const PALETTES = [
  [280, 330, 212], // violet / magenta / blue
  [12, 338, 268],  // vermilion / pink / violet
  [192, 268, 326], // cyan / indigo / pink
  [32, 350, 270],  // amber / crimson / violet
  [158, 205, 278], // emerald / azure / indigo
  [326, 22, 205],  // rose / coral / blue
  [222, 286, 18],  // cobalt / purple / gold
  [0, 44, 214],    // scarlet / gold / blue
  [48, 168, 262],  // gold / teal / violet
  [305, 190, 38],  // orchid / cyan / amber
];

export function poster(date) {
  let h = 2166136261;
  for (let i = 0; i < date.length; i++) {
    h ^= date.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const [h1, h2, h3] = PALETTES[h % PALETTES.length];
  const shift = (h >>> 5) % 34 - 17;
  return { h1: (h1 + shift + 360) % 360, h2: (h2 + shift + 360) % 360, h3: (h3 + shift + 360) % 360, seed: h % 360 };
}

export function posterVars(date) {
  const p = poster(date);
  return `--h1:${p.h1};--h2:${p.h2};--h3:${p.h3};--seed:${p.seed}`;
}

/** Deterministic gradient for the little player poster. */
export function posterStyle(date) {
  const p = poster(date);
  return `background:radial-gradient(120% 120% at 20% 10%, hsl(${p.h1} 88% 58%), transparent 60%), radial-gradient(110% 110% at 85% 20%, hsl(${p.h2} 90% 58%), transparent 58%), radial-gradient(130% 130% at 50% 110%, hsl(${p.h3} 85% 52%), transparent 64%), #0b0716;`;
}

export function decadeOf(date) {
  return `${yearOf(date).slice(0, 3)}0s`;
}
