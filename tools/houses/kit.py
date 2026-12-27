"""Modelliert die Bauteile der Häuser in Blender und schreibt public/houses/kit.bin.

Aufruf: python tools/houses/kit.py [--render bild.png [--only teil,teil]]   (braucht bpy 5.3, siehe docs/haeuser.md)

Alle Maße in Metern. Ein Bauteil liegt so, wie man es von außen an der Wand sieht:
x nach rechts, y nach oben, z aus der Wand heraus. Fenster und Türen haben ihren Ursprung unten
in der Mitte, z = 0 ist die Außenkante des Rahmens.

Größen passen sich beim Einbau an, ohne die Profile zu verzerren: Mit stretch 'slice' wandern
alle Punkte jenseits der Mitte um die halbe Differenz nach außen, mit 'scale' wird gestreckt.
Material heißt '<Texturebene>:<Rolle>'; die Farbe einer Rolle bestimmt das Haus.
"""
import argparse
import json
import math
import os
import struct

import bpy  # zuerst: erst danach gibt es bmesh und mathutils
import bmesh
from mathutils import Matrix, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'houses', 'kit.bin')
PARTS: dict[str, dict] = {}


class Part:
    """Sammelt Körper. fine=True fehlt in der vereinfachten Fassung."""

    def __init__(self, name, size, stretch=('slice', 'slice')):
        self.name, self.size, self.stretch = name, size, stretch
        self.solids = []
        PARTS[name] = self

    def add(self, make, mat, fine=False, grain=None):
        self.solids.append((make, mat, fine, grain))
        return self

    def box(self, x0, x1, y0, y1, z0, z1, mat, bevel=0.004, fine=False, rot=None, grain=None):
        """rot = (Achse, Grad, Drehpunkt)"""
        def make(simple):
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1)
            size = Vector((x1 - x0, y1 - y0, z1 - z0))
            mid = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
            for v in bm.verts:
                v.co = Vector(v.co[i] * size[i] for i in range(3)) + mid
            main = {}
            b = 0 if simple else min(bevel, min(size) * 0.45)
            if b > 0.0004:
                bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=1, affect='EDGES', profile=0.5)
            bm.normal_update()
            # Die Fase übernimmt die Normalen der großen Flächen und wirkt dadurch rund.
            for f in bm.faces:
                if max(abs(c) for c in f.normal) > 0.999:
                    for v in f.verts:
                        main[v.index] = f.normal.copy()
            smooth = main if b > 0.0004 else None
            return bm, smooth, turn(rot)
        return self.add(make, mat, fine, grain or 'xyz'[max(range(3), key=lambda i: (x1 - x0, y1 - y0, z1 - z0)[i])])

    def tube(self, points, radius, mat, sides=10, fine=False, closed_ends=True, simple_sides=5):
        def make(simple):
            return sweep([Vector(p) for p in points], ring(radius, simple_sides if simple else sides), closed_ends), 'angle', None
        return self.add(make, mat, fine)

    def profile(self, points, x0, x1, mat, fine=False, closed=True, angle=35, simple_points=None, bevel=0):
        """Zieht einen Umriss (z, y) entlang x."""
        def make(simple):
            bm = bmesh.new()
            outline = simple_points if simple and simple_points else points
            a = [bm.verts.new((x0, y, z)) for z, y in outline]
            b = [bm.verts.new((x1, y, z)) for z, y in outline]
            n = len(outline)
            for i in range(n if closed else n - 1):
                j = (i + 1) % n
                bm.faces.new((a[i], a[j], b[j], b[i]))
            if closed:
                bm.faces.new(a[::-1])
                bm.faces.new(b)
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
                if bevel and not simple:
                    ends = [e for e in bm.edges if abs(e.verts[0].co.x - e.verts[1].co.x) < 1e-6]
                    bmesh.ops.bevel(bm, geom=ends, offset=bevel, segments=1, affect='EDGES', profile=0.5)
            return bm, 'angle', None
        return self.add(make, mat, fine, 'x')

    def lathe(self, points, mat, axis='y', at=(0, 0, 0), sides=16, fine=False, rot=None):
        """Dreht einen Umriss (Radius, Höhe) um eine Achse."""
        def make(simple):
            n = 8 if simple else sides
            bm = bmesh.new()
            rings = [[bm.verts.new((r * math.cos(2 * math.pi * k / n), h, r * math.sin(2 * math.pi * k / n)))
                      for k in range(n)] for r, h in points]
            for lo, hi in zip(rings, rings[1:]):
                for k in range(n):
                    bm.faces.new((lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]))
            bm.faces.new(rings[0])
            bm.faces.new(rings[-1][::-1])
            bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            m = {'y': Matrix(), 'z': Matrix.Rotation(math.pi / 2, 4, 'X'), 'x': Matrix.Rotation(-math.pi / 2, 4, 'Z')}[axis]
            m = Matrix.Translation(at) @ m
            return bm, 'angle', (turn(rot) or Matrix()) @ m
        return self.add(make, mat, fine)

    def quad(self, x0, x1, y0, y1, z, mat):
        def make(_simple):
            bm = bmesh.new()
            bm.faces.new([bm.verts.new(p) for p in ((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z))])
            return bm, None, None
        return self.add(make, mat, False, 'y')


def turn(rot):
    if not rot:
        return None
    axis, degrees, pivot = rot
    return Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(degrees), 4, axis) @ Matrix.Translation([-c for c in pivot])


def ring(radius, sides):
    return [(radius * math.cos(2 * math.pi * k / sides), radius * math.sin(2 * math.pi * k / sides)) for k in range(sides)]


def sweep(path, outline, caps):
    bm = bmesh.new()
    rings = []
    side = None
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        ref = side.cross(t) if side else (Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((0, 1, 0)))
        side = t.cross(ref).normalized()
        up = side.cross(t)
        rings.append([bm.verts.new(p + side * a + up * b) for a, b in outline])
        side = side
    n = len(outline)
    for lo, hi in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]))
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


# ---------------------------------------------------------------- Fenster

FRAME, SASH = 0.052, 0.058


def sash(part, x0, x1, y0, y1, mat, z=0.012, bars=()):
    """Flügel mit aufschlagendem Profil, Glasleiste und Scheibe. bars: Sprossen (Achse, Anteil)."""
    w, front, back = SASH, z, z - 0.06
    part.box(x0, x1, y0, y0 + w, back, front, mat, 0.006)
    part.box(x0, x1, y1 - w, y1, back, front, mat, 0.006)
    part.box(x0, x0 + w, y0 + w, y1 - w, back, front, mat, 0.006)
    part.box(x1 - w, x1, y0 + w, y1 - w, back, front, mat, 0.006)
    gx0, gx1, gy0, gy1 = x0 + w, x1 - w, y0 + w, y1 - w
    lip, zl = 0.012, front - 0.012
    for box in ((gx0, gx1, gy0, gy0 + lip), (gx0, gx1, gy1 - lip, gy1), (gx0, gx0 + lip, gy0 + lip, gy1 - lip), (gx1 - lip, gx1, gy0 + lip, gy1 - lip)):
        part.box(*box, back, zl, mat, 0.004, fine=True)
    part.quad(gx0, gx1, gy0, gy1, front - 0.03, 'glass:glass')
    for axis, at in bars:
        if axis == 'x':
            c = gx0 + (gx1 - gx0) * at
            part.box(c - 0.013, c + 0.013, gy0, gy1, front - 0.034, front - 0.006, mat, 0.005)
        else:
            c = gy0 + (gy1 - gy0) * at
            part.box(gx0, gx1, c - 0.013, c + 0.013, front - 0.034, front - 0.007, mat, 0.005)


def outer_frame(part, w, h, mat, bottom=True):
    f, z0 = FRAME, -0.07
    part.box(-w / 2, w / 2, h - f, h, z0, 0, mat, 0.004)
    if bottom:
        part.box(-w / 2, w / 2, 0, f, z0, 0, mat, 0.004)
        part.box(-w / 2 + f, w / 2 - f, f - 0.012, f + 0.004, 0, 0.022, mat, 0.004, fine=True)  # Regenschiene
    low = f if bottom else 0
    part.box(-w / 2, -w / 2 + f, low, h - f, z0, 0, mat, 0.004)
    part.box(w / 2 - f, w / 2, low, h - f, z0, 0, mat, 0.004)


def window(name, w, h, sashes, bars=(), wood=False):
    part = Part(name, (w, h))
    mat = 'timber:frame' if wood else 'plain:frame'
    outer_frame(part, w, h, mat)
    lap = 0.012
    x0, x1, y0, y1 = -w / 2 + FRAME - lap, w / 2 - FRAME + lap, FRAME - lap + 0.01, h - FRAME + lap
    if sashes == 1:
        sash(part, x0, x1, y0, y1, mat, bars=bars)
    elif sashes == 2:
        sash(part, x0, 0.004, y0, y1, mat, bars=bars)
        sash(part, 0.006, x1, y0, y1, mat, bars=bars)
        part.box(-0.018, 0.026, y0 + 0.01, y1 - 0.01, 0.008, 0.022, mat, 0.006)  # Stulpleiste
    for x in (x0 + 0.004, x1 - 0.004)[: 1 if sashes == 1 else 2]:
        for y in (0.16, h - 0.16):
            part.lathe([(0.007, y - 0.035), (0.0085, y - 0.03), (0.0085, y + 0.03), (0.007, y + 0.035)], 'plain:frame',
                       at=(x, 0, 0.014), sides=8, fine=True)
    return part


window('window1', 0.9, 1.2, 1)
window('window2', 1.4, 1.2, 2)
window('windowBars1', 0.7, 1.1, 1, bars=(('y', 0.5),), wood=True)
window('windowBars2', 1.1, 1.2, 2, bars=(('y', 0.36), ('y', 0.68)), wood=True)

