"""Siedlung in Block 10: Whirlpool, Badetonne, Motorrad, Wippe, Hühnerstall, eingefasste Becken."""
import math
import random
import numpy as np
from kit import WATER


def disc(m, r, y, color, rough, rim=None):
    """Runde Fläche mit Verlauf vom Rand zur Mitte"""
    rings, seg = ((6, 40), (3, 24), (1, 14))[m.q]
    from kit import srgb
    P, C, I = [[0, y, 0]], [srgb(color)], []
    edge = np.array(srgb(rim or color))
    for i in range(1, rings + 1):
        t = i / rings
        for k in range(seg):
            a = math.tau * k / seg
            P.append([r * t * math.sin(a), y, r * t * math.cos(a)])
            C.append(np.array(srgb(color)) * (1 - t ** 3) + edge * t ** 3)
    for k in range(seg):
        I.append([0, 1 + k, 1 + (k + 1) % seg])
        for i in range(rings - 1):
            a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
            I += [[a, a + seg, b + seg], [a, b + seg, b]]
    m.mat('plain', '#ffffff', rough).add(P, np.tile([0.0, 1.0, 0.0], (len(P), 1)), np.array(P)[:, [0, 2]], np.array(I).reshape(-1))
    m.parts['kit'][-1][3][:] = np.array(C)


def whirlpool(m, covered=False):
    """Runder Whirlpool mit senkrechter Holzverkleidung, heller Wanne und Trittstufe"""
    r, h, rng = 1.0, 0.9, random.Random(8)
    n = 44 if m.q == 0 else 22 if m.q == 1 else 12
    for i in range(n):
        m.mat('wood', rng.choice(('#7b5f47', '#6f543f', '#856850')), 0.75)
        m.push(rot=(0, i * 360 / n, 0)).box((math.tau * r / n - 0.008, h - 0.14, 0.022), (0, (h - 0.1) / 2 + 0.02, r - 0.03), bevel=0.003).pop()
    m.mat('plain', '#2b2826', 0.8).lathe([(r - 0.05, 0), (r - 0.05, h - 0.08)], 40)
    # Wanne: breiter runder Rand, innen eine Sitzstufe
    m.mat('plain', '#e3e2dc', 0.22).lathe([(r - 0.05, h - 0.1), (r + 0.02, h - 0.08), (r + 0.03, h - 0.03), (r - 0.01, h), (r - 0.14, h - 0.005), (r - 0.2, h - 0.05), (r - 0.23, h - 0.25)], 48, crease=70)
    if covered:
        m.mat('fabric', '#4d443d', 0.7, tint=1).lathe([(r + 0.02, h - 0.02), (r + 0.025, h + 0.05), (r - 0.02, h + 0.085), (0.02, h + 0.11), (0, h + 0.11)], 44, crease=60)
        m.mat('fabric', '#39322d', 0.7).box((2 * r, 0.012, 0.03), (0, h + 0.107, 0), bevel=0)
        for a in (40, 140, 220, 320):
            m.push(rot=(0, a, 0)).box((0.04, 0.22, 0.008), (0, h - 0.06, r + 0.032), bevel=0).pop()
        m.solid((0, (h + 0.1) / 2, 0), (1.7, h + 0.1, 1.7), climb=True)
    else:
        disc(m, r - 0.215, h - 0.13, '#3f9fae', WATER, '#a6dcdd')
        for i in range(8 if m.q == 0 else 0):
            a = i * math.tau / 8 + 0.2
            m.mat('metal', '#c9cecf', 0.25, 0.9).cyl(0.022, 0.006, ((r - 0.215) * math.sin(a), h - 0.09, (r - 0.215) * math.cos(a)), (0, 0, 0), 10)
        for a in (30, 150, 270):
            m.mat('plain', '#5b6468', 0.5).push(rot=(0, a, 0)).box((0.28, 0.05, 0.1), (0, h - 0.01, r - 0.12), bevel=0.02).pop()
        m.solid((0, (h - 0.22) / 2, 0), (1.7, h - 0.22, 1.7))
        for a in range(8):
            m.push(rot=(0, a * 45, 0)).solid((0, h / 2, r - 0.09), (0.8, h, 0.2), climb=True).pop()
    for i, (y, z) in enumerate(((0.2, r + 0.42), (0.4, r + 0.16))):
        m.mat('wood', '#7b5f47', 0.8).box((0.7, 0.035, 0.27), (0, y, z), bevel=0.005)
        for s in (-1, 1):
            m.box((0.035, y, 0.24), (s * 0.31, y / 2, z), bevel=0.004)
        m.solid((0, y / 2, z), (0.7, y, 0.27), climb=True)


