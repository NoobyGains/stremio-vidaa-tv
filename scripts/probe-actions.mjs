// Action-shape probe: boot the built app headlessly and send every action
// shape the Theater UI (and our patch layer) dispatches to the core, then
// record which ones the engine REJECTS at deserialisation ("missing field",
// "unknown variant", "invalid type" ...). Also dumps the core state paths the
// patch layer reads, so state-model drift between engine versions shows up.
//
// Why: the core is swapped underneath a compiled UI we cannot rebuild. A
// renamed variant or a unit->struct change (PullUserFromAPI in 0.65.1, PR #40)
// makes the UI's action silently fail. This turns "boots fine" into "every
// action the UI sends is still understood".
//
// Usage:
//   node scripts/probe-actions.mjs [--dir app] [--core auto|modern|legacy]
//                                  [--out result.json]
//   node scripts/probe-actions.mjs --diff base.json new.json
//
// Offline and deterministic: the browser resolves only localhost/127.0.0.1
// (host-resolver-rules), so nothing reaches Stremio's API or real addons. A
// mock addon on MOCK_PORT serves a catalog, a series meta and a stream so the
// meta_details / player models reach Ready and their state can be inspected.
// Auth-required actions fail for lack of a login — that is expected and is
// reported as "ok" (accepted by the deserialiser); only SHAPE rejections count.
//
// Exit code: 1 if any case the shipped build sends (shipped: true, or the
// running engine's mode) is shape-rejected, or the core never booted.
import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const eq = argv.find(a => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};

// ---------------------------------------------------------------- diff mode
if (argv[0] === '--diff') {
  const [a, b] = [argv[1], argv[2]].map(p => JSON.parse(readFileSync(p, 'utf8')));
  console.log(`diff: ${a.engine?.version || a.label} (${argv[1]})  ->  ${b.engine?.version || b.label} (${argv[2]})`);
  const byId = (r) => Object.fromEntries(r.cases.map(c => [c.id, c]));
  const A = byId(a), B = byId(b);
  let changes = 0;
  for (const id of new Set([...Object.keys(A), ...Object.keys(B)])) {
    const x = A[id], y = B[id];
    if (!x || !y) { console.log(`  ${id}: only in ${x ? 'base' : 'new'}`); changes++; continue; }
    if (x.verdict !== y.verdict) {
      changes++;
      console.log(`  ${id}: ${x.verdict} -> ${y.verdict}${y.error ? `  [${y.error.slice(0, 160)}]` : ''}`);
    }
  }
  for (const p of new Set([...Object.keys(a.statePaths || {}), ...Object.keys(b.statePaths || {})])) {
    const x = a.statePaths?.[p], y = b.statePaths?.[p];
    if (x !== y) { changes++; console.log(`  state ${p}: ${x} -> ${y}`); }
  }
  const ka = new Set(a.stateKeys || []), kb = new Set(b.stateKeys || []);
  const gone = [...ka].filter(k => !kb.has(k)), added = [...kb].filter(k => !ka.has(k));
  if (gone.length) { changes++; console.log(`  state keys removed (${gone.length}): ${gone.join(', ')}`); }
  if (added.length) console.log(`  state keys added (${added.length}): ${added.join(', ')}`);
  console.log(changes ? `diff: ${changes} change(s) (added keys are informational)` : 'diff: no verdict, state-path or removed-key changes');
  process.exit(0);
}

// ---------------------------------------------------------------- setup
const PORT = Number(process.env.TEST_PORT) || 8123;
const MOCK_PORT = Number(process.env.MOCK_PORT) || 8125;
const DIR = resolve(root, opt('dir', 'app'));
const CORE = opt('core', 'auto');           // passed as ?core= (auto = no override)
const OUT = opt('out', null);
const EXE = opt('executable', null);        // optional Chromium binary
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;

