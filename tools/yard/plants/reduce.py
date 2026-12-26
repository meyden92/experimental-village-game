"""Macht aus gescannten Bäumen und Sträuchern Netze fürs Spiel (Blender als Python-Paket).

python reduce.py <art aus species.json> …

Laub: Jedes Blatt oder jeder Zweig des Scans ist eine lose Insel aus vielen Dreiecken.
Sie wird durch eine leicht gewölbte Karte aus 4 Dreiecken ersetzt, die über die
Texturkoordinaten genau auf der Insel liegt. So bleibt die Krone so dicht wie im Scan.
Die Deckung in der Textur wird auf die Fläche beschränkt, die der Scan benutzt.
Holz: Stamm und Äste vereinfacht Blender, kleinste Zweige entfallen.

Farbe je Ecke: R Umgebungslicht in der Krone, G Zufallswert je Blatt,
B Beweglichkeit im Wind, A 1.
"""
import json
import os
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import map_coordinates, uniform_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = Path(__file__).parent
CACHE = Path(os.environ.get("YARD_CACHE", "/tmp/karlshuld-yard"))
OUT = HERE.parents[2] / "public" / "yard" / "plants"
SPECIES = json.loads((HERE / "species.json").read_text())


def mesh_arrays(obj):
    me = obj.data
    me.calc_loop_triangles()
    count = len(me.loop_triangles)
    loops = np.empty(count * 3, np.int64)
    me.loop_triangles.foreach_get("loops", loops)
    mats = np.empty(count, np.int32)
    me.loop_triangles.foreach_get("material_index", mats)
    of_loop = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", of_loop)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uv)
    normal = np.empty(len(me.loops) * 3, np.float32)
    me.corner_normals.foreach_get("vector", normal)
    pos = co.reshape(-1, 3)[of_loop[loops]].reshape(-1, 3, 3)
    return pos, uv.reshape(-1, 2)[loops].reshape(-1, 3, 2), normal.reshape(-1, 3)[loops].reshape(-1, 3, 3), mats


def islands(pos):
    """Nummer der losen Insel je Dreieck."""
    _, ids = np.unique(np.round(pos.reshape(-1, 3), 5), axis=0, return_inverse=True)
    tri = ids.reshape(-1, 3)
    n = tri.max() + 1
    graph = coo_matrix((np.ones(len(tri) * 2), (np.r_[tri[:, 0], tri[:, 1]], np.r_[tri[:, 1], tri[:, 2]])), shape=(n, n))
    _, label = connected_components(graph, False)
    _, island = np.unique(label[tri[:, 0]], return_inverse=True)
    return island


def cards(pos, uv, keep, rng, grow_limit=3.4):
    """Je Insel eine Karte: 6 Ecken, 4 Dreiecke, in Blattrichtung geknickt."""
    island = islands(pos)
    n = island.max() + 1
    who = np.repeat(island, 3)
    p, t = pos.reshape(-1, 3).astype(np.float64), uv.reshape(-1, 2).astype(np.float64)
    lo = np.full((n, 2), np.inf)
    hi = np.full((n, 2), -np.inf)
    np.minimum.at(lo, who, t)
    np.maximum.at(hi, who, t)
    span = np.maximum(hi - lo, 1e-6)
    s = (t - lo[who]) / span[who]
    long_u = span[:, 0] > span[:, 1]
    along = np.where(long_u[who], s[:, 0], s[:, 1])
    basis = np.stack([np.ones(len(s)), s[:, 0], s[:, 1], (along - 0.5) ** 2], 1)
    ata = np.zeros((n, 4, 4))
    atb = np.zeros((n, 4, 3))
    np.add.at(ata, who, basis[:, :, None] * basis[:, None, :])
    np.add.at(atb, who, basis[:, :, None] * p[:, None, :])
    count = np.bincount(who, minlength=n)
    ata += np.diag([1e-9, 1e-6, 1e-6, 3e-2])[None] * count[:, None, None]
    fit = np.linalg.solve(ata, atb)
    error = np.sqrt(np.bincount(who, ((np.einsum("ij,ijk->ik", basis, fit[who]) - p) ** 2).sum(1), n) / count)
    size = np.linalg.norm(fit[:, 1], axis=1) + np.linalg.norm(fit[:, 2], axis=1)
    good = (size > 1e-4) & (error < size * 0.35) & (size < np.median(size) * 12)
    chosen = np.flatnonzero(good & (rng.random(n) < keep))
    grow = min(1 / np.sqrt(keep), grow_limit)
    a = np.array([[0, 0], [0, 1], [0.5, 0], [0.5, 1], [1, 0], [1, 1]], np.float64)
    corner = np.where(long_u[chosen, None, None], a[None], a[None, :, ::-1])
    mid = np.where(long_u[chosen, None], corner[..., 0], corner[..., 1])
    full = np.concatenate([np.ones(corner.shape[:2] + (1,)), corner, ((mid - 0.5) ** 2)[..., None]], 2)
    out = np.einsum("nij,njk->nik", full, fit[chosen])
    centre = out.mean(1, keepdims=True)
    out = centre + (out - centre) * grow
    coords = lo[chosen, None] + corner * span[chosen, None]
    faces = np.array([[0, 1, 2], [2, 1, 3], [2, 3, 4], [4, 3, 5]])
    index = (faces[None] + np.arange(len(chosen))[:, None, None] * 6).reshape(-1, 3)
    print(f"    {n} Inseln, {len(chosen)} Karten, Abweichung {np.median(error / size):.3f}")
    return out.reshape(-1, 3), coords.reshape(-1, 2), index, np.repeat(rng.random(len(chosen)), 6)


