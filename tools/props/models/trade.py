"""Rund um Markt, Baustoffhof und Parkplätze in Block 4: Einkaufswagen, Paletten, Säcke, Mulde, Becken, Glaspergola."""
import math
import random
import numpy as np
from kit import srgb
from structures import water


def cart(m, x, z, push):
    """Einkaufswagen, die Front zeigt nach -z. `push` ist der Schub in den nächsten hinein."""
    m.push((x, 0, z))
    w, front, low, high, back, top = 0.27, -0.42, 0.52, 0.62, 0.4, 0.98
    m.mat('metal', '#c3c8c9', 0.3, 0.8)
    sides = [([-w * 0.78, low, front], [-w, high - 0.08, back], [-w, top - 0.03, back], [-w * 0.78, top - 0.12, front]),
             ([w, high - 0.08, back], [w * 0.78, low, front], [w * 0.78, top - 0.12, front], [w, top - 0.03, back]),
             ([w * 0.78, low, front], [-w * 0.78, low, front], [-w * 0.78, top - 0.12, front], [w * 0.78, top - 0.12, front]),
             ([-w * 0.78, low, front], [w * 0.78, low, front], [w, high - 0.08, back], [-w, high - 0.08, back])]
    m.mat('rodmesh', '#c6cbcc', 0.35, 0.75)
    for q in sides:
        m.quad(q, [0, 0, 2.2, 1.1], 'veil')
    m.mat('metal', '#c3c8c9', 0.3, 0.8)
    if m.q < 2:
        m.tube([q[3] for q in (sides[0],)] + [sides[0][2], sides[1][3], sides[1][2]], 0.007, 5, closed=True)
        for s in (-1, 1):
            m.tube([[s * w, top - 0.03, back], [s * w, 0.62, back - 0.06], [s * 0.25, 0.16, back - 0.02], [s * 0.19, 0.13, front + 0.08]], 0.011, 5)
            m.mat('plain', '#2a2d2f', 0.7)
            for z1 in (back - 0.04, front + 0.1):
                m.cyl(0.055, 0.03, (s * (0.25 if z1 > 0 else 0.19) - 0.015, 0.06, z1), (0, 0, 90), 10)
            m.mat('metal', '#c3c8c9', 0.3, 0.8)
    m.mat('plain', '#b3392c', 0.45).rod([-w, top + 0.02, back + 0.05], [w, top + 0.02, back + 0.05], 0.015, 7)
    m.pop()


