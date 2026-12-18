// Ambient starfield + audio-reactive radial spectrum for the full player.

import { player } from "./player.js";

// ------------------------------------------------------------ starfield
export function startStarfield(canvas) {
  const ctx = canvas.getContext("2d");
  let w = 0;
  let h = 0;
  let dpr = 1;
  let stars = [];
  let raf = 0;
  let last = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(150, Math.max(60, (w * h) / 14000)));
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() * 1.25 + 0.25,
      a: Math.random() * 0.55 + 0.15,
      sp: Math.random() * 0.05 + 0.012,
      ph: Math.random() * Math.PI * 2,
      hue: Math.random() < 0.25 ? 280 + Math.random() * 60 : 40 + Math.random() * 20,
    }));
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    if (t - last < 50) return;
    last = t;
    ctx.clearRect(0, 0, w, h);
    for (const s of stars) {
      s.y -= s.sp;
      if (s.y < -2) {
        s.y = h + 2;
        s.x = Math.random() * w;
      }
      const tw = 0.55 + 0.45 * Math.sin(t * 0.0012 + s.ph);
      ctx.beginPath();
      ctx.fillStyle = `hsla(${s.hue}, 85%, 82%, ${s.a * tw})`;
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  resize();
  window.addEventListener("resize", resize);
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", resize);
  };
}

// ------------------------------------------------------------ now playing viz
export class NowViz {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.raf = 0;
    this.hue = 280;
    this.hue2 = 190;
    this.last = 0;
    this.level = 0;
    this.running = false;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.onResize = this.resize.bind(this);
  }

  start(canvas, hue = 280, hue2 = 190) {
    this.stop();
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.hue = hue;
    this.hue2 = hue2;
    this.level = 0;
    this.running = true;
    window.addEventListener("resize", this.onResize);
    this.resize();
    this.last = 0;
    const loop = (t) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (t - this.last < 33) return;
      this.last = t;
      this.draw(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    this.canvas = null;
    this.ctx = null;
  }

  resize() {
    if (!this.canvas) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, rect.width);
    this.h = Math.max(1, rect.height);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  draw(t) {
    const ctx = this.ctx;
    if (!ctx || !this.w) return;
    const { w, h } = this;
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h * 0.46;
    const base = Math.min(w, h) * 0.29;
    const analyser = player.analyser;
    const playing = player.playing;
    const BARS = 48;

    let freq = null;
    let wave = null;
    if (analyser) {
      freq = new Uint8Array(analyser.frequencyBinCount);
      wave = new Uint8Array(analyser.fftSize);
      analyser.getByteFrequencyData(freq);
      analyser.getByteTimeDomainData(wave);
    }

    let bass = 0;
    if (freq) {
      for (let i = 1; i < 6; i++) bass += freq[i] || 0;
      bass /= 5 * 255;
    } else {
      bass = playing ? 0.35 + 0.25 * Math.sin(t * 0.004) : 0.05;
    }
    this.level += (bass - this.level) * 0.18;
    if (!playing) this.level *= 0.94;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    // Central glow
    const glowR = base * (1.55 + this.level * 0.55);
    const g = ctx.createRadialGradient(cx, cy, base * 0.2, cx, cy, glowR);
    g.addColorStop(0, `hsla(${this.hue}, 95%, 68%, ${0.36 + this.level * 0.4})`);
    g.addColorStop(0.55, `hsla(${this.hue2}, 90%, 58%, ${0.18 + this.level * 0.22})`);
    g.addColorStop(1, "hsla(0, 0%, 0%, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Radial spectrum bars
    ctx.lineCap = "round";
    for (let i = 0; i < BARS; i++) {
      const angle = (i / BARS) * Math.PI * 2 - Math.PI / 2;
      let v;
      if (freq) {
        const idx = Math.min(freq.length - 1, Math.floor(Math.pow(i / BARS, 1.35) * (freq.length * 0.72)) + 1);
        v = (freq[idx] || 0) / 255;
      } else {
        v = playing ? (Math.sin(t * 0.004 + i * 0.42) + 1) * 0.22 + 0.08 : 0.03;
      }
      // Mirror for symmetry, keep it organic.
      const mirror = i < BARS / 2 ? i : BARS - 1 - i;
      const val = i < BARS / 2 ? v : (freq ? (freq[Math.min(freq.length - 1, Math.floor(Math.pow(mirror / BARS, 1.35) * (freq.length * 0.72)) + 1)] || 0) / 255 : v);
      const len = base * (0.18 + (freq ? val : v) * 0.85);
      const r0 = base * (1.02 + this.level * 0.08);
      const x1 = cx + Math.cos(angle) * r0;
      const y1 = cy + Math.sin(angle) * r0;
      const x2 = cx + Math.cos(angle) * (r0 + len);
      const y2 = cy + Math.sin(angle) * (r0 + len);
      const hue = (this.hue + (i / BARS) * 110) % 360;
      ctx.strokeStyle = `hsla(${hue}, 92%, ${58 + val * 18}%, ${0.35 + val * 0.6})`;
      ctx.lineWidth = Math.max(2, base * 0.035);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Waveform ring
    ctx.beginPath();
    const R = base * 1.34;
    const N = 128;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      let amp;
      if (wave) {
        amp = ((wave[Math.floor((i / N) * wave.length)] || 128) - 128) / 128;
      } else {
        amp = playing ? Math.sin(t * 0.002 + i * 0.22) * 0.35 : 0;
      }
      const rr = R + amp * base * 0.22;
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = `hsla(${(this.hue + 40) % 360}, 100%, 76%, ${playing ? 0.55 : 0.18})`;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = `hsla(${this.hue}, 100%, 65%, 0.9)`;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();
  }
}
