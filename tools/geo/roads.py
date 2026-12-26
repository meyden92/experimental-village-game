"""Road and water lines from OpenStreetMap (via Overture), fitted to the aerial image and the terrain."""
import pickle
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import shapely
from shapely.geometry import LineString

from common import Heights, read, toned

#        default width, largest carriageway width
WIDTH = {"motorway": (11, 12), "trunk": (8, 9), "primary": (7, 8), "secondary": (6.5, 7), "tertiary": (6, 6.5),
         "residential": (5, 6), "unclassified": (4.5, 6), "living_street": (4.5, 6), "service": (3.5, 5), "driveway": (3, 5),
         "track": (3, 4), "path": (1.5, 2.5), "footway": (1.5, 2.5), "cycleway": (2, 3), "steps": (1.5, 2.5), "unknown": (3, 5)}
STREETS = {"primary", "secondary", "tertiary", "residential", "unclassified", "living_street"}
SURFACE = {"paved": "asphalt", "paving_stones": "paving_stones", "gravel": "gravel", "unpaved": "gravel", "dirt": "dirt"}
VEG = 0.16     # NDVI-like index above this is vegetation
STEP, REACH = 4.0, 12.0
OFFS = np.arange(-REACH, REACH + .01, .25)   # across the line, positive to the right

_road_parcels = _tone = None


def ndvi(rgb, nir):
    r, n = rgb[..., 0].astype("f4"), nir.astype("f4")
    return (n - r) / np.maximum(n + r, 1)


def sample(a, bounds, res, e, n):
    c = np.clip(((e - bounds[0]) / res).astype(int), 0, a.shape[1] - 1)
    r = np.clip(((bounds[3] - n) / res).astype(int), 0, a.shape[0] - 1)
    return a[r, c]


def stations(line, step):
    """Points along the line with their right-hand normals."""
    k = max(2, int(np.ceil(line.length / step)) + 1)
    s = np.linspace(0, line.length, k)
    p = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    a = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 1, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 1, line.length)))
    t = b - a
    t /= np.maximum(np.hypot(*t.T), 1e-9)[:, None]
    return s, p, np.c_[t[:, 1], -t[:, 0]]


def smooth(v, k):
    """Running median, then running mean; NaN are bridged."""
    ok = ~np.isnan(v)
    if not ok.any():
        return np.zeros_like(v)
    v = np.interp(np.arange(len(v)), np.flatnonzero(ok), v[ok])
    p = np.pad(v, k, mode="edge")
    m = np.array([np.median(p[i:i + 2 * k + 1]) for i in range(len(v))])
    p = np.pad(m, k, mode="edge")
    return np.array([p[i:i + 2 * k + 1].mean() for i in range(len(v))])


def _init(work):
    global _road_parcels, _tone
    _tone = pickle.load(open(work / "tone.pkl", "rb"))
    g = [p["geom"] for p in pickle.load(open(work / "plots.pkl", "rb")) if p["use"] in ("road", "path")]
    _road_parcels = shapely.STRtree(g)


