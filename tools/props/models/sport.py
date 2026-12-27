"""Schule, Kindergarten und Sportplatz in Block 6: Tore, Trainerbänke, Barriere mit Banden, Flutlicht, Spielgeräte, Container."""
import math
import random
import numpy as np
from fences import PANEL
from vehicles import tyre

ROBINIA = ('#a88a63', '#98795a', '#b3966e')


# Sportplatz --------------------------------------------------------------------
def net(m, corners, color='#e9ebe8', step=0.9, start=0.0):
    """Netz als durchscheinende Fläche; Ecken unten links, unten rechts, oben rechts, oben links"""
    p = np.array(corners, float)
    a, b = np.linalg.norm(p[1] - p[0]), np.linalg.norm(p[3] - p[0])
    m.mat('net', color, 0.9, 0, 1).quad(corners, [start / step, 0, (start + a) / step, b / step], 'veil')


def goal(m, w=7.32, h=2.44, top=0.9, deep=2.0, r=0.06):
    """Fußballtor mit Netz, Öffnung nach +z, Torlinie bei z = 0"""
    x = w / 2 + r
    m.mat('metal', '#eceeeb', 0.35, 0.1)
    m.tube([[-x, 0, 0], [-x, h - 0.02, 0], [-x + 0.02, h + r, 0], [x - 0.02, h + r, 0], [x, h - 0.02, 0], [x, 0, 0]], r, 12)
    m.mat('metal', '#b9bfc0', 0.45, 0.7)
    for s in (-1, 1):
        m.tube([[s * x, h + r, 0], [s * x, h + 0.02, -top], [s * x, h - 0.12, -top - 0.1], [s * x, 0.12, -deep + 0.03], [s * x, 0.03, -deep]], 0.022, 7).rod([s * x, 0.03, -deep], [s * x, 0.03, 0], 0.022, 7)
    m.rod([-x, 0.03, -deep], [x, 0.03, -deep], 0.022, 7).rod([-x, h, -top], [x, h, -top], 0.012, 5)
    sag = 0.1
    n = (6, 3, 1)[m.q]
    for i in range(n):
        a, b = -x + 2 * x * i / n, -x + 2 * x * (i + 1) / n
        da, db = (sag * math.sin(math.pi * k / n) if n > 1 else 0 for k in (i, i + 1))
        net(m, [[b, 0.03, -deep], [a, 0.03, -deep], [a, h / 2 - da, -(top + deep) / 2 + da], [b, h / 2 - db, -(top + deep) / 2 + db]])
        net(m, [[b, h / 2 - db, -(top + deep) / 2 + db], [a, h / 2 - da, -(top + deep) / 2 + da], [a, h, -top], [b, h, -top]])
        net(m, [[b, h, -top], [a, h, -top], [a, h + r, 0], [b, h + r, 0]])
    for s in (-1, 1):
        net(m, [[s * x, 0.03, -deep], [s * x, 0.03, 0], [s * x, h, 0], [s * x, h, -top]])
        m.solid((s * x, h / 2, 0), (0.14, h, 0.14)).solid((s * x, h / 2, -top / 2), (0.05, h, top)).solid((s * x, h * 0.23, -top - (deep - top) * 0.3), (0.05, h * 0.46, (deep - top) * 0.6))
    m.solid((0, h + r, 0), (w + 0.2, 0.13, 0.13)).solid((0, h * 0.34, -(top + deep) / 2 - 0.05), (w, h * 0.34, 0.1)).solid((0, h * 0.72, -top - (deep - top) * 0.28), (w, h * 0.4, 0.1)).solid((0, 0.16, -deep + 0.1), (w, 0.3, 0.1))


def tennis_net(m, w=12.8, post=1.07, mid=0.914):
    """Tennisnetz zwischen zwei grünen Pfosten, weißes Band oben, in der Mitte mit dem Gurt heruntergezogen"""
    x = w / 2
    top = lambda u: mid + (post - 0.02 - mid) * abs(u / x) ** 1.35
    n = (16, 8, 2)[m.q]
    for i in range(n):
        a, b = -x + w * i / n, -x + w * (i + 1) / n
        net(m, [[a, 0.03, 0], [b, 0.03, 0], [b, top(b), 0], [a, top(a), 0]], '#20262a', 0.3, a + x)
        m.mat('fabric', '#e8e8e2', 0.85)
        for z in (0.012, -0.012):
            q = [[a, top(a) - 0.065, z], [b, top(b) - 0.065, z], [b, top(b), z], [a, top(a), z]]
            m.quad(q if z > 0 else q[::-1], [a / 0.5, 0, b / 0.5, 0.13])
        m.quad([[a, top(a), 0.012], [b, top(b), 0.012], [b, top(b), -0.012], [a, top(a), -0.012]], [a / 0.5, 0, b / 0.5, 0.05])
    m.mat('fabric', '#e8e8e2', 0.85).box((0.05, mid, 0.03), (0, mid / 2, 0), bevel=0)
    m.mat('metal', '#2c5a41', 0.45, 0.2)
    for s in (-1, 1):
        m.cyl(0.042, post, (s * x, 0, 0), seg=(14, 8, 5)[m.q], bevel=0)
        m.solid((s * x, post / 2, 0), (0.1, post, 0.1))
    m.solid((0, 0.47, 0), (w, 0.9, 0.05))


def dugout(m, l=5.2, h=1.9, d=1.25):
    """Trainerbank: weißes, vorn gerundetes Dach, klare Seiten, Schalensitze, vorn (+z) offen"""
    prof = [(-d / 2, 0.05), (-d / 2, 1.35), (-d / 2 + 0.1, 1.68), (-d / 2 + 0.38, h - 0.05), (0.1, h), (d / 2, h - 0.06)]
    m.mat('metal', '#c7cbca', 0.4, 0.75)
    for i in range(5):
        x = -l / 2 + 0.03 + i * (l - 0.06) / 4
        m.tube([[x, y, z] for z, y in prof], 0.025, 8)
        if i in (0, 4):
            m.rod([x, 0.05, -d / 2], [x, 0.05, d / 2 - 0.1], 0.025, 8).rod([x, 0.05, d / 2 - 0.1], [x, h - 0.05, d / 2 - 0.1], 0.02, 8)
    m.mat('plain', '#edeeea', 0.4)
    for (z0, y0), (z1, y1) in zip(prof[1:], prof[2:]):
        a, k = math.degrees(math.atan2(y1 - y0, z1 - z0)), math.hypot(y1 - y0, z1 - z0)
        m.box((l + 0.06, 0.02, k + 0.012), (0, (y0 + y1) / 2 + 0.028, (z0 + z1) / 2 - 0.01), (-a, 0, 0), bevel=0)
    m.mat('plain', '#2f58a0', 0.5).box((l, 1.3, 0.015), (0, 0.7, -d / 2 - 0.03), bevel=0)
    for s in (-1, 1):
        x = s * (l / 2 + 0.005)
        m.mat('plain', '#c9d6d8', 0.1, 0, 0.35).quad([[x, 0.08, -d / 2 + 0.03], [x, 0.08, d / 2 - 0.12], [x, h - 0.08, d / 2 - 0.12], [x, 1.5, -d / 2 + 0.05]], None, 'veil')
        m.solid((x, 0.9, -0.05), (0.05, 1.75, d - 0.15))
    m.mat('metal', '#c7cbca', 0.4, 0.75).box((l - 0.2, 0.05, 0.06), (0, 0.36, -0.22), bevel=0.004)
    for i in range(8):
        x = -l / 2 + 0.38 + i * (l - 0.76) / 7
        m.mat('plain', '#2f58a0', 0.45).box((0.42, 0.035, 0.38), (x, 0.42, -0.18), (-4, 0, 0), bevel=0.015).box((0.42, 0.33, 0.03), (x, 0.58, -0.37), (-9, 0, 0), bevel=0.014)
    m.solid((0, h - 0.02, 0), (l, 0.09, d)).solid((0, 0.8, -d / 2), (l, 1.55, 0.08)).solid((0, 0.22, -0.2), (l - 0.2, 0.44, 0.42), climb=True)


