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

# Unter dem Schiebedach über dem Schwimmbecken der 19 liegt die Terrasse eben. Das Höhenmodell steigt dort quer um 45 cm, es hat das Dach mitgemessen
LEVEL = next([tuple(p) for p in i["ring"]] for i in json.loads((ROOT / "data/survey/block-1.json").read_text())["items"] if i["id"] == "19-pooldach")

# Kiesfläche von der Neuburger Straße her
DRIVE = [(-562, -559), (-575, -545), (-588.6, -530.1), (-595.5, -522.4), (-604.9, -511.9), (-605.6, -508.6), (-601.6, -507.9),
         (-598.9, -510.3), (-596.0, -513.9), (-592.4, -517.7), (-591.9, -519.2), (-589.8, -521.2), (-588.4, -522.6), (-586.6, -524.8), (-583.8, -525.6), (-580.4, -523.6), (-573.6, -530.4), (-567, -536), (-560, -548)]
# Hof der 21 zwischen Schuppen und Hecke, derselbe helle Kies
COURT = [(-596, -537), (-592.8, -533.6), (-589.2, -530.4), (-588.2, -531.0), (-582.4, -537)]
# Platten zwischen Zufahrt, Haus und Garage, reichen unter die Mauern
YARD = [(-599.2, -509.6), (-596.0, -513.8), (-592.4, -517.6), (-592.4, -516.6), (-584.6, -508.6), (-578.0, -502.0), (-588, -498), (-596, -502), (-599.8, -506)]
# Platten vor dem Nachbarhaus
NEIGHBOR = [(-591.4, -519.4), (-589.8, -521.0), (-586.6, -518.8), (-584.0, -520.7), (-572.0, -509.0), (-575.4, -508.6), (-577.6, -511.4), (-581.8, -509.6), (-586.6, -514.4)]
# Heller Terrassenbelag darin, der Rest ist grau
TERRACE = [(-587.6, -517.0), (-584.0, -520.7), (-572.0, -509.0), (-575.4, -508.6), (-581.8, -509.4)]
# Terrasse der 19a: Unter ihrem Dach steht die Hauswand zurück. Von der Wand 2,7 m nach Südwest Platten, davor am Sockel ein Kiesstreifen
RECESS = [(-606.1, -498.46), (-600.93, -493.42)]
_recess = lambda t, d: (-606.1 + 0.716 * t - 0.698 * d, -498.46 + 0.698 * t + 0.716 * d)
PATIO = [_recess(0.05, 0.32), _recess(0.05, 2.75), _recess(7.1, 2.75), _recess(7.1, 0.32)]
STRIP = [_recess(0, -0.1), _recess(0, 0.3), _recess(7.1, 0.3), _recess(7.1, -0.1)]
# Rundes Kiesbeet mit Stauden südwestlich vom Haus
GRAVEL_BED = [(-611.6, -498.2), (-609.4, -497.0), (-608.9, -494.6), (-610.2, -491.4), (-611.4, -491.0), (-611.6, -493.4), (-615, -493.4), (-615, -494.8)]
# Pflanzstreifen zwischen beiden, darin im Luftbild acht einzelne Sträucher
SHRUBS = [(-591.4, -516.6), (-589.6, -515.0), (-587.8, -513.2), (-586.2, -511.6), (-584.2, -509.6), (-580.6, -506.0), (-579.2, -504.6), (-577.2, -502.6)]
BED = [(-592.2, -516.6), (-591.4, -518.8), (-586.8, -514.1), (-582.2, -509.3), (-575.8, -502.9), (-577.4, -501.6), (-584.5, -508.6)]
# Ausgetretener Grasstreifen am Westgiebel vorbei, Mittellinie
TRACK = [(-602.5, -511), (-604.5, -508.5), (-609.5, -502.8), (-616.5, -495.5)]
# Mitte der Kieszufahrt; die Reifen laufen 0,78 m daneben
DRIVE_LINE = [(-560, -553), (-578.3, -536.9), (-589.1, -525.5), (-591.9, -522.4), (-596.7, -516.8), (-600.4, -513.2), (-604.2, -509.4)]
# Wege der Autos über die Platten zur Garage
GARAGE_LINE = [(-587, -527.4), (-594.4, -519), (-593, -512.8), (-585.4, -502.2)]
# Bordsteine zwischen Platten und Kies: Punkte, Überstand in Metern
KERBS = [([(-599.2, -509.9), (-596.0, -513.9), (-592.4, -517.7)], 0.006),
         ([(-592.35, -516.6), (-584.6, -508.7), (-578.0, -502.1)], 0.05), ([(-591.5, -519.0), (-586.7, -514.2), (-581.9, -509.4)], 0.05),
         # Rasenkante der Terrasse. `src/ground/yard-data.ts` hält das Gras davor kurz (`PATIO_EDGE`)
         ([_recess(0.02, 0.32), _recess(0.02, 2.79), _recess(7.13, 2.79), _recess(7.13, 0.32)], 0.045)]
