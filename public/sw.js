const CACHE = "shamel-static-v3";
const OFFLINE_PATH = "/offline.html";
const PRECACHE_URLS = [OFFLINE_PATH, "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png"];
const STATIC_PATH = /^\/(assets|icons)\/|^\/manifest\.json$/;
const LIVE_DATA_PATH = /^\/(_serverFn|api)\//;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (LIVE_DATA_PATH.test(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkOnlyWithOfflinePage(request));
    return;
  }

  if (STATIC_PATH.test(url.pathname)) {
    event.respondWith(cacheFirstStatic(request));
  }
});

function networkOnlyWithOfflinePage(request) {
  return fetch(request).catch(async () => (await caches.match(OFFLINE_PATH)) ?? Response.error());
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok && !isHtml(response)) cache.put(request, response.clone());
  return response;
}

function isHtml(response) {
  return (response.headers.get("content-type") ?? "").includes("text/html");
}
