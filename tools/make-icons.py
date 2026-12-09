"""Generates the original app icons (SPEC 3.7): webos/icons/icon.png (80x80) and largeIcon.png (130x130).

Design: rounded navy (#14202e) square, gold (#f5b43c, the app's focus colour) TV-screen outline, bold white "E" drawn from rectangles
(no font dependency), small amber (#ffb703) dot top-right. No purple, no play triangle, no Stremio artwork.
Usage: python tools/make-icons.py
"""
import os
from PIL import Image, ImageDraw

NAVY = (0x14, 0x20, 0x2E, 255)
TEAL = (0xF5, 0xB4, 0x3C, 255)  # gold since beta.8 (name kept)
AMBER = (0xFF, 0xB7, 0x03, 255)
WHITE = (255, 255, 255, 255)

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'webos', 'icons')


def draw_icon(size):
    s = 8  # supersampling
    big = size * s
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    u = big / 100.0  # 100-unit design grid

    # rounded square background
    d.rounded_rectangle([0, 0, big - 1, big - 1], radius=int(18 * u), fill=NAVY)

    # TV screen outline
    d.rounded_rectangle([int(14 * u), int(22 * u), int(86 * u), int(70 * u)], radius=int(8 * u),
                        outline=TEAL, width=int(5 * u))
    # TV stand
    d.rounded_rectangle([int(38 * u), int(76 * u), int(62 * u), int(81 * u)], radius=int(2.5 * u), fill=TEAL)

    # bold white "E"
    x0, x1 = 36, 62
    top, bottom = 31, 61
    t = 6.5  # stroke thickness
    d.rectangle([int(x0 * u), int(top * u), int((x0 + t) * u), int(bottom * u)], fill=WHITE)            # spine
    d.rectangle([int(x0 * u), int(top * u), int(x1 * u), int((top + t) * u)], fill=WHITE)               # top bar
    mid = (top + bottom) / 2.0
    d.rectangle([int(x0 * u), int((mid - t / 2) * u), int((x1 - 3) * u), int((mid + t / 2) * u)], fill=WHITE)  # middle
    d.rectangle([int(x0 * u), int((bottom - t) * u), int(x1 * u), int(bottom * u)], fill=WHITE)         # bottom bar

    # amber dot, top-right
    r = 6.5
    cx, cy = 79, 21
    d.ellipse([int((cx - r) * u), int((cy - r) * u), int((cx + r) * u), int((cy + r) * u)], fill=AMBER)

    return img.resize((size, size), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, size in (('icon.png', 80), ('largeIcon.png', 130)):
        path = os.path.join(OUT, name)
        draw_icon(size).save(path, 'PNG', optimize=True)
        print('wrote', os.path.normpath(path), size)


if __name__ == '__main__':
    main()
