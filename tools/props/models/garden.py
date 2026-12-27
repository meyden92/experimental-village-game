"""Garten und Hof: Tonnen, Möbel, Spielgeräte, Beete, Holz, Geräte."""
import math
import random
import numpy as np
from kit import Mesh, WATER, srgb

STEEL = '#8e9496'
FRAME = '#3b4042'


def wheelie_bin(m, h=0.93, w=0.48, d=0.54, colored=False, full=False):
    """Mülltonne 120 l. Der Deckel wird je Tonne eingefärbt, mit colored auch der Korpus. full: der Deckel steht auf einem Sack."""
    body_mat = lambda: m.mat('plain', '#a8a8a8', 0.68, tint=1) if colored else m.mat('plain', '#4a4d4f', 0.68)
    body_mat()
    x, z, rim = w / 2, d / 2, h - 0.13
    body = [(0.055, x * 0.74, z * 0.70, 0.045), (0.075, x * 0.77, z * 0.735, 0.05), (0.42, x * 0.85, z * 0.83, 0.05),
            (rim - 0.05, x * 0.93, z * 0.93, 0.05), (rim - 0.045, x * 0.96, z * 0.96, 0.05), (rim, x * 0.965, z * 0.965, 0.05),
            (rim + 0.004, x + 0.012, z + 0.012, 0.055), (rim + 0.05, x + 0.014, z + 0.014, 0.055)]
    m.loft(body)
    if m.q < 2:
        # Rippen vorn und seitlich, unter dem Kragen Stege
        for k in (-0.62, -0.31, 0, 0.31, 0.62):
            m.push((k * x * 0.8, 0.3, z * 0.815), (-4.6, 0, 0)).box((0.018, 0.42, 0.012), bevel=0.005).pop()
        for s in (-1, 1):
            for k in (-0.4, 0.05, 0.45):
                m.push((s * x * 0.815, 0.3, k * z), (0, 0, -s * 4)).box((0.012, 0.42, 0.018), bevel=0.005).pop()
            for k in (-0.7, -0.25, 0.25, 0.7):
                m.box((0.045, 0.05, 0.008), (s * (x - 0.012), rim - 0.022, k * z), bevel=0.002)
        for k in (-0.75, -0.4, 0.4, 0.75):
            m.box((0.008, 0.05, 0.045), (k * x, rim - 0.022, z - 0.012), bevel=0.002)
        m.mat('plain', '#5b5e60', 0.6).box((0.12, 0.075, 0.008), (0, rim - 0.12, z * 0.925), (-4.6, 0, 0), bevel=0.003)
        body_mat()
    # Griff mit zwei Haltern
    m.tube([[-x * 0.86, h - 0.075, -z - 0.062], [x * 0.86, h - 0.075, -z - 0.062]], 0.0155, 10)
    for k in (-0.86, -0.3, 0.3, 0.86):
        m.box((0.022, 0.05, 0.085), (k * x, h - 0.082, -z - 0.022), (14, 0, 0), bevel=0.006)
    # Achskasten
    m.box((w * 0.72, 0.075, 0.09), (0, 0.105, -z * 0.72), bevel=0.012)
    m.mat('plain', '#bcbcbc', 0.6, tint=1)
    lid = h - 0.075
    if full:
        m.mat('fabric', '#d9d6cb', 0.5).push((0.01, lid + 0.01, 0.03), (0, 20, 0)).lathe([(0.21, -0.06), (0.215, 0.01), (0.17, 0.075), (0.08, 0.115), (0, 0.12)], 11, crease=25).pop()
        m.mat('plain', '#bcbcbc', 0.6, tint=1)
    # Drehpunkt des Deckels ist die Griffstange hinten
    m.push((0, lid, -z), (-13 if full else 2.2, 0, 0)).push((0, 0, z + 0.012))
    m.loft([(-0.028, x + 0.022, z + 0.03, 0.05), (0.0, x + 0.026, z + 0.034, 0.055), (0.016, x + 0.02, z + 0.026, 0.055), (0.026, x - 0.01, z - 0.004, 0.06),
            (0.05, x * 0.86, z * 0.84, 0.07), (0.058, x * 0.8, z * 0.78, 0.07)])
    m.box((w * 0.5, 0.022, 0.05), (0, -0.012, z + 0.045), bevel=0.009)
    if m.q < 2:
        for k in (-0.5, 0, 0.5):
            m.box((0.014, 0.008, z * 1.35), (k * x, 0.06, 0), bevel=0.003)
    for k in (-0.55, 0.55):
        m.push((k * x, -0.005, -z - 0.05), (0, 0, 90)).cyl(0.022, 0.07, (0, -0.035, 0), seg=12).pop()
    m.pop().pop()
    m.mat('plain', '#1e1f20', 0.85)
    for s in (-1, 1):
        m.push((s * (x * 0.92), 0.1, -z * 0.76), (0, 0, 90))
        m.lathe([(0.03, -0.026), (0.078, -0.026), (0.098, -0.02), (0.1, -0.012), (0.1, 0.012), (0.098, 0.02), (0.078, 0.026), (0.03, 0.026)], 26)
        m.mat('plain', '#55585a', 0.6).lathe([(0, -0.018), (0.03, -0.022), (0.05, -0.014), (0.078, -0.018), (0.078, 0.018), (0.05, 0.014), (0.03, 0.022), (0, 0.018)], 20)
        m.mat('plain', '#1e1f20', 0.85)
        m.pop()
    m.solid((0, h / 2, 0), (w + 0.04, h, d + 0.06))


def bicycle_leaning(m):
    """An die Wand gelehntes Fahrrad: die Wand steht bei -x."""
    m.push(rot=(0, 0, 3))
    bicycle(m)
    m.pop()


