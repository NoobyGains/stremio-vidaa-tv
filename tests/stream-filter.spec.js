// @ts-check
// Opt-in stream filter (patches/head/player/stream-filter.js): hides AV1,
// Dolby Vision MP4, cinema recordings and user-listed words from the stream
// list. The filter is applied to the core's stream groups — the same data
// Theater's meta_details model and Auto-Play read — so these tests assert on
// what filterGroups() and the shared reader return.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

const GROUPS = [
  { addon: { id: 'a' }, content: { type: 'Ready', content: [
    { url: 'h264', name: 'Addon 1080p', description: 'Movie.2024.1080p.WEB-DL.x264.mkv 2.1 GB' },
    { url: 'av1', name: 'Addon 4K', description: 'Movie.2024.2160p.AV1.Opus.mkv 6 GB' },
    { url: 'dvmp4', name: 'Addon 4K DV', description: 'Movie.2024.2160p.DV.HEVC', behaviorHints: { filename: 'Movie.2024.2160p.DV.mp4' } },
    { url: 'dvmkv', name: 'Addon 4K DV', description: 'Movie.2024.2160p.DV.HEVC.mkv 20 GB' },
  ] } },
  { addon: { id: 'b' }, content: { type: 'Ready', content: [
    { url: 'cam', name: 'Other', description: 'Movie 2024 HDCAM x264' },
    { url: 'ts-container', name: 'IPTV', description: 'Channel feed stream.ts' },
    { url: 'german', name: 'Other', description: 'Movie.2024.German.DL.1080p.x265.mkv' },
  ] } },
  { addon: { id: 'c' }, content: { type: 'Loading' } },
];

const urls = (page, storage) => page.evaluate(([groups, seed]) => {
  for (const k of Object.keys(seed)) localStorage.setItem(k, seed[k]);
  const out = window.__vidaaStreamFilter.filterGroups(groups);
  return {
    same: out === groups,
    urls: window.__vidaaStreams.fromMetaDetails({ streams: groups }).map((s) => s.url),
    groupCount: out.length,
    loadingKept: out[2] === groups[2],
    hidden: window.__vidaaStreamFilter.lastHidden(),
  };
}, [GROUPS, storage]);

test('off by default: the stream groups pass through untouched', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await urls(page, {});
  expect(r.same).toBe(true);
  expect(r.urls).toEqual(['h264', 'av1', 'dvmp4', 'dvmkv', 'cam', 'ts-container', 'german']);
});

test('each toggle hides its own kind and nothing else', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const av1 = await urls(page, { stremio_hide_av1_streams: 'true' });
  expect(av1.urls).toEqual(['h264', 'dvmp4', 'dvmkv', 'cam', 'ts-container', 'german']);
  expect(av1).toMatchObject({ same: false, groupCount: 3, loadingKept: true, hidden: 1 });

  // Dolby Vision is only hidden in MP4; the MKV copy stays.
  const dv = await urls(page, { stremio_hide_av1_streams: 'false', stremio_hide_mp4_dv_streams: 'true' });
  expect(dv.urls).toEqual(['h264', 'av1', 'dvmkv', 'cam', 'ts-container', 'german']);

  // A ".ts" container is not a Telesync recording.
  const cam = await urls(page, { stremio_hide_mp4_dv_streams: 'false', stremio_hide_cam_streams: 'true' });
  expect(cam.urls).toEqual(['h264', 'av1', 'dvmp4', 'dvmkv', 'ts-container', 'german']);
});

test('custom words hide matching streams, case-insensitively', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await urls(page, { stremio_stream_hide_words: ' German , 2160p ' });
  expect(r.urls).toEqual(['h264', 'cam', 'ts-container']);
  expect(r.hidden).toBe(4);
});

test('a filter that would hide every stream hides none', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(() => {
    localStorage.setItem('stremio_hide_av1_streams', 'true');
    const groups = [{ addon: {}, content: { type: 'Ready', content: [
      { url: 'a', description: 'Show.S01E01.AV1.mkv' },
      { url: 'b', description: 'Show.S01E01.2160p.AV1.mkv' },
    ] } }];
    const out = window.__vidaaStreamFilter.filterGroups(groups);
    return { same: out === groups, hidden: window.__vidaaStreamFilter.lastHidden() };
  });
  expect(r).toEqual({ same: true, hidden: 0 });
});

test('Settings > Vidaa TV lists the three toggles, all off', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const items = await page.evaluate(() => (window.__vidaaSettingsItems || [])
    .filter((i) => /^hide-.*-streams-toggle$/.test(i.id))
    .map((i) => ({ id: i.id, label: i.label, def: i.defaultValue })));
  expect(items).toEqual([
    { id: 'hide-av1-streams-toggle', label: 'Hide AV1 Streams', def: false },
    { id: 'hide-mp4-dv-streams-toggle', label: 'Hide Dolby Vision MP4 Streams', def: false },
    { id: 'hide-cam-streams-toggle', label: 'Hide Cinema Recordings', def: false },
  ]);
});
