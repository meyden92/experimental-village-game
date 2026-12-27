"""Rund um Rathaus und St. Ludwig in Block 8: Gehege mit Schafen und Gänsen, Brunnen, Becken, alter Laster, Lagerplatz."""
import math
import random
import numpy as np
from yardworks import heap
from yardfleet import DARK, GLASS, TINT, flatbed, frame, side, wheel


# Tiere -------------------------------------------------------------------------
def skin(m, path, seg=18, lump=0.0, freq=9, seed=1, sag=1.0):
    """Runder Körper entlang von (x, y, z, halbe Breite, halbe Höhe); lump wellt die Oberfläche wie Wolle"""
    p = np.array(path, float)
    k = ((9 if lump else 6), 3, 2)[m.q]
    t = np.linspace(0, len(p) - 1, (len(p) - 1) * k + 1)
    i = np.clip(t.astype(int), 0, len(p) - 2)
    f = (t - i)[:, None]
    a, b, c, d = p[np.maximum(i - 1, 0)], p[i], p[i + 1], p[np.minimum(i + 2, len(p) - 1)]
    q = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - 3 * c + d - a) * f ** 3)
    q[:, 3:] = np.maximum(q[:, 3:], 0.001)
    seg = max(6, int(seg / (1, 1.6, 2.4)[m.q]))
    n = len(q)
    tang = np.gradient(q[:, :3], axis=0)
    tang /= np.linalg.norm(tang, axis=1, keepdims=True)
    # feste Querachse, damit sich die Haut an senkrechten Stellen (Hals) nicht umstülpt
    ref = np.array([0, 0, 1.0] if np.ptp(p[:, 0]) > np.ptp(p[:, 2]) and np.ptp(p[:, 0]) > np.ptp(p[:, 1]) else [1.0, 0, 0])
    right = ref - tang * (tang @ ref)[:, None]
    right /= np.maximum(np.linalg.norm(right, axis=1, keepdims=True), 1e-6)
    up = np.cross(tang, right)
    ang = np.linspace(0, 2 * math.pi, seg + 1)
    P = q[:, None, :3] + right[:, None] * (np.cos(ang)[None, :, None] * q[:, None, 3:4]) + up[:, None] * (np.sin(ang)[None, :, None] * q[:, None, 4:5] * np.where(np.sin(ang) < 0, sag, 1)[None, :, None])
    if lump:
        r = np.random.default_rng(seed)
        w, ph = r.normal(size=(12, 3)) * freq, r.uniform(0, 6.3, 12)
        # Locken: runde Kuppen mit scharfen Tälern dazwischen
        h = (np.abs(np.sin(P @ w.T + ph)).mean(-1) - 0.62) * 5 * lump
        mid = q[:, None, :3]
        out = P - mid
        P = P + out / np.maximum(np.linalg.norm(out, axis=2, keepdims=True), 1e-6) * h[..., None]
        P[:, -1] = P[:, 0]
    P[..., 1] = np.maximum(P[..., 1], 0.004)
    du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1)
    dv[:, 0] = dv[:, -1] = (P[:, 1] - P[:, -2]) / 2
    N = np.cross(dv, du)
    if (N * (P - q[:, None, :3])).sum() < 0:
        N = -N
    ln = np.linalg.norm(N, axis=2, keepdims=True)
    N = np.where(ln > 1e-9, N / np.maximum(ln, 1e-9), P - q[:, None, :3])
    I = []
    w1 = seg + 1
    for r0 in range(n - 1):
        for s in range(seg):
            a0, b0, c0, d0 = r0 * w1 + s, r0 * w1 + s + 1, (r0 + 1) * w1 + s, (r0 + 1) * w1 + s + 1
            I += [a0, b0, d0, a0, d0, c0]
    P, N = P.reshape(-1, 3), N.reshape(-1, 3)
    t0 = np.array(I).reshape(-1, 3)
    face = np.cross(P[t0[:, 1]] - P[t0[:, 0]], P[t0[:, 2]] - P[t0[:, 0]])
    if (face * N[t0[:, 0]]).sum() < 0:
        t0 = t0[:, ::-1]
    uv = np.stack([np.repeat(np.arange(n), w1) * 0.03, np.tile(np.arange(w1), n) * 0.04], 1)
    m.add(P, N, uv, t0)
    if lump:
        shade = np.clip(0.86 + h.reshape(-1) / lump * 0.16, 0.5, 1.12) * np.clip(0.62 + P[:, 1] * 1.3, 0.6, 1)
        m.parts['kit'][-1][3][:] *= shade[:, None] ** 1.3


