/* Grateful Streams — service worker
 * Caches the app shell, catalog and songs index for fast/offline use,
 * and keeps show setlists stale-while-revalidate.
 * Audio (archive.org) and Relisten API calls are never intercepted.
 *
 * Bump CACHE_VERSION whenever you rebuild the catalog/songs data or ship shell changes.
 */
const CACHE_VERSION = "v11";
const SHELL_CACHE = `tio-shell-${CACHE_VERSION}`;
const DATA_CACHE = `tio-data-${CACHE_VERSION}`;
const SHOWS_CACHE = `tio-shows-${CACHE_VERSION}`;
const SHOWS_MAX = 600;

const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "icons/icon.svg",
  "icons/logo.png",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/favicon-64.png",
  "js/app.js",
  "js/data.js",
  "js/icons.js",
  "js/np.js",
  "js/player.js",
  "js/searchview.js",
  "js/showview.js",
  "js/store.js",
  "js/ui.js",
  "js/views.js",
  "js/visualizer.js",
];
const DATA = ["data/catalog.json", "data/songs.json", "data/meta.json"];

const scope = self.registration.scope;
const abs = (p) => new URL(p, scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      const data = await caches.open(DATA_CACHE);
      // Fetch fresh copies so a version bump never precaches stale HTTP-cached files.
      const fresh = (urls) => urls.map((u) => new Request(abs(u), { cache: "reload" }));
      await Promise.all([shell.addAll(fresh(SHELL)), data.addAll(fresh(DATA))]);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, DATA_CACHE, SHOWS_CACHE]);
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("tio-") && !keep.has(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

async function trimShowCache() {
  const cache = await caches.open(SHOWS_CACHE);
  const keys = await cache.keys();
  if (keys.length <= SHOWS_MAX) return;
  // Delete oldest entries (Cache API keys keep insertion order).
  const excess = keys.length - SHOWS_MAX;
  for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
}

/** Cache-first with background refresh for the app shell. */
async function shellStrategy(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone());
  return res;
}

/** Network-first for navigations, falling back to the cached app shell. */
async function navigationStrategy(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(abs("index.html"), res.clone());
    return res;
  } catch {
    const cached =
      (await cache.match(abs("index.html"))) || (await cache.match(abs("./"))) || (await cache.match(request, { ignoreSearch: true }));
    if (cached) return cached;
    return new Response(
      "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><body style='background:#08060f;color:#f5efe6;font-family:system-ui;padding:2rem'><h1>Grateful Streams is offline</h1><p>Reconnect once to finish downloading the app, then it will work offline.</p></body>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

/** Stale-while-revalidate for catalog JSON and setlists. */
async function swr(request, cacheName, { max = 0, onPut = null } = {}) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then(async (res) => {
      if (res && res.ok) {
        await cache.put(request, res.clone());
        if (onPut) await onPut();
      }
      return res;
    })
    .catch(() => null);
  if (cached) return cached;
  const res = await network;
  if (res) return res;
  return new Response(JSON.stringify({ error: "offline" }), {
    status: 503,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("range")) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return; // archive.org, Relisten, etc. pass through untouched
  if (url.pathname.endsWith("/sw.js")) return;

  const rel = url.pathname.startsWith(new URL(scope).pathname)
    ? url.pathname.slice(new URL(scope).pathname.length)
    : url.pathname.replace(/^\//, "");

  if (req.mode === "navigate") {
    event.respondWith(navigationStrategy(req));
    return;
  }
  if (rel.startsWith("data/shows/") && rel.endsWith(".json")) {
    event.respondWith(swr(req, SHOWS_CACHE, { onPut: trimShowCache }));
    return;
  }
  if (rel === "data/catalog.json" || rel === "data/songs.json" || rel === "data/meta.json") {
    event.respondWith(swr(req, DATA_CACHE));
    return;
  }
  event.respondWith(shellStrategy(req));
});
