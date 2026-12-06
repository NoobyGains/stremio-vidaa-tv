// @ts-check
// Back guard (patches/head/platform/back-guard.js): a Back the app did not
// make — the TV going back in history on a top-level screen, a browser's back
// button — lands on the page under the app's first route. Upstream then shows
// the same screen with an empty address: one more Back closes the app, and a
// title opened from there cannot be left with Back.
//
// Seam: the REAL core, signed in against a route-mocked api.strem.io
// (bootHome). The TV's own Back is stood in for by history.back(), which is
// what a history-walking Back does. Assertions are on the address, the
// rendered screen and window.__vidaaBackGuard.
//
// What only the TV can confirm: that the PX1HE's Back on a top-level screen
// is a history step (two Backs from launch close the app there, which fits),
// and that the hint is readable on the projector.
const { test, expect } = require('@playwright/test');
const { bootHome, bootApp } = require('./helpers');

test.setTimeout(90000);

const TOAST = '#vidaa-back-guard-toast';
const state = (page) => page.evaluate(() => ({
  hash: location.hash,
  router: !(history.state && history.state.__vidaaBase),
  armed: window.__vidaaBackGuard.armed(),
  restores: window.__vidaaBackGuard.restores(),
  rows: document.querySelectorAll('[nav-area]').length,
}));
const systemBack = async (page) => {
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => !!(history.state && history.state.__vidaaBase));
};

/** Details of the first mocked title, with one stream so the page has a focus target. */
function withDetails() {
  return {
    other: (url) => {
      if (url.hostname === 'v3-cinemeta.strem.io' && /\/meta\//.test(url.pathname)) {
        const id = url.pathname.split('/').pop().replace('.json', '');
        return { meta: { id, type: 'movie', name: 'Guard title ' + id, videos: [], behaviorHints: { defaultVideoId: id } } };
      }
      return undefined;
    },
  };
}

test('a Back below Home shows the hint, then Home gets its history entry back', async ({ page }) => {
  await bootHome(page);
  const before = await state(page);
  expect(before).toMatchObject({ hash: '#/home', router: true, armed: false, restores: 0 });

  await systemBack(page);
  await expect(page.locator(TOAST)).toHaveText('Press Back again to exit');
  expect(await state(page)).toMatchObject({ hash: '', armed: true, rows: before.rows });

  // No second Back: after the window the entry is back and the hint is gone.
  await page.waitForFunction(() => !window.__vidaaBackGuard.armed(), null, { timeout: 6000 });
  await expect(page.locator(TOAST)).toHaveCount(0);
  expect(await state(page)).toMatchObject({ hash: '#/home', router: true, restores: 1, rows: before.rows });

  // The guard is good for the next stray Back as well.
  await systemBack(page);
  await expect(page.locator(TOAST)).toHaveText('Press Back again to exit');
});

test('a second Back inside the window is left alone (the TV exits)', async ({ page }) => {
  await bootHome(page);
  await systemBack(page);
  expect((await state(page)).armed).toBe(true);
  // Remote Back while armed: no restore, the app stays one step from the exit.
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  expect(await state(page)).toMatchObject({ hash: '', router: false, armed: true, restores: 0 });
});

test('another key cancels the exit at once, and Back from a title returns Home', async ({ page }) => {
  await bootHome(page, withDetails());
  await systemBack(page);
  expect((await state(page)).armed).toBe(true);

  // OK on the focused poster: the guard restores Home first, then the quick menu opens.
  await page.keyboard.press('Enter');
  await expect(page.locator(TOAST)).toHaveCount(0);
  expect(await state(page)).toMatchObject({ hash: '#/home', router: true, armed: false, restores: 1 });

  // Details, then Back: before the guard this left the app stuck on the title page.
  await page.locator('[focused="true"]', { hasText: 'Play Now' }).waitFor();
  await page.keyboard.press('ArrowDown');
  await page.locator('[focused="true"]', { hasText: 'Details' }).waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash.indexOf('#/detail/') === 0, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => location.hash === '#/home', null, { timeout: 10000 });
  expect((await state(page)).router).toBe(true);
});

test('an address set by hand is not mistaken for a Back below the first screen', async ({ page }) => {
  await bootHome(page);
  await page.evaluate(() => { location.hash = '#/search'; });
  await page.waitForFunction(() => location.hash === '#/search');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  expect(await state(page)).toMatchObject({ hash: '#/search', armed: false, restores: 0 });
  await expect(page.locator(TOAST)).toHaveCount(0);
});

