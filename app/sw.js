var CACHE_NAME = 'stremio-vidaa-v10-81d0486';
// Per release channel: 'stremio-vidaa-v' (stable) or 'stremio-vidaa-<channel>-v'.
// Stable and beta sites share one github.io origin, so neither may delete
// the other's cache.
var CACHE_PREFIX = 'stremio-vidaa-v';
var ASSETS = [
  "./",
  "./PlusJakartaSans.ttf",
  "./addons.chunk.js",
  "./checker.svg",
  "./core.chunk.js",
  "./details.chunk.js",
  "./discover.chunk.js",
  "./empty.png",
  "./home.chunk.js",
  "./icon.png",
  "./index.html",
  "./library.chunk.js",
  "./login.chunk.js",
  "./logo.png",
  "./main.js",
  "./player.chunk.js",
  "./runtime.js",
  "./search.chunk.js",
  "./service.js",
  "./settings.chunk.js",
  "./translations0.chunk.js",
  "./translations1.chunk.js",
  "./translations10.chunk.js",
  "./translations11.chunk.js",
  "./translations12.chunk.js",
  "./translations13.chunk.js",
  "./translations14.chunk.js",
  "./translations15.chunk.js",
  "./translations16.chunk.js",
  "./translations17.chunk.js",
  "./translations18.chunk.js",
  "./translations19.chunk.js",
  "./translations2.chunk.js",
  "./translations20.chunk.js",
  "./translations21.chunk.js",
  "./translations22.chunk.js",
  "./translations23.chunk.js",
  "./translations24.chunk.js",
  "./translations25.chunk.js",
  "./translations26.chunk.js",
  "./translations27.chunk.js",
  "./translations28.chunk.js",
  "./translations29.chunk.js",
  "./translations3.chunk.js",
  "./translations30.chunk.js",
  "./translations31.chunk.js",
  "./translations32.chunk.js",
  "./translations33.chunk.js",
  "./translations34.chunk.js",
  "./translations35.chunk.js",
  "./translations36.chunk.js",
  "./translations37.chunk.js",
  "./translations38.chunk.js",
  "./translations39.chunk.js",
  "./translations4.chunk.js",
  "./translations40.chunk.js",
  "./translations41.chunk.js",
  "./translations42.chunk.js",
  "./translations43.chunk.js",
  "./translations44.chunk.js",
  "./translations45.chunk.js",
  "./translations46.chunk.js",
  "./translations47.chunk.js",
  "./translations48.chunk.js",
  "./translations49.chunk.js",
  "./translations5.chunk.js",
  "./translations6.chunk.js",
  "./translations7.chunk.js",
  "./translations8.chunk.js",
  "./translations9.chunk.js",
  "./video.chunk.js",
  "./webOSTV.js",
  "./webtorrent-sw.min.js",
  "./webtorrent.min.js"
];

// Two core engines ship (issue #37): the modern one at the root and a legacy
// one (no wasm reference types) under core-legacy/. Precache only the engine
// this device will run, using the same detector the page uses
// (patches/custom/wasm-detect.js, inlined by the build) — a modern TV never
// downloads the legacy 5 MB wasm. When detection is unsure, precache both.
// Whatever the page actually loads is also cached at runtime by the fetch
// handler below (.js/.wasm are app-shell requests), so a forced override
// (?core=legacy) works offline after one online load too.
var MODERN_ENGINE_ASSETS = ["./stremio_core_web_bg.wasm","./v5-worker.js"];
var LEGACY_ENGINE_ASSETS = ["./core-legacy/stremio_core_web_bg.wasm","./core-legacy/v5-worker.js"];

// ── vidaa wasm feature detection (ES5) ─────────────────────────────────
// Single source, inlined by scripts/build.mjs into core.chunk.js (engine
// choice, page side) and sw.js (which engine to precache). Do not copy it.
//
// The modern engine (stremio-core-web >= 0.58.0) is compiled with
// +reference-types +multivalue +bulk-memory +nontrapping-fptoint. Chromium
// only ships reference types (externref) from 96 (webassembly.org/features),
// so Chromium 88 TVs (Hisense VIDAA U6, issue #37) fail with
// "CompileError: WebAssembly.compile(): invalid value type 'externref'".
// Each entry below is a tiny module that uses exactly one of those features;
// WebAssembly.validate() is false where the feature is missing. Keys are the
// wasm `target_features` names: build.mjs fails if the modern engine needs a
// feature (beyond what the legacy engine needs too) that is not tested here.
// The module bytes follow GoogleChromeLabs/wasm-feature-detect 1.10.1; the
// reference-types one uses an externref param (the construct that fails).
var VIDAA_WASM_FEATURE_TESTS = {
    // (module (func (param externref) ref.null extern drop))
    'reference-types': [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 1, 111, 0, 3, 2, 1, 0, 10, 7, 1, 5, 0, 208, 111, 26, 11],
    // (module (func (result i32 i32) i32.const 0 i32.const 0))
    'multivalue': [0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 0, 2, 127, 127, 3, 2, 1, 0, 10, 8, 1, 6, 0, 65, 0, 65, 0, 11],
    // (module (memory 1) (func i32.const 0 i32.const 0 i32.const 0 memory.copy))
    'bulk-memory': [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 5, 3, 1, 0, 1, 10, 14, 1, 12, 0, 65, 0, 65, 0, 65, 0, 252, 10, 0, 0, 11],
    // (module (func f32.const 0 i32.trunc_sat_f32_s drop))
    'nontrapping-fptoint': [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 12, 1, 10, 0, 67, 0, 0, 0, 0, 252, 0, 26, 11]
};

// Returns { modern: bool, supported: { feature: bool }, error: string|null }.
// Never throws. modern is true only when every test validated; a test that
// THROWS counts as unsupported and is reported in `error` (callers treat an
// error as "unsure": the page falls back to the legacy engine, the service
// worker precaches both engines).
function vidaaWasmFeatures() {
    var out = { modern: false, supported: {}, error: null };
    try {
        if (typeof WebAssembly !== 'object' || !WebAssembly || typeof WebAssembly.validate !== 'function') {
            out.error = 'WebAssembly.validate unavailable';
            return out;
        }
        var all = true;
        for (var name in VIDAA_WASM_FEATURE_TESTS) {
            if (!Object.prototype.hasOwnProperty.call(VIDAA_WASM_FEATURE_TESTS, name)) continue;
            var ok = false;
            try {
                ok = WebAssembly.validate(new Uint8Array(VIDAA_WASM_FEATURE_TESTS[name])) === true;
            } catch (e) {
                ok = false;
                if (!out.error) out.error = name + ': ' + ((e && e.message) || String(e));
            }
            out.supported[name] = ok;
            if (!ok) all = false;
        }
        out.modern = all;
    } catch (e) {
        out.modern = false;
        out.error = (e && e.message) || String(e);
    }
    return out;
}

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
