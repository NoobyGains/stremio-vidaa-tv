// @ts-check
// Subtitle tap-to-sync (patches/head/subtitles/tap-sync.js): pressing a key
// when a line is spoken moves the nearest addon-subtitle line to that moment
// through the player's own subtitle delay. The engine test runs Theater's
// real HTML-subtitles engine (helpers.startSubtitleEngine). What only a
// person can judge: how well a press matches the spoken line.
const { test, expect } = require('@playwright/test');
const { bootApp, startSubtitleEngine } = require('./helpers');

const SRT = [
  '1', '00:00:01,000 --> 00:00:04,000', 'First line', '',
  '2', '00:00:05,000 --> 00:00:08,000', 'Second line', '',
  '3', '00:01:00,000 --> 00:01:03,000', 'Much later', '',
].join('\r\n');

test('solve: picks the nearest line, allows for reaction time, and gives up beyond 10 s', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(() => {
    const cue = (s, e, text) => ({ startTime: s, endTime: e, text });
    const a = cue(1000, 4000, 'A'), b = cue(5000, 8000, 'B');
    const cues = { times: [1000, 4000, 5000, 8000], 1000: [a], 4000: [], 5000: [b], 8000: [] };
    const f = window.__vidaaSubTapSync.solve;
    return {
      late: f(cues, 6700, 0),        // B heard 1.5 s after its cue time
      early: f(cues, 700, 0),        // A heard 0.5 s before its cue time
      withDelay: f(cues, 7200, 1500),// already delayed 1.5 s; B is heard at 7.0 s
      tooFar: f(cues, 30000, 0),
      none: f({ times: [] }, 1000, 0),
    };
  });
  expect(r.late).toEqual({ delay: 1500, text: 'B' });
  expect(r.early).toEqual({ delay: -500, text: 'A' });
  expect(r.withDelay).toEqual({ delay: 2000, text: 'B' });
  expect(r.tooFar).toBeNull();
  expect(r.none).toBeNull();
});

test('without an addon subtitle it says so and changes nothing', async ({ page }) => {
  await bootApp(page, { core: 'mock', url: '/#/player/test-stream' });
  const r = await page.evaluate(() => {
    let called = 0;
    window.__vidaaSetExtraSubDelay = () => { called++; };
    window.__vidaaSubState = { cues: null, delay: 0, time: 5000 };
    return { result: window.__vidaaSubTapSync.sync(), called };
  });
  expect(r).toEqual({ result: null, called: 0 });
  await expect(page.getByText('Subtitle sync needs an addon subtitle selected')).toBeVisible();
});

test('engine: G in the player moves the spoken line to the moment of the press', async ({ page }) => {
  await bootApp(page, { core: 'mock', url: '/#/player/test-stream' });
  await page.route('**/test-subs/en.srt', (route) => route.fulfill({ status: 200, contentType: 'application/x-subrip', body: SRT }));
  await startSubtitleEngine(page);
  await page.evaluate(() => {
    const v = window.__sub.video;
    v.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: [
      { id: 'en-1', url: location.origin + '/test-subs/en.srt', lang: 'eng', label: 'English', origin: 'test' },
    ] } });
    v.dispatch({ type: 'setProp', propName: 'selectedExtraSubtitlesTrackId', propValue: 'en-1' });
    // What player.chunk.js exposes: its delay setter.
    window.__vidaaSetExtraSubDelay = (ms) => v.dispatch({ type: 'setProp', propName: 'extraSubtitlesDelay', propValue: ms });
  });
  await expect.poll(() => page.evaluate(() => window.__sub.events)).toEqual(['loaded']);
  const text = () => page.evaluate(() => window.__sub.container.textContent);

  // The subtitles run 1.5 s early: "Second line" is spoken at 6.5 s, and the
  // viewer presses 0.2 s later.
  await page.evaluate(() => window.__sub.setTime(6700));
  expect(await text()).toBe('Second line');
  await page.keyboard.press('g');
  expect(await page.evaluate(() => window.__vidaaSubState.delay)).toBe(1500);

  // The line now starts at 6.5 s instead of 5.0 s.
  await page.evaluate(() => window.__sub.setTime(6400));
  expect(await text()).toBe('');
  await page.evaluate(() => window.__sub.setTime(6600));
  expect(await text()).toBe('Second line');
});

test('the built player chunk exposes its subtitle-delay setter', async ({ request }) => {
  const src = await (await request.get('/player.chunk.js')).text();
  expect(src).toContain('window.__vidaaSetExtraSubDelay=e=>{C.setProp("extraSubtitlesDelay",e)}');
});
