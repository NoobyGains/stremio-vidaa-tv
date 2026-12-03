// @ts-check
// Issue #38 — on a VIDAA U9 TV the search screen ran the search after every
// typed character, so the user could not keep typing.
//
// Root cause (reproduced here): three overlapping "mirror the input into the
// query" layers applied the value at once (~100 ms). The first character
// became the query, the result rows mounted with autoFocus, spatial
// navigation blurred the <input>, and the TV's on-screen keyboard (OSK)
// closed. Each character also pushed ~7 history entries.
// The fix (patches/head/platform/keyboard-fix.js + the TextField/search chunk
// seams): ONE owner delivers a field's value — immediately on Enter/Select/
// change/blur, after a quiet pause for typing in the focused field — and the
// result rows do not auto-focus while the field holds user-typed text.
//
// Seam: the REAL core and the REAL search route. Theater guards #/search
// behind sign-in, and the app keeps its own core reference (a window.core
// mock never renders routes), so bootSignedIn() signs the real engine in with
// its own LoginWithToken action against a route-mocked api.strem.io, and
// serves Cinemeta catalog responses so result rows actually render (that is
// what stole the focus). Assertions are on location.hash, history.length,
// document.activeElement and rendered DOM — not on built artifacts.
//
// Three keyboard behaviours are simulated:
//   (a)  OSK that writes input.value with NO events (the native setter,
//        captured before the patch layer loads) — the reported case;
//   (a') OSK that writes through the JS value setter (patched to fire `input`);
//   (b)  a normal keyboard (real key events) + Enter;
//   (c)  value set once, then blur.
// What only a real TV can confirm: whether a given VIDAA firmware's OSK keeps
// DOM focus on the <input> while it is open (the guard keys on
// document.activeElement) — see the lane report.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

test.setTimeout(90000);

const USER = {
  _id: 'u-search-test',
  email: 'search-test@example.com',
  fbId: null,
  avatar: null,
  lastModified: '2026-01-01T00:00:00.000Z',
  dateRegistered: '2026-01-01T00:00:00.000Z',
  premium_expire: null,
  parent_id: null,
  gdpr_consent: { tos: true, privacy: true, marketing: false, from: 'web' },
};

// Longest gap between two typed characters in these tests. The owner's quiet
// pause (TYPING_QUIET_MS) must be longer than this, or a slow typist would
// get the search mid-word again.
const MAX_CHAR_GAP_MS = 800;
const CHAR_GAPS = [300, 550, MAX_CHAR_GAP_MS];
// Generous upper bound for "applied after the pause" (quiet pause + poll).
const APPLY_AFTER_PAUSE_TIMEOUT = 6000;

/**
 * Boot the real app, sign the real core in (mocked API), open #/search and
 * wait until the search field has focus. Returns { catalogRequests }.
 */
async function bootSignedIn(page) {
  const json = (body) => ({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(body),
  });
  const state = { addons: [], catalogRequests: /** @type {string[]} */ ([]) };

  // The true native value setter, captured before the patch layer replaces
  // it: writes through it fire no events (the event-less OSK).
  await page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    window.__nativeValueSet = d && d.set;
  });

  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'api.strem.io') {
        const method = url.pathname.split('/api/')[1] || '';
        let result = { success: true };
        if (method === 'loginWithToken') result = { authKey: 'search-test-key', user: USER };
        else if (method === 'getUser') result = USER;
        else if (method === 'addonCollectionGet') result = { addons: state.addons, lastModified: USER.lastModified };
        else if (method === 'datastoreGet' || method === 'datastoreMeta') result = [];
        await route.fulfill(json({ result }));
        return;
      }
      if (url.hostname === 'v3-cinemeta.strem.io') {
        state.catalogRequests.push(decodeURIComponent(url.pathname));
        await route.fulfill(json({
          metas: [
            { id: 'tt0000001', type: 'movie', name: 'Mock Result One' },
            { id: 'tt0000002', type: 'movie', name: 'Mock Result Two' },
          ],
        }));
        return;
      }
      await route.abort();
    }
  );

  await bootApp(page, { core: 'real', url: '/' });
  // Serve the profile's own default addons back as the account's collection.
  state.addons = await page.evaluate(async () => (await window.core.getState('ctx')).profile.addons);
  await page.evaluate(() => window.core.dispatch(
    { action: 'Ctx', args: { action: 'Authenticate', args: { type: 'LoginWithToken', token: 'search-test-token' } } },
    'ctx'
  ));
  // The login route leaves for #/home once the core reports the session.
  await page.waitForFunction(() => location.hash.indexOf('#/home') === 0, null, { timeout: 15000 });
  await page.evaluate(() => { location.hash = '#/search'; });
  await page.waitForFunction(
    () => !!document.activeElement && document.activeElement.tagName === 'INPUT',
    null,
    { timeout: 10000 }
  );
  return state;
}

