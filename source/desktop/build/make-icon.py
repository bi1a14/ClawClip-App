#!/usr/bin/env python3
"""
Builds the Clipwave desktop icons and installer artwork from code (no binary
source assets needed):
  - build/icon.ico              multi-size Windows icon (16..256 px)
  - build/icon.png              512 px preview
  - build/installerSidebar.bmp  NSIS installer sidebar (164x314)
  - build/uninstallerSidebar.bmp

Usage:  python make-icon.py
Requires: Pillow  (pip install pillow)
"""

import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
LIME = (214, 255, 63, 255)
INK = (10, 10, 13, 255)


def logo_image(size=1024):
    """The Clipwave mark: lime rounded square + scissors-style cross + two
    handle rings. Drawn at high resolution, then downscaled smoothly."""
    S = 8  # supersample factor over 1024 space -> draw in 1024 * 1 space, fine
    n = size
    k = n / 64.0
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # rounded square
    d.rounded_rectangle([0, 0, n - 1, n - 1], radius=16 * k, fill=LIME)
    ink = INK
    lw = int(round(6 * k))
    # cross lines with round caps
    for (x1, y1, x2, y2) in [(21, 22, 43, 42), (43, 22, 21, 42)]:
        ax, ay, bx, by = x1 * k, y1 * k, x2 * k, y2 * k
        d.line([ax, ay, bx, by], fill=ink, width=lw)
        r = lw / 2.0
        d.ellipse([ax - r, ay - r, ax + r, ay + r], fill=ink)
        d.ellipse([bx - r, by - r, bx + r, by + r], fill=ink)
    # two handle rings
    rw = int(round(4.5 * k))
    for cy in (19, 45):
        cx = 17 * k
        cyy = cy * k
        rr = 5.5 * k
        d.ellipse([cx - rr, cyy - rr, cx + rr, cyy + rr], outline=ink, width=rw)
    return img


def build_icon():
    big = logo_image(1024)
    big.save(os.path.join(HERE, "icon.png"))
    big.resize((512, 512), Image.LANCZOS).save(os.path.join(HERE, "icon-512.png"))
    sizes = [256, 128, 64, 48, 32, 24, 20, 16]
    frames = [big.resize((s, s), Image.LANCZOS) for s in sizes]
    # Pillow writes every size we give it into the .ico directory.
    frames[0].save(
        os.path.join(HERE, "icon.ico"),
        format="ICO",
        sizes=[(s, s) for s in sizes],
        append_images=frames[1:],
    )
    print("wrote icon.ico + icon.png")


def font(name, size):
    for folder in (r"C:\Windows\Fonts", os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "Fonts")):
        p = os.path.join(folder, name)
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            pass
    return ImageFont.load_default()


def build_sidebar(name, heading, lines, accent_bar=True):
    W, H = 164, 314
    img = Image.new("RGB", (W, H), (14, 16, 22))
    px = img.load()
    # vertical gradient + soft lime glow near the bottom
    for y in range(H):
        t = y / (H - 1)
        r = int(16 + 6 * t)
        g = int(18 + 7 * t)
        b = int(26 + 9 * t)
        for x in range(W):
            glow = max(0.0, 1.0 - (((x - W / 2) / 110.0) ** 2 + ((y - (H + 20)) / 120.0) ** 2))
            rr = min(255, int(r + glow * 34))
            gg = min(255, int(g + glow * 46))
            bb = min(255, int(b + glow * 6))
            px[x, y] = (rr, gg, bb)
    d = ImageDraw.Draw(img)
    if accent_bar:
        d.rectangle([0, 0, W, 4], fill=(214, 255, 63))
    # logo
    logo = logo_image(512).resize((64, 64), Image.LANCZOS)
    img.paste(logo, (18, 26), logo)
    f_title = font("segoeuib.ttf", 22)
    f_small = font("segoeui.ttf", 10)
    f_head = font("segoeuib.ttf", 15)
    f_body = font("segoeui.ttf", 11)
    d.text((18, 102), "ClawClip", font=f_title, fill=(246, 247, 250))
    d.text((19, 130), "LOCAL CLIPPING STUDIO", font=f_small, fill=(214, 255, 63))
    d.line([18, 156, 60, 156], fill=(214, 255, 63), width=2)
    y = 174
    d.text((18, y), heading, font=f_head, fill=(246, 247, 250))
    y += 26
    for line in lines:
        d.text((18, y), line, font=f_body, fill=(160, 168, 185))
        y += 16
    d.text((18, H - 26), "Stays on this PC", font=f_body, fill=(110, 118, 136))
    out = os.path.join(HERE, name)
    img.save(out, format="BMP")
    print("wrote", name, img.size)


if __name__ == "__main__":
    build_icon()
    build_sidebar(
        "installerSidebar.bmp",
        "Install ClawClip",
        ["Your local video", "clipping studio.", "", "No accounts.", "No cloud uploads."],
    )
    build_sidebar(
        "uninstallerSidebar.bmp",
        "Leaving so soon?",
        ["Your projects and", "exported clips in", "your data folder are", "kept unless you", "delete them."],
    )