def barrier(m, board=None):
    """Spielfeldbarriere: verzinktes Rohr auf 1,05 m; mit Bande darunter, ohne Schrift"""
    m.mat('metal', '#b4babb', 0.42, 0.75).rod([0, 1.04, 0], [PANEL, 1.04, 0], 0.03, 10)
    if board:
        ground, shape, dotted = board
        m.mat('metal', ground, 0.4).box((PANEL - 0.05, 0.8, 0.012), (PANEL / 2, 0.58, 0.04), bevel=0)
        m.mat('metal', shape, 0.4)
        if dotted:
            m.box((PANEL - 0.05, 0.16, 0.003), (PANEL / 2, 0.29, 0.048), bevel=0).cyl(0.2, 0.004, (0.5, 0.66, 0.046), (90, 0, 0), 24, bevel=0).box((1.1, 0.13, 0.003), (1.5, 0.74, 0.048), bevel=0).box((0.8, 0.07, 0.003), (1.35, 0.56, 0.048), bevel=0)
        else:
            m.extrude([(0.1, 0.2), (0.75, 0.2), (0.45, 0.96), (0.1, 0.96)], 0.004, (0, 0, 0.047)).box((1.2, 0.17, 0.003), (1.55, 0.66, 0.048), bevel=0).box((0.9, 0.06, 0.003), (1.4, 0.42, 0.048), bevel=0)
        m.mat('metal', '#b4babb', 0.42, 0.75)
        for y in (0.24, 0.92):
            m.box((PANEL - 0.05, 0.03, 0.03), (PANEL / 2, y, 0.018), bevel=0.003)
        m.solid((PANEL / 2, 0.58, 0.02), (PANEL, 0.98, 0.08))
    else:
        m.solid((PANEL / 2, 1.04, 0), (PANEL, 0.08, 0.08))


def barrier_post(m):
    m.mat('metal', '#a9b0b1', 0.45, 0.75).cyl(0.03, 1.04, seg=10).cyl(0.036, 0.05, (0, 1.0, 0), seg=10)
    m.solid((0, 0.52, 0), (0.07, 1.04, 0.07))


def floodlight(m, h=12.0):
    """Flutlichtmast mit vier Strahlern, die nach +z leuchten"""
    m.mat('concrete', '#a8a59c', 0.95).cyl(0.36, 0.14, (0, -0.04, 0), seg=20, bevel=0.02)
    m.mat('metal', '#a4abab', 0.5, 0.7).cyl(0.17, 0.03, (0, 0.1, 0), seg=16).cyl(0.105, h, (0, 0.1, 0), seg=14, r2=0.055)
    m.box((0.1, 0.42, 0.02), (0, 1.0, 0.1), bevel=0.004).box((2.3, 0.09, 0.09), (0, h - 0.1, 0.06), bevel=0.006).box((1.5, 0.07, 0.07), (0, h - 0.85, 0.06), bevel=0.006)
    for x, y in ((-0.95, h - 0.1), (0.95, h - 0.1), (-0.38, h - 0.1), (0.38, h - 0.1)):
        m.push((x, y + 0.26, 0.16), (38, 0, 0))
        m.mat('plain', '#4a5052', 0.5, 0.4).box((0.5, 0.42, 0.16), (0, 0, 0), bevel=0.03).box((0.3, 0.26, 0.1), (0, 0, -0.11), bevel=0.02)
        m.mat('plain', '#e4eaea', 0.08).box((0.44, 0.36, 0.01), (0, 0, 0.084), bevel=0)
        m.pop()
        m.mat('metal', '#a4abab', 0.5, 0.7).rod([x, y, 0.06], [x, y + 0.2, 0.08], 0.02, 6)
    m.solid((0, h / 2, 0), (0.22, h, 0.22))


def letters(m, h=1.55):
    """Drei weiße Großbuchstaben S, V, K, schräg auf einem Gestell, von +z aus lesbar"""
    m.push((0, 0.12, 0.25), (-38, 0, 0))
    m.mat('plain', '#eceae3', 0.5)
    t, d = 0.27, 0.09
    # S
    pts = []
    for a in np.linspace(35, 270, 12):
        pts.append((0.29 * math.cos(math.radians(a)), h * 0.735 + (h * 0.265 - t / 2) * math.sin(math.radians(a))))
    for a in np.linspace(90, -145, 12)[1:]:
        pts.append((0.29 * math.cos(math.radians(a)), h * 0.265 + (h * 0.265 - t / 2) * math.sin(math.radians(a)) + (0.0)))
    P = np.array(pts)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    S = np.stack([-T[:, 1], T[:, 0]], 1) * t / 2
    for i in range(len(P) - 1):
        q = [P[i] + S[i], P[i] - S[i], P[i + 1] - S[i + 1], P[i + 1] + S[i + 1]]
        m.extrude([tuple(v) for v in q], d, (-1.3, 0, 0))
    m.extrude([(-0.52, h), (-0.12, 0), (0.12, 0), (-0.23, h)], d).extrude([(0.52, h), (0.23, h), (-0.12, 0), (0.12, 0)], d - 0.004)
    m.extrude([(-0.42, 0), (-0.14, 0), (-0.14, h), (-0.42, h)], d, (1.3, 0, 0))
    m.extrude([(-0.15, 0.48), (0.2, h), (0.54, h), (-0.15, 0.86)][::-1], d - 0.004, (1.3, 0, 0)).extrude([(0.22, 0), (0.56, 0), (0.12, 0.98), (-0.05, 0.72)], d, (1.3, 0, 0))
    m.mat('metal', '#8b9192', 0.5, 0.7)
    for y in (0.25, h - 0.3):
        m.box((3.7, 0.05, 0.05), (0, y, -0.08), bevel=0.004)
    m.pop()
    for y in (0.3, 0.8, 1.25):
        m.solid((0, 0.12 + y * 0.79, 0.25 - y * 0.62), (3.3, 0.42, 0.34), climb=True)
    m.mat('metal', '#8b9192', 0.5, 0.7)
    for x in (-1.6, 0, 1.6):
        m.rod([x, 0, -0.62], [x, 1.05, -0.62], 0.025, 7)


