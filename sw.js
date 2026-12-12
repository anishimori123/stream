// Service worker: caches the app's own files so it opens fast and installs as an app.
// Live TV streams are NOT cached (they always come from the internet).
const CACHE = "stream-v0.6.6";
const LOUNGE = ["lounge/src/core/namespace.js", "lounge/src/core/dsp.js", "lounge/src/core/worklet.js", "lounge/src/core/settings.js", "lounge/src/core/presets.js", "lounge/src/core/meter.js", "lounge/src/effects/dynamics/compressor/compressor.js", "lounge/src/effects/dynamics/limiter/limiter.js", "lounge/src/effects/dynamics/punch/punch.js", "lounge/src/effects/dynamics/multiband/multiband.js", "lounge/src/effects/eq/tone-eq/tone-eq.js", "lounge/src/effects/eq/user-eq/user-eq.js", "lounge/src/effects/reverb/room-reverb/room-reverb.js", "lounge/src/effects/spatial/stereo/stereo.js", "lounge/src/effects/saturation/exciter/exciter.js", "lounge/src/effects/bass/bass-enhancer/bass-enhancer.js", "lounge/src/effects/chains/car-enhancer/car-enhancer.js", "lounge/src/effects/monitor/car-check/car-check.js", "lounge/src/effects/mastering/auto-match/auto-match.js", "lounge/src/engine.js", "lounge/src/effects/bass/bass-enhancer/bass-enhancer-worklet.js", "lounge/src/effects/dynamics/compressor/compressor-worklet.js", "lounge/src/effects/dynamics/limiter/limiter-worklet.js"];
const SHELL = ["./", "index.html", "style.css", "app.js", "podcasts.js", "mixtapes.js", "lounge.js", "channels.json", "podcasts.json", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.concat(LOUNGE))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // streams, YouTube, CDN: go straight to the internet
  // Network first (so updates show up), fall back to cache when offline.
  e.respondWith(
    // cache: "no-cache" = ask GitHub "is there a newer file?" every time, never use the browser's old copy.
    // (A page request can't be copied with options, so for the page itself we pass just its address.)
    fetch(e.request.mode === "navigate" ? e.request.url : e.request, { cache: "no-cache" })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
