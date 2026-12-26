"""Draw finished tiles over their aerial image, to judge the alignment by eye.

Usage: overlay.py WORLD OUT.png X Z RADIUS [layers]   layers: any of b r p t h w s (default all), g adds the ground classes beside it
"""
import json, sys
from pathlib import Path

import cv2
import numpy as np

GROUND = np.array([(90, 90, 200), (90, 90, 90), (150, 140, 170), (200, 215, 225), (60, 90, 140), (80, 190, 90), (110, 220, 170),
                   (90, 150, 190), (40, 110, 40), (220, 150, 60), (90, 60, 110)], "u1")  # BGR


def main(world, dst, x, z, radius, layers="brpthws"):
    world, x, z, R = Path(world), float(x), float(z), float(radius)
    S = 1500
    s = S / 2 / R
    img, gnd = np.zeros((S, S, 3), "u1"), np.zeros((S, S, 3), "u1")
    tiles = []
    for ix in range(int((x - R) // 250), int((x + R) // 250) + 1):
        for iz in range(int((z - R) // 250), int((z + R) // 250) + 1):
            d = world / "tiles" / f"{ix}_{iz}"
            if not (d / "tile.json").exists():
                continue
            tiles.append(json.loads((d / "tile.json").read_text()))
            M = np.float32([[s / 4, 0, (ix * 250 - x + R) * s], [0, s / 4, (iz * 250 - z + R) * s]])
            for a, src in ((img, cv2.imread(str(d / "aerial.webp"))), (gnd, GROUND[cv2.imread(str(d / "ground.png"), 0)])):
                w = cv2.warpAffine(src, M, (S, S), flags=cv2.INTER_LINEAR if a is img else cv2.INTER_NEAREST)
                m = cv2.warpAffine(np.full(src.shape[:2], 255, "u1"), M, (S, S), flags=cv2.INTER_NEAREST) > 0
                a[m] = w[m]
    P = lambda pts: np.round((np.array([(p[0], p[-1]) for p in pts], float) - (x - R, z - R)) * s * 8).astype("i4")
    def line(pts, c, closed=False, w=1):
        cv2.polylines(img, [P(pts)], closed, c, w, cv2.LINE_AA, 3)
    for t in tiles:
        if "p" in layers:
            for p in t["plots"]:
                line(p["ring"], (0, 255, 255), True)
        if "b" in layers:
            for b in t["buildings"]:
                for f in b["surfaces"]:
                    if f["t"] == "roof":
                        line(f["ring"], (255, 255, 0) if b["kind"] == "building" else (255, 0, 255), True)
        if "s" in layers:
            for b in t["buildings"]:
                for f in b["solar"]:
                    line(f, (0, 0, 255), True, 2)
        if "w" in layers:
            for w in t["waters"]:
                line(w.get("line") or w["ring"], (255, 60, 0), "ring" in w, 2)
        if "r" in layers:
            for r in t["roads"]:
                line(r["line"], (0, 120, 255))
                q = np.array([(p[0], p[2]) for p in r["line"]])
                d = np.gradient(q, axis=0)
                n = np.c_[-d[:, 1], d[:, 0]] / np.maximum(np.hypot(*d.T), 1e-6)[:, None]
                side = r.get("sidewalk", (0, 0))
                for k, w in ((-1, side[0]), (1, side[1])):
                    line(q + k * n * r["width"] / 2, (0, 120, 255))
                    if w:
                        line(q + k * n * (r["width"] / 2 + w), (255, 255, 255))
        if "h" in layers:
            for h in t["hedges"]:
                line(h["line"], (255, 0, 200), False, 3)
        if "t" in layers:
            for q in t["trees"]:
                c = {"conifer": (255, 160, 0), "deciduous": (0, 255, 0), "shrub": (200, 200, 255)}.get(q["type"], (255, 255, 255))
                p = P([(q["x"], q["z"])])[0]
                cv2.circle(img, tuple(int(v) for v in p), int(q["r"] * s * 8), c, 1, cv2.LINE_AA, 3)
    cv2.imwrite(dst, np.hstack([img, gnd]) if "g" in layers else img)


if __name__ == "__main__":
    main(*sys.argv[1:])
