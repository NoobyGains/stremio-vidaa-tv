// ═══════════════════════════════════════════════════════════
// Video fit: Fit / Crop to fill / Stretch
// ═══════════════════════════════════════════════════════════
// Removes letterbox or pillarbox bars in the player (21:9 films, 4:3 shows).
//   Fit      the whole picture, bars where the shape differs (default)
//   Crop     fill the screen, keep the shape, cut the edges
//   Stretch  fill the screen, distort the shape
// Change it with Green then Blue on the remote (within 1.5 s), Z on a
// keyboard, or Settings > Vidaa TV > Video Fit. The choice is remembered.
//
// TV video planes often ignore object-fit, so the <video> element itself is
// scaled: it fills its container with the picture letterboxed inside, so the
// picture's on-screen size is worked out first and then scaled to fill.
//
// Based on the crop-to-fit patch in nova1O1's fork of this project.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('video-fit');
    var KEY = 'stremio_video_fit_mode';
    var MODES = ['contain', 'cover', 'fill'];
    var LABELS = { contain: 'Fit', cover: 'Crop to fill', fill: 'Stretch' };

    function getMode() {
        var m = RT.store.get(KEY, 'contain');
        return MODES.indexOf(m) !== -1 ? m : 'contain';
    }

    // The CSS transform for `mode`, or '' when the picture already fills the
    // element (or its size is not known yet).
    function computeTransform(cw, ch, vw, vh, mode) {
        if (mode === 'contain' || !vw || !vh || !cw || !ch) return '';
        var pw = Math.min(cw, ch * vw / vh); // picture size when fitted
        var ph = Math.min(ch, cw * vh / vw);
        var sx, sy;
        if (mode === 'fill') { sx = cw / pw; sy = ch / ph; }
        else { sx = sy = Math.max(cw / pw, ch / ph); }
        if (Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) return '';
        return 'scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    }

    function applyToVideo(video) {
        if (!video) return;
        var mode = getMode();
        // Native Fit needs no box measurement, even when undoing Crop.
        var t = mode === 'contain' ? '' : computeTransform(
            video.clientWidth || window.innerWidth,
            video.clientHeight || window.innerHeight,
            video.videoWidth, video.videoHeight, mode
        );
        // Only touch the element when this patch has something to set or to
        // undo, so Fit (the default) leaves the player exactly as upstream.
        if (!t && !video.__vidaaFitApplied) return;
        video.style.transformOrigin = 'center center';
        video.style.transform = t;
        if (video.parentElement) video.parentElement.style.overflow = t ? 'hidden' : '';
        video.__vidaaFitApplied = !!t;
        if (t) video.setAttribute('data-vidaa-fit', mode); else video.removeAttribute('data-vidaa-fit');
    }

    function applyAll() {
        var vids = document.querySelectorAll('video');
        for (var i = 0; i < vids.length; i++) applyToVideo(vids[i]);
    }

    function setMode(mode, quiet) {
        if (MODES.indexOf(mode) === -1) return;
        RT.store.set(KEY, mode);
        applyAll();
        log('mode ->', mode);
        if (!quiet) {
            try { window.__vidaaUI.toastCenter('Video: ' + LABELS[mode], { ms: 1500 }); } catch (e) {}
        }
    }

    function cycle() {
        setMode(MODES[(MODES.indexOf(getMode()) + 1) % MODES.length]);
    }

    RT.dom.onVideoAdded(function(v) {
        if (!v.__vidaaFitBound) {
            v.__vidaaFitBound = true;
            v.addEventListener('loadedmetadata', function() { applyToVideo(v); });
            v.addEventListener('resize', function() { applyToVideo(v); });
            // Theater rewrites the element's inline style on some state
            // changes; put the scale back when it was dropped.
            try {
                new MutationObserver(function() {
                    if (v.__vidaaFitApplied && !v.style.transform) applyToVideo(v);
                }).observe(v, { attributes: true, attributeFilter: ['style'] });
            } catch (e) {}
        }
        applyToVideo(v);
    });
    window.addEventListener('resize', applyAll);

    window.__vidaaKeys.on('green+blue', cycle, { route: 'player', priority: 600, suppress: true, window: 1500 });
    window.__vidaaKeys.on('z', cycle, { route: 'player' });

    if (window.__registerVidaaSettingsItem) {
        window.__registerVidaaSettingsItem({
            id: 'video-fit-mode',
            type: 'choice',
            label: 'Video Fit',
            lsKey: KEY,
            defaultValue: 'contain',
            getLabel: function() { return 'Video Fit: ' + LABELS[getMode()]; },
            options: MODES.map(function(m) {
                return {
                    label: LABELS[m],
                    isSelected: function() { return getMode() === m; },
                    onSelect: function() { setMode(m, true); }
                };
            })
        });
    }

    window.__vidaaVideoFit = {
        cycle: cycle,
        mode: getMode,
        setMode: setMode,
        computeTransform: computeTransform
    };
})();