// Mock addon: one movie catalog, a two-episode series, one stream per video.
const manifest = {
  id: 'org.vidaa.probe', version: '1.0.0', name: 'Probe Addon', description: 'action-shape probe',
  resources: ['catalog', 'meta', 'stream', 'subtitles'], types: ['movie', 'series'],
  catalogs: [{ type: 'movie', id: 'probe', name: 'Probe' }], idPrefixes: ['prb'],
};
const stream = { url: `${MOCK}/video.mp4`, name: 'Probe', title: 'Probe 1080p', behaviorHints: { videoSize: 123456, filename: 'probe.mp4' } };
const series = {
  id: 'prbs1', type: 'series', name: 'Probe Series', poster: `${MOCK}/poster.png`,
  videos: [1, 2].map(e => ({ id: `prbs1:1:${e}`, title: `Episode ${e}`, season: 1, episode: e, released: '2020-01-0' + e + 'T00:00:00.000Z' })),
};
const ROUTES = {
  '/manifest.json': manifest,
  '/catalog/movie/probe.json': { metas: [{ id: 'prbm1', type: 'movie', name: 'Probe Movie', poster: `${MOCK}/poster.png` }] },
  '/meta/series/prbs1.json': { meta: series },
  '/meta/movie/prbm1.json': { meta: { id: 'prbm1', type: 'movie', name: 'Probe Movie', poster: `${MOCK}/poster.png` } },
  '/stream/series/prbs1%3A1%3A1.json': { streams: [stream] },
  '/stream/series/prbs1:1:1.json': { streams: [stream] },
  '/stream/movie/prbm1.json': { streams: [stream] },
};
const mockHits = [];
const mock = createServer((req, res) => {
  const path = req.url.split('?')[0];
  mockHits.push(path);
  const hdr = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, hdr); res.end(); return; }
  if (path.startsWith('/subtitles/')) { res.writeHead(200, hdr); res.end('{"subtitles":[]}'); return; }
  const body = ROUTES[path];
  res.writeHead(body ? 200 : 404, hdr);
  res.end(JSON.stringify(body || {}));
});
await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));

const serveJs = createRequire(import.meta.url).resolve('serve/build/main.js');
const serve = spawn(process.execPath, [serveJs, DIR, '-l', String(PORT), '--no-clipboard'], { cwd: root, stdio: 'ignore' });
const cleanup = () => { try { serve.kill(); } catch {} try { mock.close(); } catch {} };
process.on('exit', cleanup);

let up = false;
for (let i = 0; i < 30 && !up; i++) {
  await new Promise(r => setTimeout(r, 500));
  up = await fetch(`http://localhost:${PORT}/`).then(r => r.ok).catch(() => false);
}
if (!up) { console.error('probe-actions: site server never came up'); process.exit(1); }

const browser = await chromium.launch({
  ...(EXE ? { executablePath: EXE } : {}),
  args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1'],
});
const context = await browser.newContext({ serviceWorkers: 'block' });
const page = await context.newPage();
const consoleLog = [];
page.on('console', m => consoleLog.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', e => consoleLog.push(`pageerror: ${e}`));

const query = CORE === 'auto' ? '' : `?core=${CORE}`;
async function boot() {
  await page.goto(`http://localhost:${PORT}/${query}`, { waitUntil: 'load', timeout: 30000 });
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(500);
    const ok = await page.evaluate(() => window.__VIDAA_CORE_READY__ === true && !!window.core).catch(() => false);
    if (ok) return true;
  }
  return false;
}
if (!(await boot())) {
  console.error('probe-actions: core never became ready');
  console.error(consoleLog.filter(l => /error/i.test(l)).slice(0, 10).join('\n'));
  await browser.close(); process.exit(1);
}
const engine = await page.evaluate(() => window.__VIDAA_CORE_ENGINE__ || null);