# Festes Feld neben einem Flügel, 80er bis heute
def window_fixed():
    part = Part('windowFixed', (1.7, 1.2))
    w, h, mat, lap = 1.7, 1.2, 'plain:frame', 0.012
    outer_frame(part, w, h, mat)
    x0, x1, y0, y1 = -w / 2 + FRAME - lap, w / 2 - FRAME + lap, FRAME - lap + 0.01, h - FRAME + lap
    post = 0.3
    part.box(post - 0.03, post + 0.03, FRAME, h - FRAME, -0.07, 0, mat, 0.004)
    part.quad(x0 + 0.02, post - 0.03, y0 + 0.012, y1 - 0.012, -0.03, 'glass:glass')
    for q in ((x0 + 0.012, post - 0.03, y0, y0 + 0.02), (x0 + 0.012, post - 0.03, y1 - 0.02, y1), (x0 + 0.012, x0 + 0.032, y0 + 0.02, y1 - 0.02), (post - 0.05, post - 0.03, y0 + 0.02, y1 - 0.02)):
        part.box(*q, -0.05, -0.014, mat, 0.004, fine=True)
    sash(part, post + 0.018, x1, y0, y1, mat)


# Oberlicht über zwei Flügeln, Siedlerhaus und 60er Jahre
def window_transom():
    part = Part('windowTransom', (1.15, 1.35))
    w, h, mat, lap = 1.15, 1.35, 'timber:frame', 0.012
    outer_frame(part, w, h, mat)
    x0, x1, y0, y1 = -w / 2 + FRAME - lap, w / 2 - FRAME + lap, FRAME - lap + 0.01, h - FRAME + lap
    cross = 0.92
    part.box(-w / 2 + FRAME, w / 2 - FRAME, cross - 0.032, cross + 0.032, -0.07, 0.014, mat, 0.008)
    sash(part, x0, 0.004, y0, cross - 0.02, mat)
    sash(part, 0.006, x1, y0, cross - 0.02, mat)
    part.box(-0.018, 0.026, y0 + 0.01, cross - 0.035, 0.008, 0.022, mat, 0.006)
    sash(part, x0, x1, cross + 0.02, y1, mat)


window_fixed()
window_transom()
# Kreuzsprossen, Kunststoff, 90er Jahre
window('windowCross', 1.2, 1.25, 2, bars=(('x', 0.5), ('y', 0.62)))

sill = Part('sillMetal', (1.0, 0.05))
sill.profile([(-0.14, 0.02), (0.045, 0.0), (0.05, -0.035), (0.047, -0.035), (0.042, -0.003), (-0.14, 0.017)], -0.5, 0.5, 'plain:sill')
for s in (-1, 1):
    sill.box(s * 0.5 - 0.004, s * 0.5 + 0.004, -0.004, 0.03, -0.1, 0.047, 'plain:sill', 0.002, fine=True)
stone = Part('sillStone', (1.0, 0.06))
stone.profile([(-0.14, 0.02), (0.05, 0.0), (0.05, -0.045), (0.035, -0.045), (0.035, -0.038), (-0.14, -0.038)], -0.5, 0.5, 'concrete:stone')

# Rollladen: Kasten mit abgeschrägter Front, Lamelle, Endstab, Führungsschiene
box = Part('shutterBox', (1.0, 0.16))
box.profile([(-0.1, 0.0), (0.028, 0.0), (0.045, 0.02), (0.045, 0.1), (0.0, 0.16), (-0.1, 0.16)], -0.5, 0.5, 'plain:shutterBox')
for s in (-1, 1):
    box.box(s * 0.5 - 0.004, s * 0.5 + 0.004, -0.002, 0.161, -0.1, 0.046, 'plain:shutterBox', 0.002, fine=True)
slat = Part('slat', (1.0, 0.05))
slat.profile([(-0.002, 0.05), (0.0, 0.045), (0.006, 0.036), (0.0085, 0.02), (0.006, 0.006), (0.0, 0.0)], -0.5, 0.5, 'plain:shutter', closed=False,
             simple_points=[(-0.002, 0.05), (0.0085, 0.022), (0.0, 0.0)])
bar = Part('slatEnd', (1.0, 0.055))
bar.box(-0.5, 0.5, 0, 0.055, -0.008, 0.01, 'plain:shutter', 0.004)
guide = Part('guideRail', (0.05, 1.0))
guide.box(-0.025, 0.025, 0, 1.0, -0.02, 0.026, 'plain:frame', 0.004)

# Klappladen mit Lamellen
leaf = Part('blind', (0.5, 1.2), ('slice', 'scale'))
leaf.box(-0.25, -0.195, 0, 1.2, 0, 0.03, 'timber:accent', 0.004)
leaf.box(0.195, 0.25, 0, 1.2, 0, 0.03, 'timber:accent', 0.004)
for y0, y1 in ((0, 0.075), (0.57, 0.64), (1.125, 1.2)):
    leaf.box(-0.195, 0.195, y0, y1, 0.002, 0.028, 'timber:accent', 0.004)
for lo, hi in ((0.085, 0.565), (0.65, 1.12)):
    count = 13
    for i in range(count):
        y = lo + (hi - lo) * (i + 0.5) / count
        leaf.box(-0.197, 0.197, y - 0.021, y + 0.021, 0.011, 0.018, 'timber:accent', 0, fine=True, rot=('X', -38, (0, y, 0.015)))
    leaf.box(-0.197, 0.197, lo - 0.012, hi + 0.008, 0.008, 0.02, 'timber:accent', fine='simple', grain='x')
for y in (0.12, 1.08):
    leaf.box(-0.29, -0.02, y - 0.012, y + 0.012, 0.028, 0.033, 'plain:iron', 0.001, fine=True)
    leaf.lathe([(0.009, y - 0.025), (0.009, y + 0.025)], 'plain:iron', at=(-0.262, 0, 0.022), sides=8, fine=True)
boardLeaf = Part('blindBoards', (0.5, 1.2), ('slice', 'scale'))
for i in range(4):
    x = -0.25 + i * 0.125
    boardLeaf.box(x + 0.001, x + 0.124, 0, 1.2, 0, 0.022, 'timber:accent', 0.004)
for y in (0.17, 0.95):
    boardLeaf.box(-0.23, 0.23, y, y + 0.08, 0.022, 0.042, 'timber:accent', 0.004)

# Klappladen mit zwei Füllungen
panelLeaf = Part('blindPanel', (0.5, 1.2), ('slice', 'scale'))
panelLeaf.box(-0.25, 0.25, 0, 1.2, 0.004, 0.02, 'timber:accent', 0.002)
for x0, x1 in ((-0.25, -0.18), (0.18, 0.25)):
    panelLeaf.box(x0, x1, 0, 1.2, 0, 0.032, 'timber:accent', 0.004)
for y0, y1 in ((0, 0.08), (0.7, 0.77), (1.12, 1.2)):
    panelLeaf.box(-0.18, 0.18, y0, y1, 0.002, 0.03, 'timber:accent', 0.004)
for y0, y1 in ((0.12, 0.66), (0.81, 1.08)):
    panelLeaf.box(-0.145, 0.145, y0, y1, 0.018, 0.027, 'timber:accent', 0.009, fine=True)

# Blumenkasten mit Geranien, ein Meter lang; Ursprung an der Oberkante der Fensterbank
flowers = Part('flowerBox', (1.0, 0.45), ('scale', 'none'))
flowers.profile([(0.0, 0.0), (0.15, 0.0), (0.175, 0.16), (-0.012, 0.16)], -0.48, 0.48, 'plain:flowerBox')
for s in (-1, 1):
    flowers.box(s * 0.4 - 0.012, s * 0.4 + 0.012, -0.012, 0.0, -0.09, 0.16, 'plain:iron', 0.002, fine=True)
import random as chance  # noqa: E402
sow = chance.Random(7)


def leaf(at, away, size):
    """Rundes Blatt aus vier Dreiecken, in der Mitte vertieft, von außen zu sehen."""
    n = (Vector(away).normalized() + Vector([sow.uniform(-0.55, 0.55) for _ in range(3)])).normalized()
    side = n.cross(Vector((0.3, 1, 0.1))).normalized()
    up = side.cross(n) * -1
    if side.cross(up).dot(n) < 0:
        side = -side
    turned = sow.uniform(0, math.pi)
    rim = [Vector(at) + (side * math.cos(turned + k * math.pi / 2.5) + up * math.sin(turned + k * math.pi / 2.5)) * size for k in range(5)]
    soft = (n + Vector(away).normalized() + Vector((0, 0.5, 0))).normalized()

    def make(_simple):
        bm = bmesh.new()
        middle = bm.verts.new(Vector(at) - n * size * 0.3)
        ends = [bm.verts.new(q) for q in rim]
        for k in range(5):
            bm.faces.new((middle, ends[k], ends[(k + 1) % 5]))
        return bm, {k: soft for k in range(6)}, None
    return make


def umbel(at, size):
    """Blütenball einer Geranie."""
    def make(simple):
        own = chance.Random(at[0])
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=size)
        for v in bm.verts:
            v.co *= own.uniform(0.75, 1.2)
            v.co.y *= 0.8
        return bm, None if not simple else 'angle', Matrix.Translation(at)
    return make


def mound(simple):
    """Dunkles Laub im Inneren, damit man nicht durch den Busch sieht."""
    own = chance.Random(3)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.47, v.co.y * 0.1, v.co.z * 0.085)) * own.uniform(0.85, 1.05)
        # vorn hängt das Laub über den Kasten
        if v.co.z > 0.02 and v.co.y < 0:
            v.co.y *= 1.9
            v.co.z += 0.045
    return bm, 'angle', Matrix.Translation((0, 0.17, 0.09))


