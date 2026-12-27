"""Rund um den Kreisverkehr in Block 5: Baustelle, Boote, Trafostation, Aufsteller, Sonnensegel, abgedeckte Becken."""
import math
import random
import numpy as np
from trade import basin
from vehicles import tyre
from yardworks import heap


def excavator(m):
    """Kompaktbagger mit weißem Kabinendach, der Löffel ruht vor ihm auf dem Boden. Vorn ist +z."""
    paint, dark, steel = '#d9a62b', '#24282a', '#8d9293'
    for s in (-1, 1):
        # Kettenlaufwerk
        x, r, half = s * 0.72, 0.27, 0.82
        belt = [[x, r + r * math.cos(a), half + r * math.sin(a)] for a in np.linspace(0, math.pi, 9)] + [[x, r - r * math.cos(a), -half - r * math.sin(a)] for a in np.linspace(0, math.pi, 9)]
        m.mat('plain', dark, 0.9).push((x, r, 0))
        m.box((0.34, 2 * r - 0.06, 2 * half), (0, 0, 0), bevel=0.02)
        for z in (-half, half):
            m.cyl(r - 0.03, 0.34, (0.17, 0, z), (0, 0, 90), 18, bevel=0.02)
        m.pop()
        if m.q < 2:
            loop = np.array(belt + belt[:1])
            step = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(loop, axis=0), axis=1))])
            n = 34
            for k in range(n):
                d = step[-1] * k / n
                i = min(int(np.searchsorted(step, d, 'right')) - 1, len(loop) - 2)
                p, q = loop[i], loop[i + 1]
                at = p + (q - p) * (d - step[i]) / (step[i + 1] - step[i])
                pitch = math.degrees(math.atan2(-(q - p)[1], (q - p)[2]))
                m.mat('plain', '#1b1d1e', 0.95).box((0.38, 0.045, 0.075), tuple(at), (pitch, 0, 0), bevel=0.008)
        m.mat('plain', '#53585a', 0.7, 0.3)
        for z in (-0.5, -0.17, 0.17, 0.5):
            m.cyl(0.1, 0.03, (x + s * 0.17 + 0.015, 0.16, z), (0, 0, 90), 14)
        m.cyl(0.19, 0.04, (x + s * 0.17 + 0.02, r, -half), (0, 0, 90), 16)
    m.mat('plain', dark, 0.8).box((1.1, 0.2, 1.0), (0, 0.38, 0), bevel=0.02).cyl(0.42, 0.14, (0, 0.48, 0), seg=22)
    # Räumschild hinten
    m.mat('plain', paint, 0.55).box((1.78, 0.4, 0.05), (0, 0.25, -1.34), (-10, 0, 0), bevel=0.01)
    for s in (-1, 1):
        m.box((0.09, 0.1, 0.8), (s * 0.35, 0.3, -0.98), bevel=0.01)
    # Oberwagen
    m.mat('plain', paint, 0.5)
    m.loft([(0.62, 0.8, 0.86, 0.22), (0.78, 0.84, 0.9, 0.26), (1.2, 0.84, 0.9, 0.3), (1.3, 0.8, 0.84, 0.3)], (0, 0, -0.18))
    m.mat('plain', dark, 0.8)
    for i in range(6):
        m.box((0.5, 0.02, 0.012), (0.35, 0.86 + i * 0.055, -1.09), bevel=0.002)
    # Kabine links, weißes Dach über die ganze Breite
    x0, x1, z0, z1, y0, y1 = -0.78, 0.42, -0.55, 0.66, 1.26, 2.46
    m.mat('plain', '#2c3032', 0.55)
    for x in (x0, x1):
        for z in (z0, z1):
            m.box((0.07, y1 - y0, 0.07), (x, (y0 + y1) / 2, z), bevel=0.012)
        m.box((0.05, 0.06, z1 - z0), (x, y0 + 0.05, (z0 + z1) / 2), bevel=0.008)
    m.box((x1 - x0, 0.06, 0.05), ((x0 + x1) / 2, y0 + 0.05, z1), bevel=0.008).box((x1 - x0, 0.06, 0.05), ((x0 + x1) / 2, y0 + 0.62, z0), bevel=0.008)
    m.mat('plain', '#1e2123', 0.8).box((0.48, 0.12, 0.46), (-0.18, 1.52, -0.1), bevel=0.04).box((0.48, 0.6, 0.12), (-0.18, 1.84, -0.34), (-9, 0, 0), bevel=0.05)
    for s in (-1, 1):
        m.box((0.14, 0.24, 0.3), (-0.18 + s * 0.34, 1.42, 0.0), bevel=0.03).rod([-0.18 + s * 0.34, 1.5, 0.12], [-0.18 + s * 0.34, 1.78, 0.16], 0.016, 6)
    m.mat('plain', '#e6e6e1', 0.45).loft([(y1, 1.0, 0.96, 0.12), (y1 + 0.07, 1.0, 0.96, 0.14), (y1 + 0.12, 0.92, 0.88, 0.16)], (0.02, 0, 0.04))
    m.mat('plain', '#d9772b', 0.4).cyl(0.06, 0.12, (0.6, y1 + 0.12, -0.6), seg=12)
    # Ausleger mittig, Stiel, Löffel
    a, b, c, d = np.array([0.1, 0.95, 0.72]), np.array([0.1, 2.28, 1.72]), np.array([0.1, 1.86, 2.72]), np.array([0.1, 0.62, 2.42])
    m.mat('plain', dark, 0.7).box((0.36, 0.42, 0.24), (0.1, 0.86, 0.76), bevel=0.03)
    for p, q, w, t in ((a, b, 0.17, 0.25), (b, c, 0.16, 0.22), (c, d, 0.14, 0.2)):
        mid, v = (p + q) / 2, q - p
        m.mat('plain', paint, 0.5).box((w, t, np.linalg.norm(v) + 0.12), tuple(mid), (math.degrees(math.atan2(-v[1], v[2])), 0, 0), bevel=0.02)
    for p in (a, c, d):
        m.mat('metal', steel, 0.4, 0.8).cyl(0.05, 0.28, (p[0] + 0.14, p[1], p[2]), (0, 0, 90), 12)
    for p, q in (([0.1, 0.8, 0.98], [0.1, 1.62, 1.4]), ([0.1, 2.42, 1.66], [0.1, 2.12, 2.84]), ([0.1, 1.6, 2.8], [0.1, 0.72, 2.6])):
        p, q = np.array(p), np.array(q)
        m.mat('plain', dark, 0.5).rod(p, p + (q - p) * 0.6, 0.05, 10).mat('metal', '#c9cdce', 0.2, 1).rod(p + (q - p) * 0.58, q, 0.028, 8)
    m.mat('plain', paint, 0.5).box((0.1, 0.4, 0.16), (0.1, 1.98, 2.78), (22, 0, 0), bevel=0.02).box((0.2, 0.16, 0.2), (0.1, 2.36, 1.68), bevel=0.02)
    m.mat('metal', '#6f6a62', 0.7, 0.5)
    arc = [(0.62 + 0.0, 2.42), (0.3, 2.62), (0.06, 2.5), (0.02, 2.2), (0.14, 1.96)]
    for (y, z), (yy, zz) in zip(arc, arc[1:]):
        m.box((0.6, 0.03, math.hypot(yy - y, zz - z) + 0.03), (0.1, (y + yy) / 2, (z + zz) / 2), (math.degrees(math.atan2(-(yy - y), zz - z)), 0, 0), bevel=0.004)
    for s in (-1, 1):
        m.extrude([(2.42, 0.62), (1.96, 0.14), (2.2, 0.02), (2.5, 0.06), (2.62, 0.3)], 0.025, (0.1 + s * 0.29, 0, 0), (0, -90, 0))
    if m.q == 0:
        for k in range(4):
            m.box((0.07, 0.035, 0.16), (-0.12 + k * 0.147, 0.17, 1.9), (-28, 0, 0), bevel=0.006)
    for x in (x0, x1):
        for z in (z0, z1):
            m.solid((x, (y0 + y1) / 2, z), (0.09, y1 - y0, 0.09))
    m.solid((-0.72, 0.28, 0), (0.38, 0.54, 2.1)).solid((0.72, 0.28, 0), (0.38, 0.54, 2.1)).solid((0, 0.35, 0), (1.1, 0.5, 0.95)).solid((0, 0.26, -1.32), (1.78, 0.42, 0.14)).solid((0, 0.95, -0.18), (1.66, 0.7, 1.75)).solid((0.02, 2.52, 0.04), (2.0, 0.13, 1.92)).solid((-0.18, 1.75, -0.15), (0.8, 0.9, 0.55)).solid((0.1, 0.32, 2.3), (0.6, 0.6, 0.65)).solid((0.1, 1.9, 2.2), (0.18, 0.5, 1.1))


