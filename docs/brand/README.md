# Brand assets

## The mark

`emblem.png` is a play-button triangle cut from black obsidian glass, facets catching violet and cyan with a hot amber core, the same light as a laser projector throwing onto a dark wall. Rendered, not drawn, so it reads as a physical object at every size.

Rendered locally with **Z-Image-Turbo** (Apache 2.0) in ComfyUI 0.41 on an RTX 5090: 8 steps, `res_multistep`, cfg 1, 1024×1024, seed `7003`. Prompt:

> A premium brand emblem: a glossy play-button triangle carved from black obsidian glass with razor-sharp bevelled facets, edges glowing electric violet and cyan, a hot amber core light leaking through the facets, a thin beam of light projecting from it like a laser projector, floating on a pure black background, volumetric light haze, cinematic studio lighting, octane render, ultra detailed, centered, no text

Nine candidates were rendered and compared on a contact sheet (six of this motif, three of a projector body throwing light onto a screen). The projector renders looked like product photography and carried stray text; among the triangles, seed 7003 is the one that reads as a play button at a glance, with the cleanest facets and a beam that points into the wordmark.

## Derived files

Built by `python scripts/brand/make_hero.py` from the emblem, so they can be regenerated pixel for pixel:

| File | Size | Use |
|---|---|---|
| `hero.png` | 1600×640, rounded corners, transparent outside | README header, shown at full width |
| `social-preview.png` | 1280×640 | GitHub repository social preview (Settings → Social preview) |

## Type and colour

- Palette (shared by the banner and the README cards in `docs/readme/`): violet `#7c5cff` → magenta `#b84ee0` → pink `#ff3d7f` → orange `#ff8a3d`, on a dusk sky that starts at `#140f24`. Text `#f4f0ff`, muted `#b0a6d0`.
- Headline: **Unbounded** ExtraBold (SIL Open Font License). Labels and body: **JetBrains Mono** (SIL OFL). Both are vendored in `fonts/` as static instances, with their licence files.
- The emblem render sits on black, so the script screen-blends it onto the sky.
- The banner carries no version numbers. Those live in the status card, which is generated from `package.json` and `UPSTREAM.lock.json`.

## README cards

`node scripts/brand/make_readme_cards.mjs` writes `docs/readme/{status,channels,formats}-{dark,light}.svg`. The README picks the dark or light file with `<picture>`. Re-run it after a core sync or a `siteVersion` bump; `tests/readme-cards.spec.js` fails while the committed cards are stale.

Stremio is made by Smart Code OOD (Sofia); this build is an independent community port, and the mark deliberately shares nothing with Stremio's own logo.
