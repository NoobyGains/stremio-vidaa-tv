// @ts-check
// D-pad (spatial) navigation in Theater 1.10.0. Four chunk edits in
// patches/chunk-edits/main.chunk.js.json change how the next focus target is
// picked (first found and fixed in Jhinnz4's fork):
//   - the edge-distance switch had no `break`s, so up/down/left used the
//     "right" formula;
//   - candidates were re-sorted by alignment alone, so a far-but-aligned item
//     beat a near one;
//   - zero-size (hidden) focusables could steal a move — but the navbar keeps
//     a zero layout on purpose and must stay reachable;
//   - the focused area is re-measured before each move.
//
// These tests are a guard that ordinary navigation still works with those
// edits (rows, columns, navbar). They also pass on the unpatched build: the
// upstream bugs only show in irregular layouts such as dialogs, which the
// suite does not reproduce.
//
// Seam: the REAL core, signed in against a route-mocked api.strem.io, with
// Cinemeta catalogs mocked so the home rows render. Assertions are on the
// rendered focus marker ([focused="true"]) and its on-screen position.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

test.setTimeout(90000);

const USER = {
  _id: 'u-dpad-test',
  email: 'dpad-test@example.com',
  fbId: null,
  avatar: null,
  lastModified: '2026-01-01T00:00:00.000Z',
  dateRegistered: '2026-01-01T00:00:00.000Z',
  premium_expire: null,
  parent_id: null,
  gdpr_consent: { tos: true, privacy: true, marketing: false, from: 'web' },
};

async function bootHome(page) {
  const json = (body) => ({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(body),
  });
  const state = { addons: [] };
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'api.strem.io') {
        const method = url.pathname.split('/api/')[1] || '';
        let result = { success: true };
        if (method === 'loginWithToken') result = { authKey: 'dpad-test-key', user: USER };
        else if (method === 'getUser') result = USER;
        else if (method === 'addonCollectionGet') result = { addons: state.addons, lastModified: USER.lastModified };
        else if (method === 'datastoreGet' || method === 'datastoreMeta') result = [];
        await route.fulfill(json({ result }));
        return;
      }
      if (url.hostname === 'v3-cinemeta.strem.io') {
        const type = /\/series\//.test(url.pathname) ? 'series' : 'movie';
        const metas = [];
        for (let i = 1; i <= 12; i++) metas.push({ id: 'tt' + type.length + '00000' + i, type, name: 'Mock ' + type + ' ' + i });
        await route.fulfill(json({ metas }));
        return;
      }
      await route.abort();
    }
  );

  await bootApp(page, { core: 'real', url: '/' });
  state.addons = await page.evaluate(async () => (await window.core.getState('ctx')).profile.addons);
  await page.evaluate(() => window.core.dispatch(
    { action: 'Ctx', args: { action: 'Authenticate', args: { type: 'LoginWithToken', token: 'dpad-test-token' } } },
    'ctx'
  ));
  await page.waitForFunction(() => location.hash.indexOf('#/home') === 0, null, { timeout: 15000 });
  // Two catalog rows rendered, and one item focused.
  await page.waitForFunction(
    () => !!document.querySelector('[focused="true"]') &&
      Array.from(document.querySelectorAll('[nav-area]')).filter((a) => a.querySelectorAll('[nav-id],[focused]').length > 3).length >= 2,
    null,
    { timeout: 20000 }
  );
}

/** Where the focus marker is: its row, its index in the row, and whether it sits in the navbar. */
function focusInfo(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[focused="true"]');
    if (!el) return null;
    const area = el.closest('[nav-area]');
    // The home rows scroll under a fixed focus position, so identify the
    // focused item by row (its nav-area) and index within the row.
    const areas = Array.from(document.querySelectorAll('[nav-area]'));
    const items = area ? Array.from(area.querySelectorAll('[nav-id],[focused]')) : [];
    return {
      row: areas.indexOf(area),
      col: items.indexOf(el),
      navbar: !!(area && /navbar/i.test(String(area.className))),
    };
  });
}

async function press(page, key) {
  await page.keyboard.press(key);
  await page.waitForTimeout(450);
  return focusInfo(page);
}

test('D-pad left from the home rows reaches the navbar, right comes back', async ({ page }) => {
  await bootHome(page);
  let f = await focusInfo(page);
  for (let i = 0; i < 4 && f && !f.navbar; i++) f = await press(page, 'ArrowLeft');
  expect(f && f.navbar, 'focus should be in the navbar').toBe(true);
  f = await press(page, 'ArrowRight');
  expect(f && f.navbar, 'right should leave the navbar').toBe(false);
});

test('D-pad right/down/up move to the neighbour in that direction', async ({ page }) => {
  await bootHome(page);
  const start = await focusInfo(page);
  expect(start).not.toBeNull();

  const right = await press(page, 'ArrowRight');
  expect(right, 'right moves one item along the same row').toEqual({ row: start.row, col: start.col + 1, navbar: false });

  const down = await press(page, 'ArrowDown');
  expect(down.navbar).toBe(false);
  expect(down.row, 'down moves to the next row').toBe(right.row + 1);

  const up = await press(page, 'ArrowUp');
  expect(up.row, 'up returns to the row above').toBe(right.row);

  const left = await press(page, 'ArrowLeft');
  expect(left.row, 'left stays in the row while items remain to the left').toBe(up.row);
  expect(left.col).toBe(up.col - 1);
});