FLEECE, FACE = '#cfc6b0', '#d9cfbd'


def sheep(m, dark=False, seed=1):
    """Liegendes Schaf, Kopf nach +z: Wolle, untergeschlagene Beine, waagrechte Ohren"""
    face = '#2b2622' if dark else FACE
    m.mat('fabric', FLEECE, 1)
    skin(m, [(0, 0.3, -0.53, 0.02, 0.02), (0, 0.29, -0.5, 0.17, 0.17), (0, 0.29, -0.36, 0.28, 0.27), (0, 0.29, -0.08, 0.33, 0.3), (0, 0.3, 0.18, 0.29, 0.28), (0, 0.36, 0.34, 0.21, 0.23), (0, 0.45, 0.44, 0.14, 0.15), (0, 0.49, 0.48, 0.03, 0.03)], 44, 0.02, 17, seed)
    skin(m, [(0, 0.42, 0.33, 0.12, 0.12), (0, 0.52, 0.42, 0.115, 0.12), (0, 0.63, 0.47, 0.1, 0.1), (0, 0.7, 0.48, 0.07, 0.06), (0, 0.73, 0.47, 0.01, 0.01)], 26, 0.013, 20, seed + 5)
    skin(m, [(0.02, 0.36, -0.5, 0.05, 0.05), (0.04, 0.22, -0.57, 0.05, 0.05), (0.05, 0.08, -0.6, 0.035, 0.035), (0.05, 0.04, -0.6, 0.004, 0.004)], 10, 0.006, 40, seed + 9)
    m.mat('plain', face, 0.9)
    skin(m, [(0, 0.665, 0.44, 0.03, 0.03), (0, 0.665, 0.47, 0.075, 0.08), (0, 0.635, 0.55, 0.068, 0.078), (0, 0.59, 0.65, 0.047, 0.055), (0, 0.57, 0.7, 0.042, 0.043), (0, 0.562, 0.722, 0.012, 0.012)], 16)
    for s in (-1, 1):
        skin(m, [(s * 0.06, 0.69, 0.47, 0.012, 0.012), (s * 0.12, 0.695, 0.46, 0.016, 0.034), (s * 0.18, 0.675, 0.455, 0.012, 0.026), (s * 0.215, 0.655, 0.455, 0.002, 0.004)], 8)
        # Vorderbeine liegen eingeknickt vor der Brust, ein Hinterbein schaut seitlich heraus
        skin(m, [(s * 0.12, 0.14, 0.3, 0.05, 0.05), (s * 0.13, 0.075, 0.4, 0.038, 0.042), (s * 0.125, 0.042, 0.45, 0.03, 0.034), (s * 0.115, 0.032, 0.4, 0.024, 0.026), (s * 0.11, 0.03, 0.32, 0.018, 0.018)], 10)
        if m.q == 0:
            m.mat('plain', '#12100e', 0.12).ball(0.0125, (s * 0.063, 0.665, 0.545), 10)
            m.mat('plain', '#5b4640', 0.7).ball(0.007, (s * 0.02, 0.575, 0.715), 6)
        m.mat('plain', face, 0.9)
    skin(m, [(0.22, 0.09, -0.22, 0.04, 0.05), (0.29, 0.05, -0.1, 0.03, 0.036), (0.315, 0.032, 0.02, 0.022, 0.026), (0.315, 0.03, 0.05, 0.02, 0.022)], 10)
    m.mat('plain', '#2a2521', 0.6)
    skin(m, [(0.315, 0.03, 0.045, 0.021, 0.024), (0.315, 0.026, 0.085, 0.022, 0.022), (0.315, 0.018, 0.1, 0.004, 0.004)], 8)
    m.solid((0, 0.29, -0.06), (0.6, 0.56, 0.95), climb=True).solid((0, 0.6, 0.55), (0.18, 0.26, 0.32))


def flock(m):
    """Sechs liegende Schafe, unregelmäßig verteilt; eines mit dunklem Kopf"""
    r = random.Random(5)
    for i, (x, z) in enumerate(((-0.9, -0.95), (0.35, -1.15), (1.35, -0.25), (-0.15, 0.1), (-1.45, 0.45), (0.65, 1.1))):
        m.push((x, 0, z), (0, r.uniform(0, 360), 0))
        sheep(m, i == 3, i + 2)
        m.pop()


