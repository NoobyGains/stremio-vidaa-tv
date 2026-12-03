/*
 * Stremio Theater - Core chunk replacement
 * Loads v5 stremio-core-web (0.69.1) WASM backend via external Worker
 * Legacy engine for TVs without wasm reference types: stremio-core-web (0.57.0)
 * Replaces the original inline worker with v5's worker.js + WASM binary
 *
 * TWO engines ship (issue #37, see docs/SYNC.md "Two engines"):
 *   modern  v5-worker.js + stremio_core_web_bg.wasm at the app root
 *   legacy  core-legacy/v5-worker.js + its wasm (newest core-web WITHOUT
 *           reference types — Chromium < 96, e.g. VIDAA U6 on Chromium 88,
 *           cannot compile externref and showed "Something went wrong!")
 * The worker fetches its wasm relative to its own URL, so the sub-folder
 * engine loads its own wasm.
 * Choice: ?core=legacy|modern|auto (one page load) > localStorage
 * 'vidaa_core_engine' = legacy|modern (persistent, for support) > auto
 * detection (WebAssembly.validate on tiny modules, patches/custom/
 * wasm-detect.js). A detection error picks legacy: it runs everywhere the
 * modern one does. The choice is exposed as window.__VIDAA_CORE_ENGINE__
 * and shown in the diagnostics Debug Blob.
 *
 * Template: scripts/build.mjs fills the {{CORE_*_VERSION}} placeholders and
 * inlines wasm-detect.js at the WASM_DETECT marker.
 *
 * Module ids are the ones Theater 1.10.0's main.js requires off chunk 9114:
 * 6620 = blob-worker-loader polyfill (byte-identical body to 1.9.2's 2507),
 * 9861 = the worker factory main.js instantiates (`await n.e(9114).then(n.t.bind(n, 9861, 23))`).
 */
(self.webpackChunkstremio_theater = self.webpackChunkstremio_theater || []).push([
    [9114], {
        6620: A => {
            "use strict";
            A.exports = function(A, k, e, b) {
                var r = self || window;
                try {
                    try {
                        var a;
                        try {
                            a = new r.Blob([A]);
                        } catch (k) {
                            (a = new(r.BlobBuilder || r.WebKitBlobBuilder || r.MozBlobBuilder || r.MSBlobBuilder)).append(A), a = a.getBlob();
                        }
                        var f = r.URL || r.webkitURL,
                            i = f.createObjectURL(a),
                            B = new r[k](i, e);
                        return f.revokeObjectURL(i), B;
                    } catch (b) {
                        return new r[k]("data:application/javascript,".concat(encodeURIComponent(A)), e);
                    }
                } catch (A) {
                    if (!b) throw Error("Inline worker is not supported");
                    return new r[b](A);
                }
            };
        },
        9861: (A, k, e) => {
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

            var ENGINES = {
                modern: { url: 'v5-worker.js', version: '0.69.1' },
                legacy: { url: 'core-legacy/v5-worker.js', version: '0.57.0' }
            };
            // Newest localStorage schema the legacy engine can open (null =
            // unknown). The core refuses to downgrade storage ("Downgrade
            // storage schema version from 31 to 22 is not allowed"), so a
            // profile a newer core already wrote cannot boot on legacy.
            var LEGACY_SCHEMA = 22;
            var LS_KEY = 'vidaa_core_engine';

            function storedSchema() {
                try {
                    var n = parseInt(window.localStorage.getItem('schema_version'), 10);
                    return isNaN(n) ? null : n;
                } catch (err) { return null; }
            }

            function readOverride() {
                try {
                    var m = /[?&]core=(legacy|modern|auto)(?:[&#]|$)/.exec(window.location.search || '');
                    if (m) return { value: m[1], source: 'query' };
                } catch (err) {}
                try {
                    var v = window.localStorage ? window.localStorage.getItem(LS_KEY) : null;
                    if (v === 'legacy' || v === 'modern') return { value: v, source: 'localStorage' };
                } catch (err) {}
                return null;
            }

            function pickEngine() {
                var f;
                try { f = vidaaWasmFeatures(); }
                catch (err) { f = { modern: false, supported: {}, error: (err && err.message) || String(err) }; }
                var ov = readOverride();
                var mode, reason;
                if (ov && ov.value !== 'auto') {
                    mode = ov.value;
                    reason = 'override via ' + ov.source;
                } else if (f.modern) {
                    mode = 'modern';
                    reason = 'auto: browser supports every wasm feature the modern engine needs';
                } else if (f.error) {
                    mode = 'legacy';
                    reason = 'auto: detection failed (' + f.error + '), using the engine that runs everywhere';
                } else {
                    var missing = [];
                    for (var name in f.supported) {
                        if (Object.prototype.hasOwnProperty.call(f.supported, name) && !f.supported[name]) missing.push(name);
                    }
                    mode = 'legacy';
                    reason = 'auto: browser lacks wasm ' + missing.join(', ');
                }
                var schema = storedSchema();
                var warning = null;
                if (mode === 'legacy' && LEGACY_SCHEMA !== null && schema !== null && schema > LEGACY_SCHEMA) {
                    // Only reachable via an override or a browser downgrade: a
                    // TV that needs legacy never ran a newer core. Prefer a
                    // working app over a forced "Something went wrong!".
                    if (ov && ov.value === 'legacy' && f.modern) {
                        mode = 'modern';
                        reason = 'legacy override ignored: this profile was written by a newer core (storage schema ' + schema +
                            ') and the legacy engine refuses to downgrade it (max ' + LEGACY_SCHEMA + ') - clear the app data to use legacy';
                    } else {
                        warning = 'storage schema ' + schema + ' is newer than the legacy engine supports (' + LEGACY_SCHEMA +
                            '): the core will refuse to start until the app data is cleared';
                    }
                }
                return {
                    mode: mode,
                    version: ENGINES[mode].version,
                    url: ENGINES[mode].url,
                    reason: reason,
                    override: ov ? ov.value + ' (' + ov.source + ')' : null,
                    wasmFeatures: f.supported,
                    detectError: f.error,
                    storageSchema: schema,
                    warning: warning
                };
            }

            // Exposed for tests and support (window.__vidaaPickCoreEngine()
            // answers "what would this TV get?" without starting a worker).
            try {
                window.__vidaaDetectWasmFeatures = vidaaWasmFeatures;
                window.__vidaaPickCoreEngine = pickEngine;
            } catch (err) {}

            A.exports = function() {
                var sel = pickEngine();
                try { window.__VIDAA_CORE_ENGINE__ = sel; } catch (err) {}
                try {
                    console.log('[core] engine: ' + sel.mode + ' ' + sel.version + ' (' + sel.reason + ')');
                    if (sel.warning) console.error('[core] ' + sel.warning);
                } catch (err) {}
                try {
                    var w = new Worker(sel.url);
                    w.onerror = function(ev) {
                        console.error('[core] Worker error (' + sel.mode + ' ' + sel.version + '):', ev.message || ev);
                    };
                    return w;
                } catch(err) {
                    console.error('[core] Failed to create Worker:', err);
                    throw err;
                }
            };
        }
    }
]);
