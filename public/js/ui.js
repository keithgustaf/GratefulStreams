// Shared presentational helpers: posters, badges, rows, empty states, toasts.

import { icon, bolt } from "./icons.js";
import * as D from "./data.js";
import { store } from "./store.js";

export const e = D.esc;

export const isStandalone = () =>
  window.navigator.standalone === true ||
  window.matchMedia?.("(display-mode: standalone)").matches;

export const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function yearSpan(first, last) {
  const a = D.yearOf(first);
  const b = D.yearOf(last);
  return a === b ? a : `${a}–${b}`;
}

export function ratingHTML(r, cls = "") {
  if (!r) return "";
  return `<span class="rating ${cls}">${icon("star")}${D.ratingText(r)}</span>`;
}

export function sbdBadge(show) {
  const sbd = show.sbd ?? show.hasSbd ?? false;
  return sbd
    ? `<span class="badge sbd">SBD</span>`
    : `<span class="badge aud">AUD</span>`;
}

/** Deterministic gradient poster derived from the show date. */
export function posterHTML(show, size = "card") {
  const date = show.date || show.d;
  const venue = show.venue || show.v || "";
  const year = date.slice(2, 4);
  const label = `${D.shortDate(date).toUpperCase()} · ${date.slice(0, 4)}`;
  const venueHTML = size === "thumb" ? "" : `<span class="p-venue">${e(venue)}</span>`;
  return `<div class="poster ${size}" style="${D.posterVars(date)}" aria-hidden="true">
    <span class="p-rings"></span>
    <span class="p-glow"></span>
    <span class="p-date">${e(label)}</span>
    <span class="p-year">${year}</span>
    <span class="p-bolt">${bolt()}</span>
    ${venueHTML}
  </div>`;
}

export function showCardHTML(s) {
  return `<a class="show-card" href="#/show/${s.date}">
    ${posterHTML(s, "card")}
    <div class="show-card-meta">
      <div class="sc-title">${e(s.venue)}</div>
      <div class="sc-sub">${e(s.city || s.location || "")} · ${D.weekday(s.date)}</div>
      <div class="sc-row">${ratingHTML(s.rating)}${sbdBadge(s)}</div>
    </div>
  </a>`;
}

export function showRowHTML(s) {
  return `<div class="show-row">
    <a class="sr-art" href="#/show/${s.date}" aria-label="${e(s.venue)}">${posterHTML(s, "thumb")}</a>
    <a class="sr-main" href="#/show/${s.date}">
      <div class="sr-date">${D.weekday(s.date)} · ${D.fullDate(s.date)}</div>
      <div class="sr-venue">${e(s.venue)}</div>
      <div class="sr-loc">${e(s.location || "")}</div>
      <div class="sr-badges">${ratingHTML(s.rating)}${sbdBadge(s)}<span class="badge">${s.sourceCount} src</span></div>
    </a>
    <button class="icon-btn sr-play" data-action="play-show" data-date="${s.date}" aria-label="Play ${e(s.venue)}">${icon("play")}</button>
  </div>`;
}

export function songRowHTML(song, index = null) {
  const num = index != null ? `<span class="song-num">${index + 1}</span>` : "";
  return `<div class="song-row">
    ${num}
    <a class="song-main" href="#/song/${encodeURIComponent(song.name)}">
      <span class="song-name">${e(song.name)}</span>
      <span class="song-sub">${song.count} performance${song.count === 1 ? "" : "s"} · ${yearSpan(song.first, song.last)}</span>
    </a>
    <button class="icon-btn" data-action="play-song" data-name="${e(song.name)}" aria-label="Play ${e(song.name)}">${icon("play")}</button>
  </div>`;
}

export function favSongRowHTML(song) {
  return `<div class="song-row">
    <a class="song-main" href="#/song/${encodeURIComponent(song.name)}">
      <span class="song-name">${e(song.name)}</span>
      <span class="song-sub">${song.count} performance${song.count === 1 ? "" : "s"} · ${yearSpan(song.first, song.last)}</span>
    </a>
    <button class="icon-btn" data-action="play-song" data-name="${e(song.name)}" aria-label="Play ${e(song.name)}">${icon("play")}</button>
    <button class="icon-btn gold" data-action="toggle-fav-song" data-name="${e(song.name)}" data-fav-song="${e(song.name)}" aria-label="Remove from favorites">${icon("heartFill")}</button>
  </div>`;
}

export function historyRowHTML(h, index) {
  const place = [h.venue, `${D.shortDate(h.date)} ${D.yearOf(h.date)}`].filter(Boolean).join(" · ");
  return `<div class="history-row">
    <button class="hr-main" data-action="replay-history" data-index="${index}">
      <span class="hr-title">${e(h.title)}</span>
      <span class="hr-sub">${e(place)}</span>
    </button>
    <span class="hr-time">${D.relTime(h.ts)}</span>
    <button class="icon-btn" data-action="replay-history" data-index="${index}" aria-label="Play ${e(h.title)}">${icon("play")}</button>
  </div>`;
}

export function emptyHTML(iconName, title, text) {
  return `<div class="empty">
    <div class="e-ic">${icon(iconName, "lg")}</div>
    <h3>${e(title)}</h3>
    <p>${text}</p>
  </div>`;
}

export function loadingHTML(text = "Tuning up…") {
  return `<div class="loading"><div class="spinner"></div><div>${e(text)}</div></div>`;
}

export function errorHTML(msg) {
  return `<div class="view narrow">${emptyHTML(
    "wifiOff",
    "Something went sideways",
    e(msg)
  )}<div class="more-btn"><button class="btn btn-ghost" data-action="reload">${icon("repeat", "sm")} Try again</button></div></div>`;
}

export function notFoundHTML() {
  return `<div class="view narrow">${emptyHTML(
    "compass",
    "Nothing here",
    "That page doesn't exist. Head back home and take another trip."
  )}<div class="more-btn"><a class="btn btn-primary" href="#/">${icon("home", "sm")} Home</a></div></div>`;
}

/** Primary song of a track (first part of a medley). */
export function primarySong(track) {
  const parts = D.songsInTitle(track.rawTitle || track.title);
  return parts[0] || D.cleanTrackTitle(track.title) || track.title;
}

export function toast(msg, iconName = "check") {
  const root = document.getElementById("toasts");
  if (!root) return;
  while (root.children.length >= 3) root.firstElementChild.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${icon(iconName, "sm")}<span>${e(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 320);
  }, 2300);
}

export function isFavShow(date) {
  return store.isFavShow(date);
}
