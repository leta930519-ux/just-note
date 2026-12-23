"use strict";

var CACHE_PREFIX = "just-note-pwa-";
var CACHE_NAME = CACHE_PREFIX + "v5";
var APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./cloud-backup.js",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(APP_SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) return caches.delete(key);
          return Promise.resolve(false);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request)
      .then(function (cached) {
        if (cached) return cached;
        return fetch(request)
          .then(function (response) {
            if (response.ok && response.type === "basic") {
              return caches.open(CACHE_NAME)
                .then(function (cache) { return cache.put(request, response.clone()); })
                .then(function () { return response; });
            }
            return response;
          })
          .catch(function () {
            if (request.mode === "navigate") return caches.match("./index.html");
            return Response.error();
          });
      })
  );
});
