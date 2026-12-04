// ═══════════════════════════════════════════════════════════
// Colour themes
// ═══════════════════════════════════════════════════════════
// Settings > Vidaa TV > Colour Theme recolours the app: background, panels,
// the focus highlight and the accent (seek bar, badges, scroll bars).
//
// Theater ships its CSS as strings that style-loader injects as <style>
// elements, with the palette written as literal colours. This module rewrites
// those literals to CSS variables with the original colour as the fallback
// (`var(--vidaa-theme-bg, #0c0c10)`), then sets the variables for the chosen
// theme. With the default theme nothing is rewritten and nothing is set, so
// the app renders exactly as upstream.
//
// This is this build's own palette switcher. It does not read or change the
// account's Stremio subscription state.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('themes');
    var KEY = 'stremio_color_theme';

    // name -> [background, panel, focus highlight, accent]
    var THEMES = {
        'default': null,
        'ocean':   ['#0a1018', '#111a26', '#22303f', '#3d8bfd'],
        'forest':  ['#0a100c', '#121a15', '#24302a', '#2fae6b'],
        'crimson': ['#100a0c', '#1a1215', '#30242a', '#e0455a'],
        'amber':   ['#100e0a', '#1a1610', '#302a20', '#e8a020'],
        'black':   ['#000000', '#0b0b0b', '#242424', '#7b5bf5']
    };
    var ORDER = ['default', 'ocean', 'forest', 'crimson', 'amber', 'black'];
    var LABELS = {
        'default': 'Stremio Purple', 'ocean': 'Ocean Blue', 'forest': 'Forest Green',
        'crimson': 'Crimson', 'amber': 'Amber', 'black': 'Pure Black'
    };

    // Upstream literal -> variable. The last entry is the background at 80%
    // (overlays), derived from the theme's background.
    var SLOTS = [
        { find: /#0c0c10/gi, name: '--vidaa-theme-bg', fallback: '#0c0c10' },
        { find: /#141418/gi, name: '--vidaa-theme-panel', fallback: '#141418' },
        { find: /#2a2a2d/gi, name: '--vidaa-theme-focus', fallback: '#2a2a2d' },
        { find: /#7b5bf5/gi, name: '--vidaa-theme-accent', fallback: '#7b5bf5' },
        { find: /rgba\(12, 12, 16, 0\.8\)/g, name: '--vidaa-theme-bg-80', fallback: 'rgba(12, 12, 16, 0.8)' }
    ];
    var ANY = /#0c0c10|#141418|#2a2a2d|#7b5bf5|rgba\(12, 12, 16, 0\.8\)/i;

    function getTheme() {
        var t = RT.store.get(KEY, 'default');
        return THEMES.hasOwnProperty(t) ? t : 'default';
    }

    function rewriteCss(css) {
        // Leave a literal alone when it is already a variable's fallback.
        for (var i = 0; i < SLOTS.length; i++) {
            var s = SLOTS[i];
            css = css.replace(s.find, function(m, offset, whole) {
                var lead = s.name + ', ';
                var before = whole.substr(Math.max(0, offset - lead.length), lead.length);
                return before === lead ? m : 'var(' + s.name + ', ' + s.fallback + ')';
            });
        }
        return css;
    }

    function rewriteStyle(el) {
        if (!el || el.__vidaaThemed) return;
        var css = el.textContent;
        if (!css || !ANY.test(css)) return;
        var out = rewriteCss(css);
        if (out !== css) el.textContent = out;
        el.__vidaaThemed = true;
    }

    function rewriteAll() {
        var styles = document.querySelectorAll('style');
        for (var i = 0; i < styles.length; i++) rewriteStyle(styles[i]);
    }

    var watching = false;
    function watch() {
        if (watching) return;
        watching = true;
        rewriteAll();
        // style-loader appends a <style> per lazily loaded chunk.
        try {
            new MutationObserver(function(records) {
                for (var i = 0; i < records.length; i++) {
                    var added = records[i].addedNodes;
                    for (var j = 0; j < added.length; j++) {
                        if (added[j].nodeName === 'STYLE') rewriteStyle(added[j]);
                    }
                }
            }).observe(document.head || document.documentElement, { childList: true });
        } catch (e) { log('observer failed', e && e.message); }
        document.addEventListener('DOMContentLoaded', rewriteAll);
    }

    function hexToRgba(hex, a) {
        var n = parseInt(hex.slice(1), 16);
        return 'rgba(' + (n >> 16 & 255) + ', ' + (n >> 8 & 255) + ', ' + (n & 255) + ', ' + a + ')';
    }

    function apply() {
        var name = getTheme();
        var t = THEMES[name];
        var root = document.documentElement;
        if (!t) {
            for (var i = 0; i < SLOTS.length; i++) root.style.removeProperty(SLOTS[i].name);
            root.removeAttribute('data-vidaa-theme');
            return;
        }
        watch();
        root.style.setProperty('--vidaa-theme-bg', t[0]);
        root.style.setProperty('--vidaa-theme-panel', t[1]);
        root.style.setProperty('--vidaa-theme-focus', t[2]);
        root.style.setProperty('--vidaa-theme-accent', t[3]);
        root.style.setProperty('--vidaa-theme-bg-80', hexToRgba(t[0], 0.8));
        root.setAttribute('data-vidaa-theme', name);
    }

    function setTheme(name) {
        if (!THEMES.hasOwnProperty(name)) return;
        RT.store.set(KEY, name);
        apply();
        log('theme ->', name);
    }

    apply();

    if (window.__registerVidaaSettingsItem) {
        window.__registerVidaaSettingsItem({
            id: 'color-theme',
            type: 'choice',
            label: 'Colour Theme',
            lsKey: KEY,
            defaultValue: 'default',
            getLabel: function() { return 'Colour Theme: ' + LABELS[getTheme()]; },
            options: ORDER.map(function(name) {
                return {
                    label: LABELS[name],
                    isSelected: function() { return getTheme() === name; },
                    onSelect: function() { setTheme(name); }
                };
            })
        });
    }

    window.__vidaaThemes = {
        names: function() { return ORDER.slice(); },
        theme: getTheme,
        setTheme: setTheme,
        rewriteCss: rewriteCss
    };
})();
