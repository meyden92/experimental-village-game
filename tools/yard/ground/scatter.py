"""Streut Steinchen, Moos, Blätter und Unkraut über den Hof der 19a.

Die Pflanzen sind 3D-Scans von Poly Haven (CC0), in Blender vereinfacht. Steine und Laub sind hier
modelliert. Schreibt nach public/yard/: scatter.glb (Modelle), scatter.bin (Lage aller Stücke),
scatter.json (Verzeichnis) und scatter/<Pflanze>_c.webp, _a.webp.

Aufruf nach build.py: python tools/yard/ground/scatter.py [--nur-lage]
"""
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise as bnoise
from PIL import Image

import garden
from layout import *

sys.path.append(str(ROOT / "tools/plants"))
from polyhaven import fetch, files, texture_map  # noqa: E402

# Ebene der Textur: Poly-Haven-Name, Farbbild
SHEETS = {"bermuda": ("grass_bermuda_01", None), "tuft": ("grass_medium_01", None), "dry": ("grass_medium_01", "dry_diff"), "moss": ("moss_01", None),
          "dandelion": ("dandelion_01", None), "dock": ("weed_plant_02", None), "nettle": ("nettle_plant", None),
          "celandine": ("celandine_01", None), "periwinkle": ("periwinkle_plant", None)}
# Modell: Textur, Objekt im Scan, höchstens so viele Dreiecke
SCANS = {
    "bermuda-flat": ("bermuda", "flattened_a", 60), "bermuda-a": ("bermuda", "medium_c", 60), "bermuda-b": ("bermuda", "medium_e", 60), "bermuda-c": ("bermuda", "medium_f", 60),
    "bermuda-dead": ("bermuda", "dead_a", 60), "seedling": ("bermuda", "seedling_c", 160),
    "tuft-tiny": ("tuft", "tiny_a", 90), "tuft-small": ("tuft", "small_b", 420), "tuft-mid": ("tuft", "small_a", 520), "tuft-tall": ("tuft", "tall_c", 420),
    "dry-small": ("dry", "small_b", 380), "dry-tall": ("dry", "tall_a", 380),
    "dandelion-a": ("dandelion", "_c", 900), "dandelion-b": ("dandelion", "_e", 700), "dandelion-c": ("dandelion", "_d", 700),
    "dock-a": ("dock", "_d", 600), "dock-b": ("dock", "_c", 600), "nettle-a": ("nettle", "small_a", 700), "nettle-b": ("nettle", "medium_a", 1200),
    "celandine-a": ("celandine", "_a", 640), "celandine-b": ("celandine", "_b", 640), "periwinkle-a": ("periwinkle", "_06", 460), "periwinkle-b": ("periwinkle", "_05", 540),
}
STONES, LEAVES, TWIGS = 8, 5, 3
ORIGIN = (-592.0, -510.0)
rng = np.random.default_rng(19)


# ---------------------------------------------------------------- Modelle

def add(name, bm, smooth_faces=False):
    mesh = bpy.data.meshes.new(name)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = smooth_faces
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def paint(obj, colors):
    """Farbe je Ecke, linear"""
    layer = obj.data.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", np.asarray(colors, np.float32).ravel())


def stone(i):
    """Gebrochener Kalkstein: konvexe Hülle weniger Punkte, etwas abgestoßen"""
    r = np.random.default_rng(100 + i)
    points = r.normal(size=(13, 3))
    points /= np.linalg.norm(points, axis=1)[:, None]
    points *= r.uniform(0.75, 1.0, (13, 1)) * [1, r.uniform(0.6, 0.9), r.uniform(0.42, 0.7)]
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p / 2)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    obj = add(f"stone-{i}", bm)
    paint(obj, [(1, 1, 1, 1)] * len(obj.data.vertices))
    return obj


