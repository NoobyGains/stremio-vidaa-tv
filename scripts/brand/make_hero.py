"""Composite the README hero banner (and the GitHub social preview) from a rendered emblem.

The emblem is rendered locally with Z-Image-Turbo (prompt and seed in
docs/brand/README.md); this script only lays it out and sets the type, so the
banner can be rebuilt pixel for pixel.

    python scripts/brand/make_hero.py
    python scripts/brand/make_hero.py --bg docs/brand/emblem.png --out docs/brand/hero.png --social docs/brand/social-preview.png

Fonts: Unbounded ExtraBold (wordmark) and JetBrains Mono (tagline), static
instances of the SIL OFL fonts, vendored in docs/brand/fonts/. Pillow is the only dependency.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BRAND = REPO_ROOT / "docs" / "brand"
FONTS = BRAND / "fonts"

WORD = "Stremio"
SUB = "for Hisense & VIDAA TVs"
TAGLINE = "Full Stremio with 4K Dolby Vision on your projector"
# No version numbers in the artwork: they went stale last time (the README's
# status card, generated from the lock file, carries them instead).
PILLS = ["HISENSE \u00b7 VIDAA OS", "NO DEVELOPER MODE"]
HEAD = ["Stremio for Hisense", "& VIDAA TVs."]
ACCENT = "4K Dolby Vision."
BLURB = ["The full Stremio TV app for Hisense laser projectors and VIDAA",
         "TVs. Open one address in the TV browser and sign in."]
CARD_LABEL = "OPEN IN THE TV BROWSER"
CARD_TEXT = "noobygains.github.io/stremio-vidaa-tv"

W, H = 1600, 640          # 2x of the 800x320 the README shows
BG = (20, 15, 36)         # #140f24, the README cards' background
INK, MUTED = (244, 240, 255), (176, 166, 208)
# The README palette (shared with docs/readme/*.svg): violet -> magenta -> pink -> orange.
C_VIOLET, C_MAGENTA, C_PINK, C_AMBER = (124, 92, 255), (184, 78, 224), (255, 61, 127), (255, 138, 61)
GRADIENT = [C_VIOLET, C_MAGENTA, C_PINK, C_AMBER]
ACCENT_GRADIENT = [C_AMBER, C_PINK, C_MAGENTA]
SKY = [(0.0, (16, 12, 32)), (0.45, (38, 24, 92)), (0.8, (112, 52, 160)), (1.0, (232, 92, 150))]


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size)


def fit(draw, text, name, start, floor, max_width):
    """The largest size from *start* down to *floor* at which *text* fits *max_width*."""
    size = start
    while size > floor:
        f = font(name, size)
        if draw.textlength(text, font=f) <= max_width:
            return f
        size -= 1
    return font(name, floor)


def cover(im, w, h, anchor=0.5):
    scale = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    x = round((im.width - w) * anchor)
    y = (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))


def horizontal_gradient(w, h, stops):
    grad = Image.new("RGB", (w, 1))
    px = grad.load()
    n = len(stops) - 1
    for x in range(w):
        t = x / max(w - 1, 1) * n
        i = min(int(t), n - 1)
        f = t - i
        a, b = stops[i], stops[i + 1]
        px[x, 0] = tuple(round(a[k] + (b[k] - a[k]) * f) for k in range(3))
    return grad.resize((w, h))


def place_emblem(emblem_path, size=600, x=70):
    """Dark canvas, square render on the left, its right edge faded into the
    canvas so the render's own background never shows a seam."""
    canvas = Image.new("RGB", (W, H), BG)
    em = cover(Image.open(emblem_path).convert("RGB"), size, size)
    fade = Image.new("L", (size, 1), 255)
    px = fade.load()
    for i in range(size):
        t = i / (size - 1)
        px[i, 0] = 255 if t < 0.62 else round(255 * max(0.0, 1 - (t - 0.62) / 0.38))
    fade = fade.resize((size, size))
    canvas.paste(em, (x, (H - size) // 2), fade)
    return canvas


def gradient_text(canvas, text, f, xy, glow_colour, glow_radius=28, glow_strength=0.55, stops=None):
    """Draw *text* filled with the brand gradient over a soft glow."""
    mask = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(mask).text(xy, text, font=f, fill=255)
    glow = mask.filter(ImageFilter.GaussianBlur(glow_radius))
    canvas = Image.composite(Image.new("RGB", canvas.size, glow_colour), canvas, glow.point(lambda v: v * glow_strength))
    bbox = mask.getbbox()
    stops = stops or GRADIENT
    grad = horizontal_gradient(bbox[2] - bbox[0], canvas.height, stops)
    grad_full = Image.new("RGB", canvas.size, stops[0])
    grad_full.paste(grad, (bbox[0], 0))
    return Image.composite(grad_full, canvas, mask)


def round_corners(im, radius):
    im = im.convert("RGBA")
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=radius, fill=255)
    im.putalpha(mask)
    return im


def night_sky(w, h, seed=7003):
    """Vertical dusk gradient, a few stars, and a soft cloud bank along the bottom."""
    import random
    col = Image.new("RGB", (1, h))
    px = col.load()
    for y in range(h):
        t = y / (h - 1)
        for i in range(len(SKY) - 1):
            (t0, a), (t1, b) = SKY[i], SKY[i + 1]
            if t <= t1:
                f = (t - t0) / (t1 - t0)
                px[0, y] = tuple(round(a[k] + (b[k] - a[k]) * f) for k in range(3))
                break
    sky = col.resize((w, h)).convert("RGBA")
    rnd = random.Random(seed)
    stars = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(stars)
    for _ in range(110):
        x, y = rnd.randrange(w), rnd.randrange(int(h * 0.62))
        r = rnd.choice([1, 1, 1, 2])
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, rnd.randrange(70, 200)))
    sky = Image.alpha_composite(sky, stars)
    for rim, fill, base in (((255, 150, 190, 255), (86, 50, 150, 255), h - 52), (None, (58, 36, 118, 255), h - 22)):
        layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        x = -40
        while x < w + 80:
            r = rnd.randrange(44, 92)
            if rim:
                d.ellipse((x - r - 3, base - r - 3, x + r + 3, base + r + 3), fill=rim)
            x += int(r * 1.25)
        rnd2 = random.Random(seed + base)
        x = -40
        rnd.seed(seed + base)
        layer2 = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d2 = ImageDraw.Draw(layer2)
        while x < w + 80:
            r = rnd.randrange(44, 92)
            d2.ellipse((x - r, base - r, x + r, base + r), fill=fill)
            x += int(r * 1.25)
        d2.rectangle((0, base, w, h), fill=fill)
        if rim:
            # redraw the rim with the same radii so it hugs the fill
            rnd.seed(seed + base)
            layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            d = ImageDraw.Draw(layer)
            x = -40
            while x < w + 80:
                r = rnd.randrange(44, 92)
                d.ellipse((x - r - 3, base - r - 3, x + r + 3, base + r + 3), fill=rim)
                x += int(r * 1.25)
            sky = Image.alpha_composite(sky, layer)
        sky = Image.alpha_composite(sky, layer2)
    return sky.convert("RGB")