def cart_shelter(m, l=5.4, d=2.1):
    """Unterstand für Einkaufswagen: Stahlrahmen, gewölbtes Dach aus rötlichem Kunststoff, zwei Reihen Wagen."""
    for s in (-1, 1):
        for i in range(4):
            x = -l / 2 + 0.06 + i * (l - 0.12) / 3
            m.mat('metal', '#8f9698', 0.45, 0.7)
            if s < 0:
                m.box((0.07, 2.12, 0.07), (x, 1.06, -d / 2 + 0.05), bevel=0.006).box((0.16, 0.012, 0.16), (x, 0.012, -d / 2 + 0.05), bevel=0.002)
                m.tube([[x, 2.08 + 0.32 * math.sin(math.pi * t / 8) + 0.02 * t, -d / 2 + 0.05 + (d - 0.1) * t / 8] for t in range(9)], 0.025, 6)
            elif i in (0, 3):
                m.box((0.07, 2.26, 0.07), (x, 1.13, d / 2 - 0.05), bevel=0.006)
    n, k = ((24, 10), (8, 6), (1, 3))[m.q]
    x, t = np.meshgrid(np.linspace(-l / 2 - 0.08, l / 2 + 0.08, n + 1), np.linspace(0, 1, k + 1), indexing='ij')
    y = 2.13 + 0.32 * np.sin(np.pi * t) + 0.16 * t + (0.008 * np.sin(x * 40) if m.q == 0 else 0)
    z = -d / 2 - 0.05 + (d + 0.1) * t
    P = np.stack([x, y, z], 2).reshape(-1, 3)
    N = np.stack([0 * t, np.ones_like(t), -(0.32 * np.pi * np.cos(np.pi * t) + 0.16) / d], 2).reshape(-1, 3)
    I = [v for i in range(n) for j in range(k) for v in (i * (k + 1) + j, i * (k + 1) + j + 1, (i + 1) * (k + 1) + j + 1, i * (k + 1) + j, (i + 1) * (k + 1) + j + 1, (i + 1) * (k + 1) + j)]
    m.mat('plain', '#8c3b30', 0.35).add(P, N, P[:, [0, 2]], I).add(P - [0, 0.012, 0], -N, P[:, [0, 2]], I[::-1])
    m.mat('metal', '#8f9698', 0.45, 0.7).box((l + 0.1, 0.09, 0.06), (0, 2.26, d / 2 - 0.05), bevel=0.006).box((l, 0.06, 0.05), (0, 2.08, -d / 2 + 0.05), bevel=0.006)
    m.mat('plain', '#dfe3e2', 0.2)
    m.mat('metal', '#b9bfc0', 0.35, 0.8)
    for z1 in (-0.92, 0.02, 0.96):
        m.tube([[-l / 2 + 0.3, 0, z1], [-l / 2 + 0.3, 0.34, z1], [l / 2 - 0.2, 0.34, z1], [l / 2 - 0.2, 0, z1]], 0.02, 6)
    rng = random.Random(4)
    m.push(rot=(0, 90, 0))
    for z1, count in ((-0.45, 11), (0.49, 7)):
        for i in range(count):
            cart(m, -z1 + rng.uniform(-0.012, 0.012), -l / 2 + 0.75 + i * 0.27, 0)
    m.pop()
    # Die Rückseite ist offen, dort stehen nur Pfosten.
    for i in range(4):
        x = -l / 2 + 0.06 + i * (l - 0.12) / 3
        m.solid((x, 1.05, -d / 2 + 0.05), (0.1, 2.1, 0.1))
        if i in (0, 3):
            m.solid((x, 1.05, d / 2 - 0.05), (0.1, 2.1, 0.1))
    m.solid((-0.58, 0.55, -0.45), (3.6, 1.0, 0.6)).solid((-1.12, 0.55, 0.49), (2.5, 1.0, 0.6)).solid((0, 2.35, 0), (l, 0.3, d), climb=True)


def pallet(m, w=1.2, d=0.8):
    m.mat('wood', '#a98d66', 0.95)
    for x in (-w / 2 + 0.05, 0, w / 2 - 0.05):
        m.box((0.1, 0.1, d), (x, 0.05, 0), bevel=0.003)
    for i in range(5):
        m.box((w, 0.022, 0.13), (0, 0.111, (i - 2) * (d - 0.13) / 4), bevel=0.002)


def stones(m):
    """Palette mit Pflastersteinen, von zwei Bändern gehalten; die oberste Lage ist angebrochen."""
    pallet(m)
    rng = random.Random(11)
    nx, nz, ny = (6, 4, 6) if m.q == 0 else (1, 1, 1)
    w, d, h = 1.14, 0.78, 0.84
    if m.q:
        m.mat('concrete', '#a39e95', 0.95).box((w, h, d), (0, 0.122 + h / 2, 0))
    else:
        for y in range(ny):
            for x in range(nx):
                for z in range(nz):
                    if 0 < x < nx - 1 and 0 < z < nz - 1 and y < ny - 1:
                        continue
                    if y == ny - 1 and x > 3 and z < 3:
                        continue
                    shade = rng.uniform(0.82, 1.14)
                    m.mat('concrete', [min(1, c * shade) for c in srgb(rng.choice(['#a39e95', '#9a948a', '#aca79d']))], 0.95)
                    m.box((w / nx - 0.006, h / ny - 0.006, d / nz - 0.006), ((x + 0.5) * w / nx - w / 2, 0.122 + (y + 0.5) * h / ny, (z + 0.5) * d / nz - d / 2), bevel=0.006)
    m.mat('plain', '#1f2426', 0.5)
    for x in (-0.3, 0.1):
        m.box((0.016, h + 0.002, d + 0.004), (x, 0.123 + h / 2, 0), bevel=0)
    m.solid((0, 0.48, 0), (1.18, 0.96, 0.8), climb=True)


