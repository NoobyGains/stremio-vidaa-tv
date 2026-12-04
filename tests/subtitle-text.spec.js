// @ts-check
// External subtitles: legacy text encodings, ASS override tags, missing track
// fields, and no DOM rebuild while the visible cue is unchanged
// (patches/head/subtitles/text-decode.js + patches/chunk-edits/video.chunk.js.json).
//
// The engine tests drive Theater's real HTML-subtitles engine: the webpack
// module is taken from the built video chunk (id below; upstream is pinned by
// UPSTREAM.lock.json) and wrapped around a minimal fake video implementation,
// so the fetch -> decode -> convert -> parse -> render path that runs on the
// TV runs here. Assertions are on the rendered cue DOM.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

// webpack module id of withHTMLSubtitles in Theater 1.10.0's video.chunk.js.
const WITH_HTML_SUBTITLES = 6373;

// "Привет, мир" in Windows-1251, "Γειά" in Windows-1253, "你好" in GBK.
const CP1251_HELLO = [0xCF, 0xF0, 0xE8, 0xE2, 0xE5, 0xF2, 0x2C, 0x20, 0xEC, 0xE8, 0xF0];
const CP1253_HELLO = [0xC3, 0xE5, 0xE9, 0xDC];
const GBK_HELLO = [0xC4, 0xE3, 0xBA, 0xC3];

const ascii = (s) => Array.from(Buffer.from(s, 'latin1'));
const srt = (lineBytes) => Buffer.from([
  ...ascii('1\r\n00:00:01,000 --> 00:00:04,000\r\n'),
  ...lineBytes,
  ...ascii('\r\n\r\n2\r\n00:00:05,000 --> 00:00:08,000\r\n{\\an8}<i>Top line</i>{\\i0}\r\n'),
]);

/** Build the engine around a fake video; returns nothing, state lives on window.__sub. */
async function startEngine(page) {
  await page.addScriptTag({ url: '/video.chunk.js' });
  await page.evaluate((moduleId) => {
    let req = null;
    window.webpackChunkstremio_theater.push([[Symbol('test')], {}, (r) => { req = r; }]);
    const withHTMLSubtitles = req(moduleId);
    function FakeVideo() {
      const handlers = {};
      window.__sub.emitInner = (name, ...args) => (handlers[name] || []).forEach((h) => h(...args));
      this.on = (name, h) => { (handlers[name] = handlers[name] || []).push(h); };
      this.dispatch = () => {};
    }
    FakeVideo.canPlayStream = () => Promise.resolve(true);
    FakeVideo.manifest = { name: 'FakeVideo', external: false, props: ['time'], commands: [], events: ['propValue', 'propChanged', 'error'] };
    const container = document.createElement('div');
    document.body.appendChild(container);
    window.__sub = { container, events: [] };
    const Video = withHTMLSubtitles(FakeVideo);
    const video = new Video({ containerElement: container });
    video.on('error', (e) => window.__sub.events.push('error:' + (e && e.message)));
    video.on('extraSubtitlesTrackLoaded', () => window.__sub.events.push('loaded'));
    video.on('propValue', (name, value) => { if (name === 'extraSubtitlesTracks') window.__sub.tracks = value; });
    window.__sub.video = video;
    window.__sub.setTime = (ms) => window.__sub.emitInner('propChanged', 'time', ms);
    // Count rebuilds of the cue container.
    window.__sub.mutations = 0;
    new MutationObserver((list) => { window.__sub.mutations += list.length; })
      .observe(container, { childList: true, subtree: true });
  }, WITH_HTML_SUBTITLES);
}

const cueText = (page) => page.evaluate(() => window.__sub.container.textContent);

test('decoder: UTF-8 is detected from the bytes; legacy encodings follow the track language', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(([cp1251, cp1253, gbk]) => {
    const d = (bytes, lang) => window.__vidaaDecodeSubtitle(new Uint8Array(bytes).buffer, lang);
    const enc = (bytes, lang) => window.__vidaaSubtitleEncodingFor(new Uint8Array(bytes), lang);
    const utf8 = Array.from(new TextEncoder().encode('Привет — café'));
    return {
      utf8Russian: d(utf8, 'rus'),                       // already UTF-8: the language is ignored
      utf8Bom: d([0xEF, 0xBB, 0xBF, 0x41], 'eng'),
      utf16: d([0xFF, 0xFE, 0x41, 0x00, 0x1F, 0x04], 'eng'),
      russian: d(cp1251, 'rus'),
      russianTwoLetter: d(cp1251, 'ru'),
      greek: d(cp1253, 'ell'),
      chinese: d(gbk, 'chi'),
      westernDefault: d([0x63, 0x61, 0x66, 0xE9], 'eng'), // "café" in Windows-1252
      noLanguage: enc(cp1251, undefined),
      regionTag: enc(cp1251, 'ru-RU'),
    };
  }, [CP1251_HELLO, CP1253_HELLO, GBK_HELLO]);
  expect(r.utf8Russian).toBe('Привет — café');
  expect(r.utf8Bom).toBe('A');
  expect(r.utf16).toBe('AП');
  expect(r.russian).toBe('Привет, мир');
  expect(r.russianTwoLetter).toBe('Привет, мир');
  expect(r.greek).toBe('Γειά');
  expect(r.chinese).toBe('你好');
  expect(r.westernDefault).toBe('café');
  expect(r.noLanguage).toBe('windows-1252');
  expect(r.regionTag).toBe('windows-1251');
});

