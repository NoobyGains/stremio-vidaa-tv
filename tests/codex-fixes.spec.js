// Regression tests for the confirmed findings of the read-only Codex review
// (briefs/CODEX-REVIEW.md). Each test drives the exact trigger the finding
// describes and failed on the code before its fix. Network-free: torrents
// use a capture-only fake WebTorrent client, the streaming server is a
// local stub, and core state is the mock core in the RAW stremio-core-web
// shape (serialize_player / serialize_meta_details, 0.57.0 - 0.69.1).
const { test, expect } = require('@playwright/test');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { bootApp, installFakeVidaa } = require('./helpers');

const REPO_ROOT = path.join(__dirname, '..');
const HASH = '0123456789abcdef0123456789abcdef01234567';
const MAGNET = 'magnet:?xt=urn:btih:' + HASH + '&dn=codex';
const PLAYER_HASH = '#/player/x/st/mt/movie/tt1/tt1';
const PLAYER_URL = '/' + PLAYER_HASH;

// ── in-page helpers ─────────────────────────────────────────────────────

// Capture-only WebTorrent stand-in (installed before page scripts). `get`
// mirrors the vendored 3.0.21 (`async get()` → Promise) when asyncGet, or
// the pre-3.x synchronous lookup otherwise — the latter isolates findings
// that are not about get().
function fakeWebTorrent(cfg) {
  window.__wtLog = [];
  function FakeWT() {
    this.destroyed = false;
    this.torrents = [];
    this._server = null;
    window.__wtLog.push('new');
  }
  FakeWT.prototype.on = function () {};
  FakeWT.prototype.createServer = function () {
    this._server = { close: function () {} };
    window.__wtLog.push('createServer');
  };
  FakeWT.prototype.get = function () {
    window.__wtLog.push('get');
    return cfg.asyncGet ? Promise.resolve(null) : null;
  };
  FakeWT.prototype.add = function (id) {
    window.__wtLog.push('add ' + id);
    return {
      destroyed: false, ready: false, files: [], numPeers: 0,
      on: function () {}, once: function () {},
      destroy: function () { this.destroyed = true; },
    };
  };
  FakeWT.prototype.destroy = function () {
    this.destroyed = true;
    window.__wtLog.push('destroy');
  };
  // The patch only loads the vendored library when window.WebTorrent is
  // missing; pin the fake so nothing can swap it out.
  Object.defineProperty(window, 'WebTorrent', {
    configurable: true,
    get: function () { return FakeWT; },
    set: function () {},
  });
}

const addCalls = (page) =>
  page.evaluate(() => (window.__wtLog || []).filter((l) => l.indexOf('add ') === 0));

// A <video> ahead of anything the app renders, so querySelector('video')
// (what the patch reads) finds this one.
function insertVideo(src) {
  var v = document.getElementById('codex-video');
  if (!v) {
    v = document.createElement('video');
    v.id = 'codex-video';
    document.body.insertBefore(v, document.body.firstChild);
  }
  if (src) v.src = src;
}

// Records keydowns that reach document's bubble phase — where Theater's
// spatial-navigation listener lives.
function recordDocumentKeys() {
  window.__docKeys = [];
  document.addEventListener('keydown', function (e) { window.__docKeys.push(e.keyCode); }, false);
}