def sacks(m):
    """Palette mit Zementsäcken unter heller Haube"""
    pallet(m)
    rng = random.Random(5)
    rows = 6
    for y in range(rows):
        for x in (-0.3, 0.3):
            for z in (-0.2, 0.2):
                if m.q == 2 and (x < 0 or z < 0):
                    continue
                size = (0.58, 0.135, 0.38) if m.q < 2 else (1.17, 0.135, 0.78)
                at = (x + rng.uniform(-0.02, 0.02), 0.19 + y * 0.128, z + rng.uniform(-0.015, 0.015)) if m.q < 2 else (0, 0.19 + y * 0.128, 0)
                m.mat('fabric', rng.choice(['#d9d6ca', '#cfccc0', '#dedbd1']), 0.85).box(size, at, (0, rng.uniform(-2.5, 2.5), 0), bevel=0.05)
                if m.q == 0:
                    m.mat('plain', '#5f7f8d', 0.7).box((0.3, 0.05, size[2] + 0.004), at, bevel=0.01)
    m.solid((0, 0.47, 0), (1.18, 0.92, 0.8), climb=True)


def bigbag(m, h=0.92, w=0.92):
    """Schüttgutsack aus weißem Gewebe, halb voll Kies, vier Schlaufen"""
    k = (9, 5, 2)[m.q]
    rows = []
    for i in range(k + 1):
        t = i / k
        out = w / 2 * (0.9 + 0.16 * math.sin(math.pi * min(1, t * 1.1)) ** 0.8)
        rows.append((t * h, out, out * 0.98, 0.16 + 0.1 * math.sin(math.pi * t)))
    m.mat('fabric', '#dcd9cf', 0.9).loft(rows, crease=70, caps=(True, False))
    m.mat('fabric', '#c8c5bb', 0.95).loft([(h, w * 0.45, w * 0.44, 0.16), (h - 0.14, w * 0.43, w * 0.42, 0.16)], caps=(False, False))
    m.mat('soil', '#a79c89', 1.0).loft([(h - 0.17, w * 0.45, w * 0.44, 0.16), (h - 0.1, w * 0.2, w * 0.18, 0.1)])
    if m.q < 2:
        m.mat('fabric', '#56738a', 0.9)
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * w * 0.42, sz * w * 0.42
                m.tube([[x, h - 0.15, z - sz * 0.13], [x * 1.02, h + 0.1, z - sz * 0.05], [x * 0.98, h + 0.09, z], [x - sx * 0.13, h - 0.15, z]], 0.016, 5)
    m.solid((0, h / 2, 0), (w, h, w), climb=True)


