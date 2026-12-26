"""Neuburger Straße 19a und Garage als Blender-Modell.

Aufruf: python tools/yard/house/build.py <Rohbau aus export.ts> <Ausgabeordner> [--blend datei.blend]
Schreibt house.glb und charts.json (für masks.py). Ursprung ist Spiel x -592, y 0, z -510,
Blender X = x + 592, Y = -(z + 510), Z = Höhe.

uv0: Meter, für die Kacheltextur. uv1: überlappungsfreier Atlas mit etwa 1 cm je Bildpunkt.
Materialien: putz, stein, ziegel, holz, lack, blech, glas, solar.
"""
import json
import math
import os
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Vector, geometry

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from noise import chips, fbm, noise, step  # noqa: E402

ATLAS = 4096
MARGIN = 5
DEPTH = 0.22
FOOT_OUT = 0.018
GROUND = 0.5
INTO_ROOF = 0.1
GRID = 0.125
TILE_W, TILE_V = 0.3, 0.34
rng = np.random.default_rng(1925)


def to_blender(p):
    p = np.asarray(p, float)
    return np.stack([p[..., 0] + 592, -(p[..., 2] + 510), p[..., 1]], -1)


def srgb(hex_color):
    return np.array([int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def linear(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ---------------------------------------------------------------- Atlas

class Charts:
    """Rechtecke in Metern, die sich den Atlas teilen."""

    def __init__(self):
        self.items = []

    def add(self, name, w, h, scale=1.0, **info):
        self.items.append({'name': name, 'w': w, 'h': h, 'scale': scale, **info})
        return len(self.items) - 1

    def pack(self):
        lo, hi = 40.0, 130.0
        for _ in range(18):
            mid = (lo + hi) / 2
            if self.place(mid):
                lo = mid
            else:
                hi = mid
        assert self.place(lo)
        self.density = lo

    def place(self, density):
        boxes = []
        for i, c in enumerate(self.items):
            w, h = [math.ceil(v * c['scale'] * density) + 2 * MARGIN for v in (c['w'], c['h'])]
            turn = h > w
            boxes.append((min(w, h), max(w, h), i, turn))
        # Skyline: immer an die tiefste Stelle, an die das Rechteck passt
        sky = [(0, 0, ATLAS)]
        for h, w, i, turn in sorted(boxes, reverse=True):
            best = None
            for k, (x, _, _) in enumerate(sky):
                if x + w > ATLAS:
                    continue
                y, reach, j = 0, x, k
                while reach < x + w:
                    y = max(y, sky[j][1])
                    reach += sky[j][2]
                    j += 1
                if y + h <= ATLAS and (best is None or (y, x) < best[:2]):
                    best = (y, x)
            if best is None:
                return False
            y, x = best
            new = [(x, y + h, w)]
            for sx, sy, sw in sky:
                if sx < x:
                    new.append((sx, sy, min(sw, x - sx)))
                if sx + sw > x + w:
                    start = max(sx, x + w)
                    new.append((start, sy, sx + sw - start))
            sky = sorted(new)
            self.items[i].update(x=x + MARGIN, y=y + MARGIN, turn=turn)
        return True

    def uv(self, index, u, v):
        c = self.items[index]
        k = c['scale'] * self.density
        a, b = np.asarray(u) * k, np.asarray(v) * k
        if c['turn']:
            a, b = b, a
        return np.stack([(c['x'] + a) / ATLAS, (c['y'] + b) / ATLAS], -1)


charts = Charts()


# ---------------------------------------------------------------- Netze sammeln

class Soup:
    """Dreiecke je Material: Punkte, uv0, uv1 (Karte, u, v) und Farbe je Ecke."""

    def __init__(self):
        self.parts = {}
        self.house = ''

    def add(self, material, points, uv0, chart, uv1, color, tris):
        """chart: eine Karte für alle Dreiecke. color: linear, (3,) oder (n, 3)."""
        points = np.asarray(points, float)
        color = np.broadcast_to(np.asarray(color, float), (len(points), 3))
        self.parts.setdefault(f'{self.house}-{material}', []).append((points, np.asarray(uv0, float), chart, np.asarray(uv1, float), color, np.asarray(tris, int)))


soup = Soup()


def grid_tris(rows, cols, flip=False):
    i = np.arange((rows - 1) * cols).reshape(rows - 1, cols)[:, :-1].ravel()
    a = np.stack([i, i + 1, i + cols + 1], 1)
    b = np.stack([i, i + cols + 1, i + cols], 1)
    t = np.concatenate([a, b])
    return t[:, ::-1] if flip else t


def spread(a, b, size):
    return np.linspace(a, b, max(1, math.ceil(abs(b - a) / size - 1e-6)) + 1)


# ---------------------------------------------------------------- Wände

def wall_limits(wall, a, b, us):
    """Unter- und Oberkante der Wand zwischen zwei Stützpunkten; steht sie auf einem Dach, folgt die Unterkante ihm."""
    mid, half = (a + b) / 2, 1e-4
    spans = []
    for polygon in wall['polygons']:
        for (au, ay), (bu, by) in zip(polygon, polygon[1:] + polygon[:1]):
            if min(au, bu) - half <= mid <= max(au, bu) + half and abs(bu - au) > 1e-6:
                k = (by - ay) / (bu - au)
                spans.append((ay + k * (mid - au), k))
    if not spans:
        return None
    (y0, k0), (y1, k1) = min(spans), max(spans)
    return y0 + k0 * (us - mid), y1 + k1 * (us - mid)


class Wall:
    def __init__(self, house, wall):
        self.house, self.wall = house, wall
        self.base = house['base']
        self.length = wall['length']
        self.foot = self.base + house['style']['baseHeight']
        chain = np.array(wall['chain'])
        self.chain = chain
        self.n = np.array([wall['n'][0], 0, wall['n'][1]])
        self.ends = [self.n, self.n]
        for other in house['walls']:
            m = np.array([other['n'][0], 0, other['n'][1]])
            for side, at, his in ((0, chain[0], other['chain'][-1]), (1, chain[-1], other['chain'][0])):
                if other is not wall and math.hypot(at[1] - his[1], at[2] - his[2]) < 0.02:
                    self.ends[side] = (self.n + m) / (1 + self.n @ m)

    def world(self, u, y, out):
        u, y, out = np.broadcast_arrays(*[np.asarray(v, float) for v in (u, y, out)])
        p = np.stack([np.interp(u, self.chain[:, 0], self.chain[:, k]) for k in (1, 2)], -1)
        n = np.broadcast_to(self.n, u.shape + (3,)).copy()
        n[u < 1e-4] = self.ends[0]
        n[u > self.length - 1e-4] = self.ends[1]
        return np.stack([p[..., 0], y, p[..., 1]], -1) + n * out[..., None]

    def out(self, u, y):
        """Unebenheit des Putzes und Vorsprung des Sockels."""
        p = self.world(u, y, np.zeros_like(u))
        calm = np.minimum(step(0, 0.35, u), step(0, 0.35, self.length - u))
        for h in self.wall['holes']:
            du = np.maximum(np.maximum(h['u0'] - u, u - h['u1']), 0)
            dy = np.maximum(np.maximum(h['y0'] - y, y - h['y1']), 0)
            calm = np.minimum(calm, step(0, 0.3, np.hypot(du, dy)))
        wavy = (noise(p, 1.5, 3) * 0.007 + noise(p, 0.45, 4) * 0.0028) * calm
        foot = FOOT_OUT * step(self.foot + 0.02, self.foot, y)
        chip = chips(p, y - self.foot)
        return wavy + foot - chip * np.where(y < self.foot + 0.005, 0.014, 0.007) * step(0, 0.05, np.minimum(u, self.length - u))


def build_wall(house, wall):
    w = Wall(house, wall)
    base, foot, length = w.base, w.foot, w.length
    holes = wall['holes']
    knots = sorted({0.0, length, *[c[0] for c in wall['chain']], *[p[0] for poly in wall['polygons'] for p in poly]})
    y_low = base - GROUND
    us, low, top = [], [], []
    for a, b in zip(knots, knots[1:]):
        if b - a < 1e-6:
            continue
        run = spread(a, b, GRID)
        limits = wall_limits(wall, a, b, run)
        if limits is None:
            # Schmale Lücke zwischen zwei amtlichen Flächen
            limits = (np.full_like(run, low[-1][-1]), np.full_like(run, top[-1][-1] - INTO_ROOF)) if top else (np.full_like(run, base), np.full_like(run, wall['top']))
            limits = (np.where(limits[0] < base, base, limits[0]), limits[1])
        us.append(run)
        low.append(np.where(limits[0] < base + 0.3, y_low, limits[0] - INTO_ROOF))
        top.append(limits[1] + INTO_ROOF)
    us, low, top = [np.concatenate(v) for v in (us, low, top)]
    # Doppelte Stützpunkte bleiben nur an Sprüngen stehen.
    keep = np.ones(len(us), bool)
    keep[1:] = ~((np.diff(us) < 1e-9) & (np.abs(np.diff(low)) < 1e-4) & (np.abs(np.diff(top)) < 1e-4))
    us, low, top = us[keep], low[keep], top[keep]

    def side(at):
        if low[at] > foot:
            return spread(low[at], top[at], GRID)[1:-1].tolist()
        return spread(y_low, foot, GRID / 2)[1:-1].tolist() + [foot, foot + 0.02] + spread(foot + 0.02, top[at], GRID)[1:-1].tolist()

    left, right = side(0), side(-1)
    steps = us + np.arange(len(us)) * 1e-9

    def within(points, margin):
        return (points[:, 1] < np.interp(points[:, 0], steps, top) - margin) & (points[:, 1] > np.interp(points[:, 0], steps, low) + margin)

    verts, edges = [], []

    def loop(points):
        start = len(verts)
        verts.extend(points)
        edges.extend((start + i, start + (i + 1) % len(points)) for i in range(len(points)))

    loop([(u, y) for u, y in zip(us, low)] + [(length, y) for y in right] + [(u, t) for u, t in zip(us[::-1], top[::-1])] + [(0.0, y) for y in left[::-1]])
    rings = []
    for h in holes:
        ub, yb = spread(h['u0'], h['u1'], GRID), [v for v in spread(h['y0'], h['y1'], GRID)]
        if h['y0'] < foot < h['y1']:
            yb = sorted([v for v in yb if abs(v - foot) > 0.04 and abs(v - foot - 0.02) > 0.03] + [foot, foot + 0.02])
        ring = [(u, h['y0']) for u in ub] + [(h['u1'], y) for y in yb[1:-1]] + [(u, h['y1']) for u in ub[::-1]] + [(h['u0'], y) for y in yb[1:-1][::-1]]
        loop(ring)
        rings.append(ring)

    # Die Sockelkante geht gerade durch, damit Putz und Sockel sauber aneinanderstoßen.
    for line in (foot, foot + 0.02):
        start = len(verts)
        verts.extend((u, line) for u in us)
        edges.extend((start + i, start + i + 1) for i in range(len(us) - 1))

    # Punkte im Inneren, am Sockel dichter
    gu, gy = np.meshgrid(np.arange(GRID / 2, length, GRID), np.arange(foot + GRID * 0.7, top.max(), GRID))
    fu, fy = np.meshgrid(np.arange(0.03, length, 0.06), np.concatenate([np.arange(base - 0.05, foot - 0.02, 0.05), [foot - 0.02, foot, foot + 0.02]]))
    inner = np.concatenate([np.stack([gu.ravel(), gy.ravel()], 1), np.stack([fu.ravel(), fy.ravel()], 1)])
    ok = within(inner, 0.05)
    ok &= (inner[:, 0] > 0.025) & (inner[:, 0] < length - 0.025)
    for h in holes:
        ok &= ~((inner[:, 0] > h['u0'] - 0.03) & (inner[:, 0] < h['u1'] + 0.03) & (inner[:, 1] > h['y0'] - 0.03) & (inner[:, 1] < h['y1'] + 0.03))
    points = [Vector(p) for p in verts] + [Vector(p) for p in inner[ok]]
    pts, _, faces, *_ = geometry.delaunay_2d_cdt(points, edges, [], 0, 1e-5)
    pts = np.array([tuple(p) for p in pts])
    tri = np.array([f for f in faces if len(f) == 3])
    mid = pts[tri].mean(1)
    keep = within(mid, 0)
    for h in holes:
        keep &= ~((mid[:, 0] > h['u0']) & (mid[:, 0] < h['u1']) & (mid[:, 1] > h['y0']) & (mid[:, 1] < h['y1']))
    tri, mid = tri[keep], mid[keep]
    a, b, c = (pts[tri[:, k]] for k in range(3))
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    tri[area < 0] = tri[area < 0][:, ::-1]
    tri, mid = tri[np.abs(area) > 1e-9], mid[np.abs(area) > 1e-9]

    u, y = pts[:, 0], pts[:, 1]
    world = w.world(u, y, w.out(u, y))
    chart = charts.add(f"{house['id'][-7:]}/wand", length, top.max() - base + 0.06, kind='wall', wear=house['style'].get('wear', 1), house=house['id'], n=w.n.tolist(), chain=wall['chain'], base=base, foot=foot,
                       holes=holes, tops=[steps.tolist(), top.tolist()], length=length)
    uv0 = np.stack([u, y - base], 1)
    uv1 = np.stack([u, np.maximum(y - base + 0.05, 0)], 1)
    plinth = mid[:, 1] < foot + 0.02
    soup.add('stein', world, uv0, chart, uv1, linear(srgb(house['style']['base'])), tri[plinth])
    soup.add('putz', world, uv0, chart, uv1, linear(srgb(house['style']['wall'])), tri[~plinth])

    # Leibungen: vom Rand der Öffnung nach innen
    for h, ring in zip(holes, rings):
        closed = np.array(ring + ring[:1])
        run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
        depths = [0, 0.05, 0.13, DEPTH + 0.01]
        # In der Laibung wird es nach innen dunkler, das feine Himmelslicht reicht dort nicht hin.
        shade = np.repeat([1, 0.86, 0.68, 0.5], len(closed))[:, None]
        front = w.out(closed[:, 0], closed[:, 1])
        p = np.concatenate([w.world(closed[:, 0], closed[:, 1], front if k == 0 else np.full(len(closed), -d)) for k, d in enumerate(depths)])
        strip = charts.add('leibung', run[-1], depths[-1], kind='reveal', perimeter=run[-1])
        uv = np.stack([np.tile(run, len(depths)), np.repeat(depths, len(closed))], 1)
        soup.add('putz', p, uv, strip, uv, linear(srgb(house['style']['wall'])) * shade, grid_tris(len(depths), len(closed)))


# ---------------------------------------------------------------- Dach

# Stützstellen je Ziegel, darunter die wenigen, die das Schattenmodell braucht
ROUGH = [0, 2, 3, 5, 7, 8, 10]
F = np.array([0, 0.08, 0.155, 0.345, 0.42, 0.5, 0.58, 0.655, 0.845, 0.92, 1.0])


def wave(f):
    d = np.abs(((f * 2 + 0.5) % 1) - 0.5) * 2
    return np.where(d < 0.62, np.sqrt(np.maximum(1 - (d / 0.62) ** 2, 0)) * 0.03, 0)


def fired(color, at, row):
    """Alterung in Bahnen und großen Flecken, dazu wenige ausgetauschte oder dunkle Ziegel."""
    pick = rng.random()
    tone = (0.7, 0.66, 0.68) if pick < 0.018 else (1.22, 1.12, 1.0) if pick > 0.975 else (1, 1, 1)
    drift = 1 + noise(at, 2.4, 51) * 0.13 + noise(at, 0.8, 52) * 0.05 + noise(np.array([row * 1.0, 0, 7.7]), 1.7, 53) * 0.05
    return np.clip(color * tone * (drift + (rng.random() - 0.5) * 0.09), 0, 1)


def build_tiles(raw, house, plane, number):
    e, s, n = (np.array(plane[k]) for k in 'esn')
    points = np.array([edge['a'] for edge in plane['edges']])
    origin = points[0] + [0, house['thickness'], 0]
    ou, ov = points[0] @ e, points[0] @ s
    outline = np.stack([points @ e, points @ s - plane['v0']], 1)
    # An der Traufe stehen die Ziegel vor.
    for i, edge in enumerate(plane['edges']):
        if edge['kind'] in ('eave', 'party'):
            outline[i, 1] -= 0.05
            outline[(i + 1) % len(outline), 1] -= 0.05
    u0, u1 = outline[:, 0].min(), outline[:, 0].max()
    v0, v1 = outline[:, 1].min(), outline[:, 1].max()
    chart = charts.add(f"{house['id'][-7:]}/dach", u1 - u0, v1 - v0 + 0.02, kind='roof', house=house['id'], number=number, u0=u0, v0=v0, e=e.tolist(), s=s.tolist(), n=n.tolist(),
                       origin=origin.tolist(), ou=ou, ov=ov - plane['v0'], outline=outline.tolist())
    color = linear(srgb(house['style']['roof']))

    def world(u, v, h):
        return origin + (u - ou)[..., None] * e + (v - ov + plane['v0'])[..., None] * s + h[..., None] * n

    def inside(u, v):
        hit = False
        for (ax, ay), (bx, by) in zip(outline, np.roll(outline, -1, 0)):
            if (ay > v) != (by > v) and u < (bx - ax) * (v - ay) / (by - ay) + ax:
                hit = not hit
        return hit

    # Schattenmodell: eine Platte unter den Ziegeln und je Ziegel eine einfache Schale, ein Drittel der Dreiecke.
    flat = [Vector((*q, 0)) for q in outline]
    fan = [tuple(reversed(t)) for t in geometry.tessellate_polygon([flat])]
    lid = world(outline[:, 0], outline[:, 1], np.full(len(outline), 0.012))
    floor = world(outline[:, 0], outline[:, 1], np.full(len(outline), -0.02))
    count = len(outline)
    sides = [t for i in range(count) for j in [(i + 1) % count] for t in ((i, j, count + j), (i, count + j, count + i))]
    slab = [*fan, *[tuple(count + k for k in reversed(t)) for t in fan], *sides]
    soup.add('schatten', np.concatenate([lid, floor]), np.zeros((2 * count, 2)), chart, np.zeros((2 * count, 2)), (0, 0, 0), slab)

    # Dunkle Unterdeckung: Durch die Fugen zwischen den Ziegeln schiene sonst der Himmel.
    under, deck = world(outline[:, 0], outline[:, 1], np.full(count, -0.004)), np.array(fan)
    if sum(np.cross(under[j] - under[i], under[k] - under[i]) @ n for i, j, k in deck) < 0:
        deck = deck[:, ::-1]
    loose(raw, 'blech', under, outline, linear(srgb('#2a211c')), deck)

    # Traufblech: schließt den Spalt zwischen Ziegeln und Rinne.
    for i, edge in enumerate(plane['edges']):
        if edge['kind'] == 'eave':
            (au, av), (bu, bv) = outline[i], outline[(i + 1) % count]
            us, vs = np.array([au, bu, bu, au]), np.array([av, bv, bv + 0.3, av + 0.3])
            q = np.concatenate([world(us, vs, np.full(4, h)) for h in (0.008, 0.004)])
            t = np.array([(0, 1, 2), (0, 2, 3)])
            if np.cross(q[1] - q[0], q[2] - q[0]) @ n < 0:
                t = t[:, ::-1]
            loose(raw, 'blech', q, np.concatenate([np.stack([us, vs], 1)] * 2), linear(srgb(house['style']['gutter'])), np.concatenate([t, t[:, ::-1] + 4]))

    waves = wave(F)
    # Der Dachstuhl hat sich gesetzt: Die Fläche hängt leicht durch.
    for row in range(int((v1 + 0.05) / TILE_V) + 1):
        for col in range(math.floor(u0 / TILE_W), math.ceil(u1 / TILE_W)):
            left, low = col * TILE_W, row * TILE_V - 0.05
            corners = [inside(left + p * TILE_W, low + q * TILE_V) for p in (0.03, 0.5, 0.97) for q in (0.04, 0.5, 0.96)]
            if not any(corners):
                continue
            lift = 0.024 + rng.random() * 0.009 + noise(np.array([left * 0.8, number, low * 0.8]), 1.7, 9) * 0.008
            twist, slip, skew = (rng.random(3) - 0.5) * (0.011, 0.018, 0.012)
            if rng.random() < 0.02:
                slip -= 0.02 * rng.random()
            nose = low + slip + (F - 0.5) * skew
            back = np.full_like(F, low + TILE_V + 0.045)
            h = waves + lift + (F - 0.5) * twist
            u = left + F * TILE_W + 0.0008 * (1 - 2 * F)
            stations = [(nose + 0.004, h - 0.022), (nose, h - 0.005), (nose + 0.007, h), (back, waves + 0.004 + (lift - 0.028) * 0.5)]
            p = np.concatenate([world(u, v, z) for v, z in stations])
            uv0 = np.concatenate([np.stack([u, v], 1) for v, _ in stations])
            t = [0, 0.015, 0.03, 1]
            cell = np.concatenate([np.stack([u - u0, np.full_like(u, low + k * TILE_V - v0)], 1) for k in t])
            tris = grid_tris(4, len(F))
            tone = fired(color, np.array([left, number * 9.0, low]), row)
            if all(corners):
                soup.add('ziegel', p, uv0, chart, cell, tone, tris)
                shell = np.concatenate([p[k * len(F):][ROUGH] for k in (0, 2, 3)])
                soup.add('schatten', shell, np.zeros((len(shell), 2)), chart, np.zeros((len(shell), 2)), (0, 0, 0), grid_tris(3, len(ROUGH)))
                continue
            # Am Rand geschnitten
            cuts = []
            for i, ((ax, ay), (bx, by)) in enumerate(zip(outline, np.roll(outline, -1, 0))):
                d = np.array([bx - ax, by - ay])
                size = np.hypot(*d)
                mid = np.array([left + TILE_W / 2, low + TILE_V / 2]) - (ax, ay)
                along, off = mid @ d / size, (mid[0] * d[1] - mid[1] * d[0]) / size
                if not -0.25 < along < size + 0.25 or abs(off) > 0.32:
                    continue
                outside = e * d[1] / size - s * d[0] / size
                if inside(*(np.array([(ax + bx) / 2, (ay + by) / 2]) + np.array([d[1], -d[0]]) / size * 0.01)):
                    outside = -outside
                cuts.append((i, world(np.array(ax), np.array(ay), np.array(0.0)), outside))
            # An einer einspringenden Ecke zählt, was vor einer der beiden Kanten liegt.
            versions = [[(co, no) for _, co, no in cuts]]
            for (i, co, no), (j, co2, no2) in [(x, y) for x in cuts for y in cuts if (x[0] + 1) % len(outline) == y[0]]:
                far = world(*np.roll(outline, -2, 0)[i], np.array(0.0))
                if (far - co) @ no > 0.01:
                    rest = [(c, n_) for k, c, n_ in cuts if k not in (i, j)]
                    versions = [rest + [(co, no)], rest + [(co, -no), (co2, no2)]]
            q, a, b = [], [], []
            for version in versions:
                bm = bmesh.new()
                l0, l1 = bm.loops.layers.uv.new('a'), bm.loops.layers.uv.new('b')
                bv = [bm.verts.new(x) for x in p]
                for tri in tris:
                    f = bm.faces.new([bv[k] for k in tri])
                    for lp, k in zip(f.loops, tri):
                        lp[l0].uv, lp[l1].uv = uv0[k], cell[k]
                for co, no in version:
                    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
                bmesh.ops.triangulate(bm, faces=bm.faces[:])
                for f in bm.faces:
                    for lp in f.loops:
                        q.append(tuple(lp.vert.co))
                        a.append(tuple(lp[l0].uv))
                        b.append(tuple(lp[l1].uv))
                bm.free()
            if q:
                soup.add('ziegel', q, a, chart, b, tone, np.arange(len(q)).reshape(-1, 3))
                soup.add('schatten', q, a, chart, np.zeros((len(q), 2)), (0, 0, 0), np.arange(len(q)).reshape(-1, 3))


# ---------------------------------------------------------------- Garagentor

def build_gate(house, wall, hole):
    w = Wall(house, wall)
    u0, u1, y0, y1 = (hole[k] for k in ('u0', 'u1', 'y0', 'y1'))
    color = linear(srgb(house['style']['gate']))
    jamb = 0.07
    sections, ribs = 5, 5
    a, b, top = u0 + jamb, u1 - jamb, y1 - jamb
    section = (top - y0 - 0.02) / sections
    rib = section / ribs
    ys, ds = [], []
    for i in range(sections * ribs):
        y = y0 + 0.02 + i * rib
        joint = 0.012 if i % ribs == 0 else 0.0075
        ys += [y, y + 0.009, y + 0.022, y + rib * 0.55, y + rib - 0.014]
        ds += [-joint, -joint, 0, 0.0035, 0]
    ys, ds = np.array(ys + [top]), np.array(ds + [-0.008])
    # In den Fugen steht Schmutz und kaum Licht.
    depth = np.array([v for i in range(sections * ribs) for v in ([0.12 if i % ribs == 0 else 0.42] * 2 + [0.92, 1.0, 0.9])] + [0.4])
    us = spread(a, b, 0.075)
    u, y = np.meshgrid(us, ys)
    d = np.repeat(ds[:, None], len(us), 1)
    p = w.world(u, y, np.zeros_like(u))
    d = d + noise(p, 0.7, 31) * 0.0035
    # Beulen, die meisten unten: Räder, Schaufeln, Bälle
    dents = []
    for _ in range(13):
        cu, cy = rng.uniform(a + 0.2, b - 0.2), y0 + 0.12 + rng.gamma(1.6, 0.28)
        r, deep = rng.uniform(0.07, 0.24), rng.uniform(0.005, 0.02)
        dents.append([cu, cy, r, deep])
        k = np.exp(-(((u - cu) / r) ** 2 + ((y - cy) / (r * 0.8)) ** 2) * 1.4)
        d = d - deep * k + deep * 0.25 * np.exp(-((np.sqrt(((u - cu) / r) ** 2 + ((y - cy) / (r * 0.8)) ** 2) - 1.25) / 0.3) ** 2)
    chart = charts.add('tor', u1 - u0, y1 - y0, kind='gate', dents=[[c - u0, h - y0, r, k] for c, h, r, k in dents], section=section, rib=rib)
    out = -DEPTH + 0.05
    uv = np.stack([u - u0, y - y0], -1).reshape(-1, 2)
    soup.add('lack', w.world(u, y, out + d).reshape(-1, 3), uv, chart, uv, color * np.repeat(depth, len(us))[:, None], grid_tris(len(ys), len(us)))
    # Zarge
    def frame(ua, ub, ya, yb):
        f = out + 0.022
        quads = [([(ua, ya, f), (ub, ya, f), (ub, yb, f), (ua, yb, f)]), ([(ub, ya, f), (ub, ya, out - 0.03), (ub, yb, out - 0.03), (ub, yb, f)]),
                 ([(ua, ya, out - 0.03), (ua, ya, f), (ua, yb, f), (ua, yb, out - 0.03)]), ([(ub, ya, out - 0.03), (ub, ya, f), (ua, ya, f), (ua, ya, out - 0.03)])]
        for q in quads:
            q = np.array(q)
            at = q[:, :2] - (u0, y0)
            soup.add('lack', w.world(q[:, 0], q[:, 1], q[:, 2]), at, chart, at, color * 0.9, [[0, 1, 2], [0, 2, 3]])
    frame(u0, a, y0, y1)
    frame(b, u1, y0, y1)
    frame(a, b, top, y1)
    # Dichtung am Boden
    q = np.array([(a, y0 - 0.03, out + 0.004), (b, y0 - 0.03, out + 0.004), (b, y0 + 0.03, out + 0.004), (a, y0 + 0.03, out + 0.004)])
    soup.add('lack', w.world(q[:, 0], q[:, 1], q[:, 2]), q[:, :2] - (u0, y0), chart, np.clip(q[:, :2] - (u0, y0), 0, 9), (0.012, 0.012, 0.012), [[0, 1, 2], [0, 2, 3]])


# ---------------------------------------------------------------- Haustür

def loose(raw, material, points, uv0, color, tris):
    """Kleinteil ohne eigene Karte, Blender legt es in das Feld der Kleinteile."""
    n = len(points)
    raw.setdefault(f'{soup.house}-{material}', []).append((points, uv0, np.broadcast_to(np.asarray(color, float), (n, 3)), np.zeros(n), np.asarray(tris)))


def box(raw, w, origin, material, color, a, b, y0, y1, back, front, bevel=0.003):
    bm = bmesh.new()
    corners = [bm.verts.new((x, y, z)) for z in (back, front) for x, y in ((a, y0), (b, y0), (b, y1), (a, y1))]
    for f in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([corners[i] for i in f])
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, profile=0.5, affect='EDGES')
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    p = np.array([v.co[:] for f in bm.faces for v in f.verts])
    bm.free()
    loose(raw, material, w.world(p[:, 0], p[:, 1], p[:, 2]), p[:, :2] - origin, color, np.arange(len(p)).reshape(-1, 3))


def build_cladding(raw, house, wall):
    """Senkrechte Bretter vor dem Giebeldreieck, abwechselnd vor und zurück."""
    w = Wall(house, wall)

    def at(u):
        return wall_limits(wall, u - 1e-3, u + 1e-3, np.array([u]))[1][0]

    low = min(at(0.05), at(w.length - 0.05)) - 0.12
    peak = max(y for polygon in wall['polygons'] for _, y in polygon)
    if peak - low < 0.8:
        return
    color = linear(srgb(house['style']['upper']['color']))
    step_u, gap = 0.13, 0.004
    ridge = max((y, u) for polygon in wall['polygons'] for u, y in polygon)[1]
    count = math.ceil(w.length / step_u)
    for i in range(count):
        a, b = max(i * step_u, 0.002), min((i + 1) * step_u - gap, w.length - 0.002)
        if b - a < 0.02:
            continue
        us = [a, ridge, b] if a + 0.01 < ridge < b - 0.01 else [a, b]
        foot = low - rng.random() * 0.006
        out = (0.026 if i % 2 else 0.046) + rng.random() * 0.003
        ring = [(a, foot), (b, foot)] + [(u, at(u) + 0.02) for u in us[::-1]]
        if min(y for _, y in ring[2:]) < foot + 0.03:
            continue
        n = len(ring)
        u, y = np.array(ring).T
        front, back = w.world(u, y, np.full(n, out)), w.world(u, y, np.full(n, 0.0))
        p = np.concatenate([front] + [np.stack([front[k], back[k], back[(k + 1) % n], front[(k + 1) % n]]) for k in range(n)])
        uv = np.concatenate([np.stack([u, y], 1)] + [np.array([(u[k], y[k]), (u[k] + out, y[k]), (u[(k + 1) % n] + out, y[(k + 1) % n]), (u[(k + 1) % n], y[(k + 1) % n])]) for k in range(n)])
        tris = [(0, k, k + 1) for k in range(1, n - 1)] + [t for k in range(n) for o in [n + 4 * k] for t in ((o, o + 1, o + 2), (o, o + 2, o + 3))]
        loose(raw, 'lack', p, uv, color * (0.96 + rng.random() * 0.06), np.array(tris))


def build_door(raw, house, wall, hole):
    """Kunststofftür der Neunziger: festes Seitenteil, Türblatt mit Glasstreifen, Stangengriff."""
    w = Wall(house, wall)
    u0, u1, y0, y1 = (hole[k] for k in ('u0', 'u1', 'y0', 'y1'))
    origin = (u0, y0)
    frame, leaf = linear(srgb('#dad9d2')), linear(srgb('#646c6e'))
    dark, steel = linear(srgb('#2a2a2a')), linear(srgb('#c3c5c6'))
    out = -DEPTH + 0.06
    def solid(material, color, a, b, c, d, back, front, bevel=0.003):
        box(raw, w, origin, material, color, a, b, c, d, back, front, bevel)

    def pane(a, b, c, d, at):
        q = np.array([(a, c), (b, c), (b, d), (a, d)])
        uv0 = np.stack([100 + q[:, 0] - (a + b) / 2, q[:, 1] - y0], 1)
        loose(raw, 'glas', w.world(q[:, 0], q[:, 1], np.full(4, at)), uv0, (0.4, 0, 0.1), [[0, 1, 2], [0, 2, 3]])
        for e in ((a - 0.014, a, c - 0.014, d + 0.014), (b, b + 0.014, c - 0.014, d + 0.014), (a, b, c - 0.014, c), (a, b, d, d + 0.014)):
            solid('lack', leaf * 0.62, *e, at - 0.01, at + 0.02, 0.005)

    post = u0 + 0.3
    f = 0.06
    solid('lack', dark, u0, u1, y0, y1, out - 0.06, out - 0.03, 0)
    for a, b, c, d in ((u0, u0 + f, y0, y1), (u1 - f, u1, y0, y1), (post, post + f, y0, y1 - f), (u0 + f, u1 - f, y1 - f, y1)):
        solid('lack', frame, a, b, c, d, out - 0.05, out + 0.018, 0.005)
    # Seitenteil: Glas über einer Füllung
    solid('lack', leaf, u0 + f, post, y0 + 0.02, y0 + 0.42, out - 0.04, out - 0.008)
    pane(u0 + f + 0.02, post - 0.02, y0 + 0.46, y1 - f - 0.03, out - 0.02)
    # Türblatt mit umlaufender Fuge, aufgesetzter Füllung und drei schrägen Glasfeldern
    a, b, c, d = post + f + 0.009, u1 - f - 0.009, y0 + 0.022, y1 - f - 0.009
    ga, gb = (a + b) / 2 - 0.075, (a + b) / 2 + 0.075
    # Querfugen teilen das Blatt in Felder, dahinter liegt die dunkle Dichtung.
    cuts = [c, c + 0.32, c + 0.7, c + 1.08, c + 1.46, d - 0.16, d]
    for ec, ed in zip(cuts, cuts[1:]):
        for ea, eb in ((a, ga), (gb, b)):
            solid('lack', leaf, ea, eb, ec + 0.004, ed - 0.004, out - 0.045, out + 0.004, 0.0025)
    for ec, ed in ((c, c + 0.32), (d - 0.16, d)):
        solid('lack', leaf, ga, gb, ec + 0.004, ed - 0.004, out - 0.045, out + 0.004, 0.0025)
    # Drei Bänder
    for y in (y0 + 0.25, y0 + 1.05, y0 + 1.8):
        solid('lack', frame * 0.9, b - 0.004, b + 0.018, y - 0.05, y + 0.05, out + 0.004, out + 0.026, 0.008)
    pane(ga + 0.012, gb - 0.012, c + 0.334, d - 0.174, out - 0.012)
    solid('blech', steel, a, b, c + 0.005, c + 0.12, out + 0.003, out + 0.007, 0.001)
    # Griff an der Schlossseite neben dem Seitenteil
    solid('blech', steel, a + 0.055, a + 0.08, y0 + 0.62, y0 + 1.5, out + 0.05, out + 0.075, 0.009)
    for y in (y0 + 0.72, y0 + 1.4):
        solid('blech', steel, a + 0.06, a + 0.075, y - 0.008, y + 0.008, out, out + 0.055, 0.003)
    solid('blech', steel * 0.7, a + 0.05, a + 0.085, y0 + 0.98, y0 + 1.06, out + 0.003, out + 0.012, 0.004)
    # Schwelle
    solid('blech', steel * 0.6, u0, u1, y0 - 0.005, y0 + 0.018, out - 0.05, out + 0.035, 0.004)


# ---------------------------------------------------------------- Übrige Bauteile aus dem Generator

SKIP = {'gateSectional', 'doorModern'}
WOOD, STONE = {'timber', 'boards'}, {'concrete'}


def recess(house, points):
    """Wie hell es in den Öffnungen ist: unter dem Sturz und an den Laibungen dunkler, davor 1."""
    light = np.ones(len(points))
    for w in house['walls']:
        chain = np.array(w['chain'])
        flat = points[:, [0, 2]] - chain[0, 1:]
        along, out = flat @ np.array(w['r']), flat @ np.array(w['n'])
        for h in w['holes']:
            inside = (out < -0.03) & (out > -0.4) & (along > h['u0'] - 0.02) & (along < h['u1'] + 0.02) & (points[:, 1] > h['y0'] - 0.05) & (points[:, 1] < h['y1'] + 0.02)
            side = np.minimum(along - h['u0'], h['u1'] - along).clip(0)
            shade = (1 - 0.5 * np.exp(-(h['y1'] - points[:, 1]).clip(0) / 0.16)) * (1 - 0.3 * np.exp(-side / 0.07))
            light = np.where(inside, np.minimum(light, shade), light)
    return light


def build_parts(raw, house, layers):
    m = house['mesh']
    pos = np.array(m['position']).reshape(-1, 3)
    uv = np.array(m['uv']).reshape(-1, 2)
    color = np.array(m['color']).reshape(-1, 4)[:, :3] / 255
    surf = np.array(m['surface']).reshape(-1, 4)
    tri = np.array(m['index']).reshape(-1, 3)
    skip = np.zeros(len(tri), bool)
    groups = house['groups'] + [{'name': '', 'triangle': len(tri)}]
    tiles = np.zeros(len(tri), bool)
    for g, h in zip(groups, groups[1:]):
        if g['name'] in SKIP:
            skip[g['triangle']:h['triangle']] = True
        if g['name'] in ('ridgeTile', 'vergeTile'):
            tiles[g['triangle']:h['triangle']] = True
    kind = surf[tri[:, 0], 3]
    layer = np.array([layers[i] for i in surf[tri[:, 0], 0]])
    metal = surf[tri[:, 0], 2]
    plain_tile = (kind == 0) & np.isin(layer, ['plain']) & (np.abs(color[tri[:, 0]] - srgb(house['style']['roof'])).max(1) < 0.02)
    material = np.full(len(tri), 'lack', object)
    material[np.isin(layer, list(WOOD))] = 'holz'
    material[np.isin(layer, list(STONE))] = 'stein'
    material[(metal > 40) | (kind == 8)] = 'blech'
    material[layer == 'solar'] = 'solar'
    material[((kind >= 3) & (kind <= 6)) | (kind == 11)] = 'glas'
    material[(kind == 1)] = 'putz'
    material[tiles] = 'ziegel'
    # Wände und Traufziegel baut dieses Skript selbst; Putz bleibt nur am Kamin.
    wall = np.zeros(len(tri), bool)
    for w in house['walls']:
        chain = np.array(w['chain'])
        n, r = np.array(w['n']), np.array(w['r'])
        flat = pos[tri][:, :, [0, 2]] - chain[0, 1:]
        along = flat @ r
        wall |= (np.abs(flat @ n) < 0.35).all(1) & (along > -0.35).all(1) & (along < w['length'] + 0.35).all(1)
    wall &= kind == 1
    skip |= wall | (plain_tile & ~tiles) | (kind == 2)
    for name in set(material[~skip]):
        chosen = tri[(material == name) & ~skip]
        used, inverse = np.unique(chosen, return_inverse=True)
        c = color[used] if name == 'glas' else linear(color[used])
        if name in ('lack', 'blech'):
            c = c * recess(house, pos[used])[:, None]
        at = uv[used].copy()
        if name == 'glas':
            # Glasart in Hunderterschritten: 0 klar, 100 geriffelt, 200 Dachfenster, 300 Lampe, 800 Stegplatte
            at[:, 0] += 100 * (surf[used, 3] - 3)
        raw.setdefault(f'{soup.house}-{name}', []).append((pos[used], at, c, surf[used, 3], inverse.reshape(-1, 3)))


# ---------------------------------------------------------------- Ausgabe

def mesh_object(name, points, uv0, uv1, color, tris, weld=True):
    mesh = bpy.data.meshes.new(name)
    p = to_blender(points)
    mesh.from_pydata(p.tolist(), [], tris.tolist())
    loops = tris.ravel()
    a = mesh.uv_layers.new(name='uv0')
    a.data.foreach_set('uv', uv0[loops].astype(np.float32).ravel())
    b = mesh.uv_layers.new(name='uv1')
    b.data.foreach_set('uv', uv1[loops].astype(np.float32).ravel())
    col = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    col.data.foreach_set('color', np.concatenate([color[loops], np.ones((len(loops), 1))], 1).astype(np.float32).ravel())
    if weld:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0004)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
        bm.to_mesh(mesh)
        bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def round_edges(obj, offset, angle):
    """Rundet harte Kanten; der Putz hat nirgends eine scharfe Ecke."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    hard = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle) and e.calc_length() > 0.02]
    bmesh.ops.bevel(bm, geom=hard, offset=offset, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(obj.data)
    bm.free()


def finish(obj, angle):
    mesh = obj.data
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=math.radians(angle))
    kind = obj.name.split('-')[1]
    material = bpy.data.materials.get(kind) or bpy.data.materials.new(kind)
    mesh.materials.clear()
    mesh.materials.append(material)


def main():
    source, out = sys.argv[1:3]
    data = json.load(open(source))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    raw = {}
    for house in data['houses']:
        soup.house = house['id'][-7:]
        for wall in house['walls']:
            build_wall(house, wall)
            if house['style']['upper']:
                build_cladding(raw, house, wall)
            for hole in wall['holes']:
                if hole['kind'] == 'door' and house['style']['door'] == 'doorModern':
                    build_door(raw, house, wall, hole)
                if hole['kind'] == 'garage':
                    build_gate(house, wall, hole)
        for i, plane in enumerate(house['roof']):
            build_tiles(raw, house, plane, i)
        build_parts(raw, house, data['layers'])

    # Kleinteile bekommen ein eigenes Feld im Atlas, von Blender ausgelegt.
    parts = []
    for name, pieces in raw.items():
        offset = 0
        cols = [[], [], [], [], []]
        for p, uv, c, k, t in pieces:
            for lst, v in zip(cols, (p, uv, c, k, t + offset)):
                lst.append(v)
            offset += len(p)
        p, uv, c, k, t = [np.concatenate(v) for v in cols]
        obj = mesh_object(f'teile-{name}', p, uv, np.zeros_like(uv), c, t, weld=not name.endswith('glas'))
        parts.append((name, obj))
    size = 14.0
    field = charts.add('teile', size, size, kind='parts')
    bpy.ops.object.select_all(action='DESELECT')
    for _, obj in parts:
        obj.data.uv_layers.active = obj.data.uv_layers['uv1']
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0][1]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0012, area_weight=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    charts.pack()
    print(f'Atlas: {charts.density:.0f} Bildpunkte je Meter, {len(charts.items)} Karten')

    objects, placed = {}, []
    for name, pieces in soup.parts.items():
        offset = 0
        cols = [[], [], [], [], []]
        for p, uv0, chart, uv1, c, t in pieces:
            for lst, v in zip(cols, (p, uv0, charts.uv(chart, uv1[:, 0], uv1[:, 1]), c, t + offset)):
                lst.append(v)
            offset += len(p)
        p, uv0, uv1, c, t = [np.concatenate(v) for v in cols]
        obj = mesh_object(name, p, uv0, uv1, c, t, weld=not name.endswith('ziegel'))
        objects[name] = obj
    for name, obj in parts:
        layer = obj.data.uv_layers['uv1']
        flat = np.empty(len(layer.data) * 2, np.float32)
        layer.data.foreach_get('uv', flat)
        at = flat.reshape(-1, 2) * size
        layer.data.foreach_set('uv', charts.uv(field, at[:, 0], at[:, 1]).astype(np.float32).ravel())
        obj.data.uv_layers.active = obj.data.uv_layers['uv0']
        obj.data.calc_loop_triangles()
        tri = np.array([t.loops[:] for t in obj.data.loop_triangles])
        co = np.array([obj.data.vertices[l.vertex_index].co[:] for l in obj.data.loops])
        layer.data.foreach_get('uv', flat)
        placed.append(np.concatenate([co[tri], np.pad(flat.reshape(-1, 2)[tri], ((0, 0), (0, 0), (0, 1)))], 2))
    for name, obj in objects.items():
        if name.endswith('putz'):
            round_edges(obj, 0.009, 40)

    for name, obj in parts:
        if name in objects:
            bpy.ops.object.select_all(action='DESELECT')
            obj.select_set(True)
            objects[name].select_set(True)
            bpy.context.view_layer.objects.active = objects[name]
            bpy.ops.object.join()
        else:
            obj.name = obj.data.name = name
            objects[name] = obj
    angles = {'putz': 50, 'ziegel': 45, 'lack': 40, 'holz': 40, 'blech': 50, 'stein': 45, 'glas': 30, 'solar': 30, 'schatten': 10}
    total = 0
    for name, obj in objects.items():
        finish(obj, angles[name.split('-')[1]])
        count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        total += count
        print(f'{name}: {count} Dreiecke')
    print('gesamt', total)

    os.makedirs(out, exist_ok=True)
    np.save(f'{out}/parts.npy', np.concatenate(placed))
    json.dump({'atlas': ATLAS, 'density': charts.density, 'charts': charts.items}, open(f'{out}/charts.json', 'w'), default=float)
    if '--blend' in sys.argv:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(sys.argv[sys.argv.index('--blend') + 1]))
    bpy.ops.export_scene.gltf(filepath=f'{out}/house.glb', export_format='GLB', export_yup=True, export_apply=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_materials='EXPORT', export_animations=False, export_attributes=False)
    print(os.path.getsize(f'{out}/house.glb') // 1024, 'KB')


main()