def shaft(m, r=1.32):
    """Schachtbauwerk aus Betonringen im Rohbau, der Kragen steht über dem Schotter, innen dunkel."""
    m.mat('concrete', '#a9a69c', 0.95)
    m.lathe([(r + 0.12, -0.15), (r + 0.12, 0.12), (r + 0.1, 0.14), (r, 0.14), (r, 0.42), (r - 0.02, 0.44), (r - 0.2, 0.44), (r - 0.22, 0.42), (r - 0.22, 0.02)], 48, crease=30)
    m.mat('plain', '#2b2a27', 1.0).lathe([(r - 0.2, 0.04), (0, 0.04)], 32)
    m.mat('concrete', '#b9b6ab', 0.95).lathe([(0.66, 0.03), (0.66, 0.6), (0.64, 0.62), (0.52, 0.62), (0.5, 0.6), (0.5, 0.3)], 36, crease=30)
    m.mat('concrete', '#8f8c83', 0.95).lathe([(0.52, 0.31), (0, 0.32)], 28)
    m.mat('metal', '#7f8586', 0.5, 0.7)
    for a in (40, 160, 280):
        m.push(rot=(0, a, 0)).tube([[-0.07, 0.42, r - 0.1], [-0.07, 0.53, r - 0.1], [0.07, 0.53, r - 0.1], [0.07, 0.42, r - 0.1]], 0.012, 6).pop()
    for a in range(0, 180, 30):
        m.solid((0, 0.2, 0), (2 * r * 0.97, 0.44, r * 0.5), a, climb=True)
    m.solid((0, 0.3, 0), (0.95, 0.62, 0.95), climb=True)