// ---------------------------------------------------------------- cases
// Each case: id, field (model), src ('theater' | 'patch' | 'setup'),
// shipped: true (the built app sends exactly this), 'modern'/'legacy' (sent
// only on that engine), or false (reference shape the build no longer sends:
// e.g. Theater's pristine bare PullUserFromAPI, replaced by the PR #40 chunk
// edit with args {} — which BOTH engines, 0.57.0 and 0.69.x, require),
// known: a pre-existing bug, reported but not counted in the exit code (so
// the probe gates NEW breakage), and build(env) -> action, evaluated IN THE PAGE so `args: undefined`
// survives exactly as Theater's dispatchAction(name) produces it.
// env: { mock, ctx, meta, player } — live states captured during the run.
const CASES = `[
  { id: 'setup.InstallAddon', field: 'ctx', src: 'setup', shipped: false,
    build: (env) => ({ action: 'Ctx', args: { action: 'InstallAddon', args: { manifest: env.manifest, transportUrl: env.mock + '/manifest.json', flags: { official: false, protected: false } } } }) },
  { id: 'board.Load', field: 'board', src: 'theater', shipped: true,
    build: () => ({ action: 'Load', args: { model: 'CatalogsWithExtra', args: { type: null, extra: [] } } }) },
  { id: 'board.LoadRange', field: 'board', src: 'theater', shipped: true,
    build: () => ({ action: 'CatalogsWithExtra', args: { action: 'LoadRange', args: { start: 0, end: 2 } } }) },
  { id: 'search.Load', field: 'search', src: 'theater', shipped: true,
    build: () => ({ action: 'Load', args: { model: 'CatalogsWithExtra', args: { extra: [['search', 'probe']] } } }) },
  { id: 'search.LoadRange', field: 'search', src: 'theater', shipped: true,
    build: () => ({ action: 'CatalogsWithExtra', args: { action: 'LoadRange', args: { start: 0, end: 1 } } }) },
  { id: 'discover.Load(default)', field: 'discover', src: 'theater', shipped: true,
    build: () => ({ action: 'Load', args: { model: 'CatalogWithFilters', args: undefined } }) },
  { id: 'discover.Load(request)', field: 'discover', src: 'theater', shipped: true,
    build: (env) => ({ action: 'Load', args: { model: 'CatalogWithFilters', args: { request: { base: env.mock + '/manifest.json', path: { resource: 'catalog', type: 'movie', id: 'probe', extra: [] } } } } }) },
  { id: 'discover.LoadNextPage', field: 'discover', src: 'theater', shipped: true,
    build: () => ({ action: 'CatalogWithFilters', args: { action: 'LoadNextPage', args: undefined } }) },
  { id: 'library.Load(route defaults)', field: 'library', src: 'theater', shipped: true,
    build: () => ({ action: 'Load', args: { model: 'LibraryWithFilters', args: { request: { type: undefined, sort: undefined } } } }) },
  { id: 'library.Load(type+sort)', field: 'library', src: 'theater', shipped: true,
    build: () => ({ action: 'Load', args: { model: 'LibraryWithFilters', args: { request: { type: 'series', sort: 'lastwatched' } } } }) },
  { id: 'library.LoadNextPage', field: 'library', src: 'theater', shipped: true,
    build: () => ({ action: 'LibraryWithFilters', args: { action: 'LoadNextPage', args: undefined } }) },
  { id: 'auth_link.Load', field: 'auth_link', src: 'theater', shipped: true,
    build: () => ({ action: 'Load', args: { model: 'Link', args: undefined } }) },
  { id: 'auth_link.ReadData', field: 'auth_link', src: 'theater', shipped: true,
    build: () => ({ action: 'Link', args: { action: 'ReadData', args: undefined } }) },
  { id: 'meta_details.Load', field: 'meta_details', src: 'theater', shipped: true, after: 'waitMeta',
    build: () => ({ action: 'Load', args: { model: 'MetaDetails', args: { metaPath: { resource: 'meta', id: 'prbs1', type: 'series', extra: [] }, streamPath: { resource: 'stream', type: 'series', id: 'prbs1:1:1', extra: [] }, guessStream: false } } }) },
  { id: 'rpc.decodeStream', rpc: 'decodeStream', src: 'theater', shipped: true },
  { id: 'player.Load', field: 'player', src: 'theater', shipped: true, after: 'waitPlayer',
    build: (env) => ({ action: 'Load', args: { model: 'Player', args: { stream: env.decoded, streamRequest: { base: env.mock + '/manifest.json', path: { resource: 'stream', type: 'series', id: 'prbs1:1:1', extra: [] } }, metaRequest: { base: env.mock + '/manifest.json', path: { resource: 'meta', type: 'series', id: 'prbs1', extra: [] } }, subtitlesPath: { resource: 'subtitles', type: 'series', id: 'prbs1:1:1', extra: [] } } } }) },
  { id: 'STATE_SNAPSHOT' },
  { id: 'player.VideoParamsChanged', field: 'player', src: 'theater', shipped: true,
    build: () => ({ action: 'Player', args: { action: 'VideoParamsChanged', args: { videoParams: { hash: null, size: 123456, filename: 'probe.mp4' } } } }) },
  { id: 'player.TimeChanged', field: 'player', src: 'theater', shipped: true,
    build: () => ({ action: 'Player', args: { action: 'TimeChanged', args: { time: 1000, duration: 60000, device: 'probe' } } }) },
  { id: 'player.Seek', field: 'player', src: 'theater', shipped: true,
    build: () => ({ action: 'Player', args: { action: 'Seek', args: { time: 2000, duration: 60000, device: 'probe' } } }) },
  { id: 'player.PausedChanged', field: 'player', src: 'theater', shipped: true,
    build: () => ({ action: 'Player', args: { action: 'PausedChanged', args: { paused: true } } }) },
  { id: 'player.StreamStateChanged(subtitle)', field: 'player', src: 'theater', shipped: true,
    build: (env) => ({ action: 'Player', args: { action: 'StreamStateChanged', args: { state: Object.assign({}, env.player && env.player.streamState, { subtitleTrack: { id: 'sub1', embedded: true } }) } } }) },
  { id: 'player.StreamStateChanged(audio)', field: 'player', src: 'theater', shipped: true,
    build: (env) => ({ action: 'Player', args: { action: 'StreamStateChanged', args: { state: Object.assign({}, env.player && env.player.streamState, { audioTrack: { id: 'aud1' } }) } } }) },
  { id: 'player.Ended', field: 'player', src: 'theater', shipped: true,
    build: () => ({ action: 'Player', args: { action: 'Ended', args: undefined } }) },
  { id: 'meta_details.MarkAsWatched', field: 'meta_details', src: 'theater', shipped: true,
    build: () => ({ action: 'MetaDetails', args: { action: 'MarkAsWatched', args: true } }) },
  { id: 'meta_details.MarkVideoAsWatched', field: 'meta_details', src: 'theater', shipped: true,
    build: () => ({ action: 'MetaDetails', args: { action: 'MarkVideoAsWatched', args: [{ id: 'prbs1:1:1', released: '2020-01-01T00:00:00.000Z' }, true] } }) },
  { id: 'meta_details.Rate(liked)', field: 'meta_details', src: 'theater', shipped: true,
    build: () => ({ action: 'MetaDetails', args: { action: 'Rate', args: 'liked' } }) },
  { id: 'meta_details.Rate(null)', field: 'meta_details', src: 'theater', shipped: true,
    build: () => ({ action: 'MetaDetails', args: { action: 'Rate', args: null } }) },
  { id: 'patch.mark-season-watched.MarkVideoAsWatched', field: 'meta_details', src: 'patch', shipped: true,
    known: 'pre-existing on every engine (0.57.0, 0.65.1, 0.69.1, 0.69.2): core wants the tuple [Video, bool], like Theater sends; the patch also reads meta_details.metaItem.ready.videos, which does not exist (core: metaItem.content.content.videos)',
    build: () => ({ action: 'MetaDetails', args: { action: 'MarkVideoAsWatched', args: { id: 'prbs1:1:2', isWatched: true } } }) },
  { id: 'patch.native-player.Ctx.MarkAsWatched', field: 'ctx', src: 'patch', shipped: true,
    known: 'pre-existing on every engine: Ctx has no MarkAsWatched variant (MetaDetails MarkAsWatched(bool) / Player MarkVideoAsWatched([Video, bool]) exist); the patch also reads player.metaItem.id and player.video, which do not exist (core: player.metaItem.content.id, player.selected)',
    build: () => ({ action: 'Ctx', args: { action: 'MarkAsWatched', args: { id: 'prbs1', videoId: 'prbs1:1:1', isWatched: true } } }) },
  { id: 'ctx.AddToLibrary', field: 'ctx', src: 'theater', shipped: true,
    build: (env) => ({ action: 'Ctx', args: { action: 'AddToLibrary', args: env.metaItem } }) },
  { id: 'ctx.RewindLibraryItem', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'RewindLibraryItem', args: 'prbs1' } }) },
  { id: 'ctx.RemoveFromLibrary', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'RemoveFromLibrary', args: 'prbs1' } }) },
  { id: 'ctx.UpdateSettings', field: 'ctx', src: 'theater', shipped: true,
    build: (env) => ({ action: 'Ctx', args: { action: 'UpdateSettings', args: Object.assign({}, env.ctx.profile.settings) } }) },
  { id: 'patch.server-url.UpdateSettings', field: 'ctx', src: 'patch', shipped: true,
    build: (env) => ({ action: 'Ctx', args: { action: 'UpdateSettings', args: Object.assign({}, env.ctx.profile.settings, { streamingServerUrl: env.mock + '/' }) } }) },
  { id: 'streaming_server.Reload', field: 'streaming_server', src: 'theater', shipped: true,
    build: () => ({ action: 'StreamingServer', args: { action: 'Reload', args: undefined } }) },
  { id: 'ctx.ClearSearchHistory', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'ClearSearchHistory', args: undefined } }) },
  { id: 'ctx.PullUserFromAPI(bare)', field: 'ctx', src: 'theater', shipped: false,
    build: () => ({ action: 'Ctx', args: { action: 'PullUserFromAPI', args: undefined } }) },
  { id: 'ctx.PullUserFromAPI({})', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'PullUserFromAPI', args: {} } }) },
  { id: 'ctx.PullAddonsFromAPI', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'PullAddonsFromAPI', args: undefined } }) },
  { id: 'ctx.SyncLibraryWithAPI', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'SyncLibraryWithAPI', args: undefined } }) },
  { id: 'ctx.PullNotifications', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'PullNotifications', args: undefined } }) },
  { id: 'ctx.Authenticate', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'Authenticate', args: { type: 'LoginWithToken', token: 'probe-invalid-token' } } }) },
  { id: 'ctx.Logout', field: 'ctx', src: 'theater', shipped: true,
    build: () => ({ action: 'Ctx', args: { action: 'Logout', args: undefined } }) },
  { id: 'board.Unload', field: 'board', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) },
  { id: 'search.Unload', field: 'search', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) },
  { id: 'discover.Unload', field: 'discover', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) },
  { id: 'library.Unload', field: 'library', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) },
  { id: 'meta_details.Unload', field: 'meta_details', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) },
  { id: 'player.Unload', field: 'player', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) },
  { id: 'auth_link.Unload', field: 'auth_link', src: 'theater', shipped: true, build: () => ({ action: 'Unload' }) }
]`;