flowers.add(mound, 'plain:leafDark')
for i in range(125):
    x, a = sow.uniform(-0.48, 0.48), sow.uniform(-0.75, 1.75)
    ends = 1 - 0.35 * (abs(x) / 0.48) ** 4
    lift = 0.105 * ends * sow.uniform(0.9, 1.35)
    out = (x * 0.5, math.cos(a), math.sin(a))
    drop = 0.085 if a > 1.25 else 0
    flowers.add(leaf((x, 0.17 + math.cos(a) * lift - drop * sow.random(), 0.09 + math.sin(a) * 0.12 * ends), out, sow.uniform(0.032, 0.046)), 'plain:leaf' if i % 3 else 'plain:leafDark', fine=i >= 22)
for i in range(18):
    x, a = -0.45 + 0.053 * i + sow.uniform(-0.015, 0.015), sow.uniform(-0.3, 1.6)
    flowers.add(umbel((x, 0.18 + math.cos(a) * 0.145, 0.09 + math.sin(a) * 0.155), sow.uniform(0.022, 0.034)), 'plain:bloom', fine=i % 3 != 0)

# Kassette einer eingerollten Markise über der Terrassentür
awning = Part('awning', (3.0, 0.2), ('slice', 'none'))
awning.profile([(0.0, 0.0), (0.12, -0.02), (0.17, 0.03), (0.17, 0.09), (0.12, 0.16), (0.0, 0.18)], -1.5, 1.5, 'plain:trim')
awning.box(-1.47, 1.47, -0.05, -0.02, 0.1, 0.15, 'plain:trim', 0.004)
awning.box(-1.46, 1.46, -0.2, -0.05, 0.124, 0.128, 'plain:awning', 0)
awning.tube([(1.38, -0.02, 0.13), (1.38, -1.1, 0.1)], 0.007, 'plain:trim', 6, fine=True)

# ---------------------------------------------------------------- Haustüren, 1,05 x 2,1


def handle(part, x, y, z, bar=False):
    if bar:
        part.tube([(x, y - 0.42, z + 0.055), (x, y + 0.42, z + 0.055)], 0.014, 'plain:steel', 10)
        for dy in (-0.3, 0.3):
            part.tube([(x, y + dy, z - 0.002), (x, y + dy, z + 0.055)], 0.009, 'plain:steel', 8, fine=True)
        part.lathe([(0.026, 0), (0.024, 0.008)], 'plain:steel', 'z', (x, y - 0.02, z + 0.008), 12, fine=True)
        return
    part.box(x - 0.02, x + 0.02, y - 0.13, y + 0.1, z, z + 0.009, 'plain:steel', 0.003)
    part.tube([(x, y + 0.03, z), (x, y + 0.03, z + 0.045), (x + 0.012, y + 0.03, z + 0.055), (x + 0.12, y + 0.03, z + 0.055)],
              0.009, 'plain:steel', 8)
    part.lathe([(0.011, 0), (0.011, 0.006)], 'plain:iron', 'z', (x, y - 0.075, z + 0.012), 10, fine=True)


def door(name, w=1.05, h=2.1, wood=False):
    part = Part(name, (w, h))
    mat = 'timber:door' if wood else 'plain:door'
    f = 0.07
    part.box(-w / 2, w / 2, h - f, h, -0.07, 0, mat, 0.005)
    part.box(-w / 2, -w / 2 + f, 0, h - f, -0.07, 0, mat, 0.005)
    part.box(w / 2 - f, w / 2, 0, h - f, -0.07, 0, mat, 0.005)
    part.box(-w / 2 + f, w / 2 - f, 0, 0.02, -0.07, 0.01, 'plain:steel', 0.004)
    return part, mat, -w / 2 + f - 0.01, w / 2 - f + 0.01, 0.022, h - f + 0.01


# Glatt mit schmalen Glasfeldern und Stoßgriff
p, m, x0, x1, y0, y1 = door('doorModern')
# Dunkle Dichtung, davor das Blatt mit gefrästen Querfugen
p.box(x0, x1, y0, y1, -0.06, -0.004, 'plain:iron', 0)
cuts = [y0 + 0.006, 0.39, 0.75, 1.11, 1.47, 1.83, y1 - 0.016]
for lo, hi in zip(cuts, cuts[1:]):
    p.box(x0 + 0.016, x1 - 0.016, lo + 0.003, hi - 0.003, -0.01, 0.012, m, 0.003)
p.box(x0 + 0.03, x1 - 0.03, 0.035, 0.17, 0.0, 0.0145, 'plain:steel', 0.002)
for y in (0.28, 1.05, 1.8):
    p.tube([(x1 - 0.004, y - 0.05, 0.012), (x1 - 0.004, y + 0.05, 0.012)], 0.011, m, 8, fine=True)
for i in range(4):
    y = 0.5 + i * 0.36
    p.box(0.1, 0.34, y - 0.02, y + 0.16, 0.012, 0.018, 'plain:steel', 0.003)
    p.quad(0.118, 0.322, y - 0.002, y + 0.142, 0.0188, 'glass:frosted')
handle(p, -0.36, 1.05, 0.012, bar=True)

# Kassetten, weiß, mit Bogenlicht ersetzt durch zwei Glasfelder
p, m, x0, x1, y0, y1 = door('doorPanel')
p.box(x0, x1, y0, y1, -0.06, 0.004, m, 0.005)
for cx in (-0.2, 0.2):
    for lo, hi, glass in ((0.2, 0.95, False), (1.1, 1.85, True)):
        a, b = cx - 0.15, cx + 0.15
        for q in ((a, b, lo, lo + 0.035), (a, b, hi - 0.035, hi), (a, a + 0.035, lo + 0.035, hi - 0.035), (b - 0.035, b, lo + 0.035, hi - 0.035)):
            p.box(*q, 0.0, 0.02, m, 0.007)
        if glass:
            p.quad(a + 0.035, b - 0.035, lo + 0.035, hi - 0.035, 0.0055, 'glass:frosted')
        else:
            p.box(a + 0.06, b - 0.06, lo + 0.06, hi - 0.06, 0, 0.016, m, 0.012)
handle(p, 0.4, 1.02, 0.004)

# Holz mit senkrechten Brettern und Glasausschnitt, 60er und 70er Jahre
p, m, x0, x1, y0, y1 = door('doorWood', wood=True)
p.box(x0, x1, y0, y1, -0.06, 0.0, m, 0.004)
for i in range(8):
    a = x0 + 0.1 + (x1 - x0 - 0.2) * i / 8
    b = x0 + 0.1 + (x1 - x0 - 0.2) * (i + 1) / 8
    p.box(a + 0.001, b - 0.001, y0 + 0.09, 1.0, 0, 0.014, m, 0.004)
for q in ((x0, x1, y0, y0 + 0.09), (x0 + 0.1, x1 - 0.1, 1.0, 1.1), (x0, x1, y1 - 0.1, y1), (x0, x0 + 0.1, y0 + 0.09, y1 - 0.1), (x1 - 0.1, x1, y0 + 0.09, y1 - 0.1)):
    p.box(*q, 0, 0.02, m, 0.005)
p.quad(x0 + 0.1, x1 - 0.1, 1.1, y1 - 0.1, 0.003, 'glass:frosted')
for i in (1, 2):
    c = x0 + 0.1 + (x1 - x0 - 0.2) * i / 3
    p.box(c - 0.014, c + 0.014, 1.1, y1 - 0.1, 0.002, 0.018, m, 0.004)
handle(p, 0.4, 1.05, 0.02)

# Aluminium mit großer Strukturglasscheibe
p, m, x0, x1, y0, y1 = door('doorGlass')
for q in ((x0, x1, y0, y0 + 0.24), (x0, x1, y1 - 0.09, y1), (x0, x0 + 0.09, y0 + 0.24, y1 - 0.09), (x1 - 0.09, x1, y0 + 0.24, y1 - 0.09)):
    p.box(*q, -0.055, 0.008, m, 0.005)
p.quad(x0 + 0.09, x1 - 0.09, y0 + 0.24, y1 - 0.09, -0.02, 'glass:frosted')
p.box(x0 + 0.09, x1 - 0.09, 0.98, 1.03, -0.02, 0.002, m, 0.004)
handle(p, 0.42, 1.05, 0.008)

# Glatt, anthrazit gedacht, mit hohem Glasschlitz und waagrechten Nuten
p, m, x0, x1, y0, y1 = door('doorSlit')
for i in range(5):
    a, b = y0 + (y1 - y0) * i / 5, y0 + (y1 - y0) * (i + 1) / 5
    p.box(x0, 0.13, a + 0.003, b - 0.003, -0.06, 0.012, m, 0.004)
p.box(x0 + 0.004, x1 - 0.004, y0, y1, -0.058, 0.0, m, 0.002)
p.box(0.29, x1, y0, y1, -0.06, 0.012, m, 0.004)
for q in ((0.13, 0.29, y0, y0 + 0.16), (0.13, 0.29, y1 - 0.16, y1)):
    p.box(*q, -0.06, 0.012, m, 0.004)
p.quad(0.13, 0.29, y0 + 0.16, y1 - 0.16, 0.003, 'glass:frosted')
handle(p, -0.36, 1.05, 0.012, bar=True)

# Aluminium der 70er Jahre: schräge Rippen in der unteren Hälfte, oben Glas
p, m, x0, x1, y0, y1 = door('doorRibs')
for q in ((x0, x1, y0, y0 + 0.13), (x0 + 0.1, x1 - 0.1, 1.0, 1.09), (x0, x1, y1 - 0.1, y1), (x0, x0 + 0.1, y0 + 0.13, y1 - 0.1), (x1 - 0.1, x1, y0 + 0.13, y1 - 0.1)):
    p.box(*q, -0.055, 0.012, m, 0.005)
