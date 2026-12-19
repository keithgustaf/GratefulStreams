// Audio playback engine: queue, shuffle, repeat, Media Session, sleep timer,
// history logging and a Web Audio analyser for the visualizer.

import { store } from "./store.js";

// iOS suspends Web Audio contexts when the app is backgrounded. Once the
// audio element is routed through an AudioContext, that suspension stops
// playback when you swipe back to the Home Screen. Plain <audio> playback
// continues in the background, so on iOS we never create the analyser graph
// and the visualizer falls back to its synthetic animation.
function isIOS() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports itself as macOS.
  return (navigator.maxTouchPoints || 0) > 1 && /Mac/i.test(navigator.platform || "");
}

class Player extends EventTarget {
  constructor(audio) {
    super();
    this.audio = audio;
    // Second element that quietly buffers the next track so the handoff
    // between songs is instant instead of a network round-trip.
    this.spare = document.createElement("audio");
    this.spare.crossOrigin = "anonymous";
    this.spare.preload = "auto";
    this.spare.setAttribute("playsinline", "");
    document.body.appendChild(this.spare);
    this.preloadIndex = null;
    this.pendingWrapStart = null;
    this.queue = [];
    this.index = -1;
    this.order = [];
    this.orderPos = 0;
    this.shuffle = false;
    this.repeat = "off"; // off | all | one
    this.context = null; // { kind, label }
    this.logged = false;
    this.error = null;
    this.sleepEndsAt = 0;
    this.sleepTimer = null;
    this.sleepTick = null;
    this.ctx = null;
    this.sourceNode = null;
    this.analyser = null;
    this.analyserFor = null;
    this.sources = null;

    this.#applyVolume();
    this.#bindAudio(this.audio);
    this.#bindAudio(this.spare);
    this.#bindMediaSession();
  }

