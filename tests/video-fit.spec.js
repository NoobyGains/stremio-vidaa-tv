// @ts-check
// Video fit (patches/head/player/video-fit.js): Fit / Crop to fill / Stretch.
// Assertions go through window.__vidaaVideoFit and the <video> element's
// rendered style. What only a TV can confirm: that the firmware's video plane
// follows a CSS transform on the element.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

/** Add a <video> that reports a fixed picture size inside a 1920x1080 box. */
async function addVideo(page, vw, vh) {
  await page.evaluate(([w, h]) => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;width:1920px;height:1080px;';
    const v = document.createElement('video');
    v.id = 'fit-test-video';
    v.style.cssText = 'width:100%;height:100%;';
    Object.defineProperty(v, 'videoWidth', { get: () => w });
    Object.defineProperty(v, 'videoHeight', { get: () => h });
    box.appendChild(v);
    document.body.appendChild(box);
    v.dispatchEvent(new Event('loadedmetadata'));
  }, [vw, vh]);
}

const videoStyle = (page) => page.evaluate(() => {
  const v = document.getElementById('fit-test-video');
  return { transform: v.style.transform, fit: v.getAttribute('data-vidaa-fit'), overflow: v.parentElement.style.overflow };
});

test('the scale maths: fit leaves the picture alone, crop and stretch fill the screen', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(() => {
    const f = window.__vidaaVideoFit.computeTransform;
    return {
      fit: f(1920, 1080, 1920, 800, 'contain'),
      cropWide: f(1920, 1080, 1920, 800, 'cover'),     // 2.40:1 film: bars top and bottom
      stretchWide: f(1920, 1080, 1920, 800, 'fill'),
      cropNarrow: f(1920, 1080, 1440, 1080, 'cover'),  // 4:3 show: bars left and right
      same: f(1920, 1080, 1920, 1080, 'cover'),        // already fills the screen
      unknown: f(1920, 1080, 0, 0, 'cover'),           // size not known yet
    };
  });
  expect(r.fit).toBe('');
  expect(r.cropWide).toBe('scale(1.3500,1.3500)');
  expect(r.stretchWide).toBe('scale(1.0000,1.3500)');
  expect(r.cropNarrow).toBe('scale(1.3333,1.3333)');
  expect(r.same).toBe('');
  expect(r.unknown).toBe('');
});

test('Fit is the default and leaves the video element untouched', async ({ page }) => {
  await bootApp(page, { core: 'mock', url: '/#/player/test-stream' });
  await addVideo(page, 1920, 800);
  expect(await page.evaluate(() => window.__vidaaVideoFit.mode())).toBe('contain');
  expect(await videoStyle(page)).toEqual({ transform: '', fit: null, overflow: '' });
});

test('Z cycles Fit -> Crop -> Stretch -> Fit in the player, and the choice is remembered', async ({ page }) => {
  await bootApp(page, { core: 'mock', url: '/#/player/test-stream' });
  await addVideo(page, 1920, 800);

  await page.keyboard.press('z');
  await expect.poll(() => videoStyle(page)).toEqual({ transform: 'scale(1.35, 1.35)', fit: 'cover', overflow: 'hidden' });
  expect(await page.evaluate(() => localStorage.getItem('stremio_video_fit_mode'))).toBe('cover');

  await page.keyboard.press('z');
  await expect.poll(() => videoStyle(page)).toEqual({ transform: 'scale(1, 1.35)', fit: 'fill', overflow: 'hidden' });

  await page.keyboard.press('z');
  await expect.poll(() => videoStyle(page)).toEqual({ transform: '', fit: null, overflow: '' });
});

test('a saved Crop choice is applied to the next video; Z does nothing outside the player', async ({ page }) => {
  await bootApp(page, {
    core: 'mock',
    url: '/#/player/test-stream',
    localStorage: { stremio_video_fit_mode: 'cover' },
  });
  await addVideo(page, 1440, 1080);
  await expect.poll(async () => (await videoStyle(page)).fit).toBe('cover');

  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.waitForTimeout(300);
  await page.keyboard.press('z');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__vidaaVideoFit.mode())).toBe('cover');
});

test('Green then Blue on the remote cycles the mode; Settings has a Video Fit row', async ({ page }) => {
  await bootApp(page, { core: 'mock', url: '/#/player/test-stream' });
  await addVideo(page, 1920, 800);
  const key = (keyCode) => page.evaluate((k) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: k, which: k, bubbles: true }));
  }, keyCode);
  await key(404); // green
  await key(406); // blue
  await expect.poll(() => page.evaluate(() => window.__vidaaVideoFit.mode())).toBe('cover');

  const item = await page.evaluate(() => {
    const it = (window.__vidaaSettingsItems || []).filter((i) => i.id === 'video-fit-mode')[0];
    return it && { type: it.type, label: it.getLabel(), options: it.options.map((o) => o.label) };
  });
  expect(item).toEqual({ type: 'choice', label: 'Video Fit: Crop to fill', options: ['Fit', 'Crop to fill', 'Stretch'] });
});
