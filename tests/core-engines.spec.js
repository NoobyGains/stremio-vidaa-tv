// Two core engines (issue #37): the modern stremio-core-web (compiled with
// wasm reference types) and a legacy one for browsers without them
// (Chromium < 96, e.g. Hisense VIDAA U6 on Chromium 88, which showed
// "Something went wrong!"). patches/custom/core.chunk.js picks one per
// device with WebAssembly.validate feature tests (patches/custom/
// wasm-detect.js); ?core= and localStorage 'vidaa_core_engine' override it.
//
// Everything is asserted through window.__* interfaces, HTTP responses and
// the Cache Storage API, except the service-worker precache split, which
// EXECUTES the assembled app/sw.js in a Node vm with stubbed WebAssembly —
// the same documented sw.js exception webtorrent.spec.js uses (the SW's
// install-time choice cannot be driven from a desktop Chromium that has
// every wasm feature).
const { test, expect } = require('@playwright/test');
const { readFileSync } = require('fs');
const { createHash } = require('crypto');
const { join } = require('path');
const vm = require('vm');
const { bootApp } = require('./helpers');

const root = join(__dirname, '..');
const lock = JSON.parse(readFileSync(join(root, 'UPSTREAM.lock.json'), 'utf8'));
const MODERN = lock.components['core-web'];
const LEGACY = lock.components['core-web-legacy'];
const sha = (buf) => 'sha256:' + createHash('sha256').update(buf).digest('hex');

const engineOf = (page) => page.evaluate(() => window.__VIDAA_CORE_ENGINE__ || null);
const coreAnswers = (page) => page.evaluate(() =>
  window.core.getState('ctx').then((s) => !!(s && s.profile && s.profile.settings)));
const pathsOf = (reqs, re) => reqs.filter((p) => re.test(p));

// Chromium 88 profile: every wasm feature except reference types.
function emulateNoReferenceTypes() {
  const orig = WebAssembly.validate;
  WebAssembly.validate = function (bytes) {
    const b = new Uint8Array(bytes);
    for (let i = 0; i + 2 < b.length; i++) {
      if (b[i] === 0x60 && b[i + 1] === 0x01 && b[i + 2] === 0x6f) return false; // (func (param externref))
    }
    return orig.apply(this, arguments);
  };
}

