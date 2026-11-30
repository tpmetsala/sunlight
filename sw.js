// sw.js — SunLight service worker: makes the installed app work offline.
//
// MAINTENANCE: bump CACHE (e.g. to "sunlight-v2") whenever any file listed in
// ASSETS changes, otherwise already-installed copies keep serving the old
// version. Then commit and redeploy to GitHub Pages.

"use strict";

const CACHE = "sunlight-v1";

const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./sun.js",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req).then((hit) =>
      hit ||
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match("./index.html")) // offline navigation fallback
    )
  );
});
