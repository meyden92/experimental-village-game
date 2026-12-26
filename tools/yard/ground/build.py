"""Baut den Hofboden der Neuburger Straße 19a in Blender und schreibt ihn nach public/yard/.

Aufruf: python tools/yard/ground/build.py   (braucht bpy 5.3, pillow, numpy, scipy)
"""
import subprocess
import tempfile
import time
from pathlib import Path

import bpy
import numpy as np

import mask as masks
from layout import *

ORIGIN = np.array([-592.0, 0.0, -510.0])
GAP = 0.013
"""Fugenbreite"""
# Linien des Plattennetzes, von der Kante nach innen verdichtet
LINES = np.array([0, 0.006, 0.022, 0.09, 0.25, 0.41, 0.478, 0.494, 0.5]) / 0.5


def slabs_in(number):
    """Plätze eines Verlegeplans, deren Platte ganz im Vieleck liegt"""
    ring, along, across, origin = PLANS[number]
    field = distance([ring])
    walls = distance(buildings())
    half = SLAB / 2 * 0.92
    corners = np.array([along * a + across * b for a in (-half, 0, half) for b in (-half, 0, half)])
    found = []
    for iu in range(-60, 60):
        for iv in range(-60, 60):
            p = origin + along * (iu + 0.5) * SLAB + across * (iv + 0.5) * SLAB
            if not (X0 + 0.6 < p[0] < X0 + SIZE - 0.6 and Z0 + 0.6 < p[1] < Z0 + SIZE - 0.6):
                continue
            if (sample(field, *(p + corners).T) < 0.02).all() and sample(walls, *p) > -0.45:
                found.append((number, iu, iv))
    return found


def slab_mesh(places, surface):
    rng = np.random.default_rng(7)
    m = len(LINES)
    gu, gv = np.meshgrid(LINES, LINES, indexing="ij")
    quads = []
    for i in range(m - 1):
        for j in range(m - 1):
            a, b, c, d = i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1
            quads.append((a, b, c, d))
    ring = [i * m for i in range(m)] + [(m - 1) * m + j for j in range(1, m)] + [i * m + m - 1 for i in range(m - 2, -1, -1)] + [j for j in range(m - 2, 0, -1)]
    k = len(ring)
    sides = [(ring[i], m * m + i, m * m + (i + 1) % k, ring[(i + 1) % k]) for i in range(k)]
    size = SLAB - GAP
    P, UV0, C, F = [], [], [], []
    for count, (number, iu, iv) in enumerate(places):
        _, along, across, origin = PLANS[number]
        u, v = (gu - 0.5) * size, (gv - 0.5) * size
        edge = np.minimum(size / 2 - np.abs(u), size / 2 - np.abs(v))
        # abgenutzte Kante, dazu Ausbrüche am Rand und gebrochene Ecken
        worn = rng.uniform(0.003, 0.0065)
        drop = worn * np.clip(1 - edge / 0.02, 0, 1) ** 2
        fresh = np.zeros_like(u)
        for _ in range(rng.poisson(2.2)):
            s, t = rng.uniform(-0.5, 0.5) * size, size / 2
            cu, cv = [(s, t), (s, -t), (t, s), (-t, s)][rng.integers(4)]
            r = rng.uniform(0.015, 0.055)
            q = np.clip(1.25 - np.hypot(u - cu, v - cv) / r, 0, 1)
            drop += q * rng.uniform(0.004, 0.012)
            fresh = np.maximum(fresh, q)
            pull = q * r * 0.45
            u, v = u - pull * np.sign(cu) * (abs(cu) >= t - 1e-6), v - pull * np.sign(cv) * (abs(cv) >= t - 1e-6)
        for su in (-1, 1):
            for sv in (-1, 1):
                if rng.random() > 0.085:
                    continue
                cut = rng.uniform(0.03, 0.1)
                over = (u * su + v * sv) - (size - cut)
                bent = np.where(over > 0, over, 0) / 2 * rng.uniform(0.95, 1.05)
                u, v = u - bent * su, v - bent * sv
                near = np.clip(1 + over / 0.012, 0, 1)
                drop += near * 0.006
                fresh = np.maximum(fresh, near)
        # Lage: etwas verdreht, verschoben, gekippt
        turn = rng.normal(0, 0.006)
        cu, cv = rng.normal(0, 0.0016, 2)
        ru, rv = u * np.cos(turn) - v * np.sin(turn) + cu, u * np.sin(turn) + v * np.cos(turn) + cv
        center = origin + along * (iu + 0.5) * SLAB + across * (iv + 0.5) * SLAB
        x = center[0] + ru * along[0] + rv * across[0]
        z = center[1] + ru * along[1] + rv * across[1]
        # Platte bleibt eben: Ebene durch das Bett, dazu eigene Neigung
        e = 0.2
        h = lambda a, b: float(sample(surface.top, center[0] + a * along[0] + b * across[0], center[1] + a * along[1] + b * across[1]))
        loose = 2.4 if rng.random() < 0.1 else 1
        tu = (h(e, 0) - h(-e, 0)) / (2 * e) + rng.normal(0, 0.0065) * loose
        tv = (h(0, e) - h(0, -e)) / (2 * e) + rng.normal(0, 0.0065) * loose
        level = h(0, 0) + rng.normal(0, 0.0022) * loose
        y = level + tu * u + tv * v - drop
        top = np.stack([x, y, z], -1).reshape(-1, 3)
        low = top[ring] - [0, 0.045, 0]
        start = len(P) * (m * m + k)
        P.append(np.vstack([top, low]))
        # Textur je Platte verschoben und gedreht
        a = rng.integers(4) * np.pi / 2
        off = rng.uniform(0, 8, 2)
        uv = np.stack([u * np.cos(a) - v * np.sin(a) + off[0], u * np.sin(a) + v * np.cos(a) + off[1]], -1).reshape(-1, 2)
        UV0.append(np.vstack([uv, uv[ring] + [0.04, 0.04]]))
        # Der Platz am Garten ist grauer Beton, vor dem Haus sind die Platten rötlich.
        tone, hue = rng.random(2) * [1, 0.25 if number == 2 else 1]
        shade = np.clip(edge / 0.012, 0, 1).reshape(-1)
        col = np.stack([np.full(m * m, tone), np.full(m * m, hue), fresh.reshape(-1), 0.6 + 0.4 * shade], -1)
        C.append(np.vstack([col, col[ring] * [1, 1, 1, 0.45]]))
        F.append(np.array(quads + sides) + start)
    return np.vstack(P), np.vstack(UV0), np.vstack(C), np.vstack(F)


