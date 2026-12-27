"""Dächer, Poolhalle und Beete der Höfe an der Neuburger Straße, Maße aus Luftbild und Höhenmodell."""
import math
import random
import numpy as np
from garden import leaf_tuft
from kit import WATER, srgb


def pool_hall(m, l=6.5, w=3.4, top=1.3):
    """Eingelassenes Becken unter einer Schiebehalle aus vier gewölbten Elementen. Länge auf x."""
    # Das Becken ist eingelassen, das Pflaster hat dort aber kein Loch: Der Rand steht etwas höher, das Wasser liegt
    # dicht über dem Boden und damit sichtbar unter der Kante.
    m.mat('concrete', '#d8d4c8', 0.8)
    rim, lift = 0.42, 0.06
    inner = (l - 2 * rim + 0.5, w - 2 * rim + 0.24)
    for s in (-1, 1):
        m.box((l + 0.5, 0.15, rim), (0, 0.03, s * (w / 2 - rim / 2 + 0.12)), bevel=0.012)
        m.box((rim, 0.15, w - 2 * rim + 0.24), (s * (l / 2 - rim / 2 + 0.25), 0.03, 0), bevel=0.012)
    water(m, inner)
    m.push((0, lift, 0))
    for s in (-1, 1):
        # Laufschienen
        m.mat('metal', '#c3c8c8', 0.4, 0.7).box((l + 0.4, 0.025, 0.09), (0, 0.055, s * (w / 2 + 0.03)), bevel=0.004)
    n, parts = 14, 4
    span = l / parts
    for k in range(parts):
        x0, x1 = -l / 2 + k * span - (0.04 if k else 0), -l / 2 + (k + 1) * span
        shrink = 0.035 * k
        hw, ht = w / 2 - shrink, top - shrink * 0.8
        def arc(t):
            # Flacher Korbbogen: Wand steigt steil an, der Scheitel ist flach.
            c, s = math.cos(t), math.sin(t)
            return ht * math.copysign(abs(s) ** 0.8, s) + 0.07, hw * math.copysign(abs(c) ** 0.72, c)
        angles = [math.pi * i / n for i in range(n + 1)]
        line = [arc(t) for t in angles]
        m.mat('plain', '#e2e2da', 0.45)
        for x in (x0, (x0 + x1) / 2, x1):
            m.tube([[x, y, z] for y, z in line], 0.02 if x != (x0 + x1) / 2 else 0.013, 6)
        for i in (0, 3, 5, 9, 11, n):
            y, z = line[i]
            m.rod([x0, y, z], [x1, y, z], 0.013, 5)
        film(m, [[x0, y, z] for y, z in line], [[x1, y, z] for y, z in line], (24, 4, 1)[m.q], k + 1, bays=2)
    # Stirnseiten
    for x, shrink, s in ((-l / 2, 0, -1), (l / 2, 0.105, 1)):
        hw, ht = w / 2 - shrink, top - shrink * 0.8
        P = [[x, 0.07, 0]] + [[x, ht * math.sin(math.pi * i / n) ** 0.8 + 0.07, hw * math.copysign(abs(math.cos(math.pi * i / n)) ** 0.72, math.cos(math.pi * i / n))] for i in range(n + 1)]
        edge = P[1:]
        film(m, [[x, 0.07, p[2]] for p in edge], edge, (12, 3, 1)[m.q], 9, flip=s > 0)
        m.mat('plain', '#e2e2da', 0.45)
        for z in (-0.45, 0.45):
            m.rod([x, 0.07, z], [x, ht * 0.97, z], 0.014, 5)
    m.pop()
    m.solid((0, 0.5, 0), (l, 0.95, w * 0.94), climb=True).solid((0, 1.1, 0), (l, 0.26, w * 0.6), climb=True)


def water(m, size, y=0.065):
    """Beckenwasser: über den flachen Stufen am einen Ende und an den Wänden hell, in der Mitte tiefer."""
    nx, nz = ((16, 8), (6, 3), (1, 1))[m.q]
    x, z = np.meshgrid(np.linspace(-0.5, 0.5, nx + 1) * size[0], np.linspace(-0.5, 0.5, nz + 1) * size[1], indexing='ij')
    edge = np.minimum(size[0] / 2 - abs(x), size[1] / 2 - abs(z))
    steps = np.clip(np.floor((x + size[0] / 2) / 0.35) / 4, 0, 1)
    deep = np.clip(edge / 0.35, 0, 1) * 0.5 * (1 + steps)
    k = nz + 1
    idx = [v for i in range(nx) for j in range(nz) for v in (i * k + j, i * k + j + 1, (i + 1) * k + j + 1, i * k + j, (i + 1) * k + j + 1, (i + 1) * k + j)]
    m.mat('plain', '#ffffff', WATER).add(np.stack([x, np.full_like(x, y), z], 2).reshape(-1, 3), np.tile([0.0, 1.0, 0.0], (x.size, 1)), np.stack([x, z], 2).reshape(-1, 2), idx)
    light, dark = np.array(srgb('#7fcac6')), np.array(srgb('#14707c'))
    m.parts['kit'][-1][3][:] = (light + deep[..., None] * (dark - light)).reshape(-1, 3)