  // ---- helpers ---------------------------------------------------------
  get track() {
    return this.queue[this.index] || null;
  }
  get playing() {
    return !this.audio.paused && !this.audio.ended;
  }
  get currentTime() {
    return this.audio.currentTime || 0;
  }
  get duration() {
    if (isFinite(this.audio.duration) && this.audio.duration > 0) return this.audio.duration;
    return this.track?.duration || 0;
  }
  get hasQueue() {
    return this.queue.length > 0 && !!this.track;
  }
  #emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // ---- audio bindings --------------------------------------------------
  // Both elements share these handlers; only events from the active one count.
  #bindAudio(a) {
    const active = () => a === this.audio;
    a.addEventListener("playing", () => {
      if (!active()) return;
      this.error = null;
      if (!this.logged && this.track) {
        this.logged = true;
        this.#logHistory(this.track);
      }
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
      this.#emit("state");
    });
    a.addEventListener("pause", () => {
      if (!active()) return;
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
      this.#emit("state");
    });
    a.addEventListener("timeupdate", () => {
      if (!active()) return;
      this.#emit("time");
      this.#maybePreload();
    });
    a.addEventListener("durationchange", () => {
      if (active()) this.#emit("time");
    });
    a.addEventListener("loadedmetadata", () => {
      if (!active()) return;
      this.#emit("time");
      this.#maybePreload();
    });
    a.addEventListener("ended", () => {
      if (active()) this.#handleEnded();
    });
    a.addEventListener("error", () => {
      if (!active()) return;
      const t = this.track;
      this.error = "Couldn't load audio. Check your connection.";
      this.#emit("error", { message: this.error, track: t });
      this.#emit("state");
    });
  }

  #logHistory(track) {
    store.addHistory({
      date: track.date,
      title: track.title,
      venue: track.venue,
      location: track.location,
      sourceId: track.sourceId,
      identifier: track.identifier,
      file: track.file,
      duration: track.duration,
      setName: track.setName,
    });
  }

  // ---- queue -----------------------------------------------------------
  #shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  #rebuildOrder(startIndex) {
    const n = this.queue.length;
    const indices = Array.from({ length: n }, (_, i) => i);
    if (!this.shuffle) {
      this.order = indices;
      this.orderPos = startIndex;
    } else {
      const rest = indices.filter((i) => i !== startIndex);
      this.#shuffleArray(rest);
      this.order = [startIndex, ...rest];
      this.orderPos = 0;
    }
  }

  playQueue(tracks, startIndex = 0, context = {}) {
    const playable = tracks.filter((t) => t.url);
    if (!playable.length) {
      this.#emit("error", { message: "No playable tracks in this set." });
      return false;
    }
    startIndex = Math.max(0, Math.min(startIndex, playable.length - 1));
    this.queue = playable;
    this.context = context;
    this.error = null;
    this.pendingWrapStart = null;
    this.#cancelPreload();
    this.#rebuildOrder(startIndex);
    this.#emit("queue");
    this.#load(this.order[this.orderPos], true);
    return true;
  }

  addToQueue(tracks) {
    const playable = (Array.isArray(tracks) ? tracks : [tracks]).filter((t) => t?.url);
    if (!playable.length) return 0;
    if (!this.hasQueue) {
      this.playQueue(playable, 0, { label: "Up next" });
      return playable.length;
    }
    const start = this.queue.length;
    this.queue.push(...playable);
    this.pendingWrapStart = null;
    this.#cancelPreload();
    const current = this.index;
    if (this.shuffle) {
      const newIdx = playable.map((_, i) => start + i);
      this.order.splice(this.orderPos + 1, 0, ...this.#shuffleArray(newIdx));
    } else {
      this.order = this.queue.map((_, i) => i);
      this.orderPos = current;
    }
    this.#emit("queue");
    return playable.length;
  }

  jumpToQueue(index) {
    if (index < 0 || index >= this.queue.length) return;
    const pos = this.order.indexOf(index);
    if (pos >= 0) {
      this.orderPos = pos;
      this.#load(index, true);
    }
  }

  clearQueue() {
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.#cancelPreload();
    this.pendingWrapStart = null;
    this.queue = [];
    this.order = [];
    this.index = -1;
    this.orderPos = 0;
    this.logged = false;
    this.context = null;
    this.#emit("queue");
    this.#emit("state");
  }

  // ---- transport -------------------------------------------------------
  #load(index, autoplay) {
    const track = this.queue[index];
    if (!track) return;
    this.index = index;
    this.logged = false;
    this.error = null;
    this.#cancelPreload();
    this.audio.src = track.url;
    this.#updateMediaSession(track);
    this.#emit("track", { track });
    this.#emit("time");
    if (autoplay) this.play();
  }

  play() {
    if (!this.track) return Promise.resolve();
    this.#ensureAnalyser();
    if (this.ctx?.state === "suspended") this.ctx.resume().catch(() => {});
    const p = this.audio.play();
    if (p && typeof p.then === "function") {
      return p.catch((err) => {
        if (err?.name !== "AbortError") {
          this.error = "Tap play to start listening.";
          this.#emit("error", { message: this.error });
          this.#emit("state");
        }
      });
    }
    return Promise.resolve();
  }

  pause() {
    this.audio.pause();
  }

  toggle() {
    if (!this.track) return false;
    if (this.playing) this.pause();
    else this.play();
    return true;
  }

  #handleEnded() {
    this.#emit("state");
    if (this.repeat === "one") {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    const target = this.#takeNext();
    if (target == null) {
      // End of queue: leave the last track queued, paused at the end.
      this.#emit("state");
      return;
    }
    // If the next track is already buffered, hand off to it instantly.
    if (this.preloadIndex === target) this.#handoff(target);
    else this.#load(target, true);
  }

  next(auto = false) {
    if (!this.queue.length) return;
    if (auto && this.repeat === "one") {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    const target = this.#takeNext();
    if (target == null) {
      if (auto) this.#emit("state");
      return;
    }
    this.#load(target, true);
  }

  // Advance the queue position and return the queue index to play next.
  #takeNext() {
    if (!this.queue.length) return null;
    if (this.orderPos < this.order.length - 1) {
      this.orderPos++;
      this.pendingWrapStart = null;
      return this.order[this.orderPos];
    }
    if (this.repeat === "all") {
      const start = this.pendingWrapStart ?? (this.shuffle ? Math.floor(Math.random() * this.queue.length) : 0);
      this.#rebuildOrder(start);
      this.pendingWrapStart = null;
      return this.order[this.orderPos];
    }
    return null;
  }

  // The queue index #takeNext() would return, without consuming it.
  #peekNext() {
    if (!this.queue.length || !this.order.length) return null;
    if (this.orderPos < this.order.length - 1) return this.order[this.orderPos + 1];
    if (this.repeat === "all") {
      if (this.pendingWrapStart == null) {
        this.pendingWrapStart = this.shuffle ? Math.floor(Math.random() * this.queue.length) : 0;
      }
      return this.pendingWrapStart;
    }
    return null;
  }

  // ---- seamless transitions -------------------------------------------
  #preloadNext() {
    const target = this.#peekNext();
    if (target == null) return;
    if (this.preloadIndex === target && this.spare.getAttribute("src")) return;
    const track = this.queue[target];
    if (!track?.url) return;
    this.preloadIndex = target;
    this.spare.src = track.url;
    this.spare.load();
  }

  #cancelPreload() {
    this.preloadIndex = null;
    if (this.spare.getAttribute("src")) {
      this.spare.removeAttribute("src");
      this.spare.load();
    }
  }

  #maybePreload() {
    if (this.repeat === "one") return;
    const a = this.audio;
    if (!this.track || a.paused) return;
    const d = isFinite(a.duration) && a.duration > 0 ? a.duration : this.track.duration || 0;
    if (!d || d - a.currentTime > 30) return;
    this.#preloadNext();
  }

  // Swap the pre-buffered element in as the active player.
  #handoff(target) {
    const finished = this.audio;
    this.audio = this.spare;
    this.spare = finished;
    this.preloadIndex = null;
    this.index = target;
    this.logged = false;
    this.error = null;
    finished.pause();
    this.#applyVolume();
    this.#updateMediaSession(this.track);
    this.#emit("track", { track: this.track });
    this.#emit("time");
    this.#ensureAnalyser();
    const p = this.audio.play();
    if (p && typeof p.then === "function") {
      p.catch((err) => {
        if (err?.name === "AbortError") return;
        // iOS can refuse autoplay on a freshly swapped element; fall back to
        // loading the track into the element that just finished.
        const blocked = this.audio;
        this.audio = this.spare;
        this.spare = blocked;
        this.#load(target, true);
      });
    }
  }

  #applyVolume() {
    const stored = store.setting("volume");
    const vol = stored == null ? 0.85 : Math.max(0, Math.min(1, Number(stored)));
    this.audio.volume = vol;
    this.audio.muted = vol === 0;
  }

  prev() {
    if (!this.queue.length) return;
    if (this.audio.currentTime > 3 || this.orderPos === 0) {
      this.audio.currentTime = 0;
      if (this.audio.paused && this.track) this.play();
      return;
    }
    this.orderPos--;
    this.#load(this.order[this.orderPos], true);
  }

  seek(sec) {
    if (!this.track) return;
    const d = this.duration || 0;
    const t = Math.max(0, Math.min(d, Number(sec) || 0));
    if (isFinite(t)) this.audio.currentTime = t;
    this.#emit("time");
  }

  seekBy(delta) {
    this.seek(this.currentTime + delta);
  }

  setVolume(v) {
    const vol = Math.max(0, Math.min(1, Number(v)));
    store.setSetting("volume", vol);
    this.#applyVolume();
    this.#emit("state");
  }

  setShuffle(on) {
    this.shuffle = !!on;
    this.pendingWrapStart = null;
    this.#cancelPreload();
    if (this.queue.length) {
      if (this.shuffle) {
        this.#rebuildOrder(this.index >= 0 ? this.index : 0);
      } else {
        this.order = this.queue.map((_, i) => i);
        this.orderPos = Math.max(0, this.index);
      }
    }
    this.#emit("state");
  }

  setRepeat(mode) {
    this.repeat = mode;
    this.pendingWrapStart = null;
    this.#cancelPreload();
    this.#emit("state");
  }

  cycleRepeat() {
    this.setRepeat(this.repeat === "off" ? "all" : this.repeat === "all" ? "one" : "off");
  }

  // ---- sleep timer -----------------------------------------------------
  setSleep(minutes) {
    this.clearSleep();
    if (!minutes) {
      this.#emit("state");
      return;
    }
    this.sleepEndsAt = Date.now() + minutes * 60000;
    this.sleepTimer = setTimeout(() => {
      this.pause();
      this.clearSleep();
      this.#emit("sleep", { done: true });
    }, minutes * 60000);
    this.sleepTick = setInterval(() => this.#emit("state"), 1000);
    this.#emit("state");
  }
  clearSleep() {
    if (this.sleepTimer) clearTimeout(this.sleepTimer);
    if (this.sleepTick) clearInterval(this.sleepTick);
    this.sleepTimer = null;
    this.sleepTick = null;
    this.sleepEndsAt = 0;
  }
  sleepRemaining() {
    return this.sleepEndsAt ? Math.max(0, this.sleepEndsAt - Date.now()) : 0;
  }

  // ---- analyser --------------------------------------------------------
  #ensureAnalyser() {
    if (isIOS()) return; // keep background playback working on iPhone/iPad
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!this.ctx) {
        this.ctx = new AC();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.smoothingTimeConstant = 0.82;
        this.analyser.connect(this.ctx.destination);
        this.sources = new WeakMap();
      }
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      // The active element can change when tracks hand off, so re-route the
      // analyser to whichever element is playing now.
      if (this.analyserFor === this.audio) return;
      this.sourceNode?.disconnect();
      let src = this.sources.get(this.audio);
      if (!src) {
        src = this.ctx.createMediaElementSource(this.audio);
        this.sources.set(this.audio, src);
      }
      src.connect(this.analyser);
      this.sourceNode = src;
      this.analyserFor = this.audio;
    } catch (err) {
      console.warn("Web Audio unavailable:", err);
      this.analyser = null;
    }
  }

  // ---- Media Session (lock screen / control center) --------------------
  #bindMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const safe = (action, fn) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* unsupported action */
      }
    };
    safe("play", () => this.play());
    safe("pause", () => this.pause());
    safe("stop", () => {
      this.pause();
      this.seek(0);
    });
    safe("previoustrack", () => this.prev());
    safe("nexttrack", () => this.next());
    safe("seekto", (d) => {
      if (d.seekTime != null) this.seek(d.seekTime);
    });
    safe("seekbackward", (d) => this.seekBy(-(d.seekOffset || 15)));
    safe("seekforward", (d) => this.seekBy(d.seekOffset || 15));
  }

  #updateMediaSession(track) {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: track.title,
        artist: "Grateful Dead",
        album: `${track.venue} · ${track.date}`,
        artwork: [
          { src: new URL("../icons/icon-512.png", import.meta.url).href, sizes: "512x512", type: "image/png" },
          { src: new URL("../icons/icon-180.png", import.meta.url).href, sizes: "180x180", type: "image/png" },
        ],
      });
      this.#setPositionState();
    } catch {
      /* ignore */
    }
  }

  #setPositionState() {
    if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    try {
      if (!this.duration || !isFinite(this.duration)) return;
      navigator.mediaSession.setPositionState({
        duration: this.duration,
        playbackRate: 1,
        position: Math.min(this.currentTime, this.duration),
      });
    } catch {
      /* ignore */
    }
  }

  updateMediaPosition() {
    this.#setPositionState();
  }
}

export const player = new Player(document.getElementById("audio"));
