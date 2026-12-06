    window.__BUILD_COMMIT__ = 'b5e0f7d';
    // Release channel ('stable' or e.g. 'beta'); stamped by scripts/build.mjs from VIDAA_CHANNEL.
    window.__BUILD_CHANNEL__ = 'stable';
    // Channel label: both channels look the same on a TV, and the launcher
    // cannot say which address a tile opens. A build that is not stable says
    // so in the corner version label ("v10 beta abc1234"); stable keeps "v10".
    window.__vidaaChannelLabel = function(version, channel, commit) {
        var text = String(version || '');
        if (!channel || channel === 'stable') return text;
        return text + ' ' + channel + (commit ? ' ' + commit : '');
    };
    window.__vidaaApplyChannelLabel = function(channel, commit) {
        var el = document.getElementById('patch-version');
        if (!el) return null;
        var base = el.getAttribute('data-version');
        if (base === null) { base = el.textContent || ''; el.setAttribute('data-version', base); }
        el.textContent = window.__vidaaChannelLabel(base, channel, commit);
        // Readable from the sofa on a non-stable channel; stable stays faint.
        var marked = !!channel && channel !== 'stable';
        el.style.color = marked ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.3)';
        el.style.fontSize = marked ? '14px' : '10px';
        return el.textContent;
    };
    (function() {
        function apply() { window.__vidaaApplyChannelLabel(window.__BUILD_CHANNEL__, window.__BUILD_COMMIT__); }
        if (document.getElementById('patch-version')) apply();
        else document.addEventListener('DOMContentLoaded', apply);
    })();
    // Register service worker with auto-update.
    // Hygiene since P1.13: registration failures are LOGGED (the old empty
    // catch left a silently absent cache/update path — nothing to diagnose),
    // and the post-update refresh is DEFERRED while the user is watching
    // something: reloading mid-playback discards position and subtitles.
    // Off the player route the refresh stays immediate (1 s, as before).
    (function() {
        if (!('serviceWorker' in navigator)) return;
        var log = window.__vidaaRuntime.logger('sw');

        function refreshForUpdate() {
            if ((window.location.hash || '').indexOf('#/player/') === 0) {
                log('update installed — deferring refresh until playback ends');
                var onLeave = function() {
                    if ((window.location.hash || '').indexOf('#/player/') === 0) return;
                    window.removeEventListener('hashchange', onLeave);
                    log('left player — refreshing for the new version');
                    setTimeout(function() { location.reload(); }, 500);
                };
                window.addEventListener('hashchange', onLeave);
                return;
            }
            log('new version installed, refreshing...');
            setTimeout(function() { location.reload(); }, 1000);
        }

        navigator.serviceWorker.register('./sw.js').then(function(reg) {
            reg.addEventListener('updatefound', function() {
                var newWorker = reg.installing;
                if (newWorker) {
                    newWorker.addEventListener('statechange', function() {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            newWorker.postMessage('skipWaiting');
                            refreshForUpdate();
                        }
                    });
                }
            });
        }).catch(function(err) {
            log('service worker registration FAILED — offline cache and auto-update unavailable:',
                (err && err.message) || err);
        });
    })();