def sprays(pos, rects, keep, rng):
    """Karten für Nadelzweige: je Zweigstiel des Scans zwei gekreuzte Karten mit dem Foto eines Zweigs."""
    island = islands(pos)
    count = np.bincount(island)
    stems = np.flatnonzero(count > 10)
    stems = stems[rng.random(len(stems)) < keep]
    order = np.argsort(island, kind="stable")
    start = np.searchsorted(island[order], stems)
    grow = 1.25 * min(1 / np.sqrt(keep), 1.8)
    points, coords, seeds = [], [], []
    for stem, first in zip(stems, start):
        p = pos[order[first:first + count[stem]]].reshape(-1, 3)
        centre = p.mean(0)
        axis = np.linalg.svd(p - centre, full_matrices=False)[2][0]
        outward = np.array([centre[0], centre[1], 0.0])
        if axis @ outward < 0:
            axis = -axis
        along = (p - centre) @ axis
        length = max(along.max() - along.min(), 0.25) * grow
        base = centre + axis * along.min()
        side = np.cross(axis, [0, 0, 1.0])
        side /= max(np.linalg.norm(side), 1e-6)
        rect = rects[rng.integers(len(rects))]
        u0, v0, u1, v1 = rect
        width = length * (u1 - u0) / (v1 - v0)
        for turn in (rng.uniform(-0.35, 0.35), rng.uniform(0.9, 1.6)):
            across = side * np.cos(turn) + np.cross(axis, side) * np.sin(turn)
            wide = width * (1 if abs(turn) < 0.5 else 0.7)
            for t in (0.0, 0.5, 1.0):
                droop = np.array([0, 0, -0.10 * length * t * t])
                for s in (-0.5, 0.5):
                    points.append(base + axis * length * t + across * wide * s + droop)
                    coords.append((u0 + (u1 - u0) * (s + 0.5), 1 - (v1 + (v0 - v1) * t)))
            seeds.append(rng.random())
    n = len(seeds)
    faces = np.array([[0, 1, 2], [2, 1, 3], [2, 3, 4], [4, 3, 5]])
    index = (faces[None] + np.arange(n)[:, None, None] * 6).reshape(-1, 3)
    print(f"    {len(count)} Inseln, {len(stems)} Stiele, {n} Karten")
    return np.array(points), np.array(coords), index, np.repeat(seeds, 6)


def coverage(pos_uv, image_size):
    """Fläche der Textur, die der Scan wirklich benutzt."""
    mask = Image.new("L", (image_size, image_size), 0)
    draw = ImageDraw.Draw(mask)
    quantized = np.unique(np.round(pos_uv.reshape(-1, 6) * image_size).astype(np.int64), axis=0)
    for u0, v0, u1, v1, u2, v2 in quantized.tolist():
        draw.polygon([(u0, image_size - v0), (u1, image_size - v1), (u2, image_size - v2)], fill=255, outline=255)
    return mask


def load(path):
    image = Image.open(path)
    if image.mode.startswith("I"):
        image = Image.fromarray((np.array(image) / 257).astype(np.uint8))
    return image


def leaf_texture(source, target, used, tint):
    color = load(CACHE / source["color"]).convert("RGB").resize((2048, 2048))
    alpha = np.minimum(np.array(load(CACHE / source["alpha"]).convert("L").resize((2048, 2048))), np.array(used))
    rgb = np.array(color).astype(np.float32)
    solid = (alpha > 140).astype(np.float32)
    # Farbe über den Rand hinausziehen, damit ferne Mipmaps nicht schwarz säumen
    bleed, weight = rgb * solid[..., None], solid
    result, known = bleed.copy(), solid > 0
    for radius in (2, 4, 8, 16, 32, 64, 128):
        blur = uniform_filter(bleed, (radius * 2 + 1, radius * 2 + 1, 1))
        w = uniform_filter(weight, radius * 2 + 1)
        fresh = ~known & (w > 1e-3)
        result[fresh] = blur[fresh] / w[fresh, None]
        known |= fresh
    result[~known] = rgb[solid > 0].mean(0)
    result = np.clip(result * np.array(tint), 0, 255)
    Image.fromarray(np.dstack([result.astype(np.uint8), alpha])).save(OUT / f"{target}_leaf_c.webp", quality=88, exact=True)
    load(CACHE / source["normal"]).convert("RGB").resize((1024, 1024)).save(OUT / f"{target}_leaf_n.webp", quality=88)