def manhole_ring(m):
    """Schachtkonus aus Beton, abgestellt am Straßenrand"""
    m.mat('concrete', '#c9c6bb', 0.95).lathe([(0.6, 0), (0.6, 0.5), (0.58, 0.54), (0.42, 1.0), (0.42, 1.12), (0.4, 1.14), (0.32, 1.14), (0.31, 1.0)], 36, crease=30)
    m.mat('plain', '#2b2a27', 1.0).lathe([(0.32, 1.0), (0, 1.0)], 20)
    m.solid((0, 0.28, 0), (1.06, 0.56, 1.06)).solid((0, 0.8, 0), (0.8, 0.66, 0.8))


def transformer(m, l=3.0, w=2.3, h=1.95):
    """Trafostation als Betonfertigteil: glatter heller Putz, Blechtüren mit Lüftung vorn, flaches Dach."""
    m.mat('concrete', '#8f8d86', 0.95).box((l + 0.02, 0.3, w + 0.02), (0, 0.02, 0), bevel=0.01)
    m.mat('concrete', '#d6d4ca', 0.9).box((l, h - 0.14, w), (0, h / 2 + 0.07, 0), bevel=0.015)
    m.mat('concrete', '#dddbd2', 0.9).box((l + 0.16, 0.14, w + 0.16), (0, h + 0.09, 0), bevel=0.02)
    m.mat('plain', '#5d7d68', 0.5, 0.1)
    for x, bw in ((-0.72, 0.62), (-0.08, 0.62), (0.88, 0.9)):
        m.box((bw, 1.6, 0.035), (x, 1.02, w / 2 + 0.012), bevel=0.006)
        for y0 in (0.42, 1.42):
            for i in range(7):
                m.box((bw * 0.7, 0.012, 0.03), (x, y0 + i * 0.045, w / 2 + 0.036), (28, 0, 0), bevel=0.001)
    m.mat('metal', '#40474a', 0.5, 0.5).box((0.03, 0.16, 0.03), (-0.45, 1.05, w / 2 + 0.045), bevel=0.004).box((0.03, 0.16, 0.03), (0.52, 1.05, w / 2 + 0.045), bevel=0.004)
    # Warnzeichen
    m.mat('plain', '#e3b91f', 0.5).extrude([(-0.11, 0), (0.11, 0), (0, 0.19)], 0.004, (0.88, 1.1, w / 2 + 0.032))
    m.mat('plain', '#1d1e1f', 0.6).extrude([(0.02, 0.15), (-0.035, 0.085), (0.0, 0.085), (-0.012, 0.035), (0.035, 0.1), (0.004, 0.1)], 0.003, (0.88, 1.1, w / 2 + 0.036))
    m.mat('plain', '#6f7472', 0.7)
    for s in (-1, 1):
        for i in range(8):
            m.box((0.02, 0.016, 0.9), (s * (l / 2 + 0.006), 1.35 + i * 0.05, 0), (0, 0, s * -25), bevel=0.001)
    m.solid((0, h / 2 + 0.08, 0), (l + 0.02, h + 0.16, w + 0.02))


def hull(m, length, beam, depth, sheer=0.12, inside=True, color='#8d9496'):
    """Bootsrumpf aus Spanten, Bug nach +z, Kiel auf y = 0."""
    n, k = ((18, 7), (9, 4), (5, 2))[m.q]
    def ring(t, off):
        w = beam / 2 * (0.86 + 0.14 * math.sin(math.pi * min(t / 0.55, 1) / 2)) * (1 - max(0, (t - 0.45) / 0.55) ** 2.3) - off
        w = max(w, 0.015)
        top = depth + sheer * (t * 2 - 0.8) ** 2
        low = off + depth * 0.55 * max(0, (t - 0.7) / 0.3) ** 2
        z = -length / 2 + t * length - off * (1 if t > 0.5 else -1)
        half = [(w * (0.7 + 0.3 * math.sin(i / k * math.pi / 2)) * (i / k > 0) if i else 0, low + (top - low) * (i / k) ** 1.7, z) for i in range(k + 1)]
        return [(-x, y, z) for x, y, z in half[::-1]] + half[1:]
    def skin(off, flip, c):
        P = np.array([p for i in range(n + 1) for p in ring(i / n, off)])
        s = 2 * k + 1
        I = []
        for i in range(n):
            for j in range(s - 1):
                a, b = i * s + j, i * s + j + 1
                I += [[a, b, b + s], [a, b + s, a + s]]
        I = np.array(I) if flip else np.array(I)[:, ::-1]
        N = np.zeros_like(P)
        f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
        for c0 in range(3):
            np.add.at(N, I[:, c0], f)
        m.mat('plain', c, 0.45, 0.25).add(P, N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9), P[:, [2, 1]], I)
    skin(0, False, color)
    if inside:
        skin(0.03, True, color)
    rims = [ring(i / n, 0.015) for i in range(n + 1)]
    return [r[0] for r in rims], [r[-1] for r in rims], rims[0]