# Spielgeräte --------------------------------------------------------------------
def pole(m, a, b, r=0.075, i=0):
    """Geschälter Robinienstamm, leicht krumm"""
    a, b = np.array(a, float), np.array(b, float)
    rng = random.Random(i * 7 + 1)
    pts = [a + (b - a) * t + np.array([rng.uniform(-0.03, 0.03), 0, rng.uniform(-0.03, 0.03)]) * math.sin(math.pi * t) for t in (0, 0.25, 0.5, 0.75, 1)]
    m.mat('wood', ROBINIA[i % 3], 0.85).tube(pts, r, 10)
    d = (b - a) / np.linalg.norm(b - a)
    m.tube([b, b + d * 0.03], r * 0.86, 10)
    if abs(d[1]) > 0.8:
        m.solid(tuple((a + b) / 2), (r * 2.2, abs(b[1] - a[1]), r * 2.2), climb=True)


def rope(m, a, b, sag=0.0, r=0.012, color='#b99f6a'):
    a, b = np.array(a, float), np.array(b, float)
    m.mat('fabric', color, 0.95).tube([a + (b - a) * t - np.array([0, 4 * sag * t * (1 - t), 0]) for t in np.linspace(0, 1, 7 if sag else 2)], r, 6)


def climbing(m):
    """Klettergerüst aus Robinienstämmen mit Seilen, Netz und Balken"""
    top = [(-2.6, 2.3, -1.4), (-2.3, 2.5, 1.5), (0.1, 2.2, -1.7), (0.3, 2.45, 1.4), (2.7, 2.1, -1.3), (2.5, 2.4, 1.6)]
    foot = [(-2.4, 0, -1.3), (-2.5, 0, 1.3), (0, 0, -1.5), (0.1, 0, 1.6), (2.5, 0, -1.5), (2.6, 0, 1.4)]
    for i, (a, b) in enumerate(zip(foot, top)):
        pole(m, a, b, 0.085, i)
    P = np.array(top)
    lower = lambda i, y: np.array(foot[i]) + (P[i] - foot[i]) * y / P[i][1]
    pole(m, lower(0, 1.9), lower(2, 1.95), 0.055, 7)
    pole(m, lower(3, 0.55), lower(5, 0.6), 0.09, 8)
    pole(m, lower(1, 2.0), lower(3, 2.05), 0.055, 9)
    pole(m, lower(2, 0.5), lower(4, 1.1), 0.08, 10)
    m.solid((1.4, 0.55, 1.5), (2.5, 0.18, 0.18), climb=True)
    for y in (0.35, 0.8, 1.25, 1.7):
        rope(m, lower(0, y), lower(1, y), 0.05)
        rope(m, lower(4, y), lower(5, y), 0.03)
    for t in (0.2, 0.4, 0.6, 0.8):
        a, b = lower(0, 0.2) * (1 - t) + lower(1, 0.2) * t, lower(0, 2.0) * (1 - t) + lower(1, 2.0) * t
        rope(m, a, b)
        a, b = lower(4, 0.2) * (1 - t) + lower(5, 0.2) * t, lower(4, 1.9) * (1 - t) + lower(5, 1.9) * t
        rope(m, a, b)
    rope(m, lower(0, 0.45), lower(2, 0.45), 0.08, 0.018)
    rope(m, lower(0, 1.35), lower(2, 1.35), 0.05)
    for t in (0.25, 0.5, 0.75):
        rope(m, lower(1, 2.0) * (1 - t) + lower(3, 2.05) * t, (-2.4 + 2.5 * t, 0.45, 1.45), 0, 0.016)
        m.mat('wood', ROBINIA[0], 0.85).cyl(0.13, 0.04, (-2.4 + 2.5 * t, 0.42, 1.45), seg=12)
    m.solid((-2.45, 1.0, 0), (0.08, 1.8, 2.6), climb=True).solid((2.6, 1.0, 0), (0.08, 1.7, 2.8), climb=True)


def balance_path(m):
    """Balancierweg: Stämme auf Klötzen, Stümpfe, Seil zum Festhalten"""
    line = [(-3.0, 0.3), (-1.1, -0.35), (0.9, 0.4), (2.9, -0.2)]
    for i, ((x0, z0), (x1, z1)) in enumerate(zip(line, line[1:])):
        y0, y1 = (0.32, 0.45, 0.36, 0.28)[i:i + 2]
        pole(m, (x0 + 0.1, y0, z0), (x1 - 0.1, y1, z1), 0.1, i + 3)
        m.solid(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (math.hypot(x1 - x0, z1 - z0) - 0.2, 0.2, 0.2), math.degrees(-math.atan2(z1 - z0, x1 - x0)), climb=True)
    for i, (x, z) in enumerate(line):
        h = (0.24, 0.36, 0.28, 0.2)[i]
        m.mat('wood', ROBINIA[i % 3], 0.9).cyl(0.15, h, (x, 0, z), seg=14, bevel=0.015)
        pole(m, (x, 0, z - 0.42), (x + 0.04, 1.5, z - 0.46), 0.06, i)
    for (x0, z0), (x1, z1) in zip(line, line[1:]):
        rope(m, (x0 + 0.03, 1.35, z0 - 0.45), (x1 + 0.03, 1.35, z1 - 0.45), 0.09, 0.016)
    for i, (x, z, h) in enumerate(((3.45, 0.2, 0.34), (3.85, -0.15, 0.22), (-3.5, 0.6, 0.26))):
        m.mat('wood', ROBINIA[i], 0.9).cyl(0.17, h, (x, 0, z), seg=14, bevel=0.015).solid((x, h / 2, z), (0.3, h, 0.3), climb=True)


def bars(m):
    """Zwei Reckstangen verschiedener Höhe"""
    for i, (x, h) in enumerate(((-1.25, 1.35), (0, 1.35), (1.25, 1.05))):
        pole(m, (x, 0, 0), (x, h + 0.12, 0), 0.07, i)
    m.mat('metal', '#b9bfc0', 0.3, 0.9).rod([-1.25, 1.35, 0], [0, 1.35, 0], 0.02, 10).rod([0, 1.0, 0], [1.25, 1.0, 0], 0.02, 10)


def beam(m, size, at, i=0, color=None, rot=(0, 0, 0)):
    m.mat('wood', color or ('#a4633f', '#9a5a38', '#ad6c48')[i % 3], 0.85).box(size, at, rot, bevel=0.006)