def goose(m, up=True, seed=1):
    """Ruhende weiße Gans, Kopf nach +z; up: Hals aufrecht, sonst Kopf auf dem Rücken"""
    m.mat('plain', '#e4e1d6', 0.85)
    skin(m, [(0, 0.2, -0.4, 0.004, 0.004), (0, 0.18, -0.36, 0.05, 0.018), (0, 0.155, -0.26, 0.095, 0.06), (0, 0.135, -0.1, 0.135, 0.125), (0, 0.14, 0.08, 0.13, 0.13), (0, 0.17, 0.18, 0.085, 0.09), (0, 0.19, 0.235, 0.03, 0.035), (0, 0.192, 0.24, 0.002, 0.002)], 20)
    neck = [(0, 0.2, 0.17, 0.05, 0.05), (0, 0.3, 0.215, 0.034, 0.034), (0, 0.43, 0.2, 0.026, 0.026), (0, 0.53, 0.205, 0.027, 0.028), (0, 0.565, 0.225, 0.032, 0.032), (0, 0.568, 0.27, 0.027, 0.027), (0, 0.56, 0.295, 0.016, 0.016)]
    beak = [(0, 0.56, 0.285, 0.017, 0.018), (0, 0.552, 0.325, 0.013, 0.01), (0, 0.545, 0.35, 0.004, 0.003)]
    if not up:
        neck = [(0, 0.2, 0.17, 0.05, 0.05), (0, 0.29, 0.2, 0.036, 0.036), (0.03, 0.345, 0.13, 0.03, 0.03), (0.05, 0.325, 0.04, 0.03, 0.03), (0.05, 0.3, -0.03, 0.03, 0.03), (0.05, 0.285, -0.06, 0.012, 0.012)]
        beak = [(0.05, 0.287, -0.05, 0.015, 0.015), (0.05, 0.27, -0.09, 0.008, 0.006), (0.05, 0.262, -0.1, 0.002, 0.002)]
    skin(m, neck, 14)
    m.mat('plain', '#c9762b', 0.45)
    skin(m, beak, 8)
    if m.q == 0:
        m.mat('plain', '#15120f', 0.15)
        for s in (-1, 1):
            if up:
                m.ball(0.006, (s * 0.029, 0.572, 0.255), 8)
    # Flügel liegen als dünne Schalen an, die Schwingen treffen sich über dem Schwanz
    for s in (-1, 1):
        m.mat('plain', '#d9d5c8', 0.85)
        skin(m, [(s * 0.07, 0.2, 0.13, 0.01, 0.02), (s * 0.115, 0.19, 0.06, 0.035, 0.07), (s * 0.115, 0.185, -0.1, 0.033, 0.075), (s * 0.07, 0.205, -0.27, 0.025, 0.045), (s * 0.025, 0.215, -0.4, 0.012, 0.015), (s * 0.015, 0.217, -0.44, 0.002, 0.003)], 12)
    m.solid((0, 0.14, -0.06), (0.26, 0.27, 0.6))
    if up:
        m.solid((0, 0.42, 0.22), (0.09, 0.32, 0.14))


def gaggle(m):
    r = random.Random(11)
    for i, (x, z) in enumerate(((-0.75, -0.5), (0.05, -0.85), (0.8, -0.4), (0.15, 0.05), (-0.95, 0.35), (-0.25, 0.8), (0.75, 0.75))):
        m.push((x, 0, z), (0, r.uniform(0, 360), 0))
        goose(m, i % 3 != 1, i)
        m.pop()


# Brunnen und Becken --------------------------------------------------------------
def water(m, r, y):
    m.mat('plain', '#1d3b40', 0.012).cyl(r, 0.01, (0, y, 0), seg=28, bevel=0)


def fountain(m, r=0.95, h=0.55):
    """Runder Steinbrunnen: gemauerter Rand, Säule mit Schale, stehendes Wasser"""
    m.mat('stone', '#b5ab98', 0.92).lathe([(r + 0.06, 0), (r + 0.06, 0.1), (r, 0.12), (r, h - 0.1), (r + 0.07, h - 0.08), (r + 0.07, h - 0.02), (r + 0.05, h), (r - 0.14, h), (r - 0.16, h - 0.03), (r - 0.16, 0.1)], 32)
    water(m, r - 0.15, h - 0.14)
    m.mat('stone', '#a99f8d', 0.92).lathe([(0.17, 0.1), (0.15, 0.5), (0.1, 0.56), (0.08, 0.85), (0.12, 0.92), (0.3, 1.0), (0.36, 1.06), (0.35, 1.09), (0.3, 1.07), (0, 1.02)], 20)
    m.mat('metal', '#6d6a58', 0.5, 0.6).cyl(0.018, 0.16, (0, 1.02, 0), seg=8).ball(0.035, (0, 1.2, 0), 10)
    m.solid((0, h / 2, 0), (r * 1.8, h, r * 1.8), climb=True).solid((0, 0.8, 0), (0.45, 0.6, 0.45))


