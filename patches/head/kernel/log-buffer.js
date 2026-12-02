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

    function stringify(v) {
        try {
            if (v === undefined) return 'undefined';
            if (v === null) return 'null';
            if (v instanceof Error) {
                return (v.name || 'Error') + ': ' + v.message + (v.stack ? '\n' + v.stack : '');
            }
            if (typeof v === 'object') {
                var s = JSON.stringify(v);
                return s === undefined ? String(v) : s;
            }
            return String(v);
        } catch (e) {
            try { return String(v); } catch (e2) { return '[unprintable]'; }
        }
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

    function push(level, text) {
        if (capturing) return;
        capturing = true;
        try {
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
            var parts = [];
            for (var i = 0; i < arguments.length; i++) parts.push(stringify(arguments[i]));
            push(level, parts.join(' '));
            return original.apply(console, arguments);
        };
    });

    // Capture phase so resource load failures (img/script/video src), which
    // do not bubble, are seen too.
    window.addEventListener('error', function(ev) {
        var target = ev && ev.target;
        if (target && target !== window && target.tagName) {
            var src = target.currentSrc || target.src || target.href || '';
            push('error', 'Failed to load <' + target.tagName.toLowerCase() + '> ' + src);
            return;
        }
        var where = ev.filename ? ' (' + ev.filename + ':' + ev.lineno + ':' + ev.colno + ')' : '';
        var stack = ev.error && ev.error.stack ? '\n' + ev.error.stack : '';
        var msg = ev.message || 'error';
        push('error', (/^Uncaught\b/.test(msg) ? msg : 'Uncaught ' + msg) + where + stack);
    }, true);

    window.addEventListener('unhandledrejection', function(ev) {
        push('error', 'Unhandled rejection: ' + stringify(ev && ev.reason));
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
