// Splash screen — remove when core is ready. RT.coreReady uses the shared
// scheduler's boot signal; a second 300 ms poll delayed a usable Home screen.
(function() {
    var RT = window.__vidaaRuntime;
    var bar = document.getElementById('splash-bar');
    var progress = 0;
    var tick = RT.poll(function() {
        progress = Math.min(progress + Math.random() * 15, 90);
        if (bar) bar.style.width = progress + '%';
    }, 400, { quiet: false });
    var finished = false;
    // Safety: remove after 30s regardless of whether the core starts.
    var safetyTimer = setTimeout(function() {
        if (finished) return;
        finished = true;
        clearInterval(tick);
        var splash = document.getElementById('splash');
        if (splash) splash.remove();
    }, 30000);
    RT.coreReady(function() {
        if (finished) return;
        finished = true;
        clearInterval(tick);
        if (safetyTimer) clearTimeout(safetyTimer);
        if (bar) bar.style.width = '100%';
        // Keep the brief first-route paint window and fade. Only the redundant
        // readiness poll is gone, so the first remote move is not rushed.
        setTimeout(function() {
            var splash = document.getElementById('splash');
            if (!splash) return;
            splash.style.transition = 'opacity 0.3s';
            splash.style.opacity = '0';
            setTimeout(function() { splash.remove(); }, 300);
        }, 200);
    });
})();
