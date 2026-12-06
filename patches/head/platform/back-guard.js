// Back guard — a Back that goes below the app's first screen
//
// Theater's router keeps its own pages in the browser history: the page the
// TV loaded sits underneath, and every route is pushed above it. A Back the
// app did not make — the TV going back in history when the remote's Back is
// pressed on a top-level screen, or a desktop browser's back button — lands
// on that bottom entry. Upstream then
// keeps showing the same screen with an empty address, and:
//   • the next Back closes the app with no warning (seen on the PX1HE:
//     two Backs from Home drop to the HDMI input);
//   • if a title is opened instead, Back from it has nowhere to return to and
//     the app is stuck on that page.
//
// The guard notices the landing, says "Press Back again to exit", and — if
// no second Back follows within the window, or any other key is pressed —
// puts the screen's own history entry back. A second Back inside the window
// is left to the TV, which exits as before.
(function() {
    var RT = window.__vidaaRuntime;
    var log = RT.logger('back-guard');

    var WINDOW_MS = 3000;
    var TOAST_ID = 'vidaa-back-guard-toast';
    var BACK_CODES = [8, 27, 461, 10009];

    var lastRouteHash = '';   // hash of the last router-owned history entry
    var armed = false;
    var timer = null;
    var restores = 0;

    // The entry the TV loaded is marked once, here, before the router pushes
    // its first route. Only a landing on THAT entry is "below the first
    // screen": an address set by hand (location.hash = …) also arrives with
    // an empty state and must not be mistaken for it.
    function onBaseEntry() {
        var s = window.history.state;
        return !!(s && typeof s === 'object' && s.__vidaaBase === true);
    }
    try {
        if (window.history.state === null || window.history.state === undefined) {
            window.history.replaceState({ __vidaaBase: true }, '', window.location.href);
        }
    } catch (e) {
        log.error('could not mark the first history entry:', (e && e.message) || e);
    }

    // The bottom entry normally has no route in its address. Launched on a
    // deep link (…/#/detail/…) it has one: the router shows that page on
    // Back, so it is an ordinary page and the guard stays out of it.
    function baseHasRoute() {
        return (window.location.hash || '').length > 2;
    }

    function remember() {
        if (onBaseEntry() || !window.location.hash) return;
        lastRouteHash = window.location.hash;
        // A page opened while the hint is up (with no key press, e.g. a
        // delayed search commit): the user carried on, the hint is stale.
        if (armed) disarm();
    }

    function hideToast() {
        var el = document.getElementById(TOAST_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    function disarm() {
        armed = false;
        if (timer) { clearTimeout(timer); timer = null; }
        hideToast();
    }

    // Put the screen's history entry back. Nothing is dispatched: the screen
    // never changed, only the address under it did.
    function restore(why) {
        disarm();
        if (!onBaseEntry() || baseHasRoute() || !lastRouteHash) return;
        try {
            window.history.pushState(Math.random(), '', lastRouteHash);
            restores++;
            log('restored ' + lastRouteHash + ' (' + why + ')');
        } catch (e) {
            log.error('restore failed:', (e && e.message) || e);
        }
    }

    window.addEventListener('historyChange', remember);
    window.addEventListener('hashchange', remember);

    window.addEventListener('popstate', function() {
        if (!onBaseEntry()) { remember(); return; }
        if (!lastRouteHash) return;            // nothing of the app's above this entry yet
        if (baseHasRoute()) return;             // deep-link launch: a real page
        if (armed) return;                      // already waiting for the second Back
        armed = true;
        log('Back went below the first screen (' + lastRouteHash + '); waiting ' + WINDOW_MS + ' ms');
        RT.toast('Press Back again to exit', { at: 'bottom', id: TOAST_ID, ms: WINDOW_MS });
        timer = setTimeout(function() { timer = null; restore('timeout'); }, WINDOW_MS);
    });

    // Any other key means "carry on": restore before Theater acts on the key,
    // so a page it opens is pushed on top of the restored entry.
    document.addEventListener('keydown', function(e) {
        if (!armed) return;
        if (BACK_CODES.indexOf(e.keyCode) !== -1) return;
        restore('key ' + e.keyCode);
    }, true);

    window.__vidaaBackGuard = {
        windowMs: WINDOW_MS,
        armed: function() { return armed; },
        restores: function() { return restores; },
        lastRouteHash: function() { return lastRouteHash; }
    };
})();