def climbing_tower(m, a=3.0, h=3.6):
    """Kletterturm im Schulhof: rötliche Kantholzwürfel, zwei Podeste, Netz, Kletterwand"""
    e = a / 2 - 0.07
    k = 0
    for x in (-e, 0, e):
        for z in (-e, 0, e):
            if x == 0 and z == 0:
                continue
            beam(m, (0.14, h, 0.14), (x, h / 2, z), k)
            m.solid((x, h / 2, z), (0.15, h, 0.15), climb=True)
            k += 1
    for y in (1.25, 2.35, h - 0.07):
        for s in (-e, e):
            beam(m, (a, 0.12, 0.1), (0, y, s), 1)
            beam(m, (0.1, 0.12, a), (s, y, 0), 2)
    beam(m, (0.1, 0.12, a), (0, h - 0.07, 0), 0)
    beam(m, (a, 0.12, 0.1), (0, h - 0.07, 0), 1)
    for y, x0 in ((1.33, -e / 2), (2.43, e / 2)):
        for i in range(10):
            m.mat('wood', ('#b48a63', '#a87e58')[i % 2], 0.9).box((e, 0.03, a / 10 - 0.01), (x0, y, -a / 2 + (i + 0.5) * a / 10), bevel=0.003)
        m.solid((x0, y, 0), (e, 0.06, a), climb=True)
    for i in range(5):
        beam(m, (e - 0.12, 0.05, 0.05), (-e / 2, 0.25 + i * 0.24, e + 0.02), 1, '#b48a63')
    for s in range(4):
        x = e
        rope(m, (x, 0.3 + s * 0.5, -e), (x, 0.3 + s * 0.5, 0), 0.02, 0.012, '#2f4f8d')
        rope(m, (x, 0.1, -e + 0.3 + s * 0.28), (x, 2.3, -e + 0.3 + s * 0.28), 0, 0.012, '#2f4f8d')
    m.mat('veneer', '#c09a6c', 0.8).box((e - 0.1, 2.2, 0.03), (e / 2, 1.25, -e - 0.03), bevel=0.004)
    for i in range(14):
        m.mat('plain', ('#c2372c', '#2f6fb0', '#d9a91e', '#4c8a3f')[i % 4], 0.6).ball(0.05, (0.2 + (i * 37 % 100) / 100 * (e - 0.4), 0.3 + i * 0.145, -e - 0.06), 8, 0.8)
    m.solid((e / 2, 1.25, -e), (e - 0.1, 2.2, 0.1), climb=True)
    m.mat('metal', '#b9bfc0', 0.3, 0.9).rod([-0.75, 0, -e - 0.55], [-0.75, 2.5, -e - 0.55], 0.024, 10).rod([-0.75, 2.5, -e - 0.55], [-0.75, 2.5, -e], 0.024, 10)


def tower_at(m, x, z, deck, roof='#a8362a', side=1.15, seed=0):
    """Ein Spielturm mit vier Stämmen, Podest, Brüstung und rotem Zeltdach"""
    e, top = side / 2, deck + 1.35
    for i, (a, b) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        pole(m, (x + a * e, 0, z + b * e), (x + a * e, top, z + b * e), 0.06, seed + i)
    for i in range(8):
        m.mat('wood', ROBINIA[i % 3], 0.9).box((side / 8 - 0.008, 0.035, side), (x - e + (i + 0.5) * side / 8, deck, z), bevel=0.003)
    m.mat('wood', ROBINIA[1], 0.9).box((side, 0.1, 0.05), (x, deck - 0.07, z - e), bevel=0.004).box((side, 0.1, 0.05), (x, deck - 0.07, z + e), bevel=0.004)
    m.solid((x, deck, z), (side, 0.07, side), climb=True)
    q, h = e + 0.2, 0.72
    for i in range(4):
        a, b = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
        c = [[x + q * math.sqrt(2) * math.cos(t), top - 0.06, z + q * math.sqrt(2) * math.sin(t)] for t in (a, b)]
        peak = [x, top + h, z]
        n = np.cross(np.array(c[1]) - c[0], np.array(peak) - c[0])
        n = (n if n[1] > 0 else -n) / np.linalg.norm(n)
        m.mat('wood', roof, 0.85).add([*c, peak], [n] * 3, [[0, 0], [1.5, 0], [0.75, 1.2]], [0, 2, 1]).add([[v[0], v[1] - 0.02, v[2]] for v in (*c, peak)], [-n] * 3, [[0, 0], [1.5, 0], [0.75, 1.2]], [0, 1, 2])
        m.rod(c[0], c[1], 0.022, 6)
    m.solid((x, top + 0.2, z), (side + 0.2, 0.5, side + 0.2))


def rail(m, x, z, deck, turn, side=1.15):
    """Brüstung aus Brettern an einer Seite des Turms; turn 0 = +z"""
    m.push((x, deck, z), (0, turn, 0))
    for i in range(7):
        m.mat('wood', ROBINIA[i % 3], 0.88).box((0.12, 0.62, 0.022), (-0.45 + i * 0.15, 0.36, side / 2), bevel=0.004)
    m.solid((0, 0.35, side / 2), (side, 0.65, 0.05), climb=True)
    m.pop()


def slide(m, x, z, deck, turn, l=2.5, w=0.5):
    """Edelstahlrutsche, läuft in +z der gedrehten Lage aus"""
    m.push((x, 0, z), (0, turn, 0))
    line = [(0.0, deck + 0.02), (0.3, deck), (l * 0.8, 0.42), (l * 0.92, 0.32), (l + 0.25, 0.28)]
    for (z0, y0), (z1, y1) in zip(line, line[1:]):
        a, k = math.degrees(math.atan2(y1 - y0, z1 - z0)), math.hypot(y1 - y0, z1 - z0) + 0.01
        c = (0, (y0 + y1) / 2, (z0 + z1) / 2)
        m.mat('metal', '#c3c9ca', 0.22, 0.9).box((w, 0.015, k), c, (-a, 0, 0), bevel=0)
        for s in (-1, 1):
            m.box((0.02, 0.16, k), (s * w / 2, c[1] + 0.07, c[2]), (-a, 0, 0), bevel=0.004)
        m.push(c, (-a, 0, 0)).solid((0, -0.02, 0), (w, 0.07, k), climb=True).pop()
    for s in (-1, 1):
        m.rod([s * w / 2, 0, l], [s * w / 2, 0.3, l], 0.02, 6)
    m.pop()


def ladder(m, x, z, deck, turn):
    m.push((x, 0, z), (0, turn, 0))
    for s in (-1, 1):
        m.mat('wood', ROBINIA[0], 0.88).box((0.06, math.hypot(deck, 0.5) + 0.1, 0.08), (s * 0.26, deck / 2, 0.25), (-math.degrees(math.atan2(0.5, deck)), 0, 0), bevel=0.005)
    n = max(3, round(deck / 0.28))
    for i in range(n):
        t = (i + 0.7) / n
        m.box((0.5, 0.035, 0.1), (0, deck * t, 0.5 * (1 - t)), bevel=0.004).solid((0, deck * t, 0.5 * (1 - t)), (0.5, 0.05, 0.16), climb=True)
    m.pop()


def red_tower(m):
    """Einzelner Spielturm mit rotem Dach, Rutsche nach +z, Leiter hinten"""
    m.push((0, 0, -0.9))
    tower_at(m, 0, 0, 1.4)
    rail(m, 0, 0, 1.4, 90)
    rail(m, 0, 0, 1.4, 270)
    slide(m, 0, 0.58, 1.4, 0)
    ladder(m, 0, -0.6, 1.4, 180)
    m.pop()


