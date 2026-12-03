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

