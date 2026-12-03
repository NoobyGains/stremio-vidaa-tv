// ═══════════════════════════════════════════════════════════════════════
// vidaaLogs — in-memory log ring buffer, readable ON the TV.
// ═══════════════════════════════════════════════════════════════════════
// VIDAA has no devtools and no clipboard, so a user chasing a bug has no
// way to see what the app printed. This module captures, as early as the
// patch layer loads:
//   • console.log / info / warn / error (ours, the Stremio app's, the TV's)
//   • window 'error' events (script errors AND failed resource loads)
//   • unhandled promise rejections (e.g. core actions the worker rejects)
// into a bounded ring buffer that diagnostics/logs.js renders as the
// "Logs" tab of the diagnostics panel.
//
// Warnings and errors are also mirrored (throttled, capped) to localStorage
// so the NEXT launch can show what the previous session hit before it
// crashed, froze or was killed by the firmware ("Previous session" filter).
//
// Interface (window.__vidaaLogs):
//   entries()        copy of the buffer, oldest first: {seq,t,at,level,text,route}
//   previous()       {at, build, entries[]} from the last launch, or null
//   counts()         {log, info, warn, error} totals for this session
//   onEntry(fn)      subscribe; returns an unsubscribe function
//   clear()          empties this session's buffer and counts
//   startedAt        Date.now() at capture start
//
// ES5 only, no dependencies; must load right after kernel/runtime.js.
(function() {
    'use strict';

    if (window.__vidaaLogs) return;

    var MAX_ENTRIES = 500;
    var MAX_TEXT = 2000;
    var PERSIST_KEY = 'stremio_log_session';
    var PERSIST_MAX = 60;
    var START = Date.now();

    var entries = [];
    var seq = 0;
    var counts = { log: 0, info: 0, warn: 0, error: 0 };
    var listeners = [];
    var capturing = false; // re-entrancy guard (a listener that logs)
    var persistTimer = null;

    // The previous launch's mirror becomes "previous"; this launch starts
    // a fresh one.
    var previous = null;
    try {
        var raw = localStorage.getItem(PERSIST_KEY);
        if (raw) previous = JSON.parse(raw);
    } catch (e) { previous = null; }
    try { localStorage.removeItem(PERSIST_KEY); } catch (e) {}

    // Bounded object rendering: JSON.stringify with a replacer that stops
    // descending once the text budget is spent, and trims long arrays and
    // strings to what could still fit — so logging a huge object costs about
    // MAX_TEXT of work on the TV, not the object's full size (the old code
    // serialized everything, then kept 2,000 chars). A cut is marked '…'.
    function boundedJson(v, budget) {
        var used = 0;
        var cut = false;
        var s = JSON.stringify(v, function(key, val) {
            if (used > budget) { cut = true; return undefined; }
            used += String(key).length + 3;
            if (typeof val === 'string') {
                var room = Math.max(0, budget - used);
                if (val.length > room) { val = val.slice(0, room); cut = true; }
                used += val.length;
            } else if (Array.isArray(val)) {
                var max = Math.max(0, budget - used);
                if (val.length > max) { val = val.slice(0, max); cut = true; }
            } else if (val === null || typeof val !== 'object') {
                used += 6;
            }
            return val;
        });
        if (s === undefined) return undefined;
        return cut ? s + '…' : s;
    }

    function stringify(v, budget) {
        try {
            if (v === undefined) return 'undefined';
            if (v === null) return 'null';
            if (v instanceof Error) {
                return (v.name || 'Error') + ': ' + v.message + (v.stack ? '\n' + v.stack : '');
            }
            if (typeof v === 'object') {
                var s = boundedJson(v, budget || MAX_TEXT);
                return s === undefined ? String(v) : s;
            }
            return String(v);
        } catch (e) {
            try { return String(v); } catch (e2) { return '[unprintable]'; }
        }
    }

    // Join console arguments without building more than ~MAX_TEXT chars:
    // each part is rendered against the remaining budget and cut to it.
    function formatArgs(args) {
        var out = '';
        for (var i = 0; i < args.length; i++) {
            var room = MAX_TEXT + 1 - out.length;
            if (room <= 0) break; // already over: record() marks the cut
            var part = stringify(args[i], room);
            if (part.length > room) part = part.slice(0, room);
            out += (i ? ' ' : '') + part;
        }
        return out;
    }

    function persist() {
        persistTimer = null;
        var keep = [];
        for (var i = entries.length - 1; i >= 0 && keep.length < PERSIST_MAX; i--) {
            var e = entries[i];
            if (e.level === 'error' || e.level === 'warn') keep.unshift(e);
        }
        try {
            localStorage.setItem(PERSIST_KEY, JSON.stringify({
                at: START,
                build: window.__BUILD_COMMIT__ || null,
                entries: keep
            }));
        } catch (e) {}
    }

    // The re-entrancy guard covers FORMATTING too (format is a function run
    // inside it): a toJSON()/getter that logs while being serialized, or a
    // listener that logs, goes straight to the real console instead of
    // re-entering capture.
    function push(level, format) {
        if (capturing) return;
        capturing = true;
        try {
            var text;
            try { text = typeof format === 'function' ? format() : String(format); }
            catch (fe) { text = '[unprintable]'; }
            if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT) + '…';
            var entry = {
                seq: ++seq,
                t: Date.now() - START,
                at: Date.now(),
                level: level,
                text: text,
                route: (window.location.hash || '').slice(0, 60)
            };
            entries.push(entry);
            if (entries.length > MAX_ENTRIES) entries.shift();
            counts[level] = (counts[level] || 0) + 1;
            if ((level === 'error' || level === 'warn') && !persistTimer) {
                persistTimer = setTimeout(persist, 1000);
            }
            for (var i = 0; i < listeners.length; i++) {
                try { listeners[i](entry); } catch (e) {}
            }
        } finally {
            capturing = false;
        }
    }

    ['log', 'info', 'warn', 'error'].forEach(function(level) {
        var original = console[level];
        if (typeof original !== 'function') return;
        console[level] = function() {
            var args = arguments;
            push(level, function() { return formatArgs(args); });
            return original.apply(console, arguments);
        };
    });

    // Capture phase so resource load failures (img/script/video src), which
    // do not bubble, are seen too.
    window.addEventListener('error', function(ev) {
        var target = ev && ev.target;
        if (target && target !== window && target.tagName) {
            push('error', function() {
                var src = target.currentSrc || target.src || target.href || '';
                return 'Failed to load <' + target.tagName.toLowerCase() + '> ' + src;
            });
            return;
        }
        push('error', function() {
            var where = ev.filename ? ' (' + ev.filename + ':' + ev.lineno + ':' + ev.colno + ')' : '';
            var stack = ev.error && ev.error.stack ? '\n' + ev.error.stack : '';
            var msg = ev.message || 'error';
            return (/^Uncaught\b/.test(msg) ? msg : 'Uncaught ' + msg) + where + stack;
        });
    }, true);

    window.addEventListener('unhandledrejection', function(ev) {
        push('error', function() { return 'Unhandled rejection: ' + stringify(ev && ev.reason); });
    });

    window.__vidaaLogs = {
        startedAt: START,
        entries: function() { return entries.slice(); },
        previous: function() { return previous; },
        counts: function() {
            return { log: counts.log, info: counts.info, warn: counts.warn, error: counts.error };
        },
        onEntry: function(fn) {
            listeners.push(fn);
            return function() {
                var i = listeners.indexOf(fn);
                if (i !== -1) listeners.splice(i, 1);
            };
        },
        clear: function() {
            entries = [];
            counts = { log: 0, info: 0, warn: 0, error: 0 };
            try { localStorage.removeItem(PERSIST_KEY); } catch (e) {}
        }
    };
})();