def leaf(i):
    """Trockenes Blatt, gewölbt und an den Rändern eingerollt, 1 lang"""
    r = np.random.default_rng(200 + i)
    rows, cols = 6, 5
    width = [0.5, 0.36, 0.62, 0.44, 0.3][i]
    curl, bend, twist = r.uniform(0.25, 0.8), r.uniform(-0.5, 0.7), r.uniform(-0.5, 0.5)
    bm = bmesh.new()
    grid_, colors = [], []
    for a in range(rows + 1):
        t = a / rows
        w = width * math.sin(math.pi * min(t * 0.93 + 0.05, 1)) ** 0.75 * (1.15 - 0.45 * t)
        line = []
        for b in range(cols):
            s = b / (cols - 1) * 2 - 1
            ragged = 1 + r.uniform(-0.13, 0.1) if abs(s) == 1 else 1
            x, y = s * w * 0.5 * ragged, t - 0.5
            z = curl * (x * x) * 2.4 / max(width, 0.3) + bend * (t - 0.5) ** 2 * 0.9 + twist * x * (t - 0.5) + 0.02
            line.append(bm.verts.new((x, y, z)))
            vein = 0.72 if b == cols // 2 else 1
            colors.append((vein * r.uniform(0.85, 1.1), vein * r.uniform(0.85, 1.05), vein * 0.95, 1))
        grid_.append(line)
    for a in range(rows):
        for b in range(cols - 1):
            bm.faces.new((grid_[a][b], grid_[a][b + 1], grid_[a + 1][b + 1], grid_[a + 1][b]))
    # Stiel
    base = grid_[0][cols // 2].co.copy()
    side = [bm.verts.new(base + Vector(o)) for o in ((-0.012, 0, 0), (0.012, 0, 0), (0.02, -0.22, 0.03))]
    colors += [(0.6, 0.5, 0.4, 1)] * 3
    bm.faces.new(side)
    low = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z -= low
    obj = add(f"leaf-{i}", bm, True)
    paint(obj, colors)
    return obj


def twig(i):
    r = np.random.default_rng(300 + i)
    bm = bmesh.new()
    def tube(points, radius):
        rings = []
        for k, p in enumerate(points):
            q = radius * (1 - 0.6 * k / (len(points) - 1))
            rings.append([bm.verts.new((p[0], p[1] + q * math.cos(a), p[2] + q * math.sin(a))) for a in (0.5, 2.6, 4.7)])
        for a, b in zip(rings, rings[1:]):
            for j in range(3):
                bm.faces.new((a[j], b[j], b[(j + 1) % 3], a[(j + 1) % 3]))
    main = [(t - 0.5, 0.09 * math.sin(t * 5 + i) + r.uniform(-0.02, 0.02), 0.012 + r.uniform(0, 0.015)) for t in np.linspace(0, 1, 6)]
    tube(main, 0.013)
    s = main[2 + i % 2]
    tube([s, (s[0] + 0.13, s[1] + 0.1, 0.03), (s[0] + 0.25, s[1] + 0.14, 0.015)], 0.008)
    obj = add(f"twig-{i}", bm, True)
    paint(obj, [(1, 1, 1, 1)] * len(obj.data.vertices))
    return obj


def load_scan(asset):
    entry = files(asset)["gltf"]["1k"]["gltf"]
    path = fetch(entry["url"], f"{asset}/gltf/{asset}.gltf")
    for name, part in entry["include"].items():
        fetch(part["url"], f"{asset}/gltf/{name}")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [o for o in set(bpy.data.objects) - before if o.type == "MESH"]


def scans():
    result = []
    loaded = {asset: load_scan(asset) for asset in {SHEETS[sheet][0] for sheet, _, _ in SCANS.values()} | {"moss_01"}}
    def copy(source, name):
        mesh = source.data.copy()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.transform(Matrix.LocRotScale(None, source.matrix_world.to_quaternion(), source.matrix_world.to_scale()))
        return obj
    for name, (sheet, part, limit) in SCANS.items():
        found = [o for o in loaded[SHEETS[sheet][0]] if o.name.split(".")[0].replace("_LOD0", "").endswith(part)]
        obj = copy(sorted(found, key=lambda o: len(o.name))[0], name)
        bpy.context.view_layer.objects.active = obj
        count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        if count > limit:
            mod = obj.modifiers.new("d", "DECIMATE")
            mod.ratio = limit / count
            bpy.ops.object.modifier_apply(modifier="d")
        result.append(obj)
    # Moospolster: flacher Buckel mit Sprossen aus dem Scan
    sprigs = [o for o in loaded["moss_01"] if any(o.name.split(".")[0].replace("_LOD0", "").endswith(e) for e in ("_h", "_i", "_j", "_b", "_e"))]
    for i in range(3):
        r = np.random.default_rng(400 + i)
        parts = []
        for k in range(11):
            s = copy(sprigs[k % len(sprigs)], "sprig")
            a, d = r.uniform(0, 2 * math.pi), math.sqrt(r.random()) * 0.017
            lean = Matrix.Rotation(r.uniform(-0.5, 0.5), 4, "X") @ Matrix.Rotation(r.uniform(-0.5, 0.5), 4, "Y")
            size = r.uniform(0.55, 0.95)
            s.data.transform(Matrix.Translation((math.cos(a) * d, math.sin(a) * d, -0.003)) @ Matrix.Rotation(r.uniform(0, 6.3), 4, "Z") @ lean @ Matrix.Scale(size, 4))
            parts.append(s)
        bpy.ops.object.select_all(action="DESELECT")
        for p in parts:
            p.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        parts[0].name = f"moss-{i}"
        result.append(parts[0])
    for objects in loaded.values():
        for o in objects:
            bpy.data.objects.remove(o)
    return result


def perennials():
    """Gartenstauden aus garden.py"""
    result = []
    for name, _, points, triangles, uvs in garden.grow():
        mesh = bpy.data.meshes.new(name)
        # Blender rechnet mit z nach oben, der Export dreht zurück
        mesh.from_pydata([(x, -z, y) for x, y, z in points], [], triangles.tolist())
        mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", uvs[triangles.ravel()].astype(np.float32).ravel())
        for p in mesh.polygons:
            p.use_smooth = True
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        result.append(obj)
    return result


def write_models():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    plants = scans() + perennials()
    models = plants + [stone(i) for i in range(STONES)] + [leaf(i) for i in range(LEAVES)] + [twig(i) for i in range(TWIGS)]
    plain = bpy.data.materials.new("plain")
    for obj in models:
        obj.data.materials.clear()
        obj.data.materials.append(plain)
        print(f"  {obj.name}: {sum(len(p.vertices) - 2 for p in obj.data.polygons)}", end="")
    print()
    raw = Path(tempfile.gettempdir()) / "yard-scatter.glb"
    bpy.ops.export_scene.gltf(filepath=str(raw), export_format="GLB", export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True)
    subprocess.run(["npx", "--yes", "@gltf-transform/cli", "meshopt", str(raw), str(OUT / "scatter.glb"), "--level", "high", "--quantize-texcoord", "14"], check=True, stdout=subprocess.DEVNULL)


def evergreen(color, alpha):
    """Der Scan ist das rosa Tropenimmergrün mit gelben Blättern. In bayerischen Gärten wächst das kleine: dunkelgrün, wenige blauviolette Blüten"""
    rgb = np.asarray(color).astype(float)
    red, green, blue = np.moveaxis(rgb, -1, 0)
    petal = (blue > green * 1.25)[..., None]
    light = green[..., None]
    leafy = np.where((red > green * 0.8)[..., None], light * [0.5, 0.66, 0.26], rgb * [0.72, 0.8, 0.8])
    rgb = np.where(petal, light * [1.15, 1.05, 1.9], leafy)
    alpha = np.array(alpha.convert("L"))
    h, w = alpha.shape
    # Die große Blüte fällt weg, die kleine bleibt
    alpha[int(h * 0.24):int(h * 0.495), int(w * 0.282):int(w * 0.53)] = 0
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)), Image.fromarray(alpha)


