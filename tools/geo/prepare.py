"""Municipality-wide steps before tiling. Each step caches its result below WORK.

boundary, landuse, buildings, plots, laser, tone, roads and waters. Usage: prepare.py RAW WORK [step ...]
"""
import pickle, sys, time
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
import shapely
from shapely.geometry import Polygon, shape

from common import AGS, E0, H0, N0, read

ROOFS = {"1000": "flat", "2100": "shed", "2200": "shed", "3100": "gable", "3200": "hip", "3300": "hip", "3500": "gable"}


def to_utm(geoms):
    from pyproj import Transformer
    t = Transformer.from_crs(4326, 25832, always_xy=True)
    return shapely.transform(geoms, lambda a: np.c_[t.transform(a[:, 0], a[:, 1])])


def overture(raw, name):
    import pyarrow.parquet as pq
    rows = pq.read_table(raw / "overture" / f"{name}.parquet").to_pylist()
    g = to_utm(shapely.from_wkb([r["geometry"] for r in rows]))
    return list(zip(rows, g))


def boundary(raw):
    for r, g in overture(raw, "division"):
        if (r["names"] or {}).get("primary") == "Karlshuld" and r["subtype"] == "locality":
            return g
    raise RuntimeError("municipality boundary not found")


# ---------------------------------------------------------------- land use

def use_of(kind, sub):
    sub = sub or ""
    if kind == "Straßenverkehr":
        return "road"
    if kind == "Weg":
        return "path"
    if kind in ("Fließgewässer", "Stehendes Gewässer", "Hafenbecken"):
        return "water"
    if kind == "Wohnbaufläche":
        return "residential"
    if kind == "Fläche gemischter Nutzung":
        return "residential" if "Wohnen" in sub else "farm"
    if kind == "Landwirtschaft":
        return "meadow" if sub in ("Grünland", "Streuobstwiese", "Brachland") else "field"
    if kind in ("Wald", "Gehölz"):
        return "forest"
    if kind == "Industrie- und Gewerbefläche":
        return "commercial"
    if kind == "Sport-, Freizeit- und Erholungsfläche":
        return "sport"
    if kind in ("Fläche besonderer funktionaler Prägung", "Friedhof", "Platz"):
        return "public"
    return "other"


def landuse(raw):
    import fiona
    b = boundary(raw).buffer(800).bounds
    out = []
    with fiona.open(f"zip://{raw / 'landuse' / 'landuse.zip'}") as src:
        for f in src.filter(bbox=b):
            g = shape(f["geometry"])
            p = f["properties"]
            out.append((use_of(p["nutzart"], p["bez"]), p["nutzart"], p["bez"], g if g.is_valid else g.buffer(0)))
    return out


# ---------------------------------------------------------------- buildings

def _gml(path):
    from lxml import etree
    B, G = "{http://www.opengis.net/citygml/building/1.0}", "{http://www.opengis.net/gml}"
    X = "{urn:oasis:names:tc:ciq:xsdschema:xAL:2.0}"
    gen = "{http://www.opengis.net/citygml/generics/1.0}"
    out = []
    for _, e in etree.iterparse(str(path), tag=[B + "Building"], huge_tree=True):
        ring = lambda r: np.array(r.findtext(".//" + G + "posList").split(), float).reshape(-1, 3)[:-1]
        surf = []
        for t, tag in (("roof", "RoofSurface"), ("wall", "WallSurface"), ("ground", "GroundSurface")):
            for s in e.iter(B + tag):
                for p in s.iter(G + "Polygon"):
                    surf.append((t, ring(p.find(G + "exterior")), [ring(i) for i in p.findall(G + "interior")]))
        attr = {a.get("name"): a.findtext(gen + "value") for a in e.findall(gen + "stringAttribute")}
        roofs = {ROOFS.get(r.text, "other") for r in e.iter(B + "roofType")}
        st = e.findtext(".//" + B + "storeysAboveGround")
        out.append(dict(id=e.get(G + "id"), use=e.findtext(B + "function") or "", addr=e.findtext(f".//{X}ThoroughfareName"),
                        number=e.findtext(f".//{X}ThoroughfareNumber"), roof=roofs.pop() if len(roofs) == 1 else "other",
                        storeys=int(st) if st else None, surf=surf, attr=attr))
        e.clear()
    return out


