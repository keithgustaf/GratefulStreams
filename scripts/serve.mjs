// Tiny zero-dependency static server for Grateful Streams.
// Usage: node scripts/serve.mjs   (PORT=8080 to change the port)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "../public");
const PORT = Number(process.env.PORT) || 8000;
const HOST = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
};

const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://localhost");
    let pathname = decodeURIComponent(u.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const file = normalize(join(ROOT, pathname));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    const body = await readFile(file);
    const ext = extname(file).toLowerCase();
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": body.length,
      "X-Content-Type-Options": "nosniff",
      // Always revalidate so rebuilds and service-worker updates are picked up.
      "Cache-Control": ext === ".png" || ext === ".svg" ? "public, max-age=3600" : "no-cache",
    };
    if (ext === ".webmanifest") headers["Content-Type"] = "application/manifest+json";
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { "Content-Type": "text/plain" }).end("Server error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Grateful Streams is running\n`);
  console.log(`  Local:    http://localhost:${PORT}/`);
  for (const list of Object.values(networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === "IPv4" && !ni.internal) console.log(`  Network:  http://${ni.address}:${PORT}/`);
    }
  }
  console.log(`\n  On iPhone (same Wi-Fi): open the Network URL in Safari.\n  Note: offline/installable service worker needs HTTPS (or localhost); use the Install button for instructions.\n`);
});
