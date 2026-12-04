// ═══════════════════════════════════════════════════════════
// Track memory: audio and subtitle choice carries through a series
// ═══════════════════════════════════════════════════════════
// Theater saves the audio/subtitle track picked in the player per STREAM
// (core stream state), so reopening the same episode restores it, but the
// next episode is a different stream and falls back to the default languages
// in Settings. Pick Japanese audio or switch subtitles off on episode 1, and
// episode 2 starts with the defaults again.
//
// This module remembers the LANGUAGE picked (or "subtitles off") for the
// series being watched and feeds it to Theater's own automatic track
// selection in place of the default languages, for that series only:
//
//   __vidaaTrackPicked(kind, id, tracks, playerState)
//       called by the player menus' onClick handlers (chunk edits in
//       patches/chunk-edits/player.chunk.js.json); kind is 'sub' or 'audio',
//       id is the picked track id (null = subtitles off), tracks the list
//       the id comes from.
//   __vidaaTrackPrefs(settings, playerState)
//       called by the player's auto-select effect instead of reading the
//       settings directly. Returns the settings unchanged, or a copy whose
//       subtitlesLanguage / audioLanguage are the remembered choice.
//   __vidaaSubGroupRank(group)
//       sort rank for the subtitle menu's language groups: the preferred
//       language first, the secondary one next, then the rest (which stay
//       alphabetical). Saves D-pad presses in long lists.
//
// One series is remembered at a time (the last one a track was picked in);
// movies are never remembered. A stream's own saved track still wins, as
// upstream. Toggle: Settings > Vidaa TV > Remember Tracks Within a Series.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('track-memory');
    var LS_ENABLED = 'stremio_series_track_memory';
    var LS_CHOICE = 'stremio_series_track_choice';

    function isEnabled() {
        return RT.store.getBool(LS_ENABLED, true);
    }

    // The series a player state belongs to, or null for a movie / no item.
    // Theater's player model: metaItem is { ready: { id, … } } once loaded
    // (the raw core shape { content: { id } } is accepted too).
    function seriesId(state) {
        if (!state || !state.seriesInfo) return null;
        var m = state.metaItem;
        var item = m && (m.ready || m.content || m);
        return item && typeof item.id === 'string' ? item.id : null;
    }

    function readChoice() {
        try {
            var c = JSON.parse(RT.store.get(LS_CHOICE, '') || 'null');
            return c && typeof c === 'object' && typeof c.meta === 'string' ? c : null;
        } catch (e) {
            return null;
        }
    }

    function choiceFor(state) {
        if (!isEnabled()) return null;
        var id = seriesId(state);
        var c = id && readChoice();
        return c && c.meta === id ? c : null;
    }

    window.__vidaaTrackPicked = function(kind, id, tracks, playerState) {
        try {
            if (!isEnabled()) return;
            var meta = seriesId(playerState);
            if (!meta) return;
            var c = readChoice();
            if (!c || c.meta !== meta) c = { meta: meta };
            var lang = null;
            if (id !== null && id !== undefined) {
                for (var i = 0; tracks && i < tracks.length; i++) {
                    if (tracks[i] && tracks[i].id === id) { lang = tracks[i].lang; break; }
                }
                // A track without a language cannot be matched on the next episode.
                if (typeof lang !== 'string' || !lang) return;
            }
            if (kind === 'sub') c.sub = lang === null ? { off: true } : { lang: lang };
            else if (kind === 'audio' && lang !== null) c.audio = { lang: lang };
            else return;
            RT.store.set(LS_CHOICE, JSON.stringify(c));
            log('Remembered ' + kind + ' choice for ' + meta + ': ' + (lang === null ? 'off' : lang));
        } catch (e) {
            log.warn('could not remember the track choice:', (e && e.message) || e);
        }
    };

    // The languages the subtitle menu should list first; refreshed on every
    // auto-select pass.
    var preferred = { first: null, second: null };

    window.__vidaaTrackPrefs = function(settings, playerState) {
        var out = settings;
        try {
            var c = settings && choiceFor(playerState);
            if (c && (c.sub || c.audio)) {
                out = {};
                for (var k in settings) if (Object.prototype.hasOwnProperty.call(settings, k)) out[k] = settings[k];
                if (c.sub && c.sub.off) {
                    // Both null is what makes Theater switch subtitles off.
                    out.subtitlesLanguage = null;
                    out.secondarySubtitlesLanguage = null;
                } else if (c.sub && c.sub.lang) {
                    out.subtitlesLanguage = c.sub.lang;
                }
                if (c.audio && c.audio.lang) out.audioLanguage = c.audio.lang;
            }
            preferred.first = (out && out.subtitlesLanguage) || (settings && settings.subtitlesLanguage) || null;
            preferred.second = (out && out.secondarySubtitlesLanguage) || null;
        } catch (e) {
            out = settings;
        }
        return out;
    };

    // ISO 639-2 has two codes for some languages (bibliographic and
    // terminologic); tracks and settings do not always use the same one.
    var ALIASES = {
        fre: 'fra', ger: 'deu', dut: 'nld', gre: 'ell', chi: 'zho', cze: 'ces', rum: 'ron',
        slo: 'slk', per: 'fas', ice: 'isl', mac: 'mkd', may: 'msa', alb: 'sqi', arm: 'hye',
        baq: 'eus', bur: 'mya', geo: 'kat', tib: 'bod', wel: 'cym'
    };
    // ISO 639-1 (two letters) -> the 639-2 code used above.
    var TWO_LETTER = {
        en: 'eng', es: 'spa', pt: 'por', fr: 'fra', de: 'deu', it: 'ita', nl: 'nld', sv: 'swe',
        no: 'nor', nb: 'nob', da: 'dan', fi: 'fin', is: 'isl', pl: 'pol', cs: 'ces', sk: 'slk',
        hu: 'hun', ro: 'ron', bg: 'bul', el: 'ell', tr: 'tur', ru: 'rus', uk: 'ukr', sr: 'srp',
        hr: 'hrv', sl: 'slv', bs: 'bos', mk: 'mkd', sq: 'sqi', lt: 'lit', lv: 'lav', et: 'est',
        he: 'heb', iw: 'heb', ar: 'ara', fa: 'fas', ur: 'urd', hi: 'hin', bn: 'ben', ta: 'tam',
        te: 'tel', ml: 'mal', th: 'tha', vi: 'vie', id: 'ind', ms: 'msa', tl: 'tgl', zh: 'zho',
        ja: 'jpn', ko: 'kor', ca: 'cat', eu: 'eus', gl: 'glg', ga: 'gle', cy: 'cym'
    };
    function norm(lang) {
        var l = String(lang || '').toLowerCase().split(/[-_]/)[0];
        return TWO_LETTER[l] || ALIASES[l] || l;
    }
    function sameLang(a, b) {
        a = norm(a); b = norm(b);
        return !!a && a === b;
    }
    window.__vidaaSameLang = sameLang;

    window.__vidaaSubGroupRank = function(group) {
        var options = (group && group.options) || [];
        var rank = 2;
        for (var i = 0; i < options.length; i++) {
            var lang = options[i] && options[i].lang;
            if (!lang) continue;
            if (preferred.first && sameLang(lang, preferred.first)) return 0;
            if (preferred.second && sameLang(lang, preferred.second)) rank = 1;
        }
        return rank;
    };

    window.__vidaaTrackMemory = {
        choice: readChoice,
        forget: function() { RT.store.remove(LS_CHOICE); }
    };

    if (window.__registerCommunityToggle) {
        window.__registerCommunityToggle({
            id: 'series-track-memory-toggle',
            lsKey: LS_ENABLED,
            defaultValue: true,
            title: 'Remember Tracks Within a Series',
            description: 'Keep the audio and subtitle language you pick (or subtitles off) for the next episodes of the same series',
            onToggle: function(nowEnabled) {
                if (!nowEnabled) RT.store.remove(LS_CHOICE);
            }
        });
    }
})();
