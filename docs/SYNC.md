# Syncing with Stremio upstream

This repository is a **patch layer on top of replaceable Stremio artifacts**, not a
source fork. Keeping that separation mechanical is the whole point of the layout:

```
upstream/                  replaceable Stremio artifacts (never hand-edit)
  theater-1.10.0/          the compiled TV frontend (chunks, assets; dir is
                           recorded in UPSTREAM.lock.json, build reads it from there)
  core-web/<version>/      modern stremio-core-web engine (v5-worker.js + wasm)
  core-web-legacy/<version>/  legacy engine for browsers without wasm reference
                           types (issue #37) — see "Two engines" below
  translations/            50 per-language translation chunks
UPSTREAM.lock.json         version + source URL + SHA-256 of every upstream file
patches/                   everything that makes this a VIDAA build
  head/                    patch scripts, inlined into index.html at build
    kernel/                the shared toolbox — runtime.js (the __vidaaRuntime
                           kernel — toast, logger, store, fetchTimeout,
                           probeServer, when, onRegistryReady,
                           serverConfigured, poll), core.js (RT.core — the
                           Promise-normalized getState/dispatch/onState seam
                           to the WASM core, with field validation), keys.js
                           (the vidaaKeys dispatcher — the ONE remote keydown
                           listener), dom-watch.js (RT.dom — the ONE
                           MutationObserver: onAdded/onVideoAdded/
                           currentVideo/onVideoChanged), playback-health.js
                           (RT.stall — the ONE stall detector/coordinator
                           with recover/inform strategy phases),
                           server-url.js (the serverUrl module owning the
                           streaming server URL lifecycle: ?server= ingest,
                           boot push-to-core, event-driven core→localStorage
                           mirror, health monitor + heal), native-player.js
                           (the VERIFIED native handoff launcher + in-flight
                           guard + shared URL memo), ui.js (esc, buttons,
                           modals, transients, serverAdvice copy),
                           device.js, settings-store.js (registry +
                           schema-derived reset, incl. the wipe mode),
                           diagnostics-registry.js, streams.js (label
                           predicates + formatters)
    platform/ player/ subtitles/ audio/ torrents/ library/ settings/
    diagnostics/           feature patches by domain; index.template.html
                           (not filenames) fixes the inline order
  chunk-edits/*.json       surgical {find, replace} ops on pristine chunks
  custom/core.chunk.js     the worker-factory shim that swaps in the v5 engine
                           and picks modern vs legacy per device (a template:
                           the build fills engine versions + inlines
                           custom/wasm-detect.js, the ONE wasm feature detector,
                           which sw.js also inlines)
  index.template.html      page skeleton ({{VERSION}}, {{COMMIT}} stamped at build)
  sw.template.js           service worker (cache manifest generated at build)
scripts/build.mjs          assembles app/ from the above; enforces the lock;
                           minifies the patch layer at inline time (esbuild,
                           ES5 target, output-only — patches/ sources stay
                           readable; --no-minify for debugging builds)
app/                       build output — this is what gets deployed (not
                           committed; CI builds it on deploy, `npm run build`
                           builds it locally). The legacy engine ships in
                           app/core-legacy/
```

`npm run build` fails loudly if a chunk edit's `find` string no longer matches
exactly once, or if any upstream file's hash differs from the lock. Silent
regressions are what the strictness is for — don't bypass it.

## What can actually be synced