// Core state paths the patch layer reads through RT.core (grep of
// patches/head for getState consumers). 'present' = defined (null counts as
// present: the key exists), 'missing' = undefined on the live state.
const STATE_PATHS = [
  'ctx.profile.settings.streamingServerUrl',
  'ctx.profile.auth',
  'streaming_server.selected.transportUrl',
  'streaming_server.baseUrl',
  'streaming_server.settings',
  'meta_details.metaItem.content.content.videos',
  'meta_details.streams',
  'meta_details.metaItem.ready.videos',      // read by library/mark-season-watched.js
  'meta_details.addonStreams',               // read by player/autoplay-best.js, heavy-stream-help.js
  'player.selected.stream',
  'player.selected.stream.url',
  'player.selected.stream.deepLinks.player',
  'player.metaItem',
  'player.metaItem.content.id',
  'player.metaItem.id',                      // read by kernel/native-player.js
  'player.video',                            // read by kernel/native-player.js
  'player.stream',                           // read by player/stream-stats.js, torrents, blob
  'player.seriesInfo',
  'player.nextVideo',
  'player.streamState',
  'player.selectedSubtitleTrack',            // read by diagnostics/blob.js
];

const SHAPE_RE = /missing field|unknown variant|invalid type|unknown field|invalid value|invalid length|expected (?:a |an |one of|struct|enum|tuple|unit|map|sequence|string|bool|u64|usize)|data did not match|duplicate field/i;