p.box(x0 + 0.09, x1 - 0.09, y0 + 0.12, 1.01, -0.05, -0.008, m, 0)
for i in range(11):
    y = y0 + 0.17 + i * (0.83 - 0.05) / 11
    p.box(x0 + 0.1, x1 - 0.1, y, y + 0.045, -0.01, 0.006, m, 0.006)
p.quad(x0 + 0.1, x1 - 0.1, 1.09, y1 - 0.1, -0.02, 'glass:frosted')
handle(p, 0.42, 1.05, 0.012)

# Landhaus: Rahmentür aus Holz mit Kassetten und drei kleinen Scheiben oben
p, m, x0, x1, y0, y1 = door('doorCottage', wood=True)
p.box(x0, x1, y0, y1, -0.06, 0.0, m, 0.004)
for q in ((x0, x1, y0, y0 + 0.16), (x0 + 0.11, x1 - 0.11, 0.86, 0.96), (x0 + 0.11, x1 - 0.11, 1.46, 1.55), (x0, x1, y1 - 0.1, y1), (x0, x0 + 0.11, y0 + 0.16, y1 - 0.1), (x1 - 0.11, x1, y0 + 0.16, y1 - 0.1), (-0.045, 0.045, y0 + 0.16, 0.86), (-0.045, 0.045, 0.96, 1.46)):
    p.box(*q, 0, 0.022, m, 0.006)
for a, b in ((x0 + 0.14, -0.075), (0.075, x1 - 0.14)):
    for lo, hi in ((y0 + 0.19, 0.83), (0.99, 1.43)):
        p.box(a, b, lo, hi, 0, 0.018, m, 0.014)
p.quad(x0 + 0.11, x1 - 0.11, 1.55, y1 - 0.1, 0.003, 'glass:frosted')
for i in (1, 2):
    c = x0 + 0.11 + (x1 - x0 - 0.22) * i / 3
    p.box(c - 0.016, c + 0.016, 1.55, y1 - 0.1, 0.0, 0.02, m, 0.004)
handle(p, 0.4, 1.05, 0.022)

# Blechtür für Garagen und Hallen
p, m, x0, x1, y0, y1 = door('doorSteel', 0.95, 2.0)
p.box(x0, x1, y0, y1, -0.05, 0.004, m, 0.004)
handle(p, 0.34, 1.0, 0.004)
p.box(-0.2, 0.2, 0.2, 0.3, 0.003, 0.008, m, 0.002, fine=True)

# Brettertür aus derselben Schalung wie die Wand: Die Fugen liegen dort, wo der Shader seine Bretter teilt
# (PLANK_EDGES in src/houses/material.ts, 1,6 m je Ebene), darum ist das Blatt nicht ganz mittig.
p = Part('doorBoards', (0.95, 1.95))
for q in ((-0.475, -0.368, 0, 1.95), (0.398, 0.475, 0, 1.95), (-0.368, 0.398, 1.875, 1.95)):
    p.box(*q, -0.07, 0.012, 'timber:lath', 0.006)
p.box(-0.368, 0.398, 0, 0.035, -0.07, 0.004, 'timber:lath', 0.006)
seams = [-0.3572, -0.1872, 0.0, 0.1968, 0.3872]
for i, (a, b) in enumerate(zip(seams, seams[1:])):
    # Alte Bretter schwinden und verziehen sich, keins steht genau wie das andere.
    p.box(a + 0.003, b - 0.003, 0.05 + 0.007 * ((i * 5) % 3), 1.86 - 0.004 * ((i * 3) % 4), -0.045, -0.012 + 0.0035 * ((i * 7) % 3), 'boards:plank', 0.004)
p.box(-0.357, 0.387, 0.06, 1.85, -0.055, -0.03, 'boards:plank', 0)
for y in (0.32, 1.58):
    # Langband: läuft zur Spitze zu, sitzt mit Kloben am Pfosten
    p.box(-0.39, -0.08, y - 0.021, y + 0.021, -0.006, 0.001, 'plain:strap', 0.002)
    p.box(-0.08, 0.2, y - 0.015, y + 0.015, -0.006, 0.001, 'plain:strap', 0.002)
    p.lathe([(0.022, 0), (0.022, 0.006), (0.004, 0.008)], 'plain:strap', 'z', (0.212, y, -0.006), 10)
    p.lathe([(0.011, y - 0.035), (0.011, y + 0.035)], 'plain:strap', at=(-0.395, 0, 0.012), sides=10)
    p.box(-0.46, -0.4, y - 0.03, y + 0.03, 0.011, 0.016, 'plain:strap', 0.002)
    for x in (-0.31, -0.15, 0.03, 0.15):
        p.lathe([(0.009, 0), (0.007, 0.005), (0.002, 0.007)], 'plain:strap', 'z', (x, y, 0.001), 8, fine=True)
# Bügelgriff, darunter Überfalle mit Vorhängeschloss
for y in (1.04, 1.2):
    p.box(0.283, 0.317, y - 0.022, y + 0.022, -0.006, 0.0, 'plain:strap', 0.002)
p.tube([(0.3, 1.04, -0.002), (0.3, 1.045, 0.034), (0.3, 1.07, 0.044), (0.3, 1.17, 0.044), (0.3, 1.195, 0.034), (0.3, 1.2, -0.002)], 0.007, 'plain:strap', 8)
p.box(0.2, 0.44, 0.925, 0.96, 0.0, 0.0165, 'plain:strap', 0.002)
p.tube([(0.402, 0.94, 0.016), (0.402, 0.94, 0.036), (0.424, 0.94, 0.036), (0.424, 0.94, 0.016)], 0.0035, 'plain:strap', 6, fine=True)
p.tube([(0.401, 0.895, 0.028), (0.401, 0.928, 0.028), (0.413, 0.938, 0.028), (0.425, 0.928, 0.028), (0.425, 0.895, 0.028)], 0.003, 'plain:zinc', 6, fine=True)
p.box(0.393, 0.433, 0.862, 0.9, 0.0185, 0.0375, 'plain:brass', 0.004)

# ---------------------------------------------------------------- Tore


def gate_frame(part, w, h, mat):
    part.box(-w / 2, -w / 2 + 0.07, 0, h, -0.06, 0, mat, 0.005)
    part.box(w / 2 - 0.07, w / 2, 0, h, -0.06, 0, mat, 0.005)
    part.box(-w / 2 + 0.07, w / 2 - 0.07, h - 0.09, h, -0.06, 0, mat, 0.005)


g = Part('gateSectional', (2.5, 2.1), ('slice', 'scale'))
gate_frame(g, 2.5, 2.1, 'plain:gate')
rows = 10
for i in range(rows):
    y0, y1 = 0.012 + i * 2.0 / rows, 0.012 + (i + 1) * 2.0 / rows
    seam = 0.006 if i % 2 else 0.002
    g.box(-1.18, 1.18, y0 + seam, y1 - 0.004, -0.06, -0.02, 'plain:gate', 0.012)
g.box(-1.18, 1.18, 0, 0.03, -0.055, -0.018, 'plain:rubber', 0.004)
g.box(-0.09, 0.09, 0.42, 0.45, -0.022, 0.012, 'plain:steel', 0.006)

# Sektionaltor mit Kassetten
g = Part('gateCassette', (2.5, 2.1), ('scale', 'scale'))
gate_frame(g, 2.5, 2.1, 'plain:gate')
for i in range(4):
    y0, y1 = 0.012 + i * 0.5, 0.012 + (i + 1) * 0.5
    g.box(-1.18, 1.18, y0 + 0.002, y1 - 0.003, -0.06, -0.028, 'plain:gate', 0.006)
    for k in range(4):
        a = -1.18 + 0.09 + k * 0.5725
        g.box(a, a + 0.46, y0 + 0.09, y1 - 0.09, -0.03, -0.017, 'plain:gate', 0.012)
g.box(-1.18, 1.18, 0, 0.03, -0.055, -0.018, 'plain:rubber', 0.004)

# Schwingtor mit Holz, Bretter im Fischgrat
g = Part('gateTilt', (2.4, 2.05), ('scale', 'scale'))
gate_frame(g, 2.4, 2.05, 'plain:trim')
g.box(-1.13, 1.13, 0.012, 1.96, -0.055, -0.03, 'timber:wood', 0)
for q in ((-1.13, 1.13, 0.012, 0.1), (-1.13, 1.13, 1.87, 1.96), (-1.13, -1.04, 0.1, 1.87), (1.04, 1.13, 0.1, 1.87), (-0.045, 0.045, 0.1, 1.87)):
    g.box(*q, -0.05, -0.008, 'timber:wood', 0.004)
for sx in (-1, 1):
    lo, hi = (0.045, 1.04) if sx > 0 else (-1.04, -0.045)
    for i in range(-9, 18):
        # Brett unter 45 Grad, oben und unten auf das Feld zugeschnitten
        c, rise = 0.1 + i * 0.115, hi - lo
        up = (0, rise) if sx > 0 else (rise, 0)
        shape = [(lo, c + up[0]), (hi, c + up[1]), (hi, c + up[1] + 0.107), (lo, c + up[0] + 0.107)]
        for edge, keep in ((0.1, 1), (1.87, -1)):
            cut = []
            for p0, p1 in zip(shape, shape[1:] + shape[:1]):
                in0, in1 = (p0[1] - edge) * keep >= 0, (p1[1] - edge) * keep >= 0
                if in0:
                    cut.append(p0)
                if in0 != in1:
                    t = (edge - p0[1]) / (p1[1] - p0[1])
                    cut.append((p0[0] + (p1[0] - p0[0]) * t, edge))
            shape = cut
        if len(shape) < 3 or abs(sum(q[0] * w[1] - w[0] * q[1] for q, w in zip(shape, shape[1:] + shape[:1]))) < 0.004:
            continue

        def board(_simple, shape=shape):
            bm = bmesh.new()
            bm.faces.new([bm.verts.new((x, y, -0.02)) for x, y in shape])
            return bm, None, None
        g.add(board, 'timber:wood', grain='x')
