#!/usr/bin/env node
/*
 * Sync the stremio-core-web engine from npm into upstream/core-web/<version>/.
 *
 * The npm package (@stremio/stremio-core-web) ships CommonJS sources, not a
 * runnable worker: this script bundles package/worker.js (bridge + wasm glue)
 * into a self-contained classic-worker script with esbuild, shimming the
 * webpack-style `require('./stremio_core_web_bg.wasm')` to the relative URL
 * string 'stremio_core_web_bg.wasm' (resolved against the worker's own URL —
 * the same convention the 0.55.0 worker used via import.meta.url).
 *
 * Usage:
 *   node scripts/sync-core.mjs --version 0.69.4            # modern engine
 *   node scripts/sync-core.mjs --version 0.57.0 --legacy   # legacy engine
 *
 * Two engines ship (issue #37, docs/SYNC.md "Two engines"):
 *   modern  upstream/core-web/<version>/         -> app/ root (lock: core-web)
 *   legacy  upstream/core-web-legacy/<version>/  -> app/core-legacy/
 *                                                   (lock: core-web-legacy)
 * Each sync replaces only its own engine. The legacy engine is for browsers
 * without wasm reference types (Chromium < 96); this script refuses a legacy
 * version whose wasm needs a feature Chromium 88 lacks (e.g. 0.58.0+, which
 * is built with +reference-types). Only the modern sync refreshes src/core/
 * (the readable package copy).
 *
 * After running: review the diff, run `node scripts/build.mjs --update-lock`,
 * `node scripts/probe-actions.mjs` (add `--core legacy` for the legacy
 * engine) and `npx playwright test`, then commit. If the new core breaks the
 * old Theater UI, bisect versions with the same command (e.g. --version
 * 0.60.2) — git history holds every predecessor.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wasmFeatures, unsupported, CHROMIUM_88_FEATURES } from './lib/wasm-features.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const version = (args.find(a => a.startsWith('--version=')) || '').split('=')[1] || args[args.indexOf('--version') + 1];
const legacy = args.includes('--legacy');
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('usage: node scripts/sync-core.mjs --version <x.y.z> [--legacy]');
  process.exit(1);
}
const component = legacy ? 'core-web-legacy' : 'core-web';
const die = (msg) => { console.error(`sync-core: ${msg}`); process.exit(1); };
const sh = (cmd, cmdArgs, cwd, opts = {}) => execFileSync(cmd, cmdArgs, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32', ...opts,
});

// 1. Fetch + unpack the npm tarball into a temp workspace.
const work = mkdtempSync(join(tmpdir(), 'core-sync-'));
process.on('exit', () => { try { rmSync(work, { recursive: true, force: true }); } catch {} });
try {
  const tarball = sh('npm', ['pack', `@stremio/stremio-core-web@${version}`], work).trim().split('\n').pop();
  sh('tar', ['xzf', tarball], work);
  sh('npm', ['install', '--no-fund', '--no-audit', '--ignore-scripts', `@stremio/stremio-core-web@${version}`, 'esbuild@0.25'], work);
} catch (e) { die(`npm pack/install failed: ${e.message}`); }

const pkgDir = join(work, 'package');
for (const f of ['worker.js', 'bridge.js', 'stremio_core_web.js', 'stremio_core_web_bg.wasm']) {
  if (!existsSync(join(pkgDir, f))) die(`npm package is missing ${f} — distribution format changed, review manually`);
}

// 2. Bundle worker.js into a self-contained classic worker (esbuild JS API).
const buildScript = `
const esbuild = require('esbuild');
const path = require('path');
const pkgDir = ${JSON.stringify(pkgDir)};
const wasmUrlPlugin = {
  name: 'wasm-url',
  setup(build) {
    build.onResolve({ filter: /\\.wasm$/ }, (args) => ({ path: args.path, namespace: 'wasm-url' }));
    build.onLoad({ filter: /.*/, namespace: 'wasm-url' }, () => ({
      contents: "module.exports = 'stremio_core_web_bg.wasm';",
      loader: 'js',
    }));
  },
};
esbuild.build({
  entryPoints: [path.join(pkgDir, 'worker.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2018'],
  outfile: ${JSON.stringify(join(work, 'v5-worker.js'))},
  plugins: [wasmUrlPlugin],
  logLevel: 'info',
}).catch(() => process.exit(1));
`;
writeFileSync(join(work, 'build-worker.cjs'), buildScript);
try { sh('node', ['build-worker.cjs'], work); } catch (e) { die('esbuild bundle failed'); }

// 3. Verify the bridge contract the old Theater main.js expects.
const worker = readFileSync(join(work, 'v5-worker.js'), 'utf8');
const RPC = ['init', 'getState', 'getDebugState', 'dispatch', 'analytics', 'decodeStream', 'onCoreEvent'];
const missing = RPC.filter(name => !worker.includes(name));
if (missing.length) die(`bundled worker is missing RPC surface: ${missing.join(', ')} — protocol changed, review manually`);
if (!worker.includes('stremio_core_web_bg.wasm')) die('bundled worker does not reference the wasm URL — shim failed');

// 3b. Wasm feature gate. The legacy engine exists only for browsers without
// reference types: refuse one that needs a feature Chromium 88 lacks.
const feats = wasmFeatures(join(pkgDir, 'stremio_core_web_bg.wasm'));
if (legacy) {
  const bad = unsupported(feats.features, CHROMIUM_88_FEATURES);
  if (bad.length) {
    die(`${version} needs wasm ${bad.join(', ')} (${feats.externref.length} externref sites) — Chromium 88 cannot ` +
        `compile it, so it cannot be the legacy engine. The newest legacy-safe core-web is 0.57.0 ` +
        `(0.58.0+ is built with +reference-types).`);
  }
}

// 4. Install into upstream/<component>/<version>/ (one active version per
// engine; the other engine's dir is never touched). Modern only: src/core/.
const parent = join(root, 'upstream', component);
const dest = join(parent, version);
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
copyFileSync(join(work, 'v5-worker.js'), join(dest, 'v5-worker.js'));
copyFileSync(join(pkgDir, 'stremio_core_web_bg.wasm'), join(dest, 'stremio_core_web_bg.wasm'));
for (const old of readdirSync(parent)) {
  if (old !== version) rmSync(join(parent, old), { recursive: true, force: true });
}
if (!legacy) {
  const srcCore = join(root, 'src', 'core');
  mkdirSync(srcCore, { recursive: true });
  for (const f of ['worker.js', 'bridge.js', 'stremio_core_web.js', 'stremio_core_web_bg.wasm']) {
    copyFileSync(join(pkgDir, f), join(srcCore, f));
  }
  copyFileSync(join(work, 'v5-worker.js'), join(srcCore, 'v5-worker.js'));
}

// The core's localStorage schema version (SCHEMA_VERSION in stremio-core's
// src/constants.rs at the release tag). An older core refuses newer storage
// ("Downgrade storage schema version from 31 to 22 is not allowed"), so the
// engine picker uses the legacy engine's value to refuse a forced legacy
// override on a profile the legacy engine cannot open. null = unknown (guard off).
async function coreSchemaVersion(v) {
  const url = `https://raw.githubusercontent.com/Stremio/stremio-core/stremio-core-web-v${v}/src/constants.rs`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = /pub const SCHEMA_VERSION: u32 = (\d+);/.exec(await r.text());
    if (!m) throw new Error('SCHEMA_VERSION not found');
    return Number(m[1]);
  } catch (e) {
    console.warn(`sync-core: could not read the storage schema of ${v} from ${url} (${e.message}) — recorded as null`);
    return null;
  }
}