def play_castle(m):
    """Drei Türme mit roten Dächern, dazwischen Hängebrücke und Balkensteg"""
    spots = [(-2.6, -0.7, 1.2), (0.1, 0.7, 1.4), (3.1, -0.4, 1.2)]
    for i, (x, z, deck) in enumerate(spots):
        tower_at(m, x, z, deck, seed=i * 4)
    rail(m, -2.6, -0.7, 1.2, 180)
    rail(m, 0.1, 0.7, 1.4, 0)
    rail(m, 3.1, -0.4, 1.2, 90)
    rail(m, 3.1, -0.4, 1.2, 180)
    slide(m, 3.1, 0.2, 1.2, 0, 2.2)
    ladder(m, -3.2, -0.7, 1.2, 270)
    for (a, b, sag) in ((0, 1, 0.18), (1, 2, 0.0)):
        A, B = np.array([spots[a][0] + 0.6, spots[a][2], spots[a][1]]), np.array([spots[b][0] - 0.6, spots[b][2], spots[b][1]])
        yaw = math.degrees(-math.atan2(B[2] - A[2], B[0] - A[0]))
        n = 9
        for i in range(n):
            t = (i + 0.5) / n
            c = A + (B - A) * t - np.array([0, 4 * sag * t * (1 - t), 0])
            m.mat('wood', ROBINIA[i % 3], 0.9).box((0.14, 0.035, 0.6), tuple(c), (0, yaw, 0), bevel=0.004)
        side = np.array([-(B - A)[2], 0, (B - A)[0]]) / np.linalg.norm((B - A)[[0, 2]]) * 0.32
        for s in (-1, 1):
            for y in (0.35, 0.7):
                rope(m, A + s * side + [0, y, 0], B + s * side + [0, y, 0], sag + 0.04, 0.014)
        mid = (A + B) / 2 - [0, sag * 0.6, 0]
        m.solid(tuple(mid), (np.linalg.norm((B - A)[[0, 2]]), 0.08, 0.6), yaw, climb=True)


def hill_slide(m):
    """Breite Edelstahlrutsche für einen Hang, mit Einstiegsbügel"""
    slide(m, 0, -1.9, 1.35, 0, 3.4, 1.0)
    m.mat('metal', '#b9bfc0', 0.3, 0.9).tube([[-0.55, 0.4, -1.8], [-0.55, 2.0, -1.8], [-0.45, 2.1, -1.8], [0.45, 2.1, -1.8], [0.55, 2.0, -1.8], [0.55, 0.4, -1.8]], 0.024, 10)
    beam(m, (1.3, 0.05, 0.9), (0, 1.32, -2.3), 0, ROBINIA[0])
    for s in (-1, 1):
        pole(m, (s * 0.58, 0, -2.65), (s * 0.58, 1.32, -2.65), 0.06, s + 2)
        pole(m, (s * 0.58, 0, -1.95), (s * 0.58, 1.32, -1.95), 0.06, s + 3)
    m.solid((0, 1.32, -2.3), (1.3, 0.07, 0.9), climb=True)
    ladder(m, 0, -2.75, 1.32, 180)


def playhouse(m, l=2.6, d=2.0, h=1.75):
    """Spielhaus aus Brettern mit Pultdach, Tür und Fenster ohne Scheiben, vorn +z"""
    m.mat('wood', '#8b7a66', 0.92).box((l, 0.08, d), (0, 0.04, 0), bevel=0.005)
    n = (9, 9, 1)[m.q]
    def boards(x0, x1, y0, y1, z, turn=0):
        k = max(1, round((y1 - y0) / (h / n)))
        for i in range(k):
            m.mat('wood', ('#b08a5d', '#a68055', '#b99467')[(i * 5 + int(x0 * 10)) % 3], 0.9)
            c, s = ((x0 + x1) / 2, y0 + (i + 0.5) * (y1 - y0) / k), (x1 - x0, (y1 - y0) / k - 0.006)
            m.box((s[0], s[1], 0.025) if not turn else (0.025, s[1], s[0]), (c[0], c[1], z) if not turn else (z, c[1], c[0]), bevel=0.003)
        a, b = ((x0 + x1) / 2, (y0 + y1) / 2, z), (x1 - x0, y1 - y0, 0.05)
        m.solid(a if not turn else (z, a[1], a[0]), b if not turn else (0.05, b[1], b[0]))
    z = d / 2 - 0.05
    boards(-l / 2, -0.95, 0.08, h, z)
    boards(-0.25, l / 2, 0.08, 0.75, z)
    boards(-0.25, 0.1, 0.75, h, z)
    boards(0.85, l / 2, 0.75, h, z)
    boards(-0.95, -0.25, 1.35, h, z)
    boards(0.1, 0.85, 1.35, h, z)
    boards(-l / 2, l / 2, 0.08, h - 0.27, -z)
    for s in (-1, 1):
        boards(-z, z, 0.08, h - 0.27, s * (l / 2 - 0.04), 1)
        m.mat('wood', '#a68055', 0.9).push((s * (l / 2 - 0.04), 0, 0), (0, -90, 0)).extrude([(-z, h - 0.28), (z, h - 0.28), (z, h - 0.01)], 0.025).pop()
    m.mat('wood', '#7d6a54', 0.9).box((0.85, 0.05, 0.14), (0.475, 0.76, z + 0.04), bevel=0.006)
    m.mat('metal', '#7f8d98', 0.55, 0.3).box((l + 0.36, 0.05, d + 0.5), (0, h - 0.09, 0.05), (-8, 0, 0), bevel=0.004)
    m.mat('wood', '#7d6a54', 0.9).box((l + 0.3, 0.1, 0.03), (0, h + 0.05, d / 2 + 0.285), bevel=0.005)
    m.solid((0, h - 0.09, 0.05), (l + 0.36, 0.2, d + 0.5), climb=True)


def spring_rider(m):
    """Wippfigur auf einer Feder"""
    m.mat('metal', '#c23a2c', 0.4, 0.4).tube([[0.1 * math.cos(t), 0.04 + t * 0.0115, 0.1 * math.sin(t)] for t in np.linspace(0, 9 * math.pi, 82)], 0.012, 6)
    m.mat('metal', '#8b9192', 0.5, 0.7).cyl(0.16, 0.03, (0, 0.36, 0), seg=16).cyl(0.18, 0.02, seg=16)
    side = [(-0.4, 0.42), (0.28, 0.42), (0.36, 0.62), (0.52, 0.72), (0.5, 0.93), (0.3, 0.98), (0.17, 0.78), (0.0, 0.66), (-0.3, 0.68), (-0.5, 0.88), (-0.55, 0.62)]
    m.push((0, 0, 0), (0, -90, 0)).mat('plain', '#bcbcbc', 0.45, tint=1)
    for s in (-1, 1):
        m.extrude(side, 0.022, (0, 0, s * 0.1))
    m.pop()
    m.mat('plain', '#2d3032', 0.6).box((0.3, 0.03, 0.34), (0, 0.67, -0.12), bevel=0.01).rod([-0.2, 0.82, 0.26], [0.2, 0.82, 0.26], 0.015, 8).rod([-0.2, 0.5, 0.05], [0.2, 0.5, 0.05], 0.015, 8)
    m.solid((0, 0.35, 0), (0.3, 0.7, 0.9), climb=True)


def carousel(m, r=0.8):
    """Kleines Drehkarussell mit Bügeln"""
    m.mat('metal', '#9aa1a2', 0.45, 0.7).cyl(r, 0.05, (0, 0.12, 0), seg=32).cyl(0.09, 0.14, seg=16).cyl(0.035, 0.75, (0, 0.17, 0), seg=12)
    m.mat('plain', '#bcbcbc', 0.5, tint=1).cyl(0.26, 0.03, (0, 0.88, 0), seg=24, bevel=0.01)
    for i in range(4):
        a = math.tau * i / 4 + 0.4
        c, s = math.cos(a), math.sin(a)
        m.mat('metal', '#c0c6c7', 0.3, 0.9).tube([[0.07 * c, 0.75, 0.07 * s], [0.5 * r * c, 0.78, 0.5 * r * s], [0.85 * r * c, 0.7, 0.85 * r * s], [0.92 * r * c, 0.17, 0.92 * r * s]], 0.017, 8)
    m.solid((0, 0.12, 0), (r * 1.6, 0.14, r * 1.6), climb=True).solid((0, 0.5, 0), (0.3, 0.8, 0.3))