test.describe('core engine selection', () => {
  test('auto-detection picks the modern engine on current Chromium', async ({ page }) => {
    const reqs = [];
    page.on('request', (r) => reqs.push(new URL(r.url()).pathname));
    await bootApp(page);
    const e = await engineOf(page);
    expect(e.mode).toBe('modern');
    expect(e.version).toBe(MODERN.version);
    expect(e.reason).toMatch(/^auto:/);
    expect(e.override).toBeNull();
    expect(e.wasmFeatures).toEqual({
      'reference-types': true, multivalue: true, 'bulk-memory': true, 'nontrapping-fptoint': true,
    });
    expect(await coreAnswers(page)).toBe(true);
    expect(pathsOf(reqs, /v5-worker\.js$/)).toEqual(['/v5-worker.js']);
    expect(pathsOf(reqs, /core-legacy/)).toEqual([]);
  });

  test('forced ?core=legacy boots the legacy engine to a usable core', async ({ page }) => {
    const reqs = [];
    page.on('request', (r) => reqs.push(new URL(r.url()).pathname));
    await bootApp(page, { url: '/?core=legacy' });
    const e = await engineOf(page);
    expect(e.mode).toBe('legacy');
    expect(e.version).toBe(LEGACY.version);
    expect(e.override).toBe('legacy (query)');
    expect(await coreAnswers(page)).toBe(true);
    // The worker and ITS wasm come from the sub-folder (wasm URL resolves
    // relative to the worker script); the modern 5 MB wasm is never fetched.
    expect(pathsOf(reqs, /v5-worker\.js$/)).toEqual(['/core-legacy/v5-worker.js']);
    expect(pathsOf(reqs, /\.wasm$/)).toEqual(['/core-legacy/stremio_core_web_bg.wasm']);
    await expect(page.locator('body')).not.toContainText('Something went wrong');
  });

  test('localStorage override persists; ?core=auto beats it for one load', async ({ page }) => {
    await bootApp(page, { localStorage: { vidaa_core_engine: 'legacy' } });
    let e = await engineOf(page);
    expect(e.mode).toBe('legacy');
    expect(e.override).toBe('legacy (localStorage)');
    expect(await coreAnswers(page)).toBe(true);

    // Same profile was written by the legacy engine (schema 22) — the modern
    // engine migrates it forward, so switching back is safe.
    await bootApp(page, { url: '/?core=auto' });
    e = await engineOf(page);
    expect(e.mode).toBe('modern');
    expect(e.override).toBe('auto (query)');
    expect(e.reason).toMatch(/^auto:/);
    expect(await coreAnswers(page)).toBe(true);
  });

  test('a browser without wasm reference types (Chromium 88 profile) gets the legacy engine and boots', async ({ page }) => {
    await bootApp(page, { init: [emulateNoReferenceTypes] });
    const e = await engineOf(page);
    expect(e.mode).toBe('legacy');
    expect(e.version).toBe(LEGACY.version);
    expect(e.override).toBeNull();
    expect(e.reason).toBe('auto: browser lacks wasm reference-types');
    expect(e.wasmFeatures).toEqual({
      'reference-types': false, multivalue: true, 'bulk-memory': true, 'nontrapping-fptoint': true,
    });
    expect(e.detectError).toBeNull();
    expect(await coreAnswers(page)).toBe(true);
  });

  test('detection fails safe: validate false/throwing/missing selects legacy', async ({ page }) => {
    // Full boot with validate throwing (stubbed before any page script).
    await bootApp(page, { init: [() => { WebAssembly.validate = () => { throw new Error('validate exploded'); }; }] });
    const booted = await engineOf(page);
    expect(booted.mode).toBe('legacy');
    expect(booted.detectError).toContain('validate exploded');
    expect(await coreAnswers(page)).toBe(true);

    // The detector itself, under each failure mode.
    const r = await page.evaluate(() => {
      const out = {};
      const pick = () => window.__vidaaPickCoreEngine();
      WebAssembly.validate = () => false;
      out.falsy = { detect: window.__vidaaDetectWasmFeatures(), pick: pick() };
      WebAssembly.validate = () => { throw new Error('boom'); };
      out.throws = { detect: window.__vidaaDetectWasmFeatures(), pick: pick() };
      WebAssembly.validate = undefined;
      out.missing = { detect: window.__vidaaDetectWasmFeatures(), pick: pick() };
      return out;
    });
    expect(r.falsy.detect.modern).toBe(false);
    expect(r.falsy.detect.error).toBeNull();
    expect(r.falsy.pick.mode).toBe('legacy');
    expect(r.throws.detect.modern).toBe(false);
    expect(r.throws.detect.error).toContain('boom');
    expect(r.throws.pick.mode).toBe('legacy');
    expect(r.missing.detect.modern).toBe(false);
    expect(r.missing.detect.error).toMatch(/unavailable/);
    expect(r.missing.pick.mode).toBe('legacy');
  });

  test('a forced legacy override on a profile written by the modern engine keeps the app working', async ({ page }) => {
    await bootApp(page); // modern writes schema 31
    const schema = await page.evaluate(() => Number(localStorage.getItem('schema_version')));
    expect(schema).toBeGreaterThan(LEGACY.storageSchema);

    // 0.57.0 refuses to downgrade storage ("Downgrade storage schema version
    // from 31 to 22 is not allowed"); the picker must not brick the app.
    await bootApp(page, { url: '/?core=legacy' });
    const e = await engineOf(page);
    expect(e.mode).toBe('modern');
    expect(e.reason).toContain('legacy override ignored');
    expect(e.storageSchema).toBe(schema);
    expect(await coreAnswers(page)).toBe(true);
  });

  test('the Debug Blob and the issue URL report the running engine', async ({ page }) => {
    await bootApp(page, { url: '/?core=legacy' });
    const d = await page.evaluate(() => ({
      blob: window.__collectVidaaDiagnostics().coreEngine,
      issue: decodeURIComponent(window.__buildDiagnosticIssueUrl()),
    }));
    expect(d.blob.mode).toBe('legacy');
    expect(d.blob.version).toBe(LEGACY.version);
    expect(d.blob.reason).toBe('override via query');
    expect(d.blob.wasmFeatures['reference-types']).toBe(true);
    expect(d.issue).toContain('"coreEngine"');
    expect(d.issue).toContain(`"version": "${LEGACY.version}"`);
  });
});