def tub(m):
    """Badetonne aus Dauben mit Stahlreifen, Außenofen, Leiter und zweiteiligem Deckel"""
    r, h, rng = 0.92, 0.98, random.Random(5)
    n = 40 if m.q == 0 else 20 if m.q == 1 else 12
    for i in range(n):
        m.mat('wood', rng.choice(('#6a5140', '#5d4738', '#75594a', '#634d3e')), 0.82)
        m.push(rot=(0, i * 360 / n, 0)).box((math.tau * r / n - 0.003, h, 0.045), (0, h / 2, r - 0.02), bevel=0.004).pop()
    for y in (0.16, 0.52, 0.86):
        m.mat('metal', '#8d9394', 0.4, 0.8).lathe([(r + 0.004, y - 0.018), (r + 0.012, y - 0.016), (r + 0.012, y + 0.016), (r + 0.004, y + 0.018)], 40)
    for s in (-1, 1):
        # Deckelhälften aus Brettern
        k = 6 if m.q < 2 else 1
        for i in range(k):
            x0, x1 = i * r / k, (i + 1) * r / k
            half = math.sqrt(max(r * r - ((x0 + x1) / 2) ** 2, 0.02))
            m.mat('wood', rng.choice(('#7c6350', '#705846', '#866c58')), 0.8).box((r / k - 0.005, 0.028, 2 * half), (s * (x0 + x1) / 2, h + 0.016, 0), bevel=0.003, grain=2)
        for z in (-0.4, 0.4):
            m.box((r * 0.8, 0.03, 0.07), (s * r * 0.44, h + 0.045, z), bevel=0.004)
        m.mat('metal', '#3a3d3f', 0.5, 0.6).tube([[s * 0.1, h + 0.03, -0.12], [s * 0.1, h + 0.075, -0.1], [s * 0.1, h + 0.075, 0.1], [s * 0.1, h + 0.03, 0.12]], 0.009, 6)
    m.mat('metal', '#54585a', 0.55, 0.6).box((0.42, 0.5, 0.36), (0, 0.33, -r - 0.24), bevel=0.02).box((0.3, 0.24, 0.02), (0, 0.32, -r - 0.43), bevel=0.008)
    m.mat('metal', '#9da3a4', 0.35, 0.85).cyl(0.065, 1.75, (0, 0.56, -r - 0.24), seg=16).lathe([(0.12, 2.33), (0.02, 2.42), (0, 2.42)], 16)
    for s in (-1, 1):
        m.mat('wood', '#6a5140', 0.8).box((0.045, 1.05, 0.09), (s * 0.24, 0.5, r + 0.2), (-14, 0, 0), bevel=0.005)
    for i in range(3):
        m.box((0.46, 0.035, 0.14), (0, 0.24 + i * 0.27, r + 0.27 - i * 0.068), bevel=0.005)
    m.solid((0, (h + 0.03) / 2, 0), (1.55, h + 0.03, 1.55), climb=True).solid((0, 0.3, -r - 0.24), (0.42, 0.6, 0.36), climb=True).solid((0, 1.4, -r - 0.24), (0.14, 1.7, 0.14)).solid((0, 0.35, r + 0.22), (0.5, 0.7, 0.22), climb=True)