def film(m, a, b, n, seed, flip=False, bays=1):
    """Folie zwischen zwei Kantenzügen, an `bays` Feldern zwischen den Bügeln nach innen durchhängend: knittrig, unten verdreckt, darüber beschlagen, oben klarer."""
    A, B = np.array(a, float), np.array(b, float)
    if m.q == 0:
        # Kanten feiner teilen, damit Knitter und Schmutz Platz haben
        t = np.arange(0, len(A) - 0.5, 0.5)
        A, B = (np.stack([np.interp(t, range(len(e)), e[:, c]) for c in range(3)], 1) for e in (A, B))
    k = len(A)
    s = np.linspace(0, 1, n + 1)[:, None, None]
    p = A * (1 - s) + B * s
    def facing(p):
        normal = np.cross(np.gradient(p, axis=0), np.gradient(p, axis=1))
        normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-9)
        return -normal if flip else normal
    normal = facing(p)
    # Abstand zum nächsten Bügel, 0 am Bügel, 1 in der Feldmitte
    slack = np.abs(np.sin(np.pi * bays * s)) * np.ones((1, k, 1))
    if m.q == 0:
        # Zwischen den Bügeln hängt die Folie durch, Zugfalten laufen schräg von einem zum anderen.
        t = np.linspace(0, 1, k)[None, :, None]
        pull = np.sin(t * 34 + seed * 2.1 + 5 * s + 1.4 * np.sin(t * 11 + seed)) * np.sin(t * 7 + 3 * s + seed)
        p = p - normal * slack * (0.028 if bays > 1 else 0.012) + normal * slack ** 0.5 * 0.014 * pull
        normal = facing(p)
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    wave = lambda f, g, h: np.sin(x * f + seed * 1.7 + 1.3 * np.sin(y * g + z * 2.1)) * np.sin(z * h + y * g + seed)
    if m.q == 0:
        normal = normal + 0.3 * np.stack([wave(9, 5, 7), wave(5, 8, 11), wave(13, 4, 6)], 2) + 0.2 * np.stack([wave(31, 17, 23), wave(19, 29, 21), wave(23, 13, 37)], 2)
    speck = 0.5 + 0.5 * wave(14, 3, 9)
    runs = 0.5 + 0.5 * np.sin(x * 23 + z * 19 + 2 * np.sin(x * 7 + z * 5 + seed))
    dirt = np.clip((0.36 + 0.14 * speck + 0.2 * runs - y) / 0.34, 0, 1)
    mist = np.clip((0.75 - y) / 0.5, 0, 1) * (1 - dirt) * (0.35 + 0.65 * speck * runs)
    clear, grey, brown = (np.array(srgb(c)) for c in ('#dfe7e8', '#f3f5f2', '#6d694f'))
    color = clear + mist[..., None] * (grey - clear)
    color = color + 0.8 * dirt[..., None] * (brown - color)
    # Glanzstreifen: Die straffe Folie spiegelt den Himmel entlang der Bügel, an jeder Falte unterbrochen.
    along = np.linspace(0, 1, k)[None, :] * np.ones((n + 1, 1))
    bend = 0.012 * np.sin(s[..., 0] * 9 + seed) + 0.02 * np.sin(s[..., 0] * 3.1 + seed * 2)
    streak = sum(w * np.exp(-(((along + bend * f - c) / d) ** 2)) for c, d, w, f in ((0.24, 0.022, 1, 1), (0.31, 0.01, 0.6, 1.6), (0.68, 0.014, 0.6, 1.3), (0.76, 0.024, 1, 1)))
    streak = streak * np.clip(0.65 + 0.5 * wave(5, 2, 4), 0, 1)
    if bays == 1:
        # Die Stirnseiten spiegeln in schrägen Bahnen.
        slant = along + 0.16 * s[..., 0] + bend
        streak = sum(w * np.exp(-(((slant - c) / d) ** 2)) for c, d, w in ((0.2, 0.035, 1), (0.27, 0.012, 0.8), (0.63, 0.02, 0.7), (0.72, 0.05, 1))) * np.clip(s[..., 0] * 1.6 - 0.2, 0, 1)
    # Zugfalten als schmale helle Grate, am Bügel am stärksten
    fold = np.clip(np.sin(along * 46 + seed * 2.1 + 6 * s[..., 0] + 1.4 * np.sin(along * 11 + seed)), 0, 1) ** 8 * (1 - 0.6 * slack[..., 0])
    color = np.clip(color + np.clip(streak + 0.6 * fold, 0, 1)[..., None] * (np.array([0.95, 1.0, 1.0]) - color), 0, 1)
    # Am Bügel liegt die Folie doppelt und fängt Schmutz.
    seam = (1 - slack[..., 0]) ** 6
    cover = np.clip(0.21 + 0.17 * mist + 0.5 * dirt + 0.05 * speck + 0.26 * seam + 0.5 * streak + 0.28 * fold, 0, 0.92)
    idx = [v for i in range(n) for j in range(k - 1) for v in (i * k + j, (i + 1) * k + j, (i + 1) * k + j + 1, i * k + j, (i + 1) * k + j + 1, i * k + j + 1)]
    if flip:
        idx = idx[::-1]
    m.mat('plain', '#ffffff', 0.12).add(p.reshape(-1, 3), normal.reshape(-1, 3), np.stack([x + z, y + z], 2).reshape(-1, 2), idx, 'veil')
    _, _, _, c, mat, _ = m.parts['veil'][-1]
    c[:] = color.reshape(-1, 3)
    mat[:, 1] = (0.17 + 0.12 * mist + 0.6 * dirt).reshape(-1)
    mat[:, 3] = cover.reshape(-1)


