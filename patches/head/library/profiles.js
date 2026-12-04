// ═══════════════════════════════════════════════════════════
// Profiles: who's watching, add, remove
// ═══════════════════════════════════════════════════════════
// Theater has no screens for Stremio account profiles. This adds one:
// Settings > Vidaa TV > Profiles opens a "Who's watching?" picker; the
// account owner can also add and remove profiles there. Optionally the
// picker opens when the app starts.
//
// Everything goes through the engine's own actions (Ctx SwitchProfile,
// ProfilesManager CreateProfile / DeleteProfile), which call Stremio's
// account API. This module adds no entitlement of its own: how many profiles
// an account may have is decided by Stremio's server and the engine, and a
// refusal from either is shown as it comes. Profile PINs are checked by
// Stremio's server, not here.
//
// Needs the modern engine: the legacy engine (old firmware) has no profile
// support, and the picker says so.
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var UI = window.__vidaaUI;
    var log = RT.logger('profiles');
    var MODAL_ID = 'vidaa-profiles';
    var ASK_KEY = 'stremio_profiles_ask_at_start';
    var WAIT_MS = 10000;

    function toast(text) { try { UI.toastCenter(text, { ms: 2800 }); } catch (e) {} }

    function ctx() { return RT.core.getState('ctx'); }

    // The engine's profile list, with the id under one name (it serializes
    // it as `_id`).
    function profileList(c) {
        return ((c && c.userProfiles) || []).map(function(p) {
            return {
                id: p._id || p.id, name: p.name || 'Profile', hasPin: !!p.hasPin,
                isMaster: !!p.isMaster, selected: !!p.selected
            };
        });
    }

    function errorText(args) {
        var e = args && args.error;
        return (e && (e.message || e.type)) || 'Stremio refused the request';
    }

    // Run `dispatch`, then settle on the first of: `done(event, args)` true,
    // an engine Error event, or a timeout.
    function request(dispatch, done) {
        return new Promise(function(resolve) {
            var finished = false;
            function finish(result) {
                if (finished) return;
                finished = true;
                off();
                clearTimeout(timer);
                resolve(result);
            }
            var off = RT.core.onEvent(function(name, args) {
                if (name === 'Error') finish({ ok: false, message: errorText(args) });
                else if (done(name, args)) finish({ ok: true });
            });
            var timer = setTimeout(function() { finish({ ok: false, message: 'No answer from Stremio. Check the connection.' }); }, WAIT_MS);
            try {
                dispatch().catch(function(e) { finish({ ok: false, message: (e && e.message) || 'The engine rejected the request' }); });
            } catch (e) { finish({ ok: false, message: (e && e.message) || 'The engine rejected the request' }); }
        });
    }

    function switchTo(profile, pin) {
        return request(function() {
            return RT.core.dispatch({ action: 'Ctx', args: { action: 'SwitchProfile', args: { profile_id: profile.id, pin: pin || null } } }, 'ctx');
        }, function(name, args) {
            return name === 'ProfileSwitched' && args && args.uid === profile.id;
        }).then(function(r) {
            if (!r.ok) { toast(profile.hasPin ? 'Could not switch: ' + r.message : r.message); return open(); }
            log('switched to', profile.id);
            UI.closeModal(MODAL_ID);
            toast('Watching as ' + profile.name);
            // Back to the board, which reloads for the new profile.
            if (window.location.hash.indexOf('#/player') !== 0) window.location.hash = '#/';
        });
    }

    function choose(profile) {
        if (profile.selected) { UI.closeModal(MODAL_ID); return; }
        if (!profile.hasPin) return switchTo(profile, null);
        UI.closeModal(MODAL_ID);
        window.__vidaaPinPad.ask({
            title: 'PIN for ' + profile.name,
            onPin: function(pin) { switchTo(profile, pin); },
            onCancel: open
        });
    }

    // After create/delete the engine refetches the user; wait for the list
    // of profiles to change.
    function waitForChange(before) {
        return new Promise(function(resolve) {
            var started = Date.now();
            (function poll() {
                ctx().then(function(c) {
                    var now = profileList(c).map(function(p) { return p.id; }).sort().join(',');
                    if (now !== before) return resolve(true);
                    if (Date.now() - started > WAIT_MS) return resolve(false);
                    setTimeout(poll, 400);
                }).catch(function() { resolve(false); });
            })();
        });
    }

    function manage(profiles, action, args, okText) {
        var before = profiles.map(function(p) { return p.id; }).sort().join(',');
        var failed = null;
        var off = RT.core.onEvent(function(name, a) { if (name === 'Error' && !failed) failed = errorText(a); });
        return RT.core.dispatch({ action: 'Load', args: { model: 'ProfilesManager', args: null } }, 'profiles_manager')
            .then(function() {
                return RT.core.dispatch({ action: 'ProfilesManager', args: { action: action, args: args } }, 'profiles_manager');
            })
            .then(function() {
                return new Promise(function(resolve) {
                    var settled = false;
                    waitForChange(before).then(function(changed) { if (!settled) { settled = true; resolve(changed); } });
                    (function watch() {
                        if (settled) return;
                        if (failed) { settled = true; return resolve(false); }
                        setTimeout(watch, 200);
                    })();
                });
            })
            .then(function(changed) {
                off();
                toast(changed ? okText : (failed || 'Stremio did not confirm the change'));
                return open();
            })
            .catch(function(e) {
                off();
                toast((e && e.message) || 'The engine rejected the request');
                return open();
            });
    }

    function openAdd(profiles) {
        var create = UI.button('Create', { primary: true, id: 'vidaa-profile-create' });
        var createPin = UI.button('Create with a PIN', { id: 'vidaa-profile-create-pin' });
        var m = UI.modal({
            id: MODAL_ID, title: 'Add a profile', width: '640px', closeLabel: 'Back',
            helpText: 'The new profile starts with a copy of this account’s addons.',
            footerButtons: [createPin, create],
            onClose: open
        });
        var input = document.createElement('input');
        input.type = 'text';
        input.id = 'vidaa-profile-name';
        input.maxLength = 24;
        input.placeholder = 'Name';
        input.setAttribute('autocomplete', 'off');
        input.style.cssText = 'width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);' +
            'background:rgba(255,255,255,0.06);color:#fff;font-size:1.1rem;font-family:PlusJakartaSans,sans-serif;';
        m.body.appendChild(input);
        try { input.focus(); } catch (e) {}

        function go(pin) {
            var name = input.value.replace(/\s+/g, ' ').trim();
            if (!name) { toast('Give the profile a name'); return; }
            UI.closeModal(MODAL_ID);
            manage(profiles, 'CreateProfile', {
                name: name, clone_addons: true, pin: pin, can_manage_addons: true,
                avatar: (profiles.length % 8) + 1, gravatar_hash: null
            }, 'Profile “' + name + '” added');
        }
        create.onclick = function() { go(null); };
        createPin.onclick = function() {
            var name = input.value.replace(/\s+/g, ' ').trim();
            if (!name) { toast('Give the profile a name'); return; }
            UI.closeModal(MODAL_ID);
            window.__vidaaPinPad.ask({
                title: 'Choose a PIN for ' + name,
                onPin: function(pin) { input.value = name; go(pin); },
                onCancel: function() { openAdd(profiles); }
            });
        };
    }

    function openRemove(profiles) {
        var m = UI.modal({
            id: MODAL_ID, title: 'Remove a profile', width: '640px', closeLabel: 'Back',
            helpText: 'Removing a profile also removes its library and watch history. Select twice to confirm.',
            bodyStyle: 'display:flex;flex-direction:column;',
            onClose: open
        });
        profiles.filter(function(p) { return !p.isMaster && !p.selected; }).forEach(function(p) {
            var b = UI.button('Remove ' + p.name, { danger: true });
            b.setAttribute('data-profile-remove', p.id);
            b.style.marginBottom = '10px';
            var armed = false;
            b.onclick = function() {
                if (!armed) { armed = true; b.textContent = 'Select again to remove ' + p.name; return; }
                UI.closeModal(MODAL_ID);
                manage(profiles, 'DeleteProfile', { profile_id: p.id }, 'Profile “' + p.name + '” removed');
            };
            m.body.appendChild(b);
        });
        var first = m.body.querySelector('button');
        if (first) first.focus();
    }

    function open() {
        return ctx().then(function(c) {
            var auth = c && c.profile && c.profile.auth;
            var supported = c && Array.isArray(c.userProfiles);
            var profiles = profileList(c);
            var current = null;
            for (var i = 0; i < profiles.length; i++) if (profiles[i].selected) current = profiles[i];
            // Only the account owner manages profiles.
            var isOwner = !!auth && !(auth.user && auth.user.parent_id);

            var help = !auth ? 'Sign in to Stremio to use profiles.'
                : !supported ? 'Profiles need the newer engine, which this TV’s firmware cannot run.'
                : !profiles.length ? 'This account has no profiles yet.'
                : 'Choose who is watching. Each profile has its own library, history and addons.';
            var footer = [];
            if (auth && supported && isOwner) {
                var removable = profiles.filter(function(p) { return !p.isMaster && !p.selected; });
                if (removable.length) {
                    var remove = UI.button('Remove a profile', { id: 'vidaa-profile-remove' });
                    remove.onclick = function() { openRemove(profiles); };
                    footer.push(remove);
                }
                var add = UI.button('Add a profile', { id: 'vidaa-profile-add' });
                add.onclick = function() { openAdd(profiles); };
                footer.push(add);
            }
            var m = UI.modal({
                id: MODAL_ID, title: 'Who’s watching?', width: '900px', helpText: help,
                bodyStyle: 'display:flex;flex-wrap:wrap;',
                footerButtons: footer
            });
            profiles.forEach(function(p) {
                var b = UI.button('', {});
                b.setAttribute('data-profile', p.id);
                b.style.cssText += 'min-width:11rem;margin:0 12px 12px 0;padding:18px 16px;font-size:1.15rem;' +
                    (p.selected ? 'border:2px solid rgba(255,255,255,0.75);' : '');
                var name = document.createElement('div');
                name.textContent = p.name;
                var meta = document.createElement('div');
                meta.style.cssText = 'font-size:0.8rem;font-weight:500;opacity:0.65;margin-top:4px;';
                meta.textContent = [p.selected ? 'Watching now' : '', p.isMaster ? 'Owner' : '', p.hasPin ? 'PIN' : ''].filter(Boolean).join(' · ') || ' ';
                b.appendChild(name); b.appendChild(meta);
                b.onclick = function() { choose(p); };
                m.body.appendChild(b);
            });
            var focus = m.body.querySelector('[data-profile="' + (current ? current.id : '') + '"]') || m.body.querySelector('button') || footer[footer.length - 1] || m.closeBtn;
            try { focus.focus(); } catch (e) {}
            return m;
        }).catch(function(e) {
            toast('Profiles are not available yet');
            log('open failed:', (e && e.message) || e);
        });
    }

    // Ask at start, when the account has more than one profile.
    RT.coreReady(function() {
        if (!RT.store.getBool(ASK_KEY, false)) return;
        setTimeout(function() {
            ctx().then(function(c) {
                if (c && c.profile && c.profile.auth && (c.userProfiles || []).length > 1 && !RT.inPlayer()) open();
            }).catch(function() {});
        }, 1500);
    });

    if (window.__registerVidaaSettingsItem) {
        window.__registerVidaaSettingsItem({ id: 'profiles-open', type: 'action', label: 'Profiles', onClick: function() { open(); } });
        window.__registerCommunityToggle({
            id: 'profiles-ask-toggle', lsKey: ASK_KEY, defaultValue: false,
            title: 'Ask Who’s Watching at Start',
            description: 'Open the profile picker when the app starts, if the account has more than one profile'
        });
    }

    window.__vidaaProfiles = { open: open };
})();
