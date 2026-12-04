// @ts-check
// Colour themes (patches/head/platform/themes.js). The app's palette is
// literal colours inside style-loader <style> elements; a theme rewrites them
// to CSS variables and sets the variables. Assertions are on computed styles
// of the rendered app. What only a TV can confirm: nothing; this is plain CSS
// (custom properties need Chromium 49, older than any VIDAA firmware).
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

const bodyBg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const themedStyles = (page) => page.evaluate(
  () => Array.from(document.querySelectorAll('style')).filter((s) => s.textContent.indexOf('--vidaa-theme-') !== -1).length
);

test('the default theme leaves the stylesheets and the page untouched', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  expect(await page.evaluate(() => window.__vidaaThemes.theme())).toBe('default');
  expect(await themedStyles(page)).toBe(0);
  expect(await bodyBg(page)).toBe('rgb(12, 12, 16)');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-vidaa-theme'))).toBeNull();
});

test('choosing a theme recolours the app, and the default puts it back', async ({ page }) => {
  await bootApp(page, { core: 'mock' });
  await page.evaluate(() => window.__vidaaThemes.setTheme('ocean'));
  expect(await bodyBg(page)).toBe('rgb(10, 16, 24)');
  expect(await themedStyles(page)).toBeGreaterThan(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vidaa-theme-accent').trim())).toBe('#3d8bfd');

  await page.evaluate(() => window.__vidaaThemes.setTheme('black'));
  expect(await bodyBg(page)).toBe('rgb(0, 0, 0)');

  await page.evaluate(() => window.__vidaaThemes.setTheme('default'));
  expect(await bodyBg(page)).toBe('rgb(12, 12, 16)');
});

test('the theme is remembered and applies to stylesheets added later', async ({ page }) => {
  await bootApp(page, { core: 'mock', localStorage: { stremio_color_theme: 'forest' } });
  expect(await page.evaluate(() => window.__vidaaThemes.theme())).toBe('forest');
  expect(await bodyBg(page)).toBe('rgb(10, 16, 12)');
  // A lazily loaded chunk's stylesheet.
  const color = await page.evaluate(async () => {
    const s = document.createElement('style');
    s.textContent = '#late-chunk-probe { background-color: #7b5bf5; }';
    document.head.appendChild(s);
    const d = document.createElement('div');
    d.id = 'late-chunk-probe';
    document.body.appendChild(d);
    await new Promise((r) => setTimeout(r, 50));
    return getComputedStyle(d).backgroundColor;
  });
  expect(color).toBe('rgb(47, 174, 107)');
});

test('an unknown stored theme falls back to the default', async ({ page }) => {
  await bootApp(page, { core: 'mock', localStorage: { stremio_color_theme: 'nope' } });
  expect(await page.evaluate(() => window.__vidaaThemes.theme())).toBe('default');
  expect(await bodyBg(page)).toBe('rgb(12, 12, 16)');
});

test('the rewrite keeps gradients valid and does not wrap a colour twice', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(() => {
    const f = window.__vidaaThemes.rewriteCss;
    const once = f('a{background-image:linear-gradient(90deg, #0c0c10 0%, transparent 85%);color:#7B5BF5}');
    return { once, twice: f(once) };
  });
  expect(r.once).toBe('a{background-image:linear-gradient(90deg, var(--vidaa-theme-bg, #0c0c10) 0%, transparent 85%);color:var(--vidaa-theme-accent, #7b5bf5)}');
  expect(r.twice).toBe(r.once);
});
