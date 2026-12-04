// @ts-check
// Manage Addons (patches/head/library/addon-manager.js): list, install from a
// manifest URL, remove. Seam: the REAL engine, signed in against a mocked
// api.strem.io, with a mocked addon host; installs and removals go through
// the engine's own Ctx InstallAddon / UninstallAddon. Assertions are on the
// rendered manager and on the engine's addon list.
const { test, expect } = require('@playwright/test');
const { bootApp, bootHome } = require('./helpers');

test.setTimeout(90000);

const MANIFEST = {
  id: 'org.test.addon', name: 'Test Addon', version: '1.2.3', description: 'A test addon',
  resources: ['stream'], types: ['movie'], catalogs: [], idPrefixes: ['tt'],
};
const other = (url) => {
  if (url.hostname === 'addon.test' && url.pathname === '/manifest.json') return MANIFEST;
  if (url.hostname === 'notaddon.test') return { hello: 'world' };
  return undefined;
};
const installed = (page) => page.evaluate(async () => (await window.core.getState('ctx')).profile.addons.map((a) => a.manifest.id));
const rows = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#vidaa-addon-manager [data-addon]')).map((r) => r.getAttribute('data-addon')));

test('address clean-up: stremio:// links, bare hosts and missing file names', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(() => {
    const f = window.__vidaaAddonManager.manifestUrl;
    return [f('stremio://addon.test/manifest.json'), f('addon.test/abc'), f(' https://addon.test/x/manifest.json?a=1 '), f(''), f('not an address')];
  });
  expect(r).toEqual(['https://addon.test/manifest.json', 'https://addon.test/abc/manifest.json', 'https://addon.test/x/manifest.json?a=1', null, null]);
});

test('lists the installed addons; built-in ones have no Remove button', async ({ page }) => {
  await bootHome(page, { other });
  await page.evaluate(() => window.__vidaaAddonManager.open());
  await expect(page.locator('#vidaa-addon-manager')).toBeVisible();
  expect(await rows(page)).toEqual(await installed(page));
  const cinemeta = page.locator('[data-addon="com.linvo.cinemeta"]');
  await expect(cinemeta).toContainText('Built in');
  await expect(cinemeta.locator('button')).toHaveCount(0);
  await expect(page.locator('[data-addon="org.stremio.watchhub"] button')).toHaveText('Remove');
});

test('installs an addon from its address, then removes it after a second press', async ({ page }) => {
  await bootHome(page, { other });
  await page.evaluate(() => window.__vidaaAddonManager.open());
  await page.fill('#vidaa-addon-url', 'stremio://addon.test/manifest.json');
  await page.click('#vidaa-addon-install');
  await expect(page.getByText('“Test Addon” installed')).toBeVisible({ timeout: 15000 });
  expect(await installed(page)).toContain('org.test.addon');
  const row = page.locator('[data-addon="org.test.addon"]');
  await expect(row).toContainText('Test Addon  1.2.3');

  await row.locator('button').click();
  await expect(row.locator('button')).toHaveText('Select again to remove');
  expect(await installed(page)).toContain('org.test.addon');
  await row.locator('button').click();
  await expect(page.getByText('“Test Addon” removed')).toBeVisible({ timeout: 15000 });
  expect(await installed(page)).not.toContain('org.test.addon');
  await expect(page.locator('[data-addon="org.test.addon"]')).toHaveCount(0);
});

test('an address that is not an addon, or does not answer, installs nothing', async ({ page }) => {
  await bootHome(page, { other });
  const before = await installed(page);
  await page.evaluate(() => window.__vidaaAddonManager.open());
  await page.fill('#vidaa-addon-url', 'https://notaddon.test/manifest.json');
  await page.click('#vidaa-addon-install');
  await expect(page.getByText('That address is not a Stremio addon', { exact: false })).toBeVisible({ timeout: 15000 });
  await page.fill('#vidaa-addon-url', 'https://gone.test/manifest.json');
  await page.click('#vidaa-addon-install');
  await expect(page.getByText('Could not install', { exact: false }).last()).toBeVisible({ timeout: 15000 });
  expect(await installed(page)).toEqual(before);
});

test('the Addons screen has a Manage addons button that opens the manager', async ({ page }) => {
  await bootHome(page, { other });
  await page.evaluate(() => { window.location.hash = '#/addons'; });
  const button = page.getByText('Manage addons', { exact: true });
  await expect(button).toBeVisible({ timeout: 15000 });
  await button.click();
  await expect(page.locator('#vidaa-addon-manager')).toBeVisible();
});
