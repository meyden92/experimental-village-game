"""Größeres auf den Höfen der Blöcke 2 und 3: Lastzug, Pferdeanhänger, Schuppen, Haufen, Container."""
import math
import numpy as np
from garden import leaf_tuft
from structures import post_roof
from vehicles import tyre

WHITE = '#dcdad2'


def bumps(x, z, seed):
    """Glatte Unruhe zwischen -1 und 1"""
    s = seed * 1.7
    return (np.sin(x * 1.9 + s) * np.cos(z * 2.3 - s) + 0.55 * np.sin(x * 4.3 - z * 3.1 + s * 2) + 0.3 * np.sin(x * 9.1 + z * 7.7 + s * 3) + 0.18 * np.cos(x * 17.3 - z * 15.1)) / 2


def heap(m, l, w, h, layer, color, seed=1, tint=0.0, rough=1.0, flat=1.0, part='kit', drape=0.7):
    """Schüttkegel mit unruhiger Oberfläche. flat < 1 macht den Rücken breiter."""
    rings, seg = ((16, 44), (8, 26), (4, 14))[m.q]
    P = [[0, 0, 0]]
    for i in range(1, rings + 1):
        for k in range(seg):
            a, t = math.tau * k / seg, i / rings
            edge = 1 + 0.13 * math.sin(3 * a + seed) + 0.07 * math.sin(7 * a - seed)
            P.append([math.cos(a) * t * l / 2 * edge / 1.2, t, math.sin(a) * t * w / 2 * edge / 1.2])
    P = np.array(P)
    t = P[:, 1].copy()
    slope = np.clip(1 - t, 0, 1) ** flat
    P[:, 1] = h * 0.88 * slope * (1 + 0.3 * bumps(P[:, 0], P[:, 2], seed)) + 0.05 * bumps(P[:, 0] * 2.5, P[:, 2] * 2.5, seed + 4) * (t < 0.98)
    P[t > 0.98, 1] = -0.06
    I = [[0, 1 + (k + 1) % seg, 1 + k] for k in range(seg)]
    for i in range(rings - 1):
        for k in range(seg):
            a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
            I += [[a, b, b + seg], [a, b + seg, a + seg]]
    I = np.array(I)
    N = np.zeros_like(P)
    face = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    for c in range(3):
        np.add.at(N, I[:, c], face)
    if N[:, 1].mean() < 0:
        N, I = -N, I[:, ::-1]
    m.mat(layer, color, rough, tint=tint).add(P, N, P[:, [0, 2]] * [1, 1] + P[:, [1]] * drape, I, part)
    # Je Stufe zwei gekreuzte Quader: Ein einzelner stünde mit seinen Ecken über den runden Rand hinaus.
    for k in (0.75, 0.5, 0.25):
        top = h * 0.88 * (1 - k) ** flat
        for a, b in ((0.92, 0.39), (0.39, 0.92)):
            m.solid((0, top / 2, 0), (l * k * a / 1.2, top, w * k * b / 1.2), climb=True)


def boulder(m, at, r, seed, color):
    """Runder Feldstein"""
    seg, rings = ((16, 10), (10, 6), (6, 4))[m.q]
    P, I = [], []
    for i in range(rings + 1):
        for k in range(seg + 1):
            a, b = math.tau * (k % seg) / seg, math.pi * i / rings
            d = np.array([math.sin(b) * math.cos(a), math.cos(b), math.sin(b) * math.sin(a)])
            size = r * (1 + 0.16 * math.sin(3 * d[0] + seed) + 0.13 * math.cos(4 * d[2] - seed) + 0.06 * math.sin(9 * d[0] + 7 * d[1]))
            P.append(d * [size, size * 0.72, size * 0.86])
    for i in range(rings):
        for k in range(seg):
            a = i * (seg + 1) + k
            I += [[a, a + 1, a + seg + 2], [a, a + seg + 2, a + seg + 1]]
    P = np.array(P)
    N = P / np.maximum(np.linalg.norm(P, axis=1, keepdims=True), 1e-6) + 0
    m.mat('stone', color, 0.95).add(P + [at[0], r * 0.55, at[2]], N, P[:, [0, 1]] + P[:, [2]], I)
    m.solid((at[0], r * 0.6, at[2]), (r * 1.6, r * 1.2, r * 1.4), climb=True)


def boulders(m):
    boulder(m, (-0.55, 0, 0.1), 0.46, 1, '#b9b3a6')
    boulder(m, (0.38, 0, -0.18), 0.55, 4, '#aaa497')
    boulder(m, (0.25, 0, 0.62), 0.32, 7, '#c2bcae')