test('a routed base entry is preserved when a key cancels the exit hint', async ({ page }) => {
  await bootHome(page);
  // Give the bottom entry a route of its own, as a launch on /#/addons has.
  await systemBack(page);
  await page.evaluate(() => history.replaceState({ __vidaaBase: true }, '', '#/addons'));
  // A key while the old hint is up must not push Home over a real page.
  await page.keyboard.press('ArrowDown');
  expect(await state(page)).toMatchObject({ hash: '#/addons', armed: false, restores: 0 });

  // Home above it again, then the TV's Back: no hint, nothing pushed.
  await page.evaluate(() => { history.pushState(Math.random(), '', '#/home'); window.dispatchEvent(new Event('historyChange')); });
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === '#/addons');
  await page.waitForTimeout(3600);
  expect(await state(page)).toMatchObject({ hash: '#/addons', armed: false, restores: 0 });
  await expect(page.locator(TOAST)).toHaveCount(0);
});

test('launched on a deep link: Back to that page is a normal page, not an exit prompt', async ({ page }) => {
  // Establish a signed-in profile using the real core and the route-mocked
  // API, then open the deep link in a fresh tab with no previous app history.
  await bootHome(page);
  await page.waitForFunction(() => {
    try { return !!JSON.parse(localStorage.getItem('profile') || '{}').auth.key; }
    catch (e) { return false; }
  }, null, { timeout: 10000 });
  const launched = await page.context().newPage();
  let relogins = 0;
  await bootHome(launched, {
    url: '/?deep=1#/addons', skipAuthenticate: true, waitForRows: false,
    api: (method) => { if (method === 'loginWithToken') relogins++; },
  });
  expect(relogins, 'the second tab should restore the saved profile without logging in again').toBe(0);
  expect(await launched.evaluate(async () => !!(await window.core.getState('ctx')).profile.auth?.key)).toBe(true);
  expect(await launched.evaluate(() => ({ search: location.search, hash: location.hash })))
    .toEqual({ search: '?deep=1', hash: '#/home' });
  await launched.evaluate(() => history.back());
  await launched.waitForFunction(() => location.hash === '#/addons' && !!(history.state && history.state.__vidaaBase), null, { timeout: 10000 });
  await launched.waitForTimeout(3600);
  expect(await launched.evaluate(() => ({ hash: location.hash, armed: window.__vidaaBackGuard.armed(), restores: window.__vidaaBackGuard.restores() })))
    .toEqual({ hash: '#/addons', armed: false, restores: 0 });
  await expect(launched.locator(TOAST)).toHaveCount(0);
  await launched.close();
});

test('a page opened while the hint is up cancels it', async ({ page }) => {
  await bootHome(page);
  await systemBack(page);
  expect((await state(page)).armed).toBe(true);
  // A route pushed with no key press (e.g. a delayed search commit).
  await page.evaluate(() => { history.pushState(Math.random(), '', '#/search'); window.dispatchEvent(new Event('historyChange')); });
  expect(await state(page)).toMatchObject({ hash: '#/search', armed: false, restores: 0 });
  await expect(page.locator(TOAST)).toHaveCount(0);
});

test('ordinary navigation never arms the guard', async ({ page }) => {
  await bootHome(page, withDetails());
  await page.keyboard.press('Enter');
  await page.locator('[focused="true"]', { hasText: 'Play Now' }).waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash.indexOf('#/detail/') === 0, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => location.hash === '#/home', null, { timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await state(page)).toMatchObject({ hash: '#/home', armed: false, restores: 0 });
  await expect(page.locator(TOAST)).toHaveCount(0);
});

// Channel label (patches/head/platform/sw-register.js): the two channels look
// the same on a TV and the launcher cannot say which address a tile opens, so
// a non-stable build names its channel and commit in the corner label.
test('the corner label names a non-stable channel and leaves stable as it was', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const label = page.locator('#patch-version');
  const version = 'v' + require('../package.json').siteVersion;
  const channel = (process.env.VIDAA_CHANNEL || 'stable').trim().toLowerCase();
  expect(await page.evaluate(() => window.__BUILD_CHANNEL__)).toBe(channel);
  const commit = await page.evaluate(() => window.__BUILD_COMMIT__);
  await expect(label).toHaveText(channel === 'stable' ? version : `${version} ${channel} ${commit}`);

  expect(await page.evaluate(() => window.__vidaaApplyChannelLabel('beta', 'abc1234'))).toBe(version + ' beta abc1234');
  await expect(label).toHaveText(version + ' beta abc1234');
  expect(await label.evaluate((el) => el.style.fontSize)).toBe('14px');

  // Applying again does not stack, and stable restores the plain label.
  await page.evaluate(() => window.__vidaaApplyChannelLabel('beta', 'abc1234'));
  await expect(label).toHaveText(version + ' beta abc1234');
  await page.evaluate(() => window.__vidaaApplyChannelLabel('stable', 'abc1234'));
  await expect(label).toHaveText(version);
});
