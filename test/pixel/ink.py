"""Where the ink sits inside an element screenshot: offset of the glyph's box centre from the element's centre.
Usage: python3 ink.py <dpr> <shape> <png>...   shape = circle | rect
Prints: file dx dy (CSS px) ink-w ink-h"""
import sys
from PIL import Image
from collections import Counter

dpr = float(sys.argv[1]); shape = sys.argv[2]
for f in sys.argv[3:]:
    im = Image.open(f).convert('RGB'); W, H = im.size
    px = im.load()
    inset = int(3 * dpr)
    cx, cy = W / 2, H / 2
    r2 = (min(W, H) / 2 - inset) ** 2
    pts = [(x, y) for y in range(inset, H - inset) for x in range(inset, W - inset)
           if shape != 'circle' or (x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 <= r2]
    bg = Counter(px[p] for p in pts).most_common(1)[0][0]
    ink = [p for p in pts if sum(abs(a - b) for a, b in zip(px[p], bg)) > 90]
    if not ink: print(f, 'no-ink'); continue
    xs = [p[0] for p in ink]; ys = [p[1] for p in ink]
    ix = (min(xs) + max(xs) + 1) / 2; iy = (min(ys) + max(ys) + 1) / 2
    print(f.split('/')[-1], round((ix - cx) / dpr, 2), round((iy - cy) / dpr, 2), round((max(xs) - min(xs) + 1) / dpr, 1), round((max(ys) - min(ys) + 1) / dpr, 1))