function key(target, keyCode) {
  var e = new KeyboardEvent('keydown', { keyCode: keyCode, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

// ── codex-1 · client.get() is async in WebTorrent 3.0.21 ─────────────────
test.describe('codex-1 · WebTorrent async get()', () => {
  test('a fresh magnet reaches client.add() when client.get() returns a Promise', async ({ page }) => {
    await bootApp(page, {
      core: 'mock',
      url: PLAYER_URL,
      localStorage: { stremio_webtorrent_enabled: 'true' },
      init: [[fakeWebTorrent, { asyncGet: true }]],
    });
    await page.evaluate(insertVideo, MAGNET);
    await expect.poll(() => addCalls(page), { timeout: 15000 }).toEqual(['add ' + MAGNET]);
    // No honest-failure card: the old code threw on the Promise and fell
    // into "Torrent streaming is not available".
    const card = await page.evaluate(() => (document.body.innerText || '').indexOf('Torrent streaming is not available') !== -1);
    expect(card).toBe(false);
  });
});

// ── codex-6 · core-state fallback reads selected.stream ──────────────────
test.describe('codex-6 · info-hash fallback', () => {
  test('an info-hash-only selection starts WebTorrent through the core-state fallback', async ({ page }) => {
    await page.route((u) => u.port === '11470', (route) => route.abort()); // no local streaming server
    await bootApp(page, {
      core: 'mock',
      url: PLAYER_URL,
      localStorage: { stremio_webtorrent_enabled: 'true' },
      init: [[fakeWebTorrent, { asyncGet: false }]],
      mockCore: {
        player: { selected: { stream: { infoHash: HASH, fileIdx: 0 } } },
        streaming_server: { baseUrl: null, settings: { type: 'Err', content: 'offline' } },
      },
    });
    await page.evaluate(insertVideo, null);
    await expect.poll(() => addCalls(page), { timeout: 15000 })
      .toEqual(['add magnet:?xt=urn:btih:' + HASH + '&so=0']);
  });

  test('server-backed playback is left alone (no WebTorrent, no fullscreen overlay)', async ({ page }) => {
    await bootApp(page, {
      core: 'mock',
      url: PLAYER_URL,
      init: [[fakeWebTorrent, { asyncGet: false }]],
      mockCore: {
        player: { selected: { stream: { infoHash: HASH, fileIdx: 0 } } },
        streaming_server: { baseUrl: 'http://127.0.0.1:11470/', settings: { type: 'Ready', content: {} } },
      },
    });
    await page.evaluate(insertVideo, null);
    await page.waitForTimeout(3500); // > 3 ticks of the 1 s fallback poll
    expect(await addCalls(page)).toEqual([]);
    expect(await page.locator('#webtorrent-disabled-msg').count()).toBe(0);
  });
});

// ── codex-17 · cleanup runs under Quiet Player Mode ──────────────────────
test.describe('codex-17 · torrent cleanup in Quiet Mode', () => {
  test('leaving the player destroys the client and the same magnet can play again', async ({ page }) => {
    await bootApp(page, {
      core: 'mock',
      url: PLAYER_URL,
      localStorage: { stremio_webtorrent_enabled: 'true', stremio_quiet_player: 'true' },
      init: [[fakeWebTorrent, { asyncGet: false }]],
    });
    expect(await page.evaluate(() => window.__QUIET_PLAYER_ACTIVE__)).toBe(true);
    await page.evaluate(insertVideo, MAGNET);
    await expect.poll(async () => (await addCalls(page)).length, { timeout: 15000 }).toBe(1);
    // The cleanup poll samples the route once a second; stay on the player
    // for a full tick (a real playback visit is far longer). Before the fix
    // Quiet Mode skipped EVERY player-route tick, however long the visit.
    await page.waitForTimeout(1200);

    await page.evaluate(() => { window.location.hash = '#/'; });
    await expect.poll(() => page.evaluate(() => window.location.hash + ' client=' + window.__webtorrentClient), { timeout: 5000 })
      .toBe('#/ client=null');

    await page.evaluate((h) => { window.location.hash = h; }, PLAYER_HASH);
    await page.evaluate(insertVideo, MAGNET);
    await expect.poll(async () => (await addCalls(page)).length, { timeout: 10000 }).toBe(2);
  });
});

// ── codex-2 · installer status is text, never HTML ───────────────────────
test.describe('codex-2 · installer status sink', () => {
  test('Verify shows the registry URL as text and runs no markup', async ({ page }) => {
    await page.route(/\/installer\/(index\.html)?$/, (route) =>
      route.fulfill({ path: 'installer/index.html', contentType: 'text/html' }));
    const payload = 'https://x.example/?a=<img src=x onerror="window.__pwned=1">';
    await installFakeVidaa(page, {
      registry: { AppInfo: [{ Id: 'stremio-vidaa', AppName: 'Stremio', URL: payload }] },
    });
    await page.goto('/installer/');
    const r = await page.evaluate(async () => {
      window.__verifyRegistryEntry();
      await new Promise((res) => setTimeout(res, 300)); // let a broken <img> fire onerror
      const el = document.getElementById('statusMsg');
      return { imgs: el.querySelectorAll('img').length, text: el.textContent, pwned: window.__pwned === 1 };
    });
    expect(r.imgs).toBe(0);
    expect(r.pwned).toBe(false);
    expect(r.text).toContain('<img src=x onerror="window.__pwned=1">');

    // The "working" spinner is still rendered (as an element).
    const spinner = await page.evaluate(async () => {
      let seen = false;
      const mo = new MutationObserver((ms) => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (n.nodeType === 1 && n.classList.contains('spinner')) seen = true;
        }
      });
      mo.observe(document.getElementById('statusMsg'), { childList: true, subtree: true });
      document.getElementById('btnInstall').click();
      await new Promise((res) => setTimeout(res, 100));
      mo.disconnect();
      return seen;
    });
    expect(spinner).toBe(true);
  });
});

// ── codex-4 · the log session never rides in a backup link ───────────────
test.describe('codex-4 · config backup URL', () => {
  test('a persisted failed-resource URL is not exported, and a ?cfg= link cannot plant one', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    await page.evaluate(() =>
      console.warn('Failed to load <video> https://x.download.real-debrid.com/d/SECRETTOKEN123/m.mkv'));
    // Precondition: the log buffer persisted the warning (1 s debounce).
    await expect.poll(() => page.evaluate(() => localStorage.getItem('stremio_log_session') || ''), { timeout: 5000 })
      .toContain('SECRETTOKEN123');

    const cfg = await page.evaluate(() => {
      const b64 = new URL(window.__exportVidaaConfigUrl()).searchParams.get('cfg');
      return b64 ? decodeURIComponent(escape(atob(b64))) : '{}';
    });
    expect(cfg).not.toContain('SECRETTOKEN123');
    expect(JSON.parse(cfg)).not.toHaveProperty('stremio_log_session');

    const planted = await page.evaluate(() => {
      const b64 = btoa(JSON.stringify({ stremio_log_session: 'PLANTED', stremio_quiet_player: 'true' }));
      const n = window.__importVidaaConfig(b64);
      return { n, v: localStorage.getItem('stremio_log_session'), quiet: localStorage.getItem('stremio_quiet_player') };
    });
    expect(planted.v).not.toBe('PLANTED');
    expect(planted.n).toBe(1);          // ordinary settings still import
    expect(planted.quiet).toBe('true');
  });
});