def wood(pos, uv, triangles, smallest, grid=0):
    """Vereinfacht Holz in Blender und behält die Texturkoordinaten."""
    island = islands(pos)
    who = np.repeat(island, 3)
    n = island.max() + 1
    lo, hi = np.full((n, 3), np.inf), np.full((n, 3), -np.inf)
    np.minimum.at(lo, who, pos.reshape(-1, 3))
    np.maximum.at(hi, who, pos.reshape(-1, 3))
    keep = np.linalg.norm(hi - lo, axis=1)[island] > smallest
    pos, uv = pos[keep], uv[keep]
    corners = pos.reshape(-1, 3)
    if grid:
        # Punkte im Raster zusammenziehen: verzweigtes Holz lässt sich sonst nicht weiter vereinfachen
        _, ids = np.unique(np.floor(corners / grid), axis=0, return_inverse=True)
        ids = ids.reshape(-1)
        count = np.bincount(ids)
        points = np.stack([np.bincount(ids, corners[:, k]) / count for k in range(3)], 1)
    else:
        points, ids = np.unique(np.round(corners, 5), axis=0, return_inverse=True)
    tri = ids.reshape(-1, 3)
    fine = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri, uv = tri[fine], uv[fine]
    me = bpy.data.meshes.new("holz")
    me.from_pydata(points.tolist(), [], tri.tolist())
    me.uv_layers.new().data.foreach_set("uv", uv.reshape(-1))
    # Doppelte Flächen (Vorder- und Rückseite im Scan) entfernen, sonst vereinfacht Blender nicht
    me.validate()
    obj = bpy.data.objects.new("holz", me)
    bpy.context.collection.objects.link(obj)
    if len(tri) > triangles:
        modifier = obj.modifiers.new("d", "DECIMATE")
        modifier.ratio = triangles / len(tri)
        obj = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = obj.data if obj.data.polygons else me
    me.shade_smooth() if hasattr(me, "shade_smooth") else None
    p, t, normal, _ = mesh_arrays(obj)
    flat = np.concatenate([p.reshape(-1, 3), normal.reshape(-1, 3), t.reshape(-1, 2)], 1)
    unique, index = np.unique(np.round(flat, 4), axis=0, return_inverse=True)
    print(f"    Holz {len(tri)} -> {len(p)} Dreiecke")
    return unique[:, :3], unique[:, 3:6], unique[:, 6:8], index.reshape(-1, 3)


def shade_crown(points, height, crown=None):
    """Umgebungslicht aus der Laubdichte zwischen Punkt und Himmel, dazu die Richtung, aus der es kommt."""
    crown = points if crown is None else crown
    low, span = crown.min(0) - 0.05, np.ptp(crown, axis=0).max() + 0.1
    cells = 48
    density, _ = np.histogramdd((crown - low) / span * cells, bins=cells, range=[(0, cells)] * 3)
    density = uniform_filter(density, 3, mode="constant")
    density /= max(np.quantile(density[density > 0], 0.8), 1e-9)
    rng = np.random.default_rng(3)
    dirs = rng.normal(size=(24, 3))
    dirs[:, 2] = np.abs(dirs[:, 2]) * 0.9 + 0.1
    dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    total, bent = np.zeros(len(points)), np.zeros((len(points), 3))
    at = (points - low) / span * cells - 0.5
    for d in dirs:
        blocked = np.zeros(len(points))
        for step in range(1, 11):
            blocked += map_coordinates(density, (at + d * step * 2.2).T, order=1, mode="constant")
        clear = np.exp(-blocked * 0.42)
        total += clear
        bent += d * clear[:, None]
    ao = np.clip(total / np.quantile(total, 0.98), 0, 1)
    return ao, bent / np.maximum(np.linalg.norm(bent, axis=1, keepdims=True), 1e-6)