def tub(m, l=4.9, w=1.95, h=1.25):
    """Offene Absetzmulde: schräge Stirnwände, Rippen, Bauschutt darin. Länge auf z."""
    lo, hi = l / 2 - 0.75, l / 2
    side = [(-lo, 0.12), (lo, 0.12), (hi, h * 0.72), (hi, h), (-hi, h), (-hi, h * 0.72)]
    m.push(rot=(0, -90, 0))
    for s in (-1, 1):
        m.mat('metal', '#8d9496', 0.6, 0.35, 1).extrude(side, 0.03, (0, 0, s * (w / 2 - 0.02)))
        for x in (-1.25, -0.4, 0.4, 1.25):
            m.box((0.08, h - 0.2, 0.06), (x, h / 2 + 0.05, s * (w / 2 + 0.02)), bevel=0.006)
        m.box((l + 0.04, 0.08, 0.09), (0, h, s * (w / 2)), bevel=0.01)
        for x in (-1.25, 1.25):
            m.mat('metal', '#6a7072', 0.5, 0.6).cyl(0.05, 0.12, (x, h * 0.75, s * (w / 2 + 0.06) - 0.06), (90, 0, 0), 12).mat('metal', '#8d9496', 0.6, 0.35, 1)
    for s in (-1, 1):
        a, b, c = (s * lo, 0.12), (s * hi, h * 0.72), (s * hi, h)
        for p, q in ((a, b), (b, c)):
            f = [[p[0], p[1], -w / 2], [p[0], p[1], w / 2], [q[0], q[1], w / 2], [q[0], q[1], -w / 2]]
            m.quad(f if s < 0 else f[::-1]).quad(f[::-1] if s < 0 else f)
        m.box((0.09, 0.08, w), (s * hi, h, 0), bevel=0.01)
    m.mat('rust', '#6f625a', 0.85, 0.3).box((2 * lo, 0.04, w - 0.05), (0, 0.13, 0), bevel=0)
    rng = random.Random(8)
    nx, nz = ((16, 7), (8, 4), (2, 1))[m.q]
    x, z = np.meshgrid(np.linspace(-1, 1, nx + 1) * (hi - 0.2), np.linspace(-1, 1, nz + 1) * (w / 2 - 0.04), indexing='ij')
    y = 0.72 + 0.12 * np.cos(x * 1.4) + 0.06 * np.sin(x * 7 + z * 5) + 0.05 * np.cos(z * 9 - x * 4)
    k = nz + 1
    idx = [v for i in range(nx) for j in range(nz) for v in (i * k + j, i * k + j + 1, (i + 1) * k + j + 1, i * k + j, (i + 1) * k + j + 1, (i + 1) * k + j)]
    N = np.stack([-np.gradient(y, axis=0) * 6, np.ones_like(y), -np.gradient(y, axis=1) * 6], 2).reshape(-1, 3)
    m.mat('soil', '#948b7c', 1.0).add(np.stack([x, y, z], 2).reshape(-1, 3), N / np.linalg.norm(N, axis=1, keepdims=True), np.stack([x, z], 2).reshape(-1, 2), idx)
    if m.q < 2:
        for _ in range(26):
            c = rng.choice(['#9c5a45', '#a7a298', '#8d8578', '#b9b4a8', '#7d5b3c'])
            m.mat('brick' if c == '#9c5a45' else 'concrete', c, 0.95).box((rng.uniform(0.12, 0.42), rng.uniform(0.07, 0.14), rng.uniform(0.1, 0.25)), (rng.uniform(-1.8, 1.8), rng.uniform(0.76, 0.92), rng.uniform(-0.75, 0.75)), (rng.uniform(-25, 25), rng.uniform(0, 180), rng.uniform(-25, 25)), bevel=0.01)
    m.pop()
    m.solid((0, 0.42, 0), (w, 0.8, l - 0.9), climb=True).solid((0.97, h / 2, 0), (0.1, h, l - 0.6)).solid((-0.97, h / 2, 0), (0.1, h, l - 0.6)).solid((0, h * 0.85, hi), (w, 0.4, 0.12)).solid((0, h * 0.85, -hi), (w, 0.4, 0.12))


