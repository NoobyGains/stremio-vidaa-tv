<p align="center">
  <img src="docs/brand/hero.png" width="100%" alt="Stremio for Hisense and VIDAA TVs. 4K Dolby Vision. Open noobygains.github.io/stremio-vidaa-tv in the TV browser.">
</p>

<p align="center">
  <b>The full Stremio TV app for Hisense laser projectors and VIDAA smart TVs</b>, with 4K Dolby Vision and HDR.<br>
  Community build · no Developer Mode · no PC needed · ready in 30 seconds
</p>

<p align="center">
  <a href="https://noobygains.github.io/stremio-vidaa-tv/"><b>Open the app</b></a> ·
  <a href="#30-second-quick-start">Quick start</a> ·
  <a href="#release-channels">Stable and beta</a> ·
  <a href="#4-ways-to-install">Install</a> ·
  <a href="#what-this-build-solves">Features</a> ·
  <a href="#what-plays">What plays</a> ·
  <a href="#remote-control-cheatsheet">Remote keys</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

## 30-Second Quick Start

You don't need a PC, USB stick, or Developer Mode to start watching right now:

1. Open the **Internet Browser** on your Hisense Projector or VIDAA TV (*Home ▸ Apps ▸ Browser*).
2. Enter this URL and **Bookmark** it:
   ```text
   https://noobygains.github.io/stremio-vidaa-tv/
   ```
3. Sign in with your Stremio account via QR code. All your addons (**Torrentio**, **Real-Debrid**, Trakt, library) sync automatically, and the built-in Service Worker caches the entire app offline so it boots instantly next time.

