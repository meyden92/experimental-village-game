"""Block 11: Baukran, Baucontainer, Schalung, Hindernisstangen vom Reitplatz, Kunststoffkisten, Rankgitter."""
import math
import random


def lattice(m, length, w, bay, chord, brace, color, axis_rot=(0, 0, 0), at=(0, 0, 0), taper=0.0):
    """Quadratischer Gittermast entlang y: vier Eckstiele, Riegel und wechselnde Schrägen"""
    m.push(at, axis_rot)
    m.mat('metal', color, 0.5, 0.35)
    n = max(1, round(length / bay))
    half = lambda y: w / 2 * (1 - taper * y / length)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.rod([sx * half(0), 0, sz * half(0)], [sx * half(length), length, sz * half(length)], chord, 6)
    step = 1 if m.q < 2 else 2
    for i in range(0, n + 1, step):
        y = length * i / n
        a = half(y)
        if m.q < 2:
            for p, q in (((-a, -a), (a, -a)), ((a, -a), (a, a)), ((a, a), (-a, a)), ((-a, a), (-a, -a))):
                m.rod([p[0], y, p[1]], [q[0], y, q[1]], brace, 5)
        if i + step <= n:
            y2 = length * (i + step) / n
            b, s = half(y2), 1 if (i // step) % 2 else -1
            m.rod([-s * a, y, -a], [s * b, y2, -b], brace, 5).rod([s * a, y, a], [-s * b, y2, b], brace, 5)
            m.rod([a, y, -s * a], [b, y2, s * b], brace, 5).rod([-a, y, s * a], [-b, y2, -s * b], brace, 5)
    m.pop()


def crane(m, h=17.0, jib=19.0, back=5.5):
    """Untendreher auf Kreuzfuß mit Zentralballast, Ausleger nach +z, Haken auf halber Höhe"""
    yellow = '#c9a02c'
    m.mat('metal', '#6d7274', 0.6, 0.5)
    for a in (45, 135):
        m.push(rot=(0, a, 0)).box((0.26, 0.3, 5.0), (0, 0.42, 0), bevel=0.01).pop()
    for a in range(4):
        m.push(rot=(0, 45 + a * 90, 0))
        m.mat('metal', '#6d7274', 0.6, 0.5).cyl(0.07, 0.3, (0, 0.12, 2.35), seg=10).cyl(0.2, 0.03, (0, 0.1, 2.35), seg=14)
        for k in range(2):
            m.mat('wood', '#7f6b54', 0.95).box((0.7, 0.05, 0.7), (0, 0.025 + k * 0.05, 2.35), bevel=0.006)
        m.solid((0, 0.3, 1.5), (0.3, 0.6, 2.3)).pop()
    # Ballast aus Betonplatten zu beiden Seiten
    rng = random.Random(3)
    for s in (-1, 1):
        for i in range(5):
            m.mat('concrete', rng.choice(('#a5a29a', '#98958d', '#aeaba3')), 0.93).box((0.85, 0.3, 2.3), (s * 0.95, 0.74 + i * 0.31, 0), (0, rng.uniform(-0.6, 0.6), 0), bevel=0.015)
        m.solid((s * 0.95, 1.35, 0), (0.85, 1.55, 2.3))
    m.mat('metal', '#7b8082', 0.5, 0.5).cyl(0.62, 0.22, (0, 0.55, 0), seg=26)
    lattice(m, h - 1.0, 0.95, 1.05, 0.042, 0.02, yellow, at=(0, 0.75, 0))
    m.solid((0, 1.6, 0), (1.0, 3.2, 1.0)).solid((0, h / 2 + 1, 0), (1.0, h - 1, 1.0))
    # Leiter im Turm
    m.mat('metal', '#9aa0a1', 0.5, 0.6)
    for x in (-0.18, 0.18):
        m.rod([x, 0.9, -0.3], [x, h - 0.4, -0.3], 0.014, 5)
    if m.q == 0:
        for i in range(int((h - 1.4) / 0.32)):
            m.rod([-0.18, 1.0 + i * 0.32, -0.3], [0.18, 1.0 + i * 0.32, -0.3], 0.009, 4)
    m.mat('metal', '#7b8082', 0.5, 0.5).cyl(0.6, 0.3, (0, h - 0.27, 0), seg=26)
    # Kabine unter dem Ausleger
    m.push((0.95, h - 0.75, 0.55))
    m.mat('metal', '#d8d9d4', 0.45).box((0.9, 0.1, 1.2), (0, -0.75, 0), bevel=0.02).box((0.95, 0.08, 1.25), (0, 0.8, 0), bevel=0.02).box((0.9, 1.5, 0.06), (0, 0, -0.57), bevel=0.01)
    for x in (-0.42, 0.42):
        m.box((0.05, 1.5, 0.05), (x, 0, 0.56), bevel=0.005).box((0.05, 0.5, 1.15), (x, -0.45, 0), bevel=0.005)
    m.mat('plain', '#1c2226', 0.06).box((0.8, 1.42, 0.02), (0, 0, 0.55), bevel=0).box((0.02, 0.92, 1.05), (0.4, 0.3, 0), bevel=0).box((0.02, 0.92, 1.05), (-0.4, 0.3, 0), bevel=0)
    m.pop()
    # Ausleger: Dreiecksträger, Spitze oben
    def boom(z0, z1, hh, w, color):
        n = max(2, round(abs(z1 - z0) / 1.25))
        m.mat('metal', color, 0.5, 0.35)
        for x in (-w / 2, w / 2):
            m.rod([x, h + 0.15, z0], [x, h + 0.15, z1], 0.04, 6)
        m.rod([0, h + 0.15 + hh, z0], [0, h + 0.15 + hh * 0.75, z1], 0.045, 6)
        for i in range(n):
            a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
            t = h + 0.15 + hh * (1 - 0.25 * (i + 0.5) / n)
            for x in (-w / 2, w / 2):
                m.rod([x, h + 0.15, a], [0, t, (a + b) / 2], 0.018, 5).rod([0, t, (a + b) / 2], [x, h + 0.15, b], 0.018, 5)
            if m.q < 2:
                m.rod([-w / 2, h + 0.15, a], [w / 2, h + 0.15, a], 0.016, 5)
    boom(0.3, jib, 0.95, 0.8, yellow)
    boom(-0.3, -back, 0.5, 0.9, yellow)
    lattice(m, 2.6, 0.7, 0.9, 0.04, 0.018, yellow, at=(0, h, 0), taper=0.85)
    m.mat('metal', '#5b6062', 0.4, 0.7)
    for z in (jib * 0.36, jib * 0.78):
        m.rod([0, h + 2.55, 0.05], [0, h + 1.05, z], 0.02, 5)
    m.rod([0, h + 2.55, -0.05], [0, h + 0.65, -back + 0.3], 0.02, 5)
    for i, x in enumerate((-0.36, 0, 0.36)):
        m.mat('concrete', '#a09d95', 0.92).box((0.3, 1.5, 1.0), (x, h - 0.45, -back + 0.75), bevel=0.02)
    m.mat('metal', '#4e5355', 0.5, 0.4).box((0.7, 0.5, 0.9), (0, h + 0.45, -back + 2.1), bevel=0.03)
    # Laufkatze, Seil und Haken
    z, drop = jib * 0.55, 6.5
    m.mat('metal', '#4e5355', 0.5, 0.5).box((0.75, 0.14, 0.9), (0, h + 0.04, z), bevel=0.01)
    for x in (-0.12, 0.12):
        m.rod([x, h, z], [x, h - drop, z], 0.012, 4)
    m.mat('metal', '#c9a02c', 0.5, 0.2).box((0.36, 0.5, 0.18), (0, h - drop - 0.2, z), bevel=0.04)
    m.mat('metal', '#3c4042', 0.4, 0.7).tube([(0, h - drop - 0.45, z), (0, h - drop - 0.62, z), (0.09, h - drop - 0.72, z), (0.02, h - drop - 0.84, z), (-0.09, h - drop - 0.76, z)], 0.025, 6)


def site_cabin(m, l=6.0, w=2.44, h=2.6):
    """Baucontainer: Stahlrahmen, gesickte Wände, Tür und Fenster mit Rollladenkasten, Front nach +z"""
    X, Z = l / 2, w / 2
    m.mat('plain', '#e2e2dc', 0.5, 0.1, tint=1)
    for x in (-X + 0.08, X - 0.08):
        for z in (-Z + 0.08, Z - 0.08):
            m.box((0.16, h, 0.16), (x, h / 2, z), bevel=0.01)
    for y in (0.09, h - 0.09):
        for z in (-Z + 0.05, Z - 0.05):
            m.box((l - 0.3, 0.18, 0.1), (0, y, z), bevel=0.01)
        for x in (-X + 0.05, X - 0.05):
            m.box((0.1, 0.18, w - 0.3), (x, y, 0), bevel=0.01)
    holes = [(-1.9, 0.92, 0.1, 2.1), (0.3, 1.3, 0.95, 2.1), (1.95, 1.1, 0.95, 2.1)]
    def ribbed(length, front):
        n = int(length / 0.2)
        for i in range(n):
            x = -length / 2 + (i + 0.5) * length / n
            top, bottom = h - 0.18, 0.18
            spans = [(bottom, top)]
            if front:
                for c, b, y0, y1 in holes:
                    if abs(x - c) < b / 2 + 0.06:
                        spans = [(bottom, y0)] * (y0 > 0.3) + [(y1, top)]
            for a, b in spans:
                m.box((length / n * 0.62, b - a, 0.03), (x, (a + b) / 2, 0.015), bevel=0.006)
    for a, length, z in ((0, l - 0.3, Z - 0.075), (180, l - 0.3, Z - 0.075), (90, w - 0.3, X - 0.075), (270, w - 0.3, X - 0.075)):
        m.push(rot=(0, a, 0)).push((0, 0, z))
        if m.q < 2:
            ribbed(length, a == 0)
        m.box((length, h - 0.36, 0.02), (0, h / 2, -0.012), bevel=0)
        m.pop().pop()
    z = Z - 0.045
    m.mat('metal', '#8d9496', 0.45, 0.1).box((0.92, 2.0, 0.04), (-1.9, 1.1, z), bevel=0.01)
    m.mat('metal', '#5a6062', 0.5, 0.2)
    for x in (-2.38, -1.42):
        m.box((0.06, 2.08, 0.07), (x, 1.12, z), bevel=0.008)
    m.box((1.02, 0.06, 0.07), (-1.9, 2.15, z), bevel=0.008)
    m.mat('metal', '#b9bebf', 0.3, 0.8).box((0.03, 0.05, 0.07), (-1.56, 1.1, z + 0.04), bevel=0.004).box((0.14, 0.025, 0.025), (-1.61, 1.1, z + 0.075), bevel=0.006)
    for c, b, y0, y1 in holes[1:]:
        m.mat('plain', '#eceae4', 0.4).box((b, 0.06, 0.07), (c, y0, z), bevel=0.006).box((b, 0.2, 0.09), (c, y1 - 0.06, z), bevel=0.01)
        for x in (c - b / 2, c, c + b / 2):
            m.box((0.06, y1 - y0, 0.06), (x, (y0 + y1) / 2, z), bevel=0.006)
        m.mat('plain', '#20282c', 0.07).box((b - 0.05, y1 - y0 - 0.1, 0.02), (c, (y0 + y1) / 2, z), bevel=0)
    m.mat('metal', '#b9bab4', 0.7, 0.3).box((l - 0.1, 0.05, w - 0.1), (0, h - 0.02, 0), bevel=0.01)
    m.mat('metal', '#868c8e', 0.6, 0.6).box((1.0, 0.03, 0.55), (-1.9, 0.19, Z + 0.28), bevel=0.004)
    for x in (-2.35, -1.45):
        m.box((0.04, 0.19, 0.5), (x, 0.095, Z + 0.28), bevel=0.004)
    m.solid((0, h / 2, 0), (l, h, w), climb=True).solid((-1.9, 0.1, Z + 0.28), (1.0, 0.2, 0.55), climb=True)


def formwork(m):
    """Gestapelte Schaltafeln: gelbe Dreischichtplatten auf Kanthölzern, obendrauf Stützen"""
    rng = random.Random(12)
    for z in (-0.75, 0.75):
        m.mat('wood', '#8d7759', 0.95).box((1.25, 0.1, 0.1), (0, 0.05, z), bevel=0.006)
    for i in range(14):
        m.mat('wood', rng.choice(('#c2973f', '#b58a37', '#a98240', '#c7a254')), 0.7).box((1.0, 0.027, 2.0), (rng.uniform(-0.03, 0.03), 0.115 + i * 0.029, rng.uniform(-0.05, 0.05)), (0, rng.uniform(-1.4, 1.4), 0), bevel=0.003)
    for i in range(6):
        x, y = -0.38 + i * 0.15, 0.56
        m.mat('metal', rng.choice(('#9c4a34', '#8d8f8c', '#a7a9a4')), 0.55, 0.5).rod([x, y, -0.95], [x + 0.02, y, 0.75], 0.03, 8).rod([x + 0.02, y, 0.7], [x + 0.03, y, 1.1], 0.022, 8)
        m.box((0.12, 0.12, 0.008), (x, y, -0.95), bevel=0)
    m.solid((0, 0.28, 0), (1.05, 0.56, 2.0), climb=True)


def poles(m, seed, n, length=3.5):
    """Liegende Hindernisstangen, weiß mit farbigen Feldern, dazu Kunststoffklötze als Auflage"""
    rng = random.Random(seed)
    colors = ('#a5372c', '#2f5c98', '#c59a2b', '#3f7a48')
    z = -(n - 1) * 0.17
    for i in range(n):
        r, turn, y = 0.05, rng.uniform(-5, 5), 0.052 if i % 3 else 0.2
        c = colors[(seed + i) % 4]
        m.push((rng.uniform(-0.12, 0.12), y, z + i * 0.34 + rng.uniform(-0.05, 0.05)), (0, turn, 0))
        k = 7
        for j in range(k):
            a = -length / 2 + j * length / k
            m.mat('plain', c if j % 2 else '#e7e5dc', 0.5).push((a, 0, 0), (0, 0, -90)).cyl(r, length / k, seg=12, bevel=0.0 if 0 < j < k - 1 else 0.008).pop()
        if y > 0.1:
            for s in (-1, 1):
                m.mat('plain', '#e2e0d6', 0.6).box((0.3, 0.15, 0.36), (s * length * 0.42, -0.125, 0), bevel=0.02)
        m.pop()
    m.solid((0, 0.1, 0), (length, 0.2, n * 0.34), climb=True)


def crates(m):
    """Palette mit gestapelten Kunststoffkisten, drei Lagen, mit Grifflöchern"""
    m.mat('wood', '#9c835f', 0.95)
    for x in (-0.5, 0, 0.5):
        m.box((0.1, 0.1, 0.8), (x, 0.05, 0), bevel=0.004)
    for i in range(5):
        m.box((1.2, 0.022, 0.12), (0, 0.111, (i - 2) * 0.17), bevel=0)
    rng = random.Random(6)
    w, h, t = 0.395, 0.27, 0.018
    if m.q == 2:
        m.mat('plain', '#2f4f86', 0.55, tint=1).box((1.18, 0.82, 0.78), (0, 0.534, 0), bevel=0).box((0.78, 0.27, 0.78), (0.2, 1.08, 0), bevel=0)
        m.solid((0, 0.62, 0), (1.2, 1.24, 0.8), climb=True)
        return
    for y in range(4):
        for i in range(3):
            for j in range(2):
                if y == 3 and (i + j) % 3 == 0:
                    continue
                m.mat('plain', '#2f4f86', 0.55, tint=1).push((-0.4 + i * 0.4 + rng.uniform(-0.006, 0.006), 0.124 + y * (h + 0.004), -0.2 + j * 0.4), (0, rng.uniform(-1, 1), 0))
                for s in (-1, 1):
                    m.box((w, h - 0.09, t), (0, (h - 0.09) / 2, s * (0.39 / 2 - t / 2)), bevel=0.004).box((w, 0.035, t), (0, h - 0.018, s * (0.39 / 2 - t / 2)), bevel=0.004)
                    m.box((t, h, 0.36), (s * (w / 2 - t / 2), h / 2, 0), bevel=0.004)
                    if m.q == 0:
                        for x in (-0.14, 0.14):
                            m.box((0.05, 0.06, t), (x, h - 0.065, s * (0.39 / 2 - t / 2)), bevel=0)
                        for x in (-0.19, -0.06, 0.06, 0.19):
                            m.box((0.016, h - 0.1, 0.01), (x, (h - 0.1) / 2, s * (0.39 / 2 + 0.003)), bevel=0)
                m.box((w - 0.02, 0.02, 0.37), (0, 0.02, 0), bevel=0)
                m.pop()
    m.solid((0, 0.62, 0), (1.2, 1.24, 0.8), climb=True)


def trellis(m, l=3.6, h=1.7):
    """Rankgitter aus hellen Latten zwischen drei Pfosten"""
    m.mat('wood', '#c9bfa9', 0.85)
    for i in range(3):
        x = -l / 2 + i * l / 2
        m.box((0.07, h + 0.06, 0.07), (x, h / 2, 0), bevel=0.005).box((0.1, 0.02, 0.1), (x, h + 0.07, 0), bevel=0.004)
    for y in (0.22, h - 0.05):
        m.box((l, 0.05, 0.035), (0, y, 0), bevel=0.003)
    if m.q < 2:
        n = int(l / 0.24)
        for i in range(1, n):
            m.box((0.022, h - 0.27, 0.012), (-l / 2 + i * l / n, h / 2 + 0.085, 0.012), bevel=0)
        for i in range(1, 6):
            m.box((l, 0.022, 0.012), (0, 0.22 + i * (h - 0.27) / 6, -0.004), bevel=0)
    m.solid((0, h / 2, 0), (l, h, 0.08))


MODELS = {
    'baukran': crane, 'baucontainer': site_cabin, 'schaltafeln': formwork,
    'hindernis-stangen': lambda m: poles(m, 1, 5), 'hindernis-stangen-zwei': lambda m: poles(m, 6, 2),
    'kunststoffkisten': crates, 'rankgitter': trellis,
}