def basin(m, l=5.0, w=3.0):
    """Eingelassenes Becken mit heller Einfassung. Der Boden hat dort kein Loch, der Rand steht deshalb etwas höher."""
    rim = 0.36
    m.mat('concrete', '#d9d4c6', 0.8)
    for s in (-1, 1):
        for i in range(8):
            m.box((l / 8 - 0.008, 0.16, rim), ((i + 0.5) * l / 8 - l / 2, 0.04, s * (w / 2 - rim / 2)), bevel=0.014)
        for i in range(4):
            m.box((rim, 0.16, (w - 2 * rim) / 4 - 0.008), (s * (l / 2 - rim / 2), 0.04, (i - 1.5) * (w - 2 * rim) / 4), bevel=0.014)
    water(m, (l - 2 * rim + 0.02, w - 2 * rim + 0.02), 0.07)
    m.mat('metal', '#d3d7d7', 0.25, 0.9)
    for z in (-0.24, 0.24):
        m.tube([[-l / 2 + 0.05, 0.1, z], [-l / 2 + 0.05, 0.75, z], [-l / 2 + 0.2, 0.86, z], [-l / 2 + 0.45, 0.75, z], [-l / 2 + 0.5, 0.03, z]], 0.019, 8)
    m.solid((0, 0.06, w / 2 - rim / 2), (l, 0.12, rim), climb=True).solid((0, 0.06, -w / 2 + rim / 2), (l, 0.12, rim), climb=True)
    m.solid((l / 2 - rim / 2, 0.06, 0), (rim, 0.12, w), climb=True).solid((-l / 2 + rim / 2, 0.06, 0), (rim, 0.12, w), climb=True)