def motorbike(m):
    """Straßenmotorrad auf dem Seitenständer, Vorderrad auf +z. Tank und Seitendeckel sind einfärbbar."""
    R, zf, zr = 0.315, 0.74, -0.7
    m.push((0, 0, 0), (0, 0, 8))
    seg = 40 if m.q == 0 else 20
    for z, w in ((zf, 0.055), (zr, 0.078)):
        m.push((0, R, z), (0, 0, -90))
        m.mat('plain', '#1a1b1c', 0.88).lathe([(0.225, -w * 0.8), (0.27, -w), (R - 0.015, -w * 0.72), (R, -w * 0.25), (R, w * 0.25), (R - 0.015, w * 0.72), (0.27, w), (0.225, w * 0.8)], seg, crease=70)
        m.mat('metal', '#2a2c2e', 0.4, 0.6).lathe([(0.2, -w * 0.5), (0.226, -w * 0.82), (0.232, -w * 0.82), (0.232, w * 0.82), (0.226, w * 0.82), (0.2, w * 0.5), (0.2, -w * 0.5)], seg, crease=30)
        m.lathe([(0, -0.07), (0.045, -0.07), (0.045, 0.07), (0, 0.07)], 14)
        m.pop()
        if m.q < 2:
            for i in range(10):
                a = i * math.tau / 5 + (0.13 if i >= 5 else -0.13)
                m.mat('metal', '#2a2c2e', 0.4, 0.6).rod([0, R + 0.04 * math.sin(a), z + 0.04 * math.cos(a)], [0, R + 0.208 * math.sin(a * 0.2 * 5), z + 0.208 * math.cos(a)], 0.0125, 6)
    # Bremsscheiben
    for s, z, r in ((1, zf, 0.15), (-1, zf, 0.15), (1, zr, 0.11)):
        m.mat('metal', '#b9bebf', 0.3, 0.9).lathe([(r * 0.66, -0.003), (r, -0.003), (r, 0.003), (r * 0.66, 0.003), (r * 0.66, -0.003)], 28, (s * 0.075, R, z), (0, 0, 90))
        m.mat('plain', '#26282a', 0.5).box((0.03, 0.09, 0.055), (s * 0.082, R + 0.09, z - 0.1), (20, 0, 0), bevel=0.01)
    # Gabel mit Standrohren, Brücken und Lenker
    for s in (-1, 1):
        m.mat('metal', '#c8cdce', 0.2, 0.9).rod([s * 0.1, 0.55, 0.65], [s * 0.1, 0.93, 0.5], 0.019, 10)
        m.mat('metal', '#3a3d3f', 0.4, 0.6).rod([s * 0.1, R, zf], [s * 0.1, 0.62, 0.625], 0.027, 10)
        m.mat('plain', '#1d1e1f', 0.7).tube([[s * 0.28, 1.03, 0.4], [s * 0.4, 1.015, 0.34]], 0.018, 8)
        m.mat('metal', '#3a3d3f', 0.4, 0.6).rod([s * 0.24, 1.035, 0.44], [s * 0.4, 1.03, 0.4], 0.005, 5).rod([s * 0.24, 1.03, 0.42], [s * 0.27, 1.17, 0.42], 0.005, 5)
        m.mat('plain', '#1d1e1f', 0.35).push((s * 0.28, 1.2, 0.42), (8, 0, 0)).lathe([(0, 0.02), (0.055, 0.012), (0.06, -0.004), (0, -0.004)], 16, rot=(90, 0, 0)).pop()
        m.mat('plain', '#d9761f', 0.25).ball(0.024, (s * 0.17, 0.85, 0.6), 10).ball(0.024, (s * 0.14, 0.72, -0.83), 10)
        m.mat('metal', '#3a3d3f', 0.4, 0.6).rod([s * 0.1, 0.86, 0.55], [s * 0.17, 0.85, 0.6], 0.007, 5).rod([s * 0.04, 0.73, -0.8], [s * 0.14, 0.72, -0.83], 0.007, 5)
    for y, z in ((0.76, 0.565), (0.92, 0.5)):
        m.mat('metal', '#3a3d3f', 0.4, 0.6).box((0.26, 0.035, 0.07), (0, y, z), (22, 0, 0), bevel=0.01)
    m.tube([[-0.29, 1.03, 0.4], [-0.16, 1.03, 0.46], [-0.08, 0.98, 0.49], [0.08, 0.98, 0.49], [0.16, 1.03, 0.46], [0.29, 1.03, 0.4]], 0.0125, 8)
    # Scheinwerfer und Instrumente
    m.mat('plain', '#1d1f21', 0.3).push((0, 0.84, 0.6), (90, 0, 0)).lathe([(0, -0.13), (0.06, -0.11), (0.092, -0.03), (0.098, 0.03), (0.09, 0.036)], 26, crease=60).mat('plain', '#e9efef', 0.06).lathe([(0.09, 0.034), (0.05, 0.046), (0, 0.05)], 26, crease=80).pop()
    m.mat('plain', '#1d1f21', 0.3).cyl(0.045, 0.05, (0, 0.975, 0.54), (30, 0, 0), 18)
    # Kotflügel
    for z, w, a0, a1, n in ((zf, 0.075, 1.0, 2.75, 12), (zr, 0.095, 1.35, 2.9, 10)):
        arc = [[0, R + (R + 0.03) * math.sin(a), z + (R + 0.03) * math.cos(a)] for a in np.linspace(a0, a1, n)]
        for p, q in zip(arc, arc[1:]):
            mid, L = np.mean([p, q], 0), math.dist(p, q)
            m.mat('plain', '#202224', 0.35).box((w * 2, 0.012, L * 1.12), mid, (-math.degrees(math.atan2(q[1] - p[1], q[2] - p[2])), 0, 0), bevel=0.005)
    # Rahmen
    m.mat('plain', '#202224', 0.4, 0.2)
    for s in (-1, 1):
        m.tube([[s * 0.03, 0.86, 0.47], [s * 0.12, 0.76, 0.25], [s * 0.14, 0.68, -0.08], [s * 0.12, 0.42, -0.2], [s * 0.11, 0.27, -0.18]], 0.018, 8)
        m.tube([[s * 0.03, 0.78, 0.5], [s * 0.09, 0.5, 0.4], [s * 0.11, 0.24, 0.24], [s * 0.11, 0.23, -0.15]], 0.014, 7)
        m.tube([[s * 0.13, 0.66, -0.1], [s * 0.1, 0.74, -0.45], [s * 0.07, 0.76, -0.72]], 0.013, 7)
        m.box((0.035, 0.06, 0.56), (s * 0.105, 0.33, -0.43), (3, 0, 0), bevel=0.012)
        m.rod([s * 0.13, 0.36, -0.55], [s * 0.115, 0.72, -0.4], 0.013, 7)
        m.mat('metal', '#a8adae', 0.3, 0.85).tube([[s * 0.15 + 0.03 * s * math.cos(t), 0.4 + t * 0.0055, -0.535 + t * 0.0022 + 0.028 * math.sin(t)] for t in np.linspace(0, math.tau * 7, 60 if m.q == 0 else 16)], 0.006, 5).mat('plain', '#202224', 0.4, 0.2)
    # Motor mit gerippten Zylindern
    m.mat('metal', '#6c7173', 0.45, 0.7).box((0.32, 0.22, 0.36), (0, 0.34, 0.03), bevel=0.03).box((0.25, 0.12, 0.2), (0, 0.42, -0.14), bevel=0.03)
    for s in (-1, 1):
        m.mat('metal', '#8f9496', 0.35, 0.8).cyl(0.092, 0.035, (s * 0.16, 0.34, 0.05), (0, 0, -90 * s), 24, bevel=0.012).cyl(0.06, 0.03, (s * 0.16, 0.33, -0.12), (0, 0, -90 * s), 20, bevel=0.01)
    m.push((0, 0.45, 0.12), (18, 0, 0))
    for i in range(9 if m.q == 0 else 4 if m.q == 1 else 1):
        k = (9, 4, 1)[m.q]
        m.mat('metal', '#5d6163', 0.5, 0.7).box((0.3, 0.012 if m.q == 0 else 0.03 if m.q == 1 else 0.19, 0.19), (0, 0.01 + (i + 0.5) * 0.2 / k, 0), bevel=0.003)
    m.box((0.26, 0.2, 0.15), (0, 0.1, 0), bevel=0.01).mat('metal', '#8f9496', 0.35, 0.8).box((0.29, 0.07, 0.2), (0, 0.235, 0), bevel=0.02).pop()
    # Krümmer und Schalldämpfer
    for x in (-0.09, 0.09):
        m.mat('metal', '#b9a98f', 0.25, 0.9).tube([[x, 0.56, 0.24], [x, 0.53, 0.33], [x, 0.4, 0.37], [x, 0.25, 0.3], [x * 0.8 + 0.03, 0.18, 0.15], [0.09, 0.17, -0.1], [0.15, 0.2, -0.35]], 0.021, 9)
    m.mat('metal', '#c3c8c9', 0.22, 0.9).push((0.17, 0.215, -0.38), (-97, 0, 0)).lathe([(0.022, -0.05), (0.052, 0.02), (0.055, 0.42), (0.04, 0.46), (0.025, 0.46), (0.025, 0.4)], 20, crease=40).pop()
    # Tank, Sitzbank, Heck
    m.push((0, 0.8, 0.0), (90, 0, 0)).mat('plain', '#bcbcbc', 0.2, 0.1, tint=1)
    m.loft([(-0.13, 0.085, 0.05, 0.045), (-0.06, 0.115, 0.085, 0.07), (0.08, 0.15, 0.115, 0.09), (0.24, 0.155, 0.12, 0.095), (0.33, 0.125, 0.1, 0.08), (0.385, 0.07, 0.06, 0.05)], crease=80).pop()
    m.mat('metal', '#c8cdce', 0.2, 0.9).cyl(0.035, 0.012, (0, 0.915, 0.17), seg=18)
    m.mat('fabric', '#1c1b1b', 0.6).push((0, 0.8, -0.1), (90, 0, 0)).loft([(-0.58, 0.05, 0.02, 0.02), (-0.52, 0.09, 0.035, 0.03), (-0.3, 0.12, 0.04, 0.035), (-0.05, 0.125, 0.045, 0.04), (0.02, 0.1, 0.04, 0.035)], crease=80).pop()
    for s in (-1, 1):
        m.mat('plain', '#bcbcbc', 0.2, 0.1, tint=1).box((0.02, 0.14, 0.24), (s * 0.125, 0.63, -0.2), (0, 0, 0), bevel=0.009)
    m.mat('plain', '#a3150f', 0.15).box((0.15, 0.05, 0.03), (0, 0.76, -0.76), bevel=0.01)
    m.mat('plain', '#d8d8d2', 0.5).box((0.18, 0.2, 0.004), (0, 0.6, -0.86), (-18, 0, 0), bevel=0)
    m.mat('plain', '#1d1e1f', 0.7)
    for s in (-1, 1):
        m.box((0.13, 0.02, 0.03), (s * 0.22, 0.3, -0.12), bevel=0.006)
    m.pop()
    m.mat('metal', '#3a3d3f', 0.5, 0.6).rod([-0.14, 0.24, -0.1], [-0.29, 0.005, -0.02], 0.011, 7).box((0.06, 0.008, 0.05), (-0.29, 0.006, -0.02), bevel=0.002)
    m.solid((0.0, 0.42, 0), (0.3, 0.84, 2.0), climb=True).solid((-0.13, 0.96, 0.4), (0.7, 0.2, 0.2))