def truck(m):
    """Sattelzug: orange Zugmaschine, silberner Tankauflieger wie im Luftbild. Ohne Marke und Kennzeichen."""
    w, back, front, y0, y1 = 2.5, -6.5, 4.25, 1.22, 3.6
    mid, long, r = (back + front) / 2, front - back, 1.2
    m.mat('metal', '#d3d5d3', 0.3, 0.55)
    tank = [(0, 0), (0.62, 0.05), (1.0, 0.17), (r, 0.42), (r, long - 0.42), (1.0, long - 0.17), (0.62, long - 0.05), (0, long)]
    m.lathe(tank, 40, (0, y0 + r, back), (90, 0, 0), crease=50)
    m.mat('metal', '#a5a9a9', 0.4, 0.8)
    for z in (back + 0.45, back + 2.9, back + 5.35, back + 7.8, front - 0.45):
        m.lathe([(r, 0), (r + 0.014, 0.004), (r + 0.014, 0.056), (r, 0.06)], 40, (0, y0 + r, z - 0.03), (90, 0, 0))
    m.box((0.5, 0.03, long - 1.6), (0, y0 + 2 * r + 0.05, mid), bevel=0.004)
    for z in (back + 1.7, back + 4.1, back + 6.6, back + 9.0):
        m.cyl(0.27, 0.12, (0, y0 + 2 * r + 0.03, z), seg=20, bevel=0.02)
    for s in (-1, 1):
        m.tube([[s * 0.27, y0 + 2 * r + 0.06, back + 0.9], [s * 0.27, y0 + 2 * r + 0.32, back + 1.0], [s * 0.27, y0 + 2 * r + 0.32, front - 1.0], [s * 0.27, y0 + 2 * r + 0.06, front - 0.9]], 0.016, 6)
        m.rod([s * 0.2, 0.75, back - 0.06], [s * 0.2, y0 + 2 * r + 0.05, back + 0.35], 0.018, 6)
        for k in range(7):
            m.rod([-0.2, 0.95 + k * 0.38, back - 0.05 + k * 0.055], [0.2, 0.95 + k * 0.38, back - 0.05 + k * 0.055], 0.012, 5) if s > 0 else None
        for z in (back + 1.2, back + 4.4, front - 1.4):
            m.box((0.1, 0.5, 0.5), (s * 0.5, y0 + 0.12, z), bevel=0.01)
        m.mat('plain', '#8f9496', 0.5, 0.3).box((0.34, 0.5, 1.5), (s * (w / 2 - 0.24), 0.86, 0.6), bevel=0.02).mat('metal', '#a5a9a9', 0.4, 0.8)
    m.mat('plain', '#2b2e30', 0.7, 0.2)
    for s in (-1, 1):
        m.box((0.12, 0.26, long - 0.4), (s * 0.45, y0 - 0.2, mid), bevel=0.01)
        m.box((0.04, 0.09, 4.4), (s * (w / 2 - 0.06), 0.62, -0.4), bevel=0.006).box((0.04, 0.09, 4.4), (s * (w / 2 - 0.06), 0.92, -0.4), bevel=0.006)
        m.box((0.1, 0.95, 0.14), (s * 0.75, 0.6, 1.75), bevel=0.008).box((0.26, 0.03, 0.26), (s * 0.75, 0.13, 1.75), bevel=0.006)
        for z in (-5.35, -4.05, -2.75):
            tyre(m, 0.49, 0.36, (s * (w / 2 - 0.22), 0.49, z), rim='#b9bcbb')
            m.mat('plain', '#2b2e30', 0.7, 0.2)
        for z in (2.45, 5.75):
            tyre(m, 0.5, 0.33 if z > 5 else 0.55, (s * (w / 2 - (0.2 if z > 5 else 0.3)), 0.5, z), rim='#b9bcbb')
            m.mat('plain', '#2b2e30', 0.7, 0.2)
        m.box((0.55, 0.5, 1.1), (s * 0.85, 0.7, 4.0), bevel=0.06)
        m.box((0.62, 0.04, 1.1), (s * 0.9, 1.06, 2.45), bevel=0.01)
    m.box((2.3, 0.1, 0.1), (0, 0.55, back + 0.05), bevel=0.01).box((0.9, 0.24, 3.9), (0, 0.86, 4.0), bevel=0.02)
    m.mat('plain', '#9c1814', 0.25)
    for s in (-1, 1):
        m.box((0.4, 0.12, 0.05), (s * 0.95, 0.72, back - 0.01), bevel=0.01)
    # Fahrerhaus
    cab = '#c9581c'
    m.push((0, 0, 5.42))
    m.mat('plain', cab, 0.35)
    m.loft([(0.62, 1.2, 1.05, 0.12), (1.0, 1.24, 1.08, 0.13), (1.95, 1.24, 1.07, 0.14), (2.75, 1.2, 0.98, 0.16), (2.95, 1.14, 0.93, 0.18)], crease=45)
    m.loft([(2.94, 1.12, 0.85, 0.2), (3.3, 1.08, 0.7, 0.24), (3.62, 0.98, 0.45, 0.26)], (0, 0, -0.1), crease=60)
    m.mat('plain', '#101619', 0.07)
    m.box((2.04, 0.82, 0.03), (0, 2.27, 1.045), (-6.5, 0, 0), bevel=0.01)
    for s in (-1, 1):
        m.box((0.03, 0.68, 0.82), (s * 1.222, 2.27, 0.42), (0, 0, s * 2.6), bevel=0.01)
        m.mat('plain', '#1d2022', 0.6).box((0.1, 0.44, 0.22), (s * 1.4, 2.4, 0.92), bevel=0.03).rod([s * 1.2, 2.65, 0.9], [s * 1.4, 2.6, 0.92], 0.015, 5)
        m.box((0.012, 1.55, 0.012), (s * 1.245, 1.65, -0.08), bevel=0).box((0.02, 0.04, 0.16), (s * 1.25, 1.6, 0.03), bevel=0.005)
        m.box((0.14, 0.05, 0.5), (s * 1.12, 0.52, 0.95 - 1.0), bevel=0.01)
        m.mat('plain', '#e9ecea', 0.08).box((0.34, 0.17, 0.05), (s * 0.92, 0.86, 1.09), bevel=0.02).mat('plain', '#101619', 0.07)
    m.mat('plain', '#1d2022', 0.6)
    for i in range(5):
        m.box((1.5, 0.07, 0.03), (0, 1.12 + i * 0.12, 1.085), bevel=0.006)
    m.box((2.42, 0.34, 0.3), (0, 0.55, 0.98), bevel=0.05).box((2.1, 0.09, 0.14), (0, 2.74, 1.05), (-14, 0, 0), bevel=0.02)
    m.mat('plain', '#e8e6df', 0.4)
    m.box((0.5, 0.11, 0.01), (0, 0.5, 1.135), bevel=0.003)
    m.pop()
    m.solid((0, y0 + r, mid), (2.3, 1.2, long - 0.6)).solid((0, y0 + r, mid), (1.3, 2.4, long - 0.4)).solid((0, 1.85, 5.42), (2.48, 2.7, 2.15)).solid((0, 3.3, 5.3), (2.1, 0.6, 1.3)).solid((0, 0.75, 3.6), (2.3, 0.7, 2.6))
    for s in (-1, 1):
        m.solid((s * 1.03, 0.6, -4.05), (0.4, 1.1, 3.7))