The compiled UI ("Stremio Theater") has no open-source repo: it is not in the
public Stremio/stremio-web repo (that repo is a different, mouse-first app).
Stremio distributes the compiled TV app officially from its CDN —
`https://wn7lso8ghdka.stremio.com/hisense/<version>/index.html` — but keeps only
the current version there: 1.9.2 now 404s behind a redirect, and 1.10.0 is what
is live. Static dumps of past versions exist at
[ananjaser1211/stremio-hisense-tvos](https://github.com/ananjaser1211/stremio-hisense-tvos);
that repo is the only surviving public copy of 1.9.2. The UI has no sync
procedure either way (see Provenance) — the syncable, Stremio-published
components are:

| Component | Source | Current |
|---|---|---|
| Engine (modern) | `@stremio/stremio-core-web` on npm (MIT) | 0.69.4 (npm `latest`, synced 2026-12-04; see "Choosing the modern version") |
| Engine (legacy, Chromium < 96) | `@stremio/stremio-core-web` on npm (MIT) | 0.57.0 — the newest build without wasm reference types; pinned, see [Two engines](#two-engines) |
| Translations | [Stremio/stremio-translations](https://github.com/Stremio/stremio-translations) | master, synced 2026-10-08 |
| WebTorrent trackers | [ngosang/trackerslist](https://github.com/ngosang/trackerslist) websocket list | master, synced 2026-10-07 |
| TV frontend | Stremio CDN (`wn7lso8ghdka.stremio.com/hisense/<ver>/`, current version only) · dumps at [ananjaser1211/stremio-hisense-tvos](https://github.com/ananjaser1211/stremio-hisense-tvos) | **1.10.0** (re-baselined 2026-10-08; still no sync path — see Provenance) |

## Sync procedure

```bash
# 1. Engine (find the latest version at https://www.npmjs.com/package/@stremio/stremio-core-web)
node scripts/sync-core.mjs --version 0.69.4
#    The legacy engine is synced separately and rarely (see "Two engines"):
#    node scripts/sync-core.mjs --version 0.57.0 --legacy

# 2. Translations (prints a per-language merge report)
node scripts/sync-translations.mjs

# 3. WebTorrent trackers (rewrites the TRACKERS array in
#    patches/head/torrents/webtorrent-streaming.js; only the
#    repo's wss:// websocket list applies — udp/http announce is browser-unusable)
npm run sync-trackers

# 4. Rebuild (refreshes UPSTREAM.lock.json hashes after intentional changes)
#    (a fresh clone needs `npm ci` first — esbuild is a devDependency of the
#    patch-layer minification; --no-minify ships the readable layer instead)
node scripts/build.mjs --update-lock

# 5. Verify
npx playwright test            # the full suite against the freshly built app/
node scripts/probe-core.mjs    # boots the site headlessly; confirms the WASM core initializes
node scripts/probe-server.mjs  # boots with a mock streaming server; confirms ?server= sync,
                                # StreamingServer.Reload, and the core's server client (all
                                # resources must reach Ready)
node scripts/probe-actions.mjs --out new.json   # sends EVERY action shape Theater + the
                                # patches dispatch; any deserialisation rejection ("missing
                                # field", "unknown variant") of a shipped shape fails it
node scripts/probe-actions.mjs --core legacy     # the same against the legacy engine
node scripts/probe-actions.mjs --diff old.json new.json  # verdict + state-shape drift
                                # between two engines (run the old build with --dir)

# 6. Manual TV smoke checklist (before deploying — the suite can't cover real hardware)
#    login · browse Board/Discover/Search · play a Real-Debrid stream · subtitles
#    on/off/size/language · Yellow key native-player handoff · settings toggles
#    (Vidaa TV category) · diagnostics panel (Green+Red) · exit button

# 7. Commit (app/ is git-ignored); CI re-runs the suite, then builds and deploys app/.
```

### If the new engine breaks the old UI

State-model drift between stremio-core versions can break the Theater UI in ways
the tests catch (or only the TV reveals). `probe-actions.mjs` is the first
check: a rejected action shape is fixed with a chunk edit, like the
`PullUserFromAPI` `args: {}` edit in `main.chunk.js.json` (Theater sends the
bare action; every core from 0.57.0 on requires `args`). Otherwise bisect:
`node scripts/sync-core.mjs --version 0.60.2` (then repeat steps 4–5) until you
find the newest version that works, and pin that in `UPSTREAM.lock.json`. Git
history holds every predecessor — `git revert` the sync commit to roll back
entirely.

0.65.1 → 0.69.2 (2026-12-03) needed no new edit: every shipped action shape
is accepted, a 0.65.1 profile (storage schema 25) migrates to 31 with settings
and library intact, and the state change is additive apart from
`player.audioPreference` / `subtitlePreference` / `videoScale` (0.66.0 moved
those preferences into the streams bucket and removed the `Player`
`AudioPreferenceChanged` / `SubtitlePreferenceChanged` / `VideoScaleChanged`
actions; Theater 1.10.0 and the patches never send or read them). From 0.67.0
the worker's `init` also takes `{platform, os, notificationTemplates}`;
Theater passes only `{appVersion, shellVersion}`, and the core parses the
missing info leniently (platform "unknown", no remote-config notifications,
which Theater has no UI for), so nothing extra is passed on purpose.

0.69.2 → 0.69.4 (2026-12-04) needed no edit either: the storage schema stays
31 and `probe-actions.mjs` accepts every shipped shape. The two releases only
persist two more settings (the player clock, stremio-core #1169; "hide other
subtitle languages", #1090), neither of which Theater 1.10.0 has UI for.

### Choosing the modern version

Stremio's own web app (stremio-web v6.1.3, 2026-11-30) ships 0.68.0; 0.69.x
is newer than anything Stremio ships. 0.69.x (now 0.69.4) was chosen over
0.68.0 because:

- 0.69.2 is the first core that really skips invalid library items from the API
  (stremio-core #1172: `#[serde_as]` sat after `#[derive]`, so `VecSkipError`
  never applied). Every earlier core, 0.57.0 to 0.69.1 and the 0.68.0 that
  stremio-web ships, shows an EMPTY library when the account holds one
  malformed item (reproduced with the item from that PR's unit test; 0.69.2
  shows the valid items);
- the rest of 0.69.x is Supporter subtitle auto-sync, which only starts on a
  `SupporterSubtitlesAutoSync` action Theater never sends.

The one visible change: external subtitle ids in `player.subtitles` are now
`<addon transportUrl>_<the addon's subtitle id>` instead of `..._<position>`.
Addons should give unique ids (the addon protocol says so); one that repeats
an id now yields two tracks with the same id. A subtitle choice remembered
under the old id format is not matched once and falls back to the default.
To go back to the conservative version: `node scripts/sync-core.mjs
--version 0.68.0` and steps 4-5 (the legacy engine has the empty-library bug
either way: no newer build without reference types exists).

## Two engines

**Why.** From 0.58.0 on, `stremio-core-web` is compiled with WebAssembly
reference types (`externref`), plus multi-value, bulk memory and non-trapping
float-to-int (its `target_features` custom section; 0.57.0 has only mutable
globals). Chromium ships reference types from 96
([webassembly.org/features](https://webassembly.org/features/)), so older TV
browsers — Hisense VIDAA U6 runs Chromium 88 — fail to compile the engine
(`CompileError: WebAssembly.instantiateStreaming(): invalid value type
'externref'`) and Theater shows "Something went wrong!" (issue #37,
reproduced on a real Chromium 88.0.4324 build). So the site ships both:

| | files | lock component |
|---|---|---|
| modern | `app/v5-worker.js` + `app/stremio_core_web_bg.wasm` | `core-web` |
| legacy | `app/core-legacy/v5-worker.js` + its wasm (the bundled worker fetches the wasm relative to its own URL) | `core-web-legacy` |

**Which one runs.** `patches/custom/core.chunk.js` decides when Theater asks
for the core worker:

1. `?core=legacy|modern|auto` in the page URL (one load; for testing);
2. else localStorage `vidaa_core_engine` = `legacy` | `modern` (persistent;
   for support — remove the key to go back to automatic);
3. else automatic: `WebAssembly.validate` on four tiny modules, one per
   feature the modern engine needs (`patches/custom/wasm-detect.js`). All
   valid → modern; otherwise, or if detection throws → legacy (it runs
   everywhere the modern one does).

A forced `legacy` on a profile a newer core already wrote is ignored (with the
reason recorded): 0.57.0 refuses to downgrade storage ("Downgrade storage
schema version from 31 to 22 is not allowed"). A TV that needs legacy never
ran a newer core, so automatic selection never hits this.

The choice, the reason and the detected features are in
`window.__VIDAA_CORE_ENGINE__`, the console (`[core] engine: ...`), and the
diagnostics **Debug Blob** / issue URL (`coreEngine`), so bug reports show it.

**Offline.** `sw.js` runs the same detector at install time and precaches
only that device's engine (a modern TV never downloads the legacy 5 MB wasm);
if detection is unsure it precaches both. Whatever engine the page loads is
also cached at runtime by the fetch handler, so a forced override works
offline after one online load.

**Guards.** `sync-core.mjs --legacy` refuses a version whose wasm needs a
feature Chromium 88 lacks (0.58.0+). `build.mjs` re-checks that, and fails if
the modern engine needs a feature beyond the legacy engine's that
`wasm-detect.js` does not test — add a test there before shipping such a
core (e.g. SIMD or exceptions in a future release). Both read the wasm with
`scripts/lib/wasm-features.mjs` (target_features + a structural externref
scan). The lock records each engine's `wasmFeatures` and `storageSchema`.

**Updating the legacy engine.** Only if Stremio ever publishes a newer build
without reference types: `node scripts/sync-core.mjs --version <x.y.z>
--legacy`, `node scripts/build.mjs --update-lock`, `node
scripts/probe-actions.mjs --core legacy`, `npx playwright test
tests/core-engines.spec.js`. Theater's action shapes are accepted by 0.57.0
exactly as by 0.69.2 (including `PullUserFromAPI` with `args: {}`), and
nothing Theater or the patches read is missing from its state.

**Real-browser check.** A Chromium 88 snapshot (Windows: chromium-browser-
snapshots `Win_x64/827102/chrome-win.zip`, the M88 branch point) runs under
Playwright: `node scripts/probe-actions.mjs --executable <path>/chrome.exe`
boots the app there, picks legacy automatically and runs every action shape.

**The rest of the page on old TVs.** The patch layer is ES5 and Theater runs
on Chromium 88, but the vendored WebTorrent 3.0.21 calls
`Uint8Array.prototype.toHex` / `toBase64`, `Uint8Array.fromHex` (Chrome
140+), `AbortSignal.timeout` (124+) and `crypto.randomUUID` (92+) without
fallbacks — on Chromium 88 every torrent failed with "r.toBase64 is not a
function". `patches/head/torrents/webtorrent-compat.js` defines exactly those
when missing (`window.__VIDAA_POLYFILLS__` lists what it installed;
`tests/webtorrent-compat.spec.js` compares them with the natives). After
bumping the vendored WebTorrent, grep the bundle for newer APIs and re-run the
Chromium 88 check: seed a file, read it back, and fetch its `streamURL`
through the service worker.

## Everyday maintenance

- **Add a patch:** create `patches/head/<area>/<name>.js` (kernel/ for shared
  toolbox modules, a domain folder for features) and add its
  `{{patches/head/...}}` line to `patches/index.template.html` — the template
  is the manifest and fixes the inline order (the build fails if a patch file
  exists that the template doesn't inline, or if a kernel/ patch would inline
  after a feature patch). Head-region scripts run before the app's deferred
  scripts, exactly like the old monolithic `index.html` did. Consume
  `window.__vidaaRuntime` (toast, logger, store, fetchTimeout, probeServer,
  onRegistryReady, serverConfigured, poll) instead of re-implementing those
  utilities — log via `var log = RT.logger('my-patch')` so every message
  carries the uniform `[vidaa:my-patch]` prefix, and register recurring timers
  through `RT.poll(fn, ms, { route, quiet })` so Quiet Player Mode can silence
  them (pass `quiet: false` only for safety- or playback-critical pollers).
- **Add a settings toggle:** register an item with
  `window.__registerVidaaSettingsItem({ id, type: 'toggle', label,
  description, lsKey, defaultValue, onToggle })` — that is the whole job.
  The settingsStore (kernel/settings-store.js) owns the registry, the settings
  UI (settings/settings-ui.js) renders the Vidaa TV section rows from it, and
  schema-derived resets (Safe Mode) pick up the `defaultValue` automatically.
  The settings.chunk.js edit is a thin seam that only delegates to
  `window.__vidaaSettingsRows(g, p)`; never hand-edit UI into the chunk JSON.
- **Add a diagnostics section:** register with
  `window.__vidaaRegisterDiagnostic({ id, label, render(bodyEl) })` — the
  unified panel (kernel/diagnostics-registry.js) renders it as a tab next to
  Device / Debug Blob / Playback / Stream Stats / Torrent. Legacy entry points
  (`__showVidaaDiagnostics`, `__showPlaybackDiagnostics`,
  `__showVidaaDiagnostic`, the Green→Red combo) all open the same panel.
- **Bind a remote key:** register with
  `window.__vidaaKeys.on(key, handler, opts)` — never add your own
  keydown listener. Keys are names from the dispatcher's map (red, green,
  yellow, blue, info, i, channelUp, channelDown, back, f, escape,
  bracketLeft, bracketRight, or '*'); opts: `route` ('player'/'nonplayer'),
  `when(e)` (live predicate), `shift`, `priority` (higher wins; reserved
  1000 modal-close, 900 F-suppress, 800 back-dismiss, 500 combos), and
  `suppress` (preventDefault + stopPropagation, consuming the press).
  `'green+red'` declares a sequence combo with `opts.window` ms.
- **Ship a version bump:** set `"siteVersion"` in `package.json` (drives the
  `?v=N` cache-bust, the on-screen badge, and the service-worker cache name).
  Run a build so the stamp lands everywhere.
- **Never edit `upstream/` by hand.** If a chunk truly needs a change, add an op
  to `patches/chunk-edits/<chunk>.json` (`find` must match exactly once) or a new
  patch script. `UPSTREAM.lock.json` hashes will tell on you anyway.

## Provenance

- **Theater chunks**: the UI is Stremio's official Hisense/VIDAA TV app,
  distributed compiled-only from Stremio's CDN
  (`https://wn7lso8ghdka.stremio.com/hisense/<version>/`; no open-source repo —
  Stremio/stremio-web is a different, mouse-first app, and the CDN keeps only
  the current version). Chain of custody, oldest to newest:
  1. [ananjaser1211/stremio-hisense-tvos](https://github.com/ananjaser1211/stremio-hisense-tvos)
     commit `eafda4a` ("Hisense WebOS 1.9.2 Dump", 2025-11-08) — a static dump
     of the CDN app (that repo's commits are CDN dumps; "WebOS" there is a
     misnomer, Hisense runs VIDAA). The CDN no longer serves 1.9.2, so this
     dump is the only surviving public copy.
  2. [NoobyGains/stremio-vidaa-tv](https://github.com/NoobyGains/stremio-vidaa-tv)
     v6 (commit `8775223`, 2026-03-29) forked the dump: kept every UI,
     translation and asset chunk byte-identical (blob-hash verified), edited
     `main.js`, `index.html`, `runtime.js`, `service.js`, `core.chunk.js`,
     `1477.chunk.js`, `search.chunk.js` and `video.chunk.js`, and grafted the
     stremio-core-web v5 engine (`v5-worker.js`, WASM, `sw.js`). Its README
     credited the dump repo, then dropped the credit 15 minutes later
     (`54dd1b4`).
  3. This repo inherited that v6 tree and restructured it into
     `upstream/theater-1.9.2/` (restructure commit `9e2ea4a`), restoring the
     modified chunks to pristine and expressing the VIDAA edits as data in
     `patches/chunk-edits/`.
  4. **2026-10-08 re-baseline to 1.10.0**: the v6 lineage had fork mods baked
     into six upstream files (main.js, runtime.js, search/service/video chunks
     and the dead `1477.chunk.js` — referenced by nothing, dropped). The
     re-baseline took the 1.10.0 build PRISTINE from the live CDN (files
     Last-Modified 2025-12-05), cross-checked every file byte-identical
     against the community dump commit `6b44b10` ("Re-sync Hisense WebOS
     1.10.0 app dump"), and moved every surviving fork mod into
     `patches/chunk-edits/` (main, search, service, video JSONs) so upstream/
     is now fully pristine. The `runtime.js` `?v=5` cache-bust was dropped
     (the service worker normalizes query strings). Translation wrappers were
     re-baselined the same day — module ids changed wholesale in 1.10.0 and
     sk-SK/tl-TM/ur-PK were added, so the 1.9.2-era wrappers would never have
     loaded — then values re-synced from stremio-translations master.
  There is still no sync procedure for the UI: when Stremio ships 1.10.1,
  adopting it is another manual re-baseline (download from the CDN while it
  is live, cross-check against a fresh dump in the community repo, re-anchor
  every `find` in `patches/chunk-edits/`, re-anchor the two module ids in
  `patches/custom/core.chunk.js` (blob-worker-loader and worker-factory —
  find them via `n.e(<coreChunkId>)` in the new main.js), re-baseline the
  translation wrappers, then run the full verify ladder).
- **Engine**: `@stremio/stremio-core-web` from npm; `sync-core.mjs` bundles the
  package's CommonJS worker into a self-contained classic worker with esbuild
  (both engines; the wasm is the package's, byte-for-byte).
- **Deployment**: on every push to `gh-pages`, GitHub Actions runs the test
  suite, builds `app/` and publishes it to GitHub Pages as an artifact (`app/`
  is never committed). Pull requests run the test suite only.

## Release channels (stable and beta)

Two sites are built from the same code:

| Channel | Repository | Address |
|---|---|---|
| stable | `NoobyGains/stremio-vidaa-tv` (branch `gh-pages`) | `noobygains.github.io/stremio-vidaa-tv/` |
| beta | `NoobyGains/stremio-vidaa-tv-beta` (branch `gh-pages`) | `noobygains.github.io/stremio-vidaa-tv-beta/` |

- The deploy workflow passes the repository variable `VIDAA_CHANNEL` to `scripts/build.mjs` (unset means `stable`; the beta repo sets `beta`). The build stamps it as `window.__BUILD_CHANNEL__` (shown in the Debug Blob) and into the service-worker cache names (`stremio-vidaa-v…` for stable, `stremio-vidaa-beta-v…` for beta). Both sites share one `github.io` origin and so one Cache Storage; the separate prefixes stop either site deleting the other's cache.
- A second build variable, `VIDAA_URL_SETTINGS` (`on` by default, `off` for a hardened self-hosted build), is stamped as `window.__BUILD_URL_SETTINGS__`. With `off` the patch layer ignores `?server=`, `?cfg=`, `?sysfont=` and `?nozoom=` (`RT.urlSettings()` in `kernel/runtime.js`). The two public sites leave it on: the installer and the settings-backup link depend on those parameters.
- **Send a change to beta:** `git push https://github.com/NoobyGains/stremio-vidaa-tv-beta.git <branch>:gh-pages` (add `--force` when the branch was rebuilt). The push deploys it.
- **Promote beta to stable:** open a pull request from the same branch into `gh-pages` of the main repo and merge it.
- **Shared saved data:** both sites also share localStorage on a TV, including the core's profile. If beta carries a core with a newer storage schema than stable, a TV that has opened beta cannot go back to stable until stable has that schema too (or its browser data is cleared). The README tells users to pick one channel per TV.