def deck(m, a=2.0, h=0.45):
    """Quadratisches Holzpodest zum Sitzen"""
    for i in range(14):
        m.mat('wood', ('#a5927a', '#97846d', '#b09d84')[i * 5 % 3], 0.92).box((a / 14 - 0.008, 0.035, a), (-a / 2 + (i + 0.5) * a / 14, h - 0.02, 0), bevel=0.004)
    for s in (-1, 1):
        for i in range(3):
            m.mat('wood', '#8c7963', 0.92).box((a - 0.08, 0.1, 0.03), (0, h - 0.1 - i * 0.125, s * (a / 2 - 0.05)), bevel=0.004).box((0.03, 0.1, a - 0.08), (s * (a / 2 - 0.05), h - 0.1 - i * 0.125, 0), bevel=0.004)
    m.solid((0, h / 2, 0), (a, h, a), climb=True)


def long_bench(m, l=4.2):
    """Lange Sitzbank aus hellen Balken auf Betonblöcken"""
    for x in (-l / 2 + 0.4, 0, l / 2 - 0.4):
        m.mat('concrete', '#aeaba2', 0.92).box((0.16, 0.4, 0.46), (x, 0.2, 0), bevel=0.012)
    for i in range(3):
        m.mat('wood', ('#c3ad8b', '#b9a27f', '#cbb694')[i], 0.88).box((l, 0.07, 0.155), (0, 0.435, -0.17 + i * 0.17), bevel=0.01)
    m.solid((0, 0.23, 0), (l, 0.47, 0.5), climb=True)


# Größere Dinge -------------------------------------------------------------------
def sail_big(m, l=11.6, w=6.4):
    """Großes Sonnensegel an sechs Stahlmasten, der Rand geschwungen, die Mitte höher gespannt"""
    n = (24, 16, 8)[m.q]
    s, t = np.meshgrid(np.linspace(0, 1, n + 1), np.linspace(0, 1, n + 1), indexing='ij')
    def at(s, t):
        k = np.abs(2 * s - 1)
        x = (s - 0.5) * l * (1 - 0.10 * 4 * t * (1 - t) * k ** 2)
        arch = np.minimum(4 * s * (1 - s), 1) * 0
        z = (t - 0.5) * w * (1 - 0.16 * np.sin(2 * math.pi * s) ** 2)
        side = np.abs(2 * t - 1)
        y = 2.95 + 0.75 * np.maximum(1 - k, 0) ** 1.5 * (0.35 + 0.65 * side) - 0.35 * np.sin(math.pi * t) * k + arch
        return np.stack([x, y, z], -1)
    P = at(s, t)
    e = 1e-3
    N = np.cross(at(s, t + e) - P, at(s + e, t) - P).reshape(-1, 3)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    N *= np.sign(N[:, 1:2])
    P = P.reshape(-1, 3)
    r = n + 1
    I = np.array([v for i in range(n) for j in range(n) for v in ([i * r + j, i * r + j + 1, (i + 1) * r + j + 1], [i * r + j, (i + 1) * r + j + 1, (i + 1) * r + j])])
    m.mat('fabric', '#bcbcbc', 0.9, tint=1).add(P, N, P[:, [0, 2]], I).add(P - [0, 0.025, 0], -N, P[:, [0, 2]], I[:, ::-1])
    for x in (-1, 0, 1):
        for z in (-1, 1):
            p = at(np.array((x + 1) / 2), np.array((z + 1) / 2))
            foot = (p[0] + x * 0.35, 0, p[2] + z * 0.35)
            m.mat('metal', '#8a9193', 0.45, 0.75).tube([foot, (foot[0], p[1] + 0.25, foot[2])], 0.06, 12).cyl(0.14, 0.025, foot, seg=16)
            m.rod((foot[0], p[1] + 0.12, foot[2]), p, 0.01, 5).solid((foot[0], 1.6, foot[2]), (0.13, 3.2, 0.13))


def gazebo(m, a=4.4):
    """Faltpavillon: vier Beine, Scherengestell, Zeltdach mit Blende"""
    e = a / 2 - 0.05
    m.mat('metal', '#d5d8d6', 0.4, 0.5)
    for x in (-e, e):
        for z in (-e, e):
            m.box((0.045, 2.1, 0.045), (x, 1.05, z), bevel=0.004).box((0.16, 0.01, 0.16), (x, 0.006, z), bevel=0).solid((x, 1.05, z), (0.08, 2.1, 0.08))
    for s in (-1, 1):
        for i in range(4):
            u, v = -e + i * e / 2, -e + (i + 1) * e / 2
            for p, q in (((u, 1.72), (v, 2.06)), ((u, 2.06), (v, 1.72))):
                m.rod([p[0], p[1], s * e], [q[0], q[1], s * e], 0.011, 4).rod([s * e, p[1], p[0]], [s * e, q[1], q[0]], 0.011, 4)
    q = a / 2
    c = [(-q, 2.08, -q), (q, 2.08, -q), (q, 2.08, q), (-q, 2.08, q)]
    for i in range(4):
        A, B, T = np.array(c[i]), np.array(c[(i + 1) % 4]), np.array([0, 3.1, 0])
        n = np.cross(B - A, T - A)
        n = (n if n[1] > 0 else -n) / np.linalg.norm(n)
        m.mat('fabric', '#bcbcbc', 0.75, tint=1).add([A, B, T], [n] * 3, [[0, 0], [a, 0], [a / 2, 2.4]], [0, 2, 1], 'cut')
        o = (A + B) / 2 * [1, 0, 1]
        m.add([A - [0, 0.28, 0], B - [0, 0.28, 0], B, A], [o / np.linalg.norm(o)] * 4, [[0, 0], [a, 0], [a, 0.28], [0, 0.28]], [0, 2, 1, 0, 3, 2], 'cut')


def bin_house(m, l=4.0, d=3.6, h=2.45):
    """Müllhaus: Stahlrahmen, senkrechte Holzlamellen, helles Flachdach, Schiebetor vorn (+z)"""
    m.mat('concrete', '#a5a299', 0.95).box((l, 0.06, d), (0, 0.02, 0), bevel=0.004)
    e, f = l / 2 - 0.06, d / 2 - 0.06
    m.mat('metal', '#6d7476', 0.5, 0.6)
    for x in (-e, e):
        for z in (-f, f):
            m.box((0.08, h, 0.08), (x, h / 2, z), bevel=0.004)
    for y in (0.25, h - 0.15):
        for s in (-1, 1):
            m.box((l - 0.1, 0.05, 0.05), (0, y, s * f), bevel=0.003).box((0.05, 0.05, d - 0.1), (s * e, y, 0), bevel=0.003)
    step = (0.125, 0.25, 0.5)[m.q]
    for s in (-1, 1):
        for k, (n, w) in enumerate(((round(l / step), l), (round(d / step), d))):
            for i in range(n):
                u = -w / 2 + (i + 0.5) * w / n
                m.mat('wood', ('#a98f72', '#9c8267', '#b39a7d')[(i * 7 + k) % 3], 0.9)
                m.box((step * 0.76, h - 0.3, 0.022) if k == 0 else (0.022, h - 0.3, step * 0.76), (u, h / 2 + 0.02, s * (f + 0.05)) if k == 0 else (s * (e + 0.05), h / 2 + 0.02, u), bevel=0.002 if m.q == 0 else 0)
    m.mat('metal', '#6d7476', 0.5, 0.6).box((l + 0.1, 0.07, 0.05), (0, h - 0.06, f + 0.1), bevel=0.004).box((0.04, 0.3, 0.05), (0.2, 1.1, f + 0.09), bevel=0.008)
    m.mat('plain', '#dcdcd6', 0.7).box((l + 0.3, 0.16, d + 0.3), (0, h + 0.06, 0), bevel=0.012)
    m.solid((0, h / 2, 0), (l, h, d)).solid((0, h + 0.06, 0), (l + 0.3, 0.17, d + 0.3))