SLATE = '#4a4f55'


def post_roof(m, w, d, h, color=SLATE):
    """Holzdach auf vier Pfosten. Front nach +z, Gefälle nach hinten."""
    dark = '#5a4433'
    m.mat('wood', dark, 0.85)
    sx, sz = w / 2 - 0.18, d / 2 - 0.2
    slope = 0.09
    for x in (-1, 1):
        for z in (-1, 1):
            # Pfosten und Kopfbänder reichen bis an den Balken, der mit dem Dach geneigt höher oder tiefer liegt.
            top = h - 0.11 + z * sz * slope
            m.box((0.12, top, 0.12), (x * sx, top / 2, z * sz), bevel=0.006)
            # Kopfbänder
            m.push((x * (sx - 0.22), top - 0.24, z * sz), (0, 0, x * 45)).box((0.07, 0.62, 0.07), bevel=0.004).pop()
            m.mat('metal', '#8f9596', 0.5, 0.7).box((0.14, 0.12, 0.14), (x * sx, 0.05, z * sz), bevel=0.004).mat('wood', dark, 0.85)
            m.solid((x * sx, h / 2, z * sz), (0.12, h, 0.12), climb=True)
    for z in (-1, 1):
        m.box((w, 0.16, 0.1), (0, h - 0.04 + z * sz * slope, z * sz), bevel=0.006)
    n = round(w / 0.62)
    tilt = -math.degrees(math.atan(slope))
    for i in range(n + 1):
        x = -w / 2 + 0.05 + i * (w - 0.1) / n
        m.box((0.07, 0.12, d + 0.1), (x, h + 0.09, 0), (tilt, 0, 0), bevel=0.004)
    m.push((0, h + 0.17, 0), (tilt, 0, 0))
    m.mat('concrete', color, 0.95).box((w + 0.12, 0.03, d + 0.2), (0, 0, 0), bevel=0.004)
    if color == SLATE:
        # Helle Latten halten die Dachbahn fest.
        m.mat('wood', '#b9b2a4', 0.9)
        for z in (-0.33, 0.0, 0.33):
            m.box((w + 0.1, 0.03, 0.06), (0, 0.03, z * d), bevel=0.003)
    m.mat('wood', dark, 0.85)
    for x in (-1, 1):
        m.box((0.03, 0.17, d + 0.24), (x * (w / 2 + 0.07), -0.05, 0), bevel=0.003)
    for z in (-1, 1):
        m.box((w + 0.17, 0.17, 0.03), (0, -0.05, z * (d / 2 + 0.11)), bevel=0.003)
    m.pop()
    m.solid((0, h + 0.14, 0), (w + 0.1, 0.18, d + 0.1), climb=True)