def kerb_mesh(surface):
    """Betonkanten, 1 m lang und 6 cm breit, einzeln gesetzt"""
    rng = np.random.default_rng(9)
    # Querschnitt: Abstand zur Mitte, Höhe unter Oberkante
    profile = [(-0.03, 0.09), (-0.03, 0.007), (-0.024, 0.001), (0, 0), (0.024, 0.001), (0.03, 0.007), (0.03, 0.09)]
    girth = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(np.array(profile), axis=0).T))])
    steps = [0, 0.006, 0.12, 0.35, 0.65, 0.88, 0.994, 1]
    m, k = len(profile), len(steps)
    P, UV, C, F = [], [], [], []
    count = 0
    for points, rise in KERBS:
        for a, b in zip(points, points[1:]):
            a, b = np.array(a), np.array(b)
            length = np.hypot(*(b - a))
            pieces = max(round(length), 1)
            for i in range(pieces):
                p, q = a + (b - a) * i / pieces, a + (b - a) * (i + 1) / pieces
                along = (q - p) / np.hypot(*(q - p))
                p, q = p + along * 0.004, q - along * 0.004
                across = np.array([-along[1], along[0]])
                shift = across * rng.normal(0, 0.005)
                lift = rise + rng.normal(0, 0.004)
                off, tone, hue = rng.uniform(0, 8), rng.random(), rng.random()
                tilt = rng.normal(0, 0.02)
                verts, uvs, cols = [], [], []
                for si, s in enumerate(steps):
                    end = 0.004 if si in (0, k - 1) else 0
                    chip = rng.uniform(0, 0.006, m) * (rng.random(m) < 0.25)
                    for j, (w, down) in enumerate(profile):
                        c = p + (q - p) * s + shift + across * w
                        base = float(sample(surface.top, *(p + (q - p) * s)))
                        verts.append((c[0], base + lift - down - end - (chip[j] if 0 < j < m - 1 else 0) + tilt * w, c[1]))
                        uvs.append((off + s * 1.0, off + girth[j]))
                        cols.append((tone, hue, min(chip[j] * 200, 1), 1 if 0 < j < m - 1 else 0.5))
                F += [(count + si * m + j, count + (si + 1) * m + j, count + (si + 1) * m + j + 1, count + si * m + j + 1) for si in range(k - 1) for j in range(m - 1)]
                count += len(verts)
                P += verts; UV += uvs; C += cols
    return np.array(P), np.array(UV), np.array(C), np.array(F)