g.box(-0.05, 0.05, 0.86, 1.0, -0.01, 0.0, 'plain:iron', 0.004)

g = Part('gateSwing', (2.4, 2.05), ('scale', 'scale'))
gate_frame(g, 2.4, 2.05, 'plain:gate')
g.box(-1.13, 1.13, 0.012, 0.08, -0.05, -0.012, 'plain:gate', 0.005)
g.box(-1.13, 1.13, 1.89, 1.96, -0.05, -0.012, 'plain:gate', 0.005)
for i in range(18):
    a = -1.13 + 2.26 * i / 24
    g.box(a + 0.004, a + 2.26 / 24 - 0.012, 0.08, 1.89, -0.05, -0.018, 'plain:gate', 0.008)
g.box(-1.13, 1.13, 0.085, 1.885, -0.05, -0.032, 'plain:gate', 0)
g.box(-0.05, 0.05, 0.86, 1.0, -0.02, -0.008, 'plain:iron', 0.004)
g.lathe([(0.014, 0), (0.014, 0.03), (0.022, 0.034), (0.022, 0.044)], 'plain:iron', 'z', (0, 0.96, 0.03), 10)
g.box(-0.045, 0.045, 0.952, 0.968, 0.03, 0.042, 'plain:iron', 0.004)

g = Part('gateBarn', (3.0, 3.0), ('scale', 'scale'))
for leafSide in (-1, 1):
    for i in range(9):
        a = 0.01 + i * 1.48 / 9
        lo, hi = sorted((leafSide * a, leafSide * (a + 1.48 / 9 - 0.006)))
        g.box(lo, hi, 0.04 + 0.01 * ((i * 7) % 3), 2.96, -0.03, 0.0, 'boards:wood', 0.004)
    for y in (0.4, 2.45):
        lo, hi = sorted((leafSide * 0.05, leafSide * 1.45))
        g.box(lo, hi, y - 0.03, y + 0.03, 0, 0.008, 'plain:iron', 0.002)
        g.lathe([(0.02, y - 0.06), (0.02, y + 0.06)], 'plain:iron', at=(leafSide * 1.47, 0, 0.006), sides=8, fine=True)
g.box(-0.16, 0.16, 1.2, 1.27, 0, 0.03, 'timber:wood', 0.006)
g.box(-0.22, -0.16, 1.16, 1.31, 0, 0.045, 'plain:iron', 0.004, fine=True)
g.box(0.16, 0.22, 1.16, 1.31, 0, 0.045, 'plain:iron', 0.004, fine=True)

g = Part('gateSliding', (3.0, 3.0), ('scale', 'scale'))
for i in range(18):
    a = -1.5 + i * 3.0 / 18
    g.box(a + 0.003, a + 3.0 / 18 - 0.003, 0.05 + 0.008 * ((i * 5) % 3), 2.96, 0.03, 0.055, 'boards:wood', 0.004)
for y in (0.35, 1.5, 2.65):
    g.box(-1.48, 1.48, y - 0.06, y + 0.06, 0.004, 0.03, 'timber:wood', 0.004)
g.box(-1.75, 3.1, 3.03, 3.09, 0.02, 0.05, 'plain:iron', 0.004)
for x in (-1.0, 1.0):
    g.box(x - 0.025, x + 0.025, 2.7, 3.12, 0.055, 0.063, 'plain:iron', 0.002)
    g.lathe([(0.05, 0), (0.05, 0.02)], 'plain:iron', 'z', (x, 3.1, 0.075), 12, fine=True)
g.box(1.28, 1.32, 1.1, 1.4, 0.055, 0.085, 'plain:iron', 0.006)

g = Part('gateRoller', (3.5, 3.5), ('scale', 'scale'))
gate_frame(g, 3.5, 3.5, 'plain:trim')
for i in range(34):
    y = 0.02 + i * 0.1
    g.box(-1.67, 1.67, y, y + 0.097, -0.05, -0.02, 'plain:gate', 0.012)
g.box(-1.67, 1.67, 0, 0.05, -0.05, -0.012, 'plain:rubber', 0.006)

# ---------------------------------------------------------------- Dach

R = 0.0625
arc = [(-R + R * (1 - math.cos(t)), -R * math.sin(t)) for t in [math.pi * k / 10 for k in range(11)]]
inner = [(z * 0.94, y * 0.94 + 0.001) for z, y in arc[::-1]]
g = Part('gutter', (1.0, 0.07))
coarse = [arc[i] for i in (0, 3, 5, 7, 10)]
g.profile(arc[::-1], -0.5, 0.5, 'plain:zinc', closed=False, simple_points=coarse[::-1])
g.profile(inner[::-1], -0.5, 0.5, 'plain:zinc', closed=False, simple_points=[(z * 0.94, y * 0.94 + 0.001) for z, y in coarse])
g.tube([(-0.5, 0, R + 0.003), (0.5, 0, R + 0.003)], 0.009, 'plain:zinc', 8, fine=True)
for s in (-1, 1):
    g.profile(arc, s * 0.5 - 0.002, s * 0.5 + 0.002, 'plain:zinc')
g = Part('gutterBracket', (0.03, 0.08), ('none', 'none'))
hook = [(z * 1.07, y * 1.07) for z, y in arc]
g.profile(hook + [(z * 1.12, y * 1.12 - 0.002) for z, y in arc[::-1]], -0.013, 0.013, 'plain:zinc',
          simple_points=[(z * 1.07, y * 1.07) for z, y in coarse] + [(z * 1.12, y * 1.12 - 0.002) for z, y in coarse[::-1]])

g = Part('ridgeTile', (0.4, 0.12), ('none', 'none'))
for (a, b, r) in ((-0.2, 0.18, 0.105), (0.155, 0.2, 0.118)):
    cap = [(r * 1.1 * math.cos(t), r * math.sin(t) - 0.045) for t in [math.pi * k / 10 for k in range(11)]]
    g.profile(cap + [(z * 0.88, y * 0.88 - 0.004) for z, y in cap[::-1]], a, b, 'plain:tile',
              simple_points=[cap[0], cap[3], cap[5], cap[7], cap[10]])

# Ortgangziegel: x läuft die Schräge hinauf, z zeigt nach außen
g = Part('vergeTile', (0.34, 0.12), ('scale', 'none'))
g.box(-0.172, 0.172, -0.085, 0.03, -0.004, 0.014, 'plain:tile', 0.006, rot=('Z', -1.6, (0, 0, 0)))
g.box(-0.172, 0.172, 0.012, 0.034, -0.16, 0.012, 'plain:tile', 0.008, rot=('Z', -1.6, (0, 0, 0)))

# Schneefang: ein Meter Gitter, z = 0 ist die Dachfläche, y die Schräge hinauf
g = Part('snowGuard', (1.0, 0.2), ('scale', 'none'))
for z in (0.05, 0.1, 0.15, 0.2):
    g.box(-0.5, 0.5, -0.003, 0.003, z - 0.004, z + 0.004, 'plain:zinc', 0.002)
for i in range(4):
    x = -0.375 + i * 0.25
    g.box(x - 0.003, x + 0.003, -0.003, 0.003, 0.045, 0.205, 'plain:zinc', 0.001, fine=True)
g.box(-0.015, 0.015, -0.006, 0.006, 0.0, 0.21, 'plain:zinc', 0.002)
g.box(-0.015, 0.015, 0.0, 0.3, 0.002, 0.012, 'plain:zinc', 0.002)

g = Part('skylight', (0.78, 1.18))
w, h = 0.39, 0.59
for q in ((-w, w, -h, -h + 0.075), (-w, w, h - 0.11, h), (-w, -w + 0.07, -h + 0.075, h - 0.11), (w - 0.07, w, -h + 0.075, h - 0.11)):
    g.box(*q, -0.03, 0.095, 'plain:cladding', 0.01)
for q in ((-w - 0.12, w + 0.12, -h - 0.16, -h), (-w - 0.12, w + 0.12, h, h + 0.09), (-w - 0.12, -w, -h, h), (w, w + 0.12, -h, h)):
    g.box(*q, 0.01, 0.045, 'plain:cladding', 0.008)
g.quad(-w + 0.07, w - 0.07, -h + 0.075, h - 0.11, 0.085, 'glass:sky')

g = Part('solarModule', (1.04, 1.76))
# Rahmen 35 mm auf zwei Schienen, zwischen Modul und Ziegeln bleibt Luft
w, h = 0.52, 0.88
g.quad(-w + 0.02, w - 0.02, -h + 0.02, h - 0.02, 0.031, 'solar:solar')
for q in ((-w, w, -h, -h + 0.022), (-w, w, h - 0.022, h), (-w, -w + 0.022, -h + 0.022, h - 0.022), (w - 0.022, w, -h + 0.022, h - 0.022)):
    g.box(*q, 0, 0.036, 'plain:moduleFrame', 0.002)
g.box(-w, w, -h, h, -0.001, 0.002, 'plain:moduleFrame', 0)
for y in (-0.5, 0.5):
    g.box(-w - 0.01, w + 0.01, y - 0.02, y + 0.02, -0.045, -0.002, 'plain:zinc', 0.003)
    for x in (-w - 0.006, w + 0.006):
        g.box(x - 0.012, x + 0.012, y - 0.03, y + 0.03, 0.02, 0.04, 'plain:zinc', 0.002, fine=True)

g = Part('chimneyCap', (0.6, 0.1), ('none', 'none'))
g.box(-0.3, 0.3, 0, 0.07, -0.3, 0.3, 'concrete:stone', 0.012)
g.lathe([(0.1, 0.07), (0.1, 0.2), (0.085, 0.2), (0.085, 0.1)], 'plain:clay', sides=16)
g = Part('chimneyHood', (0.6, 0.3), ('none', 'none'))
g.box(-0.3, 0.3, 0, 0.05, -0.3, 0.3, 'concrete:stone', 0.01)
for sx in (-1, 1):
    for sz in (-1, 1):
        g.box(sx * 0.24 - 0.012, sx * 0.24 + 0.012, 0.05, 0.27, sz * 0.24 - 0.012, sz * 0.24 + 0.012, 'plain:zinc', 0.003)
