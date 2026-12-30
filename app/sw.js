/* Service worker: lets Recycle.me work offline.
 * - App files: cached on install, served cache-first (updated when VERSION changes).
 * - Site data: network-first, falls back to the last saved copy.
 * - Map tiles: cached as you view them (capped), so areas you've looked at work offline.
 */
const VERSION = "v1";
const APP_CACHE = `app-${VERSION}`;
const DATA_CACHE = "data";
const TILE_CACHE = "tiles";
const MAX_TILES = 1500;
const APP_FILES = [
  "./", "index.html", "styles.css", "app.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css",
  "vendor/leaflet/images/marker-icon.png", "vendor/leaflet/images/marker-icon-2x.png",
  "vendor/leaflet/images/marker-shadow.png", "vendor/leaflet/images/layers.png",
];

self.addEventListener("install", e => {
  e.waitUntil(Promise.all([
    caches.open(APP_CACHE).then(c => c.addAll(APP_FILES)),
    // The page loads its data before this worker takes over on a first visit, so save a copy here too.
    caches.open(DATA_CACHE).then(c => c.add("data/locations.json")).catch(() => {}),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k.startsWith("app-") && k !== APP_CACHE).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

async function trimTiles() {
  const c = await caches.open(TILE_CACHE);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Map tiles: cache-first, saved as viewed
  if (url.hostname.endsWith("tile.openstreetmap.org")) {
    e.respondWith(caches.open(TILE_CACHE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") { c.put(req, res.clone()); trimTiles(); }
        return res;
      } catch {
        return new Response("", { status: 504 });
      }
    }));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Site data: network-first so updates show up, offline falls back to saved copy
  if (url.pathname.endsWith("/data/locations.json")) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(DATA_CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.open(DATA_CACHE).then(c => c.match(req))));
    return;
  }

  // App files: cache-first, then network
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req)));
});