def _fit(a):
    raw, line, cls = a
    s, p, nr = stations(line, STEP)
    b = line.bounds
    b = (np.floor(b[0] - 16), np.floor(b[1] - 16), np.ceil(b[2] + 16), np.ceil(b[3] + 16))
    rgb, v1 = read(raw, "dop20", b)
    nir, v2 = read(raw, "cir", b)
    default, cap = WIDTH.get(cls, (3, 5))
    out = dict(shift=np.zeros(len(s)), width=default, sidewalk=None, rgb=None, s=s, p=p, nr=nr)
    if not v1.any():
        return out
    e = p[:, :1] + nr[:, :1] * OFFS
    n = p[:, 1:] + nr[:, 1:] * OFFS
    nv = (sample(ndvi(rgb, nir[..., 0]), b, .2, e, n) < VEG) & sample(v1 & v2, b, .2, e, n)
    rgb = toned(rgb, b, _tone)  # the index above was calibrated on the original values
    if cls in STREETS:  # paved front yards beside the road do not count
        inside = np.zeros(e.size, bool)
        inside[np.unique(_road_parcels.query(shapely.points(e.ravel(), n.ravel()), predicate="within")[0])] = True
        inside = inside.reshape(e.shape)
        has = inside[:, len(OFFS) // 2 - 6:len(OFFS) // 2 + 7].any(1)
        nv &= inside | ~has[:, None]
    mid = len(OFFS) // 2
    L, R = np.full(len(s), np.nan), np.full(len(s), np.nan)
    for i, row in enumerate(nv):
        near = [j for j in range(mid - 8, mid + 9) if row[j]]
        if not near:
            continue
        lo = hi = min(near, key=lambda j: abs(j - mid))
        gap = 0
        while lo - 1 - gap >= 0 and gap < 3:
            if row[lo - 1 - gap]:
                lo, gap = lo - 1 - gap, 0
            else:
                gap += 1
        gap = 0
        while hi + 1 + gap < len(row) and gap < 3:
            if row[hi + 1 + gap]:
                hi, gap = hi + 1 + gap, 0
            else:
                gap += 1
        L[i], R[i] = OFFS[lo], OFFS[hi]
    W = R - L + .25
    ok = ~np.isnan(W) & (W > .6 * default) & (W < 2.6 * cap + 2)
    if ok.sum() < max(2, .25 * len(s)):
        return out
    c = np.where(ok, (L + R) / 2, np.nan)
    if cls not in STREETS:  # yards widen the run on one side, so wide places do not move the line
        c = np.where(W < 1.6 * cap, c, np.nan)
    w = float(np.median(W[ok]))
    shift = np.clip(smooth(c, 4), -2.5, 2.5)
    width, side = float(np.clip(w, .7 * default, cap)), None
    # Mean colour across the road: kerbs show up as steps once hundreds of metres are averaged.
    if cls in STREETS and ok.sum() >= 5:
        half = w / 2
        o = np.arange(-half + .125, half, .25)
        q = p[ok] + nr[ok] * shift[ok][:, None]
        pc = sample(rgb, b, .2, q[:, :1] + nr[ok][:, :1] * o, q[:, 1:] + nr[ok][:, 1:] * o)[..., :3].astype("f4").mean(2)
        prof = np.median(pc, 0)
        best = (0, 0, 0)
        for i in range(0, 13):
            for j in range(0, 13):
                inner = len(o) - i - j
                if inner * .25 < .75 * default or inner * .25 > cap + .5 or 0 < i < 4 or 0 < j < 4:
                    continue
                m = prof[i:len(o) - j]
                err = ((m - m.mean()) ** 2).sum() + sum(((x - x.mean()) ** 2).sum() for x in (prof[:i], prof[len(o) - j:]) if len(x))
                gain = ((prof - prof.mean()) ** 2).sum() - err
                step = min([abs(x.mean() - m.mean()) for x in (prof[:i], prof[len(o) - j:]) if len(x)] or [0])
                if step > 6 and gain > best[0]:
                    best = (gain, i, j)
        i, j = best[1:]
        if i or j:
            width = (len(o) - i - j) * .25
            shift = shift + (i - j) * .125
            side = (i * .25, j * .25)
        elif w > cap + 1.5:  # wide but uniform: keep the usual width and treat the rest as sidewalk
            side = ((w - cap) / 2,) * 2
    q = p + nr * shift[:, None]
    out.update(shift=shift, width=round(width, 2), sidewalk=side, rgb=np.median(sample(rgb, b, .2, q[:, 0], q[:, 1])[:, :3], 0))
    return out


def between(rules, key, length):
    """Overture range rules as (from, to, value) in metres."""
    for r in rules or []:
        a, b = r.get("between") or (0, 1)
        yield a * length, b * length, r[key]


def roads(raw, work):
    from prepare import overture
    area = pickle.load(open(work / "boundary.pkl", "rb")).buffer(400)
    todo = []
    for r, g in overture(raw, "segment"):
        if r["subtype"] != "road" or g.geom_type != "LineString" or not g.intersects(area) or g.length < 1:
            continue
        cls = r["class"] or "unknown"
        sub = next((v for *_, v in between(r["subclass_rules"], "value", 1)), None)
        surf = max(between(r["road_surface"], "value", 1), key=lambda t: t[1] - t[0], default=(0, 0, None))[2]
        bridges = [(a, b) for a, b, v in between(r["road_flags"], "values", g.length) if "is_bridge" in v]
        todo.append(dict(id=r["id"], cls=cls, fit="driveway" if sub == "driveway" else cls, name=(r["names"] or {}).get("primary"),
                         surface=SURFACE.get(surf), bridges=bridges, line=g))
    with Pool(4, _init, (work,)) as pool:
        fits = pool.map(_fit, [(raw, t["line"], t["fit"]) for t in todo], chunksize=16)
    # Ends that meet must still meet: solve one displacement per junction from all shifts arriving there.
    node = defaultdict(list)
    key = lambda p: (round(p[0], 1), round(p[1], 1))
    for f in fits:
        for i in (0, -1):
            node[key(f["p"][i])].append((f["nr"][i], f["shift"][i]))
    disp = {}
    for k, v in node.items():
        A, c = np.array([n for n, _ in v]), np.array([s for _, s in v])
        d = np.linalg.solve(A.T @ A + .05 * np.eye(2), A.T @ c)
        disp[k] = d * min(1, 3 / max(np.hypot(*d), 1e-9))
    out = []
    for t, f in zip(todo, fits):
        d = f["nr"] * f["shift"][:, None]
        L = f["s"][-1]
        blend = min(8, L / 2)
        w0 = np.clip(1 - f["s"] / blend, 0, 1)[:, None]
        w1 = np.clip(1 - (L - f["s"]) / blend, 0, 1)[:, None]
        q = f["p"] + d * (1 - w0) * (1 - w1) + disp[key(f["p"][0])] * w0 + disp[key(f["p"][-1])] * w1 * (1 - w0)
        # Keep original bends by simplifying the dense line instead of resampling it.
        line = LineString(q)
        surface = t["surface"]
        if surface is None or (surface == "asphalt" and t["fit"] in ("track", "path")):
            surface = guess_surface(f["rgb"], t["fit"]) or surface
        base = dict(id=t["id"], cls=t["cls"], name=t["name"], width=f["width"], surface=surface, sidewalk=f["sidewalk"])
        cuts = sorted({0.0, L, *(x for b in t["bridges"] for x in b)})
        for a, b in zip(cuts, cuts[1:]):
            if b - a < .3:
                continue
            m = (f["s"] > a) & (f["s"] < b)
            ends = [shapely.get_coordinates(shapely.line_interpolate_point(line, x * line.length / L)) for x in (a, b)]
            part = shapely.simplify(LineString(np.vstack([ends[0], q[m], ends[1]])), .12)
            out.append(dict(base, bridge=any(x <= (a + b) / 2 <= y for x, y in t["bridges"]), geom=part))
    print(f"  {len(todo)} roads, {sum(r['geom'].length for r in out) / 1000:.0f} km, {sum(r['bridge'] for r in out)} bridges, "
          f"{sum(r['sidewalk'] is not None for r in out)} parts with sidewalks")
    return out


def guess_surface(rgb, cls):
    if rgb is None:
        return "asphalt" if cls in STREETS else None
    if cls in STREETS:
        return "asphalt"
    r, g, b = map(float, rgb)
    warm, lum = r - b, (r + g + b) / 3
    if warm > 24:
        return "gravel" if lum > 130 else "dirt"
    if lum > 172 and warm > 17:
        return "gravel"
    return "paving_stones" if cls == "driveway" else "asphalt"


# ---------------------------------------------------------------- water

def _ditch(a):
    """Move a ditch line onto the lowest ground near it and measure the width of its bed."""
    raw, line = a
    s, p, nr = stations(line, 5)
    b = line.bounds
    b = (np.floor(b[0] - 14), np.floor(b[1] - 14), np.ceil(b[2] + 14), np.ceil(b[3] + 14))
    h = Heights(raw, b)
    o = np.arange(-12, 12.1, .5)
    z = h(p[:, :1] + nr[:, :1] * o, p[:, 1:] + nr[:, 1:] * o)
    near = np.abs(o) <= 4
    low = np.where(near, z + .01 * np.abs(o), 1e9).argmin(1)
    shift = smooth(o[low], 2)
    q = p + nr * shift[:, None]
    w = []
    for i, row in enumerate(z):
        j = k = low[i]
        t = row[low[i]] + .2
        while j > 0 and row[j - 1] < t:
            j -= 1
        while k < len(o) - 1 and row[k + 1] < t:
            k += 1
        w.append((k - j + 1) * .5)
    depth = np.median(np.percentile(z, 80, axis=1) - z[np.arange(len(z)), low])
    return LineString(q), float(np.median(w)), float(depth)


def waters(raw, work):
    from prepare import overture
    area = pickle.load(open(work / "boundary.pkl", "rb")).buffer(400)
    lu = pickle.load(open(work / "landuse.pkl", "rb"))
    lines = [(r["id"], g) for r, g in overture(raw, "water") if g.geom_type == "LineString" and g.intersects(area) and g.length > 2]
    with Pool(4) as pool:
        fit = pool.map(_ditch, [(raw, g) for _, g in lines], chunksize=4)
    out = []
    for (i, _), (g, w, depth) in zip(lines, fit):
        out.append(dict(id=i, kind="line", geom=shapely.simplify(g, .15), width=round(min(w, 12) if depth > .15 else 1.0, 2)))
    known = shapely.union_all([shapely.buffer(w["geom"], 6) for w in out])
    n = 0
    for k, (_, kind, _, g) in enumerate(lu):
        if kind not in ("Stehendes Gewässer", "Fließgewässer") or not g.intersects(area):
            continue
        # A stream parcel that already has a line would double it.
        if kind == "Fließgewässer" and g.intersection(known).area > .4 * g.area:
            continue
        for j, q in enumerate(shapely.get_parts(g)):
            if q.area > 10:
                n += 1
                out.append(dict(id=f"tn-{round(q.centroid.x)}-{round(q.centroid.y)}-{j}", kind="area", geom=q, still=kind[0] == "S"))
    print(f"  {len(lines)} ditches and streams, {n} areas")
    return out
