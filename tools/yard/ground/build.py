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
    """Plätze eines Verlegeplans, deren Stein ganz im Vieleck liegt"""
    plan = PLANS[number]
    field = distance([plan.ring])
    walls = distance(buildings())
    reach = [int(26 / size) for size in plan.size]
    iu, iv = (i.ravel() for i in np.meshgrid(np.arange(-reach[0], reach[0]), np.arange(-reach[1], reach[1]), indexing="ij"))
    p = plan.at(iu, iv)
    ok = (p[:, 0] > X0 + 0.6) & (p[:, 0] < X0 + SIZE - 0.6) & (p[:, 1] > Z0 + 0.6) & (p[:, 1] < Z0 + SIZE - 0.6)
    ok &= sample(walls, *p.T) > (-0.45 if number != PAVERS else -0.15)
    for u in (-0.46, 0, 0.46):
        for v in (-0.46, 0, 0.46):
            ok &= sample(field, *plan.at(iu, iv, u, v).T) < 0.02
    return [(number, u, v) for u, v in zip(iu[ok], iv[ok])]


def paver_mesh(places, surface):
    """Kleine Betonsteine: gefaste Oberseite und Flanken, je Stein leicht gekippt und verdreht"""
    rng = np.random.default_rng(17)
    plan = PLANS[PAVERS]
    iu, iv = np.array(places)[:, 1:].T
    n = len(iu)
    # Die kurzen Fugen sieht die Katze fast von der Seite: etwas breiter, sonst liest sich der Verband als Dielen
    half = np.array(plan.size) / 2 - [0.0034, 0.00175]
    corner = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)])
    worn = rng.uniform(0.0014, 0.0024, (n, 4, 1)) + (rng.random((n, 4, 1)) < 0.07) * rng.uniform(0.003, 0.014, (n, 4, 1))
    outer = np.broadcast_to(corner * half, (n, 4, 2))
    inner = corner * (half - worn)
    inner = inner - corner * [0.0022, 0]
    q = np.concatenate([inner, outer, outer], 1)
    down = np.concatenate([np.zeros((n, 4)), 0.0008 + worn[..., 0] * 0.62, np.full((n, 4), 0.03)], 1)
    turn = rng.normal(0, 0.007, (n, 1))
    u = q[..., 0] - q[..., 1] * turn + rng.normal(0, 0.0007, (n, 1))
    v = q[..., 1] + q[..., 0] * turn + rng.normal(0, 0.0007, (n, 1))
    center = plan.at(iu, iv)
    x = center[:, :1] + u * plan.along[0] + v * plan.across[0]
    z = center[:, 1:] + u * plan.along[1] + v * plan.across[1]
    e = 0.09
    h = lambda a, b: sample(surface.top, center[:, 0] + a * plan.along[0] + b * plan.across[0], center[:, 1] + a * plan.along[1] + b * plan.across[1])[:, None]
    tilt = lambda: rng.normal(0, 0.0019, (n, 1))
    y = h(0, 0) + rng.normal(0, 0.0008, (n, 1)) + ((h(e, 0) - h(-e, 0)) / (2 * e) + tilt()) * u + ((h(0, e) - h(0, -e)) / (2 * e) + tilt()) * v - down
    # In den Mulden sind einige Steine abgesackt und verkantet, nie überall
    sunk = (rng.random((n, 1)) < 0.09 * smooth(0.55, 0.8, sample(noise(1024, 1.7, 29), *center.T))[:, None] + 0.004).astype(float)
    y = y - sunk * (rng.uniform(0.0025, 0.007, (n, 1)) + rng.normal(0, 0.012, (n, 1)) * u + rng.normal(0, 0.016, (n, 1)) * v)
    # Einzelne haben sich in Jahrzehnten ein paar Millimeter gesetzt. Tiefer liegende bekommen bei flacher Sonne keine mehr ab und wirken als blaue Einzelsteine
    y = y - (rng.random((n, 1)) < 0.06) * rng.uniform(0.0006, 0.0016, (n, 1))
    P = np.stack([x, y, z], -1).reshape(-1, 3)
    uv = np.stack([u, v], -1) + rng.uniform(0, 8, (n, 1, 2)) + np.where(np.arange(12) >= 8, 0.03, 0)[None, :, None]
    # ruhige Fläche: Steine unterscheiden sich kaum, entlang der Hauswand liegt laut Luftbild ein heller Streifen
    strip = smooth(0.95, 0.65, sample(distance(buildings()), *center.T))[:, None]
    # Hier und da wurde ein Stein gegen einen neueren, helleren getauscht
    swapped = rng.random((n, 1)) < 0.012
    tone = np.broadcast_to(0.5 + np.clip(rng.normal(0, 0.17, (n, 1)), -0.42, 0.42) + swapped * 0.2 + strip * 0.3, (n, 12))
    hue = np.broadcast_to(0.65 + 0.02 * rng.random((n, 1)), (n, 12))
    fresh = np.concatenate([np.zeros((n, 4)), np.repeat((worn[..., 0] > 0.004) * 0.6, 2, 0).reshape(n, 2, 4).reshape(n, 8)], 1)
    dark = np.broadcast_to(np.repeat([1, 0.9, 0.6], 4), (n, 12))
    C = np.stack([tone, hue, fresh, dark], -1).reshape(-1, 4)
    one = [(0, 1, 2, 3)] + [(a + i, a + (i + 1) % 4, a + 4 + (i + 1) % 4, a + 4 + i)[::-1] for a in (0, 4) for i in range(4)]
    F = (np.array(one)[None] + np.arange(n)[:, None, None] * 12).reshape(-1, 4)
    return P, uv.reshape(-1, 2), C, F