def normal(r):
    """Newell normal, length is twice the area."""
    q = r - r[0]
    return np.cross(q, np.roll(q, -1, 0)).sum(0)


def buildings(raw):
    import re
    seen, out, flipped = set(), [], 0
    with Pool(4) as pool:
        files = pool.map(_gml, sorted((raw / "lod2").glob("*.gml")))
    for b in (b for f in files for b in f):
        ground = [s for s in b["surf"] if s[0] == "ground"]
        if b["id"] in seen or not ground:
            continue
        seen.add(b["id"])
        # Outward normals: the signed volume of the closed shell is positive.
        c = np.concatenate([s[1] for s in b["surf"]]).mean(0)
        if sum(np.dot(r[0] - c, normal(r)) for _, r, _ in b["surf"]) < 0:
            b["surf"] = [(t, r[::-1], [h[::-1] for h in hs]) for t, r, hs in b["surf"]]
            flipped += 1
        fp = shapely.union_all([Polygon(r[:, :2], [h[:, :2] for h in hs]).buffer(0) for _, r, hs in ground])
        if fp.geom_type != "Polygon":  # parts that touch in one point only
            fp = fp.buffer(.05, join_style="mitre").buffer(-.05, join_style="mitre")
        if fp.geom_type != "Polygon":
            fp = max(fp.geoms, key=lambda g: g.area)
        b["fp"] = shapely.remove_repeated_points(fp, .01)
        zs = np.concatenate([s[1] for s in b["surf"]])[:, 2]
        roof = [s[1] for s in b["surf"] if s[0] == "roof"]
        b["base"] = min(s[1][:, 2].min() for s in ground)
        b["ridge"] = zs.max()
        b["eave"] = float(b["attr"].get("NiedrigsteTraufeDesGebaeudes") or min((r[:, 2].min() for r in roof), default=zs.max()))
        if b["storeys"] is None:
            # Typical wall height, weighted by area: low porches do not decide the storey count.
            lo = sorted((r[:, 2].min(), abs(normal(r)[2])) for r in roof)
            w = np.cumsum([a for _, a in lo]) if lo else [0]
            typ = lo[int(np.searchsorted(w, w[-1] / 2))][0] if lo else b["eave"]
            b["storeys"] = max(1, round((typ - b["base"] - .3) / 2.8))
        m = re.match(r"^(.*?)\s+(\d+\s*\w?(?:\s*[-/]\s*\d+\s*\w?)?)$", b["addr"] or "")
        b["street"], b["number"] = (m[1], m[2]) if m and not b["number"] else (b["addr"], b["number"])
        b["kind"] = "structure" if b["use"].startswith("51009") else "building"
        del b["addr"]
        out.append(b)
    mine = [b for b in out if b["attr"].get("Gemeindeschluessel") == AGS]
    print(f"  {len(out)} objects, Karlshuld {len(mine)}, of these buildings {sum(b['kind'] == 'building' for b in mine)}, flipped {flipped}")
    return out


