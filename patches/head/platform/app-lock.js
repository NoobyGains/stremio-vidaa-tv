// ═══════════════════════════════════════════════════════════
// App Lock: a PIN at start and after an idle period
// ═══════════════════════════════════════════════════════════
// Settings > Vidaa TV > App Lock sets a 4-digit PIN. The app then asks for
// it when it starts and, optionally, after it has sat idle for a chosen time
// (never while something is playing).
//
// It is a lock on THIS app on THIS TV: the PIN is kept (salted and hashed) in
// the app's own storage, and it is a deterrent, not security. "Forgot PIN"
// on the lock screen signs out and clears the app's data, so a forgotten PIN
// costs a sign-in rather than the TV.
//
// This is this build's own feature. It is not Stremio's profile PIN and does
// not read or change Stremio subscription state.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var log = RT.logger('app-lock');
    var PIN_KEY = 'stremio_app_lock_pin';
    var TIMEOUT_KEY = 'stremio_app_lock_timeout';
    var OVERLAY_ID = 'vidaa-app-lock';
    var PIN_LENGTH = 4;
    var TIMEOUTS = [0, 15, 30, 60, 120]; // minutes; 0 = at start only
    var TIMEOUT_LABELS = { 0: 'At start only', 15: 'After 15 min idle', 30: 'After 30 min idle', 60: 'After 1 hour idle', 120: 'After 2 hours idle' };

    var CELLS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'forgot', '0', 'delete'];
    var lastActivity = Date.now();
    var idleCheckMs = 30000;
    var ui = null; // the open keypad, or null

    // ── PIN storage ─────────────────────────────────────────────────
    function hash(salt, pin) {
        var s = salt + ':' + pin, h = 0x811c9dc5, round, i;
        for (round = 0; round < 200; round++) {
            for (i = 0; i < s.length; i++) {
                h ^= s.charCodeAt(i);
                h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
            }
            s = h.toString(16) + s;
            if (s.length > 64) s = s.slice(0, 64);
        }
        return h.toString(16);
    }
    function hasPin() { return /^v1:[0-9a-z]+:[0-9a-f]+$/.test(RT.store.get(PIN_KEY, '') || ''); }
    function setPin(pin) {
        var salt = Math.floor(Math.random() * 0xffffffff).toString(36);
        RT.store.set(PIN_KEY, 'v1:' + salt + ':' + hash(salt, pin));
    }
    function checkPin(pin) {
        var parts = String(RT.store.get(PIN_KEY, '') || '').split(':');
        return parts.length === 3 && hash(parts[1], pin) === parts[2];
    }
    function clearPin() { RT.store.remove(PIN_KEY); }
    function getTimeout() {
        var v = parseInt(RT.store.get(TIMEOUT_KEY, '0'), 10);
        return TIMEOUTS.indexOf(v) !== -1 ? v : 0;
    }

    // ── keypad overlay ──────────────────────────────────────────────
    // opts: title, cancellable, allowForgot, onSubmit(pin) -> true to close,
    // or a string to show as an error and start over.
    function openKeypad(opts) {
        closeKeypad();
        var root = document.createElement('div');
        root.id = OVERLAY_ID;
        root.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483600;' +
            'background:#0c0c10;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
            'font-family:PlusJakartaSans,sans-serif;color:#fff;';
        var title = document.createElement('div');
        title.style.cssText = 'font-size:2rem;font-weight:700;margin-bottom:0.6rem;';
        var note = document.createElement('div');
        note.style.cssText = 'font-size:1.1rem;min-height:1.6rem;margin-bottom:1.2rem;color:rgba(255,255,255,0.65);text-align:center;';
        var dots = document.createElement('div');
        dots.style.cssText = 'display:flex;margin-bottom:1.6rem;';
        var grid = document.createElement('div');
        grid.style.cssText = 'display:flex;flex-wrap:wrap;width:21rem;';
        root.appendChild(title); root.appendChild(note); root.appendChild(dots); root.appendChild(grid);

        var state = { opts: opts, entered: '', selected: 4, forgotArmed: false, root: root, cells: [] };

        function cellLabel(c) {
            if (c === 'delete') return '⌫';
            if (c === 'forgot') return opts.allowForgot ? 'Forgot' : (opts.cancellable ? 'Cancel' : '');
            return c;
        }
        for (var i = 0; i < CELLS.length; i++) {
            (function(idx) {
                var b = document.createElement('div');
                b.setAttribute('data-cell', CELLS[idx]);
                b.textContent = cellLabel(CELLS[idx]);
                b.style.cssText = 'box-sizing:border-box;width:6rem;height:4.4rem;margin:0.5rem;border-radius:0.8rem;' +
                    'display:flex;align-items:center;justify-content:center;font-size:' + (CELLS[idx].length > 1 && CELLS[idx] !== 'delete' ? '1.1rem' : '1.8rem') + ';' +
                    'background:rgba(255,255,255,0.06);border:0.2rem solid transparent;cursor:pointer;';
                b.onclick = function() { state.selected = idx; press(CELLS[idx]); };
                grid.appendChild(b);
                state.cells.push(b);
            })(i);
        }

        function render(message) {
            title.textContent = state.opts.title;
            note.textContent = message || state.opts.note || '';
            dots.innerHTML = '';
            for (var d = 0; d < PIN_LENGTH; d++) {
                var dot = document.createElement('div');
                dot.style.cssText = 'width:1.2rem;height:1.2rem;border-radius:50%;margin:0 0.6rem;border:0.15rem solid rgba(255,255,255,0.7);' +
                    'background:' + (d < state.entered.length ? '#fff' : 'transparent') + ';';
                dots.appendChild(dot);
            }
            root.setAttribute('data-entered', String(state.entered.length));
            for (var c = 0; c < state.cells.length; c++) {
                var on = c === state.selected;
                state.cells[c].style.borderColor = on ? 'rgba(255,255,255,0.8)' : 'transparent';
                state.cells[c].style.background = on ? '#2a2a2d' : 'rgba(255,255,255,0.06)';
                if (on) state.cells[c].setAttribute('data-selected', ''); else state.cells[c].removeAttribute('data-selected');
            }
        }

        function press(cell) {
            if (cell === 'delete') {
                state.forgotArmed = false;
                if (state.entered.length) { state.entered = state.entered.slice(0, -1); render(); }
                else if (state.opts.cancellable) cancel();
                return;
            }
            if (cell === 'forgot') {
                if (state.opts.allowForgot) {
                    if (!state.forgotArmed) {
                        state.forgotArmed = true;
                        render('Forgot PIN signs out and clears all settings on this TV. Select Forgot again to confirm.');
                        return;
                    }
                    log('forgot PIN: clearing app data');
                    try { window.localStorage.clear(); } catch (e) {}
                    window.location.reload();
                } else if (state.opts.cancellable) cancel();
                return;
            }
            state.forgotArmed = false;
            if (state.entered.length >= PIN_LENGTH) return;
            state.entered += cell;
            render();
            if (state.entered.length === PIN_LENGTH) {
                var pin = state.entered;
                var result = state.opts.onSubmit(pin);
                if (result === true) { if (ui === state) closeKeypad(); return; }
                if (ui !== state) return; // onSubmit opened the next step
                state.entered = '';
                render(typeof result === 'string' ? result : '');
            }
        }

        function cancel() {
            closeKeypad();
            if (state.opts.onCancel) state.opts.onCancel();
        }

        state.press = press;
        state.render = render;
        state.cancel = cancel;
        ui = state;
        (document.body || document.documentElement).appendChild(root);
        render();
    }

    function closeKeypad() {
        if (ui && ui.root.parentNode) ui.root.parentNode.removeChild(ui.root);
        ui = null;
        lastActivity = Date.now();
    }

    // While the keypad is open it owns every key: nothing reaches the app
    // underneath. Registered on window so it runs before the document-level
    // key dispatcher.
    function onKey(e) {
        lastActivity = Date.now();
        if (!ui) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type !== 'keydown') return;
        var k = e.keyCode;
        if (k >= 48 && k <= 57) return ui.press(String(k - 48));
        if (k >= 96 && k <= 105) return ui.press(String(k - 96));
        var col = ui.selected % 3, row = Math.floor(ui.selected / 3);
        if (k === 37 || k === 4) col = Math.max(0, col - 1);
        else if (k === 39 || k === 5) col = Math.min(2, col + 1);
        else if (k === 38 || k === 29460) row = Math.max(0, row - 1);
        else if (k === 40 || k === 29461) row = Math.min(3, row + 1);
        else if (k === 13 || k === 29443 || k === 65376) return ui.press(CELLS[ui.selected]);
        else if (k === 8 || k === 461 || k === 10009 || k === 27) return ui.press('delete');
        else return;
        ui.selected = row * 3 + col;
        ui.render();
    }
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('keypress', onKey, true);
    window.addEventListener('mousedown', function() { lastActivity = Date.now(); }, true);

    // ── flows ───────────────────────────────────────────────────────
    function lock() {
        if (!hasPin() || (ui && ui.opts.kind === 'lock')) return;
        var tries = 0;
        openKeypad({
            kind: 'lock',
            title: 'Enter PIN',
            allowForgot: true,
            onSubmit: function(pin) {
                if (checkPin(pin)) { log('unlocked'); return true; }
                tries++;
                return 'Wrong PIN' + (tries >= 3 ? '. Forgot signs out and clears this app.' : '');
            }
        });
    }

    function startSetPin() {
        openKeypad({
            kind: 'set', title: 'Choose a 4-digit PIN', cancellable: true,
            onSubmit: function(first) {
                openKeypad({
                    kind: 'set', title: 'Enter the PIN again', cancellable: true,
                    onSubmit: function(second) {
                        if (second !== first) { startSetPin(); ui.render('The two PINs did not match. Start again.'); return false; }
                        setPin(first);
                        log('PIN set');
                        try { window.__vidaaUI.toastCenter('App Lock is on', { ms: 2000 }); } catch (e) {}
                        return true;
                    }
                });
                return false;
            }
        });
    }

    function startRemovePin() {
        openKeypad({
            kind: 'set', title: 'Enter the current PIN to turn App Lock off', cancellable: true,
            onSubmit: function(pin) {
                if (!checkPin(pin)) return 'Wrong PIN';
                clearPin();
                log('PIN removed');
                try { window.__vidaaUI.toastCenter('App Lock is off', { ms: 2000 }); } catch (e) {}
                return true;
            }
        });
    }

    // ── idle timeout ────────────────────────────────────────────────
    function idleTick() {
        if (ui || !hasPin()) return;
        if (RT.inPlayer()) { lastActivity = Date.now(); return; }
        var minutes = getTimeout();
        if (minutes > 0 && Date.now() - lastActivity >= minutes * 60000) lock();
    }
    var idleTimer = setInterval(idleTick, idleCheckMs);

    // Ask at start.
    if (hasPin()) {
        if (document.body) lock();
        else document.addEventListener('DOMContentLoaded', lock);
    }

    if (window.__registerVidaaSettingsItem) {
        window.__registerVidaaSettingsItem({
            id: 'app-lock-pin',
            type: 'action',
            label: function() { return hasPin() ? 'App Lock: On (select to turn off)' : 'App Lock: Off (select to set a PIN)'; },
            onClick: function() { if (hasPin()) startRemovePin(); else startSetPin(); }
        });
        window.__registerVidaaSettingsItem({
            id: 'app-lock-timeout',
            type: 'choice',
            label: 'App Lock Timeout',
            lsKey: TIMEOUT_KEY,
            defaultValue: '0',
            getLabel: function() { return 'Ask for PIN: ' + TIMEOUT_LABELS[getTimeout()]; },
            options: TIMEOUTS.map(function(m) {
                return {
                    label: TIMEOUT_LABELS[m],
                    isSelected: function() { return getTimeout() === m; },
                    onSelect: function() { RT.store.set(TIMEOUT_KEY, String(m)); }
                };
            })
        });
    }

    // The keypad on its own, for other modules that need a PIN typed on the
    // remote (profile PINs). opts: title, note, onPin(pin), onCancel().
    window.__vidaaPinPad = {
        ask: function(opts) {
            openKeypad({
                kind: 'ask', title: opts.title, note: opts.note, cancellable: true,
                onCancel: opts.onCancel,
                onSubmit: function(pin) {
                    setTimeout(function() { opts.onPin(pin); }, 0);
                    return true;
                }
            });
        }
    };

    window.__vidaaAppLock = {
        hasPin: hasPin,
        isOpen: function() { return !!ui; },
        lock: lock,
        setPin: startSetPin,
        removePin: startRemovePin,
        // Tests move the clock instead of waiting.
        _idle: function(msAgo) { lastActivity = Date.now() - msAgo; idleTick(); },
        _setIdleCheck: function(ms) { clearInterval(idleTimer); idleTimer = setInterval(idleTick, ms); }
    };
})();