// ── codex-7 · stream lists come from the raw streams[] Loadables ─────────
test.describe('codex-7 · shared meta_details stream reader', () => {
  test('Auto-Play picks the best stream from raw streams[].content and opens its deepLink', async ({ page }) => {
    const streams = [
      { name: 'Addon', title: 'Movie 720p x264', url: 'http://x/720.mp4', deepLinks: { player: '#/player/codex7-720' } },
      { name: 'Addon', title: 'Movie 1080p x264 [RD+]', url: 'http://x/1080.mp4', deepLinks: { player: '#/player/codex7-best' } },
    ];
    await bootApp(page, {
      core: 'mock',
      url: '/#/',
      localStorage: { stremio_autoplay_best: 'true' },
      mockCore: {
        meta_details: {
          streams: [
            { addon: { manifest: { id: 'slow' } }, content: { type: 'Loading' } },
            { addon: { manifest: { id: 'fast' } }, content: { type: 'Ready', content: streams } },
          ],
        },
      },
    });
    await page.evaluate(() => { window.location.hash = '#/detail/movie/tt1/tt1'; });
    await page.waitForFunction(() => window.location.hash === '#/player/codex7-best', null, { timeout: 12000 });
  });

  test('the reader flattens ready raw lists, skips Loading/Err, and still accepts the derived shape', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    const r = await page.evaluate(() => {
      const S = window.__vidaaStreams;
      const raw = S.fromMetaDetails({
        streams: [
          { addon: {}, content: { type: 'Ready', content: [{ url: 'a' }, { url: 'b' }] } },
          { addon: {}, content: { type: 'Loading' } },
          { addon: {}, content: { type: 'Err', content: { type: 'Other' } } },
          { addon: {}, content: { type: 'Ready', content: [{ url: 'c' }] } },
        ],
      });
      const derived = S.fromMetaDetails({ addonStreams: [{ addon: {}, content: { ready: [{ url: 'd' }] } }] });
      return { raw: raw.map((s) => s.url), derived: derived.map((s) => s.url), empty: S.fromMetaDetails(null).length };
    });
    expect(r).toEqual({ raw: ['a', 'b', 'c'], derived: ['d'], empty: 0 });
  });
});

