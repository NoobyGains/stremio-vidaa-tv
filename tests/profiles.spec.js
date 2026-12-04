// @ts-check
// Profiles (patches/head/library/profiles.js): the "Who's watching?" picker,
// adding and removing profiles. Seam: the REAL modern engine against a
// route-mocked api.strem.io that keeps a small profile table, so the engine's
// own SwitchProfile / CreateProfile / DeleteProfile actions and their API
// calls run for real. Request and response shapes follow stremio-core's
// source. What only a real account can confirm: Stremio's server behaviour
// (limits, PIN checks, what a refused request says).
const { test, expect } = require('@playwright/test');
const { bootHome, HOME_USER } = require('./helpers');

test.setTimeout(90000);

/** A fake account server: an owner and a PIN-protected "Kid" profile. */
function account() {
  const profiles = { 'u-owner': { name: 'Dad' }, 'u-kid': { name: 'Kid', hasPin: true } };
  const calls = [];
  let next = 1;
  let refuseCreate = null;
  const user = (id) => ({
    ...HOME_USER, _id: id, parent_id: id === 'u-owner' ? null : 'u-owner',
    premiumPrefs: { userProfiles: profiles },
    features: { profiles: 5, catalogWeights: false, streamPresets: false, downloads: false },
  });
  const keys = { 'owner-key': 'u-owner' };
  return {
    calls,
    profiles,
    refuseCreateWith(message) { refuseCreate = message; },
    api(method, body) {
      calls.push([method, body]);
      if (method === 'loginWithToken') return { result: { authKey: 'owner-key', user: user('u-owner') } };
      if (method === 'getUser') return { result: user(keys[body.authKey] || 'u-owner') };
      if (method === 'premiumPrefs/getProfilesAddons') return { result: { profiles: {} } };
      if (method === 'premiumPrefs/authenticateProfile') {
        if (profiles[body.profileId].hasPin && body.pin !== '4321') return { error: { message: 'Invalid PIN', code: 2 } };
        keys['key-' + body.profileId] = body.profileId;
        return { result: { authKey: 'key-' + body.profileId, user: user(body.profileId) } };
      }
      if (method === 'premiumPrefs/createProfile') {
        if (refuseCreate) return { error: { message: refuseCreate, code: 9 } };
        profiles['u-new' + next++] = { name: body.name, hasPin: !!body.pin };
        return { result: { success: true } };
      }
      if (method === 'premiumPrefs/deleteProfile') {
        delete profiles[body.profileId];
        return { result: { success: true } };
      }
      return undefined;
    },
  };
}

const tiles = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#vidaa-profiles [data-profile]'))
  .map((b) => b.textContent));
const currentUser = (page) => page.evaluate(async () => (await window.core.getState('ctx')).profile.auth.user._id);
/** Open the picker once the engine has the account's profiles. */
async function openPicker(page, count) {
  await page.waitForFunction(async (n) => ((await window.core.getState('ctx')).userProfiles || []).length === n, count, { timeout: 15000 });
  await page.evaluate(() => window.__vidaaProfiles.open());
  await expect(page.locator('#vidaa-profiles')).toBeVisible();
}
async function type(page, digits) {
  for (const d of digits) await page.keyboard.press(d);
}

test('the picker lists the account\'s profiles and marks who is watching', async ({ page }) => {
  const acct = account();
  await bootHome(page, { api: acct.api });
  await openPicker(page, 2);
  await expect(page.locator('#vidaa-profiles')).toBeVisible();
  expect(await tiles(page)).toEqual(['DadWatching now · Owner', 'KidPIN']);
  // The owner can manage profiles.
  await expect(page.locator('#vidaa-profile-add')).toBeVisible();
  await expect(page.locator('#vidaa-profile-remove')).toBeVisible();
});

