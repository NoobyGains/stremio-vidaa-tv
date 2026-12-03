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
