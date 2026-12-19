// Full-screen Now Playing overlay + mini player bar.

import { icon } from "./icons.js";
import * as D from "./data.js";
import { store } from "./store.js";
import { e, posterHTML, primarySong } from "./ui.js";
import { NowViz } from "./visualizer.js";

export function rangeGradient(pct) {
  const v = Math.max(0, Math.min(100, pct * 100));
  return `linear-gradient(90deg, #ffd36b 0%, #ef7a3a ${v}%, rgba(255,255,255,0.18) ${v}%)`;
}

export function paintRange(el, pct) {
  if (el) el.style.setProperty("--track", rangeGradient(pct));
}

export class NowPlayingUI {
  constructor({ overlay, playerbar, player }) {
    this.overlay = overlay;
    this.playerbar = playerbar;
    this.player = player;
    this._open = false;
    this._scrubbing = false;
    this._queueSig = "";
    this._lastPos = 0;
    this.viz = new NowViz();
  }

  get isOpen() {
    return this._open;
  }

  open() {
    if (!this.player.hasQueue) return;
    this._open = true;
    this._queueSig = "";
    this.overlay.innerHTML = `<div class="np">${this.#html()}</div>`;
    this.overlay.classList.add("open");
    this.overlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("np-open");
    this.startViz();
    this.updateTime();
    this.updateControls();
  }

  close() {
    if (!this._open) return;
    this._open = false;
    this.stopViz();
    this.overlay.classList.remove("open");
    this.overlay.setAttribute("aria-hidden", "true");
    this.overlay.innerHTML = "";
    document.body.classList.remove("np-open");
  }

  /** Called when the current track changes. */
  trackChanged() {
    this.updateBar();
    if (this._open) {
      this._queueSig = "";
      const prev = this.overlay.querySelector(".np");
      const scrolled = prev ? prev.scrollTop : 0;
      this.overlay.innerHTML = `<div class="np">${this.#html()}</div>`;
      this.startViz();
      this.updateTime();
      this.updateControls();
      // Keep the reader where they were in the setlist.
      const np = this.overlay.querySelector(".np");
      if (np) np.scrollTop = scrolled;
    }
  }

  updateBar() {
    const p = this.player;
    const bar = this.playerbar;
    if (!bar) return;
    if (!p.hasQueue) {
      bar.hidden = true;
      document.title = "Grateful Streams · Grateful Dead Live";
      return;
    }
    bar.hidden = false;
    const t = p.track;
    const poster = document.getElementById("pb-poster");
    if (poster) poster.style.cssText = D.posterStyle(t.date);
    const title = document.getElementById("pb-title");
    const sub = document.getElementById("pb-sub");
    const toggle = document.getElementById("pb-toggle");
    if (title) title.textContent = t.title;
    if (sub) sub.textContent = `${t.venue} · ${D.shortDate(t.date)}`;
    if (toggle) toggle.innerHTML = icon(p.playing ? "pause" : "play");
    document.title = `${t.title} · Grateful Streams`;
  }

  updateControls() {
    const p = this.player;
    this.updateBar();
    if (!this._open) return;

    const tg = document.getElementById("np-toggle");
    if (tg) tg.innerHTML = icon(p.playing ? "pause" : "play");

    const sh = document.getElementById("np-shuffle");
    if (sh) sh.classList.toggle("active", p.shuffle);

    const rp = document.getElementById("np-repeat");
    if (rp) {
      rp.classList.toggle("active", p.repeat !== "off");
      rp.innerHTML = icon(p.repeat === "one" ? "repeatOne" : "repeat");
    }

    const sl = document.getElementById("np-sleep");
    if (sl) {
      const rem = p.sleepRemaining();
      sl.classList.toggle("on", rem > 0);
      const span = sl.querySelector("span");
      if (span) span.textContent = rem > 0 ? `Sleep · ${Math.ceil(rem / 60000)}m` : "Sleep timer";
    }

    const vis = this.overlay.querySelector('[data-action="toggle-viz"]');
    if (vis) {
      const on = !!store.setting("visualizer");
      vis.classList.toggle("on", on);
      vis.setAttribute("aria-pressed", on ? "true" : "false");
    }

    const t = p.track;
    if (t) {
      const prim = primarySong(t);
      const fb = this.overlay.querySelector("[data-fav-song]");
      if (fb) {
        const on = store.isFavSong(prim);
        fb.classList.toggle("gold", on);
        fb.innerHTML = icon(on ? "heartFill" : "heart");
      }
    }
    this.updateQueue();
  }

