// torrents/webtorrent-compat.js: the vendored WebTorrent 3.0.21 calls
// Uint8Array.prototype.toHex/toBase64 and Uint8Array.fromHex (Chrome 140+),
// AbortSignal.timeout (124+) and crypto.randomUUID (92+) without fallbacks,
// so on a Chromium 88 TV (issue #37) every torrent failed with
// "r.toBase64 is not a function". The polyfills must (a) leave a modern
// browser untouched, (b) match the native results exactly, and (c) let the
// library work when the natives are missing. (b) and (c) delete the natives
// before any page script runs (addInitScript) — the Chromium 88 profile —
// keeping references so the polyfills can be compared with the real thing.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

function removeNatives() {
  window.__natives = {
    toHex: Uint8Array.prototype.toHex,
    toBase64: Uint8Array.prototype.toBase64,
    fromHex: Uint8Array.fromHex,
    timeout: AbortSignal.timeout,
    randomUUID: crypto.randomUUID,
  };
  delete Uint8Array.prototype.toHex;
  delete Uint8Array.prototype.toBase64;
  delete Uint8Array.fromHex;
  delete AbortSignal.timeout;
  delete Object.getPrototypeOf(crypto).randomUUID;
}

const POLYFILLS = [
  'Uint8Array.prototype.toHex', 'Uint8Array.fromHex', 'Uint8Array.prototype.toBase64',
  'AbortSignal.timeout', 'crypto.randomUUID',
];

test('a modern browser keeps its native implementations', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(() => ({
    installed: window.__VIDAA_POLYFILLS__,
    nativeToHex: /\[native code\]/.test(Function.prototype.toString.call(Uint8Array.prototype.toHex)),
  }));
  expect(r.installed).toEqual([]);
  expect(r.nativeToHex).toBe(true);
});

test('without the natives (Chromium 88 profile) the polyfills install and match native results', async ({ page }) => {
  await bootApp(page, { core: 'none', init: [removeNatives] });
  const r = await page.evaluate(() => {
    const N = window.__natives;
    const out = { installed: window.__VIDAA_POLYFILLS__, mismatches: [] };
    const sizes = [0, 1, 2, 3, 4, 5, 20, 32767, 32768, 32769, 100003];
    for (const n of sizes) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = (i * 151 + 7) & 255;
      const cases = [
        ['toHex', b.toHex(), N.toHex.call(b)],
        ['toBase64', b.toBase64(), N.toBase64.call(b)],
        ['toBase64 url', b.toBase64({ alphabet: 'base64url' }), N.toBase64.call(b, { alphabet: 'base64url' })],
        ['toBase64 nopad', b.toBase64({ omitPadding: true }), N.toBase64.call(b, { omitPadding: true })],
      ];
      for (const [name, got, want] of cases) if (got !== want) out.mismatches.push(name + ' @' + n);
      const hex = N.toHex.call(b);
      const back = Uint8Array.fromHex(hex.toUpperCase());
      if (N.toHex.call(back) !== hex) out.mismatches.push('fromHex @' + n);
    }
    const errName = (fn) => { try { fn(); return 'no error'; } catch (e) { return e.name; } };
    out.fromHexErrors = ['abc', 'zz', 'a g0'].map((s) => [errName(() => Uint8Array.fromHex(s)), errName(() => N.fromHex(s))]);
    out.badAlphabet = [errName(() => new Uint8Array(1).toBase64({ alphabet: 'nope' })), errName(() => N.toBase64.call(new Uint8Array(1), { alphabet: 'nope' }))];
    out.uuids = [crypto.randomUUID(), crypto.randomUUID()];
    out.nonEnumerable = Object.keys(Uint8Array.prototype).indexOf('toHex') === -1;
    return out;
  });
  expect(r.installed).toEqual(POLYFILLS);
  expect(r.mismatches).toEqual([]);
  for (const [polyfill, native] of r.fromHexErrors) expect(polyfill).toBe(native);
  expect(r.badAlphabet[0]).toBe(r.badAlphabet[1]);
  for (const u of r.uuids) expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(r.uuids[0]).not.toBe(r.uuids[1]);
  expect(r.nonEnumerable).toBe(true);

  const aborted = await page.evaluate(() => new Promise((resolve) => {
    const s = AbortSignal.timeout(50);
    const t = setTimeout(() => resolve({ aborted: s.aborted, fired: false }), 2000);
    s.addEventListener('abort', () => { clearTimeout(t); resolve({ aborted: s.aborted, fired: true, reason: s.reason && s.reason.name }); });
  }));
  expect(aborted).toEqual({ aborted: true, fired: true, reason: 'TimeoutError' });
});

test('without the natives the vendored WebTorrent seeds and reads a torrent back', async ({ page }) => {
  await bootApp(page, { core: 'none', init: [removeNatives] });
  const r = await page.evaluate(() => new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = './webtorrent.min.js';
    s.onerror = () => resolve({ error: 'script load error' });
    s.onload = () => {
      try {
        const client = new window.WebTorrent({ tracker: false, dht: false, lsd: false });
        client.on('error', (e) => resolve({ error: String(e && e.message || e) }));
        const bytes = new Uint8Array(3 * 16384 + 123);
        for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
        const timer = setTimeout(() => resolve({ error: 'timed out' }), 20000);
        client.seed(new File([bytes], 'probe.bin'), { announce: [] }, (t) => {
          t.files[0].arrayBuffer().then((ab) => {
            clearTimeout(timer);
            const back = new Uint8Array(ab);
            let same = back.length === bytes.length;
            for (let i = 0; same && i < back.length; i++) same = back[i] === bytes[i];
            resolve({
              stillPolyfilled: !/\[native code\]/.test(Function.prototype.toString.call(Uint8Array.prototype.toHex)),
              infoHash: t.infoHash,
              magnetOk: t.magnetURI.indexOf('magnet:?xt=urn:btih:' + t.infoHash) === 0,
              pieces: t.pieces.length,
              same,
            });
            client.destroy();
          }, (e) => { clearTimeout(timer); resolve({ error: 'read back: ' + e }); });
        });
      } catch (e) {
        resolve({ error: 'threw: ' + (e && e.message || e) });
      }
    };
    document.head.appendChild(s);
  }));
  expect(r.error).toBeUndefined();
  expect(r.stillPolyfilled).toBe(true);
  expect(r.infoHash).toMatch(/^[0-9a-f]{40}$/);
  expect(r.magnetOk).toBe(true);
  expect(r.pieces).toBe(4);
  expect(r.same).toBe(true);
});
