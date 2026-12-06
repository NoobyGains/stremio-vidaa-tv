// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');
const { bootApp } = require('./helpers');

test.use({
  viewport: { width: 1280, height: 720 },
  userAgent: 'Mozilla/5.0 (Linux; U; VIDAA; en-US) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/88.0.4324.96 Safari/537.36',
});

test('the real legacy core clears the startup splash', async ({ page }) => {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.abort());
  await bootApp(page, { url: '/?core=legacy' });
  const engine = await page.evaluate(() => window.__VIDAA_CORE_ENGINE__);
  expect(engine.mode).toBe('legacy');
  expect(engine.version).toBe('0.57.0');
  await expect(page.locator('#splash')).toHaveCount(0);
});

async function mountSplash(page) {
  await page.clock.install();
  await page.route('**/*', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><html><body><div id="splash"><div id="splash-bar"></div></div></body></html>',
  }));
  await page.goto('/');
  await page.addScriptTag({ content: `
    window.__vidaaRuntime = {
      poll: function(fn, ms) { return setInterval(fn, ms); },
      coreReady: function(fn) { window.__signalCoreReady = fn; }
    };
  ` });
  await page.addScriptTag({ path: path.join(__dirname, '..', 'patches', 'head', 'platform', 'splash.js') });
  await page.clock.pauseAt(new Date(Date.now() + 1000));
}

test('ready core fades the splash within 500 ms and cancels the safety timer', async ({ page }) => {
  await mountSplash(page);
  await page.evaluate(() => window.__signalCoreReady());
  await page.clock.runFor(200);
  await expect(page.locator('#splash')).toHaveCount(1);
  await page.clock.runFor(300);
  await expect(page.locator('#splash')).toHaveCount(0);
  await expect(page.locator('#splash-bar')).toHaveCount(0);
});

test('offline core still clears the splash at the 30-second safety limit', async ({ page }) => {
  await mountSplash(page);
  await page.clock.runFor(27000);
  await expect(page.locator('#splash')).toHaveCount(1);
  await page.clock.runFor(3000);
  await expect(page.locator('#splash')).toHaveCount(0);
});
