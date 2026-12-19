// Show detail, track list and song pages.

import { icon } from "./icons.js";
import * as D from "./data.js";
import { store } from "./store.js";
import { e, posterHTML, ratingHTML, sbdBadge, emptyHTML } from "./ui.js";

export function showSkeletonHTML(summary) {
  return `<div class="view view-show">
    <div class="skeleton skel-hero"></div>
    <div class="skeleton skel-line w40"></div>
    <div class="skeleton skel-line w60" style="height:30px"></div>
    <div class="skeleton skel-line" style="width:35%"></div>
    <div class="loading"><div class="spinner"></div><div>Loading setlist…</div></div>
  </div>`;
}

/**
 * @param {object} detail show detail from data.getShow
 * @param {{source:object, sets:Array, tracks:Array}} active resolved recording
 */
export function showHTML(detail, active) {
  const tracks = active.tracks || [];
  const src = active.source || null;
  const total = tracks.reduce((n, t) => n + (t.duration || 0), 0);
  const fav = store.isFavShow(detail.date);
  const sources = detail.sources || [];
  const hideJunk = !!store.setting("hideNonSongs");

  const chips = sources
    .map((s) => {
      const isActive = src && s.id === src.id;
      const kind = s.sbd
        ? `<span class="badge sbd">SBD</span>`
        : `<span class="badge aud">AUD</span>`;
      const rm = s.remaster ? `<span class="badge">RM</span>` : "";
      return `<button class="source-chip ${isActive ? "active" : ""}" data-action="select-source" data-date="${detail.date}" data-id="${s.id}" aria-pressed="${isActive}">
        <span class="sc-top">${kind}${rm}</span>
        <span class="sc-rate">${icon("star")}${D.ratingText(s.rating)} <span class="sc-id">(${s.reviews || 0})</span></span>
        <span class="sc-id">${s.tracks || 0} tracks</span>
      </button>`;
    })
    .join("");

  let srcMeta = "";
  if (src) {
    const bits = [`<b>${e(D.sourceLabel(src))}</b>`];
    if (src.taper) bits.push(`Taper: ${e(src.taper)}`);
    if (src.lineage) bits.push(`Lineage: ${e(src.lineage)}`);
    if (src.identifier) bits.push(`<span class="dim">${e(src.identifier)}</span>`);
    srcMeta = `<div class="source-meta">${bits.join(" · ")}</div>`;
  }

  const titleLine = `${D.weekday(detail.date)} · ${D.fullDate(detail.date)}`;
  const loc = detail.location || [detail.city, detail.region, detail.country].filter(Boolean).join(", ");
  const tourLine =
    detail.tour && !/^not part of a tour$/i.test(detail.tour)
      ? `<span class="dot"></span><span>${e(detail.tour)}</span>`
      : "";

  return `<div class="view view-show">
    <div class="show-hero">
      ${posterHTML(detail, "hero")}
      <div class="hero-nav">
        <button class="icon-btn" data-action="back" aria-label="Back">${icon("arrowLeft")}</button>
        <button class="icon-btn ${fav ? "heart-on" : ""}" data-action="toggle-fav-show" data-date="${detail.date}" data-fav-show="${detail.date}" aria-label="${fav ? "Remove show from favorites" : "Add show to favorites"}">${icon(fav ? "heartFill" : "heart")}</button>
      </div>
    </div>

    <div class="show-body">
      <div class="eyebrow">${titleLine}</div>
      <h1>${e(detail.venue)}</h1>
      <div class="show-loc">${icon("mapPin")}<span>${e(loc || "Location unknown")}</span>${tourLine}</div>

      <div class="show-stats">
        ${detail.rating ? ratingHTML(detail.rating, "big") : `<span class="badge">Unrated</span>`}
        ${sbdBadge({ sbd: detail.hasSbd || sources.some((s) => s.sbd) })}
        <span class="badge">${detail.sourceCount || sources.length} recording${(detail.sourceCount || sources.length) === 1 ? "" : "s"}</span>
        ${total ? `<span class="badge">~${D.fmtDuration(total)}</span>` : ""}
      </div>

      <div class="show-actions">
        <button class="btn btn-primary" data-action="play-show" data-date="${detail.date}">${icon("play", "sm")} Play show</button>
        <button class="btn btn-ghost" data-action="shuffle-show" data-date="${detail.date}">${icon("shuffle", "sm")} Shuffle</button>
        <button class="btn btn-ghost" data-action="queue-show" data-date="${detail.date}">${icon("plus", "sm")} Queue</button>
        <button class="btn btn-ghost" data-action="add-show-to-playlist" data-date="${detail.date}">${icon("queue", "sm")} Playlist</button>
      </div>

      <section class="panel glass">
        <div class="panel-head"><h2>Recordings <span class="count">${detail.sourceCount || sources.length}</span></h2></div>
        ${
          sources.length
            ? `<div class="source-chips">${chips}</div>${srcMeta}`
            : `<div class="source-meta">No recordings listed for this date.</div>`
        }
      </section>

      <section class="panel glass">
        <div class="setlist-head">
          <h2>Setlist <span class="count">${tracks.length} track${tracks.length === 1 ? "" : "s"}</span></h2>
          <label class="switch"><input type="checkbox" id="hide-junk" ${hideJunk ? "checked" : ""} /> Hide tuning &amp; banter</label>
        </div>
        <div class="tracks" id="track-list">${tracksHTML(tracks)}</div>
      </section>

      <div class="show-links">
        ${
          src?.identifier
            ? `<a href="https://archive.org/details/${encodeURIComponent(src.identifier)}" target="_blank" rel="noopener">${icon("arrowUpRight", "xs")} Open recording on the Internet Archive</a>`
            : ""
        }
        <a href="#/search?q=${encodeURIComponent(detail.venue)}">${icon("search", "xs")} Search this venue</a>
        <a href="#/search?year=${D.yearOf(detail.date)}">${icon("calendar", "xs")} All ${D.yearOf(detail.date)} shows</a>
      </div>
    </div>
  </div>`;
}