g.profile([(-0.34, 0.26), (-0.17, 0.33), (0, 0.35), (0.17, 0.33), (0.34, 0.26), (0.34, 0.254), (0, 0.342), (-0.34, 0.254)], -0.33, 0.33, 'plain:zinc')
# Zwei Tonrohre auf einer Platte
g = Part('chimneyPots', (0.6, 0.45), ('none', 'none'))
g.box(-0.31, 0.31, 0, 0.06, -0.31, 0.31, 'concrete:stone', 0.012)
g.box(-0.27, 0.27, 0.06, 0.1, -0.27, 0.27, 'concrete:stone', 0.03)
for x, h in ((-0.13, 0.42), (0.13, 0.33)):
    g.lathe([(0.105, 0.08), (0.095, h - 0.06), (0.11, h - 0.05), (0.11, h), (0.085, h), (0.08, h - 0.2)], 'plain:clay', at=(x, 0, 0), sides=14)
# Edelstahlaufsatz mit Lamellen
g = Part('chimneyCowl', (0.6, 0.6), ('none', 'none'))
g.box(-0.3, 0.3, 0, 0.05, -0.3, 0.3, 'plain:cladding', 0.01)
g.lathe([(0.12, 0.05), (0.12, 0.2)], 'plain:steel', sides=16)
for k in range(5):
    y = 0.2 + k * 0.055
    g.lathe([(0.12, y + 0.045), (0.17, y), (0.165, y), (0.115, y + 0.045)], 'plain:steel', sides=16)
g.lathe([(0.18, 0.47), (0.17, 0.49), (0.02, 0.56)], 'plain:steel', sides=16)
g = Part('ventPipe', (0.12, 0.4), ('none', 'none'))
g.lathe([(0.055, -0.2), (0.055, 0.3), (0.075, 0.3), (0.075, 0.38), (0.03, 0.42)], 'plain:cladding', sides=14)
g = Part('fluePipe', (0.2, 1.0), ('none', 'slice'))
g.lathe([(0.09, -0.4), (0.09, 0.8), (0.1, 0.81), (0.1, 0.84), (0.07, 0.85)], 'plain:steel', sides=16)
g.lathe([(0.15, 0.94), (0.14, 0.955), (0.02, 1.0)], 'plain:steel', sides=16)
for k in range(3):
    a = 2 * math.pi * k / 3
    g.tube([(0.085 * math.cos(a), 0.82, 0.085 * math.sin(a)), (0.1 * math.cos(a), 0.95, 0.1 * math.sin(a))], 0.006, 'plain:steel', 6, fine=True)

# Schneefang aus Rundholz, zwei Meter; Lage wie snowGuard
g = Part('snowLog', (2.0, 0.2), ('scale', 'none'))
g.lathe([(0.055, -1.0), (0.06, -0.3), (0.055, 0.4), (0.058, 1.0)], 'timber:wood', 'x', (0, 0, 0.1), 10)
for x in (-0.6, 0.6):
    g.box(x - 0.015, x + 0.015, -0.09, -0.082, 0.0, 0.14, 'plain:zinc', 0.002)
    g.box(x - 0.015, x + 0.015, -0.09, 0.3, 0.002, 0.012, 'plain:zinc', 0.002)

# Laufrost des Kaminkehrers: x quer, y die Schräge hinauf
g = Part('roofStep', (0.8, 0.25), ('none', 'none'))
for i in range(6):
    y = -0.11 + i * 0.044
    g.box(-0.4, 0.4, y - 0.003, y + 0.003, 0.16, 0.185, 'plain:zinc', 0)
for x in (-0.4, 0.4):
    g.box(x - 0.003, x + 0.003, -0.12, 0.12, 0.155, 0.19, 'plain:zinc', 0.001)
for x in (-0.28, 0.28):
    g.box(x - 0.015, x + 0.015, -0.1, -0.09, 0.0, 0.16, 'plain:zinc', 0.002)
    g.tube([(x, 0.1, 0.16), (x, 0.22, 0.01)], 0.008, 'plain:zinc', 6)

# Fernsehantenne am Mast, die Stäbe liegen quer zu z
g = Part('antenna', (1.2, 2.4), ('none', 'none'))
g.lathe([(0.021, -0.4), (0.021, 2.3)], 'plain:zinc', sides=8)
g.tube([(0, 2.1, -0.55), (0, 2.1, 0.75)], 0.011, 'plain:zinc', 6)
for i in range(11):
    half = 0.3 - i * 0.017
    z = -0.4 + i * 0.11
    g.tube([(-half, 2.105, z), (half, 2.105, z)], 0.005, 'plain:zinc', 5, simple_sides=3)
for dy in (-0.16, -0.08, 0.08, 0.16):
    g.tube([(-0.28, 2.1 + dy, -0.52), (0.28, 2.1 + dy, -0.52)], 0.005, 'plain:zinc', 5, simple_sides=3)
g.tube([(-0.6, 1.7, 0.0), (0.6, 1.7, 0.0)], 0.008, 'plain:zinc', 5, simple_sides=3)
g.box(-0.04, 0.04, 1.66, 1.74, -0.03, 0.03, 'plain:iron', 0.004, fine=True)

g = Part('dish', (0.8, 0.9), ('none', 'none'))
g.tube([(0, 0, 0), (0, 0, 0.12), (0, 0.5, 0.12)], 0.02, 'plain:zinc', 10)
bowl = [(0.02 + 0.36 * t, 0.1 * t * t) for t in (0, 0.25, 0.5, 0.75, 1)]
g.lathe(bowl + [(r, h - 0.006) for r, h in bowl[::-1]], 'plain:dish', 'z', (0, 0.55, 0.2), 24, rot=('X', -30, (0, 0.55, 0.2)))
g.tube([(0, 0.24, 0.24), (0, 0.3, 0.52), (0, 0.42, 0.58)], 0.011, 'plain:zinc', 8)
g.lathe([(0.022, 0), (0.03, 0.03), (0.026, 0.1)], 'plain:dish', 'z', (0, 0.44, 0.5), 10)

# Dachständer der Stromleitung
g = Part('roofMast', (0.6, 2.2), ('none', 'none'))
g.lathe([(0.035, -0.5), (0.035, 2.0), (0.045, 2.0), (0.02, 2.06)], 'plain:zinc', sides=12)
for y in (1.45, 1.75):
    g.box(-0.3, 0.3, y - 0.02, y + 0.02, 0.03, 0.07, 'plain:zinc', 0.004)
    for x in (-0.25, 0.25):
        g.lathe([(0.012, y + 0.02), (0.03, y + 0.05), (0.022, y + 0.07), (0.032, y + 0.09), (0.02, y + 0.12)], 'plain:ceramic', at=(x, 0, 0.05), sides=10)

# Sparrenkopf: z zeigt nach außen, läuft unter dem Dach; Länge 1 m wird gestreckt
g = Part('rafter', (0.08, 0.14), ('scale', 'scale'))
g.profile([(0, 0), (0, -0.14), (-0.08, -0.14), (-1.0, -0.14), (-1.0, 0)], -0.04, 0.04, 'timber:wood')
g = Part('purlin', (0.12, 0.17), ('scale', 'scale'))
# Kopf mit Karnies: gerade Stirn, Absatz, Hohlkehle; Kanten gebrochen
g.profile([(0, 0), (0, -0.065), (-0.018, -0.075), (-0.03, -0.1), (-0.055, -0.125), (-0.09, -0.14), (-0.1, -0.17), (-1.0, -0.17), (-1.0, 0)], -0.06, 0.06, 'timber:wood', bevel=0.008,
          simple_points=[(0, 0), (0, -0.07), (-0.1, -0.17), (-1.0, -0.17), (-1.0, 0)])

# ---------------------------------------------------------------- Anbauteile an der Wand

g = Part('lantern', (0.16, 0.3), ('none', 'none'))
g.box(-0.04, 0.04, -0.06, 0.06, 0, 0.012, 'plain:iron', 0.004)
g.tube([(0, 0, 0.01), (0, 0.02, 0.08), (0, 0.1, 0.13), (0, 0.14, 0.13)], 0.008, 'plain:iron', 8)
g.lathe([(0.01, 0.15), (0.075, 0.09), (0.08, 0.08)], 'plain:iron', at=(0, 0, 0.13), sides=6)
g.lathe([(0.06, 0.08), (0.042, -0.07)], 'plain:lampGlass', at=(0, 0, 0.13), sides=6)
g.lathe([(0.046, -0.07), (0.046, -0.085), (0.01, -0.1)], 'plain:iron', at=(0, 0, 0.13), sides=6)
g = Part('lampRound', (0.26, 0.26), ('none', 'none'))
g.lathe([(0.13, 0), (0.13, 0.03), (0.115, 0.07), (0.07, 0.095), (0.0, 0.1)], 'plain:lampGlass', 'z', (0, 0, 0.0), 24, rot=('Y', 0, (0, 0, 0)))
g = Part('lampCube', (0.1, 0.2), ('none', 'none'))
g.box(-0.05, 0.05, -0.1, 0.1, 0, 0.1, 'plain:cladding', 0.004)
g.box(-0.036, 0.036, -0.103, -0.099, 0.014, 0.086, 'plain:lampGlass', 0.001)