def _new_building(a):
    """Shape a building from the surface model at a hand-checked spot: outline, eave and ridge."""
    raw, q = a
    from common import Heights
    from roads import VEG, ndvi
    e, n = q["x"] + E0, N0 - q["z"]
    b = (np.floor(e) - 30, np.floor(n) - 30, np.floor(e) + 30, np.floor(n) + 30)
    dom, _ = read(raw, "dom20", b)
    d = cv2.medianBlur(dom[..., 0].astype("f4"), 5)
    H = Heights(raw, b)
    ground = cv2.resize(H.g[:-1, :-1].astype("f4"), d.shape[::-1]) + H0
    rgb, _ = read(raw, "dop20", b)
    nir, _ = read(raw, "cir", b)
    up = ((d - ground > q.get("min", 2.2)) & (ndvi(rgb, nir[..., 0]) < VEG + .1)).astype("u1")
    old = np.zeros_like(up)
    for g in q["old"]:
        c = np.asarray(g.exterior.coords)
        cv2.fillPoly(old, [np.round(np.c_[(c[:, 0] - b[0]) / .2, (b[3] - c[:, 1]) / .2]).astype("i4")], 1)
    up[cv2.dilate(old, np.ones((3, 3), "u1")) > 0] = 0
    up = cv2.morphologyEx(cv2.morphologyEx(up, cv2.MORPH_CLOSE, np.ones((5, 5), "u1")), cv2.MORPH_OPEN, np.ones((13, 13), "u1"))
    _, lab = cv2.connectedComponents(up)
    r, c = int((b[3] - n) / .2), int((e - b[0]) / .2)
    near = lab[max(0, r - 10):r + 11, max(0, c - 10):c + 11]
    ids = np.bincount(near[near > 0]) if (near > 0).any() else [0]
    if not np.any(ids):
        raise RuntimeError(f"nothing raised at {q['x']}, {q['z']}")
    rr, cc = np.nonzero(lab == int(np.argmax(ids)))
    xy = np.c_[b[0] + (cc + .5) * .2, b[3] - (rr + .5) * .2]
    z = d[rr, cc]
    (_, _), _, ang = cv2.minAreaRect(np.c_[xy - xy[0]].astype("f4"))
    t = np.array([np.cos(np.radians(ang)), np.sin(np.radians(ang))])
    v = np.array([-t[1], t[0]])
    span = lambda w: np.percentile(xy @ w, [1, 99])
    # The ridge runs along the direction in which the height changes least.
    slope = lambda w: abs(np.polyfit(np.abs(xy @ w - span(w).mean()), z, 1)[0])
    if q["roof"] == "shed":
        slope = lambda w: abs(np.polyfit(xy @ w, z, 1)[0])
    if slope(t) > slope(v):
        t, v = v, t
    if np.cross(np.r_[t, 0], np.r_[v, 0])[2] < 0:
        v = -v
    (s0, s1), (u0, u1) = span(t), span(v)
    over = .3  # eaves
    s0, s1, u0, u1 = s0 + over, s1 - over, u0 + over, u1 - over
    P = lambda s, u, h: np.r_[s * t + u * v, h]
    k = xy @ v
    um, w = (u0 + u1) / 2, u1 - u0
    band = lambda m: float(np.median(z[m]))
    edge = min(1.2, w / 5)
    lo0, lo1 = band(k < u0 + edge), band(k > u1 - edge)
    top = float(np.percentile(z[np.abs(k - um) < .6], 60))
    corner = np.array([P(s, u, 0)[:2] for s in (s0, s1) for u in (u0, u1)])
    base = float((H(corner[:, 0], corner[:, 1]) + H0).min())
    if q["roof"] == "flat":
        lo0 = lo1 = top = float(np.median(z))
    elif q["roof"] == "shed":
        pass
    else:
        eave = min(lo0, lo1)
        eave -= max(0, (top - eave) * (edge / 2) / (w / 2 - edge / 2))  # from the middle of the strip out to the wall
        lo0 = lo1 = max(base + 2, eave)
        top = max(top, lo0 + .3)
    A, B, C_, D_ = (P(s, u, h) for s, u, h in ((s0, u0, lo0), (s1, u0, lo0), (s1, u1, lo1), (s0, u1, lo1)))
    a, b_, c_, d_ = (np.r_[p[:2], base] for p in (A, B, C_, D_))
    R, L = P(s0, um, top), P(s1, um, top)
    surf = [("ground", np.array([a, d_, c_, b_]), [])]
    if q["roof"] in ("flat", "shed"):
        surf += [("roof", np.array([A, B, C_, D_]), [])]
        walls = [[a, b_, B, A], [b_, c_, C_, B], [c_, d_, D_, C_], [d_, a, A, D_]]
    elif q["roof"] == "hip":
        inset = min(w / 2, (s1 - s0) / 2 - .1)
        R, L = P(s0 + inset, um, top), P(s1 - inset, um, top)
        surf += [("roof", np.array(f), []) for f in ([A, B, L, R], [C_, D_, R, L], [B, C_, L], [D_, A, R])]
        walls = [[a, b_, B, A], [b_, c_, C_, B], [c_, d_, D_, C_], [d_, a, A, D_]]
    else:
        surf += [("roof", np.array(f), []) for f in ([A, B, L, R], [C_, D_, R, L])]
        walls = [[a, b_, B, A], [b_, c_, C_, L, B], [c_, d_, D_, C_], [d_, a, A, R, D_]]
    surf += [("wall", np.array(f), []) for f in walls]
    zmax = max(lo0, lo1) if q["roof"] in ("flat", "shed") else top
    return dict(id=f"new_{round(q['x'])}_{round(q['z'])}", use=q["use"], street=None, number=None, roof=q["roof"], kind="building",
                storeys=max(1, round((min(lo0, lo1) - base - .3) / 2.8)), surf=surf, attr={}, fp=Polygon([p[:2] for p in (A, B, C_, D_)]),
                base=base, ridge=zmax, eave=min(lo0, lo1))