def sea_container(m, l=6.06, w=2.44, h=2.5):
    """Lagercontainer aus Trapezblech, Türen vorn (+z)"""
    n = int((l - 0.24) / 0.28)
    pitch = (l - 0.24) / n  # bis hinter die Eckpfosten, sonst bleibt ein Spalt
    m.mat('metal', '#bcbcbc', 0.55, 0.15, 1)
    for s in (-1, 1):
        x = s * (w / 2 - 0.04)
        if m.q < 2:
            o = []
            for i in range(n):
                z = -n * pitch / 2 + i * pitch
                o += [(z, 0.0), (z + 0.07, 0.0), (z + 0.105, 0.035), (z + 0.175, 0.035), (z + 0.21, 0.0)]
            o.append((n * pitch / 2, 0.0))
            for (z0, a), (z1, b) in zip(o, o[1:]):
                c = [[x - s * a, 0.18, z0], [x - s * b, 0.18, z1], [x - s * b, h - 0.12, z1], [x - s * a, h - 0.12, z0]]
                m.quad(c if s < 0 else [c[1], c[0], c[3], c[2]], [z0, 0, z1, h])
        else:
            m.box((0.04, h - 0.3, l - 0.2), (x, h / 2, 0), bevel=0)
        m.box((0.1, 0.16, l), (s * (w / 2 - 0.05), 0.12, 0), bevel=0.008).box((0.09, 0.1, l), (s * (w / 2 - 0.045), h - 0.06, 0), bevel=0.008)
        for z in (-1, 1):
            m.box((0.14, h, 0.14), (s * (w / 2 - 0.07), h / 2, z * (l / 2 - 0.07)), bevel=0.008)
    m.box((w - 0.1, 0.03, l - 0.1), (0, h - 0.05, 0), bevel=0)
    for i in range(int(l / 0.42)):
        m.box((w - 0.24, 0.015, 0.2), (0, h - 0.03, -l / 2 + 0.36 + i * 0.42), bevel=0)
    m.box((w - 0.2, h - 0.2, 0.04), (0, h / 2, -l / 2 + 0.06), bevel=0)
    for s in (-1, 1):
        m.mat('metal', '#bcbcbc', 0.5, 0.15, 1).box((w / 2 - 0.16, h - 0.3, 0.05), (s * (w / 4 - 0.07), h / 2, l / 2 - 0.06), bevel=0.008)
        for i in range(4):
            m.box((w / 2 - 0.3, 0.28, 0.02), (s * (w / 4 - 0.07), 0.55 + i * 0.47, l / 2 - 0.03), bevel=0.006)
        for x in (0.25, 0.75):
            m.mat('metal', '#a9afb0', 0.4, 0.8).rod([s * x, 0.2, l / 2 + 0.005], [s * x, h - 0.12, l / 2 + 0.005], 0.016, 6).box((0.03, 0.03, 0.34), (s * x, 1.05, l / 2 + 0.01), (0, 90, 0), bevel=0.004)
    m.mat('metal', '#bcbcbc', 0.55, 0.15, 1).box((w - 0.1, 0.12, 0.12), (0, 0.1, l / 2 - 0.07), bevel=0.006).box((w - 0.1, 0.1, 0.12), (0, h - 0.06, l / 2 - 0.07), bevel=0.006)
    m.solid((0, h / 2, 0), (w, h, l))


def semitrailer(m, l=12.4, w=2.5, y0=1.15, h=2.45):
    """Abgestellter Kofferauflieger auf Stützen, Stirnwand vorn (+z), ohne Schrift"""
    m.mat('metal', '#bcbcbc', 0.4, 0.05, 1).box((w, h, l), (0, y0 + h / 2, 0), bevel=0.02)
    m.mat('metal', '#a5abac', 0.4, 0.7)
    for y in (y0 + 0.05, y0 + h - 0.05):
        for s in (-1, 1):
            m.box((0.03, 0.12, l + 0.02), (s * w / 2, y, 0), bevel=0.004)
    for z in (-l / 2, l / 2):
        for s in (-1, 1):
            m.box((0.1, h, 0.06), (s * (w / 2 - 0.04), y0 + h / 2, z), bevel=0.008)
    if m.q == 0:
        for i in range(1, 10):
            for s in (-1, 1):
                m.box((0.006, h - 0.22, 0.03), (s * (w / 2 + 0.002), y0 + h / 2, -l / 2 + i * l / 10), bevel=0)
    m.box((0.02, h - 0.2, 0.03), (0, y0 + h / 2, -l / 2 - 0.015), bevel=0)
    for x in (-0.75, -0.35, 0.35, 0.75):
        m.rod([x, y0 + 0.05, -l / 2 - 0.03], [x, y0 + h - 0.05, -l / 2 - 0.03], 0.015, 6)
    m.mat('plain', '#2b2e30', 0.7, 0.2)
    for s in (-1, 1):
        m.box((0.12, 0.26, l - 0.4), (s * 0.45, y0 - 0.14, 0), bevel=0.01)
        m.box((0.1, y0 - 0.1, 0.14), (s * 0.8, y0 / 2 + 0.05, l / 2 - 2.9), bevel=0.008).box((0.26, 0.03, 0.26), (s * 0.8, 0.03, l / 2 - 2.9), bevel=0.006)
        for y in (0.6, 0.88):
            m.box((0.03, 0.09, 4.2), (s * (w / 2 - 0.05), y, 0.4), bevel=0.006)
        for z in (-l / 2 + 1.5, -l / 2 + 2.8, -l / 2 + 4.1):
            tyre(m, 0.49, 0.36, (s * (w / 2 - 0.22), 0.49, z), rim='#b9bcbb')
            m.mat('plain', '#2b2e30', 0.7, 0.2).solid((s * (w / 2 - 0.22), 0.49, z), (0.36, 0.96, 0.85))
        m.mat('plain', '#8f1512', 0.25).box((0.4, 0.12, 0.05), (s * 0.95, 0.78, -l / 2 + 0.02), bevel=0.01).mat('plain', '#2b2e30', 0.7, 0.2)
    m.box((2.3, 0.1, 0.1), (0, 0.6, -l / 2 + 0.05), bevel=0.01)
    m.solid((0, y0 + h / 2, 0), (w, h, l))


