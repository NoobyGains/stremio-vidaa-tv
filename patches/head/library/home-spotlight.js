// ═══════════════════════════════════════════════════════════
// Home Spotlight
// ═══════════════════════════════════════════════════════════
// Opt-in (Settings > Vidaa TV > Home Spotlight). When the home screen has been
// left alone for a few seconds, the preview area at the top steps through the
// first titles of the top board catalog: artwork, title and description.
// OK opens the title on show; any other key puts the preview back on the
// focused item.
//
// Theater's home already renders a preview of whichever item has focus, from
// one signal. A chunk edit (patches/chunk-edits/home.chunk.js.json) exposes
// that signal as window.__vidaaHome while the board is mounted; this module
// only sets it. The details panel reads the same signal, which is why OK
// opens the spotlighted title without any key handling here.
//
// This is this build's own feature, made from the catalogs the user's addons
// already serve. It does not read or change Stremio subscription state.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('spotlight');
    var KEY = 'stremio_home_spotlight';
    var CHIP_ID = 'vidaa-spotlight-chip';

    var config = { idleMs: 10000, rotateMs: 8000, tickMs: 1000, maxItems: 10 };

    var lastInput = Date.now();
    var lastShown = 0;
    var index = -1;
    var saved = null;      // the focused item's preview, to put back
    var showing = null;    // the spotlight item on show
    var opened = false;    // OK was pressed on a spotlight item

    function enabled() { return RT.store.getBool(KEY, false); }

    function home() {
        var h = window.__vidaaHome;
        if (!h) return null;
        var hash = window.location.hash || '';
        return (hash === '' || hash === '#/' || hash.indexOf('#/home') === 0) ? h : null;
    }

    function candidates(h) {
        var cats;
        try { cats = h.catalogs() || []; } catch (e) { return []; }
        for (var i = 0; i < cats.length; i++) {
            // A board catalog's items sit under content.ready once loaded
            // (Theater normalises both engines to that shape).
            var content = cats[i] && cats[i].content;
            if (content && !content.length) content = content.ready;
            if (!content || !content.length) continue;
            var out = [];
            for (var j = 0; j < content.length && out.length < config.maxItems; j++) {
                if (content[j] && content[j].name) out.push(content[j]);
            }
            if (out.length > 1) return out;
        }
        return [];
    }

    function chip(on) {
        var el = document.getElementById(CHIP_ID);
        if (!on) { if (el && el.parentNode) el.parentNode.removeChild(el); return; }
        if (el) return;
        el = document.createElement('div');
        el.id = CHIP_ID;
        el.textContent = 'Spotlight · OK to open';
        el.style.cssText = 'position:fixed;top:2rem;right:3rem;z-index:5;padding:0.5rem 1.1rem;' +
            'border-radius:2rem;font-size:1.1rem;color:rgba(255,255,255,0.9);' +
            'background:rgba(0,0,0,0.55);pointer-events:none;';
        document.body.appendChild(el);
    }

    function restore() {
        var h = window.__vidaaHome;
        if (h && showing && saved) {
            // Only when the preview is still ours: a focus move has already
            // replaced it otherwise.
            try { if (h.preview() === showing) h.setPreview(saved); } catch (e) {}
        }
        showing = null;
        saved = null;
        opened = false;
        chip(false);
    }

    function step(h) {
        var items = candidates(h);
        if (!items.length) return;
        var current;
        try { current = h.preview(); } catch (e) { return; }
        if (!showing) saved = current;
        else if (current !== showing) { restore(); lastInput = Date.now(); return; }
        index = (index + 1) % items.length;
        // Do not "spotlight" the item that is already focused.
        if (saved && items[index].id === saved.id) index = (index + 1) % items.length;
        showing = items[index];
        lastShown = Date.now();
        try { h.setPreview(showing); } catch (e) { showing = null; return; }
        chip(true);
    }

    function tick() {
        var h = home();
        if (!h || !enabled() || document.hidden) { if (showing) restore(); return; }
        var panelOpen = false;
        try { panelOpen = !!h.panelOpen(); } catch (e) {}
        if (panelOpen) { lastInput = Date.now(); return; }
        if (opened) { restore(); lastInput = Date.now(); return; }
        var now = Date.now();
        if (now - lastInput < config.idleMs) return;
        if (showing && now - lastShown < config.rotateMs) return;
        step(h);
    }

    function onInput(e) {
        lastInput = Date.now();
        if (!showing) return;
        if (e && e.type === 'keydown' && (e.keyCode === 13 || e.key === 'Enter')) {
            // Leave the preview: the details panel opens for it. Put the
            // focused item back once the panel has closed.
            opened = true;
            chip(false);
            return;
        }
        restore();
    }

    document.addEventListener('keydown', onInput, true);
    document.addEventListener('mousemove', onInput, true);
    document.addEventListener('mousedown', onInput, true);
    window.addEventListener('hashchange', function() { if (showing) restore(); });

    var timer = setInterval(tick, config.tickMs);

    if (window.__registerCommunityToggle) {
        window.__registerCommunityToggle({
            id: 'home-spotlight-toggle',
            lsKey: KEY,
            defaultValue: false,
            title: 'Home Spotlight',
            description: 'When the home screen is idle, show featured titles from the top catalog in the preview area'
        });
    }

    window.__vidaaSpotlight = {
        // Tests shorten the timings.
        configure: function(c) {
            for (var k in c) if (config.hasOwnProperty(k)) config[k] = c[k];
            clearInterval(timer);
            timer = setInterval(tick, config.tickMs);
        },
        showing: function() { return showing; },
        enabled: enabled
    };
    log('ready');
})();