def square_fountain(m, w=2.2, h=0.42):
    """Quadratisches Wasserbecken mit Plattenrand und Quellstein"""
    m.mat('concrete', '#a59f93', 0.9)
    for s in (-1, 1):
        m.box((w, h, 0.2), (0, h / 2, s * (w / 2 - 0.1)), bevel=0.01).box((0.2, h, w - 0.4), (s * (w / 2 - 0.1), h / 2, 0), bevel=0.01)
    m.mat('stone', '#c9c0ae', 0.85)
    for s in (-1, 1):
        for i in range(4):
            c = -(w + 0.1) / 2 + (i + 0.5) * (w + 0.1) / 4
            m.box(((w + 0.1) / 4 - 0.008, 0.05, 0.32), (c, h + 0.025, s * (w / 2 - 0.1)), bevel=0.008)
            if 0 < i < 3:
                m.box((0.32, 0.05, (w + 0.1) / 4 - 0.008), (s * (w / 2 - 0.1), h + 0.025, c), bevel=0.008)
    m.mat('plain', '#1d3b40', 0.012).box((w - 0.4, 0.01, w - 0.4), (0, h - 0.08, 0), bevel=0)
    m.mat('stone', '#8f877a', 0.95).lathe([(0.24, 0.1), (0.25, 0.4), (0.2, 0.62), (0.1, 0.72), (0, 0.73)], 11)
    m.solid((0, h / 2, 0), (w + 0.1, h + 0.06, w + 0.1), climb=True)


def round_tank(m, r=1.75, h=1.45):
    """Runder Wasserbehälter mit gewölbtem Folienspeicher-Deckel, einfärbbar"""
    m.mat('plain', TINT, 0.55, 0, 1).lathe([(r, 0), (r, h), (r + 0.05, h + 0.03), (r + 0.05, h + 0.1), (r - 0.05, h + 0.12), (r * 0.66, h + 0.27), (r * 0.3, h + 0.35), (0, h + 0.37)], 40, crease=30)
    m.mat('metal', '#8d9496', 0.45, 0.6)
    for y in (0.25, 0.75, 1.25):
        m.lathe([(r + 0.004, y), (r + 0.014, y + 0.01), (r + 0.014, y + 0.05), (r + 0.004, y + 0.06)], 40)
    n = (16, 8, 0)[m.q]
    for i in range(n):
        a = 2 * math.pi * i / n
        m.box((0.05, h, 0.03), ((r + 0.012) * math.sin(a), h / 2, (r + 0.012) * math.cos(a)), (0, math.degrees(a), 0), bevel=0.004)
    m.mat('plain', '#dfe2e0', 0.5).cyl(0.28, 0.12, (0.35, h + 0.3, 0.2), seg=20, bevel=0.02)
    m.mat('plain', '#3a4144', 0.6).push((0, 0.22, r), (90, 0, 0)).cyl(0.05, 0.16, seg=12).pop()
    m.solid((0, h / 2, 0), (r * 1.85, h, r * 0.8)).solid((0, h / 2, 0), (r * 0.8, h, r * 1.85)).solid((0, h / 2, 0), (r * 1.42, h, r * 1.42)).solid((0, h + 0.16, 0), (r * 1.4, 0.3, r * 1.4))


