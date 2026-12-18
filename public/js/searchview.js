// Search page markup + result rendering. Logic lives in app.js.

import { icon } from "./icons.js";
import * as D from "./data.js";
import { e, emptyHTML, showRowHTML, songRowHTML } from "./ui.js";

const QUICK = [
  "Dark Star",
  "Cornell",
  "5/8/77",
  "China Cat Sunflower",
  "1977",
  "Winterland",
  "Terrapin",
  "Ithaca",
  "Europe '72",
  "Sugar Magnolia",
];

export function initSearchState(params) {
  return {
    q: params.get("q") || "",
    year: params.get("year") || "",
    minRating: params.get("min") || "",
    sbd: params.get("sbd") === "1",
    sort: params.get("sort") || "rating",
    tab: params.get("tab") === "songs" ? "songs" : "shows",
    region: params.get("region") || "",
    country: params.get("country") || "",
    limit: 40,
  };
}

export function hasActiveFilters(state) {
  return !!(state.year || state.minRating || state.sbd || state.region || state.country);
}

export function searchPageHTML(state) {
  const years = D.getYears().map((y) => y.year).sort((a, b) => b.localeCompare(a));
  const sel = (cond) => (cond ? "selected" : "");
  const decadeOptions = ["1960s", "1970s", "1980s", "1990s"]
    .map((d) => `<option value="${d}" ${sel(state.year === d)}>${d}</option>`)
    .join("");
  const yearOptions = years
    .map((y) => `<option value="${y}" ${sel(state.year === y)}>${y}</option>`)
    .join("");

  const chips = QUICK.map(
    (q) => `<button class="chip" data-action="quick-search" data-q="${e(q)}">${e(q)}</button>`
  ).join("");

  return `<div class="view view-search">
    <header class="view-head">
      <h1>Search the archive</h1>
      <p>Year, date, city, venue, tour, or song. Try “Cornell 77”, “5/8/77” or “Dark Star”.</p>
    </header>

    <div class="searchbar">
      ${icon("search")}
      <input id="search-input" type="search" placeholder="Search shows &amp; songs…" value="${e(state.q)}"
        autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"
        aria-label="Search shows and songs" />
      <button class="icon-btn" id="search-clear" data-action="clear-search" aria-label="Clear search" ${state.q ? "" : "hidden"}>${icon("x", "sm")}</button>
    </div>

    <div class="chips-scroll">${chips}</div>

    <div class="filters">
      <select class="select" id="f-year" aria-label="Filter by year or decade">
        <option value="">All years</option>
        ${decadeOptions}
        ${yearOptions}
      </select>
      <select class="select" id="f-rating" aria-label="Minimum fan rating">
        <option value="" ${sel(!state.minRating)}>Any rating</option>
        <option value="8" ${sel(state.minRating === "8")}>8.0+</option>
        <option value="9" ${sel(state.minRating === "9")}>9.0+</option>
        <option value="9.3" ${sel(state.minRating === "9.3")}>9.3+</option>
      </select>
      <select class="select" id="f-sort" aria-label="Sort results">
        <option value="rating" ${sel(state.sort === "rating")}>Top rated</option>
        <option value="date-desc" ${sel(state.sort === "date-desc")}>Newest first</option>
        <option value="date-asc" ${sel(state.sort === "date-asc")}>Oldest first</option>
        <option value="venue" ${sel(state.sort === "venue")}>Venue A–Z</option>
        <option value="sources" ${sel(state.sort === "sources")}>Most recordings</option>
      </select>
      <label class="switch"><input type="checkbox" id="f-sbd" ${state.sbd ? "checked" : ""} /> Soundboard only</label>
      ${hasActiveFilters(state) ? `<button class="chip" data-action="clear-filters">${icon("x", "xs")} Clear filters</button>` : ""}
    </div>

    <div class="result-tabs" role="tablist">
      <button role="tab" data-action="search-tab" data-tab="shows" class="${state.tab === "shows" ? "active" : ""}">
        Shows <span class="count" id="count-shows">0</span>
      </button>
      <button role="tab" data-action="search-tab" data-tab="songs" class="${state.tab === "songs" ? "active" : ""}">
        Songs <span class="count" id="count-songs">0</span>
      </button>
    </div>

    <div id="search-results"></div>
  </div>`;
}

export function resultsSummary(state, results) {
  const parts = [`${results.shows.length} show${results.shows.length === 1 ? "" : "s"}`];
  if (state.region) parts.push(`in ${state.region}`);
  if (state.country) parts.push(`in ${state.country}`);
  if (state.year) parts.push(`· ${state.year}`);
  if (state.minRating) parts.push(`· ${state.minRating}+ rating`);
  if (state.sbd) parts.push("· soundboard");
  if (state.q.trim()) parts.push(`for “${state.q.trim()}”`);
  return e(parts.join(" "));
}

export function resultsHTML(state, results) {
  if (state.tab === "songs") {
    if (!state.q.trim()) {
      return emptyHTML(
        "music",
        "Looking for a song?",
        "Type a title above — like “Dark Star” or “China Cat” — to see every time the Dead played it."
      );
    }
    if (!results.songs.length) {
      return emptyHTML(
        "music",
        "No songs found",
        `Nothing matches “${e(state.q.trim())}”. Try a shorter or simpler title.`
      );
    }
    const capped = results.songs.length >= 300;
    return `<div class="result-summary">${results.songs.length}${capped ? "+" : ""} song${results.songs.length === 1 ? "" : "s"} matching “${e(state.q.trim())}”</div>
      <div class="list">${results.songs.slice(0, 300).map((s) => songRowHTML(s)).join("")}</div>
      ${capped ? `<div class="result-summary">Showing the 300 most-played matches — refine your search to see more.</div>` : ""}`;
  }

  const list = results.shows;
  const shown = list.slice(0, state.limit);
  const summary = resultsSummary(state, results);
  if (!list.length) {
    return `<div class="result-summary">${summary}</div>${emptyHTML(
      "search",
      "No shows found",
      "Try a different year, city, venue or song — or clear a filter or two."
    )}`;
  }
  const more = list.length - shown.length;
  return `<div class="result-summary">${summary}</div>
    <div class="list">${shown.map(showRowHTML).join("")}</div>
    ${more > 0 ? `<div class="more-btn"><button class="btn btn-ghost" data-action="more-results">Show ${Math.min(60, more)} more</button></div>` : ""}`;
}

/** Update counts + tab active states inside the search page. */
export function syncSearchTabs(state, results) {
  const cs = document.getElementById("count-shows");
  const cg = document.getElementById("count-songs");
  if (cs) cs.textContent = results.shows.length;
  if (cg) cg.textContent = results.songs.length;
  document.querySelectorAll(".result-tabs button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === state.tab);
  });
}
