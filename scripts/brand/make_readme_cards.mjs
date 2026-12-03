#!/usr/bin/env node
// Generates the README's cards (docs/readme/*.svg), each in a dark and a light
// variant for GitHub's <picture> prefers-color-scheme switch.
//
//   node scripts/brand/make_readme_cards.mjs
//
// Versions and counts are read from package.json, UPSTREAM.lock.json and the
// patches/ tree, so re-run this after a core sync or a version bump
// (tests/readme-cards.spec.js fails when the committed cards are stale).
// Palette shared with scripts/brand/make_hero.py: violet -> magenta -> pink -> orange.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(root, 'docs', 'readme');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'UPSTREAM.lock.json'), 'utf8'));

const countJs = (dir) => readdirSync(dir).reduce((n, f) => {
  const p = join(dir, f);
  return n + (statSync(p).isDirectory() ? countJs(p) : f.endsWith('.js') ? 1 : 0);
}, 0);

export const FACTS = {
  build: `v${pkg.siteVersion}`,
  core: lock.components['core-web'].version,
  legacy: lock.components['core-web-legacy'].version,
  theater: lock.components.theater.version,
  patches: countJs(join(root, 'patches', 'head')),
};

const STABLE_URL = 'noobygains.github.io/stremio-vidaa-tv';
const BETA_URL = 'noobygains.github.io/stremio-vidaa-tv-beta';