def slab_mesh(places, surface):
    terrace = distance([TERRACE])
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
    P, UV0, C, F = [], [], [], []
    for count, (number, iu, iv) in enumerate(places):
        plan = PLANS[number]
        along, across, size = plan.along, plan.across, plan.size[0] - GAP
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
        center = plan.at(iu, iv)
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
        # Farbton unter 0,5: heller Terrassenbelag, darüber grauer Beton
        tone, hue = rng.random(2)
        hue = hue * 0.4 if sample(terrace, *center) < 0 else 0.55 + hue * 0.1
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
                shift = across * rng.normal(0, 0.009)
                lift = rise + rng.normal(0, 0.004 + 0.08 * rise)
                off, tone, hue = rng.uniform(0, 8), rng.random(), 0.55
                tilt = rng.normal(0, 0.02 + 1.2 * rise)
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


def weave(n, fine):
    """Dreiecke eines Netzes mit n Maschen je Kante. Wo `fine` falsch ist, wird aus vier Maschen eine; an der Grenze schließt ein Fächer die Lücke."""
    at = lambda r, c: r * (n + 1) + c
    r, c = (a * 2 for a in np.nonzero(fine))
    out = []
    for dr in (0, 1):
        for dc in (0, 1):
            a, b = r + dr, c + dc
            out += [np.stack([at(a, b), at(a + 1, b), at(a, b + 1)], -1), np.stack([at(a, b + 1), at(a + 1, b), at(a + 1, b + 1)], -1)]
    wide = np.pad(fine, 1)
    near = np.stack([wide[:-2, 1:-1], wide[1:-1, 2:], wide[2:, 1:-1], wide[1:-1, :-2]], -1)
    plain = ~fine & ~near.any(-1)
    r, c = (a * 2 for a in np.nonzero(plain))
    out += [np.stack([at(r, c), at(r + 2, c), at(r, c + 2)], -1), np.stack([at(r, c + 2), at(r + 2, c), at(r + 2, c + 2)], -1)]
    fans = []
    for i, j in np.argwhere(~fine & near.any(-1)).tolist():
        r, c, (up, right, down, left) = i * 2, j * 2, near[i, j].tolist()
        ring = [(r, c), *[(r + 1, c)] * left, (r + 2, c), *[(r + 2, c + 1)] * down, (r + 2, c + 2), *[(r + 1, c + 2)] * right, (r, c + 2), *[(r, c + 1)] * up]
        fans += [(at(r + 1, c + 1), at(*a), at(*b)) for a, b in zip(ring, ring[1:] + ring[:1])]
    return np.vstack(out + [np.array(fans).reshape(-1, 3)]).astype(int)


