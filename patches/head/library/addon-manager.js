// ═══════════════════════════════════════════════════════════
// Manage Addons: list, install by URL, remove
// ═══════════════════════════════════════════════════════════
// Theater's Addons screen can only re-sync the addons installed on another
// device. This adds a manager, opened from that screen (a chunk edit adds the
// button) or from Settings > Vidaa TV > Manage Addons: the installed addons
// with a Remove button each, and a field to install an addon from its
// manifest URL.
//
// Installing and removing use the engine's own Ctx InstallAddon /
// UninstallAddon actions, so the change syncs to the account like on any
// other Stremio app, and the engine's own rules apply (built-in addons
// cannot be removed; a profile without permission is refused).
(function() {
    'use strict';

    var RT = window.__vidaaRuntime;
    var UI = window.__vidaaUI;
    var log = RT.logger('addon-manager');
    var MODAL_ID = 'vidaa-addon-manager';
    var WAIT_MS = 10000;

    function toast(text) { try { UI.toastCenter(text, { ms: 3000 }); } catch (e) {} }

    // "stremio://host/x/manifest.json", a bare host, or a URL missing the
    // file name -> an http(s) manifest URL. Null when it cannot be one.
    function manifestUrl(text) {
        var u = String(text || '').trim();
        if (!u) return null;
        u = u.replace(/^stremio:\/\//i, 'https://');
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        if (!/^https?:\/\/[^\/\s?#]+\.[^\/\s?#]+|^https?:\/\/(localhost|\d+\.\d+\.\d+\.\d+)/i.test(u) || /\s/.test(u)) return null;
        if (!/\/manifest\.json(\?.*)?$/i.test(u)) u = u.replace(/\/+$/, '') + '/manifest.json';
        return u;
    }

    function validManifest(m) {
        return !!m && typeof m === 'object' && typeof m.id === 'string' && typeof m.name === 'string' &&
            typeof m.version === 'string' && Array.isArray(m.resources) && Array.isArray(m.types);
    }

    function errorText(args) {
        var e = args && args.error;
        return (e && (e.message || e.type)) || 'The engine refused the request';
    }

    // Dispatch a Ctx action and settle on its event or an engine Error.
    function request(action, descriptor, doneEvent) {
        return new Promise(function(resolve) {
            var finished = false;
            function finish(r) { if (finished) return; finished = true; off(); clearTimeout(timer); resolve(r); }
            var off = RT.core.onEvent(function(name, args) {
                if (name === 'Error') finish({ ok: false, message: errorText(args) });
                else if (name === doneEvent && args && args.transport_url === descriptor.transportUrl) finish({ ok: true });
            });
            var timer = setTimeout(function() { finish({ ok: false, message: 'The engine did not answer' }); }, WAIT_MS);
            RT.core.dispatch({ action: 'Ctx', args: { action: action, args: descriptor } }, 'ctx')
                .catch(function(e) { finish({ ok: false, message: (e && e.message) || 'The engine rejected the request' }); });
        });
    }

    function install(text) {
        var url = manifestUrl(text);
        if (!url) { toast('That is not an addon address'); return Promise.resolve(false); }
        toast('Fetching the addon…');
        return window.fetch(url).then(function(r) {
            if (!r.ok) throw new Error('The address answered ' + r.status);
            return r.json();
        }).then(function(manifest) {
            if (!validManifest(manifest)) throw new Error('That address is not a Stremio addon');
            return request('InstallAddon', { manifest: manifest, transportUrl: url, flags: { official: false, protected: false } }, 'AddonInstalled')
                .then(function(r) {
                    toast(r.ok ? '“' + manifest.name + '” installed' : 'Not installed: ' + r.message);
                    log('install', url, r.ok ? 'ok' : r.message);
                    return r.ok;
                });
        }).catch(function(e) {
            toast('Could not install: ' + ((e && e.message) || 'the address did not answer'));
            return false;
        });
    }

    function remove(addon) {
        return request('UninstallAddon', addon, 'AddonUninstalled').then(function(r) {
            toast(r.ok ? '“' + addon.manifest.name + '” removed' : 'Not removed: ' + r.message);
            log('remove', addon.transportUrl, r.ok ? 'ok' : r.message);
            return r.ok;
        });
    }

    function open() {
        return RT.core.getState('ctx').then(function(c) {
            var addons = (c && c.profile && c.profile.addons) || [];
            var m = UI.modal({
                id: MODAL_ID, title: 'Manage addons', width: '980px', maxHeight: '88vh',
                helpText: 'Addons installed on this account. Changes sync to your other Stremio devices.',
                bodyStyle: 'display:flex;flex-direction:column;overflow-y:auto;min-height:0;'
            });

            var bar = document.createElement('div');
            bar.style.cssText = 'display:flex;margin-bottom:14px;';
            var input = document.createElement('input');
            input.type = 'text';
            input.id = 'vidaa-addon-url';
            input.placeholder = 'Addon address, e.g. https://example.com/manifest.json';
            input.setAttribute('autocomplete', 'off');
            input.setAttribute('autocapitalize', 'off');
            input.style.cssText = 'flex:1;min-width:0;box-sizing:border-box;padding:12px 14px;margin-right:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);' +
                'background:rgba(255,255,255,0.06);color:#fff;font-size:1rem;font-family:PlusJakartaSans,sans-serif;';
            var add = UI.button('Install', { primary: true, id: 'vidaa-addon-install' });
            add.onclick = function() {
                install(input.value).then(function(ok) { if (ok) open(); });
            };
            bar.appendChild(input); bar.appendChild(add);
            m.body.appendChild(bar);

            addons.forEach(function(a) {
                var row = document.createElement('div');
                row.setAttribute('data-addon', a.manifest.id);
                row.style.cssText = 'display:flex;align-items:center;padding:10px 0;border-top:1px solid rgba(255,255,255,0.08);font-family:PlusJakartaSans,sans-serif;color:#fff;';
                var text = document.createElement('div');
                text.style.cssText = 'flex:1;min-width:0;margin-right:12px;';
                var name = document.createElement('div');
                name.style.cssText = 'font-weight:700;font-size:1.05rem;';
                name.textContent = a.manifest.name + '  ' + (a.manifest.version || '');
                var desc = document.createElement('div');
                desc.style.cssText = 'font-size:0.85rem;opacity:0.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
                desc.textContent = a.manifest.description || a.transportUrl;
                text.appendChild(name); text.appendChild(desc);
                row.appendChild(text);
                if (a.flags && a.flags.protected) {
                    var fixed = document.createElement('div');
                    fixed.style.cssText = 'font-size:0.85rem;opacity:0.55;padding:0 14px;';
                    fixed.textContent = 'Built in';
                    row.appendChild(fixed);
                } else {
                    var b = UI.button('Remove', { small: true });
                    var armed = false;
                    b.onclick = function() {
                        if (!armed) { armed = true; b.textContent = 'Select again to remove'; return; }
                        remove(a).then(function() { open(); });
                    };
                    row.appendChild(b);
                }
                m.body.appendChild(row);
            });
            try { add.focus(); } catch (e) {}
            return m;
        }).catch(function(e) {
            toast('Addons are not available yet');
            log('open failed:', (e && e.message) || e);
        });
    }

    if (window.__registerVidaaSettingsItem) {
        window.__registerVidaaSettingsItem({ id: 'addon-manager-open', type: 'action', label: 'Manage Addons', onClick: function() { open(); } });
    }

    window.__vidaaAddonManager = { open: open, install: install, manifestUrl: manifestUrl };
})();