HOLES = [(-583.9, -531.0, 0.55, 0.05), (-589.4, -525.6, 0.5, 0.045), (-594.0, -518.7, 0.62, 0.055), (-600.9, -511.9, 0.7, 0.05), (-598.6, -514.6, 0.42, 0.045), (-586.9, -526.9, 0.35, 0.045)]
"""Mulden: x, z, Radius, Tiefe"""

HOUSE_DIR = np.array([0.6973, -0.7168])
"""Richtung der Giebelwand; die Platten liegen parallel dazu."""


class Plan:
    """Verlegeplan: Vieleck, Richtung der Reihen, eine Ecke, an der ein Stein beginnt, Länge und Breite, Versatz jeder zweiten Reihe"""

    def __init__(self, ring, along, origin, size, bond=0.0):
        self.ring = ring
        self.along = np.array(along) / np.hypot(*along)
        self.across = np.array([-self.along[1], self.along[0]])
        self.origin, self.size, self.bond = np.array(origin), size, bond

    def at(self, iu, iv, u=0.0, v=0.0):
        """Spielkoordinaten im Stein (iu, iv), u und v von -0,5 bis 0,5"""
        a = (iu + 0.5 + self.bond * (np.asarray(iv) % 2) + u) * self.size[0]
        b = (iv + 0.5 + v) * self.size[1]
        return self.origin + np.multiply.outer(a, self.along) + np.multiply.outer(b, self.across)


PLANS = [Plan(YARD, HOUSE_DIR, (-598.22, -506.58), (0.2, 0.1), 0.5), Plan(NEIGHBOR, HOUSE_DIR, (-590.1, -520.2), (0.5, 0.5)),
         Plan(PATIO, (0.716, 0.698), PATIO[0], (0.5, 0.5))]
"""Hof der 19a: Betonpflaster im Läuferverband. Terrassen der 19 und der 19a: Platten."""
PAVERS = 0


def tile(name):
    return json.loads((ROOT / "public/world/tiles" / name / "tile.json").read_text())


def buildings():
    return [recessed(b["footprint"] if "footprint" in b else b["ring"]) for t in ("-3_-3", "-3_-2") for b in tile(t)["buildings"]]


def recessed(ring):
    """Nimmt die Terrasse aus dem Umriss der 19a: Alles vor der zurückgesetzten Wand fällt weg."""
    (ax, az), (bx, bz) = RECESS
    if min(np.hypot(x + 607.78, z + 496.74) for x, z in ring) > 0.1:
        return ring
    out = lambda x, z: (x - ax) * (az - bz) + (z - az) * (bx - ax)
    kept = [q for q in ring if out(*q) <= 0]
    return kept + [RECESS[1], RECESS[0]]


def lattice(x, z):
    """Verlegeplan (Nummer), Stein (Reihe, Spalte), Lage in ihm (-0,5 bis 0,5) und Abstand zur Fuge für jede Stelle"""
    best = np.full(x.shape, np.inf, np.float32)
    index = np.zeros(x.shape, np.int8)
    for i, p in enumerate(PLANS):
        d = sample(distance([p.ring], 1024), x, z)
        index[d < best] = i
        best = np.minimum(best, d)
    u, v = np.empty(x.shape, np.float32), np.empty(x.shape, np.float32)
    long, wide = np.empty(x.shape, np.float32), np.empty(x.shape, np.float32)
    for i, p in enumerate(PLANS):
        own = index == i
        px, pz = x[own] - p.origin[0], z[own] - p.origin[1]
        v[own] = (px * p.across[0] + pz * p.across[1]) / p.size[1]
        u[own] = (px * p.along[0] + pz * p.along[1]) / p.size[0] - p.bond * (np.floor(v[own]) % 2)
        long[own], wide[own] = p.size
    iu, iv = np.floor(u).astype(int), np.floor(v).astype(int)
    cu, cv = u - iu - 0.5, v - iv - 0.5
    return index, iu, iv, cu, cv, np.minimum((0.5 - np.abs(cu)) * long, (0.5 - np.abs(cv)) * wide)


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


