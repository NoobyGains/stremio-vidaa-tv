// ═══════════════════════════════════════════════════════════════════════
// Logs tab — read the app's console ON the TV (data: kernel/log-buffer.js).
// ═══════════════════════════════════════════════════════════════════════
// Adds a "Logs" section to the diagnostics panel:
//   • Problems (default): warnings + errors of this session, newest first
//   • All: every captured line; TV firmware chatter (ChromeVox speech,
//     Hisense tvinfo/hiutils RPC echoes, websocket acks) hidden by default
//   • Previous session: the warnings/errors the LAST launch persisted —
//     what happened right before a crash, freeze or firmware kill
// Live while open (1 s throttle). Page ▲/▼ buttons and CH+/CH− scroll the
// list (projector remotes have no channel keys, hence the buttons).
//
// A sticky playback line shows, while a video plays, the torrent download
// speed, peers, file progress, the rate the video needs and the buffer
// ahead. The same line is logged every 10 s, and a warning is logged when
// the download can't keep up with the video (the "torrent too slow" case).
//
// Entry points: Settings ▸ VIDAA ▸ "View Logs", the Logs tab of the
// diagnostics panel, and the Green→Yellow remote combo (anywhere).
// Opt-in "Error indicator": a small corner pill counting new errors since
// the logs were last opened, so a failure is noticed when it happens.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var L = window.__vidaaLogs;
    if (!L) return;

    var log = RT.logger('logs');
    var esc = window.__vidaaUI.esc;
    var PANEL_ID = 'vidaa-diagnostic-panel';
    var INDICATOR_KEY = 'stremio_log_error_indicator';
    var INDICATOR_ID = 'vidaa-log-error-indicator';
    var MAX_ROWS = 200;

    var NOISE = /speak text|post request to https:\/\/localhost:9888|request ok: https:\/\/localhost:9888|\[tvinfo\]|^go to |^get (model name|TV brand|HDR|support)|Hisense_(SetObserver|GetPanelResolution|GetPictureMode)|^set observer|websocket (opened|received)|removed session:|pageturn\.user\.js|not tvbrowser web window|ChromeVox|OdintMutationObserver/;

    // Known, harmless errors every VIDAA launch prints: Theater's webOS
    // streaming-service launcher (luna:// via PalmServiceBridge) runs on
    // all platforms. Kept under "All"; left out of "Problems" and the
    // indicator so they don't train users to ignore the badge.
    var BENIGN = /PalmServiceBridge is not found|Failed to launch service luna:\/\//;

    function isProblem(e) {
        return (e.level === 'error' || e.level === 'warn') && !BENIGN.test(e.text);
    }

    var state = { filter: 'problems', showNoise: false };
    var lastStatus = null;
    var problemErrors = 0; // non-benign errors this session
    var seenErrors = 0;    // problemErrors when the logs were last viewed
    (function() {
        var initial = L.entries();
        for (var i = 0; i < initial.length; i++) {
            if (initial[i].level === 'error' && isProblem(initial[i])) problemErrors++;
        }
    })();

    var COLORS = { error: '#f87171', warn: '#fbbf24', info: '#93c5fd', log: 'rgba(255,255,255,0.55)' };

    function fmtTime(ms) {
        var s = Math.floor(ms / 1000);
        var m = Math.floor(s / 60);
        s = s % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function selected() {
        var list;
        if (state.filter === 'previous') {
            var prev = L.previous();
            list = (prev && prev.entries) || [];
        } else {
            list = L.entries();
        }
        var out = [];
        for (var i = list.length - 1; i >= 0 && out.length < MAX_ROWS; i--) {
            var e = list[i];
            if ((state.filter === 'problems' || state.filter === 'previous') && !isProblem(e)) continue;
            if (state.filter === 'all' && !state.showNoise && NOISE.test(e.text)) continue;
            out.push(e);
        }
        return out;
    }

    function summaryHtml() {
        var c = L.counts();
        var all = L.entries();
        var errs = 0, warns = 0;
        for (var i = 0; i < all.length; i++) {
            if (!isProblem(all[i])) continue;
            if (all[i].level === 'error') errs++; else warns++;
        }
        var up = fmtTime(Date.now() - L.startedAt);
        var html = '<b style="color:' + COLORS.error + ';">' + errs + ' errors</b> · '
            + '<b style="color:' + COLORS.warn + ';">' + warns + ' warnings</b> · '
            + (c.log + c.info) + ' info · running ' + up;
        if (state.filter === 'previous') {
            var prev = L.previous();
            html = prev
                ? 'Previous launch: ' + esc(new Date(prev.at).toLocaleString()) + (prev.build ? ' · build ' + esc(prev.build) : '')
                : 'No warnings or errors were saved from the previous launch.';
        }
        return html;
    }

    function rowsHtml() {
        var items = selected();
        if (!items.length) {
            return '<div style="padding:24px 0;color:rgba(255,255,255,0.45);font-size:15px;">'
                + (state.filter === 'problems' ? 'No warnings or errors so far. 🎉' : 'Nothing to show.') + '</div>';
        }
        var html = '';
        for (var i = 0; i < items.length; i++) {
            var e = items[i];
            var color = COLORS[e.level] || COLORS.log;
            html += '<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-family:monospace;font-size:13px;line-height:1.45;">'
                + '<span style="flex:none;color:rgba(255,255,255,0.4);">' + fmtTime(e.t) + '</span>'
                + '<span style="flex:none;width:44px;color:' + color + ';font-weight:700;text-transform:uppercase;">' + esc(e.level) + '</span>'
                + '<span style="flex:1;min-width:0;white-space:pre-wrap;word-break:break-all;color:' + (e.level === 'log' || e.level === 'info' ? 'rgba(255,255,255,0.8)' : color) + ';">'
                + esc(e.text)
                + (e.route ? '<span style="color:rgba(255,255,255,0.3);"> — ' + esc(e.route) + '</span>' : '')
                + '</span></div>';
        }
        return html;
    }

    // ── Playback status: torrent speed, peers, buffer ───────────────────
    // Server torrents: GET <server>/<infoHash>/<fileIdx>/stats.json (the one
    // streaming-server endpoint that answers every origin with CORS *).
    // In-browser torrents: the webtorrent client. Direct (debrid/HTTP)
    // streams: buffer only. "Needs" = file size / duration — the average
    // rate the download must sustain to keep up with playback.
    function bufferAhead(v) {
        if (!v || !v.buffered) return null;
        var t = v.currentTime;
        for (var i = 0; i < v.buffered.length; i++) {
            if (v.buffered.start(i) <= t + 0.5 && v.buffered.end(i) >= t) return v.buffered.end(i) - t;
        }
        return 0;
    }

    function fmtRate(bytesPerSec) {
        if (bytesPerSec == null || !isFinite(bytesPerSec)) return '?';
        return bytesPerSec >= 1048576
            ? (bytesPerSec / 1048576).toFixed(1) + ' MB/s'
            : Math.round(bytesPerSec / 1024) + ' KB/s';
    }

    function fmtSize(bytes) {
        if (!bytes) return '?';
        return bytes >= 1073741824 ? (bytes / 1073741824).toFixed(2) + ' GB' : Math.round(bytes / 1048576) + ' MB';
    }

    // Server stats fetch: ONE request in flight at a time (the 2 s Logs
    // refresh and the 10 s history poll share it), and the deadline covers
    // the BODY, not just the headers. RT.fetchTimeout's timer stops when the
    // headers arrive, so a server that sent headers and then stalled left a
    // hung r.json() — and a new request every tick, each holding one of the
    // six HTTP/1.1 connections the browser allows to that host (the same
    // host that serves the video). Aborting at the deadline frees it.
    var statsInFlight = false;
    function fetchStatsJson(url, ms) {
        return new Promise(function(resolve, reject) {
            var done = false;
            var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            var timer = setTimeout(function() {
                if (ctrl) { try { ctrl.abort(); } catch (e) {} }
                finish(false, new Error('timed out'));
            }, ms);
            function finish(ok, v) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                if (ok) resolve(v); else reject(v);
            }
            try {
                fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
                    .then(function(r) { return r.json(); })
                    .then(function(j) { finish(true, j); }, function(e) { finish(false, e); });
            } catch (e) { finish(false, e); }
        });
    }

    function collectStatus(cb) {
        if (!RT.inPlayer()) { cb(null); return; }
        var v = document.querySelector('video');
        var st = {
            kind: null,
            ahead: bufferAhead(v),
            duration: v && isFinite(v.duration) && v.duration > 0 ? v.duration : null,
            playing: !!(v && !v.paused)
        };
        if (!(RT.core && RT.core.getState)) { cb(st); return; }
        RT.core.getState('player').then(function(p) {
            var s = p && p.selected && p.selected.stream;
            if (!s) { cb(st); return; }
            if (!s.infoHash) { st.kind = 'direct'; cb(st); return; }
            var wt = window.__webtorrentClient;
            if (wt && wt.torrents && wt.torrents.length) {
                var t = wt.torrents[0];
                st.kind = 'webtorrent';
                st.speed = t.downloadSpeed || 0;
                st.peers = t.numPeers || 0;
                st.progress = t.progress;
                st.size = t.length;
                cb(st);
                return;
            }
            st.kind = 'server';
            var base = String(window.__STREMIO_SERVER_URL__ || '').replace(/\/+$/, '');
            var url = base + '/' + encodeURIComponent(s.infoHash)
                + (s.fileIdx != null ? '/' + encodeURIComponent(s.fileIdx) : '') + '/stats.json';
            if (statsInFlight) {
                st.error = 'torrent stats still loading';
                cb(st);
                return;
            }
            statsInFlight = true;
            // The server answers 200 with a null body while the torrent is
            // not (or no longer) active. cb runs exactly once either way.
            fetchStatsJson(url, 4000).then(function(j) {
                statsInFlight = false;
                return j;
            }, function(e) {
                statsInFlight = false;
                throw e;
            }).then(function(j) {
                if (!j) {
                    st.error = 'torrent not active on the streaming server yet';
                    return;
                }
                st.speed = j.downloadSpeed;
                st.peers = j.peers;
                st.swarm = j.swarmSize;
                st.progress = j.streamProgress;
                st.size = j.streamLen;
            }).then(function() { cb(st); }, function(e) {
                st.error = 'torrent stats unavailable (' + ((e && e.message) || 'error') + ')';
                cb(st);
            });
        }, function() { cb(st); });
    }

    function neededRate(st) {
        return st && st.size && st.duration ? st.size / st.duration : null;
    }

    function isSlow(st) {
        var need = neededRate(st);
        return !!(st && st.playing && need && st.speed != null && st.speed < need * 1.1
            && st.ahead != null && st.ahead < 20 && !(st.progress >= 0.999));
    }

    function statusParts(st) {
        if (!st) return null;
        var parts = [];
        parts.push(st.kind === 'server' ? 'Torrent via streaming server'
            : st.kind === 'webtorrent' ? 'Torrent in the TV (WebTorrent)'
            : st.kind === 'direct' ? 'Direct stream' : 'Player');
        if (st.speed != null) parts.push('↓ ' + fmtRate(st.speed));
        if (st.peers != null) parts.push(st.peers + ' peers' + (st.swarm ? ' (' + st.swarm + ' found)' : ''));
        if (st.progress != null && st.size) parts.push(Math.round(st.progress * 100) + '% of ' + fmtSize(st.size));
        var need = neededRate(st);
        if (need) parts.push('video needs ~' + fmtRate(need));
        if (st.ahead != null) parts.push('buffer ' + Math.round(st.ahead) + ' s ahead');
        if (st.error) parts.push(st.error);
        return parts;
    }

    function statusHtml(st) {
        var parts = statusParts(st);
        if (!parts) {
            return '<span style="color:rgba(255,255,255,0.45);">Not playing — start a video to see download speed, peers and buffer here.</span>';
        }
        var slow = isSlow(st);
        return '<span style="color:' + (slow ? COLORS.warn : '#4ade80') + ';font-weight:700;">▶ ' + esc(parts[0]) + '</span> · '
            + esc(parts.slice(1).join(' · '))
            + (slow ? ' · <b style="color:' + COLORS.warn + ';">download slower than the video</b>' : '');
    }

    // History: one line every 10 s while playing (under "All"), and a
    // warning (under "Problems") when the download can't keep up — at most
    // once a minute.
    var lastSlowWarn = 0;
    RT.poll(function() {
        collectStatus(function(st) {
            var parts = statusParts(st);
            if (!parts) return;
            log('playback: ' + parts.join(' · '));
            if (isSlow(st) && Date.now() - lastSlowWarn > 60000) {
                lastSlowWarn = Date.now();
                log.warn('download slower than the video: ↓ ' + fmtRate(st.speed) + ' vs ~' + fmtRate(neededRate(st))
                    + ' needed, buffer ' + Math.round(st.ahead) + ' s' + (st.peers != null ? ', ' + st.peers + ' peers' : '')
                    + ' — expect buffering; pick a stream with more seeders or a smaller file');
            }
        });
    }, 10000, { route: 'player' });

    function button(label, active, onClick) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.setAttribute('tabindex', '0');
        b.style.cssText = 'background:' + (active ? '#7b5bf5' : 'rgba(255,255,255,0.12)') + ';color:#fff;border:none;border-radius:8px;padding:7px 12px;font-family:PlusJakartaSans,sans-serif;font-size:13px;font-weight:600;cursor:pointer;';
        b.onfocus = function() { this.style.outline = '2px solid #a78bfa'; };
        b.onblur = function() { this.style.outline = 'none'; };
        b.onclick = onClick;
        return b;
    }

    function scrollPage(body, dir) {
        body.scrollTop += dir * Math.max(120, Math.round(body.clientHeight * 0.8));
    }

    function render(body) {
        markSeen();
        body.innerHTML = '';

        // Sticky: the filter/paging buttons stay reachable while the list
        // scrolls underneath (remote focus can't reach scrolled-off rows).
        var bar = document.createElement('div');
        bar.style.cssText = 'position:sticky;top:0;z-index:1;background:#12121a;padding-bottom:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:2px;';
        function setFilter(f) { return function() { state.filter = f; render(body); focusFirst(body); }; }
        bar.appendChild(button('Problems', state.filter === 'problems', setFilter('problems')));
        bar.appendChild(button('All', state.filter === 'all', setFilter('all')));
        bar.appendChild(button('Previous session', state.filter === 'previous', setFilter('previous')));
        if (state.filter === 'all') {
            bar.appendChild(button(state.showNoise ? 'TV noise: shown' : 'TV noise: hidden', false, function() {
                state.showNoise = !state.showNoise; render(body); focusFirst(body);
            }));
        }
        bar.appendChild(button('▲ Page', false, function() { scrollPage(body, -1); }));
        bar.appendChild(button('▼ Page', false, function() { scrollPage(body, 1); }));
        if (state.filter !== 'previous') {
            bar.appendChild(button('Clear', false, function() { L.clear(); problemErrors = 0; markSeen(); render(body); focusFirst(body); }));
        }
        // Live playback line, part of the sticky header (2 s refresh).
        var status = document.createElement('div');
        status.style.cssText = 'flex-basis:100%;font-size:14px;color:rgba(255,255,255,0.85);padding:6px 10px;border-radius:8px;background:rgba(255,255,255,0.06);';
        status.innerHTML = statusHtml(lastStatus);
        bar.appendChild(status);
        function refreshStatus() {
            collectStatus(function(st) {
                lastStatus = st;
                if (status.isConnected) status.innerHTML = statusHtml(st);
            });
        }
        refreshStatus();
        if (body.__vidaaStatusTimer) clearInterval(body.__vidaaStatusTimer);
        body.__vidaaStatusTimer = setInterval(function() {
            if (!status.isConnected) { clearInterval(body.__vidaaStatusTimer); body.__vidaaStatusTimer = null; return; }
            refreshStatus();
        }, 2000);

        body.appendChild(bar);

        var summary = document.createElement('div');
        summary.style.cssText = 'font-size:13px;color:rgba(255,255,255,0.6);margin-bottom:6px;';
        summary.innerHTML = summaryHtml();
        body.appendChild(summary);

        var list = document.createElement('div');
        list.innerHTML = rowsHtml();
        body.appendChild(list);

        // Live updates while this section is on screen. Newest-first, so
        // keep the reader's place when they have scrolled down.
        if (body.__vidaaLogsUnsub) body.__vidaaLogsUnsub();
        var pending = null;
        var unsub = L.onEntry(function() {
            // Panel closed or tab switched: drop the subscription whatever
            // the filter. The 'previous' early return below used to skip
            // this, leaking a listener + the detached list per open/close.
            if (!list.isConnected) { unsub(); return; }
            if (state.filter === 'previous' || pending) return;
            pending = setTimeout(function() {
                pending = null;
                if (!list.isConnected) { unsub(); return; }
                summary.innerHTML = summaryHtml();
                if (body.scrollTop < 40) list.innerHTML = rowsHtml();
                markSeen();
            }, 1000);
        });
        body.__vidaaLogsUnsub = unsub;
    }

    function focusFirst(body) {
        var b = body.querySelector('button');
        if (b) b.focus();
    }

    function logsOpen() {
        var panel = document.getElementById(PANEL_ID);
        return !!panel && !!panel.querySelector('[data-section="logs"]')
            && window.__vidaaDiagnostics && window.__vidaaDiagnostics.sections
            && !!document.querySelector('#' + PANEL_ID + ' button[data-section="logs"][style*="123, 91, 245"], #' + PANEL_ID + ' button[data-section="logs"][style*="#7b5bf5"]');
    }

    function sectionBody() {
        var tab = document.querySelector('#' + PANEL_ID + ' button[data-section="logs"]');
        var bar = tab && tab.parentNode;
        return bar && bar.nextSibling;
    }

    window.__vidaaRegisterDiagnostic({ id: 'logs', label: 'Logs', render: render });

    window.__showVidaaLogs = function() {
        if (window.__vidaaDiagnostics) window.__vidaaDiagnostics.show('logs');
    };

    // Green then Yellow within 1.5 s opens (or closes) the Logs tab from
    // anywhere — same sequence-combo mechanism as Green→Red diagnostics.
    window.__vidaaKeys.on('green+yellow', function() {
        window.__showVidaaLogs();
    }, { window: 1500, priority: 500, suppress: true });

    // CH+/CH− page through the list while the Logs tab is showing.
    window.__vidaaKeys.on(['channelUp', 'channelDown'], function(e) {
        var body = sectionBody();
        if (body) scrollPage(body, (e && e.keyCode === 427) ? -1 : 1);
    }, { priority: 900, suppress: true, when: logsOpen });

    // ── Opt-in error indicator ──────────────────────────────────────────
    function indicatorEnabled() { return RT.store.getBool(INDICATOR_KEY, false); }

    function markSeen() {
        seenErrors = problemErrors;
        updateIndicator();
    }

    function updateIndicator() {
        var el = document.getElementById(INDICATOR_ID);
        var fresh = problemErrors - seenErrors;
        if (!indicatorEnabled() || fresh <= 0 || document.getElementById(PANEL_ID)) {
            if (el) el.remove();
            return;
        }
        if (!document.body) return;
        if (!el) {
            el = document.createElement('div');
            el.id = INDICATOR_ID;
            el.style.cssText = 'position:fixed;top:14px;right:14px;z-index:100001;pointer-events:none;background:rgba(127,29,29,0.92);color:#fff;border:1px solid #f87171;border-radius:999px;padding:6px 14px;font-family:PlusJakartaSans,sans-serif;font-size:14px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,0.4);';
            document.body.appendChild(el);
        }
        el.textContent = '⚠ ' + fresh + ' new error' + (fresh === 1 ? '' : 's') + ' · Green→Yellow';
    }

    var indicatorTimer = null;
    L.onEntry(function(entry) {
        if (entry.level !== 'error' || !isProblem(entry)) return;
        problemErrors++;
        if (indicatorTimer) return;
        indicatorTimer = setTimeout(function() { indicatorTimer = null; updateIndicator(); }, 500);
    });

    RT.onRegistryReady(function() {
        window.__registerVidaaSettingsItem({
            id: 'show-vidaa-logs',
            type: 'action',
            label: 'View Logs',
            description: 'Shows what the app logged on this TV — errors and warnings first, everything under "All", and the previous launch\'s errors under "Previous session". Shortcut: Green then Yellow on the remote.',
            onClick: function() { window.__showVidaaLogs(); }
        });
        window.__registerVidaaSettingsItem({
            id: 'log-error-indicator-toggle',
            type: 'toggle',
            label: 'Error Indicator',
            description: 'Shows a small corner badge when the app logs a new error, so you notice a failure when it happens. Open the logs (Green→Yellow) to clear it.',
            lsKey: INDICATOR_KEY,
            defaultValue: false,
            onToggle: function() { updateIndicator(); }
        });
    });

    log('logs viewer ready (' + L.entries().length + ' lines captured so far)');
})();
