"""Grundriss des Hofs der Neuburger Straße 19a, abgelesen aus dem Luftbild.

Alle Punkte sind Spielkoordinaten (x nach Osten, z nach Süden) in Metern. Raster haben die
Zeile nach Süden und die Spalte nach Osten, genau wie uv1 im fertigen Modell.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "public" / "yard"
X0, Z0, SIZE = -615.0, -535.0, 45.0
MASK = 4096
"""Bildpunkte der Maske je Kante, rund 1,1 cm"""
CELL = 0.25
"""Maschenweite des Bodennetzes"""

# Kiesfläche von der Neuburger Straße her
DRIVE = [(-562, -559), (-575, -545), (-588.6, -530.1), (-595.5, -522.4), (-604.9, -511.9), (-605.6, -508.6), (-601.6, -507.9),
         (-598.9, -510.3), (-592.2, -518.9), (-590.9, -520.6), (-587.6, -522.4), (-584.0, -526.6), (-579.6, -528.9), (-575.4, -533.2), (-560, -548)]
# Platten zwischen Zufahrt, Haus und Garage, reichen unter die Mauern
YARD = [(-599.2, -509.6), (-597.6, -512.4), (-596.0, -511.2), (-592.9, -515.1), (-594.2, -516.7), (-592.2, -519.2), (-587.3, -513.2), (-582.0, -506.4), (-580.0, -503.0), (-588, -498), (-596, -502), (-599.8, -506)]
# Platten vor dem Nachbarhaus
NEIGHBOR = [(-589.9, -520.4), (-587, -521.6), (-582.6, -521.4), (-573.5, -512), (-576.4, -509.6), (-581.4, -509.0), (-586.0, -514.8)]
# Grassäume in der Zufahrt: am Bordstein des Plattenplatzes und gegenüber
VERGES = [[(-592.8, -522.9), (-597.6, -517.0), (-597.0, -516.5), (-594.6, -519.3), (-592.4, -522.4)],
          [(-593.9, -517.3), (-597.7, -512.5), (-598.1, -512.9), (-596.1, -515.4), (-594.3, -517.6)]]
# Pflanzstreifen zwischen beiden
BED = [(-592.2, -520.3), (-590.6, -520.5), (-585.6, -514.6), (-580.6, -508.4), (-576.4, -503.2), (-577.6, -502.2), (-582.0, -507.3), (-587.3, -514.0)]
# Alter Plattenplatz am Gartenrand der Zufahrt, wie im Zielbild ort-1
APRON = [(-592.0, -524.1), (-597.75, -517.05), (-600.47, -519.25), (-594.7, -526.3)]
# Grasiger Weg am Westgiebel vorbei, Mittellinie
TRACK = [(-600.5, -513.5), (-604.2, -509.4), (-608.4, -503.6), (-613, -497.4), (-618, -491)]
# Mitte der Kieszufahrt; die Reifen laufen 0,78 m daneben
DRIVE_LINE = [(-560, -553), (-577.7, -536.4), (-588.5, -525), (-591.3, -521.9), (-596.1, -516.3), (-600, -512.8), (-604.2, -509.4)]
# Wege der Autos über die Platten zur Garage
GARAGE_LINE = [(-586, -528.4), (-592.6, -518.6), (-591.6, -512.6), (-585.4, -502.2)]
# Bordsteine zwischen Platten und Kies: Punkte, Überstand in Metern
KERBS = [([(-591.95, -524.05), (-597.72, -516.98), (-600.55, -519.2)], 0.022), ([(-599.35, -509.75), (-597.65, -512.6), (-592.25, -519.4)], 0.006),
         ([(-592.1, -519.35), (-587.25, -513.35), (-582.0, -506.75)], 0.05), ([(-590.1, -520.2), (-586.05, -515.05), (-581.4, -509.2)], 0.05)]
HOLES = [(-583.6, -531.2, 0.75, 0.045), (-589.4, -525.6, 0.5, 0.03), (-594.0, -518.7, 0.62, 0.04), (-600.9, -511.9, 0.7, 0.035), (-598.6, -514.6, 0.42, 0.03), (-586.9, -526.9, 0.35, 0.03)]
"""Mulden: x, z, Radius, Tiefe"""

HOUSE_DIR = np.array([0.6973, -0.7168])
"""Richtung der Giebelwand; die Platten liegen parallel dazu."""
SLAB = 0.5


def plan(ring, along, origin):
    """Verlegeplan: Vieleck, Richtung der Reihen und eine Ecke, an der eine Platte beginnt"""
    along = np.array(along) / np.hypot(*along)
    return ring, along, np.array([-along[1], along[0]]), np.array(origin)


PLANS = [plan(YARD, HOUSE_DIR, (-598.22, -506.58)), plan(NEIGHBOR, HOUSE_DIR, (-590.1, -520.2)),
         plan(APRON, (-5.75, 7.05), (-592.06, -524.12))]
"""Der Plattenstreifen beginnt an seinem Bordstein, die Höfe an der Hauswand."""


def tile(name):
    return json.loads((ROOT / "public/world/tiles" / name / "tile.json").read_text())


def buildings():
    return [b["footprint"] if "footprint" in b else b["ring"] for t in ("-3_-3", "-3_-2") for b in tile(t)["buildings"]]


def lattice(x, z):
    """Verlegeplan (Nummer), Platte (Reihe, Spalte) und Lage in ihr (-0,5 bis 0,5) für jede Stelle"""
    best = np.full(x.shape, np.inf, np.float32)
    index = np.zeros(x.shape, np.int8)
    for i, (ring, *_) in enumerate(PLANS):
        d = sample(distance([ring], 1024), x, z)
        index[d < best] = i
        best = np.minimum(best, d)
    u, v = np.empty(x.shape, np.float32), np.empty(x.shape, np.float32)
    for i, (_, along, across, origin) in enumerate(PLANS):
        own = index == i
        px, pz = x[own] - origin[0], z[own] - origin[1]
        u[own] = (px * along[0] + pz * along[1]) / SLAB
        v[own] = (px * across[0] + pz * across[1]) / SLAB
    iu, iv = np.floor(u).astype(int), np.floor(v).astype(int)
    return index, iu, iv, u - iu - 0.5, v - iv - 0.5


def grid(n):
    """Mittelpunkte der Bildpunkte in Spielkoordinaten"""
    c = (np.arange(n) + 0.5) / n * SIZE
    return np.meshgrid(X0 + c, Z0 + c)


def fill(rings, n=2048):
    """Fläche der Vielecke als Bild, 0 bis 1"""
    image = Image.new("L", (n, n))
    draw = ImageDraw.Draw(image)
    for ring in rings:
        draw.polygon([((x - X0) / SIZE * n - 0.5, (z - Z0) / SIZE * n - 0.5) for x, z in ring], fill=1)
    return np.asarray(image, bool)


def distance(rings, n=2048):
    """Abstand zum Rand in Metern, innen negativ"""
    inside = fill(rings, n)
    if not inside.any():
        return np.full((n, n), 99.0, np.float32)
    return ((distance_transform_edt(~inside) - distance_transform_edt(inside)) * SIZE / n).astype(np.float32)


def line_distance(points, x, z):
    """Abstand, Seite (mit Vorzeichen) und Weg entlang eines Linienzugs"""
    best = np.full(x.shape, np.inf, np.float32)
    side = np.zeros(x.shape, np.float32)
    along = np.zeros(x.shape, np.float32)
    s = 0.0
    for (ax, az), (bx, bz) in zip(points, points[1:]):
        dx, dz = bx - ax, bz - az
        length = np.hypot(dx, dz)
        t = np.clip(((x - ax) * dx + (z - az) * dz) / length**2, 0, 1)
        d = np.hypot(x - ax - t * dx, z - az - t * dz)
        near = d < best
        best[near] = d[near]
        side[near] = (((x - ax) * dz - (z - az) * dx) / length)[near]
        along[near] = (s + t * length)[near]
        s += length
    return best, side, along


def noise(n, scale, seed, octaves=4, gain=0.5):
    """Weiches Rauschen 0 bis 1, `scale` in Metern je Welle"""
    rng = np.random.default_rng(seed)
    total = np.zeros((n, n), np.float32)
    weight, amount = 1.0, 0.0
    for _ in range(octaves):
        cells = max(int(round(SIZE / scale)), 2)
        if cells > n:
            break
        grid_ = Image.fromarray(rng.random((cells + 3, cells + 3)).astype(np.float32))
        step = cells / n
        big = grid_.transform((n, n), Image.AFFINE, (step, 0, 1, 0, step, 1), Image.BICUBIC)
        total += weight * np.asarray(big)
        amount += weight
        weight *= gain
        scale /= 2
    total = total / amount
    lo, hi = np.percentile(total[::8, ::8], [2, 98])
    return np.clip((total - lo) / (hi - lo), 0, 1)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def resize(field, n):
    return np.asarray(Image.fromarray(field.astype(np.float32)).resize((n, n), Image.BILINEAR))


_heights = None


def terrain(x, z):
    """Amtliches Gelände auf denselben Dreiecken wie im Spiel"""
    global _heights
    if _heights is None:
        index = json.loads((ROOT / "public/world/index.json").read_text())
        both = [np.fromfile(ROOT / f"public/world/tiles/{t}/terrain.bin", "<u2").reshape(251, 251) for t in ("-3_-3", "-3_-2")]
        _heights = np.vstack([both[0][:250], both[1]]) * index["heightStep"] + index["heightMin"]
    u, v = np.asarray(x) + 750, np.asarray(z) + 750
    c, r = np.minimum(u.astype(int), 249), np.minimum(v.astype(int), 499)
    fu, fv = u - c, v - r
    h = _heights
    upper = h[r, c] * (1 - fu - fv) + h[r, c + 1] * fu + h[r + 1, c] * fv
    lower = h[r + 1, c + 1] * (fu + fv - 1) + h[r + 1, c] * (1 - fu) + h[r, c + 1] * (1 - fv)
    return np.where(fu + fv <= 1, upper, lower)


def sample(field, x, z):
    n = field.shape[0]
    at = np.stack([(np.asarray(z) - Z0) / SIZE * n - 0.5, (np.asarray(x) - X0) / SIZE * n - 0.5])
    return map_coordinates(field, at.reshape(2, -1), order=1, mode="nearest").reshape(at.shape[1:])


class Surface:
    """Höhen des Hofs auf einem Raster von 4,4 cm und die Flächen, aus denen alles andere folgt"""

    N = 1024

    def __init__(self):
        n = self.N
        self.x, self.z = grid(n)
        self.drive = resize(distance([DRIVE]), n)
        self.paving = resize(distance([YARD, NEIGHBOR, APRON]), n)
        # Der Plattenstreifen schneidet in die Zufahrt
        self.drive = np.maximum(self.drive, -self.paving)
        self.drive = np.maximum(self.drive, -resize(distance(VERGES), n) * 1.6)
        self.bed = resize(distance([BED]), n)
        self.walls = resize(distance(buildings()), n)
        raw = terrain(self.x, self.z)
        border = np.minimum.reduce([self.x - X0, X0 + SIZE - self.x, self.z - Z0, Z0 + SIZE - self.z])
        calm = smooth(0.0, 2.5, border)
        soft = gaussian_filter(raw, 1.1 / SIZE * n, mode="nearest")
        # Rasen bleibt genau auf dem Gelände, dort wurzelt das Gras des Spiels
        built = smooth(1.2, -0.2, np.minimum.reduce([self.drive, self.paving, self.bed]))
        base = raw + (soft - raw) * calm * built
        d, side, _ = line_distance(DRIVE_LINE, self.x, self.z)
        self.drive_line = d
        dt, _, _ = line_distance(TRACK, self.x, self.z)
        self.track_line = dt
        on_drive = smooth(0.15, -0.5, self.drive)
        wave = noise(n, 3.2, 11) - 0.5
        rut = np.exp(-(((np.abs(d + wave * 0.35) - 0.78) / 0.23) ** 2))
        relief = on_drive * (-0.034 * rut * (0.55 + 0.9 * noise(n, 5, 12)) + 0.022 * np.exp(-((d / 0.34) ** 2)) + (noise(n, 0.9, 13) - 0.5) * 0.022 + (noise(n, 0.22, 14, 2) - 0.5) * 0.007)
        for x, z, r, depth in HOLES:
            q = np.hypot(self.x - x, self.z - z) / r + (noise(n, 0.5, 15) - 0.5) * 0.5
            relief -= depth * smooth(1.05, 0.3, q)
        track = smooth(1.7, 0.9, dt) * smooth(-0.6, 0.6, self.drive)
        relief += track * (-0.045 * np.exp(-(((np.abs(dt + wave * 0.3) - 0.74) / 0.2) ** 2)) + 0.012 * np.exp(-((dt / 0.3) ** 2)))
        relief += smooth(0.1, -0.3, self.bed) * (0.03 + (noise(n, 0.3, 16) - 0.5) * 0.035)
        on_slabs = smooth(0.25, -0.2, self.paving)
        relief += on_slabs * (noise(n, 2.4, 17) - 0.5) * 0.035
        self.top = (base + relief * calm).astype(np.float32)
        # unter den Platten liegt das Bett tiefer, damit Fugen Tiefe haben
        self.ground = (self.top - 0.013 * smooth(0.12, 0.0, self.paving) * calm).astype(np.float32)