def oval_pool(m, l=5.2, w=2.5, h=1.15):
    """Ovales Aufstellbecken mit heller Abdeckplane, Stahlstützen und Leiter"""
    r, s2 = w / 2, (l - w) / 2
    n = (14, 7, 4)[m.q]
    def ring(k):
        o = []
        for c, a0 in ((s2, 0), (-s2, 180)):
            for i in range(n + 1):
                a = math.radians(a0 + 180 * i / n - 90)
                o.append((c * 1.0 + (r + k) * math.cos(a), (r + k) * math.sin(a)))
        return o
    def wall(k, y0, y1):
        o = ring(k)
        P, N, U, I = [], [], [], []
        dist = 0
        for i in range(len(o) + 1):
            x, z = o[i % len(o)]
            if i:
                dist += math.dist(o[i % len(o)], o[i - 1])
            c = max(-s2, min(s2, x))
            nx, nz = x - c, z
            for y in (y0, y1):
                P.append([x, y, z]); N.append([nx, 0, nz]); U.append([y, dist])
        for i in range(len(o)):
            I += [2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2]
        m.add(P, N, U, I)
    m.mat('metal', '#d9dcd8', 0.5, 0.1)
    wall(0, 0, h)
    m.mat('plain', '#eceeea', 0.45)
    edge = [(x, h, z) for x, z in ring(0.02)]
    m.tube(edge, 0.05, 8, closed=True)
    # die Plane hängt in der Mitte durch und trägt Regenwasser und Laub
    m.mat('fabric', '#c3c8c4', 0.55)
    g = (16, 8, 4)[m.q]
    P, U = [], []
    o = np.array(ring(-0.02))
    rings = [np.zeros((len(o), 2))] + [o * (i / g) for i in range(1, g + 1)]
    for i, q in enumerate(rings):
        t = i / g
        for x, z in q:
            P.append([x, h + 0.02 - 0.16 * (1 - t ** 3) + 0.012 * math.sin(x * 9 + z * 4) * t, z]); U.append([x, z])
    P = np.array(P); k = len(o)
    I = [v for i in range(g) for j in range(k) for v in (i * k + j, (i + 1) * k + j, (i + 1) * k + (j + 1) % k, i * k + j, (i + 1) * k + (j + 1) % k, i * k + (j + 1) % k)]
    N = np.zeros_like(P); T = np.array(I).reshape(-1, 3)
    F = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    if F[:, 1].sum() < 0:
        T, F = T[:, ::-1], -F
    for c in range(3):
        np.add.at(N, T[:, c], F)
    m.add(P, N, U, T)
    m.mat('metal', '#b9bebc', 0.4, 0.4)
    for x in (-1.1, 0, 1.1):
        for s in (-1, 1):
            m.box((0.07, h - 0.02, 0.05), (x, h / 2, s * (r + 0.03)), bevel=0.006).rod([x, 0.03, s * (r + 0.5)], [x, h * 0.62, s * (r + 0.05)], 0.02, 6)
    for x in (0.38, 0.82):
        m.tube([(x, 0, r + 0.62), (x, h + 0.35, r + 0.22), (x, h + 0.42, r + 0.02), (x, h + 0.3, r - 0.14)], 0.02, 8)
    for i in range(4):
        m.box((0.44, 0.025, 0.1), (0.6, 0.25 + i * 0.26, r + 0.55 - i * 0.07), bevel=0.004)
    m.solid((0, h / 2, 0), (l - w + 0.6, h, w)).solid((0, h / 2, 0), (l - 0.35, h, w * 0.7))


