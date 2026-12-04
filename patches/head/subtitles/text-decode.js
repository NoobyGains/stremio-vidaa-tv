// ═══════════════════════════════════════════════════════════
// External subtitles: text encoding and plain-text clean-up
// ═══════════════════════════════════════════════════════════
// Theater reads a subtitle file with response.text(), which always decodes
// UTF-8. Older subtitle files are often in a legacy encoding (Windows-1251
// Cyrillic, Windows-1253 Greek, GBK Chinese, …) and came out as rows of "�".
// With a streaming server the file goes through the server's /subtitles.vtt
// converter first; without one (the usual case on a TV) nothing converted it.
//
//   __vidaaDecodeSubtitle(buffer, lang)  bytes -> text. UTF-8 (and UTF-16
//       with a byte-order mark) are detected from the bytes; anything else
//       is decoded with the legacy encoding that goes with the track's
//       language, Windows-1252 when the language says nothing.
//   __vidaaCleanSubtitleText(text)       removes ASS/SSA override tags such
//       as {\an8} or {\i1} that some SRT files carry and that were shown
//       as literal text.
//
// Both are called from the HTML-subtitles engine through chunk edits
// (patches/chunk-edits/video.chunk.js.json). Upstream stremio-video fixed
// the same two things for its newer TV app (Stremio Tech Update #89).
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('sub-text');

    // Track language (ISO 639-1 / 639-2, lower case) -> legacy encoding.
    var BY_LANG = {};
    function map(encoding, langs) {
        for (var i = 0; i < langs.length; i++) BY_LANG[langs[i]] = encoding;
    }
    map('windows-1251', ['rus', 'ru', 'ukr', 'uk', 'bul', 'bg', 'srp', 'sr', 'mkd', 'mac', 'mk', 'bel', 'be', 'kaz', 'kk']);
    map('windows-1253', ['ell', 'gre', 'el']);
    map('windows-1250', ['pol', 'pl', 'ces', 'cze', 'cs', 'slk', 'slo', 'sk', 'hun', 'hu', 'ron', 'rum', 'ro', 'hrv', 'hr', 'slv', 'sl', 'bos', 'bs', 'sqi', 'alb', 'sq']);
    map('windows-1254', ['tur', 'tr']);
    map('windows-1255', ['heb', 'he', 'iw']);
    map('windows-1256', ['ara', 'ar', 'fas', 'per', 'fa', 'urd', 'ur']);
    map('windows-1257', ['lit', 'lt', 'lav', 'lv', 'est', 'et']);
    map('windows-1258', ['vie', 'vi']);
    map('windows-874', ['tha', 'th']);
    map('gb18030', ['chi', 'zho', 'zh', 'zhs', 'zh-cn', 'chs']);
    map('big5', ['zht', 'zh-tw', 'zh-hk', 'cht']);
    map('shift_jis', ['jpn', 'ja']);
    map('euc-kr', ['kor', 'ko']);

    function decodeWith(encoding, bytes, fatal) {
        return new TextDecoder(encoding, { fatal: !!fatal }).decode(bytes);
    }

    // What the bytes themselves say: 'utf-8', 'utf-16le', 'utf-16be' or ''.
    function sniff(bytes) {
        var n = bytes.length;
        if (n >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
        if (n >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
        if (n >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
        try {
            decodeWith('utf-8', bytes, true);
            return 'utf-8';
        } catch (e) {}
        return '';
    }

    function encodingFor(bytes, lang) {
        var sniffed = sniff(bytes);
        if (sniffed) return sniffed;
        var key = String(lang || '').toLowerCase();
        return BY_LANG[key] || BY_LANG[key.split(/[-_]/)[0]] || 'windows-1252';
    }

    window.__vidaaDecodeSubtitle = function(buffer, lang) {
        var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        var encoding = encodingFor(bytes, lang);
        try {
            var text = decodeWith(encoding, bytes, false);
            if (encoding !== 'utf-8') log('Decoded subtitles as ' + encoding + ' (track language: ' + (lang || 'none') + ')');
            return text;
        } catch (e) {
            // An encoding label this browser does not know.
            log.warn('Decoder for ' + encoding + ' unavailable, falling back to UTF-8');
            return decodeWith('utf-8', bytes, false);
        }
    };
    window.__vidaaSubtitleEncodingFor = function(buffer, lang) {
        return encodingFor(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer), lang);
    };

    // ASS/SSA override blocks: "{\an8}", "{\i1}", "{\pos(10,20)\fs30}".
    var OVERRIDE_TAG = /\{\\[^}\r\n]*\}/g;
    window.__vidaaCleanSubtitleText = function(text) {
        if (typeof text !== 'string' || text.indexOf('{\\') === -1) return text;
        return text.replace(OVERRIDE_TAG, '');
    };
})();