// 5. Update lock metadata (build.mjs --update-lock refreshes the hashes).
const lockPath = join(root, 'UPSTREAM.lock.json');
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const entry = lock.components[component] || (lock.components[component] = {});
entry.version = version;
entry.dir = `upstream/${component}/${version}`;
entry.origin = `@stremio/stremio-core-web@${version} (https://www.npmjs.com/package/@stremio/stremio-core-web, MIT). v5-worker.js is the package worker.js bundled self-contained by scripts/sync-core.mjs (esbuild, wasm required as relative URL 'stremio_core_web_bg.wasm').` +
  (legacy ? ' LEGACY engine for browsers without wasm reference types (Chromium < 96, issue #37); shipped as app/core-legacy/, picked at runtime by patches/custom/core.chunk.js.' : '');
entry.wasmFeatures = feats.features;
entry.storageSchema = await coreSchemaVersion(version);
entry.files = entry.files || {};
writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');

// 6. Keep the core.chunk.js shim header honest.
const shimPath = join(root, 'patches', 'custom', 'core.chunk.js');
let shim = readFileSync(shimPath, 'utf8');
shim = legacy
  ? shim.replace(/Legacy engine for TVs without wasm reference types: stremio-core-web \(.*?\)/, `Legacy engine for TVs without wasm reference types: stremio-core-web (${version})`)
  : shim.replace(/Loads v5 stremio-core-web \(.*?\) WASM backend/, `Loads v5 stremio-core-web (${version}) WASM backend`);
writeFileSync(shimPath, shim);

rmSync(work, { recursive: true, force: true });

const kb = (p) => `${(statSync(p).size / 1024).toFixed(0)} KB`;
console.log(`sync-core: stremio-core-web ${version} installed as the ${legacy ? 'LEGACY' : 'modern'} engine (${dest})`);
console.log(`  ${kb(join(dest, 'v5-worker.js'))} v5-worker.js, ${kb(join(dest, 'stremio_core_web_bg.wasm'))} wasm`);
console.log(`  RPC surface verified: ${RPC.join(', ')}`);
console.log(`  wasm features: ${feats.features.join(', ') || 'MVP only'}; storage schema: ${entry.storageSchema}`);
console.log(`Next: node scripts/build.mjs --update-lock && node scripts/probe-actions.mjs${legacy ? ' --core legacy' : ''} && npx playwright test  — then run the TV smoke checklist before committing.`);