def rowing_boat(m, length=3.1, beam=1.35, depth=0.42):
    """Kleines Ruderboot aus Aluminium, zwei Bänke, die Riemen liegen darin."""
    left, right, stern = hull(m, length, beam, depth, color='#8f9799')
    m.mat('metal', '#a7adae', 0.4, 0.7).tube(left, 0.022, 7).tube(right, 0.022, 7)
    m.mat('plain', '#878f91', 0.45, 0.3).quad([(-beam * .36, 0.03, -length / 2 + .02), (beam * .36, 0.03, -length / 2 + .02), (beam * .43, depth + .07, -length / 2 + .02), (-beam * .43, depth + .07, -length / 2 + .02)]).quad([(beam * .36, 0.03, -length / 2), (-beam * .36, 0.03, -length / 2), (-beam * .43, depth + .07, -length / 2), (beam * .43, depth + .07, -length / 2)])
    m.mat('wood', '#8d7350', 0.8)
    for z, w in ((-length / 2 + 0.35, 1.12), (0.12, 1.2)):
        m.box((beam * 0.9, 0.028, 0.24), (0, depth * 0.72, z), bevel=0.006)
    m.box((0.5, 0.02, 1.7), (0, 0.07, -0.1), bevel=0.004)
    for s in (-1, 1):
        m.mat('wood', '#a88a5e', 0.7).rod([s * 0.24, 0.34, -1.3], [s * 0.17, 0.34, 0.5], 0.019, 7).box((0.12, 0.016, 0.42), (s * 0.165, 0.34, 0.66), bevel=0.006)
    m.solid((0, 0.05, -0.2), (0.9, 0.1, 2.3), climb=True)
    for s in (-1, 1):
        m.solid((s * beam * 0.46, depth / 2, -0.35), (0.08, depth, length * 0.7), climb=True).solid((s * beam * 0.27, depth / 2, length * 0.34), (0.08, depth, 0.75), -s * 34, climb=True)
    m.solid((0, depth / 2, -length / 2 + 0.03), (beam * 0.85, depth, 0.08), climb=True)