test.describe('engine packaging', () => {
  test('lock and build ship both engines, byte-identical to the lock', async ({ request }) => {
    expect(MODERN.wasmFeatures).toContain('reference-types');
    expect(LEGACY.wasmFeatures).not.toContain('reference-types');
    expect(LEGACY.dir).toBe(`upstream/core-web-legacy/${LEGACY.version}`);
    const served = [
      ['/v5-worker.js', MODERN.files[`core-web/${MODERN.version}/v5-worker.js`]],
      ['/stremio_core_web_bg.wasm', MODERN.files[`core-web/${MODERN.version}/stremio_core_web_bg.wasm`]],
      ['/core-legacy/v5-worker.js', LEGACY.files[`core-web-legacy/${LEGACY.version}/v5-worker.js`]],
      ['/core-legacy/stremio_core_web_bg.wasm', LEGACY.files[`core-web-legacy/${LEGACY.version}/stremio_core_web_bg.wasm`]],
    ];
    for (const [path, locked] of served) {
      expect(locked, `lock has a hash for ${path}`).toMatch(/^sha256:/);
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      expect(sha(await res.body()), path).toBe(locked);
    }
  });

  test('service worker precaches only the engine this device can run', () => {
    const swSrc = readFileSync(join(root, 'app', 'sw.js'), 'utf8');
    const precacheWith = (WebAssemblyImpl) => {
      const sandbox = {
        self: { addEventListener() {}, location: { origin: 'http://localhost' } },
        importScripts() {}, caches: {}, console, Object, Uint8Array, URL,
        WebAssembly: WebAssemblyImpl,
      };
      vm.createContext(sandbox);
      vm.runInContext(swSrc, sandbox);
      return sandbox.precacheList();
    };
    const modernFiles = ['./v5-worker.js', './stremio_core_web_bg.wasm'];
    const legacyFiles = ['./core-legacy/v5-worker.js', './core-legacy/stremio_core_web_bg.wasm'];

    const modern = precacheWith(WebAssembly); // Node 24: every feature
    for (const f of modernFiles) expect(modern).toContain(f);
    for (const f of legacyFiles) expect(modern).not.toContain(f);
    expect(modern).toContain('./core.chunk.js');
    expect(modern).toContain('./index.html');

    const legacy = precacheWith({ validate: () => false });
    for (const f of legacyFiles) expect(legacy).toContain(f);
    for (const f of modernFiles) expect(legacy).not.toContain(f);

    const unsure = precacheWith({ validate: () => { throw new Error('nope'); } });
    for (const f of [...modernFiles, ...legacyFiles]) expect(unsure).toContain(f);
    const noWasm = precacheWith(undefined);
    for (const f of [...modernFiles, ...legacyFiles]) expect(noWasm).toContain(f);
  });

  // Codex finding 3: GitHub Pages project sites share one origin, so the
  // activate step must delete only OUR old caches, never another app's.
  test('activation removes our old caches but leaves the caches of other apps alone', async ({ page }) => {
    const channel = (process.env.VIDAA_CHANNEL || 'stable').trim().toLowerCase();
    const prefix = channel === 'stable' ? 'stremio-vidaa-v' : `stremio-vidaa-${channel}-v`;
    const stale = prefix + '1-0ld0ld0';
    const sibling = channel === 'stable' ? 'stremio-vidaa-beta-v10-abc1234' : 'stremio-vidaa-v10-abc1234';
    await page.goto('/empty.png'); // same origin, no service worker registered yet
    await page.evaluate(async ({ stale, sibling }) => {
      await (await caches.open('some-other-app-v1')).put('/x', new Response('keep me'));
      await (await caches.open(stale)).put('/y', new Response('stale'));
      await (await caches.open(sibling)).put('/z', new Response('keep the other channel'));
    }, { stale, sibling });
    await bootApp(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    await expect.poll(() => page.evaluate((name) => caches.has(name), stale)).toBe(false);
    expect(await page.evaluate(() => caches.has('some-other-app-v1'))).toBe(true);
    expect(await page.evaluate((name) => caches.has(name), sibling)).toBe(true);
    expect(await page.evaluate(() => window.__BUILD_CHANNEL__)).toBe(channel);
    const ours = await page.evaluate(async (prefix) => (await caches.keys()).filter((n) => n.startsWith(prefix)), prefix);
    expect(ours.length).toBe(1);
  });

  test('a legacy device keeps working offline after it has loaded once', async ({ page, context }) => {
    await bootApp(page, { url: '/?core=legacy' }); // load 1: service worker installs + claims
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    await bootApp(page, { url: '/?core=legacy' }); // load 2: controlled — engine fetched through the SW
    const cached = await page.evaluate(async () => {
      const name = (await caches.keys()).find((n) => n.indexOf('stremio-vidaa-') === 0);
      const c = await caches.open(name);
      return (await c.keys()).map((r) => new URL(r.url).pathname);
    });
    expect(cached).toContain('/core-legacy/v5-worker.js');
    expect(cached).toContain('/core-legacy/stremio_core_web_bg.wasm');

    await context.setOffline(true);
    try {
      await bootApp(page, { url: '/?core=legacy' });
      const e = await engineOf(page);
      expect(e.mode).toBe('legacy');
      expect(await coreAnswers(page)).toBe(true);
    } finally {
      await context.setOffline(false);
    }
  });
});