/** The query the app holds (the search route's ?query= param), or ''. */
function appliedQuery(page) {
  return page.evaluate(() => {
    const h = location.hash;
    const i = h.indexOf('?');
    return i === -1 ? '' : (new URLSearchParams(h.slice(i + 1)).get('query') || '');
  });
}

function fieldState(page) {
  return page.evaluate(() => {
    const input = document.querySelector('input');
    return {
      focused: !!input && document.activeElement === input,
      value: input ? input.value : null,
      historyLength: history.length,
    };
  });
}

/**
 * Type `text` one character at a time (from `startIndex`) with
 * `write(prefix)`, 300–800 ms apart. After each character the field must
 * still have focus and hold the whole typed prefix. Returns the query the
 * app held after each character.
 */
async function typeSlowly(page, text, write, startIndex = 1) {
  const applied = [];
  for (let i = startIndex; i <= text.length; i++) {
    const prefix = text.slice(0, i);
    await write(prefix);
    await page.waitForTimeout(CHAR_GAPS[i % CHAR_GAPS.length]);
    const s = await fieldState(page);
    expect(s.focused, `field lost focus after typing "${prefix}"`).toBe(true);
    expect(s.value).toBe(prefix);
    applied.push(await appliedQuery(page));
  }
  return applied;
}

const writeNative = (page) => (v) =>
  page.evaluate((val) => { window.__nativeValueSet.call(document.querySelector('input'), val); }, v);
const writeViaSetter = (page) => (v) =>
  page.evaluate((val) => { document.querySelector('input').value = val; }, v);

const posterCount = (page) => page.locator('[nav-id][class*="poster"]').count();

