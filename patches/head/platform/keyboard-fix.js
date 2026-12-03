    // VIDAA keyboard fix v6 — ONE owner for "mirror a text field's value into
    // the app".
    //
    // The VIDAA system keyboard (OSK) sets input.value directly without firing
    // DOM events on some firmwares, so the app (which only listens to `change`)
    // never saw the text. v5 answered that with THREE overlapping layers that
    // each applied the value IMMEDIATELY (this file's 250 ms #/search poll +
    // a location.hash rewrite, the shared TextField chunk edit's input/blur/
    // 500 ms poll, and a 100 ms poll in search.chunk.js). On the search screen
    // the first typed character became the query within ~100 ms, the result
    // rows mounted with autoFocus, spatial navigation blurred the <input> and
    // the TV keyboard closed — issue #38 ("search runs after one character").
    // Each character also pushed ~7 history entries.
    //
    // v6:
    //   Layer 1 (kept): the HTMLInputElement.value setter fires a synthetic
    //     `input` event, so keyboards (and our own Auto-Detect fill) that
    //     write through the JS setter are observable.
    //   window.__vidaaBindTextField(input, props, onCleanup): called by the
    //     shared TextField (patches/chunk-edits/main.chunk.js.json) for every
    //     field. It is the only code that delivers a field's value to the app:
    //       • real submit signals (Enter/Select key, native `change`, `blur`)
    //         apply the value immediately;
    //       • a value that changes while the field is focused with no submit
    //         signal (OSK typing, with or without events — a poll catches the
    //         event-less writes) is applied only after it has been stable for
    //         TYPING_QUIET_MS;
    //       • a value written while the field is NOT focused (Auto-Detect's
    //         fill) is applied immediately — nobody is typing;
    //       • duplicates are never delivered (each delivery is a history entry
    //         on the search route), and the app's own value writes are not
    //         echoed back as user input.
    //     onChange(value, replace): `replace` is true for the 2nd+ delivery in
    //     one focus session, so the search route keeps ONE history entry per
    //     typing session instead of one per pause.
    //   window.__vidaaKeepTypingFocus(): true while the focused field holds
    //     user-typed text — the search route's result rows check it before
    //     auto-focusing, so results appearing never pull focus (and the TV
    //     keyboard) away from the field mid-word.
    (function() {
        window.__STREMIO_PATCH_VERSION__ = 6;

        // Pause (ms) a focused field's value must stay unchanged before it is
        // applied without a submit signal. Long enough for D-pad typing on an
        // on-screen keyboard; intermediate applies are harmless anyway because
        // the focus guard keeps the keyboard up.
        var TYPING_QUIET_MS = 1500;
        // How often a bound field's value is sampled, for keyboards that write
        // natively without firing any event (bypassing the Layer 1 setter).
        var VALUE_POLL_MS = 250;

        var RTk = window.__vidaaRuntime;

        // Layer 1: Override HTMLInputElement.prototype.value setter
        try {
            var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            if (desc && desc.set) {
                var origSet = desc.set;
                var origGet = desc.get;
                var guard = false;
                Object.defineProperty(HTMLInputElement.prototype, 'value', {
                    get: origGet,
                    set: function(v) {
                        var old = origGet.call(this);
                        origSet.call(this, v);
                        if (v !== old && !guard) {
                            guard = true;
                            try {
                                this.dispatchEvent(new Event('input', { bubbles: true }));
                            } catch(e) {}
                            guard = false;
                        }
                    },
                    configurable: true
                });
            }
        } catch(e) {}

        // The field currently holding user-typed text (focus guard), or null.
        var typingEl = null;

        window.__vidaaKeepTypingFocus = function() {
            return !!typingEl && document.activeElement === typingEl;
        };

        function isSubmitKey(ev) {
            return ev.key === 'Enter' || ev.keyCode === 13 || ev.key === 'Select';
        }

        window.__vidaaBindTextField = function(input, props, onCleanup) {
            function read() {
                var v = input.value;
                return (v === null || v === undefined) ? '' : String(v);
            }

            var lastSeen = read();     // last value observed in the field
            var committed = lastSeen;  // last value the app is known to hold
            var timer = null;          // pending quiet-period apply
            var sessionCommits = 0;    // deliveries since the field gained focus
            var appWriting = false;
            var wasConnected = false;
            var pollId = null;
            var disposed = false;

            function focused() { return document.activeElement === input; }

            function cancelTimer() {
                if (timer !== null) { clearTimeout(timer); timer = null; }
            }

            // Deliver the current value to the app (immediately). `submit`
            // additionally fires a distinct onSubmit for the Enter/Select key.
            function commit(submit) {
                cancelTimer();
                if (disposed) return;
                var v = read();
                lastSeen = v;
                if (v !== committed) {
                    // A user change delivered while the field has focus: keep
                    // the focus here until the field blurs.
                    if (focused()) typingEl = input;
                    committed = v;
                    var replace = sessionCommits > 0;
                    sessionCommits++;
                    if (props.onChange) props.onChange(v, replace);
                }
                if (submit && props.onSubmit && props.onSubmit !== props.onChange) props.onSubmit(v);
            }

            // A user-originated value change was observed.
            function changed() {
                if (focused()) {
                    typingEl = input;
                    cancelTimer();
                    timer = setTimeout(function() { timer = null; commit(false); }, TYPING_QUIET_MS);
                } else {
                    commit(false);
                }
            }

            function observe() {
                if (appWriting || disposed) return;
                var v = read();
                if (v === lastSeen) return;
                lastSeen = v;
                changed();
            }

            // The app's own value writes (the TextField's value effect) go
            // through here so they are never mistaken for typing.
            input.__vidaaSetFromApp = function(v) {
                var before = read();
                appWriting = true;
                try { input.value = v; } finally { appWriting = false; }
                var after = read();
                committed = after;
                if (after !== before) {
                    lastSeen = after;
                    cancelTimer();  // the app's value replaced the pending text
                }
            };

            input.addEventListener('input', observe);
            input.addEventListener('change', function() { commit(false); });
            input.addEventListener('keydown', function(ev) {
                if (isSubmitKey(ev)) commit(true);
            });
            input.addEventListener('focus', function() { sessionCommits = 0; });
            input.addEventListener('blur', function() {
                commit(false);
                if (typingEl === input) typingEl = null;
            });

            function dispose() {
                if (disposed) return;
                disposed = true;
                cancelTimer();
                if (pollId !== null) { clearInterval(pollId); pollId = null; }
                if (typingEl === input) typingEl = null;
            }

            pollId = RTk.poll(function() {
                if (input.isConnected) { wasConnected = true; observe(); }
                else if (wasConnected) dispose();
            }, VALUE_POLL_MS);

            if (typeof onCleanup === 'function') {
                try { onCleanup(dispose); } catch (e) {}
            }
        };
    })();