# Lagerplatz ------------------------------------------------------------------------
def old_lorry(m, l=7.0):
    """Alter Haubenlaster ohne Marke: rotes Führerhaus mit runder Haube, Holzpritsche"""
    f, r = l / 2, -l / 2
    frame(m, r, f - 0.4, 0.74)
    flatbed(m, r, f - 3.05, 2.15, 0.95, 0.46, color='#8b8f8c', tint=0)
    red = '#8d2a20'
    m.mat('metal', red, 0.42, 0)
    # Haube: von der Kühlermaske nach hinten breiter und höher, oben gerundet
    for z0, z1, w0, h0 in ((0.16, 0.6, 0.74, 1.33), (0.55, 1.05, 0.84, 1.39), (1.0, 1.52, 0.94, 1.45)):
        m.push((0, 0, f - (z0 + z1) / 2))
        m.extrude([(-w0 / 2, 0.68), (w0 / 2, 0.68), (w0 / 2, h0 - 0.2), (w0 / 2 - 0.05, h0 - 0.08), (w0 / 2 - 0.16, h0 - 0.015), (0, h0), (-w0 / 2 + 0.16, h0 - 0.015), (-w0 / 2 + 0.05, h0 - 0.08), (-w0 / 2, h0 - 0.2)], z1 - z0).pop()
    b, a = f - 2.95, f - 1.5
    side(m, [(b, 0.72), (a + 0.02, 0.72), (a + 0.02, 1.42), (a - 0.2, 2.02), (a - 0.34, 2.12), (b + 0.12, 2.14), (b, 2.04)], 1.86)
    if m.q == 0:
        m.box((1.66, 0.06, 0.95), (0, 2.13, (a + b) / 2 - 0.08), bevel=0.028)
    m.mat('plain', GLASS, 0.06)
    lean = math.degrees(math.atan2(0.22, 0.6))
    for s in (-1, 1):
        m.box((0.78, 0.46, 0.02), (s * 0.42, 1.73, a - 0.088), (-lean, 0, 0), bevel=0.01)
        side(m, [(b + 0.36, 1.44), (a - 0.16, 1.44), (a - 0.34, 1.94), (b + 0.36, 1.94)], 0.012, s * 0.934)
    m.mat('plain', '#5d1a14', 0.6)
    if m.q < 2:
        for s in (-1, 1):
            for z in (b + 0.26, a - 0.1):
                m.box((0.008, 1.15, 0.012), (s * 0.933, 1.32, z), bevel=0)
            m.mat('metal', '#a7acaa', 0.35, 0.8).box((0.02, 0.025, 0.13), (s * 0.945, 1.34, b + 0.4), bevel=0.004)
            m.rod([s * 0.93, 1.7, a - 0.1], [s * 1.12, 1.72, a + 0.02], 0.01, 6).box((0.13, 0.2, 0.025), (s * 1.14, 1.72, a + 0.03), bevel=0.01).mat('plain', '#5d1a14', 0.6)
    m.mat('plain', DARK, 0.6).box((0.62, 0.52, 0.03), (0, 1.0, f - 0.165), bevel=0.02)
    m.mat('metal', '#a7acaa', 0.4, 0.7)
    for i in range((9, 5, 0)[m.q]):
        m.box((0.018, 0.5, 0.02), (-0.27 + i * 0.54 / ((9, 5)[min(m.q, 1)] - 1), 1.0, f - 0.145), bevel=0.003)
    m.box((2.0, 0.16, 0.07), (0, 0.56, f - 0.08), bevel=0.02).box((0.08, 0.1, 0.4), (0.4, 0.6, f - 0.3), bevel=0).box((0.08, 0.1, 0.4), (-0.4, 0.6, f - 0.3), bevel=0)
    # Kotflügel als Bögen über den Vorderrädern, Scheinwerfer darauf
    fz = f - 0.92
    for s in (-1, 1):
        m.mat('metal', '#33302d', 0.5)
        n = (9, 6, 4)[m.q]
        for k in range(n):
            t = math.pi * (0.02 + 0.9 * (k + 0.5) / n)
            m.box((0.42, 0.03, 0.56 * math.pi * 0.9 / n + 0.02), (s * 0.78, 0.46 + 0.56 * math.sin(t), fz + 0.56 * math.cos(t)), (90 - math.degrees(t), 0, 0), bevel=0)
        m.box((0.36, 0.05, 1.25), (s * 0.82, 0.56, fz - 1.15), bevel=0.01)
        m.mat('metal', '#a7acaa', 0.35, 0.8).push((s * 0.66, 0.98, f - 0.28), (90, 0, 0)).lathe([(0.03, -0.12), (0.1, -0.03), (0.115, 0.06), (0.1, 0.07)], 18).pop()
        m.mat('plain', '#dfe6e6', 0.08).push((s * 0.66, 0.98, f - 0.215), (90, 0, 0)).cyl(0.1, 0.01, seg=18, bevel=0).pop()
        wheel(m, s * 0.82, fz, 0.44, 0.24, '#8d2a20')
        for k in (0.0, 0.27):
            wheel(m, s * (0.96 - k), r + 1.25, 0.44, 0.24, '#8d2a20')
    m.solid((0, 1.0, f - 0.8), (1.2, 0.9, 1.5)).solid((0, 1.4, (a + b) / 2), (1.9, 1.5, a - b))


def girder(m, l=8.0, w=0.75, h=0.45):
    """Liegender Gitterträger aus Rohren, verzinkt"""
    m.mat('metal', '#a9afae', 0.42, 0.65)
    c = [(-w / 2, 0.05), (w / 2, 0.05), (-w / 2, h), (w / 2, h)]
    for x, y in c:
        m.rod([x, y, -l / 2], [x, y, l / 2], 0.028, 8)
    n = 11
    for i in range(n + 1):
        z = -l / 2 + 0.04 + i * (l - 0.08) / n
        for a, b in ((0, 1), (2, 3), (0, 2), (1, 3)):
            if m.q < 2 or a == 2:
                m.rod([*c[a], z], [*c[b], z], 0.016, 6)
        if i < n:
            z1 = z + (l - 0.08) / n
            for a, b in ((0, 2), (1, 3), (2, 3)):
                p, q = (a, b) if i % 2 else (b, a)
                m.rod([*c[p], z], [*c[q], z1], 0.014, 6)
    m.solid((0, h / 2 + 0.02, 0), (w + 0.06, h + 0.04, l), climb=True)


