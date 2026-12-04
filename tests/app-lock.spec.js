// @ts-check
// App Lock (patches/head/platform/app-lock.js): a 4-digit PIN asked at start
// and after an idle period. Assertions are on the rendered lock screen and on
// whether keys reach the app underneath.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

const lockOpen = (page) => page.evaluate(() => !!document.getElementById('vidaa-app-lock'));
const title = (page) => page.evaluate(() => {
  const el = document.getElementById('vidaa-app-lock');
  return el ? el.firstChild.textContent : null;
});
async function type(page, digits) {
  for (const d of digits) await page.keyboard.press(d);
}
/** Set PIN 1234 through the settings flow and return the stored value. */
async function setPin(page) {
  await page.evaluate(() => window.__vidaaAppLock.setPin());
  await type(page, '1234');
  expect(await title(page)).toBe('Enter the PIN again');
  await type(page, '1234');
  expect(await lockOpen(page)).toBe(false);
  return page.evaluate(() => localStorage.getItem('stremio_app_lock_pin'));
}

test('off by default: no lock screen, and Settings has the two rows', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  expect(await lockOpen(page)).toBe(false);
  const rows = await page.evaluate(() => (window.__vidaaSettingsItems || [])
    .filter((i) => i.id.indexOf('app-lock') === 0)
    .map((i) => [i.id, typeof i.label === 'function' ? i.label() : i.getLabel()]));
  expect(rows).toEqual([
    ['app-lock-pin', 'App Lock: Off (select to set a PIN)'],
    ['app-lock-timeout', 'Ask for PIN: At start only'],
  ]);
});

test('setting a PIN needs it twice, stores no plain PIN, and a mismatch starts over', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  await page.evaluate(() => window.__vidaaAppLock.setPin());
  await type(page, '1234');
  await type(page, '9999');
  expect(await title(page)).toBe('Choose a 4-digit PIN');
  expect(await page.evaluate(() => window.__vidaaAppLock.hasPin())).toBe(false);
  await page.keyboard.press('Escape'); // Back on an empty entry cancels
  expect(await lockOpen(page)).toBe(false);

  const stored = await setPin(page);
  expect(stored).toMatch(/^v1:[0-9a-z]+:[0-9a-f]+$/);
  expect(stored).not.toContain('1234');
});

test('with a PIN the app starts locked, keys do not reach it, and only the right PIN opens it', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  const stored = await setPin(page);
  await bootApp(page, { core: 'mock', localStorage: { stremio_app_lock_pin: stored } });
  expect(await title(page)).toBe('Enter PIN');

  // A key pressed on the lock screen is not seen by the app.
  await page.evaluate(() => {
    window.__seen = 0;
    document.addEventListener('keydown', () => { window.__seen++; }, true);
  });
  await page.keyboard.press('ArrowDown');
  await type(page, '0000');
  expect(await page.evaluate(() => window.__seen)).toBe(0);
  expect(await lockOpen(page)).toBe(true);
  await expect(page.getByText('Wrong PIN')).toBeVisible();

  await type(page, '1234');
  expect(await lockOpen(page)).toBe(false);
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => window.__seen)).toBe(1);
});

test('the keypad works with the D-pad alone', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  const stored = await setPin(page);
  await bootApp(page, { core: 'mock', localStorage: { stremio_app_lock_pin: stored } });
  // Selection starts on 5. Enter 1, 2, 3, 4 by moving.
  const go = async (...keys) => { for (const k of keys) await page.keyboard.press(k); };
  await go('ArrowUp', 'ArrowLeft', 'Enter');            // 1
  await go('ArrowRight', 'Enter');                      // 2
  await go('ArrowRight', 'Enter');                      // 3
  await go('ArrowDown', 'ArrowLeft', 'ArrowLeft', 'Enter'); // 4
  expect(await lockOpen(page)).toBe(false);
});

test('idle timeout: locks after the chosen time, but not at "start only" and not in the player', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  const stored = await setPin(page);

  // "At start only": an hour idle does not lock.
  await page.evaluate(() => window.__vidaaAppLock._idle(60 * 60000));
  expect(await lockOpen(page)).toBe(false);

  await page.evaluate(() => localStorage.setItem('stremio_app_lock_timeout', '15'));
  await page.evaluate(() => window.__vidaaAppLock._idle(14 * 60000));
  expect(await lockOpen(page)).toBe(false);
  await page.evaluate(() => window.__vidaaAppLock._idle(15 * 60000));
  expect(await title(page)).toBe('Enter PIN');
  await type(page, '1234');
  expect(await lockOpen(page)).toBe(false);

  await bootApp(page, { core: 'mock', url: '/#/player/test-stream', localStorage: { stremio_app_lock_pin: stored, stremio_app_lock_timeout: '15' } });
  await type(page, '1234');
  await page.evaluate(() => window.__vidaaAppLock._idle(60 * 60000));
  expect(await lockOpen(page)).toBe(false);
});

test('turning it off needs the current PIN; Forgot asks twice, then clears the app data', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  await setPin(page);
  await page.evaluate(() => window.__vidaaAppLock.removePin());
  await type(page, '0000');
  expect(await page.evaluate(() => window.__vidaaAppLock.hasPin())).toBe(true);
  await type(page, '1234');
  expect(await page.evaluate(() => window.__vidaaAppLock.hasPin())).toBe(false);

  const stored = await setPin(page);
  await bootApp(page, { core: 'mock', localStorage: { stremio_app_lock_pin: stored, some_other_key: 'x' } });
  await page.click('#vidaa-app-lock [data-cell="forgot"]');
  await expect(page.getByText('Select Forgot again to confirm', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('stremio_app_lock_pin'))).toBe(stored);
  // The page reloads with the seed script re-applied, so check the clear itself.
  const cleared = await page.evaluate(() => {
    let n = -1;
    const orig = Storage.prototype.clear;
    Storage.prototype.clear = function() { n = 0; };
    window.location.reload = () => {};
    try { document.querySelector('#vidaa-app-lock [data-cell="forgot"]').click(); } catch (e) {}
    Storage.prototype.clear = orig;
    return n;
  });
  expect(cleared).toBe(0);
});