def covered_boat(m, length=4.3, beam=1.8):
    """Motorboot unter heller Plane auf seinem Trailer, Bug und Deichsel nach +z"""
    for s in (-1, 1):
        tyre(m, 0.29, 0.17, (s * 0.88, 0.29, -0.55))
        m.mat('metal', '#a4aaab', 0.45, 0.8).box((0.06, 0.08, 3.2), (s * 0.55, 0.42, -0.25), bevel=0.008).rod([s * 0.55, 0.42, 1.3], [0, 0.42, 2.45], 0.035, 8)
        m.mat('plain', '#24282a', 0.7).box((0.24, 0.02, 0.62), (s * 0.88, 0.62, -0.55), bevel=0.006)
        m.mat('plain', '#8f2a22', 0.4).box((0.16, 0.08, 0.03), (s * 0.78, 0.5, -1.9), bevel=0.006)
    m.mat('metal', '#a4aaab', 0.45, 0.8).box((1.7, 0.07, 0.07), (0, 0.32, -0.55), bevel=0.008).box((1.7, 0.09, 0.05), (0, 0.45, -1.87), bevel=0.008).rod([0, 0.42, 2.4], [0, 0.42, 2.85], 0.035, 8)
    m.rod([0, 0, 2.5], [0, 0.55, 2.5], 0.024, 8).cyl(0.09, 0.05, (0.025, 0.09, 2.5), (0, 0, 90), 12)
    m.push((0, 0.5, 0))
    left, right, _ = hull(m, length, beam, 0.62, 0.1, False, '#dcdcd6')
    # Plane: von Bord zu Bord über eine Firststütze, zwischen den Spanngurten etwas eingefallen
    n, k = ((24, 10), (10, 5), (5, 2))[m.q]
    P = []
    for i in range(n + 1):
        t = i / n
        a, b = np.array(left[min(round(t * (len(left) - 1)), len(left) - 1)]), np.array(right[min(round(t * (len(right) - 1)), len(right) - 1)])
        f = t * (len(left) - 1)
        g = min(int(f), len(left) - 2)
        a = np.array(left[g]) * (1 - f + g) + np.array(left[g + 1]) * (f - g)
        b = np.array(right[g]) * (1 - f + g) + np.array(right[g + 1]) * (f - g)
        ridge = 0.52 * math.sin(math.pi * min(1, 0.18 + t * 0.95)) ** 0.7 if t < 0.86 else 0.12
        ridge = 0.5 * (1 - max(0, (t - 0.35) / 0.65) ** 2) * min(1, 0.45 + t * 2.4)
        for j in range(k + 1):
            u = j / k * 2 - 1
            p = a + (b - a) * (j / k)
            sag = 0.02 * math.sin(t * 34) * (1 - u * u)
            P.append(p * [1.03, 1, 1.005] + [0, ridge * (1 - abs(u) ** 1.5) + sag, 0])
    P = np.array(P)
    I = np.array([v for i in range(n) for j in range(k) for v in ([i * (k + 1) + j, (i + 1) * (k + 1) + j, (i + 1) * (k + 1) + j + 1], [i * (k + 1) + j, (i + 1) * (k + 1) + j + 1, i * (k + 1) + j + 1])])
    N = np.zeros_like(P)
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    for c in range(3):
        np.add.at(N, I[:, c], f)
    m.mat('fabric', '#d9dbd8', 0.6).add(P, N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9), P[:, [0, 2]], I)
    # Überstand der Plane am Bord und am Heck
    row = k + 1
    for edge in (range(0, len(P), row), range(k, len(P), row)):
        line = [P[i] for i in edge]
        for p, q in zip(line, line[1:]):
            out = np.array([0.02 * np.sign(p[0]), 0, 0])
            quad = [p - [0, 0.13, 0] + out, q - [0, 0.13, 0] + out, q + out * .3, p + out * .3]
            m.mat('fabric', '#cfd2cf', 0.6).quad(quad if p[0] < 0 else quad[::-1])
    back = P[:row]
    for p, q in zip(back, back[1:]):
        m.quad([[q[0], left[0][1] - 0.4, q[2]], [p[0], left[0][1] - 0.4, p[2]], p, q])
    m.pop()
    m.solid((0, 0.75, -0.35), (1.75, 1.05, 3.4)).solid((0, 0.85, 1.6), (0.9, 0.7, 0.8)).solid((0, 0.42, 2.4), (0.12, 0.2, 0.9))


def sun_sail(m, l=4.4, w=3.5):
    """Sonnensegel an vier Pfosten, zwei Ecken höher, Kanten nach innen geschwungen"""
    corners = np.array([[-l / 2, 2.45, -w / 2], [l / 2, 1.95, -w / 2], [l / 2, 2.45, w / 2], [-l / 2, 1.95, w / 2]])
    m.mat('metal', '#7c8385', 0.45, 0.7)
    for c in corners:
        m.cyl(0.035, c[1] + 0.12, (c[0], 0, c[2]), seg=12).cyl(0.07, 0.02, (c[0], 0, c[2]), seg=14)
    n = (14, 7, 3)[m.q]
    s, t = np.meshgrid(np.linspace(0, 1, n + 1), np.linspace(0, 1, n + 1), indexing='ij')
    def at(s, t):
        a, b = 0.05 + 0.9 * s, 0.05 + 0.9 * t
        a = a + (0.5 - a) * 0.28 * 4 * t * (1 - t) * abs(2 * s - 1) ** 2
        b = b + (0.5 - b) * 0.28 * 4 * s * (1 - s) * abs(2 * t - 1) ** 2
        A, B, C, D = corners
        return (A * ((1 - a) * (1 - b))[..., None] + B * (a * (1 - b))[..., None] + C * (a * b)[..., None] + D * ((1 - a) * b)[..., None])
    P = at(s, t)
    e = 1e-3
    N = np.cross(at(s, t + e) - P, at(s + e, t) - P).reshape(-1, 3)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    N *= np.sign(N[:, 1:2])
    P = P.reshape(-1, 3)
    r = n + 1
    I = np.array([v for i in range(n) for j in range(n) for v in ([i * r + j, i * r + j + 1, (i + 1) * r + j + 1], [i * r + j, (i + 1) * r + j + 1, (i + 1) * r + j])])
    m.mat('fabric', '#bcbcbc', 0.9, tint=1).add(P, N, P[:, [0, 2]], I).add(P - [0, 0.006, 0], -N, P[:, [0, 2]], I[:, ::-1])
    m.mat('metal', '#b9bebf', 0.3, 0.9)
    for c, p in zip(corners, (P[0], P[n * r], P[-1], P[n])):
        m.rod(c + [0, 0.05, 0], p, 0.006, 5)
    for c in corners:
        m.solid((c[0], c[1] / 2, c[2]), (0.09, c[1], 0.09))


