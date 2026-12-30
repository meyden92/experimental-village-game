"""Kleinkram für den Katzenunfug: Geschirr, Essen, Fundstücke und Scherben.

    python3 tools/mischief/models.py     (braucht nur numpy)

Schreibt public/models/mischief/kram.glb und src/props/kram.json (Größe und Körper wie in catalog.json).
Alle Modelle stehen auf y = 0 und nutzen die Texturebenen der Ausstattung, siehe tools/props/models/kit.py.
"""
import json
import math
import os
import random
import sys

ROOT = os.path.abspath(f'{os.path.dirname(__file__)}/../..')
sys.path.insert(0, f'{ROOT}/tools/props/models')
import numpy as np  # noqa: E402
from kit import Mesh, write_glb  # noqa: E402

WHITE, STEEL, GOLD = '#e4e1d8', '#c9c9c6', '#d2a03c'
CLAY, CLAY_DARK = '#b4623c', '#8f4a2d'


def smooth(p, n=4):
    """Rundet eine Linie aus (Radius, Höhe) nach Catmull-Rom."""
    p = [np.array(q, float) for q in p]
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for i in range(n):
            t = i / n
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return [(max(0, x), y) for x, y in [*out, p[-2]]]


def arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


# Geschirr -------------------------------------------------------------------------
def tasse(m):
    m.mat('plain', '#3f6d8e', 0.24, 0, 1)
    m.lathe([(0, 0.004), (0.026, 0.004), (0.028, 0), (0.034, 0.003), *smooth([(0.038, 0.016), (0.042, 0.045), (0.043, 0.088)], 3)], 28)
    m.mat('plain', WHITE, 0.22)
    m.lathe([(0.043, 0.088), (0.0425, 0.0905), (0.0405, 0.0905), (0.039, 0.086), (0.038, 0.045), (0.033, 0.016), (0, 0.012)], 28)
    m.mat('plain', '#2a170d', 0.1)
    m.lathe([(0.0388, 0.0655), (0, 0.066)], 24)
    m.mat('plain', '#3f6d8e', 0.24, 0, 1)
    m.tube([(0.041 + x, 0.047 + y, 0) for x, y in arc(0, 0, 0.026, 78, -78, 10)], 0.0052, 8)
    m.solid((0, 0.045, 0), (0.09, 0.09, 0.09))


def teller(m):
    m.mat('plain', WHITE, 0.2)
    m.lathe([(0, 0.003), (0.066, 0.003), (0.068, 0), (0.075, 0.001), *smooth([(0.08, 0.004), (0.1, 0.012), (0.128, 0.02)], 3), (0.1295, 0.0215), (0.128, 0.023), *smooth([(0.1, 0.0165), (0.086, 0.0085), (0.076, 0.007)], 3), (0, 0.007)], 40)
    m.mat('plain', '#3b5f86', 0.2)
    m.lathe([(0.1268, 0.0233), (0.1215, 0.0222)], 40)
    m.solid((0, 0.011, 0), (0.24, 0.022, 0.24))


def krug(m):
    m.mat('plain', '#9b9a94', 0.34)
    m.lathe([(0, 0.004), (0.045, 0.004), (0.048, 0), (0.052, 0.004), (0.0525, 0.02), (0.05, 0.028), (0.05, 0.142), (0.0525, 0.15), (0.0515, 0.157)], 32)
    m.lathe([(0.0515, 0.157), (0.047, 0.157), (0.0445, 0.15), (0.0445, 0.02), (0, 0.016)], 32)
    m.mat('plain', '#294a83', 0.3)
    for y in (0.04, 0.047, 0.127):
        m.lathe([(0.0502, y), (0.0512, y + 0.002), (0.0502, y + 0.004)], 32)
    for k in range(9):
        a = 40 * k
        m.push((0.0502 * math.sin(math.radians(a)), 0.088, 0.0502 * math.cos(math.radians(a))), (90, a, 0))
        m.lathe([(0.012, 0), (0.011, 0.0012), (0, 0.0016)], 10)
        m.pop()
    m.mat('plain', '#c4862c', 0.08)
    m.lathe([(0.0446, 0.118), (0, 0.118)], 24)
    m.mat('plain', '#efe9d6', 0.75)
    m.lathe([(0.0446, 0.119), (0.036, 0.127), (0.015, 0.124), (0, 0.127)], 18)
    m.mat('plain', '#9b9a94', 0.34)
    m.tube([(0.048 + x, 0.088 + y, 0) for x, y in smooth([(0, 0.048), (0.026, 0.05), (0.041, 0.028), (0.04, -0.012), (0.022, -0.042), (0, -0.048)], 3)], 0.0072, 8)
    m.solid((0, 0.079, 0), (0.1, 0.158, 0.1))