def write_sheets():
    folder = OUT / "scatter"
    folder.mkdir(exist_ok=True)
    for name, (asset, special) in SHEETS.items():
        include = files(asset)["blend"]["1k"]["blend"]["include"]

        def pick(part):
            name_ = next((n for n in include if part in n), None) or next(n for n in include if "diff" in n)
            return Image.open(fetch(include[name_]["url"], f"{asset}/1k/{name_.rsplit('/', 1)[-1]}"))

        color = pick(special or f"{asset}_diff").convert("RGB")
        alpha = pick("alpha") if any("alpha" in n for n in include) else Image.new("L", color.size, 255)
        if alpha.mode.startswith("I"):
            alpha = Image.fromarray((np.asarray(alpha) / 257).astype(np.uint8))
        if name == "periwinkle":
            color, alpha = evergreen(color, alpha)
        color.save(folder / f"{name}_c.webp", quality=86, method=6)
        alpha.convert("L").save(folder / f"{name}_a.webp", quality=80, method=6)
    write_garden_sheets(folder)


def write_garden_sheets(folder):
    for page, sheet in garden.pack()[0].items():
        Image.fromarray(sheet[..., :3]).save(folder / f"{page}_c.webp", quality=88, method=6)
        Image.fromarray(sheet[..., 3]).save(folder / f"{page}_a.webp", quality=85, method=6)


# ---------------------------------------------------------------- Lage

class Places:
    def __init__(self):
        self.rows = {}

    def put(self, model, x, z, scale, lift=0.0, tilt=0.0):
        """Lage, Drehung um die Hochachse, Größe und Neigung"""
        x, z = np.atleast_1d(x), np.atleast_1d(z)
        n = len(x)
        if n == 0:
            return
        full = lambda v: np.broadcast_to(np.asarray(v, float), n)
        y = sample(self.top, x, z) + full(lift)
        self.rows.setdefault(model, []).append(np.stack([x, y, z, rng.uniform(0, 2 * np.pi, n), full(scale), rng.normal(0, 1, n) * full(tilt), rng.normal(0, 1, n) * full(tilt)], -1))

    def among(self, models, x, z, scale, **more):
        which = rng.integers(len(models), size=len(x))
        for i, model in enumerate(models):
            own = which == i
            cut = lambda v: v[own] if np.ndim(v) else v
            self.put(model, x[own], z[own], cut(scale), **{k: cut(v) for k, v in more.items()})