def land_mesh(surface):
    # Auf der Zufahrt halb so große Maschen, sonst gehen Spuren und aufgeworfener Kies unter
    n = int(SIZE / CELL) * 2
    c = np.arange(n + 1) * CELL / 2
    x, z = np.meshgrid(X0 + c, Z0 + c)
    y = sample(surface.ground, x, z)
    rim = np.minimum.reduce([x - X0, X0 + SIZE - x, z - Z0, Z0 + SIZE - z]) < 1e-6
    y[rim] = terrain(x[rim], z[rim])
    P = np.stack([x, y, z], -1).reshape(-1, 3)
    F = weave(n, sample(surface.drive, *(np.stack(np.meshgrid(c[1::2], c[1::2])) + np.array([X0, Z0])[:, None, None])) < 0.5)
    # unter Mauern unsichtbar, spart Dreiecke
    centers = P[F].mean(1)
    F = F[sample(surface.walls, centers[:, 0], centers[:, 2]) > -0.6]
    used = np.unique(F)
    back = np.zeros(len(P), int)
    back[used] = np.arange(len(used))
    P = P[used]
    sand = np.clip(sample(surface.sanded, P[:, 0], P[:, 2]), 0, 1)
    return P, P[:, [0, 2]] - [X0, Z0], np.stack([sand, sand * 0, sand * 0, sand * 0 + 1], -1), back[F]


def to_blender(name, P, UV, C, F, flat_angle=None, flat_tops=0):
    """`flat_tops`: so viele Steine zu zwölf Punkten stehen vorn, ihre Oberseite aus den ersten vier bleibt eben beleuchtet"""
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
    if flat_tops:
        ends = np.empty(len(mesh.edges) * 2, int)
        mesh.edges.foreach_get("vertices", ends)
        sharp = np.empty(len(mesh.edges), bool)
        mesh.edges.foreach_get("use_edge_sharp", sharp)
        ends = ends.reshape(-1, 2)
        sharp |= ((ends < flat_tops * 12) & (ends % 12 < 4)).all(1)
        mesh.edges.foreach_set("use_edge_sharp", sharp)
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
    taken = np.zeros((len(PLANS), 600, 600), bool)
    taken[tuple((np.array(places) + [0, 300, 300]).T)] = True
    note(f"{len(places)} Platten")
    pavers = [p for p in places if p[0] == PAVERS]
    parts = [paver_mesh(pavers, surface), slab_mesh([p for p in places if p[0] != PAVERS], surface), kerb_mesh(surface)]
    P, UV, C = (np.vstack([part[i] for part in parts]) for i in range(3))
    first = np.cumsum([0] + [len(part[0]) for part in parts])
    # Die Fase an den kurzen Kanten ist flacher als 0,5. Ohne `flat_tops` wölbt das Licht die Oberseite wie ein Kissen, im flachen Blick wirkt das Pflaster geschuppt
    paving = to_blender("yard-paving", P, UV, C, np.vstack([part[3] + a for part, a in zip(parts, first)]), 0.5, len(pavers))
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
    # Dieselben Stellen als Höhe im Spiel, für die Steine in src/ground/pebbles.ts
    np.round(sample(surface.top, x, z) * 10000).astype("<i2").tofile(OUT / "level.bin")
    packed, mask = masks.compose(surface, lambda number, iu, iv: taken[number, np.clip(iu + 300, 0, 599), np.clip(iv + 300, 0, 599)])
    note("Maske")
    np.savez_compressed(Path(tempfile.gettempdir()) / "yard-ground.npz", mask=(mask * 255).astype(np.uint8), strip=resize(surface.strip, 1024).astype(np.float32), packed=(packed * 255).astype(np.uint8),
                        top=surface.top, places=np.array(places))
    masks.write(packed, mask, surface)
    note("fertig")


if __name__ == "__main__":
    main()