def seesaw(m):
    """Wippe aus einem Rundholz mit zwei Sitzen und Griffen, Längsachse x, ein Ende liegt unten"""
    m.mat('metal', '#53585a', 0.5, 0.6)
    for z in (-0.13, 0.13):
        m.rod([-0.2, 0, z], [0, 0.5, z], 0.024, 9).rod([0.2, 0, z], [0, 0.5, z], 0.024, 9)
    m.rod([0, 0.48, -0.18], [0, 0.48, 0.18], 0.022, 10)
    m.push((0, 0.53, 0), (0, 0, 13))
    m.mat('wood', '#a98a61', 0.75).cyl(0.075, 2.9, (-1.45, 0, 0), (0, 0, -90), 16, bevel=0.01)
    for s in (-1, 1):
        m.mat('plain', '#b5341f' if s > 0 else '#2f63a0', 0.45).box((0.34, 0.035, 0.26), (s * 1.24, 0.095, 0), bevel=0.016)
        m.mat('metal', '#a9aeb0', 0.35, 0.8).tube([[s * 0.98, 0.05, -0.0], [s * 0.96, 0.3, 0.0]], 0.014, 8).tube([[s * 0.96, 0.3, -0.16], [s * 0.96, 0.3, 0.16]], 0.014, 8)
        m.mat('plain', '#1d1e1f', 0.9).cyl(0.1, 0.09, (s * 1.32, -0.15, -0.045), (90, 0, 0), 14)
    m.pop()
    for i in range(6):
        x = -1.25 + i * 0.5
        m.solid((x, 0.55 + math.tan(math.radians(13)) * x, 0), (0.5, 0.2, 0.2), climb=True)


