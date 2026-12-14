"""Generates the original app icons (SPEC 3.7): webos/icons/icon.png (80x80) and largeIcon.png (130x130).

Design (beta.24, "Prism on glass", chosen by the user): a graphite glass rounded square (vertical gradient #3a3e47 -> #101216,
a faint white inner edge, a soft white sheen across the top) holding an "E" made of a gradient stem (gold #ffd27a -> amber
#f08a3c -> coral #e2564f) and three slanted bars in gold #ffc95e, amber #f08a3c and coral #e2564f. Drawn from shapes on a
100-unit grid (no fonts), 8x supersampled. Original artwork: no Stremio, Netflix or Apple marks.
Usage: python tools/make-icons.py
"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'webos', 'icons')

GRAPHITE_TOP = (0x3A, 0x3E, 0x47)
GRAPHITE_BOTTOM = (0x10, 0x12, 0x16)
GOLD = (0xFF, 0xC9, 0x5E)
AMBER = (0xF0, 0x8A, 0x3C)
CORAL = (0xE2, 0x56, 0x4F)
STEM = [(0.0, (0xFF, 0xD2, 0x7A)), (0.5, AMBER), (1.0, CORAL)]


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def ramp(stops, t):
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        if t <= t1:
            return lerp(c0, c1, 0 if t1 == t0 else (t - t0) / (t1 - t0))
    return stops[-1][1]


def vgradient(w, h, stops, alpha=255):
    g = Image.new('RGBA', (w, h))
    px = g.load()
    for y in range(h):
        c = ramp(stops, y / max(1, h - 1))
        for x in range(w):
            px[x, y] = c + (alpha,)
    return g


def mask_of(size, draw_fn):
    m = Image.new('L', size, 0)
    draw_fn(ImageDraw.Draw(m))
    return m


def draw_icon(size):
    s = 8
    big = size * s
    u = big / 100.0
    P = lambda pts: [(x * u, y * u) for x, y in pts]
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))

    # glass body: rounded square, graphite vertical gradient
    body = mask_of((big, big), lambda d: d.rounded_rectangle([0, 0, big - 1, big - 1], radius=22 * u, fill=255))
    img.paste(vgradient(big, big, [(0.0, GRAPHITE_TOP), (1.0, GRAPHITE_BOTTOM)]), (0, 0), body)

    # faint white inner edge
    edge = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(edge).rounded_rectangle([1 * u, 1 * u, 99 * u, 99 * u], radius=21 * u, outline=(255, 255, 255, 31), width=max(1, int(1 * u)))
    img = Image.alpha_composite(img, edge)

    d = ImageDraw.Draw(img)
    # the "E": three slanted bars, then the gradient stem over their left ends
    d.polygon(P([(33, 22), (76, 22), (72, 33), (33, 33)]), fill=GOLD + (255,))
    d.polygon(P([(33, 44.5), (68, 44.5), (64, 55.5), (33, 55.5)]), fill=AMBER + (255,))
    d.polygon(P([(33, 67), (76, 67), (72, 78), (33, 78)]), fill=CORAL + (255,))
    x0, y0, x1, y1 = int(24 * u), int(22 * u), int(36 * u), int(78 * u)
    stem_mask = mask_of((x1 - x0, y1 - y0), lambda dm: dm.rounded_rectangle([0, 0, x1 - x0 - 1, y1 - y0 - 1], radius=2 * u, fill=255))
    img.paste(vgradient(x1 - x0, y1 - y0, STEM), (x0, y0), stem_mask)

    # soft sheen over the top of the glass: white 18% fading to 0, under a gentle curve, clipped to the body
    sheen_shape = []
    for i in range(41):  # quadratic edge from (94,40) through control (50,52) to (6,40)
        t = i / 40.0
        x = (1 - t) ** 2 * 94 + 2 * (1 - t) * t * 50 + t ** 2 * 6
        y = (1 - t) ** 2 * 40 + 2 * (1 - t) * t * 52 + t ** 2 * 40
        sheen_shape.append((x, y))
    sheen_mask = mask_of((big, big), lambda dm: dm.polygon(P([(6, 6), (94, 6)] + sheen_shape), fill=255))
    sheen_mask = Image.composite(sheen_mask, Image.new('L', (big, big), 0), body)
    fade = Image.new('L', (big, big))
    fp = fade.load()
    for y in range(big):
        a = int(round(46 * max(0.0, 1 - (y / u - 6) / 46.0)))  # 18% of 255 at the top, 0 at the curve's lowest point
        for x in range(big):
            fp[x, y] = a
    sheen_alpha = Image.composite(fade, Image.new('L', (big, big), 0), sheen_mask)
    sheen = Image.new('RGBA', (big, big), (255, 255, 255, 0))
    sheen.putalpha(sheen_alpha)
    img = Image.alpha_composite(img, sheen)

    return img.resize((size, size), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, size in (('icon.png', 80), ('largeIcon.png', 130)):
        path = os.path.join(OUT, name)
        draw_icon(size).save(path, 'PNG', optimize=True)
        print('wrote', os.path.normpath(path), size)


if __name__ == '__main__':
    main()