g = Part('mailbox', (0.36, 0.36), ('none', 'none'))
g.box(-0.18, 0.18, -0.18, 0.13, 0, 0.1, 'plain:mailbox', 0.006)
g.profile([(-0.0, 0.18), (0.115, 0.13), (0.115, 0.118), (0.0, 0.13)], -0.188, 0.188, 'plain:mailbox')
g.box(-0.15, 0.15, 0.055, 0.085, 0.1, 0.106, 'plain:iron', 0.002)
g.lathe([(0.012, 0), (0.012, 0.006)], 'plain:steel', 'z', (0, -0.02, 0.106), 10, fine=True)
g.lathe([(0.045, -0.17), (0.045, 0.17)], 'plain:mailbox', 'x', (0, -0.225, 0.055), 14)
g = Part('bell', (0.08, 0.12), ('none', 'none'))
g.box(-0.04, 0.04, -0.06, 0.06, 0, 0.014, 'plain:steel', 0.004)
g.lathe([(0.012, 0), (0.012, 0.004)], 'plain:iron', 'z', (0, -0.01, 0.018), 12)

# Hausnummer: Schild und Ziffern, 1 m hoch gezeichnet und beim Einbau verkleinert. Ziffern liegen mittig auf x = 0.
g = Part('numberPlate', (0.2, 0.17), ('slice', 'slice'))
g.box(-0.1, 0.1, 0, 0.17, 0.004, 0.009, 'plain:numberPlate', 0.003)
for q in ((-0.092, 0.092, 0.007, 0.011), (-0.092, 0.092, 0.159, 0.163), (-0.092, -0.088, 0.011, 0.159), (0.088, 0.092, 0.011, 0.159)):
    g.box(*q, 0.008, 0.0098, 'plain:digit', 0, fine=True)
for x in (-0.078, 0.078):
    g.lathe([(0.004, 0), (0.003, 0.002)], 'plain:steel', 'z', (x, 0.085, 0.009), 8, fine=True)

DIGIT_FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dinish-digits.ttf')  # DINish Bold, nur die nötigen Zeichen


def glyph(char):
    curve = bpy.data.curves.new('glyph', 'FONT')
    curve.body, curve.font = char, bpy.data.fonts.load(DIGIT_FONT, check_existing=True)
    curve.resolution_u, curve.size = 3, 1
    ob = bpy.data.objects.new('glyph', curve)
    me = ob.to_mesh()
    points, faces = [v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons]
    ob.to_mesh_clear()
    bpy.data.objects.remove(ob)
    return points, faces


# Eine Schriftgröße für alle, damit ein kleines a kleiner bleibt als die Ziffer daneben.
CAP = max(p.y for p in glyph('1')[0])
for char in '0123456789abcdefgh':
    points, faces = glyph(char)
    x0, x1 = min(p.x for p in points), max(p.x for p in points)
    g = Part(f'digit{char}', (round((x1 - x0) / CAP, 4), 1.0), ('scale', 'scale'))

    def make(_simple, points=points, faces=faces, mid=(x0 + x1) / 2):
        bm = bmesh.new()
        front = [bm.verts.new(((p.x - mid) / CAP, p.y / CAP, 0.008)) for p in points]
        for f in faces:
            bm.faces.new([front[i] for i in f])
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bm.normal_update()
        for f in bm.faces:
            if f.normal.z < 0:
                f.normal_flip()
        rim = [(e.link_loops[0].vert, e.link_loops[0].link_loop_next.vert) for e in bm.edges if len(e.link_faces) == 1]
        for a, b in rim:
            low = [bm.verts.new((v.co.x, v.co.y, 0.0)) for v in (a, b)]
            bm.faces.new((b, a, low[0], low[1]))
        return bm, None, None
    g.add(make, 'plain:digit', fine=True)
g = Part('tap', (0.1, 0.12), ('none', 'none'))
g.tube([(0, 0, 0), (0, 0, 0.08), (0, -0.02, 0.1), (0, -0.05, 0.1)], 0.011, 'plain:brass', 8)
g.lathe([(0.03, 0.03), (0.03, 0.04)], 'plain:brass', at=(0, 0, 0.055), sides=10)
g = Part('meterBox', (0.4, 0.6), ('none', 'none'))
g.box(-0.2, 0.2, -0.3, 0.3, -0.01, 0.018, 'plain:trim', 0.004)
g.box(-0.18, 0.18, -0.28, 0.28, 0.018, 0.024, 'plain:trim', 0.003)
g.lathe([(0.012, 0), (0.012, 0.005)], 'plain:iron', 'z', (0.14, 0, 0.026), 10)
g = Part('ventGrille', (0.18, 0.18), ('none', 'none'))
g.box(-0.09, 0.09, -0.09, 0.09, 0, 0.006, 'plain:trim', 0.002)
for i in range(5):
    y = -0.06 + i * 0.03
    g.box(-0.075, 0.075, y - 0.009, y + 0.009, 0.006, 0.012, 'plain:trim', 0.002, rot=('X', 25, (0, y, 0.008)))
g = Part('pipeClamp', (0.12, 0.03), ('none', 'none'))
g.lathe([(0.0465, -0.012), (0.05, -0.012), (0.05, 0.012), (0.0465, 0.012)], 'plain:zinc', sides=12)
g.box(-0.008, 0.008, -0.008, 0.008, -0.11, -0.045, 'plain:zinc', 0.002)
g = Part('cellarGrille', (0.8, 0.45), ('scale', 'scale'))
for q in ((-0.4, 0.4, 0, 0.04), (-0.4, 0.4, 0.41, 0.45), (-0.4, -0.36, 0.04, 0.41), (0.36, 0.4, 0.04, 0.41)):
    g.box(*q, -0.03, 0, 'plain:trim', 0.004)
g.quad(-0.36, 0.36, 0.04, 0.41, -0.022, 'glass:frosted')
for i in range(1, 8):
    x = -0.36 + 0.72 * i / 8
    g.box(x - 0.005, x + 0.005, 0.04, 0.41, -0.014, -0.004, 'plain:trim', 0.002)

# Balkonbrett und Stäbe; Höhe 0,9
g = Part('railBoard', (0.14, 0.9), ('scale', 'scale'))
g.box(-0.063, 0.063, 0, 0.9, 0, 0.022, 'timber:balcony', 0.005)
g = Part('railBar', (0.12, 0.9), ('none', 'scale'))
g.lathe([(0.007, 0), (0.007, 0.9)], 'plain:railing', sides=8)

# Geschnitztes Balkonbrett: taillierte Silhouette
g = Part('railCarved', (0.19, 0.9), ('scale', 'scale'))


def carved(simple):
    """Umriss links und rechts gespiegelt, 22 mm stark, die Fugen werden zu Mustern."""
    side = [(0, 0.088), (0.1, 0.088), (0.17, 0.062), (0.25, 0.085), (0.36, 0.088), (0.44, 0.05), (0.52, 0.088), (0.66, 0.085), (0.74, 0.062), (0.8, 0.088), (0.9, 0.088)]
    if simple:
        side = [side[0], side[-1]]
    bm = bmesh.new()
    rows = [[bm.verts.new((x, y, z)) for x, z in ((-half, 0.022), (half, 0.022), (half, 0), (-half, 0))] for y, half in side]
    for lower, upper in zip(rows, rows[1:]):
        for k in range(4):
            bm.faces.new((lower[k], lower[(k + 1) % 4], upper[(k + 1) % 4], upper[k]))
    bm.faces.new(rows[-1])
    bm.faces.new(rows[0][::-1])
    return bm, None, None


g.add(carved, 'timber:wood', grain='y')
# Drei breite Bretter übereinander an Stahlpfosten, ein Meter
g = Part('railSlats', (1.0, 0.9), ('scale', 'none'))
for y in (0.02, 0.24, 0.46, 0.68):
    g.box(-0.5, 0.5, y, y + 0.17, 0.02, 0.044, 'timber:wood', 0.005)
g.box(-0.02, 0.02, -0.12, 0.88, -0.02, 0.02, 'plain:railing', 0.004)
# Satiniertes Glas zwischen Pfosten, ein Meter
g = Part('railGlass', (1.0, 0.9), ('slice', 'none'))
g.box(-0.46, 0.46, 0.06, 0.82, 0.0, 0.01, 'plain:canopyGlass', 0.002)
g.box(-0.52, -0.48, -0.12, 0.9, -0.015, 0.025, 'plain:steel', 0.004)
for y in (0.18, 0.66):
    g.box(-0.485, -0.43, y, y + 0.05, -0.008, 0.018, 'plain:steel', 0.004, fine=True)
    g.box(0.43, 0.485, y, y + 0.05, -0.008, 0.018, 'plain:steel', 0.004, fine=True)
# Vordächer: Rückwand z = 0
g = Part('canopyGlass', (1.6, 0.9), ('slice', 'none'))
g.box(-0.8, 0.8, 0.0, 0.012, 0.0, 0.9, 'plain:canopyGlass', 0.003, rot=('X', 6, (0, 0, 0)))
for x in (-0.6, 0.6):
    g.tube([(x, 0.42, 0.0), (x, -0.02, 0.78)], 0.009, 'plain:steel', 8)
    g.box(x - 0.02, x + 0.02, -0.035, 0.0, 0.0, 0.85, 'plain:steel', 0.004, rot=('X', 6, (0, 0, 0)))
    g.box(x - 0.03, x + 0.03, -0.08, 0.05, 0, 0.012, 'plain:steel', 0.004, fine=True)
g = Part('canopySlab', (1.8, 0.9), ('slice', 'none'))
g.box(-0.9, 0.9, 0.0, 0.14, 0.0, 0.95, 'plain:trim', 0.01)
g.box(-0.91, 0.91, 0.1, 0.16, -0.0, 0.965, 'plain:cladding', 0.006)
g = Part('canopyWood', (1.7, 1.0), ('slice', 'none'))
for x in (-0.68, 0.68):
    g.box(x - 0.04, x + 0.04, -0.78, -0.03, 0, 0.08, 'timber:wood', 0.008)
    g.box(x - 0.04, x + 0.04, -0.12, -0.03, 0.02, 0.98, 'timber:wood', 0.008, rot=('X', 14, (0, 0, 0)))
    g.box(x - 0.035, x + 0.035, -0.755, -0.685, 0.0, 0.7, 'timber:wood', 0.008, rot=('X', -44, (0, -0.72, 0.05)), grain='z')