def horse_trailer(m):
    """Pferdeanhänger für zwei Pferde: Aufbau in Fahrzeugfarbe, heller Dachteil, Heckklappe."""
    w, l, y0, y1 = 1.72, 3.15, 0.42, 2.3
    low = [(-l / 2, y0), (l / 2 - 0.25, y0), (l / 2 + 0.05, y0 + 0.35), (l / 2 + 0.05, 1.42), (-l / 2, 1.42)]
    top = [(-l / 2, 1.42), (l / 2 + 0.05, 1.42), (l / 2 - 0.12, 1.85), (l / 2 - 0.55, y1), (-l / 2 + 0.25, y1), (-l / 2 + 0.03, y1 - 0.12)]
    m.mat('plain', '#bcbcbc', 0.4, tint=1).extrude(low, w, rot=(0, -90, 0))
    m.mat('plain', '#dfddd4', 0.45).extrude(top, w - 0.05, rot=(0, -90, 0))
    m.mat('metal', '#a9adad', 0.45, 0.8)
    for s in (-1, 1):
        x = s * w / 2
        m.box((0.03, 0.06, l), (x, 1.42, 0), bevel=0.006).box((0.03, 0.08, l - 0.2), (x, y0 + 0.02, -0.05), bevel=0.006)
        m.box((0.05, 1.86, 0.05), (x * 0.985, 1.36, -l / 2), bevel=0.008)
        m.rod([s * 0.5, y0, l / 2 - 0.3], [0, y0 - 0.02, l / 2 + 1.05], 0.035, 8)
        for z in (-0.38, 0.34):
            tyre(m, 0.3, 0.17, (s * (w / 2 + 0.1), 0.3, z - 0.1))
        m.mat('plain', '#202224', 0.6).box((0.22, 0.03, 1.45), (s * (w / 2 + 0.1), 0.66, -0.12), bevel=0.01).box((0.22, 0.2, 0.03), (s * (w / 2 + 0.1), 0.56, -0.84), (12, 0, 0), bevel=0.008).box((0.22, 0.2, 0.03), (s * (w / 2 + 0.1), 0.56, 0.6), (-12, 0, 0), bevel=0.008)
        m.mat('plain', '#141a1d', 0.08).box((0.02, 0.26, 0.55), (s * (w / 2 - 0.02), 1.72, 0.8), bevel=0.006)
        m.mat('plain', '#9c1814', 0.25).box((0.1, 0.24, 0.04), (s * 0.74, 0.62, -l / 2 - 0.02), bevel=0.01)
        m.mat('metal', '#a9adad', 0.45, 0.8)
        m.box((0.03, 1.02, 0.05), (s * 0.72, 0.98, -l / 2 - 0.03), bevel=0.006)
    m.mat('metal', '#8f9596', 0.6, 0.5).box((1.4, 0.95, 0.03), (0, 0.96, -l / 2 - 0.018), bevel=0.006)
    m.mat('plain', '#2b2e30', 0.7).box((1.5, 0.62, 0.02), (0, 1.76, -l / 2 + 0.03), bevel=0.004)
    m.box((0.02, 0.88, 0.56), (-w / 2 - 0.002, 0.95, l / 2 - 0.62), bevel=0.006)
    m.mat('plain', '#2c2f31', 0.6, 0.3).box((0.08, 0.08, 0.32), (0, y0 - 0.01, l / 2 + 1.14), bevel=0.014)
    m.mat('metal', '#a9adad', 0.45, 0.8).cyl(0.024, 0.6, (0.1, 0.08, l / 2 + 0.75), seg=8)
    tyre(m, 0.1, 0.06, (0.1, 0.1, l / 2 + 0.75))
    m.solid((0, (y0 + y1) / 2, 0), (w, y1 - y0, l)).solid((0, 0.34, -0.12), (w + 0.4, 0.66, 1.4))