def newbuildings(raw, work):
    """Buildings that stand in the 2026 survey but not in the LoD2 model. check.py lists candidates; the list is kept by hand."""
    import json
    todo = json.loads((Path(__file__).parent / "new_buildings.json").read_text())
    b = pickle.load(open(work / "buildings.pkl", "rb"))
    tree = shapely.STRtree([x["fp"] for x in b])
    for q in todo:
        q["old"] = [b[i]["fp"] for i in tree.query(shapely.Point(q["x"] + E0, N0 - q["z"]).buffer(45))]
    with Pool(4) as pool:
        out = pool.map(_new_building, [(raw, q) for q in todo])
    print(f"  {len(out)} buildings added")
    return out


# ---------------------------------------------------------------- plots

def _plots_km(a):
    """Regions between the parcel lines of one 1 km map, with building regions marked and all lines closed."""
    raw, work, km = a
    import rasterio
    from rasterio.features import rasterize
    with rasterio.open(raw / "parcels" / f"{km}.tif") as f:
        line, tr = f.read(1), f.transform
    e, n = (int(v) * 1000 for v in km.split("_"))
    num, lab, st, _ = cv2.connectedComponentsWithStats((line == 0).astype("u1"), connectivity=4)
    b = pickle.load(open(work / "buildings.pkl", "rb"))
    box = shapely.box(e, n, e + 1000, n + 1000)
    fps = [x["fp"].buffer(.15) for x in b if x["fp"].intersects(box)]
    cover = rasterize(fps, out_shape=line.shape, transform=tr, all_touched=True, dtype="uint8") if fps else np.zeros_like(line)
    cnt = np.bincount(lab.ravel(), minlength=num)
    inb = np.bincount(lab.ravel(), weights=cover.ravel(), minlength=num)
    isb = inb > .8 * cnt
    border = [lab[0].copy(), lab[-1].copy(), lab[:, 0].copy(), lab[:, -1].copy()]
    while True:  # lines are one pixel wide, so a few rounds of copying a neighbour close them
        r, c = np.nonzero(lab == 0)
        if not len(r):
            break
        v = np.zeros(len(r), lab.dtype)
        for dr, dc in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            v = np.where(v == 0, lab[np.clip(r + dr, 0, 4999), np.clip(c + dc, 0, 4999)], v)
        lab[r, c] = v
    adj = defaultdict(int)
    for p, q in ((lab[:, :-1], lab[:, 1:]), (lab[:-1], lab[1:])):
        d = p != q
        p, q = p[d].astype("i8"), q[d].astype("i8")
        u, c = np.unique(np.minimum(p, q) * num + np.maximum(p, q), return_counts=True)
        for s, k in zip(u.tolist(), c.tolist()):
            adj[divmod(s, num)] += k
    np.save(work / "plots" / f"{km}.npy", lab.astype("i4"))
    return km, num, cnt, isb, border, dict(adj)


def _shapes_km(a):
    work, km, lut = a
    from rasterio.features import shapes
    from rasterio.transform import from_origin
    e, n = (int(v) * 1000 for v in km.split("_"))
    lab = lut[np.load(work / "plots" / f"{km}.npy")]
    return [(int(v), shape(g)) for g, v in shapes(lab.astype("i4"), connectivity=4, transform=from_origin(e, n + 1000, .2, .2))]