def flasche(m):
    m.mat('plain', '#2f1608', 0.09)
    m.lathe([(0, 0.004), (0.026, 0.004), (0.033, 0.001), (0.0355, 0.006), *smooth([(0.0355, 0.02), (0.0355, 0.13), (0.034, 0.15), (0.022, 0.178), (0.0148, 0.2), (0.0135, 0.236)], 4), (0.0155, 0.237), (0.0155, 0.246), (0.0135, 0.247)], 28)
    m.mat('plain', '#d9cfae', 0.62)
    m.lathe([(0.0358, 0.055), (0.0358, 0.118)], 28)
    m.mat('plain', '#7b1c1e', 0.55)
    m.lathe([(0.036, 0.072), (0.036, 0.1)], 28)
    m.mat('plain', '#b8963f', 0.3, 0.8)
    m.lathe([(0.0165, 0.243), (0.016, 0.249), (0.0135, 0.2515), (0, 0.2515)], 21)
    m.solid((0, 0.126, 0), (0.066, 0.25, 0.066))


def napf(m):
    """Keramiknapf der Katze, innen weiß, außen das Rot der Haustür"""
    m.mat('plain', '#8d2622', 0.26)
    m.lathe([(0, 0.004), (0.078, 0.004), (0.084, 0), (0.09, 0.004), *smooth([(0.089, 0.012), (0.082, 0.04), (0.08, 0.056)], 3)], 40)
    m.mat('plain', WHITE, 0.2)
    m.lathe([(0.08, 0.056), (0.0785, 0.0585), (0.0745, 0.0585), *smooth([(0.072, 0.054), (0.066, 0.028), (0.05, 0.016)], 3), (0, 0.014)], 40)
    # Aufgemalte Pfote vorn
    m.mat('plain', '#efe7d8', 0.3)
    for x, y, r in ((0, 0.024, 0.0085), (-0.0105, 0.036, 0.0042), (-0.0035, 0.041, 0.0045), (0.0045, 0.041, 0.0045), (0.0115, 0.036, 0.0042)):
        m.push((x, y, 0.0855 - (y - 0.024) * 0.13), (82, 0, 0))
        m.lathe([(r, 0), (r * 0.8, 0.0012), (0, 0.0016)], 14)
        m.pop()
    m.solid((0, 0.029, 0), (0.15, 0.058, 0.15))


# Essen ----------------------------------------------------------------------------
def wurst(m, at=(0, 0, 0), turn=0):
    m.push(at, (0, turn, 0))
    m.mat('plain', '#6d2c14', 0.3)
    n = 14
    line = [(0.075 * math.sin(a), 0.0135, 0.075 * math.cos(a) - 0.062) for a in np.radians(np.linspace(-62, 62, n))]
    m.tube(line, 0.0132, 12)
    for p in (line[0], line[-1]):
        m.push(p)
        m.ball(0.0131, seg=12)
        m.pop()
    m.mat('plain', '#1f0c06', 0.55)
    for a in range(-48, 49, 16):
        r = math.radians(a)
        m.push((0.075 * math.sin(r), 0.0135, 0.075 * math.cos(r) - 0.062), (0, a, 0))
        m.tube([(0.0136 * math.sin(math.radians(t)) * 0.28, 0.0136 * math.cos(math.radians(t)), 0.0136 * math.sin(math.radians(t))) for t in range(-60, 61, 20)], 0.0014, 5)
        m.pop()
    m.pop()


def wurst_allein(m):
    wurst(m)
    m.solid((0, 0.014, 0), (0.14, 0.027, 0.05))