def henhouse(m):
    """Kleiner Hühnerstall auf Beinen mit Leiter und Auslauf aus Draht, Längsachse x"""
    rng = random.Random(3)
    m.push((-0.62, 0, 0))
    for x in (-0.48, 0.48):
        for z in (-0.42, 0.42):
            m.mat('wood', '#8a6d4d', 0.85).box((0.06, 1.35, 0.06), (x, 0.675, z), bevel=0.004)
    for i in range(7 if m.q < 2 else 1):
        k, y = (0.12, 0.5 + i * 0.12) if m.q < 2 else (0.84, 0.86)
        for z in (-0.44, 0.44):
            m.mat('wood', rng.choice(('#9b7a55', '#8f6f4c', '#a5845e')), 0.85).box((1.0, k - 0.006, 0.02), (0, y, z), bevel=0.003)
        for x in (-0.5, 0.5):
            m.box((0.02, k - 0.006, 0.88), (x, y, 0), bevel=0.003)
    m.mat('plain', '#17130f', 1).box((0.012, 0.36, 0.26), (0.512, 0.66, 0.16), bevel=0)
    m.mat('wood', '#c9b38f', 0.8).box((0.03, 0.42, 0.03), (0.515, 0.67, 0.015), bevel=0.003).box((0.03, 0.42, 0.03), (0.515, 0.67, 0.305), bevel=0.003)
    for s in (-1, 1):
        m.mat('fabric', '#5a2f27', 0.95).box((1.24, 0.03, 0.66), (0, 1.47, s * 0.27), (s * 24, 0, 0), bevel=0.004)
        m.mat('wood', '#c9b38f', 0.8).box((0.03, 0.07, 0.66), (0.62, 1.45, s * 0.27), (s * 24, 0, 0), bevel=0.003)
    for x in (-0.49, 0.49):
        m.mat('wood', '#8f6f4c', 0.85).extrude([(-0.44, 0), (0.44, 0), (0, 0.22)], 0.02, (x, 1.33, 0), (0, 90, 0))
    m.pop()
    m.mat('wood', '#8a6d4d', 0.85).box((0.72, 0.02, 0.18), (0.2, 0.24, 0.16), (0, 0, -40), bevel=0.003)
    for i in range(6 if m.q == 0 else 0):
        t = i / 5 - 0.5
        m.box((0.02, 0.02, 0.18), (0.2 + t * 0.5, 0.255 - t * 0.42, 0.16), (0, 0, -40), bevel=0.002)
    # Auslauf
    for x in (-0.1, 0.55, 1.2):
        for z in (-0.44, 0.44):
            m.mat('wood', '#8f7353', 0.85).box((0.045, 0.82, 0.045), (x, 0.41, z), bevel=0.003)
    for z in (-0.44, 0.44):
        for y in (0.04, 0.8):
            m.box((1.32, 0.04, 0.045), (0.55, y, z), bevel=0.003)
        m.mat('rodmesh', '#9aa09f', 0.45, 0.6, 0.9).quad([[-0.1, 0, z], [1.2, 0, z], [1.2, 0.82, z], [-0.1, 0.82, z]], [0, 0, 3.2, 2.0], 'veil').mat('wood', '#8f7353', 0.85)
    for y in (0.04, 0.8):
        m.box((0.045, 0.04, 0.88), (1.2, y, 0), bevel=0.003)
    m.mat('rodmesh', '#9aa09f', 0.45, 0.6, 0.9).quad([[1.2, 0, -0.44], [1.2, 0, 0.44], [1.2, 0.82, 0.44], [1.2, 0.82, -0.44]], [0, 0, 2.2, 2.0], 'veil').quad([[-0.1, 0.82, -0.44], [1.2, 0.82, -0.44], [1.2, 0.82, 0.44], [-0.1, 0.82, 0.44]], [0, 0, 3.2, 2.2], 'veil')
    m.solid((-0.62, 1.0, 0), (1.1, 1.3, 0.95), climb=True).solid((0.55, 0.42, 0), (1.35, 0.84, 0.95), climb=True)