def land_mesh(surface):
    n = int(SIZE / CELL)
    c = np.arange(n + 1) * CELL
    x, z = np.meshgrid(X0 + c, Z0 + c)
    y = sample(surface.ground, x, z)
    rim = np.minimum.reduce([x - X0, X0 + SIZE - x, z - Z0, Z0 + SIZE - z]) < 1e-6
    y[rim] = terrain(x[rim], z[rim])
    P = np.stack([x, y, z], -1).reshape(-1, 3)
    i = np.arange(n * (n + 1)).reshape(n, n + 1)[:, :n]
    F = np.stack([i, i + n + 1, i + n + 2, i + 1], -1).reshape(-1, 4)
    # unter Mauern unsichtbar, spart Dreiecke
    centers = P[F].mean(1)
    F = F[sample(surface.walls, centers[:, 0], centers[:, 2]) > -0.6]
    used = np.unique(F)
    back = np.zeros(len(P), int)
    back[used] = np.arange(len(used))
    P = P[used]
    return P, P[:, [0, 2]] - [X0, Z0], None, back[F]


def to_blender(name, P, UV, C, F, flat_angle=None):
    mesh = bpy.data.meshes.new(name)
    q = P - ORIGIN
    verts = np.stack([q[:, 0], -q[:, 2], P[:, 1]], -1)
    # Reihenfolge so, dass die Oberseite nach oben zeigt
    a, b, c = verts[F[:, 0]], verts[F[:, 1]], verts[F[:, 2]]
    if np.cross(b - a, c - a)[: max(len(F) // 50, 1), 2].mean() < 0:
        F = F[:, ::-1]
    mesh.from_pydata(verts.tolist(), [], F.tolist())
    loops = np.empty(len(mesh.loops), int)
    mesh.loops.foreach_get("vertex_index", loops)
    top = np.stack([(P[:, 0] - X0) / SIZE, (P[:, 2] - Z0) / SIZE], -1)
    # glTF dreht v um, hier vorweggenommen: v wächst im Spiel nach Süden
    for layer, uv in (("uv0", UV), ("uv1", top)):
        data = uv[loops].copy()
        data[:, 1] = 1 - data[:, 1]
        mesh.uv_layers.new(name=layer).data.foreach_set("uv", data.astype(np.float32).ravel())
    if C is not None:
        mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT").data.foreach_set("color", C.astype(np.float32).ravel())
    mesh.shade_smooth()
    if flat_angle:
        mesh.set_sharp_from_angle(angle=flat_angle)
    material = bpy.data.materials.new(name)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def main():
    start = time.time()
    note = lambda text: print(f"{time.time() - start:5.1f} s  {text}", flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    surface = Surface()
    note("Höhen")
    places = [p for number in range(len(PLANS)) for p in slabs_in(number)]
    taken = np.zeros((len(PLANS), 256, 256), bool)
    taken[tuple((np.array(places) + [0, 128, 128]).T)] = True
    note(f"{len(places)} Platten")
    P, UV, C, F = slab_mesh(places, surface)
    KP, KUV, KC, KF = kerb_mesh(surface)
    paving = to_blender("yard-paving", np.vstack([P, KP]), np.vstack([UV, KUV]), np.vstack([C, KC]), np.vstack([F, KF + len(P)]), 0.9)
    land = to_blender("yard-land", *land_mesh(surface))
    for obj in (paving, land):
        note(f"{obj.name}: {sum(len(p.vertices) - 2 for p in obj.data.polygons)} Dreiecke")
    raw = Path(tempfile.gettempdir()) / "yard-ground.glb"
    bpy.ops.export_scene.gltf(filepath=str(raw), export_format="GLB", export_yup=True, export_apply=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True, export_materials="EXPORT")
    # uv1 braucht 16 Bit, sonst ist die Maske auf Zentimeter gerundet
    subprocess.run(["npx", "--yes", "@gltf-transform/cli", "meshopt", str(raw), str(OUT / "ground.glb"), "--level", "high",
                    "--quantize-position", "16", "--quantize-texcoord", "16", "--quantize-normal", "10", "--quantize-color", "8"], check=True)
    note("ground.glb")
    n = 450
    x, z = np.meshgrid(X0 + np.arange(n + 1) * 0.1, Z0 + np.arange(n + 1) * 0.1)
    offset = sample(surface.top, x, z) - terrain(x, z)
    border = np.minimum.reduce([x - X0, X0 + SIZE - x, z - Z0, Z0 + SIZE - z]) < 0.05
    offset[border] = 0
    np.clip(np.round(offset * 10000), -32767, 32767).astype("<i2").tofile(OUT / "height.bin")
    packed, mask = masks.compose(surface, lambda number, iu, iv: taken[number, np.clip(iu + 128, 0, 255), np.clip(iv + 128, 0, 255)])
    note("Maske")
    np.savez_compressed(Path(tempfile.gettempdir()) / "yard-ground.npz", mask=(mask * 255).astype(np.uint8), packed=(packed * 255).astype(np.uint8),
                        top=surface.top, places=np.array(places))
    masks.write(packed, mask, surface)
    note("fertig")


if __name__ == "__main__":
    main()