def screen_emblem(canvas, emblem_path, size, x, y):
    """The emblem render sits on pure black: screen-blend it so only its light lands on the sky."""
    from PIL import ImageChops
    em = cover(Image.open(emblem_path).convert("RGB"), size, size)
    # The render's "black" is really ~8% grey: clip it to true black, and feather
    # the square's edges, so no rectangle shows against the sky.
    em = em.point(lambda v: max(0, v - 26) * 255 // 229)
    feather = Image.new("L", (size, size), 0)
    m = size // 9
    ImageDraw.Draw(feather).rectangle((m, m, size - m, size - m), fill=255)
    feather = feather.filter(ImageFilter.GaussianBlur(m // 2))
    em = Image.composite(em, Image.new("RGB", (size, size), (0, 0, 0)), feather)
    region = canvas.crop((x, y, x + size, y + size))
    canvas.paste(ImageChops.screen(region, em), (x, y))
    return canvas


def pill(canvas, xy, text, f):
    d = ImageDraw.Draw(canvas, "RGBA")
    w = d.textlength(text, font=f)
    x, y = xy
    box = (x, y, x + w + 44, y + 46)
    d.rounded_rectangle(box, radius=23, fill=(20, 15, 36, 120), outline=(255, 120, 170, 230), width=2)
    d.text((x + 22, y + 12), text, font=f, fill=INK)
    return box[2]


def build_banner(bg_path, out_path, text_x=64):
    canvas = night_sky(W, H)
    canvas = screen_emblem(canvas, bg_path, 620, W - 640, 0)
    pf = font("JetBrainsMono-Medium.ttf", 19)
    x = text_x
    for p in PILLS:
        x = pill(canvas, (x, 52), p, pf) + 14
    draw = ImageDraw.Draw(canvas)
    hf = font("Unbounded-ExtraBold.ttf", 62)
    draw.text((text_x, 124), HEAD[0], font=hf, fill=(255, 255, 255))
    draw.text((text_x, 200), HEAD[1], font=hf, fill=(255, 255, 255))
    canvas = gradient_text(canvas, ACCENT, font("Unbounded-ExtraBold.ttf", 74), (text_x, 282), C_PINK, 26, 0.35, ACCENT_GRADIENT)
    draw = ImageDraw.Draw(canvas)
    bf = font("JetBrainsMono-Medium.ttf", 22)
    for i, line in enumerate(BLURB):
        draw.text((text_x, 392 + i * 32), line, font=bf, fill=INK)
    # address card with a gradient bar
    d = ImageDraw.Draw(canvas, "RGBA")
    cx0, cy0, cx1, cy1 = text_x, 492, text_x + 860, 580
    d.rounded_rectangle((cx0, cy0, cx1, cy1), radius=20, fill=(20, 15, 36, 236), outline=(255, 255, 255, 70), width=2)
    d.ellipse((cx0 + 24, cy0 + 17, cx0 + 40, cy0 + 33), fill=C_AMBER + (255,))
    d.text((cx0 + 52, cy0 + 14), CARD_LABEL, font=font("JetBrainsMono-Medium.ttf", 18), fill=INK)
    d.text((cx0 + 24, cy0 + 46), CARD_TEXT, font=font("JetBrainsMono-Medium.ttf", 24), fill=(255, 255, 255))
    bx0, bx1, by = cx0 + 600, cx1 - 28, cy0 + 54
    bar = horizontal_gradient(bx1 - bx0, 14, GRADIENT)
    mask = Image.new("L", bar.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, bar.width - 1, 13), radius=7, fill=255)
    canvas.paste(bar, (bx0, by), mask)
    canvas = round_corners(canvas, 32)
    canvas.save(out_path, optimize=True)
    return canvas


def build_social_preview(bg_path, out_path):
    """GitHub's social preview is 1280x640: emblem centred high, wordmark below."""
    canvas = night_sky(1280, 640)
    canvas = screen_emblem(canvas, bg_path, 400, (1280 - 400) // 2, 0)
    word_font = font("Unbounded-ExtraBold.ttf", 92)
    d = ImageDraw.Draw(canvas)
    tw = d.textlength(WORD, font=word_font)
    canvas = gradient_text(canvas, WORD, word_font, ((1280 - tw) / 2, 372), C_PINK, 24, 0.35, ACCENT_GRADIENT)
    d = ImageDraw.Draw(canvas)
    sf = font("Unbounded-ExtraBold.ttf", 40)
    d.text(((1280 - d.textlength(SUB, font=sf)) / 2, 492), SUB, font=sf, fill=(226, 232, 240))
    tf = font("JetBrainsMono-Medium.ttf", 24)
    d.text(((1280 - d.textlength(TAGLINE, font=tf)) / 2, 566), TAGLINE, font=tf, fill=(203, 213, 225))
    canvas.save(out_path, optimize=True)
    return canvas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bg", default=str(BRAND / "emblem.png"))
    ap.add_argument("--out", default=str(BRAND / "hero.png"))
    ap.add_argument("--text-x", type=int, default=64)
    ap.add_argument("--social", default=str(BRAND / "social-preview.png"), help="path for the 1280x640 GitHub social preview; '' to skip")
    a = ap.parse_args()
    banner = build_banner(a.bg, a.out, a.text_x)
    print("wrote", a.out, banner.size)
    if a.social:
        build_social_preview(a.bg, a.social)
        print("wrote", a.social)


if __name__ == "__main__":
    main()
