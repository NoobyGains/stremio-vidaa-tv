// ═══════════════════════════════════════════════════════════════════════
// Polyfills the vendored WebTorrent (upstream/vendor/webtorrent/3.0.21)
// needs on TV browsers. Runs before torrents/webtorrent-streaming.js
// loads webtorrent.min.js.
// ═══════════════════════════════════════════════════════════════════════
// The bundle's uint8-util calls Uint8Array.prototype.toHex(),
// Uint8Array.fromHex() and Uint8Array.prototype.toBase64() with no
// fallback. Chrome ships them only from 140 (MDN browser-compat-data,
// javascript/builtins/Uint8Array.json), so on a Chromium 88 TV (VIDAA U6,
// issue #37) every torrent failed with "r.toBase64 is not a function"
// (seen on a real Chromium 88.0.4324 build). It also uses
// AbortSignal.timeout (Chrome 124; .torrent-URL download and web seeds)
// and crypto.randomUUID (Chrome 92; its OPFS chunk store when unnamed).
//
// Each one is defined ONLY if missing (modern browsers are untouched),
// non-enumerable like the native ones, and implemented to the spec for the
// arguments the bundle passes. The installed names are listed in
// window.__VIDAA_POLYFILLS__ for diagnostics and tests.
(function() {
    'use strict';
    var installed = [];
    var HEX = '0123456789abcdef';

    function define(obj, name, label, fn) {
        try {
            Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true, enumerable: false });
            installed.push(label);
        } catch (e) { /* frozen object: leave it, the caller reports its own error */ }
    }

    function toHex(bytes) {
        var out = '';
        for (var i = 0; i < bytes.length; i++) out += HEX.charAt(bytes[i] >> 4) + HEX.charAt(bytes[i] & 15);
        return out;
    }

    if (typeof Uint8Array === 'function') {
        if (typeof Uint8Array.prototype.toHex !== 'function') {
            define(Uint8Array.prototype, 'toHex', 'Uint8Array.prototype.toHex', function() {
                return toHex(this);
            });
        }
        if (typeof Uint8Array.fromHex !== 'function') {
            define(Uint8Array, 'fromHex', 'Uint8Array.fromHex', function(str) {
                if (typeof str !== 'string') throw new TypeError('Uint8Array.fromHex: input must be a string');
                if (str.length % 2 !== 0) throw new SyntaxError('Uint8Array.fromHex: odd number of hex digits');
                if (!/^[0-9a-fA-F]*$/.test(str)) throw new SyntaxError('Uint8Array.fromHex: invalid hex digit');
                var out = new Uint8Array(str.length / 2);
                for (var i = 0; i < out.length; i++) out[i] = parseInt(str.substr(i * 2, 2), 16);
                return out;
            });
        }
        if (typeof Uint8Array.prototype.toBase64 !== 'function' && typeof btoa === 'function') {
            define(Uint8Array.prototype, 'toBase64', 'Uint8Array.prototype.toBase64', function(options) {
                var alphabet = options && options.alphabet !== undefined ? options.alphabet : 'base64';
                if (alphabet !== 'base64' && alphabet !== 'base64url') {
                    throw new TypeError('Uint8Array.prototype.toBase64: alphabet must be "base64" or "base64url"');
                }
                var bin = '';
                for (var i = 0; i < this.length; i += 0x8000) {
                    bin += String.fromCharCode.apply(null, this.subarray(i, i + 0x8000));
                }
                var out = btoa(bin);
                if (alphabet === 'base64url') out = out.replace(/\+/g, '-').replace(/\//g, '_');
                if (options && options.omitPadding) out = out.replace(/=+$/, '');
                return out;
            });
        }
    }

    if (typeof AbortSignal === 'function' && typeof AbortController === 'function' &&
            typeof AbortSignal.timeout !== 'function') {
        define(AbortSignal, 'timeout', 'AbortSignal.timeout', function(ms) {
            var controller = new AbortController();
            setTimeout(function() {
                var reason;
                try { reason = new DOMException('signal timed out', 'TimeoutError'); } catch (e) { reason = undefined; }
                controller.abort(reason); // Chrome < 98 ignores the reason; the signal still aborts
            }, ms);
            return controller.signal;
        });
    }

    var c = window.crypto;
    if (c && typeof c.getRandomValues === 'function' && typeof c.randomUUID !== 'function') {
        define(c, 'randomUUID', 'crypto.randomUUID', function() {
            var b = c.getRandomValues(new Uint8Array(16));
            b[6] = (b[6] & 0x0f) | 0x40; // version 4
            b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
            var h = toHex(b);
            return h.substr(0, 8) + '-' + h.substr(8, 4) + '-' + h.substr(12, 4) + '-' + h.substr(16, 4) + '-' + h.substr(20, 12);
        });
    }

    window.__VIDAA_POLYFILLS__ = installed;
})();