def flat_shed(m, w, d, h=2.45, gable=None):
    """Gartenschuppen mit hellem Flachdach, Tür und kleinem Fenster vorn. gable: Farbe eines Satteldachs, First auf x."""
    m.mat('concrete', '#a39f95', 0.95).box((w + 0.1, 0.3, d + 0.1), (0, -0.08, 0), bevel=0.01)
    m.mat('wood', '#8a7258', 0.88)
    n = round(w / 0.145)
    for s in (-1, 1):
        for i in range(n):
            m.box((w / n - 0.004, h - 0.1, 0.022), (-w / 2 + (i + 0.5) * w / n, h / 2 + 0.03, s * (d / 2 - 0.011 - 0.004 * (i % 2))), bevel=0.003)
        k = round(d / 0.145)
        for i in range(k):
            m.box((0.022, h - 0.1, d / k - 0.004), (s * (w / 2 - 0.011 - 0.004 * (i % 2)), h / 2 + 0.03, -d / 2 + (i + 0.5) * d / k), bevel=0.003)
        for t in (-1, 1):
            m.box((0.07, h - 0.06, 0.07), (s * (w / 2 - 0.02), h / 2, t * (d / 2 - 0.02)), bevel=0.005)
    m.mat('wood', '#6f5a45', 0.88).box((0.92, 1.92, 0.035), (-w * 0.2, 1.05, d / 2 + 0.012), bevel=0.006)
    for y in (0.4, 1.7):
        m.box((0.84, 0.1, 0.03), (-w * 0.2, y, d / 2 + 0.04), bevel=0.004)
    m.box((0.1, 1.42, 0.03), (-w * 0.2, 1.05, d / 2 + 0.04), (0, 0, 30), bevel=0.004)
    m.mat('metal', '#6e7273', 0.5, 0.7).box((0.03, 0.14, 0.05), (-w * 0.2 + 0.38, 1.05, d / 2 + 0.06), bevel=0.006)
    m.mat('plain', WHITE, 0.5).box((0.86, 0.66, 0.05), (w * 0.24, 1.5, d / 2 + 0.01), bevel=0.006)
    m.mat('plain', '#141a1d', 0.08).box((0.34, 0.54, 0.06), (w * 0.24 - 0.2, 1.5, d / 2 + 0.012), bevel=0.004).box((0.34, 0.54, 0.06), (w * 0.24 + 0.2, 1.5, d / 2 + 0.012), bevel=0.004)
    if gable:
        rise, half = 0.42 * d / 2, d / 2
        m.mat('wood', '#8a7258', 0.88)
        for s in (-1, 1):
            for i in range(k):
                z = -half + (i + 0.5) * d / k
                top = rise * (1 - abs(z) / half)
                m.box((0.022, top + 0.04, d / k - 0.004), (s * (w / 2 - 0.011), h - 0.02 + top / 2, z), bevel=0.003)
        slope, tilt = (half + 0.28) * math.hypot(1, 0.42), math.degrees(math.atan(0.42))
        for s in (-1, 1):
            m.push((0, h + rise + 0.05, 0), (s * tilt, 0, 0))
            m.mat('concrete', gable, 0.92).box((w + 0.6, 0.05, slope), (0, 0, s * slope / 2), bevel=0.004)
            # Reihen der Bitumenschindeln
            for i in range(1, 8):
                m.box((w + 0.6, 0.008, 0.02), (0, 0.028, s * slope * i / 8), bevel=0)
            m.mat('wood', '#6f5a45', 0.88).box((w + 0.62, 0.12, 0.025), (0, -0.05, s * (slope - 0.01)), bevel=0.004)
            for t in (-1, 1):
                m.box((0.025, 0.12, slope), (t * (w / 2 + 0.3), -0.04, s * slope / 2), bevel=0.004)
            m.pop()
        m.solid((0, h / 2 - 0.03, 0), (w, h - 0.06, d)).solid((0, h + rise * 0.25 - 0.04, 0), (w + 0.5, rise * 0.5 + 0.08, d * 0.98), climb=True).solid((0, h + rise * 0.7, 0), (w + 0.5, rise * 0.5, d * 0.4), climb=True)
        return
    m.push((0, h + 0.04, 0), (1.6, 0, 0))
    # Nur Randbretter: Eine volle Holzplatte dicht unter dem Dach schimmert aus der Ferne durch.
    m.mat('wood', '#6f5a45', 0.88)
    for s in (-1, 1):
        m.box((w + 0.44, 0.15, 0.03), (0, 0, s * (d / 2 + 0.205)), bevel=0.004).box((0.03, 0.15, d + 0.38), (s * (w / 2 + 0.205), 0, 0), bevel=0.004)
    m.mat('concrete', '#d5d3cb', 0.85).box((w + 0.46, 0.05, d + 0.46), (0, 0.095, 0), bevel=0.004)
    m.mat('metal', '#9da2a3', 0.5, 0.7).box((w + 0.48, 0.04, 0.03), (0, 0.075, d / 2 + 0.225), bevel=0.004).box((w + 0.48, 0.04, 0.03), (0, 0.075, -d / 2 - 0.225), bevel=0.004)
    m.pop()
    m.solid((0, h / 2, 0), (w, h, d)).solid((0, h + 0.04, 0), (w + 0.44, 0.2, d + 0.44), climb=True)