def pipes(m, l=6.0):
    """Lange verzinkte Rohre auf Kanthölzern, in zwei Lagen"""
    r = random.Random(3)
    m.mat('wood', '#7a6a55', 0.95)
    for z in (-l * 0.32, 0, l * 0.32):
        m.box((1.15, 0.09, 0.1), (0, 0.045, z), bevel=0.006)
    for row, (n, y) in enumerate(((7, 0.165), (5, 0.295))):
        for i in range(n):
            x, z = (i - (n - 1) / 2) * 0.152, r.uniform(-0.22, 0.22)
            m.mat('metal', r.choice(('#b4bab9', '#a7adac', '#bfc4c2')), 0.38, 0.7).push((x, y, z - l / 2), (90, 0, 0))
            m.lathe([(0.062, 0), (0.074, 0), (0.074, l), (0.062, l), (0.062, l - 0.25)], 14).mat('plain', '#1a1c1d', 0.9).cyl(0.062, 0.01, (0, 0.25, 0), seg=10, bevel=0).cyl(0.062, 0.01, (0, l - 0.25, 0), seg=10, bevel=0).pop()
    m.solid((0, 0.2, 0), (1.1, 0.4, l), climb=True)


def cable_drum(m, r=0.62, w=0.78):
    """Kabeltrommel aus Holz mit schwarzem Kabel, steht auf dem Rand"""
    m.push((-w / 2, r, 0), (0, 0, -90))
    for y in (0, w - 0.07):
        m.mat('wood', '#a78d68', 0.9).cyl(r, 0.07, (0, y, 0), seg=28, bevel=0.008)
    n = 9
    m.mat('plain', '#1f2224', 0.55)
    prof = [(0.4, 0.07)]
    for i in range(n if m.q == 0 else 1):
        d = (w - 0.14) / (n if m.q == 0 else 1)
        y = 0.07 + i * d
        prof += [(0.43, y + d * 0.12), (0.455, y + d * 0.5), (0.43, y + d * 0.88)] if m.q == 0 else [(0.45, 0.07), (0.45, w - 0.07)]
    m.lathe(prof + [(0.4, w - 0.07)], 24, crease=60)
    m.mat('metal', '#53524e', 0.5, 0.6).cyl(0.07, 0.016, (0, w, 0), seg=12)
    if m.q == 0:
        for k in range(6):
            a = k * math.pi / 3
            m.cyl(0.018, 0.012, (0.3 * math.cos(a), w, 0.3 * math.sin(a)), seg=6)
            m.mat('wood', '#96805f', 0.9).box((r * 1.7, 0.012, 0.004), (0, w + 0.001, -0.5 + k * 0.2), bevel=0).mat('metal', '#53524e', 0.5, 0.6)
    m.pop()
    m.solid((0, r, 0), (w, r * 1.9, r * 1.4), climb=True)


def flagpole(m, h=7.0):
    """Fahnenmast aus Aluminium mit Seil und Kugelspitze"""
    m.mat('metal', '#c4c8c8', 0.35, 0.55).cyl(0.05, h, seg=16, r2=0.032).cyl(0.13, 0.03, seg=18).cyl(0.075, 0.28, seg=16)
    m.mat('plain', '#d9b95a', 0.3).ball(0.06, (0, h + 0.05, 0), 14)
    m.mat('plain', '#e4e4dc', 0.8).tube([(0.0, 1.25, 0.062), (0.0, h * 0.5, 0.075), (0.0, h - 0.08, 0.05)], 0.006, 5)
    m.mat('metal', '#6e7475', 0.4, 0.6).box((0.02, 0.14, 0.03), (0, 1.2, 0.06), bevel=0.004)
    m.solid((0, h / 2, 0), (0.11, h, 0.11))