test.describe('#38 search typing on the TV keyboard (real core, signed in)', () => {
  test('(a) event-less OSK: no search per character, focus + text kept, applied after the pause, results do not steal focus', async ({ page }) => {
    const net = await bootSignedIn(page);
    const before = await fieldState(page);

    const write = writeNative(page);
    // Not applied per character (this is the reported symptom) ...
    expect(await typeSlowly(page, 'star', write)).toEqual(['', '', '', '']);
    expect(net.catalogRequests.filter((p) => p.indexOf('search=') !== -1)).toEqual([]);

    // ... but applied once the typing pauses.
    await page.waitForFunction(() => location.hash.indexOf('query=star') !== -1, null, { timeout: APPLY_AFTER_PAUSE_TIMEOUT });
    expect(await appliedQuery(page)).toBe('star');

    // Result rows render — and must NOT pull focus out of the field.
    await expect.poll(() => posterCount(page), { timeout: 10000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    let s = await fieldState(page);
    expect(s.focused).toBe(true);
    expect(s.value).toBe('star');
    // One history entry for the whole typing session so far.
    expect(s.historyLength).toBe(before.historyLength + 1);

    // The user keeps typing with results on screen.
    const appliedWhileRefining = await typeSlowly(page, 'star wars', write, 'star'.length + 1);
    expect(Array.from(new Set(appliedWhileRefining))).toEqual(['star']);
    await page.waitForFunction(() => location.hash.indexOf('query=star+wars') !== -1, null, { timeout: APPLY_AFTER_PAUSE_TIMEOUT });
    await expect.poll(() => posterCount(page), { timeout: 10000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    s = await fieldState(page);
    expect(s.focused).toBe(true);
    expect(s.value).toBe('star wars');
    // Same session: the refined query replaced the entry instead of pushing.
    expect(s.historyLength).toBe(before.historyLength + 1);

    // Only the paused values were searched — never a partial word.
    const searched = net.catalogRequests.filter((p) => p.indexOf('search=') !== -1)
      .map((p) => p.replace(/^.*search=/, '').replace(/\.json$/, ''));
    expect(Array.from(new Set(searched)).sort()).toEqual(['star', 'star wars']);

    // Back leaves the typing session in one step (empty search page).
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => location.hash === '#/search', null, { timeout: 5000 });
  });

  test("(a') OSK writing through the JS value setter: same contract", async ({ page }) => {
    await bootSignedIn(page);
    expect(await typeSlowly(page, 'dune', writeViaSetter(page))).toEqual(['', '', '', '']);
    await page.waitForFunction(() => location.hash.indexOf('query=dune') !== -1, null, { timeout: APPLY_AFTER_PAUSE_TIMEOUT });
    await expect.poll(() => posterCount(page), { timeout: 10000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const s = await fieldState(page);
    expect(s.focused).toBe(true);
    expect(s.value).toBe('dune');
  });

  test('(b) normal keyboard + Enter: applied immediately on Enter, exactly once', async ({ page }) => {
    await bootSignedIn(page);
    const before = await fieldState(page);
    await page.keyboard.type('matrix', { delay: 40 });
    // Typing alone (well under the pause) has not run the search.
    expect(await appliedQuery(page)).toBe('');
    await page.keyboard.press('Enter');
    // Enter applies at once — far sooner than the typing pause.
    await page.waitForFunction(() => location.hash.indexOf('query=matrix') !== -1, null, { timeout: 400 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const s = await fieldState(page);
    expect(s.value).toBe('matrix');
    // Enter twice + the native `change` = still one history entry.
    expect(s.historyLength).toBe(before.historyLength + 1);
  });

  // Hedge for firmwares whose OSK also forwards each OK press to the page as
  // an Enter keydown: Enter is a real submit signal, so each one may run the
  // search — but the field must keep focus (the keyboard stays up), the text
  // stays whole, and the session still costs one history entry.
  test('(d) OSK that sends Enter with every key: field keeps focus, one history entry, D-pad Down reaches results', async ({ page }) => {
    await bootSignedIn(page);
    const before = await fieldState(page);
    const write = writeNative(page);
    const enterEachKey = async (prefix) => {
      await write(prefix);
      await page.evaluate(() => {
        document.querySelector('input').dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true })
        );
      });
    };
    const applied = await typeSlowly(page, 'heat', enterEachKey);
    expect(applied).toEqual(['h', 'he', 'hea', 'heat']);
    await expect.poll(() => posterCount(page), { timeout: 10000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const s = await fieldState(page);
    expect(s.focused).toBe(true);
    expect(s.value).toBe('heat');
    expect(s.historyLength).toBe(before.historyLength + 1);

    // The guard never traps the user: D-pad Down moves into the results.
    await page.keyboard.press('ArrowDown');
    await expect.poll(
      () => page.evaluate(() => {
        const f = document.querySelector('[focused="true"]');
        return f ? f.tagName : null;
      }),
      { timeout: 3000 }
    ).toBe('DIV');
    expect((await fieldState(page)).focused).toBe(false);
  });

  test('(c) value set once, then blur: applied on blur', async ({ page }) => {
    await bootSignedIn(page);
    const result = await page.evaluate(() => {
      const input = document.querySelector('input');
      window.__nativeValueSet.call(input, 'alien');
      const beforeBlur = location.hash;
      input.blur();
      return { beforeBlur, afterBlur: location.hash };
    });
    expect(result.beforeBlur).toBe('#/search');
    expect(result.afterBlur).toBe('#/search?query=alien');
  });

  test('returning to search with a query (no typing) still lands on the results, as upstream', async ({ page }) => {
    await bootSignedIn(page);
    await page.evaluate(() => { location.hash = '#/home'; });
    await page.waitForFunction(() => location.hash === '#/home', null, { timeout: 5000 });
    await page.evaluate(() => { location.hash = '#/search?query=matrix'; });
    await expect.poll(() => posterCount(page), { timeout: 10000 }).toBeGreaterThan(0);
    // The guard is for typing only: the first result row takes focus.
    await expect.poll(
      () => page.evaluate(() => {
        const f = document.querySelector('[focused="true"]');
        return f ? f.tagName : null;
      }),
      { timeout: 5000 }
    ).toBe('DIV');
    const s = await fieldState(page);
    expect(s.focused).toBe(false);
    expect(s.value).toBe('matrix');
  });
});

// ── the other TextField consumer: Settings > Server > Edit URL ──────────
// The dialog keeps a local value (onChange only) and reads it when Confirm is
// pressed (patches/chunk-edits/settings.chunk.js.json), so the typed URL must
// be delivered by the time the user has moved off the field — well inside
// the typing pause.
test.describe('shared TextField: server URL dialog (real settings route)', () => {
  test('URL typed on an event-less OSK is saved by Confirm right after leaving the field', async ({ page }) => {
    await bootSignedIn(page);
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.getByText('Server', { exact: true }).click();
    await page.getByText('http://127.0.0.1:11470/').click();
    await page.getByText('Edit URL').click();
    await page.waitForFunction(
      () => !!document.activeElement && document.activeElement.tagName === 'INPUT',
      null,
      { timeout: 5000 }
    );
    await page.evaluate(() => {
      window.__nativeValueSet.call(document.querySelector('input'), 'http://10.9.8.7:11470');
    });
    // D-pad Down leaves the field at once (no pause): the blur delivers it.
    await page.keyboard.press('ArrowDown');
    expect((await fieldState(page)).focused).toBe(false);
    // OK on Confirm: the spatial-nav 'press' event, exactly as the OK key
    // dispatches it (headless D-pad geometry inside this modal is not what
    // this test is about).
    await page.evaluate(() => {
      const confirm = Array.from(document.querySelectorAll('[nav-id]'))
        .find((n) => (n.textContent || '').trim() === 'Confirm');
      confirm.dispatchEvent(new Event('press', { bubbles: true }));
    });
    await expect.poll(
      () => page.evaluate(async () => (await window.core.getState('ctx')).profile.settings.streamingServerUrl),
      { timeout: 5000 }
    ).toMatch(/^http:\/\/10\.9\.8\.7:11470\/?$/);
  });
});

// ── the owner's contract, at its interface (no core needed) ─────────────
// The server-URL dialog (settings chunk edit) consumes the same TextField
// with onChange only and reads the value when Confirm is pressed, so these
// pin the paths it depends on. core:'mock' keeps the app on its loading
// screen (it never renders a route), so nothing else moves focus mid-test.
test.describe('keyboard-fix owner: window.__vidaaBindTextField', () => {
  test('an unfocused programmatic fill (Auto-Detect) is delivered at once; app writes are never echoed', async ({ page }) => {
    await bootApp(page, { core: 'mock', mockCore: {} });
    const calls = await page.evaluate(() => {
      const calls = [];
      const input = document.createElement('input');
      input.type = 'text';
      document.body.appendChild(input);
      window.__vidaaBindTextField(input, { onChange: (v, replace) => calls.push([v, !!replace]) });
      input.__vidaaSetFromApp('http://127.0.0.1:11470');   // the app's own value
      input.value = 'http://192.168.1.20:11470';            // Auto-Detect's fill
      return calls;
    });
    expect(calls).toEqual([['http://192.168.1.20:11470', false]]);
  });

  test('focused typing waits for blur/pause, is delivered once, and replaces within a focus session', async ({ page }) => {
    await bootApp(page, { core: 'mock', mockCore: {} });
    const out = await page.evaluate(async () => {
      const calls = [];
      const input = document.createElement('input');
      input.type = 'text';
      document.body.appendChild(input);
      window.__vidaaBindTextField(input, { onChange: (v, replace) => calls.push([v, !!replace]) });
      input.focus();
      input.value = 'http://10.0.0.5';
      await new Promise((r) => setTimeout(r, 400));
      const whileTyping = calls.length;
      const guardWhileTyping = window.__vidaaKeepTypingFocus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 }));
      input.value = 'http://10.0.0.5:11470';
      input.blur();
      const guardAfterBlur = window.__vidaaKeepTypingFocus();
      return { whileTyping, guardWhileTyping, guardAfterBlur, calls };
    });
    expect(out.whileTyping).toBe(0);
    expect(out.guardWhileTyping).toBe(true);
    expect(out.guardAfterBlur).toBe(false);
    expect(out.calls).toEqual([['http://10.0.0.5', false], ['http://10.0.0.5:11470', true]]);
  });
});