def vegetable_bed(m, l=8.8, w=3.0):
    """Gemüsebeet mit Einfassung aus hellen Platten und drei Frühbeeten. Länge auf x."""
    rng = random.Random(21)
    m.mat('soil', '#3b2d22', 1.0)
    m.box((l, 0.1, w), (0, 0.0, 0), bevel=0.02)
    # Reihen quer zur Länge
    x = -l / 2 + 0.35
    colors = ['#6f8f3c', '#86a350', '#577a35', '#7d9a44', '#5d8040']
    row = 0
    while x < l / 2 - 0.25:
        frame = any(abs(x - f) < 0.7 for f in (-3.6, -0.7, 3.75))
        if not frame:
            m.mat('soil', '#46362a', 1.0).push((x, 0.05, 0), (90, 0, 0)).lathe([(0.17, -w / 2 + 0.15), (0.17, w / 2 - 0.15)], 10, arc=360, crease=80).pop()
            count = 9 if row % 3 else 6
            for i in range(count):
                z = -w / 2 + 0.3 + i * (w - 0.6) / (count - 1)
                if rng.random() < 0.88:
                    leaf_tuft(m, (x + rng.uniform(-0.04, 0.04), 0.2, z), 0.09 + 0.05 * (row % 3), 0.16 + 0.12 * ((row * 5) % 4), colors[row % 5], 6, row * 20 + i, (row * 3) % 4)
        x += 0.42
        row += 1
    m.mat('concrete', '#b9b3a6', 0.95)
    for s in (-1, 1):
        for i in range(round(l / 0.5)):
            m.box((0.485, 0.17, 0.055), (-l / 2 + 0.25 + i * l / round(l / 0.5), 0.045 + rng.uniform(-0.012, 0.012), s * (w / 2 + 0.03)), (0, rng.uniform(-1.2, 1.2), rng.uniform(-1, 1)), bevel=0.006)
        for i in range(round(w / 0.5)):
            m.box((0.055, 0.17, 0.485), (s * (l / 2 + 0.03), 0.045 + rng.uniform(-0.012, 0.012), -w / 2 + 0.25 + i * w / round(w / 0.5)), bevel=0.006)
    for f, long, high in ((-3.6, 2.8, 1.25), (-0.7, 2.1, 0.32), (3.75, 2.0, 0.46)):
        cold_frame(m, f, long, high)


