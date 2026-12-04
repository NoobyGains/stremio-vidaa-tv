// @ts-check
// Track memory (patches/head/player/track-memory.js): the audio/subtitle
// language picked in the player (or "subtitles off") is used for the next
// episodes of the same series, and the subtitle menu lists the preferred
// language first.
//
// Tested at the module's interface with the shapes Theater's player passes
// (player model state: { metaItem: { ready: { id } }, seriesInfo, … }; track
// lists: [{ id, lang, … }]; settings: the core profile settings). The chunk
// edits that call it are exact-match edits the build verifies. What only a TV
// session can confirm: the end-to-end flow across two real episodes.
const { test, expect } = require('@playwright/test');
const { bootApp } = require('./helpers');

const SETTINGS = { subtitlesLanguage: 'eng', secondarySubtitlesLanguage: 'spa', audioLanguage: 'eng', secondaryAudioLanguage: null, subtitlesSize: 100 };
const SERIES = { metaItem: { ready: { id: 'tt0903747', type: 'series' } }, seriesInfo: { season: 1, episode: 1 } };
const NEXT_EPISODE = { metaItem: { ready: { id: 'tt0903747', type: 'series' } }, seriesInfo: { season: 1, episode: 2 } };
const OTHER_SERIES = { metaItem: { ready: { id: 'tt0944947', type: 'series' } }, seriesInfo: { season: 1, episode: 1 } };
const MOVIE = { metaItem: { ready: { id: 'tt0111161', type: 'movie' } }, seriesInfo: null };
const AUDIO = [{ id: 'a0', lang: 'eng' }, { id: 'a1', lang: 'jpn' }];
const SUBS = [{ id: 's0', lang: 'eng' }, { id: 's1', lang: 'ger' }, { id: 's2' }];

test('with nothing remembered the settings pass through as the same object', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const same = await page.evaluate(([settings, state]) => window.__vidaaTrackPrefs(settings, state) === settings, [SETTINGS, SERIES]);
  expect(same).toBe(true);
});

test('a picked audio and subtitle language is used for the next episode of that series only', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(([settings, ep1, ep2, other, movie, audio, subs]) => {
    window.__vidaaTrackPicked('audio', 'a1', audio, ep1);
    window.__vidaaTrackPicked('sub', 's1', subs, ep1);
    const pick = (o) => ({ sub: o.subtitlesLanguage, sub2: o.secondarySubtitlesLanguage, audio: o.audioLanguage, size: o.subtitlesSize });
    return {
      next: pick(window.__vidaaTrackPrefs(settings, ep2)),
      other: window.__vidaaTrackPrefs(settings, other) === settings,
      movie: window.__vidaaTrackPrefs(settings, movie) === settings,
      settingsUntouched: settings.audioLanguage,
      stored: window.__vidaaTrackMemory.choice(),
    };
  }, [SETTINGS, SERIES, NEXT_EPISODE, OTHER_SERIES, MOVIE, AUDIO, SUBS]);
  expect(r.next).toEqual({ sub: 'ger', sub2: 'spa', audio: 'jpn', size: 100 });
  expect(r.other).toBe(true);
  expect(r.movie).toBe(true);
  expect(r.settingsUntouched).toBe('eng');
  expect(r.stored).toEqual({ meta: 'tt0903747', audio: { lang: 'jpn' }, sub: { lang: 'ger' } });
});

test('"subtitles off" carries over: both subtitle languages come back null', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(([settings, ep1, ep2]) => {
    window.__vidaaTrackPicked('sub', null, [], ep1);
    const o = window.__vidaaTrackPrefs(settings, ep2);
    return { sub: o.subtitlesLanguage, sub2: o.secondarySubtitlesLanguage, audio: o.audioLanguage };
  }, [SETTINGS, SERIES, NEXT_EPISODE]);
  expect(r).toEqual({ sub: null, sub2: null, audio: 'eng' });
});

test('movies, tracks without a language, and a switched-off toggle remember nothing', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(([ep1, movie, audio, subs]) => {
    window.__vidaaTrackPicked('audio', 'a1', audio, movie);   // a movie
    window.__vidaaTrackPicked('sub', 's2', subs, ep1);        // track with no language
    const before = window.__vidaaTrackMemory.choice();
    localStorage.setItem('stremio_series_track_memory', 'false');
    window.__vidaaTrackPicked('audio', 'a1', audio, ep1);     // feature off
    return { before, after: window.__vidaaTrackMemory.choice() };
  }, [SERIES, MOVIE, AUDIO, SUBS]);
  expect(r).toEqual({ before: null, after: null });
});

test('picking in another series replaces the remembered one', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(([settings, ep1, other, audio]) => {
    window.__vidaaTrackPicked('audio', 'a1', audio, ep1);
    window.__vidaaTrackPicked('sub', null, [], other);
    return { first: window.__vidaaTrackPrefs(settings, ep1) === settings, stored: window.__vidaaTrackMemory.choice() };
  }, [SETTINGS, SERIES, OTHER_SERIES, AUDIO]);
  expect(r).toEqual({ first: true, stored: { meta: 'tt0944947', sub: { off: true } } });
});

test('the subtitle menu ranks the preferred language first, the secondary next', async ({ page }) => {
  await bootApp(page, { core: 'none' });
  const r = await page.evaluate(([settings, state]) => {
    window.__vidaaTrackPrefs(settings, state); // refreshes the preferred languages (eng, spa)
    const group = (label, langs) => ({ label, options: langs.map((lang) => ({ lang })) });
    const groups = [group('Arabic', ['ara']), group('English', ['en']), group('French', ['fre']), group('Spanish', ['spa']), group('UNKNOWN', [undefined])];
    // The comparator of the chunk edit: rank first, then upstream's alphabetical order.
    const rank = window.__vidaaSubGroupRank;
    const sorted = groups.slice().reverse().sort((e, n) => {
      const d = rank(e) - rank(n);
      if (d) return d;
      return 'UNKNOWN' === e.label ? 0 : e.label.toLowerCase().localeCompare(n.label.toLowerCase());
    }).map((g) => g.label);
    return {
      sorted,
      same: [window.__vidaaSameLang('fre', 'fra'), window.__vidaaSameLang('en', 'eng'), window.__vidaaSameLang('pt-BR', 'por'), window.__vidaaSameLang('eng', 'spa'), window.__vidaaSameLang('', 'eng')],
    };
  }, [SETTINGS, SERIES]);
  expect(r.sorted.slice(0, 2)).toEqual(['English', 'Spanish']);
  expect(r.sorted.slice(2).sort()).toEqual(['Arabic', 'French', 'UNKNOWN']);
  expect(r.same).toEqual([true, true, true, false, false]);
});