> [!TIP]
> **Using a local Stremio Streaming Server?** Open `https://noobygains.github.io/stremio-vidaa-tv/?server=http://192.168.1.50:11470` (with your server's LAN IP) once — or use **Settings ▸ Server ▸ Edit URL ▸ Auto-Detect** to find it automatically on your Wi-Fi.


## What Is Live

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/status-dark.svg">
  <img src="docs/readme/status-light.svg" width="100%" alt="Live build: the latest core engine, a fallback core for older TVs, the VIDAA patch layer and Theater 1.10.0">
</picture>

One address serves every TV. Each TV checks what its browser can run when the app starts: current TVs get the latest Stremio core, and older ones (Chromium below 96, such as VIDAA U6) automatically get the newest core they can load. Details: [docs/SYNC.md](docs/SYNC.md#two-engines).

## Release Channels

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/channels-dark.svg">
  <img src="docs/readme/channels-light.svg" width="100%" alt="Release channels: stable at noobygains.github.io/stremio-vidaa-tv, beta at noobygains.github.io/stremio-vidaa-tv-beta">
</picture>

| Channel | Address | Who it is for |
| :--- | :--- | :--- |
| **Stable** | [`noobygains.github.io/stremio-vidaa-tv`](https://noobygains.github.io/stremio-vidaa-tv/) | Everyone. This is the one to bookmark. |
| **Beta** | [`noobygains.github.io/stremio-vidaa-tv-beta`](https://noobygains.github.io/stremio-vidaa-tv-beta/) | Testers. New core versions and fixes land here first ([beta repo](https://github.com/NoobyGains/stremio-vidaa-tv-beta)). |

> [!WARNING]
> **Use one channel per TV.** Both addresses share the same saved data on a TV. If beta moves to a newer core, it can upgrade that data to a format the stable build cannot read until stable catches up; clearing the app's data in the TV browser resets it. Found a problem on beta? [Open an issue](https://github.com/NoobyGains/stremio-vidaa-tv/issues/new) and say which channel you were on (the Debug Blob shows it).

## Official Store App vs. This Build

If you own a **Hisense Laser Projector** (`PX3-Pro`, `PX1-Pro`, `PX1HE`, `M2 Pro`, `Smart Mini C2`, `C2 Pro`, `C2 Ultra`) or **VIDAA Smart TV**, you already know the problem: the official *Stremio Lite* app in the VIDAA store is crippled, buffers after 30 seconds, and blocks community addons — while standard TV sideload guides silently fail on projector firmware.

This project takes Stremio's latest **Theater `1.10.0`** TV interface and **`@stremio/stremio-core-web@0.69.4`** Rust/WASM engine, and pairs them with a purpose-built **65-module VIDAA patch layer** engineered specifically for Hisense projectors and TVs. Older TVs whose browser cannot run that engine (Chromium below 96, e.g. VIDAA U6 on Chromium 88, [issue #37](https://github.com/NoobyGains/stremio-vidaa-tv/issues/37)) are detected automatically and get the newest engine they can run, **`0.57.0`** (see [docs/SYNC.md](docs/SYNC.md#two-engines)):

| Capability | Official VIDAA Store (*Stremio Lite*) | ✨ **Stremio for Projectors &amp; VIDAA (This Build)** |
| :--- | :---: | :--- |
| **Community Addons (Torrentio, Debrid, etc.)** | ❌ Stripped / Blocked | ✅ **100% Full Addon Sync** from your Stremio account |
| **TV Search &amp; URL Keyboard Input** | ❌ Broken on many VIDAA firmwares | ✅ **VIDAA OSK fix** (search &amp; server fields always respond; search waits until you pause or press OK/Done, and the field keeps focus while you type) |
| **Playback Stability (4K Remuxes)** | ❌ Stalls after 30–40s | ✅ **Stall Recovery Coordinator** + DNS/TLS preconnect + buffer tuning |
| **4K Dolby Vision + HDR10 + Atmos** | ⚠️ Crashes on wrong container | ✅ **Native 4K MKV decode** + **Yellow** button hardware player handoff |
| **Stream Compatibility Hints** | ❌ Generic *"Video not supported"* | ✅ **Exact codec diagnosis** + opt-in **Stream Compatibility Badges** |
| **Local Streaming Server &amp; Transcoding** | ❌ None | ✅ **1-Click LAN Auto-Detect**, HTTPS wildcard bridge &amp; **Blue** force-transcode |
| **Direct Live / HLS (`.m3u8`) Streams** | ❌ Fails without local server | ✅ **Plays direct `.m3u8` HLS streams natively** without a server |
| **Embedded Subtitle &amp; Audio Sync** | ❌ No embedded subtitle delay | ✅ **Live `[` / `]` embedded sub shift** &amp; **Shift+`[`/`]` audio delay** |
| **50 Interface Languages** | ❌ Stuck on English (`1.10.0` bug) | ✅ **All 50 languages switch live** + opt-in **System Font** spacing fix |
| **Projector Launcher Install (`PX3-Pro`, `C2`, `M2`)** | ❌ Silently drops `Hisense_installApp` | ✅ **Direct `websdk/Appinfo.json` registry installer** + **Sidee** + **PWA** |


## 4 Ways to Install

Choose the installation method that fits your setup — all four run the exact same app and patch layer:

| Method | Setup Time | Permanent Home Tile? | Requires PC? | Best For |
| :--- | :---: | :---: | :---: | :--- |
| **[1. TV Browser Bookmark](#method-1-tv-browser-bookmark-recommended-for-projectors)** | **30 sec** | Bookmark inside Browser | ❌ No | **Hisense Projectors (`PX3-Pro`, `C2`, `M2`)** &amp; zero-hassle setup |
| **[2. Sidee PIN Pairing](#method-2-sidee--permanent-launcher-tile-no-dns-change)** | **2 min** | ✅ Yes | ✅ Yes (once) | **Newer VIDAA firmware** where browser install APIs are restricted |
| **[3. One-Click Registry Installer](#method-3-one-click-dns--app-registry-installer)** | **3 min** | ✅ Yes | ✅ Yes (once) | **Direct `websdk/Appinfo.json` write** + baked server URL + verify check |
| **[4. Self-Hosted Docker](#method-4-self-hosted-docker)** | **2 min** | Bookmark / Tile | ✅ LAN Server | **Home lab / NAS users** who want 100% local LAN hosting |

### Method 1: TV Browser Bookmark (Recommended for Projectors)
> [!IMPORTANT]
> Most current Hisense projectors (`PX3-Pro`, `M2 Pro`, `C2`, `C2 Mini`) silently ignore third-party launcher tiles even when firmware APIs report success. Bookmarking in the built-in TV Browser works on **100% of models** with identical 4K DV/HDR playback and offline Service Worker caching.

1. Open the **Internet Browser** on your projector/TV (*Home ▸ Apps ▸ All Apps ▸ Browser*).
2. Go to `https://noobygains.github.io/stremio-vidaa-tv/` and press **Bookmark**.

### Method 2: Sidee — Permanent Launcher Tile (No DNS Change)
[Sidee](https://github.com/Empi9245/Sidee) registers web apps as permanent launcher tiles over the official Hisense control channel (SSDP discovery + 4-digit PIN pairing over MQTT/TLS). No Developer Mode or DNS changes needed.

1. Download [Sidee](https://github.com/Empi9245/Sidee/releases) on a PC on the same Wi-Fi and run it.
2. Click **Find TV**, then **Request code**, and enter the 4-digit PIN shown on your TV.
3. Select **Stremio** (or point `core/presets.py` to `https://noobygains.github.io/stremio-vidaa-tv/?install_source=sidee`), optionally paste your streaming server URL, and confirm.

### Method 3: One-Click DNS + App-Registry Installer
Our built-in Python installer ([`installer/server.py`](installer/server.py)) spoofs `vidaahub.com` (`+ *.vidaahub.com`) and writes Stremio directly into `websdk/Appinfo.json` via `HiUtils_createRequest` (falling back to `Hisense_installApp` when needed), with an on-disk **Verify Install** check:

```bash
git clone https://github.com/NoobyGains/stremio-vidaa-tv.git
cd stremio-vidaa-tv/installer
python server.py
```

1. On your TV, set **Settings ▸ Network ▸ DNS** to the local IP printed by `server.py`.
2. Open the TV Browser and go to `https://vidaahub.com`.
3. *(Optional)* Enter your **Streaming Server URL** (`http://192.168.1.50:11470`) to bake `&server=` directly into the launcher icon.
4. Click **Install Stremio**, then click **Verify Install** to confirm `websdk/Appinfo.json` persisted on disk.
5. Reset DNS to Automatic and **fully restart your TV** (unplug power for 10 seconds).

> [!TIP]
> **Quick-Launch Redirect (No DNS Change):** Run `python server.py --http-port 8080` and visit `http://<pc-ip>:8080/go` on the TV Browser to 302-redirect straight to `https://noobygains.github.io/stremio-vidaa-tv/?server=http://<pc-ip>:11470` without typing long URLs on the remote.

### Method 4: Self-Hosted Docker
```bash
git clone https://github.com/NoobyGains/stremio-vidaa-tv.git
cd stremio-vidaa-tv
docker build -t stremio-vidaa .
docker run -d -p 8000:8000 stremio-vidaa
```
Then open `http://<your-server-ip>:8000` on your TV.

> **Optional hardening for your own host:** add `--build-arg VIDAA_URL_SETTINGS=off` to `docker build` (or set that variable for `npm run build`). The app then ignores links that change settings through the URL (`?server=`, `?cfg=`, `?sysfont=`, `?nozoom=`); you set everything in *Settings* instead. A self-hosted copy also registers only its own host as the TV's trusted domain.


## What This Build Solves

Every customization lives in **Settings ▸ Vidaa TV** and can be toggled individually. Open a group to see what it does.

<details>
<summary><b>Playback, 4K recovery and stream intelligence</b></summary>

| Feature | How It Works |
| :--- | :--- |
| **Stall Recovery Coordinator** | Detects playback stalls, automatically micro-seeks to unstick the hardware buffer, and surfaces an honest action card (switch source, hand off to native player, or transcode) when a remux exceeds browser throughput. |
| **Native Player Handoff (`Yellow` key)** | Hands the active stream URL to the TV's native media player via `omi_platform.sendPlatformMessage`, verifies the browser actually backgrounded, and reports honestly if your firmware ignored the call. Includes opt-in **Auto Native Player for MKV**. |
| **Opt-In Stream Compatibility Badges** | Enable **Stream Compatibility Badges** in *Settings ▸ Vidaa TV* to tag stream cards with `⚠ MP4-DV (Prefer MKV)`, `⚠ AV1 (Needs Server)` / `✓ AV1 (Server Transcode)`, `✓ MKV HDR/DV`, and `⚠ Heavy Remux (>25GB)` before pressing play. |
| **Direct HLS (`.m3u8`) Bypass** | Bypasses Stremio Video's local streaming-server `canPlayStream` probe for direct `.m3u8` URLs so live TV and HTTP HLS addon streams play immediately without a streaming server. |
| **Auto-Play Best Stream** | Opt-in toggle that scores available streams by resolution, debrid cache status (`[RD+]`, `[AD+]`, `[PM+]`), codec, file size sweet-spot, and seed count, launching the winner automatically. |
| **Opt-In Stream Filter** | Three toggles in *Settings ▸ Vidaa TV* leave streams out of the list: **Hide AV1 Streams**, **Hide Dolby Vision MP4 Streams** and **Hide Cinema Recordings** (CAM / Telesync). Auto-Play skips them too. If a filter would hide every stream of a title, nothing is hidden. |
| **Playback Memory &amp; Next-Episode Prefetch** | Remembers your playback speed and volume across sessions (only from real user changes) and warms the server cache for the next episode while you watch. |
| **Track Memory Within a Series** | The audio or subtitle language you pick in the player (or subtitles off) is used for the next episodes of the same series, instead of falling back to the default languages. The subtitle menu lists your preferred language first. Toggle: **Remember Tracks Within a Series**. |
| **Smarter D-pad Navigation** | Fixes Theater's focus picking (wrong distances for up/down/left, far-but-aligned items winning over near ones, stale positions after a dialog opens), so buttons in dialogs and irregular layouts can be reached. |

</details>

<details>
<summary><b>Streaming server and networking</b></summary>

| Feature | How It Works |
| :--- | :--- |
| **Manual LAN Auto-Detect** | Inside *Settings ▸ Server ▸ Edit URL*, press **Auto-Detect** to sweep your local `/24` subnet for a running Stremio Server (`:11470`) with 32-way parallel probes. Strictly manual — never scans in the background. |
| **Automatic HTTPS Wildcard Bridge** | When an `https://` GitHub Pages session is blocked from probing an `http://` LAN server by browser Mixed Content rules, the app automatically computes Stremio Desktop's official `https://<ip>.519b6502d940.stremio.net:12470` TLS endpoint. |
| **False-"Offline" Self-Healing** | Stremio's core checks the server once on boot and sticks on *"Offline"* if it times out. Our health monitor probes `/settings` + `/heartbeat` and triggers a rate-limited `StreamingServer/Reload` as soon as the server responds. |
| **Force Transcode (`Blue` key)** | Re-loads the current stream through your configured Stremio Server as H.264 with a single button press. |

</details>

<details>
<summary><b>Subtitles, audio and display</b></summary>

| Feature | How It Works |
| :--- | :--- |
| **Embedded Subtitle Delay (`[` / `]`)** | Shifts subtitles muxed *inside* MKV/MP4 containers in ±25 ms steps — filling a gap the official app doesn't cover. |
| **Full Subtitle Filenames** | Intercepts addon subtitle responses so the picker displays full release/group filenames instead of truncated language labels. |
| **Subtitle Text Fixes** | External subtitle files in legacy encodings (Windows-1251 Cyrillic, Windows-1253 Greek, GBK Chinese and others) are decoded by the track's language instead of showing `�` characters; ASS tags such as `{\an8}` are no longer shown as text; subtitles no longer flicker on slow TVs; addon subtitles that only carry a URL and a language are listed. |
| **Audio Sync (`Shift+[` / `Shift+]`) &amp; Stereo Downmix** | Web Audio API `DelayNode` (0–500 ms) to fix soundbar lip-sync drift, plus an opt-in surround-to-stereo downmixer with dialogue boost. |
| **720p Viewport Zoom Correction** | Automatically corrects clipped 1080p UI layouts on VIDAA projectors/TVs that report a 720p WebView viewport (`Auto`, `UI Only`, `UI + Player`, `Off`). Other small viewports (seen on VIDAA U5) are scaled to fit as well. |
| **Video Fit (`Green` then `Blue`)** | Cycles **Fit / Crop to fill / Stretch** in the player to remove black bars on 21:9 films or 4:3 shows. Also in *Settings ▸ Vidaa TV ▸ Video Fit*; the choice is remembered. |
| **Colour Themes** | *Settings ▸ Vidaa TV ▸ Colour Theme* recolours the app: Stremio Purple (default), Ocean Blue, Forest Green, Crimson, Amber or Pure Black. This build's own palette switcher; it does not depend on a Stremio subscription. |
| **Home Spotlight** | Opt-in. When the home screen is left idle, the preview area steps through titles from the top catalog; `OK` opens the one on show, any other key returns to the focused item. |
| **App Lock** | *Settings ▸ Vidaa TV ▸ App Lock* sets a 4-digit PIN asked when the app starts and, optionally, after 15 minutes to 2 hours idle (never during playback). A deterrent kept on this TV, not account security; *Forgot* on the lock screen signs out and clears the app's data. |
| **Subtitle tap-to-sync (`Red` then `Blue`)** | For addon subtitles that run early or late: press when a line starts being spoken and the nearest line (within 10 s) moves to that moment. Sets the player's own subtitle delay, so the stepper can fine-tune it. |
| **Profiles** | *Settings ▸ Vidaa TV ▸ Profiles* opens a "Who's watching?" picker for the account's Stremio profiles (PIN profiles ask for the PIN); the account owner can add and remove profiles. Optionally shown at start. Uses Stremio's own profile service, so what an account may do is decided by Stremio. Needs the modern engine. |
| **Manage Addons** | The Addons screen gains *Manage addons* (also in *Settings ▸ Vidaa TV*): the installed addons with a Remove button each, and a field to install an addon from its manifest address. Changes sync to the account. |
| **50 Interface Languages + Opt-In System Font** | Fixes Theater `1.10.0`'s non-reactive `interfaceLanguage` getter so all 50 languages load immediately, and provides an opt-in **System Font (Fix Text Spacing)** toggle for firmware (`P0218`) with broken webfont kerning. |

</details>

<details>
<summary><b>TV hygiene, backup and diagnostics</b></summary>

| Feature | How It Works |
| :--- | :--- |
| **Settings Backup URL (`?cfg=`)** | **Copy Settings Backup URL** in *Settings ▸ Vidaa TV* exports all your `stremio_*` tweaks and server URL into a bookmarkable `?cfg=<base64>` link that auto-restores after a TV cache clear. |
| **Unified Diagnostics Panel (`Green` + `Red`)** | Multi-tab modal (Device, Playback, Debug Blob, Stream Stats, Torrents) with a **Copy GitHub Issue URL** button that generates a pre-filled bug report link. |
| **Real `Hisense_Exit` &amp; Crash Guards** | Wires Exit to `Hisense_Exit()` (upstream's `window.close()` is a no-op on VIDAA), suppresses the VIDAA `F`-key fullscreen crash, and runs a UI freeze watchdog + memory pressure monitor. |

</details>


## What Plays

Measured by live hardware scanning and real 4K playback on a Hisense laser projector (`PX1HE` / `100L5H`, MediaTek `MT9900`, VIDAA `U06.29`).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/formats-dark.svg">
  <img src="docs/readme/formats-light.svg" width="100%" alt="Formats: H.264, HEVC, Dolby Vision and Atmos in MKV, VP9 and common audio play natively; AV1 needs a streaming server; Dolby Vision in MP4 and 8K do not play">
</picture>

<details>
<summary><b>The same list as a table, with notes</b></summary>

| Format / Container | Direct Browser Playback | Notes &amp; Recommendations |
| :--- | :---: | :--- |
| **H.264 / AVC (up to 4K)** | ✅ **Plays Natively** | Hardware accelerated across all profiles |
| **HEVC / H.265 (Main, Main10, 4K 10-bit)** | ✅ **Plays Natively** | Smooth direct playback via Real-Debrid |
| **4K Dolby Vision + HDR10 (MKV container)** | ✅ **Plays Natively** | Full hardware DV/HDR decode in the browser — no transcoding required |
| **4K Dolby Vision + HDR + Dolby Atmos (MKV)** | ✅ **Plays Natively** | Full Dolby Vision + eARC Atmos passthrough works out of the box |
| **Dolby Vision (MP4 container)** | ❌ **Avoid (Use MKV)** | VIDAA browser hangs or shows black screen on MP4-DV; pick an **MKV** stream |
| **VP8 / VP9** | ✅ **Plays Natively** | Hardware decode supported |
| **AV1** | ⚠️ **Needs Server** | Not decoded in hardware on most VIDAA chips; use a Streaming Server to transcode |
| **Above 4K (`4320p` / `8K`)** | ❌ **Exceeds Hardware** | Exceeds hardware decoder ceiling |
| **AAC, AC-3, E-AC-3 (Atmos), Opus, FLAC** | ✅ **Plays Natively** | All standard cinema audio codecs supported |

</details>

## Remote Control Cheatsheet

| Remote Button | Action |
| :--- | :--- |
| 🔴 **Red** | Toggle verified **Stream Stats Overlay** in player (source, hash, resolution, bitrate, buffer, dropped frames, audio tracks) |
| 🟢 **Green** | Toggle **Streaming Server Health Overlay** (online status, latency, version) |
| 🟢 **Green** then 🔴 **Red** *(within 1.5s)* | Open the **Unified Diagnostics Panel** (Device, Playback, Debug Blob, Issue Link) |
| 🟡 **Yellow** | **Hand off stream to Native VIDAA Player** (with backgrounding verification) |
| 🔵 **Blue** | **Force Transcode** current stream to H.264 via your Streaming Server |
| 🟢 **Green** then 🔵 **Blue** *(within 1.5s)* | Cycle **Video Fit**: Fit / Crop to fill / Stretch |
| 🔴 **Red** then 🔵 **Blue** *(within 1.5s)* | **Sync subtitles** to the line being spoken |
| **Info / Display** | Toggle Stream Stats / Stream Info |
| **`[`** / **`]`** | Shift **Embedded Subtitles** earlier / later (±25 ms steps) |
| **`Shift + [`** / **`Shift + ]`** | Adjust **Audio Delay** − / + (±25 ms steps, 0–500 ms) |
| **Ch+ / Ch−** | Skip forward / backward **60 seconds** |


## For Developers

Upstream Stremio files, the ES5 patch layer, the readable `src/` tree and the built `app/` are kept apart. How to update the core or Theater: [docs/SYNC.md](docs/SYNC.md).

<details>
<summary><b>Source tree</b></summary>

```text
stremio-vidaa-tv/
├── app/                     # Build output (not committed; `npm run build` creates it, Actions deploys it)
├── src/                     # Deconstructed, human-readable multi-line source tree:
│   ├── theater/             #   • Theater 1.10.0 (307 main.js modules + route chunks)
│   ├── video/               #   • Stremio Video (72 modules: VidaaVideo, HTMLVideo, HLS, etc.)
│   └── core/                #   • @stremio/stremio-core-web 0.69.4 worker & WASM bridge (modern engine)
├── patches/                 # VIDAA patch layer (our source of truth):
│   ├── head/kernel/         #   • 13 shared kernel modules (runtime, core seam, keys, DOM, UI, etc.)
│   ├── head/<domain>/       #   • 42 feature patches (player, audio, subtitles, settings, etc.)
│   ├── chunk-edits/         #   • Surgical JSON find/replace edits applied at build time
│   ├── index.template.html  #   • Explicit patch execution manifest
│   └── sw.template.js       #   • Offline Service Worker + WebTorrent streaming server template
├── upstream/                # Pristine, SHA-256 hash-locked upstream Stremio artifacts (UPSTREAM.lock.json)
├── installer/               # Zero-dependency Python DNS + HTTPS + Appinfo.json registry installer
├── scripts/                 # Build (build.mjs), deconstruct (deconstruct-theater.mjs), and sync scripts
├── tests/                   # Playwright end-to-end and unit test suite
└── docs/                    # Deep-dive UPSTREAM_ANALYSIS.md and SYNC.md runbooks
```

</details>

### Build and development commands
```bash
npm ci                         # Install build & test dependencies (esbuild + Playwright)
npm run build                  # Assemble app/ from upstream/ + patches/ (verifies SHA-256 locks)
npm run deconstruct            # Format built Theater/Video bundles into readable multi-line src/ modules
npm run build:src              # Compile directly from edited src/ modules into app/
npx playwright test --workers=2   # Run the full automated Playwright test suite
node scripts/brand/make_readme_cards.mjs   # Regenerate the README cards after a version change
```


## Honest Hardware Limitations

We never ship placebo toggles or unverified claims:
- **Server-side audio track selection doesn't exist in Stremio's server API:** Verified against upstream `withStreamingServer.js` — when transcoding, the server does not accept an audio-track parameter. To switch audio tracks on incompatible containers, press **Yellow** to hand off to the native player.
- **Native handoff depends on firmware:** Some VIDAA firmware revisions ignore `omi_platform.sendPlatformMessage` play requests. Our handoff verifies whether the browser actually backgrounded within 2.5 seconds and tells you honestly if the TV ignored it.
- **Browser WebTorrent (`Settings ▸ Torrent Streaming`, off by default) only reaches WebRTC peers:** Because browsers cannot speak UDP/TCP BitTorrent, direct torrent streaming without Real-Debrid or a local Stremio Server only works on web-seeded torrents. Use **Real-Debrid** or a **Stremio Server** for normal torrents.


## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| **No launcher icon appears after running the installer** | Most Hisense projectors (`PX3-Pro`, `C2`, `M2 Pro`) block third-party launcher tiles in firmware even after `websdk/Appinfo.json` or `Hisense_installApp` succeeds. Use **[Method 1 (Browser Bookmark)](#30-second-quick-start)** or **[Method 2 (Sidee)](#method-2-sidee--permanent-launcher-tile-no-dns-change)**. |
| **Projector remote has no number keys for `1234` Developer Mode** | You **do not need Developer Mode** for Method 1 (Bookmark) or Method 2 (Sidee). If you still want it: use the **RemoteNow** phone app's virtual numpad on *Settings ▸ System ▸ About*, or plug in a USB keyboard and type `1234`. |
| **Black screen with audio on a 4K Dolby Vision stream** | You selected an **MP4** Dolby Vision stream. Back out and pick an **MKV** stream (or turn on **Stream Compatibility Badges** in *Settings ▸ Vidaa TV* to flag `MP4-DV` streams automatically). |
| **"Server Offline" shown in Settings even though server is running** | On `https://noobygains.github.io`, some TV browsers block plain `http://192.168.x.y:11470` checks (Mixed Content) even while video playback works. Press **Green** to check live health, or use the `https://<ip>.519b6502d940.stremio.net:12470` HTTPS endpoint shown in the toast. |
| **Words run together / missing spaces between words** | Certain VIDAA firmware revisions (`P0218`) misrender the custom `PlusJakartaSans` webfont metrics. Enable **Settings ▸ Vidaa TV ▸ System Font (Fix Text Spacing)** (or open `?sysfont=1`). |
| **TV Browser shows a mouse pointer instead of D-pad focus** | The VIDAA Internet Browser app uses cursor navigation by default; install as a launcher tile via **Sidee (Method 2)** or **One-Click Installer (Method 3)** to run inside VIDAA's native App WebView with pure D-pad navigation. |


## Credits and License

- **[Stremio](https://github.com/Stremio)** — Official Stremio Theater UI &amp; `stremio-core-web` engine
- **[weinzii/vidaa-edge](https://github.com/weinzii/vidaa-edge)** — VIDAA OS API reverse-engineering &amp; `websdk/Appinfo.json` registry technique
- **[Empi9245/Sidee](https://github.com/Empi9245/Sidee)** — PIN-paired VIDAA launcher installer
- **Fork authors** whose fixes were taken back into this build: [Jhinnz4](https://github.com/Jhinnz4) (D-pad navigation), [nova1O1](https://github.com/nova1O1) (video fit), [k3kosz](https://github.com/k3kosz) (VIDAA U5 viewport), [caladodani](https://github.com/caladodani) (self-hosting hardening), [yashiels](https://github.com/yashiels) and [strike-zero](https://github.com/strike-zero) (core 0.57.0 for Chromium 88)
- Licensed under [GPLv2](LICENSE). Unofficial community-maintained project; not affiliated with Smart Code OOD / Stremio.
