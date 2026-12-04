// @ts-check
// Self-hosting hardening (ideas from caladodani's fork):
//   - the TV's trusted domain is the host the app is served from, never a
//     fixed third-party one;
//   - a build made with VIDAA_URL_SETTINGS=off ignores URL parameters that
//     change settings (?server=, ?cfg=, ?sysfont=, ?nozoom=).
// The build stamps window.__BUILD_URL_SETTINGS__ ('on' | 'off') into the
// page; the "off" build is simulated here by pinning that global before the
// page scripts run, which is what the stamp does.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

// ?cfg= is the config-backup link format: base64 of the settings JSON.
const CFG = encodeURIComponent(Buffer.from(JSON.stringify({ stremio_quiet_player: 'true' })).toString('base64'));
const URL_WITH_SETTINGS = '/?server=http://10.9.8.7:11470&sysfont=1&nozoom=1&cfg=' + CFG;

const pinOff = () => {
  Object.defineProperty(window, '__BUILD_URL_SETTINGS__', { get: () => 'off', set: () => {} });
};

const readSettings = (page) => page.evaluate(() => ({
  server: window.__STREMIO_SERVER_URL__,
  storedServer: localStorage.getItem('stremio_server_url'),
  sysfont: localStorage.getItem('stremio_system_font'),
  quiet: localStorage.getItem('stremio_quiet_player'),
}));

test('default build: URL parameters still set the server, font and imported config', async ({ page }) => {
  await bootApp(page, { core: 'none', url: URL_WITH_SETTINGS });
  expect(await page.evaluate(() => window.__vidaaRuntime.urlSettings())).toBe(true);
  expect(await readSettings(page)).toEqual({
    server: 'http://10.9.8.7:11470',
    storedServer: 'http://10.9.8.7:11470',
    sysfont: 'true',
    quiet: 'true',
  });
  await expect.poll(() => page.evaluate(() => window.__get720pMode()), { timeout: 8000 }).toBe('off');
});

test('VIDAA_URL_SETTINGS=off build: the same link changes nothing', async ({ page }) => {
  await bootApp(page, { core: 'none', url: URL_WITH_SETTINGS, init: [pinOff] });
  expect(await page.evaluate(() => window.__vidaaRuntime.urlSettings())).toBe(false);
  expect(await readSettings(page)).toEqual({
    server: 'http://127.0.0.1:11470',
    storedServer: null,
    sysfont: null,
    quiet: null,
  });
  // The zoom detection runs ~2 s after load; ?nozoom=1 must not have forced it off.
  await page.waitForFunction(() => document.body.getAttribute('data-vidaa-ui-zoom') !== null, null, { timeout: 8000 });
  expect(await page.evaluate(() => window.__get720pMode())).toBe('auto');
});

test('the TV trusted domain is the host the app is served from', async ({ page }) => {
  await bootApp(page, {
    core: 'none',
    init: [() => {
      window.__trusted = [];
      window.Hisense_GetOSVersion = () => 'U9';
      window.Hisense_GetInsecureDomain = () => [];
      window.Hisense_AddInsecureDomain = (d) => { window.__trusted.push(d); return 0; };
    }],
  });
  expect(await page.evaluate(() => window.__trusted)).toEqual(['localhost']);
});