def curbed(m, l=4.0, w=2.6, h=0.6, covered=True):
    """Aufgemauertes Becken mit heller Abdeckplatte, mit gespannter Plane oder dunklem Wasser. Länge auf x."""
    rng = random.Random(int(l * 10))
    m.mat('plaster', '#c9c4b8', 0.9)
    t, X, Z = 0.24, l / 2, w / 2
    for s in (-1, 1):
        m.box((l, h - 0.05, t), (0, (h - 0.05) / 2, s * (Z - t / 2)), bevel=0.01).box((t, h - 0.05, w - 2 * t), (s * (X - t / 2), (h - 0.05) / 2, 0), bevel=0.01)
    n = lambda a: max(1, round(a / 0.5)) if m.q < 2 else 1
    slab = lambda: m.mat('concrete', rng.choice(('#e2ded2', '#d8d3c5', '#e8e5da')), 0.75)
    for s in (-1, 1):
        for i in range(n(l)):
            slab().box((l / n(l) - 0.005, 0.05, t + 0.08), ((i + 0.5) * l / n(l) - X, h - 0.025, s * (Z - t / 2)), bevel=0.008)
        for i in range(n(w - 2 * t)):
            a = (w - 2 * t) / n(w - 2 * t)
            slab().box((t + 0.08, 0.05, a - 0.09 if i in (0, n(w - 2 * t) - 1) else a - 0.005), (s * (X - t / 2), h - 0.025, (i + 0.5) * a - Z + t), bevel=0.008)
    if covered:
        k = (24, 8, 1)[m.q]
        gx, gz = np.meshgrid(np.linspace(-0.5, 0.5, k + 1), np.linspace(-0.5, 0.5, k + 1), indexing='ij')
        sag = 0.05 * (1 - (2 * gx) ** 4) * (1 - (2 * gz) ** 4)
        y = h + 0.012 - sag + 0.006 * np.sin(gx * 22 + gz * 5) * (1 - abs(2 * gx))
        L, W = l - 0.5, w - 0.5
        nx, nz = -np.gradient(y, axis=0) * k / L if k > 1 else y * 0, -np.gradient(y, axis=1) * k / W if k > 1 else y * 0
        i, j = np.meshgrid(range(k), range(k), indexing='ij')
        a = (i * (k + 1) + j).ravel()
        idx = np.stack([a, a + 1, a + k + 2, a, a + k + 2, a + k + 1], 1).ravel()
        m.mat('fabric', '#7d8285', 0.55, tint=1).add(np.stack([gx * L, y, gz * W], 2).reshape(-1, 3), np.stack([nx, np.ones_like(nx), nz], 2).reshape(-1, 3), np.stack([gx * L, gz * W], 2).reshape(-1, 2), idx)
        for s in (-1, 1):
            m.mat('metal', '#a8adae', 0.35, 0.85).box((L, 0.02, 0.035), (0, h + 0.014, s * W / 2), bevel=0.004).box((0.035, 0.02, W), (s * L / 2, h + 0.014, 0), bevel=0.004)
        m.solid((0, h / 2, 0), (l, h, w), climb=True)
        return
    m.mat('plain', '#ffffff', WATER)
    m.quad([[-X + t, h - 0.14, Z - t], [X - t, h - 0.14, Z - t], [X - t, h - 0.14, -Z + t], [-X + t, h - 0.14, -Z + t]])
    m.parts['kit'][-1][3][:] = (0.012, 0.03, 0.026)
    m.solid((0, (h - 0.3) / 2, 0), (l - 2 * t, h - 0.3, w - 2 * t))
    for s in (-1, 1):
        m.solid((0, h / 2, s * (Z - t / 2)), (l, h, t), climb=True).solid((s * (X - t / 2), h / 2, 0), (t, h, w - 2 * t), climb=True)