g.box(-0.85, 0.85, -0.03, 0.0, 0.0, 1.08, 'boards:wood', 0.004, rot=('X', 14, (0, 0, 0)))

# Gewölbtes Vordach auf Stahlbögen
g = Part('canopyArch', (1.6, 0.9), ('slice', 'none'))
bow = [(0.95 * math.sin(math.radians(t)), 0.42 * math.cos(math.radians(t)) - 0.42) for t in range(0, 91, 15)]
g.profile([(z, y + 0.008) for z, y in bow] + [(z, y) for z, y in reversed(bow)], -0.8, 0.8, 'plain:canopyGlass', simple_points=[(z, y + 0.008) for z, y in bow[::3]] + [(z, y) for z, y in reversed(bow[::3])])
for x in (-0.79, 0.79):
    g.tube([(x, y - 0.012, z) for z, y in bow], 0.014, 'plain:railing', 8)
    g.tube([(x, -0.42, 0.0), (x, -0.42, 0.95)], 0.012, 'plain:railing', 8)
    g.tube([(x, -0.42, 0.5), (x, -0.08, 0.55)], 0.01, 'plain:railing', 6, fine=True)
    g.box(x - 0.025, x + 0.025, -0.46, 0.02, 0, 0.012, 'plain:railing', 0.004)
g.tube([(-0.8, -0.425, 0.95), (0.8, -0.425, 0.95)], 0.016, 'plain:railing', 8)
# Giebelvordach auf Bügen; die Ziegel legt house.ts darauf
g = Part('canopyGable', (2.0, 1.0), ('none', 'none'))
for x in (-0.82, 0.82):
    g.box(x - 0.05, x + 0.05, -0.75, 0.0, 0, 0.1, 'timber:wood', 0.008)
    g.box(x - 0.05, x + 0.05, -0.05, 0.05, 0.0, 0.96, 'timber:wood', 0.008)
    g.box(x - 0.04, x + 0.04, -0.72, -0.64, 0.05, 0.98, 'timber:wood', 0.008, rot=('X', -44, (0, -0.68, 0.08)), grain='z')
g.box(-0.88, 0.88, -0.055, 0.055, 0.95, 1.04, 'timber:wood', 0.008)
g.box(-0.04, 0.04, 0.05, 0.5, 0.96, 1.03, 'timber:wood', 0.008)
g.box(-0.08, 0.08, 0.33, 0.53, 1.095, 1.108, 'timber:wood', 0.004)
pitch = math.degrees(math.atan2(0.55, 0.95))
for s in (-1, 1):
    g.box(0 if s > 0 else -1.2, 1.2 if s > 0 else 0, 0.55, 0.575, 0.0, 1.14, 'boards:wood', 0.004, rot=('Z', -s * pitch, (0, 0.55, 0)), grain='z')
    g.box(0.02 if s > 0 else -1.18, 1.18 if s > 0 else -0.02, 0.43, 0.549, 1.05, 1.1, 'timber:wood', 0.006, rot=('Z', -s * pitch, (0, 0.55, 0)), grain='x')

# Dunkle Rückwand hinter allen Fugen, sonst sieht man durch sie in das leere Haus
for name, back in (('doorBoards', -0.075), ('gateSectional', -0.075), ('gateCassette', -0.075), ('gateBarn', -0.002), ('gateSliding', -0.002), ('gateRoller', -0.06)):
    w, h = PARTS[name].size
    PARTS[name].quad(-w / 2, w / 2, 0, h, back, 'plain:iron')


# ---------------------------------------------------------------- Ausgabe

def mesh_of(part, simple):
    """Ecken als (x, y, z, nx, ny, nz, u, v), nach Material getrennt, doppelte zusammengefasst."""
    groups: dict[str, tuple[dict, list]] = {}
    for make, mat, fine, grain in part.solids:
        if fine and (fine == 'simple') != simple:
            continue
        bm, shading, matrix = make(simple)
        bm.verts.index_update()
        bm.normal_update()
        rot = matrix.to_3x3() if matrix else None
        table, tris = groups.setdefault(mat, ({}, []))
        cos_limit = math.cos(math.radians(38))
        for tri in bm.calc_loop_triangles():
            out = []
            for loop in tri:
                n = loop.face.normal
                if isinstance(shading, dict):
                    n = shading.get(loop.vert.index, n)
                elif shading == 'angle':
                    total = Vector()
                    for f in loop.vert.link_faces:
                        if f.normal.dot(loop.face.normal) > cos_limit:
                            total += f.normal * f.calc_area()
                    n = total.normalized() if total.length > 1e-12 else n
                co = loop.vert.co
                flat = loop.face.normal
                axis = max(range(3), key=lambda i: abs(flat[i]))
                a, b = [(2, 1), (0, 2), (0, 1)][axis]
                u, v = co[a], co[b]
                if grain and 'xyz'[a] == grain:
                    u, v = v, u
                if matrix:
                    co, n = matrix @ co, (rot @ n).normalized()
                key = tuple(round(c, 5) for c in (*co, *n, u, v))
                out.append(table.setdefault(key, len(table)))
            tris.extend(out)
        bm.free()
    return groups


def export(path):
    """Kopf: Länge und JSON, danach je Bauteil float32-Ecken und uint16-Dreiecke."""
    blob, index = bytearray(), {}
    for name, part in PARTS.items():
        entry = {'size': part.size, 'stretch': part.stretch, 'lods': []}
        for simple in (False, True):
            groups = []
            for mat, (table, tris) in mesh_of(part, simple).items():
                layer, role = mat.split(':')
                verts = [c for key in table for c in key]
                start = len(blob)
                blob += struct.pack(f'<{len(verts)}f', *verts)
                faces = len(blob)
                blob += struct.pack(f'<{len(tris)}H', *tris)
                blob += b'\0' * (-len(blob) % 4)
                groups.append({'layer': layer, 'role': role, 'verts': [start, len(table)], 'tris': [faces, len(tris)]})
            entry['lods'].append(groups)
        index[name] = entry
        print(f"{name:14s}", [sum(g['tris'][1] // 3 for g in lod) for lod in entry['lods']])
    head = json.dumps(index, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<I', len(head)) + head + blob)
    print('kit.bin', os.path.getsize(path) // 1024, 'KB')


def render(path, only=None):
    """Übersicht aller Bauteile zur Sichtprüfung."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    colours = {'frame': (.9, .9, .88), 'glass': (.05, .07, .09), 'frosted': (.35, .4, .42), 'sky': (.05, .07, .1), 'accent': (.1, .22, .1),
               'wood': (.2, .11, .06), 'door': (.3, .16, .08), 'zinc': (.45, .47, .48), 'steel': (.6, .6, .6), 'iron': (.05, .05, .05),
               'leaf': (.1, .25, .05), 'leafDark': (.04, .1, .03), 'bloom': (.7, .03, .05), 'flowerBox': (.2, .1, .05), 'awning': (.6, .5, .3),
               'tile': (.45, .13, .06), 'gate': (.5, .52, .54), 'solar': (.02, .03, .08), 'balcony': (.22, .1, .05)}
    mats = {}
    x = y = row = 0.0
    for name, part in PARTS.items():
        if only and name not in only:
            continue
        verts_all = []
        for mat, (table, tris) in mesh_of(part, False).items():
            keys = list(table)
            me = bpy.data.meshes.new(name)
            me.from_pydata([(k[0], -k[2], k[1]) for k in keys], [], list({tuple(sorted(t)): t for t in (tris[i:i + 3] for i in range(0, len(tris), 3))}.values()))
            me.normals_split_custom_set_from_vertices([(k[3], -k[5], k[4]) for k in keys])
            role = mat.split(':')[1]
            if role not in mats:
                m = mats[role] = bpy.data.materials.new(role)
                b = m.node_tree.nodes['Principled BSDF']
                b.inputs['Base Color'].default_value = (*colours.get(role, (.6, .6, .6)), 1)
                b.inputs['Roughness'].default_value = 0.08 if role in ('glass', 'sky') else 0.45
            me.materials.append(mats[role])
            o = bpy.data.objects.new(name, me)
            scene.collection.objects.link(o)
            verts_all.append((o, keys))
        xs = [k[0] for _, ks in verts_all for k in ks]
        ys = [k[1] for _, ks in verts_all for k in ks]
        width, height = max(xs) - min(xs), max(ys) - min(ys)
        if x + width > (8 if only else 15):
            x, y, row = 0, y - row - 0.35, 0
        for o, _ in verts_all:
            o.location = (x - min(xs), 0, y - max(ys))
        x += width + 0.3
        row = max(row, height)
    low = y - row
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type, cam.data.ortho_scale = 'ORTHO', 9 if only else 17.5
    cam.location, cam.rotation_euler = ((4 if only else 7.5) + 6, -20, low / 2 + 7.2), (math.radians(71), 0, math.radians(16.7))
    scene.collection.objects.link(cam)
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle, sun.rotation_euler = 3.5, 0.02, (math.radians(50), 0, math.radians(-40))
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new('w')
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.5, .6, .75, 1)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples, scene.cycles.use_denoising = 8, True
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1120
    scene.view_settings.view_transform = 'AgX'
    scene.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--render')
    args.add_argument('--only', help='nur diese Bauteile zeichnen, mit Komma getrennt')
    options = args.parse_args()
    export(OUT)
    if options.render:
        render(options.render, options.only and options.only.split(','))