def cold_frame(m, x, long, high):
    """Hell gerahmtes Frühbeet, quer zur Länge des Beets, mit schrägem Deckel."""
    w, front = 1.15, high * 0.72
    m.push((x, 0.04, 0))
    m.mat('plain', '#e6e5de', 0.5)
    r = 0.045
    for sz in (-1, 1):
        z = sz * long / 2
        m.box((r, high, r), (-w / 2, high / 2, z), bevel=0.004).box((r, front, r), (w / 2, front / 2, z), bevel=0.004).box((w, r, r), (0, 0.03, z), bevel=0.004)
        m.rod([-w / 2, high, z], [w / 2, front, z], 0.024, 6)
    for sx, y in ((-1, high), (1, front)):
        m.box((r, r, long), (sx * w / 2, y, 0), bevel=0.004).box((r, r, long), (sx * w / 2, 0.03, 0), bevel=0.004)
    for z in (-long / 6, long / 6):
        m.rod([-w / 2, high + 0.01, z], [w / 2, front + 0.01, z], 0.016, 5)
    m.mat('plain', '#d3ddd6', 0.15, 0, 0.45)
    n = math.hypot(w, high - front)
    m.quad([[-w / 2, high, long / 2], [w / 2, front, long / 2], [w / 2, front, -long / 2], [-w / 2, high, -long / 2]], None, 'veil', [(high - front) / n, w / n, 0])
    for sx, y in ((-1, high), (1, front)):
        m.quad([[sx * w / 2, 0.03, sx * long / 2], [sx * w / 2, 0.03, -sx * long / 2], [sx * w / 2, y, -sx * long / 2], [sx * w / 2, y, sx * long / 2]], None, 'veil')
    for sz in (-1, 1):
        z = sz * long / 2
        m.quad([[-sz * w / 2, 0.03, z], [sz * w / 2, 0.03, z], [sz * w / 2, front if sz > 0 else high, z], [-sz * w / 2, high if sz > 0 else front, z]], None, 'veil')
    for i in range(6):
        leaf_tuft(m, (-0.25 + 0.5 * (i % 2), 0.05, (i // 2 - 1) * long / 3.4), 0.15, min(0.24 + 0.4 * high, 0.7), ('#6f8f3c', '#86a350')[i % 2], 8, i + int(long * 10), i % 4)
    m.solid((0, front / 2, 0), (w, front, long), climb=True)
    m.pop()


def manhole(m):
    """Gusseiserner Schachtdeckel mit Betonfüllung, bündig in der Fahrbahn."""
    m.mat('rust', '#5c5751', 0.7, 0.35).lathe([(0.395, -0.03), (0.395, 0.002), (0.39, 0.005), (0.325, 0.006), (0.322, -0.002), (0.315, -0.002), (0.312, 0.006), (0.262, 0.006)], 40, crease=30)
    m.mat('concrete', '#8d8a83', 0.95).lathe([(0.262, 0.004), (0, 0.004)], 32)
    m.mat('rust', '#4f4a45', 0.7, 0.35)
    for i in range(8):
        m.push(rot=(0, i * 45, 0)).box((0.03, 0.006, 0.07), (0, 0.0055, 0.287), bevel=0.002).pop()


def gully(m):
    """Straßeneinlauf: rechteckiger Gussrost, längs am Bordstein, auf Höhe der Rinne, die 9 mm über der Fahrbahn liegt."""
    m.mat('plain', '#14120f', 0.95).box((0.46, 0.012, 0.26), (0, 0.009, 0), bevel=0)
    m.mat('rust', '#5c5751', 0.7, 0.35)
    for s in (-1, 1):
        m.box((0.52, 0.04, 0.035), (0, 0, s * 0.1425), bevel=0.002)
        m.box((0.035, 0.04, 0.25), (s * 0.2425, 0, 0), bevel=0.002)
    for i in range(9):
        m.box((0.022, 0.02, 0.25), ((i - 4) * 0.05, 0.009, 0), bevel=0.002)


def litter(m, l=1.3, d=0.5, seed=1, leaves=38):
    """Was sich am Fuß von Tonnen und Töpfen sammelt: ein Schleier aus Erde, dürres Laub, Steinchen. Länge auf x, Wand hinten."""
    rng = random.Random(seed)
    if m.q < 2:
        nx, nz = ((16, 8), (6, 3))[m.q]
        x, z = np.meshgrid(np.linspace(-0.5, 0.5, nx + 1) * l, np.linspace(-0.5, 0.5, nz + 1) * d, indexing='ij')
        edge = np.clip(1 - np.abs(x) / (l / 2), 0, 1) ** 0.6 * np.clip((d / 2 - z) / d, 0, 1) ** 1.2
        spots = 0.6 + 0.25 * np.sin(x * 17 + seed + 2 * np.sin(z * 13)) + 0.2 * np.sin(z * 23 + x * 9 + seed)
        k = nz + 1
        idx = [v for i in range(nx) for j in range(nz) for v in (i * k + j, i * k + j + 1, (i + 1) * k + j + 1, i * k + j, (i + 1) * k + j + 1, (i + 1) * k + j)]
        m.mat('soil', '#4a3a2a', 0.98).add(np.stack([x, np.full_like(x, 0.008), z], 2).reshape(-1, 3), np.tile([0.0, 1.0, 0.0], (x.size, 1)), np.stack([x, z], 2).reshape(-1, 2) * 1.5, idx, 'veil')
        m.parts['veil'][-1][4][:, 3] = np.clip(edge * spots * 0.85, 0, 0.8).reshape(-1)
    for i in range((leaves, leaves // 3, 3)[m.q]):
        # Laub weht an die Wand: hinten dicht, vorn einzeln.
        at = (rng.uniform(-0.48, 0.48) * l, rng.uniform(0.01, 0.016), -d / 2 + 0.03 + (d - 0.06) * rng.random() ** 2)
        s = rng.uniform(0.024, 0.042)
        m.push(at, (rng.uniform(-9, 9), rng.uniform(0, 360), rng.uniform(-9, 9)))
        m.mat('plain', rng.choice(['#6f4c2a', '#8a6233', '#5a3d25', '#9a7a3e', '#7a5a30', '#a8873f']), 0.9)
        # Eiförmiges Blatt, an der Mittelrippe leicht geknickt, Spitze und Stiel hochgerollt.
        bend, roll = rng.uniform(0.05, 0.2) * s, rng.uniform(0.05, 0.35) * s
        rows = ((-1.25, 0.0), (-0.75, 0.42), (-0.1, 0.62), (0.6, 0.42), (1.3, 0.0))
        P = [[side * w * s, bend * abs(side) * w * 2 + roll * z * z, z * s] for z, w in rows for side in (-1, 0, 1)]
        faces = [v for r in range(4) for c in range(2) for q in [r * 3 + c] for v in (q, q + 3, q + 4, q, q + 4, q + 1)]
        m.add(P, [[0, 1, 0]] * 15, [[p[0] * 4, p[2] * 4] for p in P], faces, 'cut')
        m.pop()
    if m.q == 0:
        for i in range(12):
            m.mat('stone', rng.choice(['#8d877b', '#6f6a62', '#a59c8c']), 0.95).ball(rng.uniform(0.004, 0.011), (rng.uniform(-0.45, 0.45) * l, 0.004, rng.uniform(-0.45, 0.4) * d), 5, 0.6)


def pump_box(m):
    """Weißer Kunststoffkasten der Pooltechnik."""
    m.mat('plain', '#dfdfd8', 0.55).loft([(0, 0.44, 0.3, 0.05), (0.46, 0.42, 0.285, 0.05)], crease=30)
    m.loft([(0.45, 0.455, 0.32, 0.055), (0.5, 0.455, 0.32, 0.055), (0.545, 0.41, 0.27, 0.07), (0.555, 0.36, 0.22, 0.07)], crease=50)
    m.mat('plain', '#9a9c98', 0.6)
    for i in range(5):
        m.box((0.3, 0.012, 0.012), (0, 0.16 + i * 0.035, 0.296), bevel=0.002)
    m.solid((0, 0.28, 0), (0.88, 0.56, 0.6), climb=True)


def sand_shell(m):
    """Runde Sandmuschel aus blassgrünem Kunststoff mit Sand."""
    m.mat('plain', '#a9bd9c', 0.6).lathe([(0, 0), (0.4, 0), (0.47, 0.06), (0.5, 0.18), (0.52, 0.2), (0.5, 0.215), (0.47, 0.2), (0.45, 0.1)], 32, crease=50)
    m.mat('soil', '#c2ab82', 1.0).lathe([(0.46, 0.13), (0.25, 0.15), (0, 0.145)], 24, crease=80)
    m.solid((0, 0.1, 0), (0.8, 0.2, 0.8))


def toy_slab(m):
    """Flache rosa Kinderrutsche, umgelegt."""
    m.mat('plain', '#d49a94', 0.6)
    m.box((1.28, 0.05, 0.4), (0, 0.09, 0), bevel=0.02)
    for s in (-1, 1):
        m.box((1.3, 0.14, 0.05), (0, 0.11, s * 0.215), bevel=0.02)
        m.box((0.12, 0.07, 0.36), (s * 0.45, 0.035, 0), bevel=0.012)
    m.solid((0, 0.09, 0), (1.3, 0.18, 0.48))


def toy_table(m):
    """Kindertisch mit zwei Bänken aus verblichenem rosa Kunststoff."""
    m.mat('plain', '#d49a94', 0.6)
    m.box((0.78, 0.035, 0.46), (0, 0.46, 0), bevel=0.014)
    for s in (-1, 1):
        m.box((0.78, 0.035, 0.22), (0, 0.27, s * 0.42), bevel=0.014)
        m.push((s * 0.3, 0.24, 0)).box((0.05, 0.42, 0.34), bevel=0.012).pop()
        for z in (-1, 1):
            m.box((0.05, 0.05, 0.34), (s * 0.3, 0.235, z * 0.3), bevel=0.01).box((0.05, 0.27, 0.05), (s * 0.3, 0.135, z * 0.45), bevel=0.01)
    m.solid((0, 0.46, 0), (0.78, 0.05, 0.46)).solid((0, 0.25, 0.42), (0.78, 0.06, 0.22)).solid((0, 0.25, -0.42), (0.78, 0.06, 0.22))


MODELS = {
    'poolhalle': pool_hall, 'holzdach': lambda m: post_roof(m, 2.9, 2.75, 2.1), 'carport': lambda m: post_roof(m, 5.0, 2.75, 2.1, '#6d5346'),
    'kanaldeckel': manhole, 'strasseneinlauf': gully, 'laubrand': litter, 'laubrand-kurz': lambda m: litter(m, 0.7, 0.42, 5, 20), 'pooltechnik': pump_box, 'sandmuschel': sand_shell, 'spielbrett': toy_slab,
    'gemuesebeet': vegetable_bed, 'kindertisch': toy_table,
}