def breze(m):
    m.mat('plain', '#7a3a12', 0.34)
    # Schlinge: dick am Bauch, dünn an den Ärmchen
    key = [(-0.036, -0.03), (0.004, 0.006), (0.03, 0.03), (0.066, 0.034), (0.078, 0.004), (0.058, -0.034), (0, -0.056), (-0.058, -0.034), (-0.078, 0.004), (-0.066, 0.034), (-0.03, 0.03), (-0.004, 0.006), (0.036, -0.03)]
    p = [np.array(q, float) for q in key]
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    line = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for i in range(5):
            t = i / 5
            line.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    line.append(p[-2])
    k = len(line)
    for i in range(k - 1):
        t = abs(i / (k - 2) * 2 - 1)
        r = 0.0125 - 0.0062 * t ** 1.4
        lift = 0.012 + (0.011 if t > 0.86 else 0) + (0.005 if 0.6 < t < 0.78 and i > k / 2 else 0)
        a, b = line[i], line[i + 1]
        m.tube([(a[0], lift, a[1]), (b[0], lift, b[1])], r, 10)
        m.push((b[0], lift, b[1]))
        m.ball(r, seg=10)
        m.pop()
    m.mat('plain', '#efece4', 0.7)
    rnd = random.Random(4)
    for _ in range(24):
        a = line[rnd.randrange(k // 4, 3 * k // 4)]
        m.box((0.0028, 0.0022, 0.0028), (a[0] + rnd.uniform(-.006, .006), 0.0237, a[1] + rnd.uniform(-.006, .006)), (0, rnd.uniform(0, 90), 0), bevel=0)
    m.solid((0, 0.013, 0), (0.15, 0.025, 0.11))


def kuchen(m):
    """Ein Stück Marmorkuchen"""
    m.mat('plain', '#b98a4a', 0.85)
    m.extrude([(-0.045, 0), (0.045, 0), (0.05, 0.03), (0.04, 0.052), (0.012, 0.06), (-0.02, 0.058), (-0.045, 0.045), (-0.05, 0.025)], 0.026)
    m.mat('plain', '#3a1f10', 0.6)
    for z in (0.0132, -0.0132):
        m.extrude([(-0.03, 0.02), (0.01, 0.014), (0.032, 0.026), (0.02, 0.042), (-0.012, 0.046), (-0.03, 0.036)], 0.0012, (0, 0, z))
    m.mat('plain', '#2b150b', 0.25)
    m.extrude([(-0.047, 0.043), (0.041, 0.05), (0.036, 0.056), (0.012, 0.0635), (-0.02, 0.0615), (-0.043, 0.0505)], 0.0275)
    m.solid((0, 0.03, 0), (0.1, 0.06, 0.03))


def steak(m):
    m.mat('plain', '#5a2413', 0.36)
    rnd = random.Random(2)
    ring = [(0.062 + 0.014 * math.sin(2 * a + 0.6) + 0.006 * math.sin(5 * a), a) for a in np.linspace(0, 2 * math.pi, 26, endpoint=False)]
    for i in range(3):
        k = 1 - 0.05 * abs(i - 1)
        m.extrude([(r * k * math.cos(a), r * k * 0.75 * math.sin(a)) for r, a in ring], 0.007, (0, 0.004 + i * 0.0055, 0), (-90, 0, 0))
    m.mat('plain', '#160805', 0.6)
    for x in (-0.03, -0.01, 0.01, 0.03):
        m.box((0.004, 0.0015, 0.07), (x, 0.0186, 0), (0, 24, 0), bevel=0)
    m.solid((0, 0.01, 0), (0.13, 0.02, 0.1))
    del rnd


# Fundstücke -------------------------------------------------------------------------
def metal(m, color=STEEL, rough=0.2):
    return m.mat('plain', color, rough, 1)


def loeffel(m):
    metal(m)
    rows = [(-0.088, 0.0045, 0.012, 0), (-0.084, 0.0065, 0.011, 0), (-0.05, 0.004, 0.0085, 0), (0.005, 0.0026, 0.01, 0), (0.028, 0.0034, 0.0085, 0.0), (0.04, 0.0105, 0.006, 0.0035), (0.054, 0.0155, 0.004, 0.006), (0.07, 0.0148, 0.004, 0.006), (0.082, 0.009, 0.0055, 0.003), (0.0865, 0.002, 0.0075, 0)]
    P, I = [], []
    n = 7
    for z, w, y, bowl in rows:
        for j in range(n):
            u = j / (n - 1) * 2 - 1
            P.append([u * w, y + bowl * u * u + (0.0011 * (1 - u * u) if bowl == 0 else 0), z])
    for i in range(len(rows) - 1):
        for j in range(n - 1):
            a, b, c, d = i * n + j, i * n + j + 1, (i + 1) * n + j, (i + 1) * n + j + 1
            I += [a, c, b, b, c, d]
    P = np.array(P)
    sheet(m, P, np.array(I), 0.0013)
    m.solid((0, 0.006, 0), (0.03, 0.012, 0.17))


def sheet(m, P, I, thick):
    """Dünnes Blech aus einer Fläche: oben, unten mit weichen Normalen"""
    N = np.zeros_like(P)
    t = I.reshape(-1, 3)
    f = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
    for k in range(3):
        np.add.at(N, t[:, k], f)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    m.add(P, N, P[:, [0, 2]], I)
    m.add(P - N * thick, -N, P[:, [0, 2]], t[:, ::-1].reshape(-1))


def gloeckchen(m):
    """Glöckchen der Katze an einem Rest vom roten Halsband"""
    metal(m, GOLD, 0.22)
    m.lathe([(0.0015, 0.0005), (0.0065, 0.002), *smooth([(0.0105, 0.0055), (0.0125, 0.012), (0.0105, 0.0185), (0.005, 0.0235)], 3), (0, 0.0245)], 24)
    m.lathe([(0.0126, 0.0105), (0.0136, 0.0112), (0.0136, 0.0128), (0.0126, 0.0135)], 24)
    m.tube([(0.0035 * math.cos(a), 0.0268 + 0.0035 * math.sin(a), 0) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)], 0.0009, 6, closed=True)
    m.mat('plain', '#1a120a', 0.7)
    m.box((0.0165, 0.0055, 0.002), (0, 0.0058, 0.0092), (24, 0, 0), bevel=0)
    m.mat('fabric', '#a3201d', 0.75)
    line = [(0.034 * math.sin(a), 0.0055, 0.034 * math.cos(a) - 0.03) for a in np.radians(np.linspace(35, 325, 22))]
    for a, b in zip(line, line[1:]):
        dx, dz = b[0] - a[0], b[2] - a[2]
        m.box((math.hypot(dx, dz) * 1.12, 0.0095, 0.0022), ((a[0] + b[0]) / 2, 0.0055, (a[2] + b[2]) / 2), (0, math.degrees(math.atan2(-dz, dx)), 0), bevel=0)
    m.solid((0, 0.012, 0), (0.05, 0.024, 0.05))


def schluessel(m):
    metal(m, '#a98a45', 0.3)
    m.tube([(0.013 * math.cos(a), 0.0022, 0.013 * math.sin(a) - 0.03) for a in np.linspace(0, 2 * math.pi, 20, endpoint=False)], 0.0022, 8, closed=True)
    m.rod((0, 0.0024, -0.018), (0, 0.0024, 0.045), 0.0023, 8)
    for z, w in ((0.042, 0.013), (0.035, 0.009), (0.028, 0.012)):
        m.box((w, 0.0032, 0.0042), (w / 2, 0.0024, z), bevel=0.0006)
    m.solid((0, 0.003, 0), (0.03, 0.006, 0.09))


def muenze(m):
    metal(m, '#cfa24a', 0.26)
    m.lathe([(0, 0.0002), (0.0118, 0), (0.0125, 0.0006), (0.0125, 0.0018), (0.0118, 0.0024), (0.0108, 0.0024), (0.0104, 0.0019), (0.0085, 0.0019)], 32)
    metal(m, STEEL, 0.24)
    m.lathe([(0.0085, 0.002), (0, 0.0021)], 32)
    m.box((0.0026, 0.0006, 0.009), (0.0015, 0.0023, 0), bevel=0)
    m.box((0.004, 0.0006, 0.002), (-0.0012, 0.0023, -0.0028), (0, 35, 0), bevel=0)
    m.solid((0, 0.002, 0), (0.025, 0.004, 0.025))


def ring(m):
    metal(m, GOLD, 0.16)
    m.push((0, 0.0125, 0), (90, 0, 0))
    m.tube([(0.0098 * math.cos(a), 0, 0.0098 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 28, endpoint=False)], 0.0013, 8, closed=True)
    m.pop()
    m.mat('plain', '#9b1230', 0.05)
    m.push((0, 0.0225, 0))
    m.lathe([(0.0022, 0), (0.0046, 0.0026), (0.003, 0.0044), (0, 0.0046)], 8, crease=1)
    m.pop()
    m.solid((0, 0.013, 0), (0.024, 0.026, 0.01))


def murmel(m):
    m.mat('plain', '#1c5f86', 0.04)
    m.ball(0.011, (0, 0.011, 0), 22)
    m.mat('plain', '#e9b93a', 0.05)
    m.tube([(0.0112 * math.cos(a), 0.011 + 0.0045 * math.sin(2 * a), 0.0101 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 26, endpoint=False)], 0.0012, 5, closed=True)
    m.solid((0, 0.011, 0), (0.022, 0.022, 0.022))


def kronkorken(m):
    metal(m, '#b22a22', 0.3)
    outline = [(0.0148 + 0.0009 * math.cos(21 * a), a) for a in np.linspace(0, 2 * math.pi, 84, endpoint=False)]
    m.extrude([(r * math.cos(a), r * math.sin(a)) for r, a in outline], 0.0036, (0, 0.0018, 0), (-90, 0, 0))
    m.lathe([(0.0142, 0.0036), (0.0128, 0.0058), (0, 0.0062)], 28)
    metal(m, '#dcc27a', 0.3)
    m.lathe([(0.0066, 0.0061), (0.0052, 0.0064), (0, 0.0064)], 5, crease=5)
    m.solid((0, 0.003, 0), (0.03, 0.006, 0.03))


def feder(m):
    """Schwungfeder einer Elster: schwarz mit blauem Schimmer, innen weiß"""
    n = 22
    for lift, color, rough, inner in ((0, '#0c1015', 0.32, 1.0), (0.0006, '#e9e8e2', 0.7, 0.62)):
        P, I = [], []
        first, last = (0, n) if inner == 1 else (4, n - 5)
        m.mat('plain', color, rough, 0.0)
        for i in range(first, last + 1):
            t = i / n
            z = -0.085 + 0.185 * t
            w = 0.0165 * (math.sin(math.pi * min(1, max(0, (t - 0.16) / 0.84)) ** 0.75) ** 0.55) if t > 0.16 else 0.0009
            bow = 0.016 * (t - 0.4) ** 2 + 0.003
            left, right = (-w * 0.62, w) if inner == 1 else (0.0012, w * 0.74)
            for u in (0, 1 / 3, 2 / 3, 1):
                x = left + (right - left) * u
                P.append([x + 0.012 * t * t, bow + lift + 0.16 * abs(x), z])
        k = last - first
        for i in range(k):
            for j in range(3):
                a, b, c, d = i * 4 + j, i * 4 + j + 1, i * 4 + 4 + j, i * 4 + 5 + j
                I += [a, c, b, b, c, d]
        sheet(m, np.array(P), np.array(I), 0.0004)
    m.mat('plain', '#2b2a28', 0.4)
    m.tube([(0.012 * t * t, 0.016 * (t - 0.4) ** 2 + 0.0038, -0.1 + 0.2 * t) for t in np.linspace(0, 0.94, 12)], 0.0009, 5)
    m.solid((0, 0.004, 0), (0.03, 0.008, 0.19))


def nest(m):
    """Elsternest: eine grobe Schale aus Reisig"""
    rnd = random.Random(8)
    for i in range(230 if m.q == 0 else 120 if m.q == 1 else 60):
        a = rnd.uniform(0, 2 * math.pi)
        t = rnd.random()
        r = 0.12 + 0.12 * t ** 0.6 + rnd.uniform(-.02, .02)
        y = 0.02 + 0.17 * t + rnd.uniform(-.015, .015)
        half = rnd.uniform(0.07, 0.16)
        d = np.array([-math.sin(a + rnd.uniform(-.5, .5)), rnd.uniform(-.22, .22), math.cos(a + rnd.uniform(-.5, .5))])
        c = np.array([r * math.cos(a), y, r * math.sin(a)])
        bend = np.array([-math.cos(a), 0, -math.sin(a)]) * half * 0.3
        m.mat('bark', rnd.choice(['#8a7a68', '#6f5d4b', '#9c8c79', '#594a3c']), 0.9)
        m.tube([c - d * half + bend, c, c + d * half + bend], rnd.uniform(0.0022, 0.0045), 5)
    m.mat('soil', '#8a7358', 0.95)
    m.lathe([(0.17, 0.12), (0.14, 0.07), (0.08, 0.045), (0, 0.04)], 18)
    m.mat('soil', '#8a7358', 0.95)
    m.lathe([(0, 0.02), (0.09, 0.025), (0.16, 0.06), (0.185, 0.125), (0.17, 0.12)], 18)
    m.solid((0, 0.06, 0), (0.36, 0.1, 0.36))


# Bruch ------------------------------------------------------------------------------
def shard(m, r0, r1, h, thick, outline, colors, seed):
    """Scherbe aus einer Wand: `outline` in (Winkel in Grad, Höhe 0..1), flach auf dem Rücken liegend"""
    rnd = random.Random(seed)
    pts = []
    for (a0, t0), (a1, t1) in zip(outline, outline[1:] + outline[:1]):
        for i in range(3):
            s = i / 3
            j = 0 if i == 0 else 1
            pts.append((a0 + (a1 - a0) * s + j * rnd.uniform(-3, 3), t0 + (t1 - t0) * s + j * rnd.uniform(-.05, .05)))
    mid = np.mean(pts, axis=0)

    def at(p, inner):
        a, t = math.radians(p[0]), p[1]
        r = r0 + (r1 - r0) * t - (thick if inner else 0)
        # Die Außenseite zeigt nach unten, so wippt die Scherbe auf dem Bauch.
        return np.array([r * math.sin(a), r0 - r * math.cos(a), (t - 0.5) * h])
    n = len(pts)
    ring2 = [mid + (np.array(p) - mid) * 0.5 for p in pts]
    for inner in (False, True):
        m.mat('plain', colors[inner], 0.88 if len(colors) < 4 else colors[3], 0)
        P = [at(mid, inner)] + [at(p, inner) for p in ring2] + [at(p, inner) for p in pts]
        N = [np.array([math.sin(math.radians(p[0])), -math.cos(math.radians(p[0])), 0]) * (-1 if inner else 1) for p in [mid, *ring2, *pts]]
        I = []
        for i in range(n):
            j = (i + 1) % n
            for tri in ((0, 1 + i, 1 + j), (1 + i, 1 + n + i, 1 + n + j), (1 + i, 1 + n + j, 1 + j)):
                a, b, c = (P[k] for k in tri)
                I += tri if np.cross(b - a, c - a) @ N[tri[0]] > 0 else (tri[0], tri[2], tri[1])
        m.add(P, N, [[p[0], p[2]] for p in P], I)
    m.mat('plain', colors[2], 0.95)
    centre = at(mid, False)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        quad = [at(a, False), at(b, False), at(b, True), at(a, True)]
        f = np.cross(quad[1] - quad[0], quad[3] - quad[0])
        if f @ (quad[0] - centre) < 0:
            quad, f = quad[::-1], -f
        m.add(quad, [f / max(np.linalg.norm(f), 1e-9)] * 4, [[0, 0], [.02, 0], [.02, .01], [0, .01]], [0, 1, 2, 0, 2, 3])


def shards(name, r0, r1, h, thick, colors):
    shapes = [
        [(-34, 0.05), (28, 0.0), (36, 0.55), (4, 0.92), (-26, 0.7)],
        [(-24, 0.35), (12, 0.2), (30, 0.98), (-18, 1.0)],
        [(-20, 0.1), (16, 0.12), (6, 0.6)],
        [(-14, 0.5), (10, 0.42), (17, 0.7), (-8, 0.86)],
    ]
    out = {}
    for k, outline in enumerate(shapes):
        def build(m, outline=outline, k=k):
            shard(m, r0, r1, h, thick, outline, colors, 11 * k + 3)
            m.solid((0, 0.02, 0), (r1 * (1.0, .8, .55, .4)[k], 0.03, h * (.8, .6, .45, .35)[k]))
        out[f'scherbe-{name}-{k + 1}'] = build
    return out


def erdhaufen(m):
    """Verschüttete Blumenerde mit ein paar Krümeln"""
    rnd = random.Random(5)
    rings, seg = (7, 5, 3)[m.q], (30, 18, 10)[m.q]
    m.mat('soil', '#4a3626', 0.97)

    def height(x, z):
        r = math.hypot(x / 0.17, z / 0.14)
        bump = 0.006 * math.sin(41 * x + 3) * math.sin(37 * z) + 0.004 * math.sin(83 * x) * math.sin(71 * z + 1)
        return max(0, (1 - r * r)) ** 1.3 * 0.052 + bump * max(0, 1 - r) ** 0.4 - 0.002
    P, I = [], []
    for i in range(rings + 1):
        for k in range(seg):
            a = 2 * math.pi * k / seg
            r = i / rings * (1 + 0.14 * math.sin(3 * a + 1) + 0.08 * math.sin(7 * a))
            x, z = 0.17 * r * math.cos(a), 0.14 * r * math.sin(a)
            P.append([x, height(x, z), z])
    for i in range(rings):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            c, d = a + seg, b + seg
            I += [a, d, c, a, b, d]
    P, I = np.array(P), np.array(I)
    t = I.reshape(-1, 3)
    f = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
    N = np.zeros_like(P)
    for k in range(3):
        np.add.at(N, t[:, k], f)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    if N[:, 1].mean() < 0:
        N, I = -N, t[:, ::-1].reshape(-1)
    m.add(P, N, P[:, [0, 2]], I)
    for _ in range(34):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(0.08, 0.25)
        s = rnd.uniform(0.004, 0.011)
        m.push((r * math.cos(a), s * 0.5, r * 0.85 * math.sin(a)), (rnd.uniform(0, 90), rnd.uniform(0, 90), 0))
        m.ball(s, seg=6, squash=0.75)
        m.pop()


MODELS = {
    'tasse': tasse, 'teller': teller, 'krug': krug, 'bierflasche': flasche, 'napf': napf,
    'wurst': wurst_allein, 'breze': breze, 'kuchen': kuchen, 'steak': steak,
    'loeffel': loeffel, 'gloeckchen': gloeckchen, 'schluessel': schluessel, 'muenze': muenze, 'ring': ring, 'murmel': murmel,
    'kronkorken': kronkorken, 'feder': feder, 'nest': nest, 'erdhaufen': erdhaufen,
    **shards('ton', 0.115, 0.16, 0.26, 0.012, [CLAY, CLAY_DARK, '#c47650']),
    **shards('weiss', 0.075, 0.12, 0.12, 0.004, [WHITE, WHITE, '#cfcabd', 0.22]),
    **shards('braun', 0.034, 0.036, 0.13, 0.003, ['#2f1608', '#3a1d0c', '#4a2611', 0.09]),
}


def main():
    meshes, sizes = {}, {}
    for name, build in MODELS.items():
        triangles = []
        for q in (0, 1, 2):
            m = Mesh(q)
            build(m)
            parts = {part: m.merged(part) for part in m.parts}
            if all(p is None for p in parts.values()):
                # Winziges fällt in der Ferne ganz weg, der Bausatz braucht trotzdem ein Netz.
                parts = meshes[f'{name}@{q - 1}']
            meshes[f'{name}@{q}'] = parts
            triangles.append(int(sum(len(p[5]) for p in parts.values() if p is not None)))
            if q == 0:
                points = np.concatenate([p[0] for p in parts.values() if p is not None])
                low, high = points.min(0), points.max(0)
                sizes[name] = {'size': [round(float(v), 3) for v in high - low], 'triangles': triangles, 'boxes': m.boxes}
                print(f'{name:18} {sizes[name]["size"]} {triangles[0]}')
        triangles.append(triangles[-1])
    write_glb(f'{ROOT}/public/models/mischief/kram.glb', meshes)
    with open(f'{ROOT}/src/props/kram.json', 'w') as f:
        json.dump(sizes, f, separators=(',', ':'))


main()
