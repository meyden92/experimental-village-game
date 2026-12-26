"""Measure how well the finished tiles lie on the aerial survey. Usage: check.py RAW WORK WORLD [samples]

Reads the tiles back as the game does and compares them with the flight of May 2026, not with the pipeline's own state.
"""
import json, random, sys
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
import shapely

from common import E0, H0, N0, Heights, read
from roads import VEG, ndvi

RAW = None


def _init(raw):
    global RAW
    RAW = Path(raw)


def building_offset(b):
    """Shift in metres that puts the roof outline best onto the height steps of the surface model."""
    p = np.array(b["footprint"])
    e, n = p[:, 0] + E0, N0 - p[:, 1]
    bb = (np.floor(e.min()) - 6, np.floor(n.min()) - 6, np.ceil(e.max()) + 6, np.ceil(n.max()) + 6)
    dom, v = read(RAW, "dom20", bb, fill=np.nan)
    if not v.all():
        return None
    d = cv2.medianBlur(dom[..., 0].astype("f4"), 5)
    step = np.minimum(np.hypot(cv2.Sobel(d, cv2.CV_32F, 1, 0), cv2.Sobel(d, cv2.CV_32F, 0, 1)), 12)
    best = (-1, 0, 0)
    for eave in np.arange(0, 1.21, .2):  # roofs reach past the walls that the footprint describes
        g = shapely.Polygon(np.c_[e, n]).buffer(eave, join_style="mitre")
        if g.geom_type != "Polygon":
            continue
        q = shapely.get_coordinates(shapely.segmentize(g.exterior, .25))
        x, y = (q[:, 0] - bb[0]) / .2, (bb[3] - q[:, 1]) / .2
        for i in range(-10, 11):
            for j in range(-10, 11):
                c = np.clip((x + i).astype(int), 0, step.shape[1] - 1), np.clip((y + j).astype(int), 0, step.shape[0] - 1)
                m = float(step[c[1], c[0]].mean())
                if m > best[0]:
                    best = (m, i * .2, -j * .2)
    return best[1], best[2], best[0]


def road_paved(r):
    """Share of the carriageway that is not green in the infrared image."""
    p = np.array(r["line"])
    e, n = p[:, 0] + E0, N0 - p[:, 2]
    bb = (np.floor(e.min()) - 6, np.floor(n.min()) - 6, np.ceil(e.max()) + 6, np.ceil(n.max()) + 6)
    rgb, v = read(RAW, "dop20", bb)
    nir, w = read(RAW, "cir", bb)
    if not (v.any() and w.any()):
        return None
    m = np.zeros(v.shape, "u1")
    pts = np.round(np.c_[(e - bb[0]) / .2, (bb[3] - n) / .2] * 16).astype("i4")
    cv2.polylines(m, [pts], False, 1, max(1, round(r["width"] * .8 / .2)), cv2.LINE_8, 4)
    m = m.astype(bool) & v & w
    return float((ndvi(rgb, nir[..., 0])[m] < VEG).mean()), int(m.sum())


def missing(t):
    """Raised, not green areas without a building: built after the building model was made, or tents, stacks and trucks."""
    ix, iz, fps = t
    e, n = E0 + ix * 250, N0 - iz * 250
    bb = (e, n - 250, e + 250, n)
    dom, v = read(RAW, "dom20", bb, fill=np.nan)
    if not v.all():
        return []
    g = cv2.resize(Heights(RAW, bb).g.astype("f4")[:-1, :-1], (1250, 1250)) + H0
    rgb, _ = read(RAW, "dop20", bb)
    nir, _ = read(RAW, "cir", bb)
    up = (dom[..., 0] - g > 2.4) & (ndvi(rgb, nir[..., 0]) < VEG)
    m = np.zeros(up.shape, "u1")
    for f in fps:
        a = np.array(f)
        cv2.fillPoly(m, [np.round(np.c_[(a[:, 0] - ix * 250) / .2, (a[:, 1] - iz * 250) / .2]).astype("i4")], 1)
    m = cv2.dilate(m, np.ones((15, 15), "u1"))
    q = cv2.morphologyEx((up & (m == 0)).astype("u1"), cv2.MORPH_OPEN, np.ones((15, 15), "u1"))
    num, _, st, ce = cv2.connectedComponentsWithStats(q)
    return [dict(x=round(ix * 250 + ce[k][0] * .2, 1), z=round(iz * 250 + ce[k][1] * .2, 1), area=round(st[k, 4] * .04))
            for k in range(1, num) if st[k, 4] * .04 > 40]


def main(raw, work, world, samples=600):
    world = Path(world)
    index = json.loads((world / "index.json").read_text())
    tiles = {t["id"]: json.loads((world / "tiles" / t["id"] / "tile.json").read_text()) for t in index["tiles"] if t["inside"]}
    b = [x for t in tiles.values() for x in t["buildings"] if x["kind"] == "building" and x["ridgeY"] - x["baseY"] > 3.5]
    r = [x for t in tiles.values() for x in t["roads"] if x["cls"] in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street")]
    rnd = random.Random(1)
    b, r = rnd.sample(b, min(int(samples), len(b))), rnd.sample(r, min(int(samples), len(r)))
    fps = {k: [] for k in tiles}
    for t in tiles.values():
        for x in t["buildings"]:
            q = np.array(x["footprint"])
            for i in {int(v // 250) for v in (q[:, 0].min(), q[:, 0].max())}:
                for j in {int(v // 250) for v in (q[:, 1].min(), q[:, 1].max())}:
                    fps.get(f"{i}_{j}", []).append(x["footprint"])
    with Pool(4, _init, (raw,)) as pool:
        o = np.array([x for x in pool.imap_unordered(building_offset, b, 8) if x and x[2] > 3])
        p = np.array([x for x in pool.imap_unordered(road_paved, r, 8) if x])
        miss = sorted((m for q in pool.imap_unordered(missing, [(*map(int, k.split("_")), f) for k, f in fps.items()], 4) for m in q),
                      key=lambda m: -m["area"])
    d = np.hypot(o[:, 0], o[:, 1])
    res = dict(buildings=dict(measured=len(o), meanEast=round(float(o[:, 0].mean()), 2), meanNorth=round(float(o[:, 1].mean()), 2),
                              medianOffset=round(float(np.median(d)), 2), within1m=round(float((d <= 1).mean()), 3)),
               streets=dict(measured=len(p), pavedShare=round(float((p[:, 0] * p[:, 1]).sum() / p[:, 1].sum()), 3)),
               possiblyMissingBuildings=miss)
    (Path(work) / "check.json").write_text(json.dumps(res, indent=1))
    print(json.dumps({k: v for k, v in res.items() if k != "possiblyMissingBuildings"}))
    print(f"{len(miss)} raised areas without a building, see {Path(work) / 'check.json'}")


if __name__ == "__main__":
    main(*sys.argv[1:])