def place():
    data = np.load(Path(tempfile.gettempdir()) / "yard-ground.npz")
    mask = data["mask"].astype(np.float32) / 255
    moss, soil, _, gravel = (mask[..., i] for i in range(4))
    packed = data["packed"].astype(np.float32) / 255
    out = Places()
    out.top = data["top"]
    n = 1024
    walls, paving, drive, bed = (distance(r, n) for r in (buildings(), [YARD, NEIGHBOR, PATIO], [DRIVE, COURT], [BED, GRAVEL_BED, STRIP]))
    clump, clump2, wide = noise(n, 0.7, 51), noise(n, 0.35, 52), noise(n, 4, 53, 3)
    # Unter den Sträuchern des Streifens wächst etwas Unkraut, dazwischen liegt Splitt.
    shrubs = lambda x, z: np.max([smooth(0.95, 0.35, np.hypot(x - a, z - b)) for a, b in SHRUBS], axis=0)
    # Vor und unter den Hecken: Abstand zur Mittellinie in halben Breiten
    hedge = hedge_ratio
    outdoors = lambda x, z: sample(walls, x, z) > 0.015

    def spread(count, keep):
        x, z = X0 + 0.2 + rng.random(count) * (SIZE - 0.4), Z0 + 0.2 + rng.random(count) * (SIZE - 0.4)
        ok = rng.random(count) < keep(x, z)
        ok &= outdoors(x, z)
        return x[ok], z[ok]

    # Fugen: Punkte auf den Kanten aller Platten
    P, W = [], []
    for number, iu, iv in data["places"]:
        plan = PLANS[number]
        # In den engen Fugen des Pflasters hält sich kaum etwas
        if number == PAVERS and rng.random() > 0.8:
            continue
        m = 1 if number == PAVERS else 22
        s = rng.random(m) - 0.5
        flip = rng.random(m) < 0.5
        u, v = np.where(flip, s, -0.5), np.where(flip, -0.5, s)
        jitter = rng.normal(0, 0.004, m)
        p = plan.at(iu, iv, u, v) + (jitter * ~flip)[:, None] * plan.along + (jitter * flip)[:, None] * plan.across
        P.append(p)
    P = np.vstack(P)
    P = P[outdoors(*P.T)]
    jx, jz = P.T
    green, near_wall = sample(moss, jx, jz), sample(walls, jx, jz)
    dense, dense2 = sample(clump, jx, jz), sample(clump2, jx, jz)
    car = line_distance(GARAGE_LINE, jx, jz)[0]
    rolled = 1 - 0.85 * np.exp(-(((np.abs(car) - 0.76) / 0.2) ** 2))
    roll = lambda: rng.random(len(jx))
    # Im Pflaster steht Kraut in Gruppen am Rand, an Mauern und in wenigen Nestern, nicht gleichmäßig verstreut
    inside = sample(distance([YARD], n), jx, jz)
    nests = np.where(inside < 0, np.minimum(np.maximum(smooth(-0.9, -0.1, inside), smooth(0.7, 0.2, near_wall)) * smooth(0.35, 0.6, dense2) + smooth(0.68, 0.8, dense) * 0.8, 1), 1)
    ok = roll() < smooth(0.3, 0.8, green) * smooth(0.3, 0.6, dense2) * rolled * 0.85
    out.among(["moss-0", "moss-1", "moss-2"], jx[ok], jz[ok], rng.uniform(0.6, 1.35, ok.sum()), lift=-0.009, tilt=0.12)
    ok = roll() < smooth(0.22, 0.62, dense) * rolled * 0.85 * nests
    out.among(["bermuda-a", "bermuda-b", "bermuda-c", "tuft-tiny", "bermuda-flat"], jx[ok], jz[ok], rng.uniform(0.5, 1.15, ok.sum()), lift=-0.012, tilt=0.15)
    ok = roll() < smooth(0.6, 0.9, dense) * rolled * 0.22 * nests
    out.among(["tuft-small", "tuft-mid", "dry-small"], jx[ok], jz[ok], rng.uniform(0.45, 0.85, ok.sum()), lift=-0.012, tilt=0.1)
    ok = roll() < smooth(0.5, 0.85, dense2) * rolled * 0.024 + smooth(0.8, 0.1, near_wall) * 0.03
    # Breitblättriges nur an den Platten, im Pflaster stünde es wie ein Fremdkörper
    ok &= sample(distance([YARD], n), jx, jz) > 0
    out.among(["dandelion-a", "dandelion-b", "dandelion-c", "dock-a", "dock-b"], jx[ok], jz[ok], rng.uniform(0.5, 0.95, ok.sum()), lift=-0.01, tilt=0.06)

    at = lambda f: lambda x, z: sample(f, x, z)
    A, G, K = at(gravel), at(soil), at(packed)
    edge = lambda x, z: 4 * A(x, z) * (1 - A(x, z))
    off_slabs = lambda x, z: sample(paving, x, z) > 0.03
    on_slabs = lambda x, z: sample(paving, x, z) < -0.02

    # Pflaster: niedriges Gras in lockeren Flecken, wo keine Reifen rollen
    small = np.array([sample(distance([YARD], n), jx, jz) < -0.05][0])
    ok = small & (roll() < smooth(0.55, 0.8, sample(wide, jx, jz) * 0.5 + dense * 0.5) * rolled * 0.4 * nests)
    out.among(["bermuda-a", "bermuda-b", "bermuda-c", "bermuda-flat", "tuft-tiny", "bermuda-dead"], jx[ok], jz[ok], rng.uniform(0.35, 0.8, ok.sum()), lift=-0.012, tilt=0.15)
    # Zwischen den Spuren wächst das Gras des Spiels (lawn.png), hier nur einzelne höhere Büschel und Kräuter darin
    strip = lambda x, z: smooth(0.3, 0.8, sample(data["strip"], x, z)) * off_slabs(x, z)
    # Kurzer dichter Unterwuchs, der über den Rand des Streifens hinaus in den Kies ausläuft
    fringe = lambda x, z: smooth(0.1, 0.36, sample(data["strip"], x, z)) * off_slabs(x, z)
    x, z = spread(900000, lambda x, z: fringe(x, z) * (0.5 + 0.5 * smooth(0.3, 0.6, sample(clump2, x, z))))
    out.among(["bermuda-flat", "bermuda-flat", "bermuda-flat", "bermuda-flat", "bermuda-dead", "bermuda-dead", "bermuda-a", "bermuda-b", "tuft-tiny", "moss-0"], x, z, rng.uniform(0.6, 1.25, len(x)), lift=-0.004, tilt=0.15)
    # Am Fuß der Büschel liegen alte Halme und Streu, nach außen wird es weniger
    from scipy.ndimage import gaussian_filter
    around = gaussian_filter(data["strip"], 9)
    litter = lambda x, z: smooth(0.03, 0.3, sample(around, x, z)) * off_slabs(x, z)
    x, z = spread(420000, lambda x, z: litter(x, z) * (0.25 + 0.75 * smooth(0.3, 0.7, sample(clump2, x, z))))
    out.among(["bermuda-dead", "bermuda-dead", "dry-small", "bermuda-flat", "seedling"], x, z, rng.uniform(0.35, 0.85, len(x)), lift=0.001, tilt=0.75)
    x, z = spread(160000, lambda x, z: litter(x, z) * 0.6)
    out.among([f"leaf-{i}" for i in range(LEAVES)], x, z, rng.uniform(0.008, 0.026, len(x)), lift=0.001, tilt=0.25)
    x, z = spread(30000, lambda x, z: strip(x, z) * smooth(0.45, 0.8, sample(clump2, x, z)))
    out.among(["tuft-small", "dry-small", "tuft-tiny", "dandelion-c", "dandelion-b"], x, z, rng.uniform(0.35, 0.75, len(x)), lift=-0.004, tilt=0.1)

    # Kies: am Rand und in der Mitte zwischen den Spuren wächst es zu
    x, z = spread(150000, lambda x, z: off_slabs(x, z) * (edge(x, z) * 0.6 * smooth(0.4, 0.75, sample(clump, x, z)) + smooth(0.75, 0.95, sample(clump, x, z)) * smooth(0.5, 0.1, K(x, z)) * A(x, z) * 0.06))
    out.among(["bermuda-flat", "bermuda-a", "bermuda-b", "bermuda-c", "bermuda-dead", "tuft-tiny", "seedling"], x, z, rng.uniform(0.5, 1.1, len(x)), lift=-0.004, tilt=0.12)
    x, z = spread(80000, lambda x, z: off_slabs(x, z) * np.maximum(edge(x, z) * smooth(0.5, 0.78, sample(clump, x, z)), smooth(0.35, 0.8, G(x, z)) * (sample(bed, x, z) > 0)) * smooth(0.4, 0.8, sample(clump2, x, z)) * 0.42)
    out.among(["tuft-small", "tuft-mid", "tuft-tall", "dry-small", "dry-tall"], x, z, rng.uniform(0.5, 0.95, len(x)), lift=-0.004, tilt=0.08)
    # Grasflecken im Kies und der Saum zum Rasen
    green = lambda x, z: (1 - A(x, z)) * (1 - 0.75 * G(x, z)) * off_slabs(x, z) * smooth(1.1, 0.2, np.minimum(sample(drive, x, z), sample(paving, x, z) + 0.2))
    x, z = spread(150000, lambda x, z: green(x, z) * (0.35 + 0.65 * smooth(0.3, 0.7, sample(clump2, x, z))))
    out.among(["bermuda-a", "bermuda-b", "bermuda-c", "bermuda-flat", "tuft-tiny", "seedling"], x, z, rng.uniform(0.7, 1.4, len(x)), lift=-0.004, tilt=0.14)
    x, z = spread(26000, lambda x, z: green(x, z) * smooth(0.35, 0.8, sample(clump2, x, z)))
    out.among(["tuft-small", "tuft-mid", "tuft-tall", "tuft-small", "dry-small"], x, z, rng.uniform(0.6, 1.15, len(x)), lift=-0.004, tilt=0.1)
    x, z = spread(20000, lambda x, z: off_slabs(x, z) * smooth(-0.5, -0.2, sample(drive, x, z)) * np.maximum(edge(x, z) * 0.35, G(x, z) * 0.12) * smooth(0.45, 0.8, sample(clump, x, z)))
    out.among(["dandelion-a", "dandelion-b", "dandelion-c", "dock-a", "dock-b"], x, z, rng.uniform(0.7, 1.15, len(x)), lift=-0.003, tilt=0.05)
    # Sockel und Beet
    x, z = spread(40000, lambda x, z: (smooth(0.5, 0.12, sample(walls, x, z)) * off_slabs(x, z) + (sample(bed, x, z) < -0.05) * 0.35) * smooth(0.45, 0.8, sample(clump, x, z)) * 0.5)
    out.among(["tuft-mid", "tuft-tall", "dry-small", "nettle-a", "nettle-b", "dock-b", "dandelion-a", "seedling"], x, z, rng.uniform(0.7, 1.35, len(x)), lift=-0.003, tilt=0.06)

    x, z = spread(60000, lambda x, z: (sample(bed, x, z) < -0.06) * np.minimum(shrubs(x, z) * 0.6 + 0.12 * smooth(0.5, 0.8, sample(clump, x, z)), 1))
    out.among(["celandine-a", "celandine-b", "tuft-mid", "dock-a", "tuft-tiny", "bermuda-b"], x, z, rng.uniform(0.7, 1.3, len(x)), lift=-0.004, tilt=0.07)
    # Hecken: am Fuß steht ungemähtes Gras, auf der Kiesseite in Büscheln
    x, z = spread(260000, lambda x, z: smooth(1.75, 1.15, hedge(x, z)) * smooth(0.45, 0.8, hedge(x, z)) * (0.25 + 0.75 * smooth(0.35, 0.7, sample(clump, x, z))) * 0.9)
    out.among(["bermuda-a", "bermuda-b", "bermuda-flat", "tuft-tiny", "tuft-tiny", "seedling", "tuft-small", "dry-small"], x, z, rng.uniform(0.7, 1.35, len(x)), lift=-0.004, tilt=0.14)
    x, z = spread(60000, lambda x, z: smooth(1.6, 1.1, hedge(x, z)) * smooth(0.6, 0.9, hedge(x, z)) * smooth(0.42, 0.75, sample(clump2, x, z)) * 0.8)
    out.among(["tuft-mid", "tuft-small", "tuft-tall", "dandelion-b", "nettle-a", "celandine-a"], x, z, rng.uniform(0.55, 1.05, len(x)), lift=-0.004, tilt=0.12)
    # Beet vor dem Zaun der 19: Immergrün als Teppich unter und zwischen den Sträuchern, dazwischen Scharbockskraut
    inbed = lambda x, z: smooth(-0.05, -0.2, sample(distance([BED], n), x, z))
    carpet = lambda x, z: inbed(x, z) * smooth(0.42, 0.6, sample(wide, x, z) * 0.35 + sample(clump, x, z) * 0.35 + shrubs(x, z) * 0.35 + 0.08)
    x, z = spread(300000, lambda x, z: carpet(x, z) * 0.5)
    out.among(["periwinkle-a", "periwinkle-b"], x, z, rng.uniform(0.75, 1.3, len(x)), lift=-0.012, tilt=0.16)
    x, z = spread(120000, lambda x, z: inbed(x, z) * smooth(0.5, 0.75, sample(clump2, x, z)) * (1 - carpet(x, z)) * 0.35)
    out.among(["celandine-a", "celandine-b", "moss-0", "moss-1", "tuft-mid", "tuft-tiny", "bermuda-b"], x, z, rng.uniform(0.7, 1.25, len(x)), lift=-0.004, tilt=0.1)
    # Stauden: hinten am Zaun hohe, vorn niedrige. Jede Reihe besteht aus Gruppen einer Art, die ineinander übergehen,
    # sonst sieht das Beet aus der Ferne überall gleich gesprenkelt aus
    rows = [["delphinium", "daisy", "rose", "foxglove", "yarrow", "peony", "delphinium", "daylily"], ["peony", "salvia", "daylily", "daisy", "iris", "rose", "yarrow"], ["lavender", "cranesbill", "hosta", "catmint", "mantle", "lavender", "cranesbill"]]
    gaps = {"hosta": 0.5, "peony": 0.55, "rose": 0.52, "daylily": 0.48, "delphinium": 0.42, "foxglove": 0.34, "lavender": 0.34, "salvia": 0.34, "iris": 0.34}
    planted = []
    groups = []
    for models in rows:
        ends, at = [], rng.uniform(-0.6, 0)
        while at < 26:
            at += rng.uniform(0.9, 2.1)
            ends.append(at)
        groups.append((np.array(ends), [models[i % len(models)] for i in range(len(ends) + 1)], rng.uniform(0, 6)))
    def plant(area, back, low=0):
        """`back`: 0 an der Vorderkante, 1 hinten"""
        x, z = X0 + rng.random(60000) * SIZE, Z0 + rng.random(60000) * SIZE
        ok = area(x, z)
        for a, b in zip(x[ok], z[ok]):
            # Die Reihen verlaufen in Wellen, damit keine gerade Kante zwischen hoch und niedrig entsteht
            along = (a + 592.2) * 0.71 + (b + 516.6) * 0.7
            depth = float(back(a, b)) + 0.1 * math.sin(along * 1.9) + 0.05 * math.sin(along * 4.3 + 1)
            row = max(0 if depth > 0.66 else 1 if depth > 0.36 else 2, low)
            ends, models, phase = groups[row]
            place = along + 0.22 * math.sin(depth * 9 + phase)
            group = int(np.searchsorted(ends, place))
            # Zwischen zwei Gruppen bleibt eine Lücke mit niedrigem Laub
            if np.abs(ends - place).min() < 0.09:
                continue
            model = models[group]
            gap = gaps.get(model, 0.42)
            if any(math.hypot(a - c, b - d) < max(gap, gaps.get(m, 0.42) if m != model else 0) for c, d, m in planted) or any(math.hypot(a - c, b - d) < 0.42 for c, d in SHRUBS):
                continue
            # Zur Mitte der Gruppe hin wachsen die Pflanzen höher
            left = ends[group - 1] if group else place - 0.5
            middle = min(place - left, (ends[group] if group < len(ends) else place + 0.5) - place)
            planted.append((a, b, model))
            # Rittersporn ohne Stütze steht verschieden hoch und lehnt sich an, sonst wird er zur Reihe gleicher Kerzen
            loose = model in ("delphinium", "foxglove")
            size = rng.uniform(0.68, 1.08) if loose else rng.uniform(0.74, 0.96)
            out.put(f"garden-{model}", a, b, size + (0.12 if loose else 0.24) * min(middle / 0.6, 1), lift=-0.012, tilt=0.06 if loose else 0.04)
    one = distance([BED], n)
    plant(lambda x, z: sample(one, x, z) < -0.2, lambda a, b: ((a + 592.2) * 0.7 - (b + 516.6) * 0.71) / 1.9)
    # Dazwischen niedriges Laub, damit zwischen den Blüten Grün steht und keine Erde
    low = []
    x, z = X0 + rng.random(90000) * SIZE, Z0 + rng.random(90000) * SIZE
    ok = sample(one, x, z) < -0.12
    for a, b in zip(x[ok], z[ok]):
        if any(math.hypot(a - c, b - d) < 0.2 for c, d, _ in planted) or any(math.hypot(a - c, b - d) < 0.24 for c, d in low):
            continue
        low.append((a, b))
        out.put(f"garden-{('mantle', 'hosta', 'cranesbill', 'mantle')[rng.integers(4)]}", a, b, rng.uniform(0.5, 0.72), lift=-0.012, tilt=0.08)
    # An der Vorderkante hängen Blätter und Blüten in Gruppen über den Bordstein, dazwischen bleibt er frei
    front = line_distance(KERBS[1][0], *grid(n))[0]
    over = []
    x, z = X0 + rng.random(400000) * SIZE, Z0 + rng.random(400000) * SIZE
    ok = (sample(front, x, z) < 0.13) & (sample(one, x, z) < 0.02) & (rng.random(len(x)) < smooth(0.4, 0.6, sample(clump, x, z)))
    for a, b in zip(x[ok], z[ok]):
        if any(math.hypot(a - c, b - d) < 0.2 for c, d in over):
            continue
        over.append((a, b))
        out.put(f"garden-{('mantle', 'cranesbill', 'catmint', 'cranesbill', 'mantle')[rng.integers(5)]}", a, b, rng.uniform(0.5, 0.85), lift=0.0, tilt=0.12)
    terrace = distance([GRAVEL_BED], n)
    plant(lambda x, z: (sample(terrace, x, z) < -0.25) & (sample(clump, x, z) > 0.5), lambda a, b: 0.5, low=1)
    # Steinchen: dicht im losen Kies, einzeln auf Platten und Erde
    names = [f"stone-{i}" for i in range(STONES)]
    size = lambda k, low, high: low * (high / low) ** (rng.random(k) ** 1.9)
    x, z = spread(900000, lambda x, z: off_slabs(x, z) * A(x, z) * (0.03 + 0.9 * smooth(0.6, 0.1, K(x, z))) * (0.25 + 0.95 * smooth(0.3, 0.75, sample(clump, x, z) * 0.6 + sample(wide, x, z) * 0.4)))
    # In den Fahrspuren ist der Kies zu feinem Korn zerfahren, daneben liegen auch grobe Brocken
    # Viele kleine, wenige große; sie stecken zur Hälfte im Boden
    s = 0.008 * (0.07 / 0.008) ** (rng.random(len(x)) ** 2.5) * (1.1 - 0.6 * smooth(0.15, 0.7, K(x, z)))
    out.among(names, x, z, s, lift=-s * rng.uniform(0.02, 0.26, len(x)), tilt=0.35)
    # Lose Steine, die auf dem Kies liegen: an den Rändern der Einfahrt, neben den Spuren und am Grasstreifen
    berm = lambda x, z: np.exp(-(((line_distance(DRIVE_LINE, x, z)[0] - 1.26) / 0.2) ** 2)) * A(x, z)
    rim = lambda x, z: np.maximum(np.maximum(edge(x, z), fringe(x, z) * 0.8), berm(x, z)) * smooth(0.8, 0.25, K(x, z)) + A(x, z) * smooth(0.75, 0.15, K(x, z)) * 0.4
    x, z = spread(330000, lambda x, z: off_slabs(x, z) * rim(x, z) * smooth(0.25, 0.7, sample(clump2, x, z)) * 0.6)
    s = 0.013 * (0.045 / 0.013) ** (rng.random(len(x)) ** 1.8)
    out.among(names, x, z, s, lift=s * rng.uniform(0.02, 0.16, len(x)), tilt=0.45)
    # Einzelne faustgroße Brocken, halb eingesunken
    x, z = spread(26000, lambda x, z: off_slabs(x, z) * A(x, z) * smooth(0.7, 0.2, K(x, z)) * smooth(0.45, 0.8, sample(clump, x, z)))
    s = rng.uniform(0.045, 0.1, len(x))
    out.among(names, x, z, s, lift=-s * rng.uniform(0.2, 0.42, len(x)), tilt=0.4)
    x, z = spread(320000, lambda x, z: on_slabs(x, z) * (smooth(1.6, 0.0, sample(drive, x, z)) * 0.2 + A(x, z) * 0.5 + 0.014) * (0.4 + sample(clump2, x, z)))
    s = size(len(x), 0.005, 0.024)
    out.among(names, x, z, s, lift=s * 0.2, tilt=0.4)
    x, z = spread(60000, lambda x, z: off_slabs(x, z) * smooth(0.4, 0.9, G(x, z)) * 0.32)
    s = size(len(x), 0.006, 0.035)
    out.among(names, x, z, s, lift=s * 0.08, tilt=0.4)

    # Laub sammelt sich an Mauern, Bordsteinen und unter den Sträuchern
    kerb = np.minimum.reduce([line_distance(points, *grid(n))[0] for points, _ in KERBS[:3]])
    lee = lambda x, z: np.maximum.reduce([smooth(0.7, 0.05, sample(walls, x, z)), smooth(0.35, 0.05, sample(kerb, x, z)) * 0.7, smooth(1.4, -0.2, sample(bed, x, z)) * 0.6, smooth(2.2, 0.9, hedge(x, z)) * 1.2])
    x, z = spread(420000, lambda x, z: (0.03 + lee(x, z) * 0.26) * smooth(0.3, 0.75, sample(wide, x, z)) * (0.35 + smooth(0.45, 0.8, sample(clump, x, z))) * (sample(paving, x, z) < 4))
    s = rng.uniform(0.024, 0.062, len(x))
    out.among([f"leaf-{i}" for i in range(LEAVES)], x, z, s, lift=0.001, tilt=0.16)
    # Unter den Hecken liegt mehr davon, dicht an dicht, dazwischen kleine Steine aus dem Kies
    under = lambda x, z: smooth(0.45, 0.8, hedge(x, z)) * smooth(1.55, 1.0, hedge(x, z)) * off_slabs(x, z)
    x, z = spread(500000, lambda x, z: under(x, z) * (0.35 + 0.65 * smooth(0.35, 0.7, sample(clump2, x, z))) * 0.75)
    out.among([f"leaf-{i}" for i in range(LEAVES)], x, z, rng.uniform(0.02, 0.05, len(x)), lift=0.001, tilt=0.2)
    x, z = spread(26000, lambda x, z: (0.012 + lee(x, z) * 0.06) * (sample(paving, x, z) < 3))
    out.among([f"twig-{i}" for i in range(TWIGS)], x, z, rng.uniform(0.05, 0.22, len(x)), lift=0.002, tilt=0.03)
    return out.rows