// ── codex-8 · Mark Season reads the raw metaItem and sends the tuple ─────
test.describe('codex-8 · Mark Season Watched', () => {
  test('dispatches MarkVideoAsWatched([{id, released}, true]) for each episode of the season', async ({ page }) => {
    await bootApp(page, {
      core: 'mock',
      url: '/#/detail/series/tt999?season=2',
      mockCore: {
        meta_details: {
          metaItem: {
            addon: { manifest: { id: 'com.linvo.cinemeta' } },
            content: {
              type: 'Ready',
              content: {
                id: 'tt999',
                type: 'series',
                videos: [
                  { id: 'tt999:1:1', season: 1, episode: 1, released: '2020-01-01T00:00:00.000Z' },
                  { id: 'tt999:2:1', season: 2, episode: 1, released: '2021-01-01T00:00:00.000Z', title: 'E1' },
                  { id: 'tt999:2:2', season: 2, episode: 2, released: '2021-01-08T00:00:00.000Z', title: 'E2' },
                ],
              },
            },
          },
        },
      },
    });
    const res = await page.evaluate(() => window.__markSeasonWatched());
    expect(res).toEqual({ total: 2, ok: 2, fail: 0 });
    const args = await page.evaluate(() => window.__mockDispatchLog
      .map((s) => JSON.parse(s))
      .filter((d) => d.action === 'MetaDetails' && d.args && d.args.action === 'MarkVideoAsWatched')
      .map((d) => d.args.args));
    expect(args).toEqual([
      [{ id: 'tt999:2:1', released: '2021-01-01T00:00:00.000Z' }, true],
      [{ id: 'tt999:2:2', released: '2021-01-08T00:00:00.000Z' }, true],
    ]);
  });
});

// ── codex-9 · the boot push survives a slow core ─────────────────────────
function delayedCore() {
  window.__mockDispatchLog = [];
  var mock = {
    getState: function (m) {
      return Promise.resolve(m === 'ctx'
        ? { profile: { settings: { streamingServerUrl: 'http://127.0.0.1:11470/' } } }
        : null);
    },
    dispatch: function (a) { window.__mockDispatchLog.push(JSON.stringify(a)); return Promise.resolve(); },
  };
  // Truthy but unusable until __coreUp: the app does not start its own WASM
  // core, and RT.coreUsable() (getState present) stays false.
  var booting = {};
  Object.defineProperty(window, 'core', {
    configurable: true,
    get: function () { return window.__coreUp ? mock : booting; },
    set: function () {},
  });
}

test.describe('codex-9 · configured server URL reaches a slow core', () => {
  test('a core that becomes usable after the 10 s mirror fallback still gets the LAN URL', async ({ page }) => {
    test.setTimeout(60000);
    await page.route((u) => u.hostname === '192.168.1.50', (route) => route.abort()); // not the page URL's ?server=
    await bootApp(page, {
      core: 'none',
      url: '/?server=http://192.168.1.50:11470#/',
      init: [delayedCore],
    });
    await page.waitForTimeout(11000); // past the 10 s fallback
    await page.evaluate(() => { window.__coreUp = true; });
    await expect.poll(() => page.evaluate(() => window.__mockDispatchLog
      .map((s) => JSON.parse(s))
      .filter((d) => d.action === 'Ctx' && d.args && d.args.action === 'UpdateSettings')
      .map((d) => d.args.args.streamingServerUrl)), { timeout: 5000 })
      .toEqual(['http://192.168.1.50:11470']);
  });
});

