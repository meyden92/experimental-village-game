"""Write the game tiles. Usage: tiles.py RAW WORK OUT [tile id ...]

Every tile is computed with a margin, and each object belongs to exactly one tile, so tiles can be built in any order.
"""
import json, pickle, sys, time
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
import shapely
from shapely.geometry import LineString

from common import (E0, H0, HEIGHT_MIN, HEIGHT_STEP, N0, TILE, Heights, game2, game3, read, rnd, terrain, tile_bounds, tile_of, toned)
from roads import VEG, ndvi

CLASSES = ["building", "asphalt", "paving", "gravel", "soil", "lawn", "meadow", "field", "forest", "water", "bed"]
C = {n: i for i, n in enumerate(CLASSES)}
BASE = {"road": "lawn", "path": "meadow", "water": "meadow", "residential": "lawn", "farm": "lawn", "meadow": "meadow", "field": "field",
        "forest": "forest", "commercial": "lawn", "sport": "lawn", "public": "lawn", "other": "meadow"}
SURFACE = {"asphalt": "asphalt", "paving_stones": "paving", "gravel": "gravel", "dirt": "soil", None: "gravel"}
ATTRIBUTION = [
    "Geobasisdaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/deed.de), Daten verändert",
    "Straßen, Wege, Gräben: © OpenStreetMap-Mitwirkende, ODbL (https://www.openstreetmap.org/copyright), über Overture Maps Foundation",
]
PAD, RES = 24, 0.25
D = {}


class Layer:
    """Shapes with a spatial index."""

    def __init__(self, rows, key):
        self.rows, self.g = rows, np.array([r[key] for r in rows], object)
        self.tree = shapely.STRtree(self.g)

    def near(self, box):
        return [self.rows[i] for i in sorted(self.tree.query(box, predicate="intersects"))]


def init(raw, work, out):
    cv2.setNumThreads(1)
    load = lambda n: pickle.load(open(Path(work) / f"{n}.pkl", "rb"))
    D.update(raw=Path(raw), work=Path(work), out=Path(out),
             buildings=Layer(load("buildings") + load("newbuildings"), "fp"), plots=Layer(load("plots"), "geom"), roads=Layer(load("roads"), "geom"),
             waters=Layer(load("waters"), "geom"), tone=load("tone"),
             landuse=Layer([dict(use=u, kind=k, sub=s, geom=g) for u, k, s, g in load("landuse")], "geom"))


class Raster:
    """Drawing and lookup in the 0.25 m grid of one padded tile."""

    def __init__(self, bounds):
        self.b = bounds
        self.n = round((bounds[2] - bounds[0]) / RES)

    def px(self, xy):
        return np.c_[(xy[:, 0] - self.b[0]) / RES, (self.b[3] - xy[:, 1]) / RES]

    def fill(self, img, geom, value):
        for g in shapely.get_parts(geom):
            if g.geom_type == "Polygon" and not g.is_empty:
                rings = [np.round((self.px(np.asarray(r.coords)) - .5) * 16).astype("i4") for r in (g.exterior, *g.interiors)]
                cv2.fillPoly(img, rings, value, cv2.LINE_8, 4)

    def mask(self, geoms):
        m = np.zeros((self.n, self.n), "u1")
        for g in geoms:
            self.fill(m, g, 1)
        return m.astype(bool)

    def at(self, img, xy):
        p = np.clip(self.px(np.atleast_2d(xy)).astype(int), 0, self.n - 1)
        return img[p[:, 1], p[:, 0]]

    def resize(self, a, how=cv2.INTER_AREA):
        return cv2.resize(a, (self.n, self.n), interpolation=how)

    def utm(self, r, c):
        return self.b[0] + (np.asarray(c) + .5) * RES, self.b[3] - (np.asarray(r) + .5) * RES


def disk(r):
    k = int(np.ceil(r / RES))
    y, x = np.ogrid[-k:k + 1, -k:k + 1]
    return (x * x + y * y <= (r / RES) ** 2).astype("u1")


def majority(labels, r, classes):
    """Most frequent class within a box of about r metres."""
    k = 2 * int(r / RES) + 1
    best, out = np.full(labels.shape, -1, "f4"), labels.copy()
    for c in classes:
        s = cv2.boxFilter((labels == c).astype("f4"), -1, (k, k), normalize=True)
        m = s > best
        out[m], best[m] = c, s[m]
    return out


# ---------------------------------------------------------------- vegetation

def official_trees(bounds):
    import fiona
    out = []
    with fiona.open(D["raw"] / "trees" / "baeume.gpkg") as f:
        for t in f.filter(bbox=bounds):
            c, p = t["geometry"]["coordinates"], t["properties"]
            out.append((c[0], c[1], float(p["baumhoehe"])))
    return out