def write_places(rows):
    """Je Stück 7 Zahlen zu 16 Bit: x, y, z in Millimetern ab Hofmitte, Drehung, Größe, zwei Neigungen"""
    index, blocks, start = [], [], 0
    for model, parts in sorted(rows.items()):
        a = np.vstack(parts)
        inside = (np.abs(a[:, 0] - X0 - SIZE / 2) < SIZE / 2 - 0.05) & (np.abs(a[:, 2] - Z0 - SIZE / 2) < SIZE / 2 - 0.05)
        a = a[inside]
        packed = np.stack([(a[:, 0] - X0 - SIZE / 2) * 1000, a[:, 1] * 1000, (a[:, 2] - Z0 - SIZE / 2) * 1000, a[:, 3] * 5000, a[:, 4] * 10000, a[:, 5] * 10000, a[:, 6] * 10000], -1)
        blocks.append(np.clip(np.round(packed), -32767, 32767).astype("<i2"))
        index.append({"model": model, "start": start, "count": len(a)})
        start += len(a)
    np.vstack(blocks).tofile(OUT / "scatter.bin")
    # Auch Stauden, die im Hof nicht vorkommen: sie stehen in den Beeten des Orts
    index += [{"model": m, "start": start, "count": 0} for m in garden.MODELS if m not in rows]
    names = [*SHEETS, *garden.PAGES]
    sheet = {name: names.index(s) for name, (s, _, _) in SCANS.items()} | {f"moss-{i}": names.index("moss") for i in range(3)} | {m: names.index(page) for m, page in garden.MODELS.items()}
    for item in index:
        if item["model"] in sheet:
            item["sheet"] = sheet[item["model"]]
    (OUT / "scatter.json").write_text(json.dumps({"sheets": names, "models": index}, indent=1) + "\n")
    print(", ".join(f"{i['model']} {i['count']}" for i in index), "zusammen", start)


if __name__ == "__main__":
    if "--nur-lage" not in sys.argv:
        write_models()
        write_sheets()
    write_places(place())