def spilled_soil(m):
    """Verschüttete Blumenerde."""
    rng = random.Random(5)
    m.mat('soil', '#4a3829', 1.0)
    m.lathe([(0.3, 0.0), (0.24, 0.012), (0.17, 0.03), (0.09, 0.055), (0.0, 0.066)], 18, crease=80)
    m.push((0.14, 0, 0.1)).lathe([(0.2, 0.0), (0.12, 0.018), (0.05, 0.034), (0, 0.037)], 14, crease=80).pop()
    for i in range(34 // (1, 4, 20)[m.q]):
        a, r = rng.random() * math.tau, rng.uniform(0.1, 0.42)
        m.ball(rng.uniform(0.007, 0.02), (r * math.cos(a), 0.008, r * math.sin(a)), 6, 0.7)


def doormat(m):
    """Fußmatte aus Kokos mit Gummirand."""
    m.mat('plain', '#232324', 0.9).box((0.75, 0.012, 0.45), (0, 0.006, 0), bevel=0.004)
    m.mat('soil', '#7a5836', 1.0).box((0.71, 0.018, 0.41), (0, 0.013, 0), bevel=0.006)
    m.mat('soil', '#33261b', 1.0)
    for z in (-0.13, 0, 0.13):
        m.box((0.58, 0.004, 0.035), (0, 0.0225, z), bevel=0.0015)


def zinc_pail(m, tilt=False):
    """Alter Zinkeimer mit Henkel, wahlweise umgekippt."""
    r, h = 0.145, 0.27
    if tilt:
        m.push((0, r * 0.93, 0), (0, 25, 0)).push(rot=(96, 0, 0)).push((0, -h / 2, 0))
    m.mat('metal', '#a6acae', 0.42, 0.85)
    wall = [(0, 0.012), (0.1, 0.012), (0.104, 0), (0.108, 0.002), (0.112, 0.02), (0.128, h * 0.55), (0.131, h * 0.56), (0.131, h * 0.6), (0.13, h * 0.61),
            (r - 0.004, h - 0.012), (r + 0.004, h - 0.008), (r + 0.005, h), (r - 0.002, h + 0.002), (r - 0.007, h - 0.01), (0.108, 0.025), (0, 0.02)]
    m.lathe(wall, 36, crease=48)
    m.mat('metal', '#8b8f90', 0.5, 0.8)
    for s in (-1, 1):
        m.box((0.012, 0.045, 0.05), (s * (r + 0.002), h - 0.045, 0), bevel=0.004)
    down = 100
    a = [math.radians(down + 0)] * 0 + [math.radians(180 * i / 16) for i in range(17)]
    c, s = math.cos(math.radians(72)), math.sin(math.radians(72))
    m.tube([[(r + 0.01) * math.cos(t), h - 0.035 + (r + 0.02) * math.sin(t) * c, (r + 0.02) * math.sin(t) * s] for t in a], 0.0032, 6)
    m.mat('wood', '#7d5b3a', 0.8).push((0, h - 0.035 + (r + 0.02) * c, (r + 0.02) * s), (0, 0, 90)).cyl(0.011, 0.09, (0, -0.045, 0), seg=12).pop()
    if tilt:
        m.pop().pop().pop()
    m.solid((0, r if tilt else h / 2, 0), (0.24, 0.25, 0.24))


def paper_bin(m):
    wheelie_bin(m, 1.07, 0.58, 0.72)


def letterbox(m):
    """Standbriefkasten am Gartentor, ohne Namen."""
    m.mat('plain', '#4b5053', 0.45, 0.4)
    for x in (-0.16, 0.16):
        m.box((0.03, 1.2, 0.03), (x, 0.6, -0.03))
    m.box((0.37, 0.34, 0.12), (0, 1.05, 0.02), bevel=0.006)
    m.mat('metal', '#c3c7c8', 0.4, 0.9).box((0.33, 0.055, 0.006), (0, 1.17, 0.082))
    m.mat('plain', '#4b5053', 0.45, 0.4).cyl(0.045, 0.34, (-0.17, 0.82, 0.03), (0, 0, -90), 14)
    m.mat('plain', '#f0eee6', 0.8).box((0.3, 0.05, 0.05), (0.02, 0.825, 0.04))
    m.solid((0, 1.0, 0.02), (0.37, 0.45, 0.12)).solid((-0.16, 0.4, -0.03), (0.04, 0.8, 0.04)).solid((0.16, 0.4, -0.03), (0.04, 0.8, 0.04))


def trampoline(m, r=1.52, net_h=1.75):
    """Gartentrampolin mit Netz, 3 m."""
    y = 0.76
    ring = [[r * math.cos(a), y, r * math.sin(a)] for a in np.linspace(0, 2 * math.pi, 37)[:-1]]
    m.mat('metal', STEEL, 0.4, 0.8).tube(ring, 0.021, 8, closed=True)
    m.mat('fabric', '#1c1e20', 0.85)
    m.lathe([(0, y - 0.03), (r - 0.24, y - 0.012), (r - 0.24, y - 0.008), (0, y - 0.026)], 36)
    m.mat('plain', '#bcbcbc', 0.5, tint=1)
    m.lathe([(r - 0.28, y + 0.02), (r - 0.28, y + 0.035), (r + 0.03, y + 0.04), (r + 0.045, y - 0.02)][::1], 36, crease=30)
    m.lathe([(r + 0.04, y - 0.02), (r + 0.03, y + 0.02), (r - 0.28, y + 0.02)], 36)
    for i in range(3):
        a = 2 * math.pi * i / 3 + 0.3
        p = [[(r) * math.cos(a + d), h, (r) * math.sin(a + d)] for d, h in ((-0.32, y - 0.03), (-0.32, 0.06), (-0.3, 0.025), (0.3, 0.025), (0.32, 0.06), (0.32, y - 0.03))]
        m.mat('metal', STEEL, 0.4, 0.8).tube(p, 0.019, 8)
        for d in (-0.32, 0.32):
            m.solid((r * math.cos(a + d), 0.37, r * math.sin(a + d)), (0.06, 0.74, 0.06))
    for i in range(6):
        a = 2 * math.pi * i / 6 + 0.3
        c, s = math.cos(a), math.sin(a)
        m.mat('fabric', '#2a2d2f', 0.9)
        m.tube([[(r + 0.05) * c, 0.3, (r + 0.05) * s], [(r + 0.05) * c, y + net_h, (r + 0.05) * s]], 0.019, 8)
        m.mat('plain', '#bcbcbc', 0.5, tint=1).ball(0.03, ((r + 0.05) * c, y + net_h, (r + 0.05) * s), 8)
    seg = (30, 24, 14)[m.q]
    m.mat('net', '#16181a', 0.9, 0, 1)
    k = 2 * math.pi * r / 0.32
    for i in range(seg):
        a, b = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        if 2 <= i * 30 / seg < 3:  # offener Eingang
            continue
        rr = r - 0.02
        m.quad([[rr * math.cos(b), y, rr * math.sin(b)], [rr * math.cos(a), y, rr * math.sin(a)],
                [rr * math.cos(a), y + net_h - 0.05, rr * math.sin(a)], [rr * math.cos(b), y + net_h - 0.05, rr * math.sin(b)]],
               [k * (i + 1) / seg, 0, k * i / seg, net_h / 0.32], 'veil')
    m.solid((0, y - 0.03, 0), (r * 1.51, 0.05, r * 1.51)).solid((0, y - 0.03, 0), (r * 1.51, 0.05, r * 1.51), 45)


def swing(m):
    """Schaukelgerüst aus Holz mit zwei Sitzen."""
    h, w = 2.2, 3.0
    m.mat('wood', '#9c7a52', 0.8)
    m.tube([[-w / 2 - 0.1, h, 0], [w / 2 + 0.1, h, 0]], 0.055, 12)
    for s in (-1, 1):
        for d in (-1, 1):
            m.tube([[s * (w / 2 + 0.12), 0, d * 0.95], [s * w / 2, h, d * 0.05]], 0.05, 12)
        m.box((0.05, 0.09, 1.0), (s * (w / 2 + 0.07), 0.95, 0))
        m.solid((s * (w / 2 + 0.06), 1.1, 0), (0.1, 2.2, 0.35), climb=True)
        for d in (-1, 1):
            m.solid((s * (w / 2 + 0.1), 0.45, d * 0.72), (0.1, 0.9, 0.12), climb=True)
    m.solid((0, h, 0), (w + 0.2, 0.1, 0.1))
    for x, c, sw in ((-0.65, '#c2372c', 0.05), (0.65, '#2b62a8', -0.09)):
        m.mat('plain', c, 0.5).box((0.44, 0.03, 0.16), (x, 0.46, sw), bevel=0.012)
        m.mat('plain', '#b9b48f', 0.9)
        for e in (-0.2, 0.2):
            m.tube([[x + e, 0.47, sw], [x + e, h - 0.05, 0]], 0.006, 5)
        m.solid((x, 0.46, sw), (0.44, 0.04, 0.16))


def sandbox(m):
    m.mat('wood', '#a5835a', 0.85)
    for s in (-1, 1):
        m.box((1.6, 0.24, 0.035), (0, 0.12, s * 0.78))
        m.box((0.035, 0.24, 1.53), (s * 0.78, 0.12, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.extrude([(-0.3, -0.3), (0.12, -0.3), (-0.3, 0.12)] if sx * sz > 0 else [(0.3, -0.3), (0.3, 0.12), (-0.12, -0.3)], 0.022,
                      (sx * 0.5 if sx * sz > 0 else sx * 0.5, 0.25, sz * 0.5), (90, 0 if sz > 0 else 180, 0))
    m.mat('soil', '#cdb283', 1.0)
    k = 7
    rng = random.Random(4)
    H = [[0.15 + 0.035 * rng.random() + (0.05 if (i, j) in ((3, 4), (2, 4)) else 0) for j in range(k + 1)] for i in range(k + 1)]
    P, N, UV, I = [], [], [], []
    for i in range(k + 1):
        for j in range(k + 1):
            P.append([-0.77 + 1.54 * i / k, H[i][j], -0.77 + 1.54 * j / k])
            dx = H[min(i + 1, k)][j] - H[max(i - 1, 0)][j]
            dz = H[i][min(j + 1, k)] - H[i][max(j - 1, 0)]
            N.append([-dx, 0.44, -dz])
            UV.append(P[-1][::2])
    for i in range(k):
        for j in range(k):
            a = i * (k + 1) + j
            I += [a, a + 1, a + k + 2, a, a + k + 2, a + k + 1]
    m.add(P, N, UV, I)
    m.mat('plain', '#d63a2e', 0.45).lathe([(0, 0.0), (0.06, 0), (0.085, 0.14), (0.09, 0.145), (0.075, 0.145), (0.055, 0.012), (0, 0.012)], 14, (0.3, 0.17, 0.2), (0, 0, 12))
    m.mat('plain', '#2d6fc0', 0.45).box((0.045, 0.012, 0.22), (-0.2, 0.2, -0.3), (8, 40, 0), bevel=0.005)
    m.solid((0, 0.09, 0), (1.54, 0.17, 1.54))
    for s in (-1, 1):
        m.solid((0, 0.12, s * 0.78), (1.6, 0.26, 0.06)).solid((s * 0.78, 0.12, 0), (0.06, 0.26, 1.6))


def slide(m):
    """Kinderrutsche."""
    m.mat('plain', '#d9482b', 0.4)
    pts = [(0, 1.18), (0.18, 1.17), (0.5, 0.98), (1.2, 0.42), (1.55, 0.22), (1.85, 0.18)]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        l = math.hypot(x1 - x0, y1 - y0)
        a = math.degrees(math.atan2(y0 - y1, x1 - x0))
        c = (0, (y0 + y1) / 2, (x0 + x1) / 2 - 0.6)
        m.box((0.42, 0.02, l + 0.01), c, (a, 0, 0), bevel=0)
        for s in (-1, 1):
            m.box((0.025, 0.12, l + 0.01), (s * 0.21, c[1] + 0.05, c[2]), (a, 0, 0), bevel=0)
        m.solid(c, (0.42, 0.1, l))
    m.mat('plain', '#e3b21f', 0.45)
    for s in (-1, 1):
        m.tube([[s * 0.2, 0, -1.0], [s * 0.2, 1.15, -0.66], [s * 0.2, 1.5, -0.62], [s * 0.2, 1.5, -0.5], [s * 0.2, 1.2, -0.42]], 0.018, 8)
    for i in range(4):
        y = 0.24 + i * 0.25
        m.box((0.4, 0.02, 0.09), (0, y, -1.0 + 0.34 * y / 1.15), bevel=0.006)
    m.solid((0, 0.55, -0.83), (0.42, 1.1, 0.25))


def clothes_dryer(m):
    """Wäschespinne mit etwas Wäsche."""
    m.mat('metal', '#b9bebf', 0.35, 0.9).cyl(0.025, 1.95, seg=12)
    top = 1.88
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        m.tube([[0, 1.35, 0], [1.25 * c, top, 1.25 * s]], 0.011, 6)
        m.tube([[0, top - 0.02, 0], [0.55 * c, 1.58, 0.55 * s]], 0.008, 6)
    m.mat('plain', '#e9e9e4', 0.7)
    for k in (0.4, 0.55, 0.7, 0.85, 1.0):
        y = 1.35 + (top - 1.35) * k
        q = [[1.25 * k * math.cos(math.pi / 4 + i * math.pi / 2), y, 1.25 * k * math.sin(math.pi / 4 + i * math.pi / 2)] for i in range(4)]
        m.tube(q, 0.002, 3, closed=True)
    rng = random.Random(7)
    for color, x, w, h in (('#d9dfe6', -0.45, 0.5, 0.62), ('#7f93b8', 0.12, 0.42, 0.5), ('#b8655c', 0.58, 0.36, 0.45)):
        m.mat('fabric', color, 0.95)
        n = 8
        P, N, UV, I = [], [], [], []
        for j in range(4):
            for i in range(n + 1):
                u = i / n
                P.append([x + (u - 0.5) * w, top - 0.01 - h * j / 3, 0.884 + 0.022 * math.sin(u * 13 + x * 9) * (0.3 + j / 3) + 0.05 * j / 3])
                N.append([-0.3 * math.cos(u * 13 + x * 9), 0.05, 1])
                UV.append([u * w, h * j / 3])
        for j in range(3):
            for i in range(n):
                a = j * (n + 1) + i
                I += [a, a + n + 1, a + n + 2, a, a + n + 2, a + 1]
        m.add(P, N, UV, I, 'cut')
    m.solid((0, 0.95, 0), (0.05, 1.9, 0.05))


def parasol(m, closed=False):
    m.mat('concrete', '#8b8880', 0.95).cyl(0.24, 0.07, seg=24, bevel=0.015)
    m.mat('metal', '#c8cccc', 0.35, 0.8).cyl(0.02, 2.35, (0, 0.05, 0), seg=10)
    m.mat('fabric', '#bcbcbc', 0.9, tint=1)
    if closed:
        m.lathe([(0.09, 1.1), (0.1, 1.2), (0.055, 1.75), (0.07, 1.8), (0.025, 2.38), (0, 2.4)], 10)
    else:
        k, r, y0, y1 = 8, 1.35, 1.93, 2.38
        for i in range(k):
            a, b = 2 * math.pi * i / k, 2 * math.pi * (i + 1) / k
            A = [r * math.cos(a), y0, r * math.sin(a)]
            B = [r * math.cos(b), y0, r * math.sin(b)]
            T = [0, y1, 0]
            n = np.cross(np.array(B) - A, np.array(T) - A)
            n = n / np.linalg.norm(n)
            n = n if n[1] > 0 else -n
            m.add([A, B, T], [n] * 3, [[0, 0], [1, 0], [0.5, 1.3]], [0, 2, 1], 'cut')
            A2, B2 = [A[0], y0 - 0.14, A[2]], [B[0], y0 - 0.14, B[2]]
            o = [(A[0] + B[0]) / 2, 0, (A[2] + B[2]) / 2]
            m.add([A2, B2, B, A], [o] * 4, [[0, 0], [1, 0], [1, 0.14], [0, 0.14]], [0, 2, 1, 0, 3, 2], 'cut')
            m.mat('metal', '#c8cccc', 0.35, 0.8).tube([[0, y1 - 0.02, 0], [A[0] * 0.98, y0 + 0.0, A[2] * 0.98]], 0.006, 4)
            m.mat('fabric', '#bcbcbc', 0.9, tint=1)
    m.solid((0, 0.05, 0), (0.42, 0.09, 0.42)).solid((0, 1.2, 0), (0.05, 2.2, 0.05))


def lounger(m):
    """Gartenliege mit Auflage."""
    m.mat('wood', '#a37b50', 0.7)
    for x in (-0.31, 0.31):
        m.box((0.05, 0.07, 1.95), (x, 0.3, 0), bevel=0.008)
        for z in (-0.85, 0.75):
            m.box((0.05, 0.3, 0.06), (x, 0.15, z), bevel=0.006)
    for i in range(14):
        m.box((0.6, 0.018, 0.065), (0, 0.34, 0.93 - i * 0.092))
    for i in range(8):
        a = math.radians(38)
        d = 0.05 + i * 0.09
        m.box((0.6, 0.018, 0.065), (0, 0.345 + d * math.sin(a), -0.36 - d * math.cos(a)), (38, 0, 0))
    m.mat('fabric', '#bcbcbc', 0.95, tint=1)
    m.box((0.58, 0.06, 1.28), (0, 0.385, 0.3), bevel=0.025)
    m.box((0.58, 0.06, 0.75), (0, 0.385 + 0.37 * math.sin(math.radians(38)) + 0.01, -0.36 - 0.36 * math.cos(math.radians(38))), (38, 0, 0), bevel=0.025)
    m.solid((0, 0.21, 0.28), (0.64, 0.41, 1.35)).solid((0, 0.45, -0.68), (0.64, 0.5, 0.55))


def garden_bench(m):
    """Holzbank vor dem Haus."""
    m.mat('wood', '#97744d', 0.8)
    for x in (-0.66, 0.66):
        for z in (0.2, -0.22):
            m.box((0.06, 0.42 if z > 0 else 0.88, 0.06), (x, 0.21 if z > 0 else 0.44, z), (0 if z > 0 else -4, 0, 0), bevel=0.006)
        m.box((0.06, 0.05, 0.5), (x, 0.62, 0.0), bevel=0.01)
        m.box((0.05, 0.2, 0.05), (x, 0.51, 0.2), bevel=0.006)
        m.box((0.05, 0.06, 0.42), (x, 0.38, 0), bevel=0.004)
    for i in range(5):
        m.box((1.4, 0.022, 0.08), (0, 0.425, 0.2 - i * 0.092), bevel=0.005)
    for y in (0.56, 0.83):
        m.box((1.32, 0.07, 0.026), (0, y, -0.235), (-4, 0, 0), bevel=0.005)
    for i in range(12):
        m.box((0.045, 0.24, 0.016), (-0.58 + i * 0.1055, 0.69, -0.235), (-4, 0, 0), bevel=0.003)
    m.solid((0, 0.22, 0), (1.4, 0.44, 0.48)).solid((0, 0.65, -0.24), (1.4, 0.44, 0.06))


def metal_table(m):
    """Dunkler Metalltisch mit Rauchglas."""
    m.mat('metal', FRAME, 0.5, 0.3)
    w, d, h = 1.5, 0.9, 0.73
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((0.04, h, 0.04), (sx * (w / 2 - 0.05), h / 2, sz * (d / 2 - 0.05)))
        m.box((0.035, 0.05, d), (sx * (w / 2 - 0.02), h - 0.02, 0))
        m.box((w, 0.05, 0.035), (0, h - 0.02, sx * (d / 2 - 0.02)))
    m.mat('plain', '#4d5859', 0.08, 0.1).box((w - 0.03, 0.008, d - 0.03), (0, h + 0.008, 0), bevel=0.002)
    m.solid((0, h, 0), (w, 0.05, d))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.solid((sx * (w / 2 - 0.05), h / 2, sz * (d / 2 - 0.05)), (0.05, h, 0.05))


def metal_chair(m):
    """Dunkler Stapelstuhl mit Gewebe und Sitzkissen."""
    m.mat('metal', FRAME, 0.5, 0.3)
    for s in (-1, 1):
        m.tube([[s * 0.27, 0, 0.27], [s * 0.27, 0.62, 0.24], [s * 0.27, 0.65, 0.18], [s * 0.27, 0.65, -0.22]], 0.012, 8)
        m.tube([[s * 0.25, 0, -0.32], [s * 0.25, 0.42, -0.2], [s * 0.25, 0.94, -0.33]], 0.012, 8)
        m.tube([[s * 0.25, 0.43, 0.24], [s * 0.25, 0.41, -0.2]], 0.012, 8)
    m.tube([[-0.25, 0.94, -0.33], [0.25, 0.94, -0.33]], 0.012, 8).tube([[-0.25, 0.43, 0.24], [0.25, 0.43, 0.24]], 0.012, 8)
    m.mat('fabric', '#5b5e5d', 0.85).box((0.49, 0.008, 0.44), (0, 0.425, 0.02), (-2.5, 0, 0), bevel=0)
    m.box((0.49, 0.5, 0.008), (0, 0.69, -0.27), (-14, 0, 0), bevel=0)
    # Sitzkissen, gestaucht und mit Keder
    m.mat('fabric', '#bcbcbc', 0.95, tint=1).loft([(0.43, 0.215, 0.205, 0.05), (0.445, 0.235, 0.222, 0.05), (0.462, 0.24, 0.226, 0.05), (0.478, 0.228, 0.214, 0.05), (0.484, 0.17, 0.16, 0.05)], at=(0, 0, 0.03), crease=60)
    m.solid((0, 0.42, 0.02), (0.54, 0.04, 0.48)).solid((0, 0.68, -0.27), (0.52, 0.52, 0.05))
    for s in (-1, 1):
        m.solid((s * 0.26, 0.2, 0.26), (0.04, 0.4, 0.04)).solid((s * 0.26, 0.2, -0.26), (0.04, 0.4, 0.04))


def leaf_tuft(m, at, r, h, color, n=14, seed=1, cell=0):
    """Büschel aus Blattkarten. cell wählt eines von vier Bildern der Ebene leaves."""
    rng = random.Random(seed)
    n = max(4, int(n / (1, 1.8, 3)[m.q]))
    grow = (1, 1.25, 1.6)[m.q]
    rgb = np.array(srgb(color))
    luma = rgb @ [0.2126, 0.7152, 0.0722]
    m.mat('leaves', list(0.5 * (0.6 + 0.4 * rgb / luma) * min(1.4, max(0.6, luma / 0.2))), 0.8)
    cx, cy = cell % 2 / 2, cell // 2 / 2
    for i in range(n):
        a = rng.random() * math.tau
        d = r * 0.65 * math.sqrt(rng.random())
        s = h * (0.75 + 0.5 * rng.random()) * grow
        lean = 10 + 38 * d / r
        m.push((at[0] + d * math.cos(a), at[1] - 0.02, at[2] + d * math.sin(a)), (0, math.degrees(math.atan2(math.cos(a), math.sin(a))), 0))
        m.push(rot=(lean, rng.uniform(-60, 60), 0))
        w = s * 0.5
        m.quad([[-w, 0, 0], [w, 0, 0], [w, s, 0], [-w, s, 0]], [cx + 0.004, cy + 0.004, cx + 0.496, cy + 0.496], 'cut', normal=[0, 0.8, 0.6])
        m.pop().pop()


def raised_bed(m, w=1.8, d=0.9, h=0.75):
    """Hochbeet aus Lärche, bepflanzt."""
    m.mat('wood', '#a07a50', 0.85)
    n = 5
    for i in range(n):
        y = (i + 0.5) * h / n
        for s in (-1, 1):
            m.box((w, h / n - 0.006, 0.028), (0, y, s * (d / 2 - 0.014)))
            m.box((0.028, h / n - 0.006, d - 0.06), (s * (w / 2 - 0.014), y, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((0.07, h + 0.01, 0.07), (sx * (w / 2 - 0.06), h / 2, sz * (d / 2 - 0.06)))
        m.box((0.09, 0.025, d + 0.05), (sx * (w / 2 - 0.02), h + 0.012, 0), bevel=0.005)
        m.box((w - 0.13, 0.025, 0.09), (0, h + 0.012, sx * (d / 2 - 0.02)), bevel=0.005)
    m.mat('soil', '#3a2c22', 1.0).box((w - 0.08, 0.02, d - 0.08), (0, h - 0.07, 0), bevel=0)
    colors = ['#6f8f3c', '#86a350', '#577a35', '#7d9a44', '#5d8040', '#93a957']
    for i in range(12):
        x = -w / 2 + 0.2 + (i % 6) * (w - 0.4) / 5
        leaf_tuft(m, (x, h - 0.06, 0.18 if i < 6 else -0.18), 0.13, 0.2 + 0.09 * ((i * 7) % 3), colors[i % 6], 8, i, (i * 5) % 4)
    m.solid((0, h / 2, 0), (w, h, d), climb=True)


def flower_tub(m, r=0.24, h=0.34, color='#a9674a', layer='plain', leaf='#6b8a3e', cell=1, plant_h=0.4, seed=3):
    """Kübel mit Pflanze."""
    m.mat(layer, color, 0.85).lathe([(0, 0), (r * 0.72, 0), (r * 0.95, h * 0.86), (r, h * 0.87), (r, h), (r * 0.88, h), (r * 0.86, h * 0.86), (0, h * 0.86)], 20)
    m.mat('soil', '#33271e', 1.0).lathe([(r * 0.87, h * 0.88), (0, h * 0.9)], 12)
    leaf_tuft(m, (0, h * 0.9, 0), r * 0.8, plant_h, leaf, 16, seed, cell)
    m.solid((0, h / 2, 0), (r * 1.6, h, r * 1.6))


def trough(m):
    """Waschbetontrog mit Blumen."""
    m.mat('stone', '#a7a196', 0.95)
    w, d, h = 1.0, 0.42, 0.36
    for s in (-1, 1):
        m.box((w, h, 0.05), (0, h / 2, s * (d / 2 - 0.025)), bevel=0.012)
        m.box((0.05, h, d - 0.1), (s * (w / 2 - 0.025), h / 2, 0), bevel=0.012)
    m.mat('soil', '#33271e', 1.0).box((w - 0.09, 0.02, d - 0.09), (0, h - 0.05, 0), bevel=0)
    for i in range(6):
        leaf_tuft(m, (-0.38 + i * 0.152, h - 0.04, 0), 0.12, 0.24 + 0.05 * (i % 2), '#7c9445', 8, i + 20, 1 + (i % 2) * 2)
    m.solid((0, h / 2, 0), (w, h, d))


def greenhouse(m):
    """Kleines Gewächshaus aus Alu und Stegplatten."""
    w, d, h, top = 1.95, 2.5, 1.35, 2.05
    m.mat('concrete', '#98948c', 0.95)
    for s in (-1, 1):
        m.box((w + 0.1, 0.1, 0.1), (0, 0.03, s * d / 2), bevel=0.01)
        m.box((0.1, 0.1, d), (s * w / 2, 0.03, 0), bevel=0.01)
    m.mat('metal', '#c4c9c9', 0.35, 0.85)
    r = 0.014
    for i in range(5):
        z = -d / 2 + i * d / 4
        for s in (-1, 1):
            m.rod([s * w / 2, 0.08, z], [s * w / 2, h, z], r, 4)
            m.rod([s * w / 2, h, z], [0, top, z], r, 4)
    for x in (-w / 2, w / 2, 0):
        m.rod([x, h if x else top, -d / 2], [x, h if x else top, d / 2], 0.018, 4)
    for z in (-d / 2, d / 2):
        m.rod([-w / 2, h, z], [w / 2, h, z], r, 4)
        for x in (-0.36, 0.36):
            m.rod([x, 0.08, z], [x, 1.78, z], r, 4)
    # Stegplatten: milchig durchscheinend
    m.mat('plain', '#c9d4d2', 0.15, 0, 0.38)
    for s in (-1, 1):
        m.quad([[s * (w / 2 - 0.004), 0.08, s * d / 2], [s * (w / 2 - 0.004), 0.08, -s * d / 2], [s * (w / 2 - 0.004), h, -s * d / 2], [s * (w / 2 - 0.004), h, s * d / 2]], None, 'veil')
        n = np.array([s * (top - h), w / 2, 0])
        A = [[s * w / 2, h, s * d / 2], [s * w / 2, h, -s * d / 2], [0, top, -s * d / 2], [0, top, s * d / 2]]
        m.quad(A, None, 'veil', n / np.linalg.norm(n))
    P = [[-w / 2, 0.08, -d / 2], [w / 2, 0.08, -d / 2], [w / 2, h, -d / 2], [0, top, -d / 2], [-w / 2, h, -d / 2]]
    m.add(P, [[0, 0, -1]] * 5, [[p[0], p[1]] for p in P], [0, 2, 1, 0, 3, 2, 0, 4, 3], 'veil')
    for s in (-1, 1):
        P = [[s * 0.36, 0.08, d / 2], [s * w / 2, 0.08, d / 2], [s * w / 2, h, d / 2], [s * 0.36, 1.79, d / 2]]
        m.add(P, [[0, 0, 1]] * 4, [[p[0], p[1]] for p in P], [0, 1, 2, 0, 2, 3], 'veil')
        for i in range(3):
            flower_x = s * 0.62
            leaf_tuft(m, (flower_x, 0.05, -0.8 + i * 0.75), 0.2, 0.9, '#5f8238', 9, i + 40, 0)
    # Kollision: Wände, die Tür an der Vorderseite steht offen
    for s in (-1, 1):
        m.solid((s * w / 2, h / 2, 0), (0.05, h, d))
        m.solid((s * (w / 4 + 0.18), h / 2, d / 2), (w / 2 - 0.36, h, 0.05))
    m.solid((0, h / 2, -d / 2), (w, h, 0.05)).solid((0, h + 0.33, 0), (w * 0.6, 0.45, d))


def composter(m):
    """Komposter aus Latten."""
    m.mat('wood', '#83705a', 0.95)
    s0 = 1.0
    for i in range(7):
        y = 0.07 + i * 0.125
        for s in (-1, 1):
            m.box((s0, 0.085, 0.022), (0, y, s * s0 / 2))
            m.box((0.022, 0.085, s0), (s * s0 / 2, y + 0.06, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((0.05, 0.95, 0.05), (sx * (s0 / 2 - 0.04), 0.47, sz * (s0 / 2 - 0.04)))
    m.mat('soil', '#4a3a2b', 1.0)
    m.lathe([(0.47, 0.0), (0.47, 0.5), (0.3, 0.66), (0, 0.72)], 9, crease=60)
    leaf_tuft(m, (0.05, 0.62, 0), 0.4, 0.22, '#8a8a4a', 12, 9, 2)
    m.solid((0, 0.45, 0), (s0 + 0.05, 0.9, s0 + 0.05), climb=True)


def wood_stack(m, length=2.4, h=1.35, d=0.45):
    """Brennholzstapel unter Wellblech."""
    m.mat('wood', '#7c6247', 0.9)
    for x in (-length / 2, length / 2):
        for z in (-d / 2 + 0.04, d / 2 - 0.04):
            m.box((0.08, h + 0.35, 0.08), (x, (h + 0.35) / 2, z), bevel=0.006)
        m.box((0.08, 0.08, d + 0.1), (x, h + 0.3, 0))
    for z in (-0.13, 0.13):
        m.box((length, 0.08, 0.09), (0, 0.05, z))
    # Stirnflächen als Textur, davor einzelne vorstehende Scheite
    m.mat('logs', '#bcbcbc', 0.95)
    for s in (-1, 1):
        z = s * (d / 2 - 0.02)
        c = [[-s * (length / 2 - 0.05), 0.09, z], [s * (length / 2 - 0.05), 0.09, z], [s * (length / 2 - 0.05), h, z], [-s * (length / 2 - 0.05), h, z]]
        m.quad(c, [0, 0, length, h])
    m.mat('bark', '#8a7a68', 1.0).box((length - 0.1, h - 0.09, d - 0.05), (0, h / 2 + 0.045, 0), bevel=0)
    rng = random.Random(11)
    for i in range(46):
        x, y = rng.uniform(-length / 2 + 0.12, length / 2 - 0.12), rng.uniform(0.16, h - 0.02)
        r = rng.uniform(0.045, 0.075)
        s = rng.choice((-1, 1))
        a = rng.randint(3, 5)
        o = [(r * math.cos(k * math.tau / a + i), r * math.sin(k * math.tau / a + i)) for k in range(a)]
        m.mat('veneer', rng.choice(['#c9a272', '#b98f60', '#d0ae82', '#a98359']), 0.95).extrude(o, 0.1, (x, y, s * (d / 2 - 0.03)))
    m.mat('bark', '#8a7a68', 1.0)
    for i in range(9):
        m.cyl(0.055 + 0.012 * (i % 3), d, (-length / 2 + 0.16 + i * (length - 0.3) / 8, h + 0.03, -d / 2), (90, 0, 0), 7)
    # Dach: Schalung auf zwei Latten, Randbretter ringsum, darüber Wellblech mit abgekanteter Blechkante
    L, D = length + 0.28, d + 0.37
    m.push((0, h + 0.43, 0.01), (-6.5, 0, 0))
    m.mat('wood', '#6d5844', 0.9)
    m.box((L - 0.06, 0.06, 0.06), (0, -0.041, -0.16), bevel=0.004).box((L - 0.06, 0.1, 0.06), (0, -0.061, 0.16), bevel=0.004)
    n = round(L / 0.125) if m.q == 0 else 1
    for i in range(n):
        m.mat('wood', ('#8a7258', '#7f684f', '#94795c')[i * 5 % 3], 0.92)
        m.box((L / n - 0.005 if n > 1 else L, 0.022, D - 0.05), (-L / 2 + (i + 0.5) * L / n, 0, 0.004 * (i % 2)), bevel=0.002)
    m.mat('wood', '#6d5844', 0.9)
    for s in (-1, 1):
        m.box((L + 0.05, 0.085, 0.024), (0, -0.018, s * (D / 2 - 0.012)), bevel=0.004)
        m.box((0.024, 0.085, D - 0.05), (s * (L / 2 + 0.012), -0.018, 0), bevel=0.004)
    m.mat('metal', '#9aa09f', 0.55, 0.7)
    for s in (-1, 1):
        m.box((L + 0.07, 0.045, 0.008), (0, 0.024, s * (D / 2 + 0.006)), bevel=0.002)
        m.box((0.008, 0.045, D + 0.02), (s * (L / 2 + 0.032), 0.024, 0), bevel=0.002)
    n = 22 if m.q == 0 else 1
    P, N, UV, I = [], [], [], []
    for i in range(n * 2 + 1):
        x = (i / (n * 2) - 0.5) * (L + 0.06)
        for z in (-D / 2 - 0.02, D / 2 + 0.03):
            P.append([x, 0.042 + (0.014 * (1 if i % 2 else -1) if n > 1 else 0), z])
            N.append([0, 1, 0])
            UV.append([x, z])
    for i in range(n * 2):
        a = i * 2
        I += [a, a + 1, a + 3, a, a + 3, a + 2]
    m.add(P, N, UV, I, 'cut')
    m.pop()
    m.solid((0, h / 2, 0), (length, h, d), climb=True).solid((0, h + 0.42, 0), (L, 0.09, D))
    for x in (-length / 2, length / 2):
        m.solid((x, h + 0.15, 0), (0.08, 0.35, d), climb=True)


def weather(m):
    """Färbt die Tonnenwand Ecke für Ecke: unten Algen, oben ausgebleicht, dazwischen Laufspuren, am Hahn Kalk."""
    p, _, _, color, mat, _ = m.parts['kit'][-1]
    turn, y = np.arctan2(p[:, 0], p[:, 2]), p[:, 1]
    streak = 0.5 + 0.5 * np.sin(turn * 7 + 1.3) * np.sin(turn * 17 + 0.4 + 0.8 * np.sin(y * 5))
    run = streak ** 2 * np.clip((y - 0.45) / 0.5, 0, 1)
    algae = np.clip((0.56 + 0.10 * np.sin(turn * 5) + 0.05 * np.sin(turn * 13) - y) / 0.2, 0, 1)
    lime = np.exp(-(turn / 0.22) ** 2) * np.clip((0.45 - y) / 0.05, 0, 1)
    for amount, tone in ((0.55 * run, '#8d9a78'), (0.75 * algae, '#2c3820'), (0.8 * lime, '#b9baa9')):
        color += amount[:, None] * (srgb(tone) - color)
    mat[:, 1] = 0.7 + 0.25 * np.maximum(algae, run)


def rain_barrel(m):
    """Grüne Regentonne mit Rippen, Deckel und Hahn auf Ständer, unten veralgt, am Hahn Kalk."""
    seg = (40, 24, 14)[m.q]
    m.mat('plain', '#3c4446', 0.8).box((0.56, 0.05, 0.56), (0, 0.285, 0), bevel=0.015)
    for x in (-1, 1):
        for z in (-1, 1):
            m.box((0.11, 0.27, 0.11), (x * 0.2, 0.135, z * 0.2), bevel=0.015)
    # Wand mit breiten Rippen und Wulst
    wall = [(0.262, 0.31), (0.285, 0.325)]
    for i in range(7):
        y, r = 0.36 + i * 0.105, 0.29 + 0.034 * math.sin(math.pi * (i + 0.5) / 7.6)
        wall += [(r, y), (r + 0.011, y + 0.018), (r + 0.011, y + 0.052), (r, y + 0.07)] if m.q < 2 else [(r + .006, y)]
    wall += [(0.312, 1.10), (0.33, 1.112), (0.33, 1.135), (0.312, 1.145)]
    m.mat('plain', '#4a6e52', 0.7).lathe(wall, seg, crease=35)
    weather(m)
    # Deckel mit Griffmulde und Laub
    m.mat('plain', '#46664c', 0.8).lathe([(0.338, 1.125), (0.345, 1.13), (0.345, 1.155), (0.325, 1.168), (0.27, 1.165), (0.262, 1.178), (0.1, 1.192), (0, 1.194)], seg, crease=35)
    if m.q == 2:
        m.solid((0, 0.6, 0), (0.6, 1.2, 0.6))
        return
    m.mat('plain', '#26302a', 0.8).box((0.16, 0.022, 0.035), (0, 1.203, 0), bevel=0.009)
    m.mat('metal', '#a58a4f', 0.45, 0.8).cyl(0.017, 0.07, (0, 0.415, 0.29), (90, 0, 0), 10)
    m.tube([[0, 0.415, 0.355], [0, 0.412, 0.385], [0, 0.375, 0.392]], 0.012, 8)
    m.box((0.012, 0.012, 0.075), (0, 0.447, 0.352), bevel=0.004)
    m.solid((0, 0.6, 0), (0.6, 1.2, 0.6))


def green_can(m):
    """Gießkanne aus grünem Kunststoff: Bauch, langer Ausguss mit Brause, großer Bügel."""
    m.mat('plain', '#4f7d55', 0.6)
    m.loft([(0.0, 0.135, 0.085, 0.07), (0.012, 0.142, 0.092, 0.08), (0.18, 0.138, 0.09, 0.08), (0.245, 0.118, 0.078, 0.07), (0.262, 0.1, 0.066, 0.06)], crease=45)
    m.mat('plain', '#16211a', 0.95).loft([(0.2625, 0.06, 0.045, 0.04), (0.2635, 0.06, 0.045, 0.04)], at=(0.02, 0, 0))
    m.mat('plain', '#4f7d55', 0.6)
    m.tube([[-0.12, 0.05, 0], [-0.2, 0.12, 0], [-0.31, 0.27, 0], [-0.385, 0.345, 0]], 0.017, 10)
    m.tube([[-0.13, 0.2, 0], [-0.24, 0.185, 0]], 0.007, 6)
    m.push((-0.385, 0.345, 0), (0, 0, 52)).lathe([(0.017, 0), (0.02, 0.02), (0.047, 0.055), (0.049, 0.062), (0.0, 0.07)], 18, crease=35).pop()
    m.tube([[0.045 + 0.13 * math.cos(a) + 0.02 * math.sin(a), 0.235 + (0.15 if a > 0 else 0.13) * math.sin(a), 0] for a in np.linspace(2.95, -1.0, (18, 9, 5)[m.q])], 0.0125, 9)
    m.solid((0, 0.13, 0), (0.27, 0.26, 0.17))


def ibc_tank(m):
    """Wassertank im Gitterrahmen auf Palette."""
    m.mat('wood', '#97836a', 0.95)
    for x in (-0.5, 0, 0.5):
        m.box((0.1, 0.1, 1.0), (x, 0.05, 0))
    for i in range(7):
        m.box((1.2, 0.022, 0.1), (0, 0.112, -0.45 + i * 0.15))
    m.mat('plain', '#dfe2dd', 0.4).box((1.12, 0.95, 0.94), (0, 0.61, 0), bevel=0.06)
    m.mat('plain', '#1f2122', 0.6).cyl(0.11, 0.05, (0, 1.08, 0), seg=18).cyl(0.045, 0.1, (0, 0.2, 0.47), (90, 0, 0), 12)
    m.mat('metal', '#a6abab', 0.45, 0.85)
    for y in (0.16, 0.4, 0.63, 0.86, 1.1):
        m.tube([[-0.59, y, -0.49], [0.59, y, -0.49], [0.59, y, 0.49], [-0.59, y, 0.49]], 0.009, 6, closed=True)
    for i in range(8):
        x = -0.59 + i * 1.18 / 7
        for s in (-1, 1):
            m.rod([x, 0.14, s * 0.495], [x, 1.1, s * 0.495], 0.009, 5)
    for i in range(1, 6):
        z = -0.49 + i * 0.98 / 6
        for s in (-1, 1):
            m.rod([s * 0.595, 0.14, z], [s * 0.595, 1.1, z], 0.009, 5)
    m.solid((0, 0.56, 0), (1.2, 1.12, 1.0))


def pool(m, r=1.85, h=0.9, lining='#8fc3d6', shallow='#7cc3cc', deep='#1f7f96'):
    """Runder Aufstellpool mit Leiter. Die Katze steht im Wasser: Der feste Boden liegt unter dem Spiegel."""
    level = h - 0.16
    m.mat('plain', '#bcbcbc', 0.5, tint=1).lathe([(r, 0), (r + 0.015, h * 0.5), (r, h - 0.02)], 40)
    m.mat('plain', lining, 0.4).lathe([(r - 0.03, h - 0.02), (r - 0.03, h - 0.2)], 40)
    m.mat('plain', '#e4e7e6', 0.45).lathe([(r + 0.05, h - 0.05), (r + 0.06, h), (r - 0.05, h), (r - 0.06, h - 0.05)], 40)
    for i in range(12):
        a = i * math.tau / 12
        m.push(rot=(0, math.degrees(a), 0)).box((0.09, h - 0.03, 0.05), (0, h / 2, r + 0.035), bevel=0.01).pop()
    # Am Rand scheint die helle Folie durch, zur Mitte hin wird das Wasser satter.
    rings = ((1, 0.97, 0.9, 0.75, 0.5, 0), (1, 0.85, 0.5, 0), (1, 0))[m.q]
    m.mat('plain', '#ffffff', WATER).lathe([((r - 0.03) * k, level) for k in rings], 40)
    p, _, _, color, _, _ = m.parts['kit'][-1]
    t = np.clip((1 - np.hypot(p[:, 0], p[:, 2]) / r) / 0.4, 0, 1)[:, None] ** 0.7
    color[:] = np.array(srgb(shallow)) * (1 - t) + np.array(srgb(deep)) * t
    m.mat('metal', '#d3d7d7', 0.3, 0.85)
    for x in (-0.23, 0.23):
        m.tube([[x, 0, r + 0.55], [x, h + 0.65, r + 0.1], [x, h + 0.65, r - 0.1], [x, 0.3, r - 0.5]], 0.018, 8)
    m.mat('plain', '#e4e7e6', 0.5)
    for i in range(4):
        y = 0.25 + i * 0.25
        m.box((0.44, 0.03, 0.09), (0, y, r + 0.55 - 0.45 * y / (h + 0.65)), bevel=0.008)
    floor = level - 0.18
    for ry in (0, 30, 60):
        m.solid((0, floor / 2, 0), (r * 1.93, floor, r * 0.62), ry).solid((0, floor / 2, 0), (r * 1.93, floor, r * 0.62), ry + 90)
    for i in range(12):
        a = i * math.tau / 12
        m.solid((r * 0.985 * math.sin(a), h / 2, r * 0.985 * math.cos(a)), (r * 0.54, h, 0.12), math.degrees(a))


def wheelbarrow(m):
    """Alte Schubkarre mit Erde in der Mulde, vorn abgesenkt auf das Rad."""
    paint = '#7c8f7b'
    m.push((0, 0.33, 0.0), (4, 0, 0))
    m.mat('plain', paint, 0.8, 0.05)
    m.loft([(0.022, 0.2, 0.232, 0.11), (0.12, 0.25, 0.32, 0.13), (0.245, 0.31, 0.421, 0.148)], caps=(False, False), crease=50)
    # Blankes Blech am Boden und am Rand ist durchgerostet.
    m.mat('rust', '#8a5b40', 0.92, 0.1)
    m.loft([(0.0, 0.17, 0.2, 0.09), (0.022, 0.2, 0.232, 0.11)], caps=(True, False))
    m.loft([(0.245, 0.31, 0.421, 0.148), (0.262, 0.316, 0.431, 0.15), (0.272, 0.33, 0.445, 0.155), (0.285, 0.328, 0.443, 0.155), (0.288, 0.316, 0.431, 0.15)], caps=(False, False), crease=50)
    if m.q < 2:
        rng = random.Random(8)
        for i in range(16):
            # Abgeplatzte Stellen, knapp über dem Lack
            s, t, y = rng.choice((-1, 1)), rng.uniform(-0.6, 0.6), rng.uniform(0.05, 0.22)
            w = 0.2 + (y - 0.022) * 0.5
            r, k = rng.uniform(0.008, 0.026), rng.randint(5, 7)
            c = [[s * (w + 0.0025), y + r * math.sin(a * math.tau / k) * rng.uniform(0.6, 1.2), t * w + r * math.cos(a * math.tau / k) * rng.uniform(0.7, 1.3)] for a in range(k)]
            m.add(c, [[s, -0.45, 0]] * k, [[p[1], p[2]] for p in c], [v for j in range(1, k - 1) for v in ((0, j + 1, j) if s > 0 else (0, j, j + 1))])
    # Innenseite: dieselbe Mulde mit umgedrehter Reihenfolge
    m.mat('rust', '#75675a', 0.85, 0.2)
    m.loft([(0.288, 0.316, 0.431, 0.15), (0.26, 0.31, 0.425, 0.148), (0.12, 0.246, 0.316, 0.128), (0.04, 0.2, 0.24, 0.11)], caps=(False, False), crease=50)
    m.mat('soil', '#453527', 1.0)
    m.loft([(0.1, 0.236, 0.302, 0.125), (0.15, 0.262, 0.345, 0.13), (0.175, 0.2, 0.27, 0.12), (0.2, 0.1, 0.13, 0.08), (0.205, 0.03, 0.04, 0.02)], caps=(False, True), crease=80)
    m.pop()
    m.mat('rust', '#86634c', 0.85, 0.2)
    for s in (-1, 1):
        m.tube([[s * 0.055, 0.2, 0.68], [s * 0.07, 0.215, 0.56], [s * 0.15, 0.27, 0.34], [s * 0.21, 0.315, 0.1], [s * 0.25, 0.36, -0.25], [s * 0.275, 0.42, -0.55], [s * 0.29, 0.53, -0.85], [s * 0.292, 0.56, -1.0]], 0.0165, 10)
        m.tube([[s * 0.235, 0.34, -0.12], [s * 0.245, 0.2, -0.22], [s * 0.25, 0.035, -0.32], [s * 0.25, 0.016, -0.36], [s * 0.25, 0.016, -0.42], [s * 0.255, 0.05, -0.46], [s * 0.268, 0.4, -0.52]], 0.0135, 8)
        m.rod([s * 0.075, 0.22, 0.58], [s * 0.17, 0.5, 0.4], 0.009, 6)
        for z, y in ((0.06, 0.326), (-0.2, 0.355)):
            m.cyl(0.014, 0.02, (s * 0.2, y, z), seg=8)
        m.mat('plain', '#262324', 0.8).tube([[s * 0.2885, 0.505, -0.86], [s * 0.292, 0.553, -0.97], [s * 0.292, 0.565, -1.03]], 0.021, 10).mat('rust', '#86634c', 0.85, 0.2)
    m.rod([-0.25, 0.14, -0.27], [0.25, 0.14, -0.27], 0.009, 6)
    m.rod([-0.075, 0.2, 0.62], [0.075, 0.2, 0.62], 0.009, 8)
    m.push((0, 0.195, 0.62), (0, 0, 90))
    m.mat('plain', '#262625', 0.9).lathe([(0.115, -0.03), (0.15, -0.045), (0.18, -0.04), (0.193, -0.022), (0.196, 0), (0.193, 0.022), (0.18, 0.04), (0.15, 0.045), (0.115, 0.03)], 34, crease=70)
    if m.q == 0:
        for k in range(26):
            for t in (-1, 1):
                m.push(rot=(0, (k + (0.5 if t > 0 else 0)) * 360 / 26, 0)).box((0.02, 0.034, 0.008), (0, t * 0.02, 0.194), (t * 12, 0, t * 20), bevel=0.002).pop()
    m.mat('plain', '#9c8f78', 0.85, 0.05).lathe([(0.02, -0.045), (0.035, -0.045), (0.04, -0.02), (0.1, -0.012), (0.12, -0.032), (0.12, 0.032), (0.1, 0.012), (0.04, 0.02), (0.035, 0.045), (0.02, 0.045)], 28, crease=40)
    m.pop()
    m.solid((0, 0.47, 0), (0.6, 0.3, 0.8)).solid((0, 0.2, 0.62), (0.08, 0.4, 0.4))


def grill(m):
    """Kugelgrill."""
    m.mat('plain', '#17191b', 0.22, 0.1)
    m.lathe([(0, 0.55), (0.12, 0.565), (0.23, 0.64), (0.285, 0.76), (0.29, 0.775)], 24, crease=60)
    m.lathe([(0.295, 0.78), (0.28, 0.87), (0.2, 0.98), (0.08, 1.03), (0, 1.035)], 24, crease=60)
    m.mat('metal', '#b8bcbc', 0.35, 0.85)
    for i in range(3):
        a = i * math.tau / 3 + 0.5
        m.tube([[0.2 * math.cos(a), 0.62, 0.2 * math.sin(a)], [0.34 * math.cos(a), 0.0, 0.34 * math.sin(a)]], 0.012, 6)
    m.lathe([(0, 0.24), (0.2, 0.25), (0.2, 0.255), (0, 0.245)], 16)
    m.mat('wood', '#5b3b22', 0.7).tube([[-0.07, 1.075, 0], [0.07, 1.075, 0]], 0.012, 8)
    m.mat('plain', '#1c1d1e', 0.8)
    for s in (0.5, 0.5 + math.tau / 3):
        m.lathe([(0, -0.012), (0.075, -0.015), (0.075, 0.015), (0, 0.012)], 14, (0.34 * math.cos(s), 0.075, 0.34 * math.sin(s)), (0, 40, 90))
    m.solid((0, 0.8, 0), (0.5, 0.48, 0.5)).solid((0, 0.3, 0), (0.42, 0.6, 0.42))


def bicycle(m):
    """Abgestelltes Fahrrad auf dem Ständer."""
    m.push(rot=(0, 0, 0))
    m.push((0, 0, 0), (0, 0, 7))
    rw, zf, zr = 0.345, 0.54, -0.52
    for z in (zf, zr):
        m.mat('plain', '#2b2b2a', 0.9).tube([[0, rw + rw * math.sin(a), z + rw * math.cos(a)] for a in np.linspace(0, math.tau, 33)[:-1]], 0.017, 7, closed=True)
        m.mat('metal', '#c5c9c9', 0.45, 0.4).tube([[0, rw + 0.322 * math.sin(a), z + 0.322 * math.cos(a)] for a in np.linspace(0, math.tau, 29)[:-1]], 0.009, 5, closed=True)
        if m.q == 0:
            for i in range(20):
                a = i * math.tau / 20
                s = 0.02 if i % 2 else -0.02
                m.rod([s, rw + 0.02 * math.sin(a + 1), z + 0.02 * math.cos(a + 1)], [0, rw + 0.318 * math.sin(a), z + 0.318 * math.cos(a)], 0.0011, 3)
        m.cyl(0.02, 0.09, (0.045, rw, z), (0, 0, 90), 10)
        m.mat('plain', '#5f8087', 0.45).tube([[0, rw + 0.385 * math.sin(a), z + 0.385 * math.cos(a)] for a in np.linspace(0.5, 2.7, 14)], 0.02, 6)
    m.mat('plain', '#5f8087', 0.45, 0.1, tint=1)
    bb, seat, head, low = [0, 0.29, -0.08], [0, 0.8, -0.24], [0, 0.88, 0.32], [0, 0.72, 0.37]
    for a, b, r in ((bb, seat, 0.016), (seat, head, 0.016), (bb, low, 0.019), (head, low, 0.02)):
        m.rod(a, b, r, 9)
    for s in (-1, 1):
        m.rod([s * 0.045, rw, zr], [s * 0.02, 0.29, -0.1], 0.009, 6).rod([s * 0.045, rw, zr], [s * 0.015, 0.77, -0.23], 0.008, 6)
        m.tube([[s * 0.02, 0.7, 0.375], [s * 0.045, 0.6, 0.42], [s * 0.045, rw, zf]], 0.011, 7)
    m.mat('metal', '#c5c9c9', 0.45, 0.4)
    m.rod(seat, [0, 0.95, -0.285], 0.012, 8).tube([head, [0, 1.02, 0.28], [0, 1.05, 0.3]], 0.013, 8)
    m.tube([[-0.29, 1.03, 0.08], [-0.22, 1.07, 0.24], [0, 1.05, 0.31], [0.22, 1.07, 0.24], [0.29, 1.03, 0.08]], 0.011, 8)
    m.lathe([(0, -0.005), (0.085, -0.005), (0.085, 0.005), (0, 0.005)], 20, (0.055, 0.29, -0.08), (0, 0, 90))
    for s in (-1, 1):
        m.rod([s * 0.07, 0.29, -0.08], [s * 0.08, 0.29 - s * 0.14, -0.08 + s * 0.1], 0.009, 6)
        m.mat('plain', '#1d1e1f', 0.7).box((0.09, 0.02, 0.07), (s * 0.12, 0.29 - s * 0.14, -0.08 + s * 0.1), bevel=0.004)
        m.tube([[s * 0.29, 1.03, 0.08], [s * 0.305, 1.01, 0.0]], 0.016, 8).mat('metal', '#c5c9c9', 0.45, 0.4)
    m.box((0.12, 0.012, 0.36), (0, 0.78, -0.5), bevel=0.004)
    for s in (-1, 1):
        m.rod([s * 0.055, 0.78, -0.62], [s * 0.05, rw, zr], 0.006, 5)
    m.mat('plain', '#2a2522', 0.6).box((0.17, 0.06, 0.26), (0, 0.97, -0.3), bevel=0.026)
    m.mat('plain', '#f1ede0', 0.15).cyl(0.035, 0.05, (0, 0.9, 0.4), (90, 0, 0), 12)
    m.mat('plain', '#a81c18', 0.2).box((0.05, 0.03, 0.02), (0, 0.72, -0.9), bevel=0.004)
    m.pop()
    m.mat('metal', '#a5aaaa', 0.4, 0.8).rod([-0.03, 0.27, -0.15], [-0.2, 0.0, -0.2], 0.009, 6)
    m.pop()
    m.solid((0, 0.4, 0), (0.1, 0.8, 1.6)).solid((0, 0.98, -0.3), (0.17, 0.08, 0.26))


def pallets(m, n=5):
    m.mat('wood', '#a08b6e', 0.95)
    for k in range(n):
        y = k * 0.144
        m.push((0.015 * math.sin(k * 5), y, 0.012 * math.cos(k * 7)), (0, 2.5 * math.sin(k * 3), 0))
        for z in (-0.35, 0, 0.35):
            m.box((1.2, 0.022, 0.1), (0, 0.011, z))
            for x in (-0.53, 0, 0.53):
                m.box((0.145, 0.078, 0.1), (x, 0.061, z))
        for x in (-0.53, 0, 0.53):
            m.box((0.145, 0.022, 0.8), (x, 0.111, 0))
        for i in range(5):
            m.box((1.2, 0.022, 0.12), (0, 0.133, -0.34 + i * 0.17))
        m.pop()
    m.solid((0, n * 0.072, 0), (1.2, n * 0.144, 0.8), climb=True)


def round_bale(m, r=0.65, w=1.2):
    """Heu-Rundballen."""
    m.mat('soil', '#b39a5e', 1.0).lathe([(0, 0), (r - 0.06, 0), (r, 0.06), (r + 0.01, w / 2), (r, w - 0.06), (r - 0.06, w), (0, w)], 26, (-w / 2, r - 0.02, 0), (0, 0, -90), crease=40)
    rng = random.Random(3)
    m.mat('plain', '#cdb878', 1.0)
    for i in range(int(110 / (1, 3, 40)[m.q])):
        a, x = rng.random() * math.tau, rng.uniform(-w / 2 + .05, w / 2 - .05)
        m.push((0, r - 0.02, 0), (math.degrees(a), 0, 0)).box((rng.uniform(.004, .007), .004, rng.uniform(.1, .22)), (x, r + 0.006, 0), (rng.uniform(-9, 9), rng.uniform(-70, 70), 0), bevel=0).pop()
    for ry in (0, 45):
        m.push((0, r - 0.02, 0), (ry, 0, 0)).solid((0, 0, 0), (w, r * 1.6, r * 1.6)).pop()


def silage_bale(m):
    """Siloballen in Folie."""
    r, w = 0.62, 1.2
    m.mat('plain', '#bcbcbc', 0.28, tint=1).lathe([(0, 0), (r - 0.12, 0.0), (r, 0.12), (r, w - 0.12), (r - 0.12, w), (0, w)], 24, (0, 0, 0), crease=50)
    m.solid((0, w / 2, 0), (1.05, w, 1.05)).solid((0, w / 2, 0), (1.05, w, 1.05), 45)


def bird_table(m):
    """Vogelhaus auf Ständer."""
    m.mat('wood', '#8a6e4e', 0.9)
    m.box((0.07, 1.45, 0.07), (0, 0.72, 0), bevel=0.005)
    for ry in (0, 90):
        m.push(rot=(0, ry, 0)).box((0.7, 0.05, 0.06), (0, 0.03, 0)).pop()
    m.box((0.42, 0.02, 0.36), (0, 1.46, 0)).box((0.44, 0.04, 0.012), (0, 1.48, 0.18)).box((0.44, 0.04, 0.012), (0, 1.48, -0.18))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((0.025, 0.2, 0.025), (sx * 0.17, 1.56, sz * 0.14))
    for s in (-1, 1):
        m.mat('wood', '#6d553b', 0.9).box((0.5, 0.014, 0.3), (0, 1.72, s * 0.12), (s * 32, 0, 0), bevel=0.003)
    m.solid((0, 0.72, 0), (0.08, 1.44, 0.08), climb=True).solid((0, 1.47, 0), (0.44, 0.05, 0.38)).solid((0, 1.72, 0), (0.5, 0.12, 0.36))


def bird_bath(m):
    m.mat('stone', '#7f7c74', 0.95).lathe([(0, 0), (0.17, 0), (0.17, 0.05), (0.07, 0.12), (0.06, 0.5), (0.1, 0.56), (0.27, 0.62), (0.29, 0.66), (0.26, 0.665), (0.1, 0.61), (0, 0.6)], 22, crease=45)
    m.mat('plain', '#5f7f86', WATER).lathe([(0.22, 0.645), (0, 0.645)], 18)
    m.solid((0, 0.3, 0), (0.18, 0.6, 0.18)).solid((0, 0.63, 0), (0.46, 0.06, 0.46))


def stool_stump(m):
    """Hackstock mit Beil."""
    m.mat('bark', '#8c7b67', 1.0).lathe([(0.27, 0), (0.24, 0.12), (0.235, 0.46)], 18)
    m.mat('veneer', '#b8966a', 0.95).lathe([(0.235, 0.46), (0, 0.465)], 18)
    m.mat('wood', '#a67f52', 0.7).tube([[0.02, 0.5, 0.03], [0.12, 0.72, 0.28], [0.15, 0.77, 0.38]], 0.014, 8)
    m.mat('metal', '#7d8486', 0.4, 0.9).box((0.02, 0.14, 0.09), (0.02, 0.5, 0.02), (-35, 22, 0), bevel=0.004)
    m.solid((0, 0.23, 0), (0.42, 0.46, 0.42), climb=True)


def garden_hose(m):
    """Schlauchwagen."""
    m.mat('plain', '#53585a', 0.5)
    for s in (-1, 1):
        m.tube([[s * 0.2, 0, 0.12], [s * 0.2, 0.3, 0], [s * 0.2, 0.75, -0.18]], 0.012, 8)
        m.lathe([(0.0, -0.006), (0.2, -0.006), (0.2, 0.006), (0, 0.006)], 20, (s * 0.15, 0.3, 0), (0, 0, 90))
    m.tube([[-0.2, 0.75, -0.18], [0.2, 0.75, -0.18]], 0.014, 8)
    m.mat('plain', '#4f8c4a', 0.5, tint=1)
    k = (180, 90, 40)[m.q]
    m.tube([[0.13 * math.sin(i * 7 * math.pi / k), 0.3 + (0.12 + 0.035 * i / k) * math.sin(i * 26 * math.tau / k / 2), (0.12 + 0.035 * i / k) * math.cos(i * 26 * math.tau / k / 2)] for i in range(k)], 0.009, 6)
    m.tube([[0.05, 0.16, 0.08], [0.08, 0.03, 0.25], [0.2, 0.009, 0.5], [0.05, 0.009, 0.75], [-0.25, 0.009, 0.7], [-0.4, 0.009, 0.95]], 0.009, 6)
    m.solid((0, 0.3, 0), (0.4, 0.45, 0.4))


MODELS = {
    'fussmatte': doormat, 'zinkeimer': zinc_pail, 'zinkeimer-liegend': lambda m: zinc_pail(m, True),
    'tonne': wheelie_bin, 'tonne-farbig': lambda m: wheelie_bin(m, colored=True), 'tonne-voll': lambda m: wheelie_bin(m, full=True), 'tonne-gross': paper_bin, 'briefkasten': letterbox, 'trampolin': trampoline, 'schaukel': swing,
    'sandkasten': sandbox, 'rutsche': slide, 'waeschespinne': clothes_dryer, 'schirm': parasol,
    'schirm-zu': lambda m: parasol(m, True), 'liege': lounger, 'gartenbank': garden_bench, 'tisch': metal_table, 'stuhl': metal_chair,
    'hochbeet': raised_bed, 'kuebel': flower_tub,
    'kuebel-grau': lambda m: flower_tub(m, 0.22, 0.42, '#5a5e61', 'plain', '#5f8440', 0, 0.62, 5),
    'topf-klein': lambda m: flower_tub(m, 0.13, 0.2, '#b06a4a', 'plain', '#87994a', 3, 0.24, 8), 'trog': trough,
    'gewaechshaus': greenhouse, 'komposter': composter, 'holzstapel': wood_stack,
    'holzstapel-kurz': lambda m: wood_stack(m, 1.4, 1.1), 'regentonne': rain_barrel, 'giesskanne-gruen': green_can, 'wassertank': ibc_tank, 'pool': pool, 'pool-blass': lambda m: pool(m, lining='#c3cccd', shallow='#9fc4c6', deep='#52888f'),
    'schubkarre': wheelbarrow, 'grill': grill, 'fahrrad': bicycle, 'fahrrad-lehnt': bicycle_leaning, 'erde': spilled_soil, 'paletten': pallets, 'heuballen': round_bale,
    'siloballen': silage_bale, 'vogelhaus': bird_table, 'vogeltraenke': bird_bath, 'hackstock': stool_stump, 'schlauchwagen': garden_hose,
}