  updateTime() {
    const p = this.player;
    const d = p.duration || 0;
    const cur = d ? Math.min(p.currentTime, d) : p.currentTime;
    const pct = d ? cur / d : 0;

    const fill = document.getElementById("pb-fill");
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct * 100))}%`;

    if (!this._open) return;
    const seek = document.getElementById("np-seek");
    if (seek && !this._scrubbing) {
      seek.value = Math.round(pct * 1000);
      seek.style.setProperty("--track", rangeGradient(pct));
      const c = document.getElementById("np-cur");
      if (c) c.textContent = D.fmtTime(cur);
    }
    const du = document.getElementById("np-dur");
    if (du) du.textContent = D.fmtTime(d || p.track?.duration || 0);

    if (Date.now() - this._lastPos > 1000) {
      this._lastPos = Date.now();
      p.updateMediaPosition();
    }
  }

  updateQueue() {
    const p = this.player;
    const list = document.getElementById("np-queue-list");
    if (!list) return;
    const sig = `${p.queue.length}|${p.order.length}|${p.index}|${p.orderPos}|${p.shuffle}`;
    if (sig === this._queueSig) return;
    this._queueSig = sig;

    const count = document.getElementById("np-qcount");
    if (count) count.textContent = `${p.orderPos + 1} of ${p.queue.length}`;

    if (!p.queue.length) {
      list.innerHTML = `<div class="result-summary">Nothing queued</div>`;
      return;
    }

    // The whole setlist, past and future, in play order.
    const MAX = 300;
    const shown = Math.min(p.queue.length, MAX);
    let html = "";
    let prevName = null;
    let shownEncore = false;
    let shownFiller = false;
    const divider = (label) => `<div class="q-set">${e(label)}</div>`;
    for (let pos = 0; pos < shown; pos++) {
      const qi = p.order[pos];
      const t = p.queue[qi];
      if (!t) continue;
      const cur = qi === p.index;
      const past = pos < p.orderPos && !cur;
      if (!p.shuffle) {
        if (t.filler && !shownFiller) {
          html += divider("Bonus tracks");
          shownFiller = true;
        } else if (t.encore && !shownEncore && !t.filler) {
          html += divider("Encore");
          shownEncore = true;
        }
        const namedSet = t.setName && !/^set(\s*\d+)?$/i.test(t.setName);
        if (pos === 0 && namedSet) html += divider(t.setName);
        else if (pos > 0 && t.setName !== prevName && namedSet && !t.encore && !t.filler) html += divider(t.setName);
        prevName = t.setName;
      }
      html += `<button class="q-row ${cur ? "current" : ""} ${past ? "played" : ""}" data-action="queue-jump" data-index="${qi}">
          <span class="q-idx">${cur ? icon("wave", "xs") : pos + 1}</span>
          <span class="q-main">
            <span class="q-title">${D.titleHTML(t.title)}</span>
            <span class="q-sub">${e(t.setName || "Set")} · ${e(t.venue)}</span>
          </span>
          <span class="q-dur">${D.fmtTime(t.duration)}</span>
        </button>`;
    }
    if (p.queue.length > shown) html += `<div class="result-summary">…and ${p.queue.length - shown} more</div>`;
    list.innerHTML = html;
  }

  // ---- scrubbing -------------------------------------------------------
  beginScrub() {
    this._scrubbing = true;
  }
  previewScrub(pct) {
    const p = this.player;
    const seek = document.getElementById("np-seek");
    paintRange(seek, pct);
    const c = document.getElementById("np-cur");
    if (c) c.textContent = D.fmtTime(pct * (p.duration || 0));
  }
  endScrub(pct) {
    this._scrubbing = false;
    const p = this.player;
    p.seek(pct * (p.duration || 0));
    this.updateTime();
  }

  // ---- visualizer ------------------------------------------------------
  startViz() {
    this.stopViz();
    const c = document.getElementById("np-viz");
    if (!c || !this._open) return;
    if (!store.setting("visualizer")) {
      c.style.display = "none";
      return;
    }
    const t = this.player.track;
    if (!t) return;
    c.style.display = "";
    const hue = D.poster(t.date);
    this.viz.start(c, hue.h1, hue.h2);
  }

  stopViz() {
    this.viz.stop();
  }

  // ---- markup ----------------------------------------------------------
  #html() {
    const p = this.player;
    const t = p.track;
    if (!t) return "";
    const hue = D.poster(t.date);
    const prim = primarySong(t);
    const fav = store.isFavSong(prim);
    const rem = p.sleepRemaining();
    const rating = t.rating
      ? `<span class="rating">${icon("star")}${D.ratingText(t.rating)}</span>`
      : "";
    const source = t.sourceLabel ? `<span class="badge">${e(t.sourceLabel)}</span>` : "";
    const setName = t.setName ? `<span class="badge">${e(t.setName)}</span>` : "";

    return `<div class="np-backdrop" style="--h1:${hue.h1};--h2:${hue.h2};--h3:${hue.h3}"></div>
      <header class="np-head">
        <button class="icon-btn" data-action="close-player" aria-label="Close player">${icon("chevronDown")}</button>
        <div class="np-head-title">Now Playing<span>${e(t.setName || "Grateful Dead")} · ${e(p.context?.label || "Live")}</span></div>
        <button class="icon-btn" data-action="scroll-queue" aria-label="Jump to queue">${icon("list")}</button>
      </header>

      <div class="np-art">
        <canvas id="np-viz" aria-hidden="true"></canvas>
        ${posterHTML({ date: t.date, venue: t.venue }, "np-art")}
      </div>

      <div class="np-info">
        <div class="np-title-row">
          <h2 class="np-title">${D.titleHTML(t.title)}</h2>
          <button class="icon-btn ${fav ? "gold" : ""}" data-action="toggle-fav-song" data-name="${e(prim)}" data-fav-song="${e(prim)}" aria-label="${fav ? "Remove song from favorites" : "Add song to favorites"}">${icon(fav ? "heartFill" : "heart")}</button>
          <button class="icon-btn" data-action="add-to-playlist" data-scope="np" aria-label="Add to playlist">${icon("plus")}</button>
        </div>
        <a class="np-show" href="#/show/${t.date}">${e(t.venue)} · ${e(D.fullDate(t.date))}</a>
        <div class="np-badges">${rating}${setName}${source}</div>
      </div>

      <div class="np-progress">
        <input class="range" id="np-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="Seek" />
        <div class="np-times"><span id="np-cur">0:00</span><span id="np-dur">${D.fmtTime(t.duration)}</span></div>
      </div>

      <div class="np-controls">
        <button class="icon-btn ${p.shuffle ? "active" : ""}" data-action="shuffle" id="np-shuffle" aria-label="Shuffle" aria-pressed="${p.shuffle}">${icon("shuffle")}</button>
        <button class="icon-btn" data-action="prev" aria-label="Previous track">${icon("skipBack")}</button>
        <button class="np-play" data-action="toggle" id="np-toggle" aria-label="Play or pause">${icon(p.playing ? "pause" : "play")}</button>
        <button class="icon-btn" data-action="next" aria-label="Next track">${icon("skipFwd")}</button>
        <button class="icon-btn ${p.repeat !== "off" ? "active" : ""}" data-action="repeat" id="np-repeat" aria-label="Repeat">${icon(p.repeat === "one" ? "repeatOne" : "repeat")}</button>
      </div>

      <div class="np-extra">
        <button class="pill-btn ${rem ? "on" : ""}" data-action="cycle-sleep" id="np-sleep" aria-label="Sleep timer">${icon("moon")}<span>${rem ? `Sleep · ${Math.ceil(rem / 60000)}m` : "Sleep timer"}</span></button>
        <div class="np-vol">
          ${icon("volume")}
          <input class="range" id="np-volume" type="range" min="0" max="1" step="0.01" value="${p.audio.volume}" aria-label="Volume" style="--track:${rangeGradient(p.audio.volume)}" />
        </div>
        <button class="pill-btn ${store.setting("visualizer") ? "on" : ""}" data-action="toggle-viz" aria-label="Toggle visualizer" aria-pressed="${store.setting("visualizer") ? "true" : "false"}">${icon("wave")}</button>
      </div>

      <section class="np-queue" id="np-queue">
        <h3>${p.context?.date ? "Setlist" : "Queue"} <span id="np-qcount"></span></h3>
        <div id="np-queue-list"></div>
      </section>`;
  }
}