def round_basin(m):
    """Rundes Becken mit Betonrand und grauer Abdeckung"""
    r, h = 1.85, 0.6
    m.mat('concrete', '#bdb8ab', 0.88).lathe([(r, 0), (r, h - 0.02), (r - 0.02, h), (r - 0.2, h), (r - 0.21, h - 0.06)], 52)
    m.mat('fabric', '#8a8f91', 0.6, tint=1).lathe([(r - 0.17, h - 0.03), (r - 0.19, h + 0.02), (r * 0.5, h + 0.075), (0.02, h + 0.1), (0, h + 0.1)], 44, crease=70)
    m.mat('plain', '#5b6064', 0.6).lathe([(r - 0.18, h + 0.004), (r - 0.165, h + 0.014), (r - 0.18, h + 0.024)], 44)
    for a in (0, 30, 60):
        m.solid((0, h / 2, 0), (r * 1.72, h, r * 1.0), ry=a * 1.0, climb=True).solid((0, h / 2, 0), (r * 1.0, h, r * 1.72), ry=a * 1.0, climb=True)


MODELS = {
    'whirlpool': whirlpool, 'whirlpool-zu': lambda m: whirlpool(m, True), 'badetonne': tub, 'motorrad': motorbike,
    'wippe': seesaw, 'huehnerstall': henhouse, 'becken-hoch': curbed, 'becken-quadrat': lambda m: curbed(m, 2.9, 2.9, 0.55, False), 'becken-rund': round_basin,
}