test('switching to a PIN profile asks for the PIN; Stremio checks it', async ({ page }) => {
  const acct = account();
  await bootHome(page, { api: acct.api });
  await openPicker(page, 2);
  await page.click('#vidaa-profiles [data-profile="u-kid"]');
  await expect(page.locator('#vidaa-app-lock')).toBeVisible();

  // A wrong PIN is refused by the server; the picker comes back.
  await type(page, '0000');
  await expect(page.getByText('Could not switch', { exact: false })).toBeVisible();
  await expect(page.locator('#vidaa-profiles')).toBeVisible();
  expect(await currentUser(page)).toBe('u-owner');

  await page.click('#vidaa-profiles [data-profile="u-kid"]');
  await type(page, '4321');
  await expect(page.getByText('Watching as Kid')).toBeVisible();
  await expect(page.locator('#vidaa-profiles')).toHaveCount(0);
  expect(await currentUser(page)).toBe('u-kid');
  const auth = acct.calls.filter(([m]) => m === 'premiumPrefs/authenticateProfile').map(([, b]) => [b.authKey, b.profileId, b.pin]);
  expect(auth).toEqual([['owner-key', 'u-kid', '0000'], ['owner-key', 'u-kid', '4321']]);

  // A profile cannot add or remove profiles.
  await page.evaluate(() => window.__vidaaProfiles.open());
  await expect(page.locator('#vidaa-profiles')).toBeVisible();
  await expect(page.locator('#vidaa-profile-add')).toHaveCount(0);
  expect(await tiles(page)).toEqual(['DadOwner', 'KidWatching now · PIN']);
});

test('the owner adds a profile and removes one', async ({ page }) => {
  const acct = account();
  await bootHome(page, { api: acct.api });
  await openPicker(page, 2);
  await page.click('#vidaa-profile-add');
  await page.fill('#vidaa-profile-name', 'Gran');
  await page.click('#vidaa-profile-create');
  await expect(page.getByText('Profile “Gran” added')).toBeVisible({ timeout: 15000 });
  const creates = acct.calls.filter(([m]) => m === 'premiumPrefs/createProfile');
  expect(creates).toHaveLength(1);
  await expect(page.locator('#vidaa-profiles [data-profile="u-new1"]')).toBeVisible();
  const create = creates[0][1];
  expect(create).toMatchObject({ authKey: 'owner-key', name: 'Gran', cloneAddons: true, pin: null });

  await page.click('#vidaa-profile-remove');
  const row = page.locator('[data-profile-remove="u-new1"]');
  await row.click();
  await expect(row).toHaveText('Select again to remove Gran');
  expect(acct.calls.filter(([m]) => m === 'premiumPrefs/deleteProfile')).toHaveLength(0);
  await row.click();
  await expect(page.getByText('Profile “Gran” removed')).toBeVisible({ timeout: 15000 });
  expect(await tiles(page)).toEqual(['DadWatching now · Owner', 'KidPIN']);
});

test('a refusal from Stremio is shown as it comes, and nothing is added', async ({ page }) => {
  const acct = account();
  acct.refuseCreateWith('Profile limit reached for this account');
  await bootHome(page, { api: acct.api });
  await openPicker(page, 2);
  await page.click('#vidaa-profile-add');
  await page.fill('#vidaa-profile-name', 'Extra');
  await page.click('#vidaa-profile-create');
  await expect(page.getByText('Profile limit reached for this account', { exact: false })).toBeVisible({ timeout: 15000 });
  expect(Object.keys(acct.profiles)).toEqual(['u-owner', 'u-kid']);
});

test('an account without profiles sees an empty picker; "ask at start" is off by default', async ({ page }) => {
  await bootHome(page);
  await page.waitForTimeout(2500);
  await expect(page.locator('#vidaa-profiles')).toHaveCount(0);
  await page.evaluate(() => window.__vidaaProfiles.open());
  await expect(page.getByText('This account has no profiles yet.')).toBeVisible();
  expect(await tiles(page)).toEqual([]);
});