def conifer_share(bounds):
    """Share of the leafless December laser returns above 2 m, on a 1 m grid."""
    e0, n0, e1, n1 = (int(v) for v in bounds)
    a, h = np.zeros((n1 - n0, e1 - e0), "f4"), np.zeros((n1 - n0, e1 - e0), "f4")
    for ke in range(e0 // 1000, (e1 - 1) // 1000 + 1):
        for kn in range(n0 // 1000, (n1 - 1) // 1000 + 1):
            p = D["work"] / "laser" / f"{ke}_{kn}.npz"
            if not p.exists():
                continue
            z = np.load(p)
            x0, x1, y0, y1 = max(e0, ke * 1000), min(e1, ke * 1000 + 1000), max(n0, kn * 1000), min(n1, kn * 1000 + 1000)
            s = np.s_[kn * 1000 + 1000 - y1:kn * 1000 + 1000 - y0, x0 - ke * 1000:x1 - ke * 1000]
            t = np.s_[n1 - y1:n1 - y0, x0 - e0:x1 - e0]
            a[t], h[t] = z["all"][s], z["high"][s]
    return a, h


def trace(mask):
    """Pixel paths of a skeleton, cut at junctions."""
    pts = {(int(r), int(c)) for r, c in zip(*np.nonzero(mask))}
    nb = {}
    for r, c in pts:
        q = [(r + i, c + j) for i, j in ((0, 1), (1, 0), (0, -1), (-1, 0)) if (r + i, c + j) in pts]
        for i, j in ((1, 1), (1, -1), (-1, 1), (-1, -1)):  # diagonal only where no straight step does it
            if (r + i, c + j) in pts and (r + i, c) not in pts and (r, c + j) not in pts:
                q.append((r + i, c + j))
        nb[r, c] = q
    seen, out = set(), []
    for start in [p for p in pts if len(nb[p]) != 2] + list(pts):
        for q in nb[start]:
            if (start, q) in seen or (len(nb[start]) == 2 and any((start, x) in seen for x in nb[start])):
                continue
            path, prev, cur = [start], start, q
            seen.add((start, q))
            while True:
                path.append(cur)
                if len(nb[cur]) != 2 or cur == start:
                    break
                nxt = nb[cur][0] if nb[cur][0] != prev else nb[cur][1]
                seen.add((cur, nxt))
                prev, cur = cur, nxt
            seen.add((cur, prev))
            out.append(path)
    return out


def join_lines(lines, dist, angle):
    """Chain roughly collinear lines [(coords, width, height)] whose ends are close. Each end is used once."""
    from scipy.spatial import cKDTree
    if len(lines) < 2:
        return lines
    ends, out_dir = [], []  # end 2i is the start of line i, end 2i+1 its last point; directions point outwards
    for c, _, _ in lines:
        for q in (c, c[::-1]):
            v = q[0] - q[min(2, len(q) - 1)]
            ends.append(q[0])
            out_dir.append(v / max(np.hypot(*v), 1e-9))
    pairs = [(np.hypot(*(ends[i] - ends[j])), i, j) for i, j in cKDTree(ends).query_pairs(dist) if i // 2 != j // 2]
    link, group = {}, list(range(len(lines)))
    for _, i, j in sorted(pairs):
        a, b = i // 2, j // 2
        if i in link or j in link or group[a] == group[b] or abs(lines[a][1] - lines[b][1]) >= 1:
            continue
        if out_dir[i] @ -out_dir[j] > np.cos(np.radians(angle)):
            link[i], link[j] = j, i
            group = [group[a] if g == group[b] else g for g in group]
    out = []
    for i in range(2 * len(lines)):
        if i in link or group[i // 2] is None:
            continue
        part, g, e = [], group[i // 2], i
        while True:
            c, w, h = lines[e // 2]
            part.append((c if e % 2 == 0 else c[::-1], w, h, LineString(c).length))
            if e ^ 1 not in link:
                break
            e = link[e ^ 1]
        group = [None if x == g else x for x in group]
        L = sum(p[3] for p in part)
        out.append((np.vstack([p[0] for p in part]), sum(p[1] * p[3] for p in part) / L, sum(p[2] * p[3] for p in part) / L))
    return out


def vegetation(ra, veg, nd, built, wall, street):
    """Trees with crown radius and type, and hedges. nd is the height above ground."""
    from skimage.morphology import skeletonize
    green = veg & ~built
    nd = np.where(green, nd, 0)
    sm = cv2.GaussianBlur(nd, (0, 0), 1.6)
    tall = nd > 2.6

    # Hedges: green, up to 3.6 m high, narrow. Street trees and crowns are removed first.
    low = (green & ~wall & (nd > .55) & (nd < 3.6)).astype("u1")
    low = cv2.morphologyEx(low, cv2.MORPH_CLOSE, disk(.3))
    low = cv2.morphologyEx(low, cv2.MORPH_OPEN, disk(.3))
    crown = cv2.dilate(cv2.morphologyEx(tall.astype("u1"), cv2.MORPH_OPEN, disk(1.3)), disk(1.0)).astype(bool)
    thick = cv2.dilate(cv2.morphologyEx(low, cv2.MORPH_OPEN, disk(1.9)), disk(.5)).astype(bool)
    cand = low.astype(bool) & ~crown & ~thick
    cand = cv2.morphologyEx(cand.astype("u1"), cv2.MORPH_OPEN, disk(.3))
    num, lab, st, _ = cv2.connectedComponentsWithStats(cand, connectivity=8)
    keep = np.zeros(num, bool)
    keep[1:] = (np.maximum(st[1:, 2], st[1:, 3]) * RES >= 2.5)
    cand = keep[lab]
    dist = cv2.distanceTransform(cand.astype("u1"), cv2.DIST_L2, 5) * RES
    top3 = cv2.dilate(nd, np.ones((3, 3), "u1"))
    segs = []
    for path in trace(skeletonize(cand)):
        p = np.array(path)
        if len(p) < 2.0 / RES:
            continue
        w = 2 * float(np.median(dist[p[:, 0], p[:, 1]]))
        h = float(np.percentile(top3[p[:, 0], p[:, 1]], 70))
        xy = np.c_[ra.utm(p[:, 0], p[:, 1])]
        xy = shapely.get_coordinates(shapely.simplify(LineString(xy), .3))
        segs.append((xy, w, h))
    hedges = []
    for xy, w, h in join_lines(segs, 1.6, 30):
        if h < 1.3 and ra.at(street["field"], xy).mean() > .5:
            continue  # standing crops
        g = shapely.simplify(LineString(xy), .35)
        chord = np.hypot(*(xy[-1] - xy[0])) if len(xy) > 1 else 0
        if g.length >= max(3, 2.6 * w) and .4 <= w <= 3.6 and h >= .6 and g.length / max(chord, .1) < 1.6 + g.length / 40:
            g = shapely.get_coordinates(g)
            hedges.append((g, w, h))
    hm = ra.mask([LineString(g).buffer(w / 2 + .3, cap_style="flat") for g, w, _ in hedges])

    # Trees: official positions first, then height maxima that no official tree covers.
    trees = []
    for e, n, h in official_trees(ra.b):
        r, c = (int(v) for v in ra.px(np.array([[e, n]]))[0][::-1])
        if not (0 <= r < ra.n and 0 <= c < ra.n):
            continue
        win = np.s_[max(0, r - 6):r + 7, max(0, c - 6):c + 7]
        top = float(nd[win].max())
        if top < 1.5 or wall[r, c] and green[win].mean() < .6:
            continue  # felled since, or a false hit on a roof
        trees.append((e, n, max(top, min(h, top * 1.15)), "o"))
    canopy = green & (nd > 1.8) & ~hm
    cov = np.zeros(canopy.shape, "u1")
    for e, n, h, _ in trees:
        c, r = (int(v) for v in ra.px(np.array([[e, n]]))[0])
        cv2.circle(cov, (c, r), int(np.clip(.22 * h, 1.2, 4.5) / RES), 1, -1)
    cand = np.where(canopy & (cov == 0), sm, 0)
    order = np.argwhere((sm == cv2.dilate(sm, np.ones((9, 9), "u1"))) & (cand > 1.8))
    order = order[np.argsort(-sm[order[:, 0], order[:, 1]], kind="stable")]
    for r, c in order:
        if cov[r, c]:
            continue
        h = float(nd[max(0, r - 3):r + 4, max(0, c - 3):c + 4].max())
        if wall[r, c]:
            continue
        e, n = ra.utm(r, c)
        trees.append((float(e), float(n), h, "m"))
        cv2.circle(cov, (int(c), int(r)), int(np.clip(.26 * h, 1.3, 5) / RES), 1, -1)
    # Crown radius: every canopy pixel goes to the nearest tree in units of its height.
    res = []
    if trees:
        t = np.array([x[:3] for x in trees])
        rr, cc = np.nonzero(canopy)
        area = np.zeros(len(t))
        if len(rr):
            from scipy.spatial import cKDTree
            e, n = ra.utm(rr, cc)
            q = np.c_[e, n]
            k = min(4, len(t))
            d, i = cKDTree(t[:, :2]).query(q, k=k, distance_upper_bound=9)
            d, i = d.reshape(len(q), k), i.reshape(len(q), k)
            hh = np.append(t[:, 2], 1)[i]
            s = np.where(np.isfinite(d), d / (1 + .35 * hh), np.inf)
            j = s.argmin(1)
            ok = np.isfinite(s[np.arange(len(q)), j])
            area = np.bincount(i[np.arange(len(q)), j][ok], minlength=len(t)) * RES ** 2
        a, hi = conifer_share(ra.b)
        for (e, n, h, src), ar in zip(trees, area):
            if src == "m" and ar < 1.2:
                continue
            r = float(np.clip(np.sqrt(ar / np.pi), max(.5, .11 * h), .5 * h))
            typ = "unknown"
            y, x = int(ra.b[3] - n), int(e - ra.b[0])
            m = max(1, int(.6 * r))
            s = np.s_[max(0, y - m):y + m + 1, max(0, x - m):x + m + 1]
            if h > 4 and a[s].sum() > 20:
                q = hi[s].sum() / a[s].sum()
                typ = "conifer" if q > .72 else "deciduous"
            if h < 2.6:
                typ = "shrub"
            res.append(dict(e=e, n=n, h=h, r=r, type=typ, share=float(hi[s].sum() / max(a[s].sum(), 1))))
    # Shrubs: wide low green blobs that are neither hedge nor crown.
    blob = low.astype(bool) & ~hm & ~crown & (nd > .8)
    blob &= ~street["field"]
    blob = cv2.morphologyEx(blob.astype("u1"), cv2.MORPH_OPEN, disk(.5)) & street["garden"].astype("u1")
    for e, n, h, *_ in ((t["e"], t["n"], t["h"]) for t in res):
        c, r = (int(v) for v in ra.px(np.array([[e, n]]))[0])
        cv2.circle(blob, (c, r), int(1.2 / RES), 0, -1)
    ds = cv2.distanceTransform(blob, cv2.DIST_L2, 5) * RES
    pk = np.argwhere((ds == cv2.dilate(ds, np.ones((9, 9), "u1"))) & (ds > .45))
    pk = pk[np.argsort(-ds[pk[:, 0], pk[:, 1]], kind="stable")]
    used = np.zeros(blob.shape, "u1")
    for r, c in pk:
        if used[r, c]:
            continue
        rad = float(min(ds[r, c] + .1, 1.8))
        cv2.circle(used, (int(c), int(r)), int(1.5 * rad / RES), 1, -1)
        e, n = ra.utm(r, c)
        res.append(dict(e=float(e), n=float(n), h=float(np.clip(nd[max(0, r - 2):r + 3, max(0, c - 2):c + 3].max(), .6, 2.5)), r=rad, type="shrub", share=0))
    # Bushes standing in a straight row are a hedge that was too lumpy for the skeleton.
    sh = [t for t in res if t["type"] == "shrub"]
    if len(sh) > 3:
        from scipy.sparse import coo_matrix
        from scipy.sparse.csgraph import connected_components
        from scipy.spatial import cKDTree
        q = np.array([(t["e"], t["n"]) for t in sh])
        ij = cKDTree(q).query_pairs(2.3, output_type="ndarray")
        _, lab = connected_components(coo_matrix((np.ones(len(ij)), (ij[:, 0], ij[:, 1])), (len(q), len(q))), directed=False)
        gone = set()
        for k in np.flatnonzero(np.bincount(lab) >= 4):
            i = np.flatnonzero(lab == k)
            c = q[i].mean(0)
            _, _, vt = np.linalg.svd(q[i] - c)
            t, d = (q[i] - c) @ vt[0], (q[i] - c) @ vt[1]
            if np.ptp(t) > 5 and np.abs(d).max() < .8:
                hedges.append((np.array([c + vt[0] * t.min(), c + vt[0] * t.max()]), float(np.clip(2 * np.median([sh[j]["r"] for j in i]), .6, 2)),
                               float(np.median([sh[j]["h"] for j in i]))))
                gone |= {id(sh[j]) for j in i}
        res = [t for t in res if id(t) not in gone]
    return res, hedges


# ---------------------------------------------------------------- ground

def ground(ra, rgb, veg, nd, shade, box, builts, roads, waters):
    """Ground class per pixel. Colour decides on open ground, the land register below crowns and roofs."""
    lu = D["landuse"].near(box)
    base = np.full((ra.n, ra.n), C["meadow"], "u1")
    kind = {k: np.zeros((ra.n, ra.n), "u1") for k in ("settled", "road", "field", "garden", "home")}
    for l in lu:
        ra.fill(base, l["geom"], C[BASE[l["use"]]])
    for k, uses in (("settled", {"residential", "farm", "commercial", "public", "sport", "road", "path", "other"}), ("road", {"road"}),
                    ("home", {"residential", "public"}), ("field", {"field", "meadow"}), ("garden", {"residential", "farm", "commercial", "public", "sport"})):
        for l in lu:
            if l["use"] in uses:
                ra.fill(kind[k], l["geom"], 1)
    kind = {k: v.astype(bool) for k, v in kind.items()}
    out = base.copy()
    sm = cv2.bilateralFilter(rgb, 7, 30, 3).astype("f4")
    r, g, b = sm[..., 0], sm[..., 1], sm[..., 2]
    lum, warm = (r + g + b) / 3, r - b
    bare = ~veg & (nd < .6)
    hard = np.full_like(base, C["paving"])
    hard[(warm < 26) & (lum < 172)] = C["asphalt"]
    hard[(lum > 158) & (warm >= 26)] = C["gravel"]
    hard[(lum > 172) & (warm >= 18)] = C["gravel"]
    hard[(warm > 38) & (lum < 158)] = C["soil"]
    # Grey yards of homes are mostly paved with stones, grey farm and business yards with asphalt.
    hard[(hard == C["asphalt"]) & kind["home"] & ~kind["road"]] = C["paving"]
    hard[shade | (nd >= .6)] = 255  # shade, cars and stacks take the surface around them
    known = cv2.dilate((hard != 255).astype("u1"), disk(2)).astype(bool)  # wide shade without any lit ground stays green
    hard = majority(hard, 2.2, (C["asphalt"], C["paving"], C["gravel"], C["soil"]))
    use = ~veg & (nd < 3) & kind["settled"] & known
    # Specks below 1.5 m² are shadows and garden clutter, holes of that size are cars and lids.
    use = cv2.morphologyEx(use.astype("u1"), cv2.MORPH_CLOSE, disk(.4))
    num, lab, st, _ = cv2.connectedComponentsWithStats(use, connectivity=4)
    big = st[:, 4] * RES ** 2 > 1.5
    big[0] = False
    use = big[lab]
    out[use] = hard[use]
    # Tracks and yards inside fields: bare, and clearly brighter than ploughed soil.
    # Only near mapped ways and settlements, since dry peat and mown meadows look alike from above.
    near = ra.mask([rd["geom"].buffer(rd["width"] / 2 + 3) for rd in roads]) | cv2.dilate(kind["garden"].astype("u1"), disk(6)).astype(bool)
    trk = cv2.morphologyEx((bare & near & kind["field"] & (lum > 135)).astype("u1"), cv2.MORPH_OPEN, disk(.4)).astype(bool)
    out[trk] = np.where(warm[trk] > 45, C["soil"], C["gravel"])
    # Open soil in gardens.
    bed = veg & kind["garden"] & (nd < .4) & (warm > 30) & (g < r - 6)
    bed = cv2.morphologyEx(bed.astype("u1"), cv2.MORPH_OPEN, disk(.4)).astype(bool)
    out[bed & (out == C["lawn"])] = C["bed"]
    for w in waters:
        if w["kind"] == "area":
            if w["still"]:
                ra.fill(out, w["geom"], C["water"])
        else:
            ra.fill(out, w["geom"].buffer(w["width"] / 2, cap_style="flat"), C["water"])
    # Roads last: narrow ways first, streets on top. Below crowns and cars the line decides.
    rank = {"path": 0, "footway": 0, "cycleway": 0, "steps": 0, "track": 1, "service": 1, "unknown": 1}
    for rd in sorted(roads, key=lambda q: rank.get(q["cls"], 2)):
        top = rank.get(rd["cls"], 2)
        c = C[SURFACE.get(rd["surface"], "gravel")]
        body = rd["geom"].buffer(rd["width"] / 2, cap_style="round" if top == 2 else "flat")
        if top < 2:
            m = ra.mask([body])
            if rd["surface"] is None:
                m &= ~(veg & (nd < .5))  # an unknown way stays green where the image shows grass
            out[m & ~np.isin(out, (C["asphalt"], C["paving"], C["gravel"])) if top == 1 else m & (out != C["asphalt"])] = c
            continue
        if rd["sidewalk"]:
            rs, ls = rd["sidewalk"][1], rd["sidewalk"][0]
            for d, s in ((rd["width"] / 2 + ls / 2, ls), (-rd["width"] / 2 - rs / 2, rs)):
                if s > 0:
                    m = ra.mask([rd["geom"].offset_curve(d).buffer(s / 2, cap_style="flat")])
                    out[m & (out != C["asphalt"]) | m & use] = C["paving"]
    for rd in roads:
        if rank.get(rd["cls"], 2) == 2:
            ra.fill(out, rd["geom"].buffer(rd["width"] / 2), C[SURFACE.get(rd["surface"], "asphalt")])
    for b_ in builts:
        if b_["kind"] == "building":
            ra.fill(out, b_["fp"], C["building"])
    return out, kind


# ---------------------------------------------------------------- roofs

def roof_details(b, rgb, bounds):
    """Median roof colour and solar panels, from the 0.2 m aerial image."""
    from prepare import normal
    fp = b["fp"].buffer(-.4)
    if fp.is_empty:
        fp = b["fp"]
    x0, y0, x1, y1 = b["fp"].bounds
    c0, r0 = int((x0 - bounds[0]) / .2), int((bounds[3] - y1) / .2)
    w, h = int((x1 - x0) / .2) + 2, int((y1 - y0) / .2) + 2
    img = rgb[r0:r0 + h, c0:c0 + w]
    if r0 < 0 or c0 < 0 or img.shape[:2] != (h, w):
        return None, []
    px = lambda a: np.round((np.c_[(a[:, 0] - bounds[0]) / .2 - c0, (bounds[3] - a[:, 1]) / .2 - r0] - .5) * 16).astype("i4")
    m = np.zeros((h, w), "u1")
    for g in shapely.get_parts(fp):
        cv2.fillPoly(m, [px(np.asarray(g.exterior.coords))], 1, cv2.LINE_8, 4)
    m = m.astype(bool)
    if m.sum() < 8:
        return None, []
    f = img.astype("f4")
    lum = f.mean(2)
    warm = f[..., 0] - f[..., 2]
    rest = m.copy()
    solar = []
    if b["kind"] == "building":
        for _, ring, _ in (s for s in b["surf"] if s[0] == "roof"):
            nrm = normal(ring)
            if abs(nrm[2]) < 20:
                continue
            f_ = np.zeros((h, w), "u1")
            cv2.fillPoly(f_, [px(ring)], 1, cv2.LINE_8, 4)
            f_ = f_.astype(bool)
            if f_.sum() < 80:
                continue
            # Red and brown tiles are warm; slate, metal and panels are not. Judged per slope, since one of two lies in shade.
            tiles = np.percentile(warm[f_], 85)
            if tiles > 25:
                q = f_ & (warm < tiles - 22) & (lum < min(110, np.median(lum[f_]) - 12))
            else:
                panel = m & (warm < -14) & (lum > 58)
                bright = np.percentile(lum[f_], 80)
                if bright > 165:  # dark modules on a white flat or sheet roof
                    panel |= m & (lum < bright - 45) & (warm < np.median(warm[f_ & (lum > bright - 25)]) - 3)
                q = f_ & panel
                # On a cool roof panels must stand out from the slope, or cover it and show their bright grid.
                here = f_ & ~panel
                if bright > 165:
                    pass
                elif here.sum() > .15 * f_.sum():
                    q &= warm < np.median(warm[here]) - 12
                elif np.std(cv2.Laplacian(lum, cv2.CV_32F)[f_]) < 14:
                    continue
            q = cv2.morphologyEx(cv2.morphologyEx(q.astype("u1"), cv2.MORPH_CLOSE, np.ones((3, 3), "u1")), cv2.MORPH_OPEN, np.ones((3, 3), "u1"))
            num, lab, st, _ = cv2.connectedComponentsWithStats(q, connectivity=4)
            d = nrm / np.linalg.norm(nrm)
            # Panels run along the slope: take the direction of the eave.
            t = np.array([-d[1], d[0]]) if np.hypot(d[0], d[1]) > .05 else None
            if t is None:
                e = np.diff(np.vstack([ring, ring[:1]]), axis=0)[:, :2]
                t = e[np.hypot(*e.T).argmax()]
            t = t / np.hypot(*t)
            u = np.array([-t[1], t[0]])
            for k in range(1, num):
                if st[k, 4] * .04 < 4.2:
                    continue
                rr, cc = np.nonzero(lab == k)
                xy = np.c_[bounds[0] + (c0 + cc + .5) * .2, bounds[3] - (r0 + rr + .5) * .2]
                s, v = xy @ t, xy @ u
                s0, s1, v0, v1 = *np.percentile(s, [1.5, 98.5]), *np.percentile(v, [1.5, 98.5])
                box = (s1 - s0 + .2) * (v1 - v0 + .2)
                if min(s1 - s0, v1 - v0) < .6 or len(rr) * .04 < .72 * box:
                    continue
                q2 = np.array([s_ * t + v_ * u for s_, v_ in ((s0, v0), (s1, v0), (s1, v1), (s0, v1))])
                z = ring[0][2] - ((q2 - ring[0][:2]) @ d[:2]) / d[2]
                solar.append(np.c_[q2, z])
                rest[lab == k] = False
    if rest.sum() < 8:
        rest = m
    lit = lum[rest]
    pick = f[rest][lit >= np.percentile(lit, 40)]
    col = np.median(pick, 0).astype(int)
    return "#%02x%02x%02x" % tuple(col.tolist()), solar


# ---------------------------------------------------------------- one tile

def cut_lines(geom, tb):
    g = geom.intersection(shapely.box(*tb))
    g = shapely.line_merge(g) if g.geom_type in ("MultiLineString", "GeometryCollection") else g
    return [q for q in shapely.get_parts(g) if q.geom_type == "LineString" and q.length > .3]


def drape(line, H, step=2.0):
    """Line with ground heights; vertices are added where the ground bends."""
    s = np.linspace(0, line.length, max(2, int(np.ceil(line.length / step)) + 1))
    d = np.unique(np.concatenate([s, shapely.line_locate_point(line, shapely.points(shapely.get_coordinates(line)))]))
    d = d[np.r_[True, np.diff(d) > .02]]
    p = shapely.get_coordinates(shapely.line_interpolate_point(line, d))
    z = H(p[:, 0], p[:, 1])
    keep, stack = {0, len(p) - 1}, [(0, len(p) - 1)]
    a = np.c_[p, z]
    while stack:  # Douglas-Peucker in 3D
        i, j = stack.pop()
        if j <= i + 1:
            continue
        v, w = a[j] - a[i], a[i + 1:j] - a[i]
        t = np.clip(w @ v / max(v @ v, 1e-9), 0, 1)
        q = np.linalg.norm(w - t[:, None] * v, axis=1)
        k = int(q.argmax())
        if q[k] > .06:
            keep.add(i + 1 + k)
            stack += [(i, i + 1 + k), (i + 1 + k, j)]
    return a[sorted(keep)]


def ring_open(c):
    c = np.asarray(c)
    return c[:-1] if np.allclose(c[0], c[-1]) else c


def clean3(r):
    """Game ring rounded to millimetres without repeated points."""
    q = np.round(game3(r), 3)
    q = q[np.r_[True, np.abs(np.diff(q, axis=0)).max(1) > 0]]
    if len(q) > 1 and (q[0] == q[-1]).all():
        q = q[:-1]
    return q


def owner(g):
    return tile_of(*game2([[g.x, g.y]])[0])


def make_tile(a):
    ix, iz, debug = a
    raw = D["raw"]
    tb, pb = tile_bounds(ix, iz), tile_bounds(ix, iz, PAD)
    dst = D["out"] / "tiles" / f"{ix}_{iz}"
    dst.mkdir(parents=True, exist_ok=True)
    ra, box, core = Raster(pb), shapely.box(*pb), shapely.box(*tb)

    t = terrain(raw, tb)
    q = np.round((t - HEIGHT_MIN) / HEIGHT_STEP).astype("<u2")
    (dst / "terrain.bin").write_bytes(q.tobytes())
    H = Heights(raw, pb)

    rgb2, v = read(raw, "dop20", pb)
    if rgb2.shape[2] < 3:
        rgb2 = np.zeros(v.shape + (3,), "u1")
    rgb2 = np.ascontiguousarray(rgb2[..., :3])
    nir2, _ = read(raw, "cir", pb)
    dom2, vd = read(raw, "dom20", pb, fill=np.nan)
    rgb, nir = ra.resize(rgb2), ra.resize(nir2[..., 0].astype("f4"))
    rgb_t = toned(rgb2, pb, D["tone"])
    veg = cv2.medianBlur((ndvi(rgb, nir) > VEG).astype("u1"), 5).astype(bool)
    dom = np.where(vd, dom2[..., 0], np.nan).astype("f4")
    # Sample the 1 m vertex grid at the 0.25 m pixel centres.
    k = (np.arange(ra.n) + .5) * RES
    g = cv2.remap(H.g.astype("f4"), *np.meshgrid(k.astype("f4"), k.astype("f4")), cv2.INTER_LINEAR)
    nd = np.nan_to_num(ra.resize(dom) - H0 - g, nan=0)
    nd[~ra.resize(v.astype("u1"), cv2.INTER_NEAREST).astype(bool)] = 0

    # In deep shade blue sky light lifts the index of paving too; living green still shows in absolute infrared.
    rgb2, rgb = rgb_t, ra.resize(rgb_t)
    shade = ra.resize(rgb2.astype("f4").mean(2)) < 62
    veg &= ~(shade & (nir < np.where(nd < 2, 100, 85)))
    roads, waters = D["roads"].near(box), D["waters"].near(box)
    builts = D["buildings"].near(box)
    built = ra.mask([b["fp"].buffer(.6) for b in builts])
    wall = ra.mask([b["fp"].buffer(1.6) for b in builts])  # roof overhang and blur of the surface model
    grd, kind = ground(ra, rgb, veg, nd, shade, box, builts, roads, waters)
    trees, hedges = vegetation(ra, veg, nd, built, wall, kind)
    p = round(PAD / RES)
    crop = lambda x: x[p:-p, p:-p]
    cv2.imwrite(str(dst / "ground.png"), crop(grd), [cv2.IMWRITE_PNG_COMPRESSION, 9])
    cv2.imwrite(str(dst / "aerial.webp"), crop(rgb)[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 85])

    out = dict(buildings=[], roads=[], plots=[], trees=[], hedges=[], waters=[])
    ys = [float(t.min()), float(t.max())]
    for b in builts:
        if owner(b["fp"].centroid) != (ix, iz):
            continue
        x0, y0, x1, y1 = b["fp"].bounds
        if x0 < pb[0] + 1 or y0 < pb[1] + 1 or x1 > pb[2] - 1 or y1 > pb[3] - 1:  # a hall longer than the margin
            bb = tuple(np.r_[np.floor([x0, y0]) - 2, np.ceil([x1, y1]) + 2])
            color, solar = roof_details(b, toned(np.ascontiguousarray(read(raw, "dop20", bb)[0][..., :3]), bb, D["tone"]), bb)
        else:
            color, solar = roof_details(b, rgb2, pb)
        surf = []
        for ty, r, hs in b["surf"]:
            r = clean3(r)
            if len(r) < 3:
                continue
            hs = [h for h in map(clean3, hs) if len(h) >= 3]
            up = np.cross(r - r[0], np.roll(r, -1, 0) - r[0]).sum(0)[1]
            if ty == "roof" and up < 0 or ty == "ground" and up > 0:  # a few source polygons run the wrong way
                r, hs = r[::-1], [h[::-1] for h in hs]
            s = dict(t=ty, ring=r.tolist())
            if hs:
                s["holes"] = [h.tolist() for h in hs]
            surf.append(s)
        row = dict(id=b["id"], kind=b["kind"], use=b["use"], street=b["street"], number=b["number"], roof=b["roof"],
                   baseY=round(b["base"] - H0, 3), eaveY=round(b["eave"] - H0, 3), ridgeY=round(b["ridge"] - H0, 3), storeys=b["storeys"],
                   footprint=rnd(game2(ring_open(b["fp"].exterior.coords)), 3), surfaces=surf, roofColor=color,
                   solar=[rnd(game3(s), 3) for s in solar])
        if b["fp"].interiors:
            row["holes"] = [rnd(game2(ring_open(i.coords)), 3) for i in b["fp"].interiors]
        out["buildings"].append(row)
        ys += [row["baseY"], row["ridgeY"]]
    for r in roads:
        for g in cut_lines(r["geom"], tb):
            if r["bridge"]:  # straight between the banks, not down into the ditch
                c, whole = shapely.get_coordinates(g), r["geom"]
                e = shapely.get_coordinates(whole)[[0, -1]]
                z0, z1 = Heights(raw, tuple(np.r_[np.floor(e.min(0)) - 2, np.ceil(e.max(0)) + 2]))(e[:, 0], e[:, 1])
                f = shapely.line_locate_point(whole, shapely.points(c)) / whole.length
                l3 = np.c_[c, z0 + (z1 - z0) * f]
            else:
                l3 = drape(g, H)
            row = dict(id=r["id"], cls=r["cls"], name=r["name"], width=r["width"], surface=r["surface"],
                       line=rnd(np.c_[game2(l3), l3[:, 2]][:, [0, 2, 1]]))
            if r["sidewalk"]:
                row["sidewalk"] = rnd(r["sidewalk"])
            if r["bridge"]:
                row["bridge"] = True
            out["roads"].append(row)
    for r in D["plots"].near(core):
        c = r["geom"].centroid
        if owner(c) != (ix, iz):
            continue
        row = dict(id="p%d_%d" % (round((r["geom"].representative_point().x - E0) * 10), round((N0 - r["geom"].representative_point().y) * 10)),
                   ring=rnd(game2(ring_open(r["geom"].exterior.coords))), use=r["use"])
        if r["geom"].interiors:
            row["holes"] = [rnd(game2(ring_open(i.coords))) for i in r["geom"].interiors]
        out["plots"].append(row)
    for r in trees:
        x, z = round(r["e"] - E0, 2), round(N0 - r["n"], 2)
        if tile_of(x, z) == (ix, iz):
            y = float(H(E0 + x, N0 - z))
            out["trees"].append(dict(x=x, y=round(y, 2), z=z, h=round(r["h"], 1), r=round(r["r"], 1), type=r["type"]))
            ys.append(y + r["h"])
    for c, w, h in hedges:
        for g in cut_lines(LineString(c), tb):
            l3 = drape(g, H)
            out["hedges"].append(dict(line=rnd(np.c_[game2(l3), l3[:, 2]][:, [0, 2, 1]]), w=round(w, 1), h=round(h, 1)))
    for r in waters:
        if r["kind"] == "line":
            for g in cut_lines(r["geom"], tb):
                l3 = drape(g, H)
                out["waters"].append(dict(id=r["id"], kind="line", width=max(.3, r["width"]), line=rnd(np.c_[game2(l3), l3[:, 2]][:, [0, 2, 1]])))
        elif owner(r["geom"].centroid) == (ix, iz):
            gb = r["geom"].bounds
            hh = Heights(raw, tuple(np.r_[np.floor(gb[:2]) - 1, np.ceil(gb[2:]) + 1]))
            e, n = np.meshgrid(np.arange(gb[0], gb[2], 1.0), np.arange(gb[1], gb[3], 1.0))
            m = shapely.contains_xy(r["geom"], e, n)
            y = float(np.percentile(hh(e[m], n[m]), 20)) if m.any() else float(hh(*r["geom"].representative_point().coords[0]))
            lift = lambda c: [[x, round(y, 2), z] for x, z in rnd(game2(ring_open(c)))]
            row = dict(id=r["id"], kind="area", ring=lift(shapely.simplify(r["geom"], .1).exterior.coords))
            if r["geom"].interiors:
                row["holes"] = [lift(i.coords) for i in r["geom"].interiors]
            out["waters"].append(row)
    (dst / "tile.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    if debug:
        np.savez_compressed(dst / "debug.npz", nd=nd, veg=veg, share=np.array([(t["e"], t["n"], t["h"], t["share"]) for t in trees]))
    return dict(id=f"{ix}_{iz}", ix=ix, iz=iz, minY=round(min(ys), 2), maxY=round(max(ys), 2), built=bool(out["buildings"]),
                inside=bool(D["inside"].intersects(core)) if "inside" in D else True, counts={k: len(v) for k, v in out.items()})


def wanted(work):
    """All tiles that touch the municipality or lie within 250 m of it and have data."""
    b = pickle.load(open(Path(work) / "boundary.pkl", "rb"))
    g = b.buffer(TILE)
    x0, n0, x1, n1 = g.bounds
    (a, d), (c, e) = tile_of(x0 - E0, N0 - n1), tile_of(x1 - E0, N0 - n0)
    return b, [(i, k) for k in range(d, e + 1) for i in range(a, c + 1) if g.intersects(shapely.box(*tile_bounds(i, k)))]


def has_data(raw, i, k):
    e0, n0, e1, n1 = tile_bounds(i, k)
    return all((Path(raw) / "dop20" / f"32{int(e // 1000)}_{int(n // 1000)}.tif").exists() for e in (e0, e1 - 1) for n in (n0, n1 - 1))


def _init(raw, work, out, inside):
    init(raw, work, out)
    D["inside"] = inside
    shapely.prepare(inside)


def main(raw, work, out, ids):
    t0 = time.time()
    debug = "--debug" in ids
    ids = {i for i in ids if not i.startswith("--")}
    out = Path(out)
    missing = [n for n in ("boundary", "landuse", "buildings", "newbuildings", "plots", "laser", "tone", "roads", "waters")
               if not (Path(work) / f"{n}.pkl").exists()]
    if missing:
        sys.exit(f"run prepare.py first, missing: {', '.join(missing)}")
    b, todo = wanted(work)
    todo = [t for t in todo if b.intersects(shapely.box(*tile_bounds(*t))) or has_data(raw, *t)]
    if ids:
        todo = [t for t in todo if f"{t[0]}_{t[1]}" in ids]
    cache = Path(work) / "entries.json"
    entries = json.loads(cache.read_text()) if ids and cache.exists() else {}
    with Pool(4, _init, (raw, work, str(out), b)) as pool:
        for n, e in enumerate(pool.imap_unordered(make_tile, [(*t, debug) for t in todo], chunksize=1), 1):
            entries[e["id"]] = e
            if n % 50 == 0 or n == len(todo):
                print(f"  {n}/{len(todo)} tiles, {time.time() - t0:.0f} s", flush=True)
    cache.write_text(json.dumps(entries))
    index = dict(version=1, origin=dict(e=E0, n=N0, h=H0), tileSize=TILE, heightMin=HEIGHT_MIN, heightStep=HEIGHT_STEP, attribution=ATTRIBUTION,
                 groundClasses=CLASSES, boundary=[rnd(game2(ring_open(r.coords))) for p in shapely.get_parts(b) for r in (p.exterior, *p.interiors)],
                 tiles=[entries[k] for k in sorted(entries, key=lambda s: tuple(map(int, s.split("_")))[::-1])])
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main(*sys.argv[1:4], sys.argv[4:])