def plots(raw, work):
    (work / "plots").mkdir(exist_ok=True)
    kms = sorted(p.stem for p in (raw / "parcels").glob("*.tif"))
    with Pool(4) as pool:
        res = pool.map(_plots_km, [(raw, work, k) for k in kms], chunksize=1)
    off, base = {}, 0
    for km, num, *_ in res:
        off[km], base = base, base + num
    parent = np.arange(base)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    by = {r[0]: r for r in res}
    for km, r in by.items():
        e, n = map(int, km.split("_"))
        for other, s, t in ((f"{e+1}_{n}", 3, 2), (f"{e}_{n-1}", 1, 0)):
            if other in by:
                p, q = r[4][s], by[other][4][t]
                ok = (p > 0) & (q > 0)
                for a, b in set(zip(p[ok].tolist(), q[ok].tolist())):
                    parent[find(a + off[km])] = find(b + off[other])
    root = np.array([find(i) for i in range(base)])
    area, bld, adj = np.zeros(base), np.zeros(base), defaultdict(lambda: defaultdict(int))
    for km, num, cnt, isb, _, ad in res:
        np.add.at(area, root[off[km]:off[km] + num], cnt)
        np.add.at(bld, root[off[km]:off[km] + num], cnt * isb)
        for (s, t), k in ad.items():
            s, t = root[s + off[km]], root[t + off[km]]
            if s != t:
                adj[s][t] += k
                adj[t][s] += k
    # Building regions and slivers (digits, line gaps) join the neighbour with the longest common border.
    small = {i for i in adj if bld[i] > .5 * area[i] or area[i] < 5 / .04}
    merged = {}
    while small:
        done = []
        for i in small:
            c = [(k, t) for t, k in adj[i].items() if t not in small]
            if c:
                done.append((i, max(c)[1]))
        if not done:
            break
        for i, t in done:
            merged[i] = t
            small.discard(i)
    lut_g = root.copy()
    for i in range(base):
        while lut_g[i] in merged:
            lut_g[i] = merged[lut_g[i]]
    with Pool(4) as pool:
        sh = pool.map(_shapes_km, [(work, km, lut_g[off[km]:off[km] + by[km][1]]) for km in kms], chunksize=1)
    parts = defaultdict(list)
    for v, g in (x for s in sh for x in s):
        parts[v].append(g)
    polys = [g for v in parts.values() for g in shapely.get_parts(shapely.union_all(v))]
    polys = shapely.coverage_simplify(np.array(polys), 1.4)
    polys = [g for g in polys if not g.is_empty and g.area > 2]
    # Land use by the largest share of the area.
    lu = landuse(raw)
    tree = shapely.STRtree([l[3] for l in lu])
    out = []
    for g in polys:
        share = defaultdict(float)
        for j in tree.query(g, predicate="intersects"):
            share[lu[j][0]] += lu[j][3].intersection(g).area
        out.append(dict(geom=g, use=max(share, key=share.get) if share else "other"))
    print(f"  {len(out)} plots")
    return out


# ---------------------------------------------------------------- laser

def _laser_km(a):
    """Share of all laser returns above 2 m per 1 m cell. Flown leafless in December: conifers stay dense."""
    raw, work, km = a
    import laspy
    dst = work / "laser" / f"{km}.npz"
    if dst.exists():
        return
    e, n = (int(v) * 1000 for v in km.split("_"))
    g, _ = read(raw, "dgm1", (e, n, e + 1000, n + 1000))
    g = g[..., 0]
    allp, high = np.zeros(10**6, "u4"), np.zeros(10**6, "u4")
    with laspy.open(raw / "laser" / f"{km}.laz") as f:
        for p in f.chunk_iterator(4_000_000):
            c = np.clip((np.asarray(p.x) - e).astype(int), 0, 999)
            r = np.clip((n + 1000 - np.asarray(p.y)).astype(int), 0, 999)
            i = r * 1000 + c
            allp += np.bincount(i, minlength=10**6).astype("u4")
            high += np.bincount(i[np.asarray(p.z) - g[r, c] > 2], minlength=10**6).astype("u4")
    tmp = dst.with_suffix(".part.npz")
    np.savez_compressed(tmp, all=np.minimum(allp, 65535).astype("u2").reshape(1000, 1000),
                        high=np.minimum(high, 65535).astype("u2").reshape(1000, 1000))
    tmp.rename(dst)