def stand(m, side=3.3, h=1.15):
    """Dreieckiger Aufsteller aus drei weißen Tafeln an Holzpfosten, von allen Straßenseiten lesbar. Ohne Schrift und Marke."""
    r = side / (2 * math.sqrt(3))
    for i, (sky, band, dot) in enumerate((('#3f7fa8', '#e8e5da', '#d9a02b'), ('#5b8f4a', '#e8e5da', '#c4452f'), ('#b8452f', '#e8e5da', '#4d7f3f'))):
        m.push(rot=(0, 120 * i, 0))
        w, y = side - 0.24, 0.15 + (h - 0.15) / 2
        m.mat('plain', '#e2e1da', 0.5).box((w, h - 0.15, 0.03), (0, y, r), bevel=0.004)
        face = r + 0.0165
        m.mat('plain', sky, 0.45).box((w - 0.12, 0.34, 0.003), (0, h - 0.25, face), bevel=0)
        m.mat('plain', dot, 0.45).cyl(0.2, 0.004, (-w / 2 + 0.42, 0.48, face), (90, 0, 0), 24, bevel=0)
        for k, len_ in enumerate((1.5, 1.2, 1.35)):
            m.mat('plain', '#8d9088', 0.5).box((len_, 0.045, 0.003), (0.1 + len_ / 2 - 0.6, 0.62 - k * 0.13, face), bevel=0)
        m.mat('wood', '#8a7656', 0.85)
        for x in (-w / 2 + 0.3, 0, w / 2 - 0.3):
            m.box((0.06, h + 0.04, 0.045), (x, (h + 0.04) / 2 - 0.02, r - 0.038), bevel=0.005)
        for yy in (0.32, h - 0.2):
            m.box((w - 0.1, 0.07, 0.025), (0, yy, r - 0.072), bevel=0.004)
        m.solid((0, h / 2, r - 0.02), (w, h, 0.1))
        m.pop()


def big_basin(m):
    """Größeres eingelassenes Becken, sonst wie das kleine"""
    basin(m, 7.6, 4.0)


def covered_pool(m, r=1.75, h=0.95):
    """Runder Aufstellpool mit gespannter Abdeckung (einfärbbar), Rahmen dunkel"""
    m.mat('plain', '#55595b', 0.55).lathe([(r, 0), (r + 0.015, h * 0.5), (r, h - 0.02)], 40)
    m.mat('plain', '#3a3e40', 0.5).lathe([(r + 0.05, h - 0.05), (r + 0.06, h), (r - 0.05, h), (r - 0.06, h - 0.05)], 40)
    for i in range(12):
        m.push(rot=(0, i * 30, 0)).box((0.09, h - 0.03, 0.05), (0, h / 2, r + 0.035), bevel=0.01).pop()
    rings, seg = ((10, 48), (5, 28), (2, 16))[m.q]
    P = [[0, h - 0.07, 0]]
    for i in range(1, rings + 1):
        for k in range(seg):
            a, t = math.tau * k / seg, i / rings
            P.append([(r + 0.03) * t * math.cos(a), h - 0.07 + 0.09 * t ** 3 + 0.012 * math.sin(9 * a) * t * (t < 1) + 0.01 * math.sin(5 * a + 9 * t) * (t < 1), (r + 0.03) * t * math.sin(a)])
    for k in range(seg):
        a = math.tau * k / seg
        P.append([(r + 0.075) * math.cos(a), h - 0.13 - 0.02 * math.sin(11 * a), (r + 0.075) * math.sin(a)])
    P = np.array(P)
    I = [[0, 1 + (k + 1) % seg, 1 + k] for k in range(seg)]
    for i in range(rings):
        for k in range(seg):
            a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
            I += [[a, b, b + seg], [a, b + seg, a + seg]]
    I = np.array(I)
    N = np.zeros_like(P)
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    for c in range(3):
        np.add.at(N, I[:, c], f)
    if N[:, 1].mean() < 0:
        N, I = -N, I[:, ::-1]
    m.mat('fabric', '#bcbcbc', 0.55, tint=1).add(P, N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9), P[:, [0, 2]], I)
    m.mat('metal', '#c9cdcd', 0.3, 0.85)
    for x in (-0.23, 0.23):
        m.tube([[x, 0, r + 0.55], [x, h + 0.55, r + 0.12], [x, h + 0.55, r - 0.02], [x, h + 0.02, r - 0.06]], 0.018, 8)
    for i in range(3):
        y = 0.25 + i * 0.28
        m.box((0.44, 0.03, 0.09), (0, y, r + 0.55 - 0.45 * y / (h + 0.65)), bevel=0.008)
    for ry in (0, 30, 60):
        m.solid((0, h / 2, 0), (r * 1.93, h, r * 0.52), ry, climb=True).solid((0, h / 2, 0), (r * 1.93, h, r * 0.52), ry + 90, climb=True)


