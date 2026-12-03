// The README cards (docs/readme/*.svg) carry version numbers read from
// package.json and UPSTREAM.lock.json. This fails when they are stale:
// run `node scripts/brand/make_readme_cards.mjs` and commit the result.
const { test, expect } = require('@playwright/test');
const { readFileSync } = require('fs');
const { join } = require('path');
const { pathToFileURL } = require('url');

const root = join(__dirname, '..');

test('README cards match the current versions', async () => {
  const { render, FACTS } = await import(pathToFileURL(join(root, 'scripts', 'brand', 'make_readme_cards.mjs')).href);
  const cards = render();
  expect(Object.keys(cards).length).toBe(6);
  for (const [file, svg] of Object.entries(cards)) {
    const onDisk = readFileSync(join(root, 'docs', 'readme', file), 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk, `${file} is stale: run node scripts/brand/make_readme_cards.mjs`).toBe(svg);
  }
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  expect(readme).toContain(`stremio-core-web@${FACTS.core}`);
  for (const name of ['status', 'channels', 'formats']) {
    expect(readme).toContain(`docs/readme/${name}-dark.svg`);
    expect(readme).toContain(`docs/readme/${name}-light.svg`);
  }
});