def hedge_ratio(x, z):
    """Abstand zur Mittellinie der nächsten Hecke in halben Heckenbreiten: bis 1 steht man in ihr"""
    survey = json.loads((ROOT / "data/survey/block-1.json").read_text())
    hedges = [h for h in survey["items"] if h["kind"] == "hedge" and h.get("line")]
    return np.min([line_distance(h["line"], np.asarray(x), np.asarray(z))[0] / (h.get("w", 1) / 2) for h in hedges], axis=0)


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
        self.drive = resize(distance([DRIVE, COURT]), n)
        self.paving = resize(distance([YARD, NEIGHBOR, PATIO]), n)
        self.drive = np.maximum(self.drive, -self.paving)
        self.bed = resize(distance([BED, GRAVEL_BED, STRIP]), n)
        self.walls = resize(distance(buildings()), n)
        raw = terrain(self.x, self.z)
        border = np.minimum.reduce([self.x - X0, X0 + SIZE - self.x, self.z - Z0, Z0 + SIZE - self.z])
        calm = smooth(0.0, 2.5, border)
        soft = gaussian_filter(raw, 1.1 / SIZE * n, mode="nearest")
        # Rasen bleibt genau auf dem Gelände, dort wurzelt das Gras des Spiels
        built = smooth(1.2, -0.2, np.minimum.reduce([self.drive, self.paving, self.bed]))
        base = raw + (soft - raw) * calm * built
        middle = [np.array([c]) for c in np.mean(LEVEL, 0)]
        level = float(sample(base.astype(np.float32), *middle)[0])
        # Am Haus und am Nachbarhof bleibt die Höhe, dazwischen läuft die Fläche weich aus
        base += (level - base) * smooth(2.6, 0.5, resize(distance([LEVEL]), n))
        d, side, _ = line_distance(DRIVE_LINE, self.x, self.z)
        self.drive_line = d
        dt, _, _ = line_distance(TRACK, self.x, self.z)
        self.track_line = dt
        on_drive = smooth(0.15, -0.5, self.drive)
        wave = noise(n, 3.2, 11) - 0.5
        off = np.abs(d + wave * 0.35)
        # Zwei Spuren mit flachem Grund, dazwischen eine gewölbte Mitte, außen Kies, den die Reifen aufgeworfen haben
        rut = np.exp(-(((off - 0.78) / 0.2) ** 4))
        relief = on_drive * (-0.045 * rut * (0.6 + 0.55 * noise(n, 4, 12)) + 0.05 * np.exp(-((off / 0.4) ** 2)) * (0.65 + 0.7 * noise(n, 1.6, 19))
                             + 0.032 * np.exp(-(((off - 1.26) / 0.16) ** 2)) * (0.3 + 1.1 * noise(n, 1.1, 26)) + (noise(n, 2.6, 27) - 0.5) * 0.05 * (1 - rut) + (noise(n, 0.9, 13) - 0.5) * 0.026 + (noise(n, 0.22, 14, 2) - 0.5) * 0.008)
        # Am Rand der Fahrfläche liegt der Kies höher, dorthin rollt keiner
        relief += 0.035 * np.exp(-(((self.drive + 0.42 + wave * 0.3) / 0.2) ** 2)) * (0.3 + noise(n, 1.4, 28)) * smooth(0.3, 1.0, self.paving) * smooth(0.0, 0.5, self.walls)
        for x, z, r, depth in HOLES:
            q = np.hypot(self.x - x, self.z - z) / r + (noise(n, 0.5, 15) - 0.5) * 0.5
            relief -= depth * smooth(1.05, 0.3, q)
        track = smooth(1.7, 0.9, dt) * smooth(-0.6, 0.6, self.drive)
        relief += track * (-0.02 + 0.02 * (noise(n, 1.1, 18) - 0.5))
        relief += smooth(0.1, -0.3, self.bed) * (0.03 + (noise(n, 0.3, 16) - 0.5) * 0.035)
        on_slabs = smooth(0.25, -0.2, self.paving)
        # Pflaster senkt sich in flachen Mulden. Tiefere zeigen in der flachen Sonne Wellenbänder über den ganzen Hof
        relief += on_slabs * ((noise(n, 2.4, 17) - 0.5) * 0.018 - 0.012 * smooth(0.6, 0.9, noise(n, 1.7, 29))) * smooth(0.0, 1.0, resize(distance([LEVEL]), n))
        # Unter den Reifen hat sich das Pflaster zur Garage hin gesetzt
        lane = line_distance(GARAGE_LINE, self.x, self.z)[0]
        relief -= on_slabs * smooth(0.0, 1.0, resize(distance([NEIGHBOR]), n)) * 0.011 * np.exp(-(((np.abs(lane) - 0.76) / 0.2) ** 2))
        self.top = (base + relief * calm).astype(np.float32)
        # unter den Platten liegt das Bett tiefer, damit Fugen Tiefe haben; im Pflaster steht der Sand fast bis zur Fase
        self.sanded = smooth(0.12, 0.0, resize(distance([YARD]), n))
        self.ground = (self.top - (0.013 - 0.004 * self.sanded) * smooth(0.12, 0.0, self.paving) * calm).astype(np.float32)