def shelter_small(m, w=2.4):
    """Schutzdach für die Weide: drei Wände, blaugraues Blechdach."""
    d = 2.2
    m.mat('wood', '#7c6a55', 0.92)
    for x in (-1, 1):
        for z, h in ((1, 2.2), (-1, 1.85)):
            m.box((0.11, h, 0.11), (x * (w / 2 - 0.1), h / 2, z * (d / 2 - 0.1)), bevel=0.008)
        for i in range(10):
            m.box((0.024, 0.15, d - 0.14), (x * (w / 2 - 0.03), 0.18 + i * 0.165, 0), bevel=0.003)
        m.solid((x * (w / 2 - 0.05), 0.95, 0), (0.1, 1.9, d))
    for i in range(10):
        m.box((w - 0.08, 0.15, 0.024), (0, 0.18 + i * 0.165, -d / 2 + 0.03), bevel=0.003)
    m.solid((0, 0.95, -d / 2 + 0.05), (w, 1.9, 0.1))
    m.push((0, 2.08, 0), (-9, 0, 0)).mat('metal', '#7f929d', 0.5, 0.4).box((w + 0.3, 0.02, d + 0.5), bevel=0)
    for i in range(14):
        m.box((0.05, 0.03, d + 0.5), (-w / 2 - 0.1 + i * (w + 0.2) / 13, 0.018, 0), bevel=0.008)
    m.pop().solid((0, 2.08, 0), (w + 0.3, 0.14, d + 0.4), climb=True)


def skip(m):
    """Offener Abrollcontainer mit hellem Bauschutt"""
    w, l, h = 2.4, 6.6, 1.5
    m.mat('metal', '#bcbcbc', 0.65, 0.2, 1)
    for s in (-1, 1):
        m.box((0.05, h, l), (s * w / 2, 0.2 + h / 2, 0), bevel=0.006)
        m.box((0.1, 0.12, l + 0.1), (s * w / 2, 0.2 + h, 0), bevel=0.015)
        for i in range(9):
            m.box((0.07, h, 0.09), (s * (w / 2 + 0.05), 0.2 + h / 2, -l / 2 + 0.25 + i * (l - 0.5) / 8), bevel=0.01)
        m.box((w, h, 0.05), (0, 0.2 + h / 2, s * l / 2), bevel=0.006).box((w, 0.12, 0.1), (0, 0.2 + h, s * l / 2), bevel=0.015)
        m.box((0.16, 0.18, l), (s * 0.5, 0.1, 0), bevel=0.01)
    m.box((w, 0.05, l), (0, 0.2, 0), bevel=0).tube([[-0.12, 1.1, l / 2 + 0.03], [-0.12, 1.1, l / 2 + 0.22], [0.12, 1.1, l / 2 + 0.22], [0.12, 1.1, l / 2 + 0.03]], 0.035, 7)
    m.push((0, 1.15, 0))
    boxes = len(m.boxes)
    heap(m, w * 0.98, l * 0.97, 0.62, 'stone', '#b5b0a5', 3, flat=0.45)
    del m.boxes[boxes:]
    m.pop().solid((0, 0.65, 0), (w, 1.2, l), climb=True).solid((0, 1.35, 0), (w * 0.6, 0.5, l * 0.6), climb=True)
    for s in (-1, 1):
        m.solid((s * w / 2, 0.95, 0), (0.12, 1.62, l + 0.1)).solid((0, 0.95, s * l / 2), (w, 1.62, 0.12))


