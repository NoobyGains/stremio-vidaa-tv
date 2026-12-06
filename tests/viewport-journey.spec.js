// End-to-end TV-sized route and playback check with Theater's real UI and
// legacy core. The browser is modern Chromium; the UA and ?core=legacy select
// the PX1HE compatibility path, not a real Chromium 88 executable.
const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { bootHome } = require('./helpers');

test.setTimeout(90000);

async function pageBounds(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#root > [class^="page-"]');
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height, zoom: document.body.style.zoom };
  });
}

function expectFilled(bounds, zoom) {
  expect(bounds).not.toBeNull();
  expect(bounds.zoom).toBe(zoom);
  expect(Math.abs(bounds.width - 1280)).toBeLessThan(2);
  expect(Math.abs(bounds.height - 720)).toBeLessThan(2);
}

test('720p Home to Details to local playback and Back stays full-screen', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: 'Mozilla/5.0 (Linux; SmartTV; VIDAA U6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/88.0.4324.150 Safari/537.36',
  });
  const page = await context.newPage();
  const enginePaths = new Set();
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith('/core-legacy/')) enginePaths.add(pathname);
  });
  try {
    await page.route('**/viewport-fixture.mp4', (route) => route.fulfill({
      path: path.join(__dirname, 'fixtures', 'viewport-fixture.mp4'),
      contentType: 'video/mp4',
      headers: { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
    }));
    await bootHome(page, {
      viewport: { width: 1280, height: 720 },
      url: '/?core=legacy',
      init: [() => { window.Hisense_GetFirmWareVersion = () => 'PX1HE'; }],
      other: (url) => {
        if (/\/meta\//.test(url.pathname)) {
          const id = url.pathname.split('/').pop().replace('.json', '');
          return { meta: { id, type: 'movie', name: 'Fixture ' + id, videos: [], behaviorHints: { defaultVideoId: id } } };
        }
        if (/\/stream\//.test(url.pathname)) {
          return { streams: [{ name: 'Local QA', title: 'Local 15s Fixture', url: `http://localhost:${process.env.TEST_PORT || 8080}/viewport-fixture.mp4` }] };
        }
        return undefined;
      },
    });
    await expect.poll(() => page.evaluate(() => document.body.style.zoom)).toBe('65%');
    expectFilled(await pageBounds(page), '65%');
    expect(enginePaths).toEqual(new Set(['/core-legacy/v5-worker.js', '/core-legacy/stremio_core_web_bg.wasm']));

    await page.keyboard.press('Enter');
    await page.locator('[focused="true"]', { hasText: 'Play Now' }).waitFor();
    await page.keyboard.press('ArrowDown');
    await page.locator('[focused="true"]', { hasText: 'Details' }).waitFor();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.indexOf('#/detail/') === 0, null, { timeout: 15000 });
    await page.locator('[focused="true"]', { hasText: 'Local 15s Fixture' }).waitFor();
    expectFilled(await pageBounds(page), '65%');

    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.indexOf('#/player/') === 0, null, { timeout: 15000 });
    await page.waitForSelector('video', { timeout: 15000 });
    await expect.poll(() => page.evaluate(() => document.body.style.zoom)).toBe('');
    expectFilled(await pageBounds(page), '');
    await expect.poll(() => page.evaluate(() => document.querySelector('video')?.currentTime || 0), { timeout: 15000 }).toBeGreaterThan(0.3);
    const media = await page.evaluate(() => {
      const video = document.querySelector('video');
      return { duration: video.duration, width: video.videoWidth, height: video.videoHeight, readyState: video.readyState };
    });
    expect(media).toMatchObject({ duration: 15, width: 160, height: 90 });
    expect(media.readyState).toBeGreaterThanOrEqual(2);

    const seekbar = page.locator('[class^="seekbar-"]').first();
    const box = await seekbar.boundingBox();
    expect(box).not.toBeNull();
    await seekbar.click({ force: true, position: { x: box.width * 0.55, y: box.height * 0.5 } });
    await expect.poll(() => page.evaluate(() => document.querySelector('video')?.currentTime || 0)).toBeGreaterThan(8);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash.indexOf('#/detail/') === 0, null, { timeout: 10000 });
    await expect.poll(() => page.evaluate(() => document.body.style.zoom)).toBe('65%');
    expectFilled(await pageBounds(page), '65%');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/home', null, { timeout: 10000 });
    expectFilled(await pageBounds(page), '65%');
  } finally {
    await context.close();
  }
});