const THEMES = {
  dark: { bg: '#140f24', border: '#2b2244', card: '#1f1835', track: '#2a2142', ink: '#f4f0ff', muted: '#b0a6d0', label: '#a99fca' },
  light: { bg: '#ffffff', border: '#e7e1f4', card: '#f5f2fc', track: '#ece7f7', ink: '#17122b', muted: '#625c7a', label: '#6e6987' },
};
const STOPS = [[0, '#7c5cff'], [0.38, '#b84ee0'], [0.68, '#ff3d7f'], [1, '#ff8a3d']];
const FONT = `Inter, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif`;
const W = 1200;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const grad = (id, x1, x2) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="0" x2="${x2}" y2="0">${STOPS.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const text = (x, y, s, { size = 16, weight = 500, fill, anchor = 'start', spacing } = {}) =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${esc(s)}</text>`;
const frame = (h, t, title, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><defs>${defs}</defs>` +
  `<rect x="1" y="1" width="${W - 2}" height="${h - 2}" rx="24" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>${body}</svg>\n`;

// ---- status: what the live build is made of --------------------------------
function status(t) {
  const h = 320;
  const tiles = [
    [FACTS.core, 'Core engine (latest)'],
    [FACTS.legacy, 'Core for older TVs'],
    [String(FACTS.patches), 'VIDAA patch modules'],
  ];
  const layers = ['Theater ' + FACTS.theater + ' interface', 'Core engine', 'VIDAA patch layer', 'Offline cache'];
  let b = text(40, 54, 'WHAT IS LIVE · ONE ADDRESS FOR EVERY TV', { size: 16, weight: 700, fill: t.label, spacing: 2 });
  b += text(36, 166, FACTS.build, { size: 96, weight: 800, fill: 'url(#snum)' });
  b += text(42, 204, 'Current patch build', { fill: t.muted });
  tiles.forEach(([big, small], i) => {
    const x = 450 + i * 240;
    b += `<rect x="${x}" y="80" width="230" height="104" rx="16" fill="${t.card}"/>`;
    b += text(x + 18, 128, big, { size: 30, weight: 800, fill: t.ink });
    b += text(x + 18, 162, small, { fill: t.muted });
  });
  b += `<rect x="40" y="222" width="1120" height="28" rx="14" fill="url(#sbar)"/>`;
  const seg = 1120 / layers.length;
  layers.forEach((name, i) => {
    if (i) b += `<rect x="${40 + seg * i - 1.5}" y="218" width="3" height="36" rx="1.5" fill="${t.bg}"/>`;
    b += text(40 + seg * i + seg / 2, 286, name, { size: 14, weight: 700, fill: t.ink, anchor: 'middle' });
  });
  return frame(h, t, `Live build ${FACTS.build}: core ${FACTS.core}, core ${FACTS.legacy} for older TVs, ${FACTS.patches} VIDAA patch modules, Theater ${FACTS.theater}`,
    grad('sbar', 40, 1160) + grad('snum', 40, 250), b);
}

// ---- channels: stable and beta ----------------------------------------------
function channels(t) {
  const rows = [
    ['STABLE', STABLE_URL, 'For everyone. Tested builds only.', 1],
    ['BETA', BETA_URL, 'New engine versions and fixes land here first.', 0.62],
  ];
  const h = 96 + rows.length * 112;
  let b = text(40, 54, 'RELEASE CHANNELS · PICK ONE PER TV', { size: 16, weight: 700, fill: t.label, spacing: 2 });
  rows.forEach(([name, url, note, fillTo], i) => {
    const y = 80 + i * 112;
    b += `<rect x="40" y="${y}" width="1120" height="96" rx="16" fill="${t.card}"/>`;
    b += `<rect x="60" y="${y + 20}" width="120" height="32" rx="16" fill="url(#cbar)"/>`;
    b += text(120, y + 42, name, { size: 15, weight: 800, fill: '#ffffff', anchor: 'middle', spacing: 1.5 });
    b += text(204, y + 44, url, { size: 24, weight: 800, fill: t.ink });
    b += text(204, y + 74, note, { fill: t.muted });
    b += `<rect x="860" y="${y + 42}" width="270" height="12" rx="6" fill="${t.track}"/>`;
    b += `<rect x="860" y="${y + 42}" width="${270 * fillTo}" height="12" rx="6" fill="url(#cbar2)"/>`;
    b += text(1130, y + 30, i ? 'early access' : 'recommended', { size: 14, weight: 700, fill: t.muted, anchor: 'end' });
  });
  return frame(h, t, `Release channels: stable at ${STABLE_URL}, beta at ${BETA_URL}`, grad('cbar', 60, 180) + grad('cbar2', 860, 1130), b);
}

// ---- formats: what plays directly on the TV ---------------------------------
function formats(t) {
  // [name, share of bar, verdict]; 1 = plays natively, 0.5 = needs a streaming server, 0 = does not play
  const rows = [
    ['H.264 / AVC, up to 4K', 1, 'Plays natively'],
    ['HEVC / H.265, 4K 10-bit', 1, 'Plays natively'],
    ['4K Dolby Vision + HDR10 in MKV', 1, 'Plays natively'],
    ['Dolby Vision + Dolby Atmos in MKV', 1, 'Plays natively'],
    ['VP8 / VP9', 1, 'Plays natively'],
    ['AAC, AC-3, E-AC-3 (Atmos), Opus, FLAC', 1, 'Plays natively'],
    ['AV1', 0.5, 'Needs a streaming server'],
    ['Dolby Vision in MP4', 0, 'Pick an MKV stream'],
    ['Above 4K (8K)', 0, 'Beyond the hardware'],
  ];
  const h = 92 + rows.length * 44 + 20;
  let b = text(40, 54, 'WHAT PLAYS DIRECTLY ON THE TV · MEASURED ON A HISENSE PX1HE', { size: 16, weight: 700, fill: t.label, spacing: 2 });
  rows.forEach(([name, share, verdict], i) => {
    const y = 92 + i * 44;
    b += text(40, y + 15, name, { size: 17, weight: 700, fill: t.ink });
    b += `<rect x="470" y="${y}" width="440" height="20" rx="10" fill="${t.track}"/>`;
    if (share > 0) b += `<rect x="470" y="${y}" width="${440 * share}" height="20" rx="10" fill="url(#fbar)"${share < 1 ? ' opacity="0.75"' : ''}/>`;
    b += text(934, y + 15, verdict, { size: 16, weight: share === 1 ? 700 : 500, fill: share === 1 ? t.ink : t.muted });
  });
  return frame(h, t, 'Formats: H.264, HEVC, Dolby Vision and Atmos in MKV, VP9 and common audio play natively; AV1 needs a streaming server; Dolby Vision in MP4 and 8K do not play',
    grad('fbar', 470, 910), b);
}

export function render() {
  const out = {};
  for (const [name, fn] of Object.entries({ status, channels, formats })) {
    for (const [theme, t] of Object.entries(THEMES)) out[`${name}-${theme}.svg`] = fn(t);
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true });
  for (const [file, svg] of Object.entries(render())) {
    writeFileSync(join(OUT, file), svg);
    console.log('wrote docs/readme/' + file);
  }
}
