// ═══════════════════════════════════════════════════════════
// Subtitle tap-to-sync
// ═══════════════════════════════════════════════════════════
// For addon subtitles that run early or late. In the player, press Red then
// Blue on the remote (within 1.5 s), or G on a keyboard, at the moment a line
// STARTS being spoken. The nearest subtitle line is moved to that moment by
// setting the player's own subtitle delay, so the delay stepper in the
// subtitles menu shows the result and can fine-tune it.
//
// It lines up with the nearest line within 10 s, so it corrects subtitles
// that are up to a few seconds out; press again on another line to refine.
// Embedded subtitles are not covered (they have their own delay setting).
//
// Two chunk edits feed it: video.chunk.js publishes the parsed cues, the
// current delay and the playback time as window.__vidaaSubState; and
// player.chunk.js exposes its delay setter as window.__vidaaSetExtraSubDelay.
//
// This is done by hand and by this build alone. It is not Stremio's
// automatic subtitle sync and does not use Stremio's servers.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('sub-tap-sync');
    var MAX_SHIFT_MS = 10000;
    var REACTION_MS = 200; // a press lands a little after the sound

    // Start times (ms) of every cue, ascending. `cues` is the parser's
    // index: { times: [ms...], <ms>: [{startTime, endTime, text}] }.
    function cueStarts(cues) {
        var out = [];
        if (!cues || !cues.times) return out;
        for (var i = 0; i < cues.times.length; i++) {
            var at = cues.times[i], list = cues[at] || [];
            for (var j = 0; j < list.length; j++) {
                if (list[j].startTime === at) { out.push(list[j]); break; }
            }
        }
        return out;
    }

    // The delay (ms) that puts the nearest line's start at `timeMs`, or null
    // when no line is within reach. Pure, for tests.
    function solve(cues, timeMs, currentDelayMs) {
        var starts = cueStarts(cues);
        var heard = timeMs - REACTION_MS;
        var best = null, bestGap = Infinity;
        for (var i = 0; i < starts.length; i++) {
            var gap = Math.abs(starts[i].startTime + currentDelayMs - heard);
            if (gap < bestGap) { bestGap = gap; best = starts[i]; }
        }
        if (!best || bestGap > MAX_SHIFT_MS) return null;
        return { delay: Math.round((heard - best.startTime) / 25) * 25, text: best.text };
    }

    function toast(text) {
        try { window.__vidaaUI.toastCenter(text, { ms: 2500 }); } catch (e) {}
    }

    function plain(text) {
        var s = String(text || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
        return s.length > 48 ? s.slice(0, 47) + '…' : s;
    }

    function sync() {
        var st = window.__vidaaSubState;
        var set = window.__vidaaSetExtraSubDelay;
        if (!st || !st.cues || typeof set !== 'function' || st.time === null || !isFinite(st.time)) {
            toast('Subtitle sync needs an addon subtitle selected');
            return null;
        }
        var current = (typeof st.delay === 'number' && isFinite(st.delay)) ? st.delay : 0;
        var r = solve(st.cues, st.time, current);
        if (!r) { toast('No subtitle line within 10 s of this moment'); return null; }
        set(r.delay);
        log('delay', current, '->', r.delay);
        var sec = (r.delay / 1000).toFixed(2);
        toast('Subtitles ' + (r.delay >= 0 ? '+' : '') + sec + ' s\n“' + plain(r.text) + '”');
        return r;
    }

    window.__vidaaKeys.on('red+blue', sync, { route: 'player', priority: 600, suppress: true, window: 1500 });
    window.__vidaaKeys.on('g', sync, { route: 'player' });

    window.__vidaaSubTapSync = { sync: sync, solve: solve };
})();
