"""Vierte Stufe: vereinfacht die fertige dritte für die Ferne und für die weite Schattenkarte."""
import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

# Darunter lohnt keine eigene Stufe, das Spiel nimmt dann die dritte.
WORTHWHILE = 150
SHARE, FEWEST, MOST = 0.16, 110, 460
# Dreiecke ab dieser Größe in m² bleiben ganz, solange sie höchstens den Anteil KEEP der Stufe brauchen.
# Das Vereinfachen frisst sonst Löcher in Flachdächer und Planen, weil ihnen nur vier Ecken gehören.
LARGE, KEEP = 0.4, 0.45


def distant(parts):
    """parts wie bei write_glb. Gibt None zurück, wenn sich nichts sparen lässt."""
    total = sum(len(d[5]) for k, d in parts.items() if k != 'veil')
    if total < WORTHWHILE:
        return None
    ratio = np.clip(total * SHARE, FEWEST, MOST) / total
    out = {k: d if k == 'veil' or len(d[5]) < 24 else thin(d, ratio) for k, d in parts.items()}
    return {k: d for k, d in out.items() if d is not None}


def thin(data, ratio):
    *cols, idx = data
    p = cols[0]
    area = np.linalg.norm(np.cross(p[idx[:, 1]] - p[idx[:, 0]], p[idx[:, 2]] - p[idx[:, 0]]), axis=1) / 2
    budget = ratio * len(idx)
    large = np.flatnonzero(area >= LARGE)
    large = large[np.argsort(-area[large], kind='stable')][:int(budget * KEEP)]
    if len(large) == 0:
        return collapse(data, ratio)
    small = np.delete(idx, large, 0)
    rest = collapse([*cols, small], (budget - len(large)) / len(small)) if len(small) >= 24 else [*cols, small]
    corners = idx[large].reshape(-1)
    kept = [c[corners] for c in cols]
    if rest is None:
        return [*kept, np.arange(len(corners)).reshape(-1, 3)]
    base = len(rest[0])
    return [*(np.concatenate([a, b]) for a, b in zip(rest, kept)), np.concatenate([rest[5], np.arange(len(corners)).reshape(-1, 3) + base])]


def collapse(data, ratio):
    p, n, uv, color, mat, idx = data
    # Ecken am selben Ort verbinden, sonst reißen harte Kanten auf.
    _, first, same = np.unique(np.round(p, 4), axis=0, return_index=True, return_inverse=True)
    faces = same.reshape(-1)[idx]
    whole = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    faces, source = faces[whole], idx[whole]
    me = bpy.data.meshes.new('fern')
    me.from_pydata(p[first].tolist(), [], faces.tolist())
    ob = bpy.data.objects.new('fern', me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new('d', 'DECIMATE')
    mod.ratio = float(ratio)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    bm = bmesh.new()
    bm.from_mesh(ev.to_mesh())
    bmesh.ops.triangulate(bm, faces=bm.faces)
    tree = BVHTree.FromPolygons(p.tolist(), source.tolist())
    rows = [[] for _ in range(5)]
    for f in bm.faces:
        if f.calc_area() < 1e-7:
            continue
        corners = np.array([v.co[:] for v in f.verts])
        # Farbe und Material je Fläche von der nächsten alten Fläche, die in dieselbe Richtung zeigt
        near = tree.find_nearest_range(f.calc_center_median(), 0.25) or [tree.find_nearest(f.calc_center_median())]
        best = min(near, key=lambda hit: hit[3] + 0.12 * (1 - abs(hit[1].dot(f.normal))))
        old = source[best[2]]
        a, b, c = p[old]
        e1, e2 = b - a, c - a
        solve = np.linalg.pinv(np.stack([e1, e2], 1))
        w = (corners - a) @ solve.T
        rows[0].append(corners)
        rows[1].append(np.repeat([f.normal[:]], 3, 0))
        rows[2].append(uv[old[0]] + w[:, :1] * (uv[old[1]] - uv[old[0]]) + w[:, 1:] * (uv[old[2]] - uv[old[0]]))
        rows[3].append(np.repeat(color[old].mean(0)[None], 3, 0))
        rows[4].append(np.repeat(mat[old[:1]], 3, 0))
    bm.free()
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    if not rows[0]:
        return None
    cols = [np.concatenate(r) for r in rows]
    # Weiche Normalen, wo die Flächen ungefähr gleich liegen
    _, at = np.unique(np.round(cols[0], 4), axis=0, return_inverse=True)
    at = at.reshape(-1)
    order = np.argsort(at)
    for group in np.split(order, np.flatnonzero(np.diff(at[order])) + 1):
        flat = cols[1][group]
        mean = (flat[:, None] * ((flat @ flat.T) > 0.7)[..., None]).sum(1)
        cols[1][group] = mean / np.maximum(np.linalg.norm(mean, axis=1, keepdims=True), 1e-9)
    return [*cols, np.arange(len(cols[0])).reshape(-1, 3)]