// ── codex-10 · Blue's force-transcode request survives its own detour ────
test.describe('codex-10 · force transcode across the Home detour', () => {
  test('an off-player poll tick inside the detour does not drop the request', async ({ page }) => {
    await page.route((u) => u.hostname === '10.0.0.5', (route) => route.abort()); // not the page URL's ?server=
    await bootApp(page, { core: 'mock', url: '/?server=http://10.0.0.5:11470#/player/test' });
    await page.evaluate(() => {
      window.__ftAtReturn = 'never';
      window.addEventListener('hashchange', function () {
        if (window.location.hash === '#/player/test') window.__ftAtReturn = window.__FORCE_TRANSCODE__;
      });
      // Widen Blue's 200 ms detour to 1.6 s so the 1 s off-player poll
      // DETERMINISTICALLY ticks inside it (the race the finding describes).
      var orig = window.setTimeout;
      window.setTimeout = function (fn, ms) { return orig.call(window, fn, ms === 200 ? 1600 : ms); };
      try { document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 406, bubbles: true })); }
      finally { window.setTimeout = orig; }
    });
    expect(await page.evaluate(() => window.location.hash)).toBe('#/home');
    await page.waitForFunction(() => window.location.hash === '#/player/test', null, { timeout: 5000 });
    expect(await page.evaluate(() => window.__ftAtReturn)).toBe(true);
  });

  test('the request is dropped for a different stream and expires off the player', async ({ page }) => {
    await page.route((u) => u.hostname === '10.0.0.5', (route) => route.abort()); // not the page URL's ?server=
    await bootApp(page, { core: 'mock', url: '/?server=http://10.0.0.5:11470#/player/test' });
    const other = await page.evaluate(() => {
      window.__requestForceTranscode('#/player/test');
      window.location.hash = '#/player/other';
      return new Promise((res) => setTimeout(() => res(window.__FORCE_TRANSCODE__), 50));
    });
    expect(other).toBe(false);

    await page.evaluate(() => {
      window.__requestForceTranscode('#/player/other');
      window.location.hash = '#/';
    });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => window.__FORCE_TRANSCODE__)).toBe(true); // inside the grace window
    await expect.poll(() => page.evaluate(() => window.__FORCE_TRANSCODE__), { timeout: 5000 }).toBe(false);
  });
});

// ── codex-11 · Theater's alias key codes steer our modals ────────────────
test.describe('codex-11 · modal key aliases', () => {
  test('OK reported as 65376 activates the modal button; 29461 moves focus down; neither reaches the app', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    const r = await page.evaluate(({ k, rec }) => {
      eval('window.__key = ' + k);
      eval('(' + rec + ')()');
      const m = window.__createVidaaModal({ id: 'codex11', title: 'Codex 11' });
      const a = document.createElement('button');
      a.textContent = 'A';
      a.style.display = 'block';
      let clicks = 0;
      a.onclick = function () { clicks++; };
      const b = document.createElement('button');
      b.textContent = 'B';
      b.style.display = 'block';
      m.body.appendChild(a);
      m.body.appendChild(b);
      a.focus();
      window.__key(a, 65376);                       // Theater's alternate OK
      const clicked = clicks;
      window.__key(a, 29461);                       // Theater's alternate Down
      return { clicked, focused: document.activeElement && document.activeElement.textContent, doc: window.__docKeys };
    }, { k: key.toString(), rec: recordDocumentKeys.toString() });
    expect(r.clicked).toBe(1);
    expect(r.focused).toBe('B');
    expect(r.doc).toEqual([]);
  });
});