def motorhome(m):
    """Teilintegriertes Wohnmobil, ohne Marke und Kennzeichen"""
    w, l = 2.2, 6.4
    b = -l / 2
    body = [(b, 0.55), (b + 0.05, 0.42), (1.35, 0.42), (1.35, 2.2), (1.75, 2.45), (1.55, 2.72), (b + 0.25, 2.78), (b + 0.03, 2.6)]
    m.push((0, 0, 0), (0, -90, 0)).mat('plain', '#e9e8e2', 0.35).extrude(body, w).pop()
    m.mat('plain', '#e3e2dc', 0.3)
    m.push((0, 0, 0), (0, -90, 0)).extrude([(1.3, 0.38), (l / 2 - 0.12, 0.38), (l / 2, 0.55), (l / 2 - 0.05, 0.95), (l / 2 - 0.45, 1.18), (l / 2 - 1.15, 1.98), (1.3, 2.1)], 1.92).pop()
    m.mat('plain', '#101619', 0.07)
    a = math.degrees(math.atan2(0.8, 0.7))
    m.box((1.62, 0.95, 0.02), (0, 1.58, l / 2 - 0.79), (-(90 - a), 0, 0), bevel=0.006)
    for s in (-1, 1):
        x = s * 0.966
        m.push((x, 0, 0), (0, -90, 0)).extrude([(1.5, 1.25), (2.55, 1.25), (2.02, 1.88), (1.5, 1.92)], 0.012).pop()
        for z, ww, hh, y in ((-0.2, 0.9, 0.5, 1.75), (-2.3, 0.7, 0.45, 1.75)):
            m.box((0.02, hh, ww), (s * (w / 2 + 0.004), y, z), bevel=0.02)
        m.mat('plain', '#7e8a90', 0.4).box((0.006, 0.07, l - 2.2), (s * (w / 2 + 0.003), 1.15, -0.95), bevel=0).box((0.006, 0.03, l - 2.2), (s * (w / 2 + 0.003), 1.25, -0.95), bevel=0)
        m.mat('plain', '#1d2022', 0.6).box((0.12, 0.24, 0.1), (s * 1.12, 1.4, 2.2), bevel=0.03)
        m.mat('plain', '#e9ecea', 0.08).box((0.26, 0.16, 0.05), (s * 0.72, 0.84, l / 2 - 0.02), (-18, 0, 0), bevel=0.02)
        m.mat('plain', '#8f1512', 0.2).box((0.1, 0.4, 0.03), (s * 0.95, 1.0, b - 0.01), bevel=0.01)
        for z in (2.2, -1.6):
            tyre(m, 0.34, 0.22, (s * (0.86 if z > 0 else 0.93), 0.34, z))
        m.mat('plain', '#101619', 0.07)
    m.mat('plain', '#d6d5ce', 0.45).box((0.02, 1.7, 0.6), (w / 2 + 0.005, 1.35, -1.15), bevel=0.01)
    m.mat('plain', '#22272a', 0.5).box((1.9, 0.26, 0.2), (0, 0.5, l / 2 - 0.1), bevel=0.05).box((1.0, 0.16, 0.03), (0, 0.78, l / 2 - 0.01), (-12, 0, 0), bevel=0.01)
    m.mat('plain', '#dadad4', 0.5).box((0.5, 0.12, 0.5), (0, 2.83, 0.3), bevel=0.03).box((0.5, 0.12, 0.5), (0.2, 2.83, -1.9), bevel=0.03)
    m.mat('plain', '#e6e5df', 0.4).box((0.14, 0.14, 3.2), (w / 2 + 0.03, 2.62, -1.0), bevel=0.03)
    m.solid((0, 1.6, -0.9), (w, 2.35, l - 1.8)).solid((0, 0.8, 2.3), (1.95, 0.85, 1.8)).solid((0, 1.5, 1.75), (1.9, 0.9, 0.8))


def stillage(m, l=2.1, d=1.25, h=0.95):
    """Zwei gestapelte rostige Stahlkisten mit Latten"""
    rng = random.Random(4)
    for k in (0, 1):
        y = k * (h + 0.02)
        x = 0.03 * k
        m.push((x, y, 0.02 * k))
        m.mat('rust', '#a08a78', 0.9, 0.2)
        for a in (-1, 1):
            for b in (-1, 1):
                m.box((0.07, h, 0.07), (a * (l / 2 - 0.035), h / 2, b * (d / 2 - 0.035)), bevel=0.004)
        for y1 in (0.14, h - 0.05):
            for s in (-1, 1):
                m.box((l, 0.07, 0.05), (0, y1, s * (d / 2 - 0.03)), bevel=0.004).box((0.05, 0.07, d), (s * (l / 2 - 0.03), y1, 0), bevel=0.004)
        for i in range(3):
            for s in (-1, 1):
                m.mat('wood', rng.choice(('#8a7355', '#7a664e', '#96805f')), 0.95).box((l - 0.14, 0.19, 0.02), (0, 0.3 + i * 0.22, s * (d / 2 - 0.04)), bevel=0.003).box((0.02, 0.19, d - 0.14), (s * (l / 2 - 0.04), 0.3 + i * 0.22, 0), bevel=0.003)
        m.mat('wood', '#6d5c48', 0.95).box((l - 0.1, 0.03, d - 0.1), (0, 0.17, 0), bevel=0)
        m.pop()
    m.mat('rust', '#8d7563', 0.95, 0.2)
    for i in range((9, 4, 0)[m.q]):
        m.box((rng.uniform(0.5, 1.4), 0.05, 0.07), (rng.uniform(-0.25, 0.25), 1.35 + i * 0.03, rng.uniform(-0.4, 0.4)), (0, rng.uniform(-25, 25), rng.uniform(-6, 6)), bevel=0.004)
    m.solid((0, h, 0), (l, 2 * h, d), climb=True)


BLUE, WHITE, RED, YELLOW = '#2a56a0', '#e6e6e0', '#b03026', '#d8b02c'
MODELS = {
    'fussballtor': goal, 'kleinfeldtor': lambda m: goal(m, 4.9, 1.9, 0.6, 1.4, 0.045), 'tennisnetz': tennis_net, 'tennisnetz-klein': lambda m: tennis_net(m, 7.0, 0.88, 0.8), 'trainerbank': dugout, 'flutlicht': floodlight, 'buchstaben-svk': letters,
    'barriere-feld': barrier, 'barriere-pfosten': barrier_post, 'bandeblau-feld': lambda m: barrier(m, (BLUE, WHITE, False)), 'bandeblau-pfosten': barrier_post,
    'bandeweiss-feld': lambda m: barrier(m, (WHITE, BLUE, True)), 'bandeweiss-pfosten': barrier_post, 'banderot-feld': lambda m: barrier(m, (RED, WHITE, False)), 'banderot-pfosten': barrier_post,
    'bandegelb-feld': lambda m: barrier(m, (YELLOW, '#1f3a5c', True)), 'bandegelb-pfosten': barrier_post,
    'klettergeruest': climbing, 'balancierweg': balance_path, 'reck': bars, 'kletterturm': climbing_tower, 'spielturm-rot': red_tower, 'spielburg': play_castle,
    'hangrutsche': hill_slide, 'spielhaus': playhouse, 'federtier': spring_rider, 'drehkarussell': carousel, 'holzpodest': deck, 'bank-lang': long_bench,
    'sonnensegel-gross': sail_big, 'faltpavillon': gazebo, 'muellhaus': bin_house, 'lagercontainer': sea_container, 'auflieger': semitrailer, 'wohnmobil': motorhome, 'stahlkisten': stillage,
}
