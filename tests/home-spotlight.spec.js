// @ts-check
// Home Spotlight (patches/head/library/home-spotlight.js): when the home
// screen is idle, Theater's own preview area steps through titles from the
// top board catalog. Seam: the real core on the home board with mocked
// Cinemeta catalogs (helpers.bootHome); assertions are on the rendered
// preview title. Timings are shortened through __vidaaSpotlight.configure.
const { test, expect } = require('@playwright/test');
const { bootHome } = require('./helpers');

test.setTimeout(90000);

const FAST = { idleMs: 400, rotateMs: 400, tickMs: 100 };

const previewTitle = (page) => page.evaluate(() => {
  const el = document.querySelector('[class*="item-preview"] [class*="title-"]');
  return el ? el.textContent.trim() : null;
});
const chip = (page) => page.evaluate(() => !!document.getElementById('vidaa-spotlight-chip'));

test('off by default: an idle home screen keeps the focused item in the preview', async ({ page }) => {
  await bootHome(page);
  await page.evaluate((c) => window.__vidaaSpotlight.configure(c), FAST);
  const before = await previewTitle(page);
  expect(before).toBeTruthy();
  await page.waitForTimeout(1500);
  expect(await chip(page)).toBe(false);
  expect(await previewTitle(page)).toBe(before);
});

test('when idle it steps through other titles; a key press puts the focused item back', async ({ page }) => {
  await bootHome(page, { localStorage: { stremio_home_spotlight: 'true' } });
  const focused = await previewTitle(page);
  await page.evaluate((c) => window.__vidaaSpotlight.configure(c), FAST);

  await page.waitForFunction(() => !!document.getElementById('vidaa-spotlight-chip'), null, { timeout: 5000 });
  const first = await previewTitle(page);
  expect(first).not.toBe(focused);
  expect(first).toMatch(/^Mock /);

  // It moves on to another title.
  await page.waitForFunction(
    (t) => {
      const el = document.querySelector('[class*="item-preview"] [class*="title-"]');
      return el && el.textContent.trim() !== t;
    },
    first,
    { timeout: 5000 }
  );
  const second = await previewTitle(page);
  expect(second).not.toBe(focused);

  // A key that does not move focus (up from the top row) restores the preview.
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => !document.getElementById('vidaa-spotlight-chip'), null, { timeout: 3000 });
  expect(await previewTitle(page)).toBe(focused);
});

test('OK opens the spotlighted title, and closing returns to the focused one', async ({ page }) => {
  await bootHome(page, { localStorage: { stremio_home_spotlight: 'true' } });
  const focused = await previewTitle(page);
  await page.evaluate((c) => window.__vidaaSpotlight.configure(Object.assign({}, c, { rotateMs: 60000 })), FAST);
  await page.waitForFunction(() => !!document.getElementById('vidaa-spotlight-chip'), null, { timeout: 5000 });
  const spot = await page.evaluate(() => window.__vidaaSpotlight.showing().name);
  expect(spot).not.toBe(focused);

  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__vidaaHome && window.__vidaaHome.panelOpen(), null, { timeout: 5000 });
  expect(await page.evaluate(() => window.__vidaaHome.preview().name)).toBe(spot);

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__vidaaHome && !window.__vidaaHome.panelOpen(), null, { timeout: 5000 });
  await page.waitForFunction(
    (t) => window.__vidaaHome.preview() && window.__vidaaHome.preview().name === t,
    focused,
    { timeout: 5000 }
  );
});