// ── codex-12 · read-only vs editable fields in a modal ───────────────────
test.describe('codex-12 · modal text fields', () => {
  test('OK/Left on the read-only Debug Blob textarea never reach the app', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    const r = await page.evaluate(({ k, rec }) => {
      eval('window.__key = ' + k);
      eval('(' + rec + ')()');
      window.__showVidaaDiagnostics();
      const ta = document.querySelector('[data-vidaa-modal] textarea');
      ta.focus();
      window.__key(ta, 13);
      window.__key(ta, 37);
      return { readOnly: ta.readOnly, doc: window.__docKeys, open: !!document.querySelector('[data-vidaa-modal]') };
    }, { k: key.toString(), rec: recordDocumentKeys.toString() });
    expect(r.readOnly).toBe(true);
    expect(r.doc).toEqual([]);
    expect(r.open).toBe(true);
  });

  test('an editable input keeps OK/Left natively (its own listeners run) while the app never sees them', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    const r = await page.evaluate(({ k, rec }) => {
      eval('window.__key = ' + k);
      eval('(' + rec + ')()');
      const m = window.__createVidaaModal({ id: 'codex12', title: 'Codex 12' });
      const input = document.createElement('input');
      input.type = 'text';
      input.value = 'abc';
      const own = [];
      input.addEventListener('keydown', function (e) { own.push(e.keyCode); });
      m.body.appendChild(input);
      input.focus();
      const prevented = [window.__key(input, 37), window.__key(input, 13)];
      return { own, prevented, doc: window.__docKeys, stillFocused: document.activeElement === input };
    }, { k: key.toString(), rec: recordDocumentKeys.toString() });
    expect(r.own).toEqual([37, 13]);
    expect(r.prevented).toEqual([false, false]); // native caret / submit untouched
    expect(r.doc).toEqual([]);
    expect(r.stillFocused).toBe(true);
  });
});

// ── codex-13 · a stalled stats body cannot pile up requests ──────────────
test.describe('codex-13 · torrent stats fetch deadline', () => {
  test('headers-then-stall: one request in flight, aborted at the deadline, status says timed out', async ({ page }) => {
    test.setTimeout(60000);
    let open = 0;
    let maxOpen = 0;
    let total = 0;
    const server = http.createServer((req, res) => {
      if (!/stats\.json/.test(req.url)) {
        res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
        res.end();
        return;
      }
      total++;
      open++;
      maxOpen = Math.max(maxOpen, open);
      res.on('close', () => { open--; }); // fires only when the client drops it
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.write('{"downloadSpeed":'); // headers + a partial body, then nothing
    });
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const port = server.address().port;
    try {
      await bootApp(page, {
        core: 'mock',
        url: PLAYER_URL,
        localStorage: { stremio_server_url: 'http://127.0.0.1:' + port },
        mockCore: {
          player: { selected: { stream: { infoHash: HASH, fileIdx: 0 } } },
          streaming_server: { baseUrl: 'http://127.0.0.1:' + port + '/' },
        },
      });
      await page.evaluate(() => window.__showVidaaLogs());
      const modalText = () => page.evaluate(() => {
        const m = document.querySelector('[data-vidaa-modal]');
        return m ? m.textContent : '';
      });
      await expect.poll(modalText, { timeout: 8000 }).toMatch(/timed out/);
      await page.waitForTimeout(3000); // two more 2 s refresh ticks
      expect(total).toBeGreaterThanOrEqual(1);
      expect(maxOpen).toBe(1);
    } finally {
      if (server.closeAllConnections) server.closeAllConnections();
      server.close();
    }
  });
});

// ── codex-14 · the Logs subscription ends with the panel ─────────────────
test.describe('codex-14 · Logs live-update subscription', () => {
  test('closing Logs on "Previous session" releases its log listener', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    const r = await page.evaluate(async () => {
      const L = window.__vidaaLogs;
      const orig = L.onEntry;
      let active = 0;
      L.onEntry = function (fn) {
        active++;
        const unsub = orig.call(L, fn);
        let off = false;
        return function () { if (!off) { off = true; active--; } return unsub(); };
      };
      window.__showVidaaLogs();
      const prev = Array.prototype.find.call(document.querySelectorAll('[data-vidaa-modal] button'),
        (b) => b.textContent === 'Previous session');
      prev.click();
      const whileOpen = active;
      window.__vidaaDiagnostics.close();
      console.log('codex-14: an entry after the panel closed');
      await new Promise((res) => setTimeout(res, 1300));
      return { whileOpen, afterClose: active };
    });
    expect(r.whileOpen).toBe(1);
    expect(r.afterClose).toBe(0);
  });
});

