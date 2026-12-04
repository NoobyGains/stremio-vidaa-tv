var CACHE_NAME = '{{CACHE_NAME}}';
// Per release channel: 'stremio-vidaa-v' (stable) or 'stremio-vidaa-<channel>-v'.
// Stable and beta sites share one github.io origin, so neither may delete
// the other's cache.
var CACHE_PREFIX = '{{CACHE_PREFIX}}';
var ASSETS = {{ASSETS}};

// Two core engines ship (issue #37): the modern one at the root and a legacy
// one (no wasm reference types) under core-legacy/. Precache only the engine
// this device will run, using the same detector the page uses
// (patches/custom/wasm-detect.js, inlined by the build) — a modern TV never
// downloads the legacy 5 MB wasm. When detection is unsure, precache both.
// Whatever the page actually loads is also cached at runtime by the fetch
// handler below (.js/.wasm are app-shell requests), so a forced override
// (?core=legacy) works offline after one online load too.
var MODERN_ENGINE_ASSETS = {{MODERN_ENGINE_ASSETS}};
var LEGACY_ENGINE_ASSETS = {{LEGACY_ENGINE_ASSETS}};

/*{{WASM_DETECT}}*/

function precacheList() {
  var f = null;
  try { f = vidaaWasmFeatures(); } catch (e) { f = null; }
  if (f && f.modern) return ASSETS.concat(MODERN_ENGINE_ASSETS);
  if (f && !f.error) return ASSETS.concat(LEGACY_ENGINE_ASSETS);
  return ASSETS.concat(MODERN_ENGINE_ASSETS, LEGACY_ENGINE_ASSETS);
}

// WebTorrent's streaming-server service worker (pinned + vendored, see
// upstream/vendor/webtorrent/3.0.21/README.md). A fetch event only ever
// reaches the SW controlling the page, so its fetch listener must live HERE —
// registering dist/sw.min.js separately (its docs' scope './' suggestion)
// would displace this app shell worker. It only respondWith()s URLs under
// <scope>webtorrent/; everything else passes through to our handler below.
// Optional: if the script is missing the app shell works, torrent streaming
// just stays unavailable.
try { importScripts('./webtorrent-sw.min.js'); } catch (e) { /* torrent streaming unavailable */ }

self.addEventListener('install', function(e) {
  e.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(precacheList());
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function(e) {
  e.waitUntil(
    caches.keys().then(function(names) {
      return Promise.all(
        // Only delete OUR old caches. GitHub Pages project sites share one
        // origin (<user>.github.io), so other apps' caches live here too.
        names.filter(function(n) { return n !== CACHE_NAME && n.indexOf(CACHE_PREFIX) === 0; })
             .map(function(n) { return caches.delete(n); })
      );
    }).then(function() {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function(e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  if (req.url.indexOf(self.location.origin) !== 0) return;

  // WebTorrent streaming URLs (<origin>/webtorrent/...) belong to the
  // importScripts'd webtorrent worker above. Plain return — never
  // respondWith and never cache a media stream into the app shell cache.
  if (new URL(req.url).pathname.indexOf('/webtorrent') === 0) return;

  // Never touch media range requests. If we ever served video from the
  // same origin and this handler intercepted, Range semantics break and
  // seeking stops working. Defensive skip regardless of origin.
  if (req.headers && req.headers.get('range')) return;
  if (/\.(mkv|mp4|m4v|webm|m3u8|ts|mpd|mov)(\?|$)/i.test(req.url)) return;

  // Only construct normalized request when query string is present
  var normalizedRequest = req;
  if (req.url.indexOf('?') !== -1) {
    var url = new URL(req.url);
    url.search = '';
    normalizedRequest = new Request(url.toString());
  }

  function updateCacheFromNetwork() {
    return fetch(req).then(function(response) {
      if (response && response.status === 200) {
        var clone = response.clone();
        caches.open(CACHE_NAME).then(function(cache) {
          cache.put(normalizedRequest, clone);
        });
      }
      return response;
    });
  }

  var isAppShellRequest =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    req.destination === 'script' ||
    req.destination === 'worker' ||
    req.destination === 'font' ||
    req.url.endsWith('.html') ||
    req.url.endsWith('.js') ||
    req.url.endsWith('.wasm');

  if (isAppShellRequest) {
    e.respondWith(
      updateCacheFromNetwork().catch(function() {
        return caches.match(normalizedRequest);
      })
    );
    return;
  }

  e.respondWith(
    caches.match(normalizedRequest).then(function(cached) {
      var fetchPromise = updateCacheFromNetwork().catch(function() {
        return cached;
      });
      return cached || fetchPromise;
    })
  );
});

self.addEventListener('message', function(e) {
  if (e.data === 'skipWaiting') self.skipWaiting();
});
