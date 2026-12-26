"""Traces the shores of quarry lakes that have grown since the official map, from the aerial image.

Usage: shores.py OVERTURE_WATER.parquet     (needs numpy opencv-python-headless pillow pyproj shapely pyarrow)
The parquet file is Overture's base/water, as tools/geo/fetch.py fetches it.
Writes data/shores.json: rings in game coordinates and the colour of the water in the image. tools/water/build.ts joins them with the waters of the tiles.
"""
import json, sys
from pathlib import Path
import cv2, numpy as np, pyarrow.parquet as pq, shapely
from PIL import Image
from pyproj import Transformer
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).parents[2]
WORLD = ROOT / "public/world"
ORIGIN = (668700, 5394300)
TILE = 250                      # metres, one pixel per metre
SMOOTH = .6                     # brightness deviation in 5 m: water is far smoother than any field
MIN_AREA = 1500
KNOWN = .2                      # share of a found area that a map must know as water: wet moor soil looks the same
UNMAPPED = [(2820, -180)]       # lakes no map knows, found by eye in the aerial image

index = json.loads((WORLD / "index.json").read_text())["tiles"]
x0, z0 = min(t["ix"] for t in index) * TILE, min(t["iz"] for t in index) * TILE
w, h = (max(t["ix"] for t in index) + 1) * TILE - x0, (max(t["iz"] for t in index) + 1) * TILE - z0
rgb, have, known = np.zeros((h, w, 3), "f4"), np.zeros((h, w), "u1"), np.zeros((h, w), "u1")


def rings(p):
    return [list(r.coords) for g in getattr(p, "geoms", [p]) if g.geom_type == "Polygon" for r in (g.exterior, *g.interiors)]


def mark(p):
    cv2.fillPoly(known, [np.round((np.array(r)[:, :2] - (x0, z0)) * 16).astype("i4") for r in rings(p)], 1, shift=4)


utm = Transformer.from_crs(4326, 25832, always_xy=True)


def to_game(points):
    e, n = utm.transform(points[:, 0], points[:, 1])
    return np.column_stack([e - ORIGIN[0], ORIGIN[1] - n])


maps = [shapely.transform(g, to_game).buffer(0) for g in map(shapely.from_wkb, pq.read_table(sys.argv[1], columns=["geometry"])["geometry"].to_pylist()) if "Polygon" in g.geom_type]
for t in index:
    folder, y, x = WORLD / "tiles" / t["id"], t["iz"] * TILE - z0, t["ix"] * TILE - x0
    rgb[y:y + TILE, x:x + TILE] = np.asarray(Image.open(folder / "aerial.webp").convert("RGB").resize((TILE, TILE), Image.BOX))
    have[y:y + TILE, x:x + TILE] = 1
    for water in json.loads((folder / "tile.json").read_text())["waters"]:
        if water["kind"] == "area":
            mark(Polygon([(p[0], p[2]) for p in water["ring"]], [[(p[0], p[2]) for p in r] for r in water.get("holes", [])]))
for p in [*maps, *(shapely.Point(at).buffer(80) for at in UNMAPPED)]:
    mark(p)

have[rgb.sum(2) < 3] = 0       # some tiles reach beyond the image
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
gray = rgb.mean(2)
rough = np.sqrt(np.maximum(cv2.blur(gray * gray, (5, 5)) - cv2.blur(gray, (5, 5)) ** 2, 0))
# Deep lakes are nearly black, shallow ones green. Both lack red.
water = ((((r / (g + 1) < .58) & (r / (b + 1) < .7) & (rough < 3)) | ((gray < 42) & (rough < 1.2) & (r / (b + 1) < .72))) & (have > 0)).astype("u1")
disc = lambda d: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (d, d))
water = cv2.morphologyEx(cv2.morphologyEx(water, cv2.MORPH_OPEN, disc(9)), cv2.MORPH_CLOSE, disc(7))

inside = unary_union([box(t["ix"] * TILE, t["iz"] * TILE, (t["ix"] + 1) * TILE, (t["iz"] + 1) * TILE) for t in index])
count, label, stats, _ = cv2.connectedComponentsWithStats(water, connectivity=4)
found = []


def island(p):
    """Plants and gravel are rough, clouds of silt in the water are not."""
    m = np.zeros((h, w), "u1")
    cv2.fillPoly(m, [np.round(np.array(p.exterior.coords) - (x0, z0)).astype("i4")], 1)
    return np.median(rough[m > 0]) > 3


for i in range(1, count):
    x, y, bw, bh, size = stats[i]
    cut = np.s_[y:y + bh, x:x + bw]
    here = label[cut] == i
    if size < MIN_AREA or rough[cut][here].mean() > SMOOTH or known[cut][here].mean() < KNOWN:
        continue
    contours, tree = cv2.findContours(cv2.resize(np.pad(here, 2).astype("u1"), None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    # Two pixels per metre; the outline runs through pixel centres. Opening by 9 m took 2 to 3 m of roughness off the shore.
    shapes = [Polygon(c[:, 0] / 2 + (x + x0 - 1.75, y + z0 - 1.75)).buffer(0) if len(c) > 3 else None for c in contours]
    lake = unary_union([s for s, t in zip(shapes, tree[0]) if s and t[3] < 0]).buffer(.25)
    lake = lake.difference(unary_union([s for s, t in zip(shapes, tree[0]) if s and t[3] >= 0 and s.area > 60 and island(s)]))
    lake = lake.buffer(5).buffer(-2.4).simplify(.5)
    # Beyond the aerial images only the map knows the shore.
    outside = unary_union([p for p in maps if p.intersection(lake).area > .3 * lake.area]).difference(inside.buffer(-2)).buffer(-3).buffer(3.5)
    whole = unary_union([lake, outside]).buffer(1).buffer(-1).simplify(.4)
    for p in getattr(whole, "geoms", [whole]):
        if p.area >= MIN_AREA:
            found.append({"color": [int(v) for v in np.median(rgb[cut][here], 0)],
                          "rings": [[round(float(v), 2) for q in ring[:-1] for v in q[:2]] for ring in rings(p)]})
found.sort(key=lambda f: f["rings"][0][:2])
(ROOT / "data/shores.json").write_text("[\n" + ",\n".join(json.dumps(f, separators=(",", ":")) for f in found) + "\n]\n")
print(len(found), "lakes,", round(sum(Polygon(np.array(f["rings"][0]).reshape(-1, 2)).area for f in found) / 1e4, 1), "ha")
