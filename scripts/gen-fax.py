#!/usr/bin/env python3
"""Task 14.5: draws public/artefacts/wakefield/fax-f1.png, the Operations Ledger fax (fragment F1).

    python3 scripts/gen-fax.py            (needs Pillow and a monospace TTF; see FONTS)

Thermal-paper look: warm grey stock, grey toner, banding, speckle, a skewed scan. The text is
the F1 fragment from core/case/generator.ts for seed 0: group 314, the recovery list FAX / LINE / SITE
and the marginal note. Output is deterministic (fixed random seed). PNG only, no SVG.
"""
import random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = [
    "/usr/share/fonts/noto/NotoSansMono-Regular.ttf",
    "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
    "/usr/share/fonts/dejavu/DejaVuSansMono.ttf",
]
OUT = "public/artefacts/wakefield/fax-f1.png"
W, H = 720, 960
random.seed(2002)


def font(size):
    for p in FONTS:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    raise SystemExit("no monospace font found; edit FONTS")


paper = Image.new("L", (W, H), 226)
d = ImageDraw.Draw(paper)
ink = 42
d.text((24, 14), "03/14/2002  23:41   OVERTONE OPS  ->  [NO NUMBER]   P.1/2", font=font(14), fill=ink)
d.line((24, 38, W - 24, 38), fill=ink, width=2)
d.text((60, 90), "OVERTONE INTERACTIVE", font=font(30), fill=ink)
d.text((60, 132), "OPERATIONS LEDGER  /  LOG", font=font(22), fill=ink)
d.line((60, 168, W - 60, 168), fill=ink, width=1)
d.text((60, 200), "ENTRY 0417          STATUS: OPEN", font=font(20), fill=ink)
d.text((60, 270), "GROUP", font=font(34), fill=ink)
d.text((200, 262), "314", font=font(64), fill=ink)
d.text((60, 380), "RECOVERY LIST", font=font(22), fill=ink)
for i, row in enumerate(["1.  FAX", "2.  LINE", "3.  SITE"]):
    d.text((90, 430 + i * 52), row, font=font(32), fill=ink)
d.text((60, 640), "NOTE TO NIGHT SHIFT: THE LINE STAYS OPEN.", font=font(16), fill=ink)
d.text((60, 668), "DO NOT HANG UP ON HER.", font=font(16), fill=ink)
d.text((24, H - 54), "-- PAGE 2 NOT RECEIVED --", font=font(16), fill=ink)

# Marginal note, written by hand: drawn on its own layer, then rotated in.
note = Image.new("L", (400, 70), 0)
nd = ImageDraw.Draw(note)
nd.text((6, 8), "read them back to front -", font=font(24), fill=255)
nd.text((120, 38), "she always did.", font=font(24), fill=255)
note = note.rotate(4, expand=True, resample=Image.BICUBIC)
paper.paste(70, (250, 760), note)

# Thermal fade: horizontal banding, speckle, fold shadow, a slight skew.
px = paper.load()
for y in range(H):
    band = 0 if (y // 3) % 11 else -10
    for x in range(W):
        v = px[x, y] + band + random.randint(-7, 7)
        if random.random() < 0.0025:
            v -= 70
        px[x, y] = max(0, min(255, v))
d = ImageDraw.Draw(paper)
d.line((0, 478, W, 478), fill=206, width=2)
for x in (0, 1, 2, W - 3, W - 2, W - 1):
    d.line((x, 0, x, H), fill=150)
paper = paper.rotate(-0.6, resample=Image.BICUBIC, fillcolor=150).filter(ImageFilter.GaussianBlur(0.6))
paper.save(OUT, optimize=True)
print("wrote", OUT)
