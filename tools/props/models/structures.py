"""Dächer, Poolhalle und Beete der Höfe an der Neuburger Straße, Maße aus Luftbild und Höhenmodell."""
import math
import random
from garden import leaf_tuft


def pool_hall(m, l=6.5, w=3.4, top=1.3):
    """Eingelassenes Becken unter einer Schiebehalle aus vier gewölbten Elementen. Länge auf x."""
    m.mat('concrete', '#d8d4c8', 0.8)
    rim = 0.42
    for s in (-1, 1):
        m.box((l + 0.5, 0.09, rim), (0, 0.0, s * (w / 2 - rim / 2 + 0.12)), bevel=0.012)
        m.box((rim, 0.09, w - 2 * rim + 0.24), (s * (l / 2 - rim / 2 + 0.25), 0.0, 0), bevel=0.012)
        # Laufschienen
        m.mat('metal', '#c3c8c8', 0.4, 0.7).box((l + 0.4, 0.025, 0.09), (0, 0.055, s * (w / 2 + 0.03)), bevel=0.004).mat('concrete', '#d8d4c8', 0.8)
    m.mat('plain', '#4fa3bd', 0.05).box((l - 2 * rim + 0.5, 0.02, w - 2 * rim + 0.24), (0, 0.012, 0), bevel=0)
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
        m.mat('metal', '#dfe3e2', 0.4, 0.45)
        for x in (x0, (x0 + x1) / 2, x1):
            m.tube([[x, y, z] for y, z in line], 0.02 if x != (x0 + x1) / 2 else 0.013, 6)
        for i in (0, 3, 5, 9, 11, n):
            y, z = line[i]
            m.rod([x0, y, z], [x1, y, z], 0.013, 5)
        m.mat('plain', '#d5e0dc', 0.12, 0, 0.42)
        for (ya, za), (yb, zb) in zip(line, line[1:]):
            size = math.hypot(yb - ya, zb - za)
            m.quad([[x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb]], None, 'veil', [0, -(zb - za) / size, (yb - ya) / size])
    # Stirnseiten
    for x, shrink, s in ((-l / 2, 0, -1), (l / 2, 0.105, 1)):
        hw, ht = w / 2 - shrink, top - shrink * 0.8
        P = [[x, 0.07, 0]] + [[x, ht * math.sin(math.pi * i / n) ** 0.8 + 0.07, hw * math.copysign(abs(math.cos(math.pi * i / n)) ** 0.72, math.cos(math.pi * i / n))] for i in range(n + 1)]
        I = [v for i in range(1, n + 1) for v in ((0, i, i + 1) if s < 0 else (0, i + 1, i))]
        m.mat('plain', '#d5e0dc', 0.12, 0, 0.42).add(P, [[s, 0, 0]] * len(P), [[p[2], p[1]] for p in P], I, 'veil')
        m.mat('metal', '#dfe3e2', 0.4, 0.45)
        for z in (-0.45, 0.45):
            m.rod([x, 0.07, z], [x, ht * 0.97, z], 0.014, 5)
    m.solid((0, 0.5, 0), (l, 0.95, w * 0.94), climb=True).solid((0, 1.1, 0), (l, 0.26, w * 0.6), climb=True)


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
    m.mat('rust', '#5c5751', 0.7, 0.35).lathe([(0.395, 0.0), (0.39, 0.012), (0.325, 0.014), (0.322, 0.006), (0.315, 0.006), (0.312, 0.014), (0.262, 0.014)], 40, crease=30)
    m.mat('concrete', '#8d8a83', 0.95).lathe([(0.262, 0.011), (0, 0.011)], 32)
    m.mat('rust', '#4f4a45', 0.7, 0.35)
    for i in range(8):
        m.push(rot=(0, i * 45, 0)).box((0.03, 0.006, 0.07), (0, 0.0135, 0.287), bevel=0.002).pop()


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
    'kanaldeckel': manhole, 'pooltechnik': pump_box, 'sandmuschel': sand_shell, 'spielbrett': toy_slab,
    'gemuesebeet': vegetable_bed, 'kindertisch': toy_table,
}