export function tracksHTML(tracks) {
  if (!tracks.length) {
    return emptyHTML(
      "music",
      "No setlist yet",
      "This recording doesn't have a track list. Try selecting a different source above."
    );
  }
  let out = "";
  let prevName = null;
  let shownEncore = false;
  let shownFiller = false;

  tracks.forEach((t, i) => {
    if (t.filler && !shownFiller) {
      out += `<div class="set-divider">Bonus tracks</div>`;
      shownFiller = true;
    } else if (t.encore && !shownEncore && !t.filler) {
      out += `<div class="set-divider">Encore</div>`;
      shownEncore = true;
    }
    const namedSet = t.setName && !/^set(\s*\d+)?$/i.test(t.setName);
    if (i === 0 && namedSet) {
      out += `<div class="set-divider">${e(t.setName)}</div>`;
    } else if (i > 0 && t.setName !== prevName && namedSet && !t.encore && !t.filler) {
      out += `<div class="set-divider">${e(t.setName)}</div>`;
    }
    prevName = t.setName;

    const title = D.titleHTML(t.title) + (t.segue ? `<span class="segue" aria-hidden="true">›</span>` : "");
    const badge = t.filler ? `<span class="track-badge">bonus</span>` : "";
    out += `<div class="track-wrap">
      <button class="track ${t.nonSong ? "hidden-song" : ""}" data-action="play-track" data-index="${i}" data-uid="${e(t.uid)}">
        <span class="track-num">${t.pos}</span>
        <span class="track-body"><span class="track-title">${title}${badge}</span></span>
        <span class="track-dur">${D.fmtTime(t.duration)}</span>
        <span class="track-play" aria-hidden="true">${icon("play")}</span>
      </button>
      <button class="track-add" data-action="add-to-playlist" data-index="${i}" aria-label="Add ${e(t.title)} to a playlist">${icon("plus", "xs")}</button>
    </div>`;
  });
  return out;
}

export function songHTML(info) {
  const fav = store.isFavSong(info.name);
  const byYear = new Map();
  for (const p of info.performances) {
    const y = D.yearOf(p.date);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(p);
  }
  const years = [...byYear.keys()].sort();

  const blocks = years
    .map((y) => {
      const list = byYear.get(y);
      const rows = list
        .map((p) => {
          const place = [p.show.venue, p.show.city || p.show.region].filter(Boolean).join(", ");
          return `<div class="perf-row">
            <a class="perf-main" href="#/show/${p.date}">
              <span class="perf-date">${D.shortDate(p.date)}</span>
              <span class="perf-venue">${e(place)}</span>
            </a>
            <button class="icon-btn" data-action="play-song-at" data-name="${e(info.name)}" data-date="${p.date}" aria-label="Play ${e(info.name)} at ${e(p.show.venue)}">${icon("play", "sm")}</button>
          </div>`;
        })
        .join("");
      return `<div class="year-block">
        <div class="year-head">${y}<span>${list.length} performance${list.length === 1 ? "" : "s"}</span></div>
        ${rows}
      </div>`;
    })
    .join("");

  return `<div class="view view-song">
    <header class="song-hero">
      <div class="eyebrow">Song · Grateful Dead</div>
      <h1>${e(info.name)}</h1>
      <div class="sh-meta">Played ${info.count} time${info.count === 1 ? "" : "s"} · first ${D.fullDate(info.first)} · last ${D.fullDate(info.last)}</div>
      <div class="sh-actions">
        <button class="btn btn-primary" data-action="play-song" data-name="${e(info.name)}">${icon("play", "sm")} Play a random performance</button>
        <button class="btn btn-ghost" data-action="play-song-first" data-name="${e(info.name)}">${icon("clock", "sm")} First ever</button>
        <button class="icon-btn ${fav ? "gold" : ""}" data-action="toggle-fav-song" data-name="${e(info.name)}" data-fav-song="${e(info.name)}" aria-label="${fav ? "Remove song from favorites" : "Add song to favorites"}">${icon(fav ? "heartFill" : "heart")}</button>
      </div>
    </header>
    <section class="panel glass" style="padding:6px 12px 12px">
      ${blocks}
    </section>
    <div class="show-links" style="padding-top:14px">
      <a href="#/search?tab=songs&q=${encodeURIComponent(info.name)}">${icon("search", "xs")} Related songs</a>
      <a href="#/library?tab=favorites">${icon("heart", "xs")} Your favorites</a>
    </div>
  </div>`;
}
