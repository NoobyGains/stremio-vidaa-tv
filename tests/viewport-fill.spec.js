const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

// Use the real core here: a mocked core leaves Theater on its loading screen,
// where there is no page element to reveal the black right/bottom defect.
for (const { width, height, dpr, zoom } of [
  { width: 1280, height: 720, dpr: 1, zoom: '65%' },
  { width: 1280, height: 720, dpr: 2, zoom: '65%' },
  { width: 1536, height: 864, dpr: 1.5, zoom: '80%' },
  { width: 1920, height: 1080, dpr: 2, zoom: '' },
  { width: 3840, height: 2160, dpr: 2, zoom: '' },
]) {
  test(`VIDAA UI fills ${width}x${height} viewport at DPR ${dpr}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
    const page = await context.newPage();
    try {
      await bootApp(page, { core: 'real', init: [() => { window.Hisense_GetFirmWareVersion = () => 'PX1HE'; }] });
      await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-vidaa-ui-zoom'))).toBe(zoom ? 'true' : 'false');
      const dimensions = await page.evaluate(() => {
        const el = document.querySelector('#root > [class^="page-"]');
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          viewportWidth: innerWidth, viewportHeight: innerHeight, dpr: devicePixelRatio,
          zoom: document.body.style.zoom };
      });
      expect(dimensions).not.toBeNull();
      expect(dimensions.zoom).toBe(zoom);
      expect(dimensions.dpr).toBe(dpr);
      expect(dimensions.x).toBeCloseTo(0, 1);
      expect(dimensions.y).toBeCloseTo(0, 1);
      expect(Math.abs(dimensions.width - dimensions.viewportWidth)).toBeLessThan(2);
      expect(Math.abs(dimensions.height - dimensions.viewportHeight)).toBeLessThan(2);
    } finally {
      await context.close();
    }
  });
}