def write_glb(path, meshes):
    blob, views, accessors, nodes, out = bytearray(), [], [], [], []

    def add(array, component, kind, target, normalized=False):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": array.nbytes, "target": target})
        blob.extend(array.tobytes())
        entry = {"bufferView": len(views) - 1, "componentType": component, "count": len(array), "type": kind}
        if normalized:
            entry["normalized"] = True
        if kind == "VEC3" and component == 5126:
            entry["min"], entry["max"] = array.min(0).tolist(), array.max(0).tolist()
        accessors.append(entry)
        return len(accessors) - 1

    for name, position, normal, uv, color, index in meshes:
        up = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1).astype(np.float32)
        flat = index.astype(np.uint32).reshape(-1, 1)
        attributes = {
            "POSITION": add(up(position), 5126, "VEC3", 34962),
            "NORMAL": add(up(normal), 5126, "VEC3", 34962),
            "TEXCOORD_0": add(np.stack([uv[:, 0], 1 - uv[:, 1]], 1).astype(np.float32), 5126, "VEC2", 34962),
            "COLOR_0": add((np.clip(color, 0, 1) * 255).astype(np.uint8), 5121, "VEC4", 34962, True),
        }
        out.append({"name": name, "primitives": [{"attributes": attributes, "indices": add(flat, 5125, "SCALAR", 34963)}]})
        nodes.append({"name": name, "mesh": len(out) - 1})
    while len(blob) % 4:
        blob.append(0)
    head = json.dumps({
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": out,
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
    }).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 20 + len(head) + 8 + len(blob)) + struct.pack("<I4s", len(head), b"JSON") + head
                     + struct.pack("<I4s", len(blob), b"BIN\0") + bytes(blob))


def build(name):
    spec = SPECIES[name]
    print(name)
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    asset = spec["asset"]
    bpy.ops.import_scene.gltf(filepath=str(CACHE / asset / f"{asset}.gltf"))
    meshes, used = [], None
    for variant, source in enumerate(spec["variants"]):
        obj = bpy.data.objects[source]
        names = [m.name.split(".")[0] for m in obj.data.materials]
        pos, uv, _, mats = mesh_arrays(obj)
        pos = pos - np.array([0, 0, spec.get("sink", 0)])
        pick = lambda wanted: np.isin(mats, [i for i, m in enumerate(names) if m in wanted])
        leaves = pick(spec["leaves"])
        mask = np.full((2048, 2048), 255, np.uint8) if "sprays" in spec else np.array(coverage(uv[leaves], 2048))
        used = mask if used is None else np.maximum(used, mask)
        height = pos[..., 2].max()
        for level, detail in enumerate(spec["levels"]):
            rng = np.random.default_rng(variant * 10 + level)
            print(f"  Fassung {variant}, Stufe {level}")
            if "sprays" in spec:
                p, t, index, seed = sprays(pos[leaves], spec["sprays"], detail["leaves"], rng)
            else:
                p, t, index, seed = cards(pos[leaves], uv[leaves], detail["leaves"], rng)
            above = p[:, 2].reshape(-1, 6).min(1) > -0.05
            index = index[np.repeat(above, 4)]
            ao, bent = shade_crown(p, height)
            face = np.cross(p[index[:, 1]] - p[index[:, 0]], p[index[:, 2]] - p[index[:, 0]])
            own = np.zeros_like(p)
            for corner in range(3):
                np.add.at(own, index[:, corner], face)
            own /= np.maximum(np.linalg.norm(own, axis=1, keepdims=True), 1e-9)
            own *= np.where((own * bent).sum(1) < 0, -1, 1)[:, None]
            normal = own * 0.45 + bent * 0.55
            normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
            color = np.stack([ao, seed, np.clip(p[:, 2] / height, 0, 1), np.ones(len(p))], 1)
            meshes.append((f"v{variant}_l{level}_leaf", p, normal, t, color, index))
            for part, (materials, share) in enumerate(spec["wood"]):
                chosen = pick(materials)
                if not chosen.any():
                    continue
                wp, wn, wt, wi = wood(pos[chosen], uv[chosen], int(detail["wood"] * share), detail["twig"], detail.get("grid", 0) if part else 0)
                wao, _ = shade_crown(wp, height, p)
                wc = np.stack([wao, np.full(len(wp), 0.5), np.clip(wp[:, 2] / height, 0, 1), np.ones(len(wp))], 1)
                meshes.append((f"v{variant}_l{level}_wood{part}", wp, wn, wt, wc, wi))
    leaf_texture({k: f"{asset}/maps/{v}" for k, v in spec["leafMaps"].items()}, name, used, spec.get("tint", [1, 1, 1]))
    for part, (color, normal) in enumerate(spec["woodMaps"]):
        load(CACHE / asset / "maps" / color).convert("RGB").resize((1024, 1024)).save(OUT / f"{name}_wood{part}_c.webp", quality=85)
        load(CACHE / asset / "maps" / normal).convert("RGB").resize((1024, 1024)).save(OUT / f"{name}_wood{part}_n.webp", quality=85)
    (CACHE / "glb").mkdir(exist_ok=True)
    write_glb(CACHE / "glb" / f"{name}.glb", meshes)
    for mesh in meshes:
        print(f"  {mesh[0]}: {len(mesh[5])} Dreiecke")


if __name__ == "__main__":
    for species in sys.argv[1:] or SPECIES:
        build(species)