def awning(m, w=4.0, d=2.4, y=2.75):
    """Ausgefahrene Markise, einfärbbar; die Wand liegt bei z = -d/2, der Volant hängt vorn"""
    b, f, drop = -d / 2, d / 2, 0.5
    m.mat('metal', '#dcdcd6', 0.45, 0.1).box((w + 0.12, 0.16, 0.15), (0, y + 0.02, b + 0.08), bevel=0.03).box((w + 0.04, 0.09, 0.06), (0, y - drop, f), bevel=0.02)
    n = 2 * round(w / 0.3 / 2)
    for i in range(n if m.q < 2 else 1):
        k = n if m.q < 2 else 1
        x0, x1 = -w / 2 + i * w / k, -w / 2 + (i + 1) * w / k
        m.mat('fabric', TINT if i % 2 else '#e9e4d6', 0.9, 0, 1 if i % 2 or k == 1 else 0)
        P = [[x0, y + 0.02, b + 0.12], [x1, y + 0.02, b + 0.12], [x1, y - drop + 0.04, f], [x0, y - drop + 0.04, f]]
        nn = [0, f - b - 0.12, drop - 0.02]
        m.add(P, [nn] * 4, [[p[0], p[2]] for p in P], [0, 2, 1, 0, 3, 2], 'cut')
        P = [[x0, y - drop - 0.03, f + 0.03], [x1, y - drop - 0.03, f + 0.03], [x1, y - drop - 0.21, f + 0.045], [(x0 + x1) / 2, y - drop - 0.25, f + 0.05], [x0, y - drop - 0.21, f + 0.045]]
        m.add(P, [[0, 0.1, 1]] * 5, [[p[0], p[1]] for p in P], [0, 2, 1, 0, 3, 2, 0, 4, 3], 'cut')
    m.mat('metal', '#cfd0ca', 0.4, 0.2)
    for s in (-1, 1):
        e = (s * (w / 2 - 0.75), y - 0.3, (b + f) / 2)
        m.rod([s * (w / 2 - 0.3), y - 0.06, b + 0.12], e, 0.02, 7).rod(e, [s * (w / 2 - 0.25), y - drop, f - 0.04], 0.018, 7).ball(0.032, e, 8)
    m.solid((0, y - drop / 2, 0), (w, 0.3, d))


def long_frame(m, l=6.0, w=1.3, h=0.85):
    """Langes, schmales Glashaus auf Betonrahmen, Scheiben schräg nach vorn"""
    m.mat('concrete', '#a7a196', 0.95)
    for s in (-1, 1):
        m.box((l, 0.3, 0.08), (0, 0.15, s * (w / 2 - 0.04)), bevel=0.01).box((0.08, 0.3, w - 0.16), (s * (l / 2 - 0.04), 0.15, 0), bevel=0.01)
    m.mat('soil', '#4a3b2c', 1).box((l - 0.16, 0.02, w - 0.16), (0, 0.16, 0), bevel=0)
    m.mat('metal', '#c3c7c4', 0.4, 0.4)
    ridge = (h, -w * 0.12)
    n = 8
    for i in range(n + 1):
        x = -l / 2 + 0.03 + i * (l - 0.06) / n
        m.rod([x, 0.3, w / 2 - 0.03], [x, *ridge], 0.013, 5).rod([x, 0.3, -w / 2 + 0.03], [x, *ridge], 0.013, 5)
    m.box((l, 0.035, 0.035), (0, *ridge), bevel=0.004).box((l, 0.03, 0.04), (0, 0.31, w / 2 - 0.03), bevel=0.004).box((l, 0.03, 0.04), (0, 0.31, -w / 2 + 0.03), bevel=0.004)
    m.mat('plain', '#b9c9c6', 0.08, 0, 0.3)
    for z in (w / 2 - 0.03, -w / 2 + 0.03):
        a, b = [-l / 2 + 0.03, 0.31, z], [l / 2 - 0.03, 0.31, z]
        m.quad([a, b, [b[0], *ridge], [a[0], *ridge]] if z > 0 else [b, a, [a[0], *ridge], [b[0], *ridge]], None, 'veil')
    # Setzlinge in Reihen
    r = random.Random(8)
    if m.q < 2:
        for i in range(34):
            x, z = -l / 2 + 0.25 + (i // 2) * (l - 0.5) / 16, (-0.22, 0.22)[i % 2]
            m.mat('plain', r.choice(('#4f7a35', '#5f8a3c', '#456b31')), 0.8).lathe([(0.01, 0.16), (0.07, 0.24), (0.09, 0.32), (0.03, 0.36), (0, 0.33)], 7, (x, 0, z), (0, r.uniform(0, 90), 0))
    m.solid((0, 0.16, 0), (l, 0.32, w)).solid((0, 0.55, -w * 0.1), (l, 0.6, w * 0.45))


MODELS = {
    'schaf': sheep, 'schafe': flock, 'gans': goose, 'gaense': gaggle, 'brunnen': fountain, 'brunnen-eckig': square_fountain, 'rundtank': round_tank, 'pool-oval': oval_pool,
    'laster-alt': old_lorry, 'gittertraeger': girder, 'rohrstapel': pipes, 'kabeltrommel': cable_drum, 'fahnenmast': flagpole, 'markise': awning, 'fruehbeet': long_frame,
    'sandhaufen': lambda m: heap(m, 9.8, 7.4, 1.9, 'soil', '#c9ae7c', 9, flat=0.85, drape=0),
}