def sunken_pool(m, l, w, roof=False, cover=False):
    """Schwimmbecken in einem Loch im Boden (`hole` im Bestandsplan). l und w sind die Innenmaße, der Rand reicht 1 m weiter.
    Wasserspiegel 12 cm unter dem Rand, darunter steht die Katze auf festem Grund."""
    rim, top, level, rng = 1.05, 0.03, -0.09, random.Random(4)
    slab = lambda: m.mat('concrete', rng.choice(('#d6d0c1', '#cfc8b8', '#dcd7ca', '#c9c3b5')), 0.82)
    size = 0.5 if m.q == 0 else 1.0 if m.q == 1 else 9
    def tiles(x0, x1, z0, z1):
        nx, nz = max(1, round((x1 - x0) / size)), max(1, round((z1 - z0) / size))
        a, b = (x1 - x0) / nx, (z1 - z0) / nz
        for i in range(nx):
            for j in range(nz):
                slab().box((a - 0.006, 0.16, b - 0.006), (x0 + (i + 0.5) * a, top - 0.08 + rng.uniform(-0.002, 0.002) * (m.q == 0), z0 + (j + 0.5) * b), bevel=0.006)
    X, Z, coping = l / 2, w / 2, 0.3
    for s in (-1, 1):
        lo, hi = sorted((s * (Z + coping), s * (Z + rim)))
        tiles(-X - rim, X + rim, lo, hi)
        lo, hi = sorted((s * (X + coping), s * (X + rim)))
        tiles(lo, hi, -Z - coping, Z + coping)
        # Beckenrandsteine mit runder Kante, sie stehen ein Stück über das Wasser
        n = max(1, round((l + 2 * coping) / 0.6)) if m.q < 2 else 1
        for i in range(n):
            a = (l + 2 * coping) / n
            m.mat('concrete', rng.choice(('#ece8dc', '#e6e1d3', '#efece2')), 0.6).box((a - 0.005, 0.07, coping + 0.04), (-X - coping + (i + 0.5) * a, top - 0.02, s * (Z + coping / 2 - 0.02)), bevel=0.018)
        n = max(1, round(w / 0.6)) if m.q < 2 else 1
        for i in range(n):
            m.mat('concrete', rng.choice(('#ece8dc', '#e6e1d3', '#efece2')), 0.6).box((coping + 0.04, 0.07, w / n - 0.005), (s * (X + coping / 2 - 0.02), top - 0.02, -Z + (i + 0.5) * w / n), bevel=0.018)
        # Wand mit dunklerem Fliesenband an der Wasserlinie
        for y, h, c in ((-0.06, 0.1, '#5d93a8'), (-0.45, 0.68, '#a9d6dc')):
            m.mat('plain', c, 0.25).box((l + 0.1, h, 0.05), (0, y, s * (Z + 0.025)), bevel=0).box((0.05, h, w), (s * (X + 0.025), y, 0), bevel=0)
    if cover:
        # Gespannte Plane über dem Becken, mit Gurten am Rand
        n = (9, 5, 2)[m.q]
        for i in range(n):
            a = (l + 0.3) / n
            sag = lambda t: -0.02 * math.sin(math.pi * t)
            y0, y1 = top + 0.05 + sag(i / n), top + 0.05 + sag((i + 1) / n)
            x0 = -l / 2 - 0.15 + i * a
            m.mat('fabric', '#c3c9cb', 0.6, 0, 1).quad([[x0, y0, Z + 0.15], [x0 + a, y1, Z + 0.15], [x0 + a, y1, -Z - 0.15], [x0, y0, -Z - 0.15]])
            m.mat('fabric', '#4a5053', 0.7).box((0.05, 0.012, w + 0.7), (x0 + a / 2, (y0 + y1) / 2 + 0.008, 0), bevel=0)
        m.solid((0, top - 0.02, 0), (l + 0.3, 0.1, w + 0.3), climb=True)
    else:
        water(m, (l, w), level)
    m.mat('metal', '#d3d7d7', 0.25, 0.9)
    for z in (-0.24, 0.24):
        m.tube([[X + 0.42, 0, z], [X + 0.42, 0.62, z], [X + 0.25, 0.8, z], [X - 0.02, 0.7, z], [X - 0.08, -0.12, z]], 0.02, 8)
    floor = level - 0.18
    m.solid((0, floor - 0.1, 0), (l + 0.1, 0.2, w + 0.1))
    for s in (-1, 1):
        m.solid((0, top - 0.25, s * (Z + rim / 2)), (l + 2 * rim, 0.5, rim), climb=True).solid((s * (X + rim / 2), top - 0.25, 0), (rim, 0.5, w), climb=True)
    if not roof:
        return
    # Flache Überdachung aus fünf Glasfeldern, die sich übereinander schieben lassen
    n, span = 5, (l + 0.5) / 5
    for i in range(n):
        x0, high = -l / 2 - 0.25 + i * span, 0.52 + i * 0.05
        half = Z + 0.16 + i * 0.045
        arc = [[top + high * math.sin(t) ** 0.55 if 0 < t < math.pi else top, half * math.copysign(abs(math.cos(t)) ** 0.6, math.cos(t))] for t in np.linspace(0, math.pi, (13, 9, 5)[m.q])]
        m.mat('metal', '#c9cecf', 0.35, 0.8)
        for x in (x0 + 0.02, x0 + span + 0.02):
            m.tube([[x, y, z] for y, z in arc], 0.024, 6 if m.q == 0 else 4)
        m.mat('plain', '#b8d9d2', 0.08, 0, 0.3)
        for (y0, z0), (y1, z1) in zip(arc, arc[1:]):
            m.quad([[x0 + 0.02, y0, z0], [x0 + span + 0.02, y0, z0], [x0 + span + 0.02, y1, z1], [x0 + 0.02, y1, z1]], None, 'veil')
    m.solid((0, 0.36, 0), (l + 0.5, 0.66, w + 0.3), climb=True)