def box_trailer(m, l=3.6, w=1.9, h=1.45):
    """Geschlossener Kastenanhänger mit grauem Koffer, Deichsel nach +z"""
    y = 0.5
    for s in (-1, 1):
        for z in (-0.42, 0.32):
            tyre(m, 0.3, 0.18, (s * (w / 2 - 0.02), 0.3, z - 0.1))
        m.mat('plain', '#2b2f31', 0.7).box((0.24, 0.025, 1.5), (s * (w / 2 + 0.0), 0.64, -0.15), bevel=0.006)
        m.mat('metal', '#9ba1a2', 0.45, 0.8).rod([s * 0.55, 0.45, l / 2 - 0.1], [0, 0.45, l / 2 + 0.95], 0.035, 8)
        m.mat('plain', '#94281f', 0.4).box((0.1, 0.22, 0.03), (s * (w / 2 - 0.1), 0.62, -l / 2 - 0.012), bevel=0.006)
    m.mat('metal', '#9ba1a2', 0.45, 0.8).box((w - 0.1, 0.1, l), (0, y - 0.03, 0), bevel=0.008).rod([0, 0.45, l / 2 + 0.9], [0, 0.45, l / 2 + 1.2], 0.035, 8).rod([0.12, 0, l / 2 + 0.6], [0.12, 0.62, l / 2 + 0.6], 0.022, 8)
    m.mat('plain', '#bcbcbc', 0.5, tint=1).box((w - 0.26, h, l), (0, y + 0.03 + h / 2, 0), bevel=0.012)
    m.mat('metal', '#b9bebf', 0.4, 0.8)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((0.05, h + 0.02, 0.05), (sx * (w / 2 - 0.14), y + 0.03 + h / 2, sz * (l / 2 - 0.01)), bevel=0.006)
        for yy in (y + 0.05, y + h + 0.02):
            m.box((0.05, 0.05, l), (sx * (w / 2 - 0.14), yy, 0), bevel=0.006)
        for zz in np.linspace(-l / 2 + 0.6, l / 2 - 0.6, 5):
            m.box((0.012, h - 0.08, 0.03), (sx * (w / 2 - 0.127), y + 0.03 + h / 2, zz), bevel=0.002)
        m.rod([sx * 0.12, y + 0.12, -l / 2 - 0.02], [sx * 0.12, y + h - 0.06, -l / 2 - 0.02], 0.014, 6)
    m.box((w - 0.26, 0.05, 0.05), (0, y + h + 0.02, -l / 2), bevel=0.006).box((w - 0.26, 0.05, 0.05), (0, y + h + 0.02, l / 2), bevel=0.006)
    m.solid((0, y + h / 2, 0), (w - 0.1, h + 0.12, l)).solid((0, 0.45, l / 2 + 0.6), (0.3, 0.2, 1.1)).solid((0, 0.3, -0.15), (w + 0.1, 0.55, 1.5))


def brush_pile(m):
    """Reisighaufen: Äste kreuz und quer über einem dunklen Kern"""
    heap(m, 5.6, 5.0, 1.55, 'soil', '#5d4f3f', 4, flat=0.75)
    rng = random.Random(9)
    for i in range((190, 60, 14)[m.q]):
        a, t = rng.uniform(0, math.tau), math.sqrt(rng.uniform(0, 0.95))
        x, z = 2.35 * t * math.cos(a), 2.1 * t * math.sin(a)
        y = 1.4 * (1 - t) ** 0.75 + rng.uniform(0.0, 0.16)
        d, len_ = rng.uniform(0, math.tau), rng.uniform(0.7, 1.9)
        v = np.array([math.cos(d), rng.uniform(-0.28, 0.35), math.sin(d)]) * len_ / 2
        p, q = np.array([x, y, z]) - v, np.array([x, y, z]) + v
        p[1], q[1] = max(p[1], 0.04), max(q[1], 0.04)
        c = rng.choice(['#6f5d49', '#85725a', '#5a4a3a', '#93826a'])
        mid = (p + q) / 2 + [rng.uniform(-0.1, 0.1), rng.uniform(0, 0.09), rng.uniform(-0.1, 0.1)]
        m.mat('wood', c, 0.95).tube([p, mid, q], rng.uniform(0.012, 0.032) * (1, 1.6, 3)[m.q], 5)


def barrier(m, w=2.0):
    """Absperrschranke mit rot-weißem Balken auf zwei Fußplatten"""
    for s in (-1, 1):
        m.mat('plain', '#2d2f30', 0.9).box((0.24, 0.1, 0.7), (s * (w / 2 - 0.25), 0.05, 0), bevel=0.02)
        m.mat('plain', '#e4e2dc', 0.5).box((0.045, 1.0, 0.045), (s * (w / 2 - 0.25), 0.58, 0), bevel=0.006)
    n = 8
    for y, h in ((0.94, 0.25), (0.42, 0.12)):
        for k in range(n):
            m.mat('plain', '#b9281f' if k % 2 == 0 else '#ebe9e3', 0.45).box((w / n, h, 0.035), (-w / 2 + (k + 0.5) * w / n, y, 0.03), bevel=0)
    m.solid((0, 0.55, 0.02), (w, 1.05, 0.14))


