"""Draw the app icons (crescent on the cover green, gold frame) with PIL.
Usage: python -I make_icons.py <outdir>   → icon-192.png, icon-512.png, icon-180.png (apple), favicon-32.png
"""
import sys, os, math
from PIL import Image, ImageDraw

out = sys.argv[1]; os.makedirs(out, exist_ok=True)
S = 1024
COVER, COVER2, GOLD, GOLD2 = (29, 74, 59), (18, 51, 40), (176, 141, 60), (216, 183, 101)

img = Image.new("RGB", (S, S), COVER)
d = ImageDraw.Draw(img)
for y in range(S):                       # diagonal-ish gradient
    t = y / S
    c = tuple(round(COVER[i] * (1 - t) + COVER2[i] * t) for i in range(3))
    d.line([(0, y), (S, y)], fill=c)

# frame inside the maskable safe zone (80%)
m = int(S * 0.13)
d.rounded_rectangle([m, m, S - m, S - m], radius=70, outline=GOLD, width=14)
d.rounded_rectangle([m + 30, m + 30, S - m - 30, S - m - 30], radius=48, outline=GOLD2, width=5)

# crescent: gold disc minus an offset disc
cx, cy, r = S * 0.5, S * 0.5, S * 0.24
moon = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(moon)
md.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
ox, oy, r2 = cx + r * 0.42, cy - r * 0.22, r * 0.86
md.ellipse([ox - r2, oy - r2, ox + r2, oy + r2], fill=0)
img.paste(Image.new("RGB", (S, S), GOLD2), (0, 0), moon)

# small eight-point star near the crescent opening
sx, sy, R1, R2 = cx + r * 0.62, cy + r * 0.05, S * 0.055, S * 0.024
pts = []
for k in range(16):
    a = math.pi / 8 * k - math.pi / 2
    rr = R1 if k % 2 == 0 else R2
    pts.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
d.polygon(pts, fill=GOLD2)

for size, name in ((512, "icon-512.png"), (192, "icon-192.png"), (180, "icon-180.png"), (32, "favicon-32.png")):
    img.resize((size, size), Image.LANCZOS).save(os.path.join(out, name), optimize=True)
print("icons written to", out)