// ── codex-15 · bounded, guarded log formatting ───────────────────────────
test.describe('codex-15 · log buffer formatting', () => {
  test('a huge object is not fully serialized, and toJSON() logging cannot re-enter capture', async ({ page }) => {
    await bootApp(page, { core: 'none' });
    const r = await page.evaluate(() => {
      let reads = 0;
      const big = [];
      for (let i = 0; i < 100000; i++) {
        big.push(Object.defineProperty({}, 'v', { enumerable: true, get: function () { reads++; return i; } }));
      }
      console.log('codex-15 big', big);
      const readsDuringLog = reads;
      let entries = window.__vidaaLogs.entries();
      const bigEntry = entries[entries.length - 1];

      console.log('codex-15 toJSON', { toJSON: function () { console.log('codex-15 INNER'); return 'outer-value'; } });
      entries = window.__vidaaLogs.entries();
      return {
        readsDuringLog,
        bigHead: bigEntry.text.slice(0, 13),
        bigLen: bigEntry.text.length,
        bigTail: bigEntry.text.slice(-1),
        inner: entries.some((e) => e.text === 'codex-15 INNER'),
        outer: entries.some((e) => e.text.indexOf('codex-15 toJSON "outer-value"') === 0),
      };
    });
    expect(r.readsDuringLog).toBeLessThan(5000); // was 100000: the whole array
    expect(r.bigHead).toBe('codex-15 big ');
    expect(r.bigLen).toBeLessThanOrEqual(2001);
    expect(r.bigTail).toBe('…');
    expect(r.inner).toBe(false);
    expect(r.outer).toBe(true);
  });
});

// ── codex-5 · LAN dev server path containment (node-only) ───────────────
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function httpGet(port, p) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', (e) => resolve({ status: 0, error: e.code || e.message }));
    req.setTimeout(4000, () => req.destroy(new Error('timeout')));
  });
}

async function withDevServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-devserver-'));
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'app', 'index.html'), '<html><head></head><body>codex-ok</body></html>');
  fs.mkdirSync(path.join(dir, 'app-backup'));
  fs.writeFileSync(path.join(dir, 'app-backup', 'secret.txt'), 'TOPSECRET');
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'tv-dev-server.mjs'), '--dir', 'app', '--port', String(port)],
    { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout.on('data', (d) => { out += d; });
  proc.stderr.on('data', (d) => { out += d; });
  try {
    const t0 = Date.now();
    while (!/Serving/.test(out)) {
      if (proc.exitCode !== null || Date.now() - t0 > 10000) throw new Error('dev server did not start:\n' + out);
      await new Promise((r) => setTimeout(r, 50));
    }
    await fn(port, () => out);
  } finally {
    if (proc.exitCode === null) proc.kill();
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('codex-5 · scripts/tv-dev-server.mjs containment', () => {
  test('a sibling directory sharing the root prefix is not served', async () => {
    await withDevServer(async (port) => {
      expect((await httpGet(port, '/')).body).toContain('codex-ok');
      const r = await httpGet(port, '/..%2fapp-backup%2fsecret.txt');
      expect(r.body).not.toContain('TOPSECRET');
      expect(r.status).toBe(403);
    });
  });
});

// ── codex-20 · LAN dev server survives malformed URLs (node-only) ───────
test.describe('codex-20 · scripts/tv-dev-server.mjs malformed requests', () => {
  test('malformed percent-encoding gets 400 and the server keeps serving', async () => {
    await withDevServer(async (port, output) => {
      const bad = await httpGet(port, '/%E0%A4%A');
      expect(bad.status).toBe(400);
      const after = await httpGet(port, '/');
      expect(after.status, output()).toBe(200);
      expect(after.body).toContain('codex-ok');
    });
  });
});