def lumber_roof(m, l=4.4, d=1.6, h=1.65):
    """Niedriger, langer Unterstand mit flachem grauem Dach für Brennholz und Bretter, vorn (+z) offen"""
    m.mat('wood', '#7b6c5a', 0.92)
    for i in range(4):
        x = -l / 2 + 0.05 + i * (l - 0.1) / 3
        m.box((0.09, h, 0.09), (x, h / 2, d / 2 - 0.05), bevel=0.006).box((0.09, h - 0.14, 0.09), (x, (h - 0.14) / 2, -d / 2 + 0.05), bevel=0.006)
        m.solid((x, h / 2, d / 2 - 0.05), (0.1, h, 0.1))
    m.box((l, 0.1, 0.06), (0, h - 0.03, d / 2 - 0.05), bevel=0.005).box((l, 0.1, 0.06), (0, h - 0.17, -d / 2 + 0.05), bevel=0.005)
    n = (10, 10, 1)[m.q]
    for i in range(n):
        m.mat('wood', ('#80705d', '#766755', '#887863')[i * 5 % 3], 0.95).box((l, (h - 0.24) / n - 0.012, 0.022), (0, 0.08 + (i + 0.5) * (h - 0.24) / n, -d / 2 - 0.006), bevel=0.003, grain=0)
    # Holz in zwei Fächern, das dritte voller Bretter
    third = (l - 0.1) / 3
    for k, top in ((0, 1.12), (1, 0.82)):
        x = -l / 2 + 0.05 + (k + 0.5) * third
        w = third - 0.14
        m.mat('bark', '#8a7a68', 1.0).box((w, top - 0.06, 0.62), (x, top / 2 + 0.03, -0.25), bevel=0)
        m.mat('logs', '#bcbcbc', 0.95).quad([[x - w / 2, 0.06, 0.065], [x + w / 2, 0.06, 0.065], [x + w / 2, top, 0.065], [x - w / 2, top, 0.065]], [0, 0, w, top])
        rng = random.Random(k + 3)
        for i in range((14, 5, 0)[m.q]):
            m.mat('bark', '#87765f', 1.0).cyl(rng.uniform(0.04, 0.07), 0.6, (x - w / 2 + 0.07 + i * (w - 0.14) / 13 if m.q == 0 else x - w / 2 + 0.1 + i * 0.25, top + 0.02, -0.55), (90, 0, 0), 7)
        m.solid((x, top / 2, -0.25), (w, top, 0.62), climb=True)
    rng = random.Random(8)
    for i in range((16, 8, 1)[m.q]):
        x = -l / 2 + 0.05 + 2.5 * third + (i % 4 - 1.5) * 0.27
        m.mat('wood', rng.choice(['#9a8464', '#87745a', '#a5916f']), 0.9).box((0.22, 0.045 if m.q < 2 else 0.22, 1.35), (x + rng.uniform(-0.02, 0.02), 0.1 + (i // 4) * 0.055 * (1, 2, 1)[m.q], rng.uniform(-0.05, 0.05)), (0, rng.uniform(-1.5, 1.5), 0), bevel=0.003)
    m.solid((-l / 2 + 0.05 + 2.5 * third, 0.15, 0), (1.15, 0.3, 1.35), climb=True)
    # Dach aus grauen, matten Platten
    pitch = math.degrees(math.atan2(0.14, d - 0.1))
    m.push((0, h + 0.0, 0), (-pitch, 0, 0))
    for i in range(4):
        m.mat('concrete', ('#8f918c', '#999b95', '#8a8c88')[i % 3], 0.95).box(((l + 0.24) / 4 - 0.008, 0.03, d + 0.24), (-l / 2 - 0.12 + (i + 0.5) * (l + 0.24) / 4, 0.0, 0), bevel=0.004)
    m.pop()
    m.solid((0, h, 0), (l + 0.2, 0.18, d + 0.2)).solid((0, h / 2, -d / 2), (l, h - 0.2, 0.06))


MODELS = {
    'lagerdach': lumber_roof,
    'bagger': excavator, 'schacht': shaft, 'schachtring': manhole_ring, 'trafostation': transformer, 'ruderboot': rowing_boat, 'boot-plane': covered_boat,
    'sonnensegel': sun_sail, 'aufsteller': stand, 'becken-gross': big_basin, 'pool-zu': covered_pool, 'kastenanhaenger': box_trailer,
    'reisighaufen': brush_pile, 'absperrung': barrier,
    'erdhaufen-rund': lambda m: heap(m, 7.6, 7.0, 2.1, 'soil', '#4b4136', 13, flat=0.8, drape=0), 'schotterhaufen': lambda m: heap(m, 6.4, 4.8, 1.55, 'soil', '#c2b69d', 6, flat=0.72, drape=0),
}