test('engine: a Windows-1251 SRT renders as Cyrillic, and ASS override tags are not shown', async ({ page }) => {
  await page.route('**/test-subs/ru.srt', (route) => route.fulfill({ status: 200, contentType: 'application/x-subrip', body: srt(CP1251_HELLO) }));
  await bootApp(page, { core: 'none' });
  await startEngine(page);
  await page.evaluate(() => {
    const v = window.__sub.video;
    v.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: [
      { id: 'ru-1', url: location.origin + '/test-subs/ru.srt', lang: 'rus', label: 'Russian', origin: 'test' },
    ] } });
    v.dispatch({ type: 'setProp', propName: 'selectedExtraSubtitlesTrackId', propValue: 'ru-1' });
  });
  await expect.poll(() => page.evaluate(() => window.__sub.events)).toEqual(['loaded']);

  await page.evaluate(() => window.__sub.setTime(2000));
  expect(await cueText(page)).toBe('Привет, мир');

  await page.evaluate(() => window.__sub.setTime(6000));
  expect(await cueText(page)).toBe('Top line');
});

test('engine: the cue DOM is left alone while the visible cue stays the same', async ({ page }) => {
  await page.route('**/test-subs/ru.srt', (route) => route.fulfill({ status: 200, contentType: 'application/x-subrip', body: srt(CP1251_HELLO) }));
  await bootApp(page, { core: 'none' });
  await startEngine(page);
  await page.evaluate(() => {
    const v = window.__sub.video;
    v.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: [
      { id: 'ru-1', url: location.origin + '/test-subs/ru.srt', lang: 'rus', label: 'Russian', origin: 'test' },
    ] } });
    v.dispatch({ type: 'setProp', propName: 'selectedExtraSubtitlesTrackId', propValue: 'ru-1' });
  });
  await expect.poll(() => page.evaluate(() => window.__sub.events)).toEqual(['loaded']);

  const settle = () => page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await page.evaluate(() => window.__sub.setTime(1500));
  await settle();
  const first = await page.evaluate(() => { window.__sub.cue = window.__sub.container.firstChild; window.__sub.mutations = 0; return window.__sub.container.textContent; });
  expect(first).toBe('Привет, мир');

  // Time moves inside the same cue: nothing is rebuilt.
  await page.evaluate(() => { for (let t = 1600; t < 3900; t += 250) window.__sub.setTime(t); });
  await settle();
  expect(await page.evaluate(() => ({ mutations: window.__sub.mutations, sameNode: window.__sub.container.firstChild === window.__sub.cue })))
    .toEqual({ mutations: 0, sameNode: true });

  // A style change still re-renders, and the cue disappears when it ends.
  await page.evaluate(() => window.__sub.video.dispatch({ type: 'setProp', propName: 'extraSubtitlesSize', propValue: 150 }));
  await settle();
  expect(await page.evaluate(() => window.__sub.mutations)).toBeGreaterThan(0);
  await page.evaluate(() => window.__sub.setTime(4500));
  expect(await cueText(page)).toBe('');
});

test('engine: a stream subtitle with only url and lang is still offered', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  await startEngine(page);
  const tracks = await page.evaluate(() => {
    const v = window.__sub.video;
    v.dispatch({ type: 'observeProp', propName: 'extraSubtitlesTracks' });
    v.dispatch({ type: 'command', commandName: 'load', commandArgs: { stream: {
      url: 'http://example.invalid/video.mp4',
      subtitles: [
        { url: 'http://example.invalid/el.srt', lang: 'ell' },
        { id: 'full', url: 'http://example.invalid/en.srt', lang: 'eng', label: 'English (full)' },
      ],
    } } });
    v.dispatch({ type: 'observeProp', propName: 'extraSubtitlesTracks' });
    return window.__sub.tracks.map((t) => ({ id: t.id, lang: t.lang, label: t.label }));
  });
  expect(tracks).toEqual([
    { id: 'http://example.invalid/el.srt', lang: 'ell', label: 'ell' },
    { id: 'full', lang: 'eng', label: 'English (full)' },
  ]);
});