const run = await page.evaluate(async ({ casesSrc, mock, manifest, statePaths }) => {
  const cases = (0, eval)(casesSrc);
  const env = { mock, manifest, ctx: null, meta: null, player: null, decoded: null, metaItem: null };
  const out = [];
  const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms}ms`)), ms))]);
  const errText = (e) => {
    if (e == null) return String(e);
    if (typeof e === 'string') return e;
    if (e instanceof Error) return `${e.name}: ${e.message}`;
    try { return JSON.stringify(e); } catch { return String(e); }
  };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const get = (f) => timeout(window.core.getState(f), 5000);
  const healthy = () => get('ctx').then(() => true, () => false);
  const dig = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const keysOf = (obj, prefix, depth, acc) => {
    if (!obj || typeof obj !== 'object' || depth > 6) return acc;
    if (Array.isArray(obj)) { if (obj.length) keysOf(obj[0], prefix + '[]', depth + 1, acc); return acc; }
    for (const k of Object.keys(obj)) { acc.push(prefix + '.' + k); keysOf(obj[k], prefix + '.' + k, depth + 1, acc); }
    return acc;
  };
  const snapshots = {};
  async function waitMeta() {
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const s = await get('meta_details').catch(() => null);
      const ready = s && s.metaItem && s.metaItem.content && s.metaItem.content.type === 'Ready';
      const streams = s && s.streams && s.streams.find(g => g.content && g.content.type === 'Ready');
      if (ready && streams) { env.meta = s; return 'meta+streams Ready'; }
    }
    return 'meta_details never reached Ready';
  }
  async function waitPlayer() {
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const s = await get('player').catch(() => null);
      // player.metaItem is a plain Loadable ({type, content}), unlike
      // meta_details.metaItem which is a ResourceLoadable ({request, content: Loadable}).
      if (s && s.selected && s.metaItem && s.metaItem.type === 'Ready') { env.player = s; return 'player selected + meta Ready'; }
    }
    env.player = await get('player').catch(() => null);
    return 'player meta never reached Ready';
  }
  env.ctx = await get('ctx').catch(() => null);
  for (const c of cases) {
    if (c.id === 'STATE_SNAPSHOT') {
      for (const f of ['ctx', 'streaming_server', 'meta_details', 'player', 'board', 'search', 'discover', 'library', 'auth_link', 'continue_watching_preview']) {
        snapshots[f] = await get(f).catch(e => ({ __error: errText(e) }));
      }
      env.ctx = snapshots.ctx; env.player = snapshots.player;
      continue;
    }
    const rec = { id: c.id, field: c.field || null, src: c.src, shipped: c.shipped, known: c.known || null };
    try {
      if (c.rpc === 'decodeStream') {
        const meta = env.meta || await get('meta_details').catch(() => null);
        const group = meta && meta.streams && meta.streams.find(g => g.content && g.content.type === 'Ready');
        const st = group && group.content.content[0];
        const link = st && st.deepLinks && st.deepLinks.player;
        if (!link) throw new Error('no stream deepLinks.player in meta_details state (prerequisite failed)');
        const m = /#?\/player\/([^/]+)/.exec(link);
        const encoded = decodeURIComponent(m[1]);
        env.decoded = await timeout(window.core.decodeStream(encoded), 5000);
        rec.status = env.decoded ? 'resolved' : 'resolved-null';
        rec.note = env.decoded ? `decoded url ${env.decoded.url}` : 'decodeStream returned null';
      } else {
        if (c.id === 'ctx.AddToLibrary') {
          const meta = env.meta || await get('meta_details').catch(() => null);
          env.metaItem = meta && meta.metaItem && meta.metaItem.content && meta.metaItem.content.content;
        }
        if (!env.ctx) env.ctx = await get('ctx').catch(() => null);
        const action = c.build(env);
        await timeout(window.core.dispatch(action, c.field), 5000);
        rec.status = 'resolved';
      }
    } catch (e) {
      rec.status = 'rejected';
      rec.error = errText(e);
    }
    if (c.after === 'waitMeta') rec.note = await waitMeta();
    if (c.after === 'waitPlayer') rec.note = await waitPlayer();
    if (/^ctx\./.test(c.id) || c.id.indexOf('Ctx') !== -1) env.ctx = await get('ctx').catch(() => env.ctx);
    if (!(await healthy())) { rec.coreBroken = true; out.push(rec); break; }
    out.push(rec);
  }
  const statePathsOut = {};
  for (const p of statePaths) {
    const [f, ...rest] = p.split('.');
    statePathsOut[p] = dig(snapshots[f], rest.join('.')) === undefined ? 'missing' : 'present';
  }
  const stateKeys = [];
  for (const f of Object.keys(snapshots)) keysOf(snapshots[f], f, 0, stateKeys);
  return { cases: out, statePaths: statePathsOut, stateKeys, engine: window.__VIDAA_CORE_ENGINE__ || null };
}, { casesSrc: CASES, mock: MOCK, manifest, statePaths: STATE_PATHS });

// ---------------------------------------------------------------- report
const mode = engine?.mode || null;
for (const c of run.cases) {
  const shape = c.status === 'rejected' && SHAPE_RE.test(c.error || '');
  c.verdict = c.status === 'rejected' ? (shape ? 'SHAPE-REJECTED' : 'rejected-other') : 'ok';
  c.counts = c.shipped === true || (mode && c.shipped === mode) || (!mode && c.shipped === 'modern');
}
const label = `${engine ? `${engine.mode} ${engine.version}` : 'engine unknown (no __VIDAA_CORE_ENGINE__)'} from ${DIR}`;
console.log(`probe-actions: ${label}${query ? `  (query ${query})` : ''}`);
for (const c of run.cases) {
  const tag = c.verdict === 'ok' ? 'ok ' : c.verdict === 'SHAPE-REJECTED' ? (!c.counts ? 'rej' : c.known ? 'KNOWN' : 'BAD') : '-- ';
  const ship = c.counts ? '' : ' (not sent by this build)';
  console.log(`  ${tag} ${c.id}${ship}${c.error ? `  :: ${c.error.slice(0, 200)}` : ''}${c.note ? `  [${c.note}]` : ''}${c.coreBroken ? '  !! CORE BROKEN AFTER THIS' : ''}`);
}
console.log('state paths read by patches:');
for (const [p, v] of Object.entries(run.statePaths)) console.log(`  ${v === 'present' ? 'present' : 'MISSING'} ${p}`);
console.log(`mock addon requests: ${mockHits.length}`);
const bad = run.cases.filter(c => c.counts && c.verdict === 'SHAPE-REJECTED' && !c.known);
const known = run.cases.filter(c => c.counts && c.verdict === 'SHAPE-REJECTED' && c.known);
for (const c of known) console.log(`known pre-existing bug: ${c.id} — ${c.known}`);
const broken = run.cases.some(c => c.coreBroken);
const result = { label, dir: DIR, query, engine, ...run, mockHits: mockHits.length, consoleErrors: consoleLog.filter(l => /^error|pageerror/.test(l)).slice(0, 40) };
if (OUT) { writeFileSync(OUT, JSON.stringify(result, null, 2)); console.log(`wrote ${OUT}`); }
console.log(broken ? 'VERDICT: CORE BROKE during the run' : bad.length
  ? `VERDICT: ${bad.length} shipped action shape(s) rejected: ${bad.map(c => c.id).join(', ')}`
  : `VERDICT: every shipped action shape is accepted${known.length ? ` (plus ${known.length} known pre-existing patch bug(s) listed above)` : ''}`);
await browser.close();
cleanup();
process.exit(broken || bad.length ? 1 : 0);
