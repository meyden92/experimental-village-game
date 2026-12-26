"""Draw a survey over the aerial image, and beside a view of the game from above if one is given.

Usage: draw.py AERIAL.tif SURVEY.json OUT.png X Z RADIUS [GAME.png]
AERIAL is the official 0.2 m image (data/raw/dop20). GAME must show the same square, north up.
"""
import json, sys

import cv2
import numpy as np
import rasterio
from rasterio.windows import from_bounds

E0, N0, S = 668700, 5394300, 1400
COLORS = {"surface": (0, 220, 255), "roof": (255, 160, 0), "solar": (255, 0, 0), "fence": (0, 0, 255), "hedge": (0, 255, 0), "gable": (255, 0, 255)}


def main(aerial, survey, out, x, z, r, game=None):
    x, z, r = float(x), float(z), float(r)
    with rasterio.open(aerial) as f:
        a = f.read((3, 2, 1), window=from_bounds(E0 + x - r, N0 - z - r, E0 + x + r, N0 - z + r, f.transform), boundless=True)
    views = [cv2.resize(np.moveaxis(a, 0, -1), (S, S), interpolation=cv2.INTER_CUBIC)]
    if game:
        views.append(cv2.resize(cv2.imread(game), (S, S)))
    px = lambda p: np.round((np.array(p, float).reshape(-1, 2) - (x - r, z - r)) * S / 2 / r).astype(int)
    for im in views:
        for i in json.load(open(survey))["items"]:
            c = COLORS.get(i["kind"], (255, 255, 255))
            p = px(i.get("ring") or i.get("line") or i["at"])
            if "at" in i:
                cv2.circle(im, tuple(p[0].tolist()), max(3, int(i["d"] * S / 4 / r)), c, 1, cv2.LINE_AA)
            else:
                cv2.polylines(im, [p], "ring" in i, c, 2 if "line" in i else 1, cv2.LINE_AA)
            q = p.mean(0).astype(int)
            cv2.putText(im, i["id"], (int(q[0]) - 20, int(q[1])), 0, .38, (0, 0, 0), 3, cv2.LINE_AA)
            cv2.putText(im, i["id"], (int(q[0]) - 20, int(q[1])), 0, .38, (255, 255, 255), 1, cv2.LINE_AA)
    cv2.imwrite(out, np.hstack(views))


if __name__ == "__main__":
    main(*sys.argv[1:])