def pavilion(m, r=2.45):
    """Achteckiger Gartenpavillon mit grauem Stoffdach"""
    def corner(i, radius, y):
        a = math.tau * (i + 0.5) / 8
        return [radius * math.cos(a), y, radius * math.sin(a)]
    for i in range(8):
        x, _, z = corner(i, r - 0.12, 0)
        m.mat('metal', '#4a4e50', 0.5, 0.5).cyl(0.03, 2.05, (x, 0, z), seg=8).cyl(0.09, 0.015, (x, 0, z), seg=12)
        m.solid((x, 1.0, z), (0.08, 2.0, 0.08))
        a, b, top = corner(i, r, 2.02), corner(i + 1, r, 2.02), [0, 2.85, 0]
        n = np.cross(np.array(b) - a, np.array(top) - a)
        n = (n if n[1] > 0 else -n) / np.linalg.norm(n)
        m.mat('fabric', '#bcbcbc', 0.9, tint=1).add([a, b, top], [n] * 3, [[0, 0], [1.9, 0], [0.95, 2.6]], [0, 2, 1], 'cut')
        o = [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2]
        low = [[a[0], 1.8, a[2]], [b[0], 1.8, b[2]]]
        m.add([*low, b, a], [o] * 4, [[0, 0], [1.9, 0], [1.9, 0.22], [0, 0.22]], [0, 2, 1, 0, 3, 2], 'cut')
        m.mat('metal', '#4a4e50', 0.5, 0.5).rod(corner(i, r - 0.12, 2.04), [0, 2.83, 0], 0.014, 5).rod(corner(i, r - 0.12, 2.02), corner(i + 1, r - 0.12, 2.02), 0.014, 5)


def big_parasol(m, r=1.95):
    """Quadratischer Gastro-Schirm mit schwerem Fuß"""
    m.mat('concrete', '#8b8880', 0.95).box((0.9, 0.09, 0.9), (0, 0.05, 0), bevel=0.02)
    m.mat('wood', '#8f6d48', 0.7).cyl(0.035, 2.75, (0, 0.05, 0), seg=12)
    y0, y1 = 2.2, 2.86
    pts = [(-r, -r), (0, -r), (r, -r), (r, 0), (r, r), (0, r), (-r, r), (-r, 0)]
    for i in range(8):
        (ax, az), (bx, bz) = pts[i], pts[(i + 1) % 8]
        A, B, T = np.array([ax, y0, az], float), np.array([bx, y0, bz], float), np.array([0, y1, 0], float)
        n = np.cross(B - A, T - A)
        n = (n if n[1] > 0 else -n) / np.linalg.norm(n)
        m.mat('fabric', '#bcbcbc', 0.9, tint=1).add([A, B, T], [n] * 3, [[0, 0], [r, 0], [r / 2, r]], [0, 2, 1], 'cut')
        o = [(ax + bx) / 2, 0, (az + bz) / 2]
        m.add([A - [0, 0.2, 0], B - [0, 0.2, 0], B, A], [o] * 4, [[0, 0], [r, 0], [r, 0.2], [0, 0.2]], [0, 2, 1, 0, 3, 2], 'cut')
        m.mat('wood', '#8f6d48', 0.7).rod([0, y1 - 0.03, 0], list(A * [0.98, 1, 0.98]), 0.011, 5).rod([0, 1.75, 0], [ax * 0.5, (y0 + y1) / 2 - 0.03, az * 0.5], 0.009, 5)
    m.solid((0, 0.05, 0), (0.9, 0.1, 0.9)).solid((0, 1.4, 0), (0.08, 2.7, 0.08))