def laser(raw, work):
    (work / "laser").mkdir(exist_ok=True)
    kms = sorted(p.stem for p in (raw / "laser").glob("*.laz"))
    with Pool(4) as pool:
        for i, _ in enumerate(pool.imap_unordered(_laser_km, [(raw, work, k) for k in kms]), 1):
            if i % 10 == 0 or i == len(kms):
                print(f"  {i}/{len(kms)}", flush=True)
    return len(kms)


# ---------------------------------------------------------------- aerial colours

def lot(e, n):
    """The survey of May 2026 joins three flight lots here, with hard steps in exposure along N 5394000 and E 670000."""
    return "north" if n >= 5394 else "southwest" if e <= 669 else "southeast"


def tone(raw):
    """Colour curves that bring the two southern lots to the look of the northern one, which holds the village centre.

    Pixels that touch across the seam show the same ground, so their value pairs give the curve directly.
    """
    from scipy.interpolate import PchipInterpolator
    km = sorted((int(p.name[2:5]), int(p.name[6:10])) for p in (raw / "dop20").glob("32*.tif"))
    pairs = defaultdict(list)
    for e, n in km:
        if n == 5393 and (e, n + 1) in km:
            E = e * 1000
            south, north = (read(raw, "dop20", (E, y, E + 1000, y + 1))[0][..., :3].astype("f4") for y in (5393999, 5394000))
            # Means of 1 m cells beside the seam; the aerial has 5 pixels per metre.
            f = lambda a: a.reshape(5, 1000, 5, 3).mean((0, 2))
            pairs[lot(e, n)].append(np.c_[f(south), f(north)])
    out = {}
    for name, p in pairs.items():
        p = np.concatenate(p)
        lut = []
        for c in range(3):
            x, y = p[:, c], p[:, c + 3]
            edges = np.unique(np.concatenate([np.percentile(x, np.arange(0, 100, 10)), np.arange(110, 250, 20), [256]]))
            kx, ky = [0.0], [0.0]
            for a, b in zip(edges, edges[1:]):
                m = (x >= a) & (x < b)
                if m.sum() >= 12 and np.median(x[m]) > kx[-1] + 4:
                    kx.append(float(np.median(x[m])))
                    ky.append(max(float(np.median(y[m])), ky[-1]))
            kx.append(255.0)
            ky.append(max(250.0, ky[-1]))
            lut.append(np.clip(PchipInterpolator(kx, ky)(np.arange(256)), 0, 255).round().astype("u1"))
        print(f"  {name}: 60/120/200 become " + ", ".join("/".join(str(l[v]) for v in (60, 120, 200)) for l in lut))
        out.update({k: lut for k in km if lot(*k) == name})
    return out


# ---------------------------------------------------------------- run

def step(name, work, fn):
    dst = work / f"{name}.pkl"
    if dst.exists():
        return
    t = time.time()
    print(name, flush=True)
    r = fn()
    with open(dst.with_suffix(".part"), "wb") as f:
        pickle.dump(r, f)
    dst.with_suffix(".part").rename(dst)
    print(f"  {time.time() - t:.0f} s", flush=True)


def main(raw, work, only=None):
    raw, work = Path(raw), Path(work)
    work.mkdir(parents=True, exist_ok=True)
    from roads import roads, waters
    steps = [("boundary", lambda: boundary(raw)), ("landuse", lambda: landuse(raw)), ("buildings", lambda: buildings(raw)),
             ("newbuildings", lambda: newbuildings(raw, work)),
             ("plots", lambda: plots(raw, work)), ("laser", lambda: laser(raw, work)), ("tone", lambda: tone(raw)), ("roads", lambda: roads(raw, work)),
             ("waters", lambda: waters(raw, work))]
    for name, fn in steps:
        if not only or name in only:
            step(name, work, fn)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], set(sys.argv[3:]) or None)