def glass_pergola(m, l=4.8, w=3.4, low=2.05, high=2.35):
    """Terrassendach aus dunklem Aluminium mit Glasfeldern, auf vier Pfosten. Länge auf x."""
    m.mat('plain', '#33373a', 0.45, 0.2)
    for x in (-l / 2 + 0.05, l / 2 - 0.05):
        m.box((0.1, low, 0.1), (x, low / 2, w / 2 - 0.05), bevel=0.006).box((0.1, high, 0.1), (x, high / 2, -w / 2 + 0.05), bevel=0.006)
    m.box((l, 0.14, 0.1), (0, low, w / 2 - 0.05), bevel=0.008).box((l, 0.14, 0.1), (0, high, -w / 2 + 0.05), bevel=0.008)
    n, tilt = 6, math.degrees(math.atan2(high - low, w - 0.1))
    for i in range(n + 1):
        m.box((0.06, 0.1, w - 0.05), (-l / 2 + 0.03 + i * (l - 0.06) / n, (low + high) / 2 + 0.06, 0), (tilt, 0, 0), bevel=0.004)
    y0, y1 = high + 0.125, low + 0.125
    m.mat('plain', '#4f5e66', 0.1, 0, 0.55).quad([[-l / 2, y1, w / 2], [l / 2, y1, w / 2], [l / 2, y0, -w / 2], [-l / 2, y0, -w / 2]], None, 'veil')
    m.solid((0, (low + high) / 2 + 0.08, 0), (l, 0.3, w), climb=True)
    for x in (-l / 2 + 0.05, l / 2 - 0.05):
        for z in (-w / 2 + 0.05, w / 2 - 0.05):
            m.solid((x, 1.0, z), (0.12, 2.0, 0.12))


def board(m, w=2.5, h=3.4):
    """Werbetafel an der Einfahrt, ohne Schrift und Marke: Obst als Farbflächen"""
    m.mat('metal', '#7e8688', 0.45, 0.6)
    for x in (-w / 2 + 0.25, w / 2 - 0.25):
        m.box((0.1, h, 0.1), (x, h / 2, 0), bevel=0.006)
    y = h - 0.95
    m.box((w, 1.9, 0.1), (0, y, 0.06), bevel=0.01)
    for s, z in ((1, 0.113), (-1, 0.007)):
        m.push((0, y, z), (0, 0 if s > 0 else 180, 0))
        m.mat('plain', '#e6e3d6', 0.4).box((w - 0.1, 1.8, 0.004), (0, 0, 0), bevel=0)
        m.mat('plain', '#4f8a43', 0.4).box((w - 0.1, 0.42, 0.006), (0, -0.69, 0), bevel=0).mat('plain', '#d8b23a', 0.4).box((w - 0.1, 0.06, 0.007), (0, -0.45, 0), bevel=0)
        for cx, cy, r, c in ((-0.62, 0.16, 0.34, '#b8372a'), (0.05, 0.06, 0.27, '#d98a2b'), (0.62, 0.2, 0.36, '#6f9c3b')):
            m.mat('plain', c, 0.4).cyl(r, 0.006, (cx, cy, 0.001), (90, 0, 0), 28, bevel=0)
            m.mat('plain', '#5b4630', 0.6).box((0.03, 0.16, 0.007), (cx + 0.03, cy + r + 0.04, 0.001), (0, 0, -15), bevel=0)
        m.pop()
    m.solid((0, y, 0.06), (w, 1.9, 0.14)).solid((-w / 2 + 0.25, h / 2, 0), (0.12, h, 0.12)).solid((w / 2 - 0.25, h / 2, 0), (0.12, h, 0.12))


MODELS = {
    'einkaufswagen': cart_shelter, 'palette-steine': stones, 'palette-saecke': sacks, 'bigbag': bigbag, 'mulde': tub,
    'becken': basin, 'schwimmbecken-schmal': lambda m: sunken_pool(m, 6.4, 2.35), 'schwimmbecken-klein': lambda m: sunken_pool(m, 5.1, 3.0), 'schwimmbecken-mini': lambda m: sunken_pool(m, 2.9, 1.8), 'schwimmbecken-plane': lambda m: sunken_pool(m, 4.8, 2.4, cover=True),
    'schwimmbecken-halle': lambda m: sunken_pool(m, 7.7, 3.05, roof=True),
    'schwimmbecken-breit': lambda m: sunken_pool(m, 6.8, 3.8), 'pergola-glas': glass_pergola, 'schautafel': board,
}
