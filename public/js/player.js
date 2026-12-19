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

    this.audio.volume = Math.min(1, Math.max(0, Number(store.setting("volume")) || 0.85));
    this.#bindAudio();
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
  #bindAudio() {
    const a = this.audio;
    a.addEventListener("playing", () => {
      this.error = null;
      if (!this.logged && this.track) {
        this.logged = true;
        this.#logHistory(this.track);
      }
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
      this.#emit("state");
    });
    a.addEventListener("pause", () => {
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
      this.#emit("state");
    });
    a.addEventListener("timeupdate", () => this.#emit("time"));
    a.addEventListener("durationchange", () => this.#emit("time"));
    a.addEventListener("loadedmetadata", () => this.#emit("time"));
    a.addEventListener("ended", () => this.#handleEnded());
    a.addEventListener("error", () => {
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
    this.next(true);
  }

  next(auto = false) {
    if (!this.queue.length) return;
    if (auto && this.repeat === "one") {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    if (this.orderPos < this.order.length - 1) {
      this.orderPos++;
      this.#load(this.order[this.orderPos], true);
      return;
    }
    if (this.repeat === "all") {
      const n = this.queue.length;
      const start = this.shuffle ? Math.floor(Math.random() * n) : 0;
      this.#rebuildOrder(start);
      this.#load(this.order[this.orderPos], true);
      return;
    }
    if (!auto) return;
    // End of queue: leave the last track queued, paused at the end.
    this.#emit("state");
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
    this.audio.volume = vol;
    this.audio.muted = vol === 0;
    store.setSetting("volume", vol);
    this.#emit("state");
  }

  setShuffle(on) {
    this.shuffle = !!on;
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
    if (this.analyser) return;
    if (isIOS()) return; // keep background playback working on iPhone/iPad
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.sourceNode = this.ctx.createMediaElementSource(this.audio);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;
      this.sourceNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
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