def planter(m, w=2.4, d=1.35, h=0.55):
    """Großer brauner Pflanztrog an der Einfahrt"""
    m.mat('wood', '#6d4b33', 0.85)
    for i in range(4):
        y = 0.07 + i * 0.137
        for s in (-1, 1):
            m.box((w, 0.13, 0.045), (0, y, s * (d / 2 - 0.022)), bevel=0.006).box((0.045, 0.13, d - 0.09), (s * (w / 2 - 0.022), y, 0), bevel=0.006)
    for x in (-1, 0, 1):
        for s in (-1, 1):
            m.box((0.08, h + 0.02, 0.03), (x * (w / 2 - 0.1), h / 2, s * (d / 2 + 0.012)), bevel=0.004)
    m.mat('soil', '#38291f', 1.0).box((w - 0.09, 0.06, d - 0.09), (0, h - 0.09, 0), bevel=0)
    for i in range(15):
        x, z = -w / 2 + 0.27 + (i % 5) * (w - 0.54) / 4 + 0.07 * math.sin(i * 5), (i // 5 - 1) * 0.36
        leaf_tuft(m, (x, h - 0.08, z), 0.17, 0.2 + 0.13 * ((i * 7) % 4) / 3, ('#5f8038', '#4f7433', '#78934a', '#8a6f8f')[i % 4], 9, i + 70, (i * 3) % 4)
    m.solid((0, h / 2, 0), (w, h, d), climb=True)


def boards(m):
    """Bretter und Balken, auf Kanthölzern gestapelt"""
    m.mat('wood', '#8f7350', 0.9)
    for x in (-1.0, 0, 1.0):
        m.box((0.1, 0.1, 1.3), (x, 0.05, 0), bevel=0.006)
    for k in range(7):
        for i in range(6):
            v = math.sin(k * 7.3 + i * 12.9) * 0.5 + 0.5
            m.mat('wood', ('#c08a4e', '#b57d43', '#c99a62', '#a97642')[(k * 3 + i) % 4], 0.85)
            m.box((2.7 + 0.35 * v, 0.045 if k % 3 else 0.09, 0.17), (0.12 * (v - 0.5), 0.14 + k * 0.1, -0.52 + i * 0.208), (0, (v - 0.5) * 2.2, 0), bevel=0.004)
    m.solid((0, 0.4, 0), (3.0, 0.8, 1.25), climb=True)


def scrap(m):
    """Graue Rohre, Träger und Bleche an einer Wand"""
    for i in range(16):
        v = (math.sin(i * 12.9898) * 43758.5453) % 1
        r, y = 0.04 + 0.05 * v, 0.06 + 0.11 * (i // 4)
        m.mat('metal' if i % 3 else 'rust', ('#8d9293', '#a3a7a6', '#6f6a63', '#7c8587')[i % 4], 0.6, 0.6)
        z, turn = -0.35 + 0.22 * (i % 4) + 0.05 * v, (v - 0.5) * 7
        m.push((0.5 * (v - 0.5), y + r, z), (0, turn, (v - 0.5) * 2)).tube([[-1.9 - v * 0.6, 0, 0], [1.9 + v * 0.5, 0, 0]], r, 10).pop()
    m.mat('metal', '#8a9092', 0.6, 0.5)
    for i in range(3):
        m.box((1.6, 0.012, 0.9), (-0.7 + i * 0.75, 0.62 + i * 0.03, 0.02 * i), (6 - i * 5, i * 9 - 8, 3), bevel=0)
    m.solid((0, 0.32, 0), (4.4, 0.64, 1.0), climb=True)


def potato_boxes(m):
    """Zwei gestapelte Kartoffelkisten, wie sie im Moos auf jedem Hof stehen"""
    w, d, h = 1.6, 1.2, 1.0
    for k in range(2):
        m.push((0.03 * k, k * (h + 0.12), 0.02 * k), (0, 2.5 * k, 0)).mat('wood', '#a08a6a', 0.92)
        for s in (-1, 1):
            for i in range(6):
                m.box((w, 0.135, 0.022), (0, 0.19 + i * 0.155, s * (d / 2)), bevel=0.003).box((0.022, 0.135, d), (s * (w / 2), 0.19 + i * 0.155, 0), bevel=0.003)
            for t in (-1, 1):
                m.box((0.09, h, 0.09), (s * (w / 2 - 0.06), h / 2 + 0.1, t * (d / 2 - 0.06)), bevel=0.005)
            m.box((w, 0.1, 0.1), (0, 0.05, s * (d / 2 - 0.05)), bevel=0.006)
        m.box((w - 0.03, 0.03, d - 0.03), (0, 0.13, 0), bevel=0).pop()
    m.solid((0, 1.08, 0), (w + 0.06, 2.16, d + 0.06), climb=True)


def yard_loader(m):
    """Kleiner Hoflader mit Schaufel und Überrollbügel"""
    body = '#bcbcbc'  # einfärbbar
    for s in (-1, 1):
        for z in (-0.62, 0.62):
            tyre(m, 0.4, 0.3, (s * 0.5, 0.4, z), True, '#c9cbc6')
    m.mat('plain', body, 0.5, tint=1).box((0.72, 0.5, 1.0), (0, 0.85, -0.72), bevel=0.07).box((0.68, 0.3, 0.95), (0, 0.62, 0.55), bevel=0.05)
    m.mat('plain', '#212426', 0.7).box((0.5, 0.1, 0.45), (0, 1.0, -0.02), bevel=0.04).box((0.5, 0.45, 0.1), (0, 1.25, -0.28), (-8, 0, 0), bevel=0.04).box((0.6, 0.3, 0.02), (0, 0.85, -1.23), bevel=0.004)
    m.rod([0, 0.75, 0.55], [0, 1.22, 0.35], 0.025, 7).tube([[0.17 * math.cos(a), 1.23 + 0.05 * math.sin(a), 0.34 + 0.16 * math.sin(a)] for a in np.linspace(0, math.tau, 15)[:-1]], 0.014, 6, closed=True)
    m.tube([[-0.36, 1.0, -0.42], [-0.36, 2.0, -0.42], [-0.3, 2.08, -0.42], [0.3, 2.08, -0.42], [0.36, 2.0, -0.42], [0.36, 1.0, -0.42]], 0.028, 8)
    m.mat('plain', body, 0.5, tint=1).box((0.8, 0.04, 0.95), (0, 2.1, -0.1), bevel=0.015)
    for s in (-1, 1):
        m.rod([s * 0.31, 2.08, 0.32], [s * 0.31, 0.75, 0.75], 0.022, 7).box((0.08, 0.12, 1.3), (s * 0.25, 0.72, 1.2), (24, 0, 0), bevel=0.01)
        m.mat('metal', '#b8bcbc', 0.3, 0.9).rod([s * 0.2, 0.5, 0.95], [s * 0.2, 0.62, 1.5], 0.02, 7).mat('plain', body, 0.5, tint=1)
    m.mat('metal', '#6d7274', 0.55, 0.6).box((1.2, 0.03, 0.5), (0, 0.1, 2.02), (4, 0, 0), bevel=0.004).box((1.2, 0.5, 0.03), (0, 0.34, 1.78), (-14, 0, 0), bevel=0.004)
    for s in (-1, 1):
        m.box((0.03, 0.4, 0.42), (s * 0.59, 0.26, 1.95), bevel=0.004)
    m.solid((0, 0.7, -0.1), (1.25, 0.95, 2.1)).solid((0, 1.6, -0.35), (0.75, 1.0, 0.4)).solid((0, 0.32, 1.9), (1.2, 0.55, 0.6))


def pit_lid(m, r=3.6):
    """Betondeckel einer Güllegrube, fast bündig, mit Einstieg"""
    m.mat('concrete', '#a5a197', 0.95).lathe([(r, -0.2), (r, 0.1), (r - 0.04, 0.14), (0, 0.17)], 48, crease=30)
    m.mat('concrete', '#8b877d', 0.95)
    for a in (0, 60, 120):
        m.box((2 * r - 0.1, 0.012, 0.03), (0, 0.155, 0), (0, a, 0), bevel=0)
    m.mat('rust', '#6f625a', 0.8, 0.4).box((0.9, 0.04, 0.9), (r * 0.55, 0.17, r * 0.3), bevel=0.01)
    for a in (0, 30, 60):
        m.solid((0, 0.07, 0), (r * 1.42, 0.16, r * 1.42), a, climb=True)


def globe_lamp(m):
    """Weiße Kugelleuchte im Rasen"""
    m.mat('plain', '#4a4e50', 0.6).cyl(0.09, 0.1, seg=14)
    m.mat('plain', '#e3e1d8', 0.35).ball(0.27, (0, 0.33, 0), 22)
    m.solid((0, 0.32, 0), (0.42, 0.6, 0.42))


MODELS = {
    'sattelzug': truck, 'betondeckel': pit_lid, 'pferdeanhaenger': horse_trailer, 'gartenhaus': lambda m: flat_shed(m, 4.0, 3.5, 2.15, '#7a4a38'), 'schuppen': lambda m: flat_shed(m, 5.0, 3.0), 'schuppen-gross': lambda m: flat_shed(m, 6.0, 3.4),
    'carport-hell': lambda m: post_roof(m, 6.6, 4.7, 2.2, '#d5d3cb'), 'schuppen-klein': lambda m: flat_shed(m, 2.8, 2.6, 2.05), 'unterstand': shelter_small, 'container': skip, 'pavillon': pavilion,
    'schirm-gross': big_parasol, 'pflanztrog': planter, 'bretterstapel': boards, 'schrott': scrap, 'kartoffelkisten': potato_boxes, 'hoflader': yard_loader,
    'kugelleuchte': globe_lamp, 'findlinge': boulders,
    'erdhaufen': lambda m: heap(m, 8.6, 5.8, 1.7, 'soil', '#5a4735', 2, flat=0.8), 'kieshaufen': lambda m: heap(m, 5.0, 4.2, 1.6, 'soil', '#a99c86', 5),
    'spanhaufen': lambda m: heap(m, 9.6, 8.2, 1.3, 'soil', '#b99a68', 8, flat=0.7), 'planenhaufen': lambda m: heap(m, 5.8, 2.0, 0.75, 'fabric', '#7c8c96', 11, rough=0.6, flat=0.4),
}
