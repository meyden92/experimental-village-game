"""Baut die Feldmaus und das Mauseloch: python3 tools/hunt/maus.py public/hunt/maus.glb [maus.blend]

Braucht das Paket bpy (pip install bpy numpy scikit-image). Maße in Zentimetern nach der Feldmaus (Microtus arvalis):
Körper 10,5 cm, Schwanz 3,5 cm, stumpfe Schnauze, kleine Ohren, die kaum aus dem Fell schauen.
Achsen beim Modellieren wie im Spiel: x links, y oben, z vorn.
"""
import sys

import bpy
import numpy as np
from skimage.measure import marching_cubes

OUT = sys.argv[1]
BLEND = sys.argv[2] if len(sys.argv) > 2 else None
rnd = np.random.default_rng(7)
A = np.array


# ---------------------------------------------------------------- Form
def ellipsoid(p, c, r):
    q = (p - A(c)) / A(r)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)


def capsule(p, a, b, ra, rb):
    a, b = A(a, float), A(b, float)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[..., None] * ab), axis=-1) - (ra + (rb - ra) * t)


def melt(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def ear(p, s):
    c = A([0.92 * s, 3.42, 3.75])
    out = A([0.62 * s, 0.2, 0.55])
    out = out / np.linalg.norm(out)
    q = p - c
    along = q @ out
    flat = np.linalg.norm(q - along[..., None] * out, axis=-1)
    # Eine flache, nach vorn offene Schale
    bowl = along + 0.32 * flat**2 - 0.02
    return np.maximum(np.abs(bowl) - 0.075, flat - 0.56)


PARTS = {
    'hips': lambda p: melt(ellipsoid(p, (0, 2.15, -2.3), (1.85, 1.85, 2.35)), ellipsoid(p, (0, 1.85, -0.3), (1.8, 1.7, 2.3)), 0.9),
    'chest': lambda p: melt(ellipsoid(p, (0, 1.9, 1.3), (1.65, 1.6, 2.2)), ellipsoid(p, (0, 2.3, 2.7), (1.3, 1.35, 1.5)), 0.8),
    'head': lambda p: np.minimum(
        melt(melt(ellipsoid(p, (0, 2.5, 4.3), (1.12, 1.1, 1.45)), ellipsoid(p, (0, 2.12, 5.35), (0.72, 0.62, 0.85)), 0.55),
             np.minimum(ellipsoid(p, (0.52, 2.05, 4.75), (0.6, 0.6, 0.85)), ellipsoid(p, (-0.52, 2.05, 4.75), (0.6, 0.6, 0.85))), 0.4),
        np.minimum(ear(p, 1), ear(p, -1))),
    'tail1': lambda p: capsule(p, (0, 1.75, -4.2), (0, 0.95, -5.4), 0.27, 0.18),
    'tail2': lambda p: capsule(p, (0, 0.95, -5.4), (0, 0.5, -6.6), 0.18, 0.14),
    'tail3': lambda p: capsule(p, (0, 0.5, -6.6), (0, 0.3, -7.8), 0.14, 0.07),
}
for side, s in (('L', 1), ('R', -1)):
    PARTS['hind' + side] = lambda p, s=s: melt(
        ellipsoid(p, (1.2 * s, 1.45, -1.9), (0.68, 1.15, 1.25)),
        capsule(p, (1.22 * s, 0.24, -2.7), (1.3 * s, 0.15, -1.15), 0.24, 0.15), 0.4)
    PARTS['fore' + side] = lambda p, s=s: melt(
        capsule(p, (0.85 * s, 1.5, 2.6), (0.8 * s, 0.35, 3.0), 0.42, 0.2),
        capsule(p, (0.8 * s, 0.22, 3.0), (0.85 * s, 0.13, 3.7), 0.19, 0.12), 0.2)

# Knochen: Drehpunkt und Elternteil
BONES = {
    'hips': ((0, 2.3, -1.8), None), 'chest': ((0, 2.2, 0.6), 'hips'), 'head': ((0, 2.45, 3.3), 'chest'),
    'tail1': ((0, 1.75, -4.2), 'hips'), 'tail2': ((0, 0.95, -5.4), 'tail1'), 'tail3': ((0, 0.5, -6.6), 'tail2'),
    'hindL': ((1.2, 1.5, -2.1), 'hips'), 'hindR': ((-1.2, 1.5, -2.1), 'hips'),
    'foreL': ((0.85, 1.6, 2.6), 'chest'), 'foreR': ((-0.85, 1.6, 2.6), 'chest'),
}


def body(p):
    d = PARTS['hips'](p)
    for name, part in PARTS.items():
        if name != 'hips':
            d = melt(d, part(p), 0.9 if name == 'chest' else 0.7 if name == 'head' else 0.35 if name.startswith('hind') else 0.2)
    return d


STEP = 0.1
lo, hi = A([-2.6, -0.1, -8.2]), A([2.6, 4.6, 6.9])
axes = [np.arange(a, b, STEP) for a, b in zip(lo, hi)]
grid = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
verts, faces, _, _ = marching_cubes(body(grid), 0, spacing=(STEP,) * 3)
verts += lo


def normals_at(p, e=0.03):
    g = np.stack([body(p + A(d) * e) - body(p - A(d) * e) for d in np.eye(3)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- Farbe (sRGB)
def srgb(h):
    c = A([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


BACK, FLANK, BELLY, FOOT, DARK, NOSE, EAR = (srgb(c) for c in ('#69543c', '#8b7354', '#b3a68f', '#a98475', '#42331f', '#7d5a50', '#8a6a55'))


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def coat(p, n):
    up = n[:, 1]
    c = BELLY + (FLANK - BELLY) * step(up, -0.55, 0.0)[:, None]
    c = c + (BACK - c) * step(up, 0.05, 0.85)[:, None]
    foot = np.minimum.reduce([PARTS[k](p) for k in ('hindL', 'hindR', 'foreL', 'foreR')])
    c = c + (FOOT - c) * (step(-p[:, 1], -0.75, -0.35) * step(-foot, -0.12, 0.0))[:, None]
    ears = np.minimum(ear(p, 1), ear(p, -1))
    c = c + (EAR - c) * step(-ears, -0.06, 0)[:, None]
    nose = np.linalg.norm(p - A([0, 2.22, 6.33]), axis=1)
    c = c + (NOSE - c) * step(-nose, -0.3, -0.16)[:, None]
    return c


def bare(p):
    """1, wo kein Fell wächst: Pfoten, Ohren, Nase, Schwanz"""
    foot = step(-p[:, 1], -0.7, -0.4)
    ears = step(-np.minimum(ear(p, 1), ear(p, -1)), -0.08, 0)
    return np.clip(foot + ears + step(p[:, 2], 5.9, 6.2) + step(-p[:, 2], 4.7, 5.2), 0, 1)


def weights(p):
    names = list(BONES)
    d = np.stack([PARTS[k](p) for k in names], -1)
    w = np.exp(-((np.maximum(d, -0.4) + 0.4) / 0.42) ** 2) + 1e-9
    # Haut am Rumpf hängt weniger an den Beinen, sonst zieht der Schritt die Flanke mit.
    for i, k in enumerate(names):
        if k[:4] in ('hind', 'fore'):
            w[:, i] *= step(-p[:, 1], -2.3, -1.2)
    w /= w.sum(1, keepdims=True)
    keep = np.argsort(-w, 1)[:, 4:]
    np.put_along_axis(w, keep, 0, 1)
    return w / w.sum(1, keepdims=True)


# ---------------------------------------------------------------- Blender
bpy.ops.wm.read_factory_settings(use_empty=True)
UNIT = 0.01


def world(p):
    """Spielachsen in Zentimetern nach Blenderachsen in Metern"""
    p = np.asarray(p, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1) * UNIT


def make(name, v, f):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(world(v).tolist(), [], np.asarray(f).tolist())
    mesh.update()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    return o


def points(o):
    v = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', v)
    v = v.reshape(-1, 3) / UNIT
    return np.stack([v[:, 0], v[:, 2], -v[:, 1]], -1)


skin = make('haut', verts, faces)
volume = np.einsum('ij,ij->i', verts[faces[:, 0]], np.cross(verts[faces[:, 1]], verts[faces[:, 2]])).sum()
assert volume > 0, 'Flächen zeigen nach innen'
bpy.context.view_layer.objects.active = skin
thin = skin.modifiers.new('dezimieren', 'DECIMATE')
thin.ratio = 5200 / len(faces)
bpy.ops.object.modifier_apply(modifier=thin.name)
V = points(skin)
F = A([list(p.vertices) for p in skin.data.polygons])
bpy.data.objects.remove(skin)
N = normals_at(V)

# Grannen: schmale Dreiecke, die nach hinten im Fell liegen. Sie lösen den glatten Umriss auf.
HAIRS = 3600
tri = V[F]
area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
pick = rnd.choice(len(F), HAIRS, p=area / area.sum())
b = rnd.dirichlet((1, 1, 1), HAIRS)
root = (tri[pick] * b[..., None]).sum(1)
root = root[bare(root) < 0.3]
n = normals_at(root)
back = A([0, -0.12, -1.0])
flow = back - n * (n @ back)[:, None] + rnd.normal(0, 0.16, root.shape)
flow /= np.linalg.norm(flow, axis=1, keepdims=True)
size = rnd.uniform(0.38, 0.72, len(root)) * (0.45 + 0.55 * step(-root[:, 2], -4.6, -2.0))
wide = np.cross(flow, n) * 0.045
tip = root + (flow * 0.93 + n * rnd.uniform(0.22, 0.42, (len(root), 1))) * size[:, None]
hv = np.stack([root - wide - n * 0.03, root + wide - n * 0.03, tip], 1).reshape(-1, 3)
hf = np.arange(len(hv)).reshape(-1, 3)
hn = np.repeat(n, 3, 0)


def ball(c, r, tone, rows=8, cols=12):
    t, a = np.meshgrid(np.linspace(0, np.pi, rows), np.linspace(0, 2 * np.pi, cols, endpoint=False), indexing='ij')
    d = np.stack([np.sin(t) * np.cos(a), np.cos(t), np.sin(t) * np.sin(a)], -1).reshape(-1, 3)
    f = []
    for i in range(rows - 1):
        for j in range(cols):
            q, k = i * cols + j, i * cols + (j + 1) % cols
            f += [(q, k, q + cols), (k, k + cols, q + cols)]
    return A(c) + d * r, A(f), d, np.tile(srgb(tone), (len(d), 1))


eyes = [ball((0.79 * s, 2.82, 5.02), 0.2, '#0b0807') for s in (1, -1)]
tone = coat(V, N) * (1 + rnd.normal(0, 0.09, (len(V), 1)))
strands = coat(root, n) * rnd.uniform(0.7, 1.3, (len(root), 1))
strands[rnd.random(len(root)) < 0.14] = DARK
hc = np.stack([strands * 0.72, strands * 0.72, strands * 1.15], 1).reshape(-1, 3)
hw = np.repeat(weights(root), 3, 0)
head = np.zeros((len(eyes[0][0]), len(BONES)))
head[:, list(BONES).index('head')] = 1

vv, ff, nn, cc, ww = [V, hv], [F, hf + len(V)], [N, hn], [tone, hc], [weights(V), hw]
for ev, ef, en, ec in eyes:
    ff.append(ef + sum(map(len, vv)))
    vv.append(ev), nn.append(en), cc.append(ec), ww.append(head)
vv, ff, nn, cc, ww = map(np.concatenate, (vv, ff, nn, cc, ww))


def paint(o, n, c):
    layer = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    layer.data.foreach_set('color', np.c_[np.clip(c, 0, 1), np.ones(len(c))].ravel())
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    o.data.normals_split_custom_set_from_vertices((world(n) / UNIT).tolist())
    material = bpy.data.materials.new(o.name)
    o.data.materials.append(material)


mouse = make('maus', vv, ff)
paint(mouse, nn, cc)
for i, name in enumerate(BONES):
    group = mouse.vertex_groups.new(name=name)
    for k in np.nonzero(ww[:, i] > 0.004)[0]:
        group.add([int(k)], float(ww[k, i]), 'REPLACE')

arm = bpy.data.objects.new('geruest', bpy.data.armatures.new('geruest'))
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, (at, parent) in BONES.items():
    bone = arm.data.edit_bones.new(name)
    bone.head = world(at)
    # Alle Knochen zeigen nach oben: So stimmen ihre Achsen mit denen des Modells überein.
    bone.tail = world(A(at) + [0, 0.8, 0])
    if parent:
        bone.parent = arm.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
mouse.parent = arm
mouse.modifiers.new('geruest', 'ARMATURE').object = arm

# ---------------------------------------------------------------- Mauseloch: Rand aus loser Erde um einen dunklen Eingang
RINGS, COLS = 22, 60
ring_v, ring_c = [], []
r_noise = rnd.normal(0, 1, (RINGS, COLS))
for i in range(RINGS):
    r = 6.4 * (i / (RINGS - 1)) ** 1.15
    for j in range(COLS):
        a = 2 * np.pi * j / COLS
        lump = 1 + 0.35 * np.sin(2 * a + 1.3) + 0.2 * np.sin(5 * a)
        mound = 0.95 * lump * np.exp(-((r - 3.4) / 1.3) ** 2)
        h = mound + 0.2 * r_noise[i, j] * (1 if 2.2 < r < 6 else 0.1) + 0.12 - 0.35 * step(A(r), 4.8, 6.4)
        ring_v.append((np.sin(a) * r * (1 + 0.03 * r_noise[i, j]), h, np.cos(a) * r * 1.12))
        soil = srgb('#4a3a2a') * (1 + 0.28 * r_noise[i, j])
        ring_c.append(srgb('#0a0705') + (soil - srgb('#0a0705')) * step(A(r), 1.7, 3.0))
ring_f = []
for i in range(RINGS - 1):
    for j in range(COLS):
        q, k = i * COLS + j, i * COLS + (j + 1) % COLS
        ring_f += [(q, q + COLS, k), (k, q + COLS, k + COLS)]
hole = make('loch', A(ring_v), ring_f)
up = np.empty(len(ring_v) * 3)
hole.data.vertices.foreach_get('normal', up)
up = up.reshape(-1, 3)
paint(hole, np.stack([up[:, 0], up[:, 2], -up[:, 1]], -1), A(ring_c))

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print('Dreiecke Maus', len(ff), 'Loch', len(ring_f))
