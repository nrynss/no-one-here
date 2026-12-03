#!/usr/bin/env python3
"""Episode 2 (Night Desk): draws public/artefacts/night-desk/fax-f1.png, the handover sheet (fragment F1).

    python3 scripts/gen-fax-night-desk.py     (needs Pillow and a monospace TTF; see FONTS)

Thermal-paper look as in gen-fax.py. The sheet lists four calls with their logged times. Only the third row
shows a usable extension (EXT 403, circled). The second row carries a struck-out decoy (EXT 217). The other two
rows are blank on purpose. The footer is the clock-order note. Output is deterministic. PNG only, no SVG.
"""
import random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = [
    "/usr/share/fonts/noto/NotoSansMono-Regular.ttf",
    "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
    "/usr/share/fonts/dejavu/DejaVuSansMono.ttf",
]
OUT = "public/artefacts/night-desk/fax-f1.png"
W, H = 720, 960
random.seed(2001)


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
d.text((24, 14), "12/13/2001  04:58   NIGHT DESK  ->  [NO NUMBER]   P.1/1", font=font(14), fill=ink)
d.line((24, 38, W - 24, 38), fill=ink, width=2)
d.text((60, 80), "NIGHT DESK - HANDOVER - 12/13 DEC", font=font(26), fill=ink)
d.line((60, 124, W - 60, 124), fill=ink, width=1)
d.text((60, 160), "SEAT 1:  wren19", font=font(24), fill=ink)
d.text((60, 214), "SEAT 2:", font=font(24), fill=ink)
d.line((190, 238, W - 80, 238), fill=ink, width=2)
d.text((60, 320), "CALLS TAKEN", font=font(22), fill=ink)
d.line((60, 352, W - 60, 352), fill=ink, width=1)
ROWS = [
    ("1.", "00:07", "EXT ___"),
    ("2.", "01:19", "EXT 217"),
    ("3.", "02:41", "EXT 403"),
    ("4.", "03:58", "EXT ___"),
]
ROW_Y = [388, 458, 528, 598]
for (n, t, e), y in zip(ROWS, ROW_Y):
    d.text((70, y), n, font=font(28), fill=ink)
    d.text((130, y), t, font=font(28), fill=ink)
    d.text((300, y), e, font=font(28), fill=ink)
# Row 2: the decoy is struck through, twice, by hand.
d.line((296, ROW_Y[1] + 20, 470, ROW_Y[1] + 14), fill=ink, width=3)
d.line((298, ROW_Y[1] + 24, 468, ROW_Y[1] + 19), fill=ink, width=2)
# Row 3: EXT 403 circled by a wobbling pen (a few overlapping ellipses).
for k in range(3):
    j = lambda: random.randint(-5, 5)
    d.ellipse((288 + j(), ROW_Y[2] - 10 + j(), 482 + j(), ROW_Y[2] + 46 + j()), outline=ink, width=3)
d.line((60, 660, W - 60, 660), fill=ink, width=1)
d.text((24, H - 54), "-- END OF SHEET --", font=font(16), fill=ink)

# Footer note, written by hand: drawn on its own layer, then rotated in.
note = Image.new("L", (640, 80), 0)
nd = ImageDraw.Draw(note)
nd.text((6, 6), "Read the desk back the way it rang.", font=font(24), fill=255)
nd.text((6, 40), "Earliest first. - T.", font=font(24), fill=255)
note = note.rotate(3, expand=True, resample=Image.BICUBIC)
paper.paste(70, (50, 740), note)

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
